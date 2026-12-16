import { fontAlias, fontSelection } from '../core/fonts.mjs?v=year2';

const root = new URL('../../assets/fonts/', import.meta.url);
const versions = new Map();
const faces = new Map();
const files = new Map();

function request(url, cache = 'default') {
  return fetch(url, { cache }).then(response => {
    if (!response.ok) throw new Error('字体资源加载失败');
    return response;
  });
}

function memoize(cache, key, load) {
  if (!cache.has(key)) {
    cache.set(key, load().catch(error => {
      cache.delete(key);
      throw error;
    }));
  }
  return cache.get(key);
}

export async function fontCatalog() {
  const catalog = await request(new URL('catalog.json', root), 'no-cache').then(response => response.json());
  if (catalog.schema !== 1 || !Array.isArray(catalog.fonts)) throw new Error('字体目录格式不受支持');
  return Promise.all(catalog.fonts.map(async font => {
    if (Array.isArray(font.languages)) return font;
    try {
      const version = await fontVersion({ ...font, style: 'normal', weight: 400 });
      const languages = new Set();
      for (const { coverage } of version.faces) {
        if (coverage?.english === 1) languages.add('en');
        if (Math.max(coverage?.simplified ?? 0, coverage?.traditional ?? 0) >= 0.95) languages.add('zh');
      }
      return { ...font, languages: [...languages] };
    } catch {
      return { ...font, languages: [] };
    }
  }));
}

export async function fontVersion(selection) {
  const font = fontSelection(selection);
  if (!font) throw new Error('字体选择无效');
  const key = fontAlias(font);
  return memoize(versions, key, async () => {
    const url = new URL(`${font.id}/${font.version}/`, root);
    const data = await request(new URL('font.json', url)).then(response => response.json());
    if (data.id !== font.id || data.version !== font.version) throw new Error('字体版本不匹配');
    return { ...data, url };
  });
}

function printableCharacters(text) {
  return [...new Set(Array.from(text).filter(char => !/[\p{Cf}\p{Cc}]/u.test(char)))];
}

function contains(ranges, point) {
  return ranges.some(([first, last]) => point >= first && point <= last);
}

function unicodeRange(ranges) {
  return ranges.map(([start, end]) => 'U+' + start.toString(16) + (start === end ? '' : '-' + end.toString(16))).join(',');
}

function chooseFace(version, selection) {
  return version.faces.find(face =>
    face.style === selection.style && selection.weight >= face.minWeight && selection.weight <= face.maxWeight,
  );
}

function fontPieceUrl(version, shard) {
  return new URL(shard.file, version.url);
}

function fontFormat(file) {
  const extension = file.split('.').at(-1);
  return { extension, format: { woff2: 'woff2', ttf: 'truetype', otf: 'opentype' }[extension] };
}

async function loadShard(version, face, shard) {
  const url = fontPieceUrl(version, shard).href;
  return memoize(faces, url, async () => {
    const { format } = fontFormat(shard.file);
    const loaded = await new FontFace(fontAlias(version), `url("${url}") format("${format}")`, {
      weight: face.minWeight === face.maxWeight ? String(face.minWeight) : `${face.minWeight} ${face.maxWeight}`,
      style: face.style,
      unicodeRange: unicodeRange(shard.ranges),
    }).load();
    document.fonts.add(loaded);
    return loaded;
  });
}

export async function resolveFont(selection, text) {
  const version = await fontVersion(selection);
  const face = chooseFace(version, selection);
  if (!face) throw new Error('找不到该字体的字重或样式');
  const characters = printableCharacters(text);
  const points = characters.map(char => char.codePointAt(0));
  const shards = face.shards.filter(shard => points.some(point => contains(shard.ranges, point)));
  const missing = characters.filter((char, index) => !shards.some(shard => contains(shard.ranges, points[index])));
  await Promise.all(shards.map(shard => loadShard(version, face, shard)));
  return { version, face, shards, missing };
}

function textSelections(elements) {
  const selections = new Map();
  for (const element of elements) {
    const { fontId: id, fontVersion: version, fontWeight, fontStyle: style } = element.dataset;
    const selection = fontSelection({ id, version, weight: Number(fontWeight), style });
    if (!selection) throw new Error('作品里有无效的字体版本');
    const key = JSON.stringify(selection);
    const entry = selections.get(key) || { selection, text: '' };
    entry.text += element.textContent;
    selections.set(key, entry);
  }
  return [...selections.values()];
}

const selector = 'text[data-font-id]';

export async function loadArtworkFonts(element) {
  const selections = textSelections(element.querySelectorAll(selector));
  const results = await Promise.all(selections.map(({selection, text}) => resolveFont(selection, text)));
  return results.flatMap(item => item.missing);
}

function fontData(url) {
  return memoize(files, url, () => request(url).then(response => response.blob()).then(blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('字体嵌入失败'));
    reader.readAsDataURL(blob);
  })));
}

export function missingCharactersMessage(characters) {
  const missing = [...new Set(characters)];
  return missing.length ? `字体缺少 ${missing.slice(0, 12).join('、')}${missing.length > 12 ? ' 等字符' : ''}。请更换字体或文字。` : '';
}

export async function embedArtworkFonts(pages) {
  const parser = new DOMParser();
  const elements = pages.flatMap(page => [...parser.parseFromString(page, 'image/svg+xml').querySelectorAll(selector)]);
  if (!elements.length) return { css: '', licenses: '' };
  const resolutions = await Promise.all(textSelections(elements).map(({selection, text}) => resolveFont(selection, text)));
  const missing = missingCharactersMessage(resolutions.flatMap(item => item.missing));
  if (missing) throw new Error(missing);
  const embedded = new Map();
  const notices = new Map();
  for (const { version, face, shards } of resolutions) {
    const name = fontAlias(version);
    notices.set(name, version);
    for (const shard of shards) {
      const url = fontPieceUrl(version, shard).href;
      embedded.set(url, { name, face, shard });
    }
  }
  const css = (await Promise.all([...embedded].map(async ([url, { name, face, shard }]) => {
    const { extension, format } = fontFormat(shard.file);
    return `@font-face{font-family:${name};src:url(data:font/${extension};base64,${await fontData(url)}) format('${format}');font-style:${face.style};font-weight:${face.minWeight} ${face.maxWeight};unicode-range:${unicodeRange(shard.ranges)}}`;
  }))).join('\n');
  const licenses = (await Promise.all([...notices.values()].map(async version => {
    const license = await request(new URL('LICENSE.txt', version.url)).then(response => response.text());
    return version.name + '\n' + license;
  }))).join('\n\n');
  return { css, licenses };
}
