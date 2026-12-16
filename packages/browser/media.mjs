import { escapeMarkup } from '../core/catalog.mjs?v=year2';
import { embedArtworkFonts } from './font-library.mjs?v=year2';

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('无法读取图片'));
    image.src = url;
  });
}

function canvasFor(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  return canvas;
}

export async function preparePhoto(file, { calendar = false } = {}) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.min(
      1,
      (calendar ? 1920 : 1000) / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = canvasFor(image, width, height);
    if (!calendar) return canvas.toDataURL('image/jpeg', 0.86);
    // WebP retains alpha from styled illustrations while keeping local drafts compact.
    let photo = canvas.toDataURL('image/webp', 0.88);
    if (!photo.startsWith('data:image/webp')) photo = canvas.toDataURL('image/png');
    if (photo.length <= 700000) return photo;
    const fallbackScale = Math.min(1, 960 / Math.max(width, height));
    return canvasFor(image, Math.max(1, Math.round(width * fallbackScale)), Math.max(1, Math.round(height * fallbackScale)))
      .toDataURL(photo.startsWith('data:image/webp') ? 'image/webp' : 'image/png', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function calendarDocument(pages, css, licenses) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>全年日历</title>
  <style>
    ${css}
    body { margin: 0; text-align: center; background: #eee; }
    svg { display: block; width: min(100%, 600px); height: auto; margin: 16px auto; }
    @media print {
      body { background: white; }
      svg { width: 100%; max-height: 270mm; margin: 0 auto; break-after: page; }
      svg:last-of-type { break-after: auto; }
      @page { size: A4 portrait; margin: 10mm; }
    }
  </style>
</head>
<body>${licenses ? `<template>${escapeMarkup(licenses)}</template>` : ''}${pages.join('')}</body>
</html>`;
}

const embeddedAssets = new Map();

function assetDataUrl(url) {
  if (url.startsWith('data:')) return Promise.resolve(url);
  if (!embeddedAssets.has(url)) {
    const load = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error('无法读取模板插画');
      const blob = await response.blob();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }).catch((error) => {
      embeddedAssets.delete(url);
      throw error;
    });
    if (url.startsWith('/api/calendar/')) return load;
    embeddedAssets.set(url, load);
  }
  return embeddedAssets.get(url);
}

async function embedAssets(artwork) {
  const replacements = await Promise.all((artwork.assets ?? []).map(async (url) => [url, await assetDataUrl(url)]));
  return (svg) => replacements.reduce((markup, [url, data]) => markup.replaceAll(`href="${url}"`, `href="${data}"`), svg);
}

export async function downloadArtwork(format, artwork) {
  const pages = artwork.pages || [artwork.svg];
  const [embed, { css, licenses }] = await Promise.all([embedAssets(artwork), embedArtworkFonts(pages)]);
  if (format === 'calendar') {
    download(
      new Blob([calendarDocument(pages.map(embed), css, licenses)], { type: 'text/html' }),
      artwork.filename,
    );
    return;
  }

  const svg = embed(artwork.svg);
  const vector = new Blob([css ? svg.replace(/^(<svg[^>]*>)/, `$1<style>${css}</style><metadata>${escapeMarkup(licenses)}</metadata>`) : svg], { type: 'image/svg+xml' });
  if (format === 'svg') {
    download(vector, artwork.filename);
    return;
  }

  const url = URL.createObjectURL(vector);
  try {
    const image = await loadImage(url);
    const canvas = canvasFor(image, artwork.width, artwork.height);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/' + format, 0.95),
    );
    if (!blob) throw new Error('无法生成图片');
    download(blob, artwork.filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}
