const safeToken = /^[a-z0-9][a-z0-9-]{0,79}$/;

const systemFonts = {
  handwritten: ['手写', 'Marker Felt, Comic Sans MS, cursive'],
  heavy: ['粗黑', 'Arial Black, Arial, sans-serif'],
  Georgia: ['Georgia', 'Georgia, serif'],
  Arial: ['Arial', 'Arial, sans-serif'],
  'Courier New': ['Courier New', 'Courier New, monospace'],
  serif: ['衬线', 'Georgia, Times New Roman, Songti SC, serif'],
  'sans-serif': ['无衬线', 'Arial, PingFang SC, sans-serif'],
  monospace: ['等宽', 'Courier New, monospace'],
  mono: ['等宽', 'Courier New, monospace'],
};

export function fontSelection(value) {
  if (!value || typeof value !== 'object') return null;
  const { id, version, weight, style } = value;
  if (typeof id !== 'string' || typeof version !== 'string' ||
      !safeToken.test(id) || !safeToken.test(version) ||
      !Number.isInteger(weight) || weight < 1 || weight > 1000 ||
      !['normal', 'italic', 'oblique'].includes(style)) return null;
  return { id, version, weight, style };
}

export function systemFontName(value, fallback) {
  return systemFont(value, fallback)[0];
}

export function systemFontStack(value, fallback) {
  return systemFont(value, fallback)[1];
}

// Explicitly copied system faces should not pick up the recipient's
// default family. Store only a known font key, never a raw CSS string.
export function pinnedFont(stack) {
  const key = Object.keys(systemFonts).find(name => systemFonts[name][1] === stack);
  return key ? 'fixed-' + key : undefined;
}

function systemFont(value, fallback) {
  if (typeof value === 'string' && value.startsWith('fixed-')) value = value.slice(6);
  if (typeof value === 'string' && Object.hasOwn(systemFonts, value)) return systemFonts[value];
  return Object.hasOwn(systemFonts, fallback) ? systemFonts[fallback] : systemFonts.serif;
}

export function fontAlias({ id, version }) {
  return `lr-${id}-${version}`;
}

export function fontMarkup(value) {
  const font = fontSelection(value);
  if (!font) return '';
  const { id, version, weight, style } = font;
  return `data-font-id="${id}" data-font-version="${version}" data-font-weight="${weight}" data-font-style="${style}" style="font-family:${fontAlias(font)};font-style:${style};font-weight:${weight};font-synthesis:none"`;
}
