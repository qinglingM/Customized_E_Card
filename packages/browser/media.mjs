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

export async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.min(
      1,
      1000 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    return canvasFor(image, width, height).toDataURL('image/jpeg', 0.86);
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

function calendarDocument(pages) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>全年日历</title>
  <style>
    body { margin: 0; text-align: center; background: #eee; }
    svg { display: block; width: min(100%, 600px); height: auto; margin: 16px auto; }
    @media print {
      body { background: white; }
      svg { width: 100%; margin: 0; break-after: page; }
      svg:last-of-type { break-after: auto; }
      @page { size: A4 portrait; margin: 10mm; }
    }
  </style>
</head>
<body>${pages.join('')}</body>
</html>`;
}

export async function downloadArtwork(format, artwork) {
  if (format === 'calendar') {
    download(
      new Blob([calendarDocument(artwork.pages)], { type: 'text/html' }),
      artwork.filename,
    );
    return;
  }

  const vector = new Blob([artwork.svg], { type: 'image/svg+xml' });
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
