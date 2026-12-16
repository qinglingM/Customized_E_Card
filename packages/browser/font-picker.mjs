import { escapeMarkup as escape } from '../core/catalog.mjs?v=layout2';
import { fontAlias, fontSelection, systemFontName } from '../core/fonts.mjs?v=layout2';
import { fontCatalog, fontVersion, resolveFont } from './font-library.mjs?v=year2';

export function fontPicker(field, value, fallback) {
  const selection = fontSelection(value);
  const label = selection ? selection.id.replaceAll('-', ' ') : systemFontName(value, fallback);
  const active = selection ? `data-selected-font="${escape(JSON.stringify(selection))}"` : '';
  return `<div class="font-field"><span>字体</span><button type="button" class="font-trigger" data-action="choose-font" data-font-field="${field}" ${active} aria-label="选择字体：${escape(label)}" aria-haspopup="dialog">${escape(label)}<span aria-hidden="true">⌄</span></button></div>`;
}

export function updateFontLabel(trigger, name) {
  if (!trigger?.isConnected) return;
  trigger.firstChild.textContent = name;
  trigger.setAttribute('aria-label', `选择字体：${name}`);
}

export function loadSelectedFontLabels(root) {
  for (const trigger of root.querySelectorAll('[data-selected-font]')) {
    const selection = trigger.dataset.selectedFont;
    void fontVersion(JSON.parse(selection)).then(font => {
      if (trigger.dataset.selectedFont === selection) updateFontLabel(trigger, displayNames(font)[0]);
    }).catch(() => {});
  }
}

function availableWeights(faces, style, selected) {
  const weights = new Set();
  for (const face of faces.filter(face => face.style === style)) {
    for (const weight of [face.minWeight, face.maxWeight, selected, 100, 200, 300, 400, 500, 600, 700, 800, 900]) {
      if (weight >= face.minWeight && weight <= face.maxWeight) weights.add(weight);
    }
  }
  return [...weights].sort((a, b) => a - b);
}

const styleLabels = { normal: '常规', italic: '斜体', oblique: '倾斜' };
const han = /\p{Script=Han}/u;

function displayNames(font) {
  const names = [font.name, ...font.names];
  return [...new Set([names.find(name => han.test(name)), ...names].filter(Boolean))];
}

function regularSelection(font) {
  const face = font.faces.find(face => face.style === 'normal') || font.faces[0];
  return {
    id: font.id,
    version: font.version,
    style: face.style,
    weight: Math.min(face.maxWeight, Math.max(face.minWeight, 400)),
  };
}

export function createFontPicker({ apply }) {
  let dialog;
  let list;
  let observer;
  let field;
  let trigger;
  let catalog = new Map();
  let selected;
  let selectedFont;
  let requestId = 0;
  const options = selector => dialog.querySelector(selector);

  async function styleName(name, item) {
    try {
      const version = await fontVersion({ ...item, style: 'normal', weight: 400 });
      const selection = regularSelection(version);
      for (const label of displayNames(item)) {
        if (!name.isConnected || !dialog.open) return;
        const { missing } = await resolveFont(selection, label);
        if (missing.some(char => !/\s/u.test(char))) continue;
        name.textContent = label;
        name.style.fontFamily = fontAlias(selection);
        name.style.fontWeight = selection.weight;
        name.style.fontStyle = selection.style;
        return;
      }
    } catch { /* Keep the font name readable if its files are unavailable. */ }
  }

  function renderList() {
    const normalize = value => value.normalize('NFKC').toLowerCase();
    const query = normalize(options('[data-font-search]').value.trim());
    const language = options('[data-font-language]').value;
    const filtered = [...catalog.values()].filter(item => {
      const chinese = item.languages.includes('zh');
      const matchesLanguage = !language || (language === 'zh' ? chinese : !chinese && item.languages.includes('en'));
      return matchesLanguage && normalize([item.name, item.id, ...item.names].join(' ')).includes(query);
    });

    observer.disconnect();
    list.innerHTML = filtered.map(item => `<div class="font-row">
      <button type="button" class="font-name-button" data-select-font="${escape(item.id)}" aria-pressed="${selected?.id === item.id}">
        <span class="font-name">${escape(displayNames(item)[0])}</span>
      </button>
    </div>`).join('') || '<p class="font-empty">未找到匹配的字体</p>';
    list.scrollTop = 0;
    for (const name of list.querySelectorAll('.font-name')) observer.observe(name);
    renderVariants();
  }

  function renderVariants() {
    list.querySelector('.font-variants')?.remove();
    if (!selectedFont) return;
    const row = list.querySelector(`[data-select-font="${selected.id}"]`)?.parentElement;
    if (!row) return;
    const styles = [...new Set(selectedFont.faces.map(face => face.style))];
    const weights = availableWeights(selectedFont.faces, selected.style, selected.weight);
    if (styles.length === 1 && weights.length === 1) return;
    const weightOptions = weights.map(weight =>
      `<option value="${weight}" ${selected.weight === weight ? 'selected' : ''}>${weight}</option>`).join('');
    const styleOptions = styles.map(style =>
      `<option value="${style}" ${selected.style === style ? 'selected' : ''}>${styleLabels[style]}</option>`).join('');
    row.insertAdjacentHTML('beforeend', `<details class="font-variants">
      <summary aria-label="字重与样式" title="字重与样式">⋯</summary>
      <div class="font-variant-options">
        ${weights.length > 1 ? `<label>字重 <select data-font-weight>${weightOptions}</select></label>` : ''}
        ${styles.length > 1 ? `<label>样式 <select data-font-style>${styleOptions}</select></label>` : ''}
      </div>
    </details>`);
  }

  function applySelection(name) {
    apply(field, selected, name);
    for (const button of list.querySelectorAll('[data-select-font]')) {
      button.setAttribute('aria-pressed', String(button.dataset.selectFont === selected.id));
    }
    renderVariants();
  }

  async function choose(button) {
    const item = catalog.get(button.dataset.selectFont);
    const request = ++requestId;
    const status = options('[data-font-status]');
    status.textContent = '';
    try {
      const version = await fontVersion({ ...item, weight: 400, style: 'normal' });
      if (!dialog.open || request !== requestId) return;
      selected = selected?.id === item.id && selected.version === version.version ? selected : regularSelection(version);
      selectedFont = version;
      applySelection(button.textContent.trim());
    } catch {
      if (dialog.open && request === requestId) status.textContent = '无法加载此字体，请重试。';
    }
  }

  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'font-dialog';
    dialog.setAttribute('aria-labelledby', 'font-picker-title');
    dialog.innerHTML = `<header class="font-dialog-head">
        <h2 id="font-picker-title">字体</h2>
        <form method="dialog"><button type="submit" aria-label="关闭字体选择器">×</button></form>
      </header>
      <div class="font-toolbar">
        <label class="font-search"><input type="search" aria-label="搜索字体" placeholder="搜索字体名称" data-font-search></label>
        <select aria-label="字体语言" data-font-language>
          <option value="">全部语言</option><option value="zh">中文</option><option value="en">英文</option>
        </select>
      </div>
      <div class="font-results" data-font-list></div>
      <p class="font-status" role="status" data-font-status></p>`;
    list = options('[data-font-list]');
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const item = catalog.get(entry.target.parentElement.dataset.selectFont);
        if (item) void styleName(entry.target, item);
      }
    }, { root: list, rootMargin: '160px 0px' });
    options('[data-font-search]').addEventListener('input', renderList);
    options('[data-font-language]').addEventListener('change', renderList);
    list.addEventListener('click', event => {
      const button = event.target.closest('[data-select-font]');
      if (button) void choose(button);
    });
    list.addEventListener('change', event => {
      const target = event.target;
      const row = target.closest('.font-row');
      if (!target.matches('[data-font-weight], [data-font-style]') || !row) return;
      const style = row.querySelector('[data-font-style]')?.value ?? selected.style;
      const weights = availableWeights(selectedFont.faces, style, selected.weight);
      const desiredWeight = Number(row.querySelector('[data-font-weight]')?.value ?? selected.weight);
      const weight = weights.reduce((closest, value) =>
        Math.abs(value - desiredWeight) < Math.abs(closest - desiredWeight) ? value : closest, weights[0]);
      selected = { ...selected, style, weight };
      applySelection(row.querySelector('.font-name').textContent);
      const variants = row.querySelector('.font-variants');
      if (variants) {
        variants.open = true;
        (variants.querySelector(target.matches('[data-font-style]') ? '[data-font-style]' : '[data-font-weight]')
          ?? variants.querySelector('summary')).focus();
      }
    });
    dialog.addEventListener('close', () => {
      requestId++;
      observer.disconnect();
      trigger?.focus({ preventScroll: true });
    });
    document.body.append(dialog);
  }

  return {
    destroy() {
      requestId++;
      observer?.disconnect();
      dialog?.remove();
      dialog = null;
    },
    async open(button, fieldKey, value) {
      if (!dialog) build();
      const request = ++requestId;
      trigger = button;
      field = fieldKey;
      catalog = new Map();
      selected = fontSelection(value);
      selectedFont = null;
      options('[data-font-search]').value = '';
      options('[data-font-language]').value = '';
      options('[data-font-status]').textContent = '';
      list.innerHTML = '<p class="font-empty">正在读取字体库…</p>';
      dialog.showModal();
      try {
        const entries = await fontCatalog();
        if (request !== requestId || !dialog.open) return;
        catalog = new Map(entries.map(item => [item.id, item]));
        renderList();
      } catch (error) {
        if (request === requestId && dialog.open) list.textContent = error.message;
        return;
      }
      if (selected) {
        const version = await fontVersion(selected).catch(() => null);
        if (request !== requestId || !dialog.open) return;
        selectedFont = version;
        renderVariants();
      }
    },
  };
}
