import { systemFontStack } from './fonts.mjs?v=layout2';
import { monthlyCalendar } from './calendar-masters.mjs?v=layout2';
import { annuals } from './annual.mjs?v=layout2';
import { templateById } from './catalog.mjs?v=layout2';
import { monthData, numberInRange } from './calendar.mjs?v=layout2';

const choices = options => Object.entries(options).map(([id, name]) => ({ id, name }));
export const headerStyles = choices({
  handwritten: '手写月份', serif: '经典衬线', uppercase: '英文大写', short: '英文缩写',
  numeric: '双位数字', chinese: '中文月份', bilingual: '中英双语',
});
export const gridStyles = choices({
  plain: '简洁无框', header: '星期横线', grid: '完整方格', planner: '手账方格',
  compact: '紧凑日期', weekends: '周末底色', handwritten: '手写日期', circles: '圆圈日期',
});
export const positions = choices({
  'top-left': '左上', top: '上方', 'top-right': '右上',
  left: '左侧', center: '居中', right: '右侧',
  'bottom-left': '左下', bottom: '下方', 'bottom-right': '右下',
});
export const layoutFields = [
  'layoutPreset', 'layoutMonth', 'headerStyle', 'gridStyle', 'layoutPosition',
  'headerXPercent', 'headerYPercent', 'gridXPercent', 'gridYPercent',
  'headingOffset', 'gridX', 'gridY',
];

export function defaultLayout(template) {
  const defaults = template?.calendar?.defaults;
  const offsets = { headingOffset: 0, gridX: 0, gridY: 0 };
  return Object.fromEntries(layoutFields.map(key => [key, defaults?.[key] ?? offsets[key] ?? '']));
}

const presets = annuals.filter(item => item.status === 'live').map(item => ({ id: item.source, name: item.name }));
export function layoutPresets() {
  return presets;
}

const handwriting = 'Marker Felt, Comic Sans MS, cursive';
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const margin = 5;
const textUnits = text => Array.from(text).reduce((sum, c) => sum + (c.charCodeAt(0) < 128 ? .72 : 1.15), 0);
export const resizeText = (value, target, width) => Math.min(target, width / Math.max(1, textUnits(value)));

function monthLabel(heading, format, style, { month, name }) {
  const number = String(month + 1).padStart(2, '0');
  const chinese = (month + 1) + ' 月';
  switch (style) {
    case 'uppercase': return name.toUpperCase();
    case 'short': return name.slice(0, 3).toUpperCase();
    case 'numeric': return number;
    case 'chinese': return chinese;
    case 'bilingual': return name.slice(0, 3).toUpperCase() + ' · ' + chinese;
  }
  if (format === 'numeric') return number;
  if (format === 'chinese') return chinese;
  const english = heading.short ? name.slice(0, 3) : name;
  return heading.caps ? english.toUpperCase() : english;
}

function gridTreatment(grid, style) {
  switch (style) {
    case 'plain': return { rules: 'none', align: 'middle' };
    case 'header': return { rules: 'header', align: 'middle' };
    case 'grid': return { rules: 'grid', align: 'middle' };
    case 'planner': return { rules: 'grid', align: 'start', ruleOpacity: .6, dateSize: Math.min(grid.dateSize ?? 16, 12) };
    case 'handwritten': return { rules: 'none', family: handwriting, align: 'middle' };
    case 'compact': return { rules: 'none', align: 'middle', width: grid.width * .88,
      firstRow: (grid.firstRow ?? 29) * .82, rowHeight: grid.rowHeight * .82,
      weekdaySize: (grid.weekdaySize ?? 11) * .85, dateSize: (grid.dateSize ?? 16) * .82 };
    case 'weekends': return { rules: 'none', align: 'middle', weekends: true };
    case 'circles': return { rules: 'none', align: 'middle', circles: true, dateSize: Math.min(grid.dateSize ?? 16, grid.rowHeight * .67) };
  }
}

// All studio templates use the same 360-unit width. Adapt the vertical rhythm
// of a borrowed layout to the new aspect ratio without stretching its text.
function components(template, data) {
  const page = template.calendar;
  const preset = presets.find(item => item.id === data.layoutPreset);
  // An explicit whole-year copy may borrow one month's typography and
  // dimensions. Background, photo placement and content always stay local.
  const source = preset ? templateById(preset.id).calendar
    : page.masterTemplate && Number.isInteger(data.layoutMonth) && data.layoutMonth >= 1 && data.layoutMonth <= 12
      ? monthlyCalendar(templateById(page.masterTemplate), data.layoutMonth) : page;
  const ratio = page.height / source.height;
  const shrink = Math.min(1, ratio);
  const h = source.heading;
  const g = source.grid;
  const heading = { ...h, y: h.y * ratio, size: (h.size ?? 37) * shrink };
  for (const key of ['year', 'subtitle']) {
    if (h[key]) heading[key] = [h[key][0], h[key][1] * ratio];
  }
  if (data.headerStyle === 'handwritten' || data.headerStyle === 'serif') {
    heading.family = data.headerStyle === 'serif' ? 'Georgia, Times New Roman, Songti SC, serif' : handwriting;
    heading.italic = false;
  }
  const grid = { ...g, ...gridTreatment(g, data.gridStyle), y: g.y * ratio };
  grid.rowHeight *= ratio;
  if (ratio !== 1) {
    grid.firstRow = (grid.firstRow ?? 29) * ratio;
    grid.dateSize = (grid.dateSize ?? 16) * shrink;
    grid.weekdaySize = (grid.weekdaySize ?? 11) * shrink;
  }
  if (preset) {
    heading.family ??= systemFontStack(source.defaults.headingFont, 'serif');
    grid.family ??= systemFontStack(source.defaults.gridFont, 'serif');
  }
  const focus = source.focus && { ...source.focus, y: source.focus.y * ratio, size: source.focus.size * shrink };
  return { heading, grid, focus, preset };
}

function labelBox(x, y, width, size, anchor, descent = .04) {
  return { x: x - (anchor === 'start' ? 0 : anchor === 'end' ? width : width / 2),
    y: y - size * .93, width, height: size * (.93 + descent) };
}
function union(boxes) {
  const x = Math.min(...boxes.map(b => b.x));
  const y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x,
    height: Math.max(...boxes.map(b => b.y + b.height)) - y };
}

// Positions refer to text baselines in page units. Keep the same geometry for
// SVG, editor handles and exports, including months with six rows and notes.
export function layoutState(template, data, dates = monthData(data)) {
  const { width, height, defaults } = template.calendar;
  const { heading, grid, focus, preset } = components(template, data);
  const format = preset && data.monthFormat === defaults.monthFormat
    ? templateById(preset.id).calendar.defaults.monthFormat : data.monthFormat;
  const monthName = monthLabel(heading, format, data.headerStyle, dates);
  const headingSize = resizeText(monthName, heading.size * numberInRange(data.headingSize, 72, 132, 100) / 100, heading.width ?? 238);
  const subheading = Array.from(data.title ?? '').slice(0, 40).join('');
  const subtitleSize = resizeText(subheading, 10, 195);
  const [yearX, yearY] = heading.year ?? [58, -28];
  const [subtitleX, subtitleY] = heading.subtitle ?? [heading.x, 24];
  const title = labelBox(heading.x, heading.y, textUnits(monthName) * headingSize, headingSize, heading.anchor, /[gjpqy]/.test(monthName) ? .26 : .08);
  const header = union([
    title, labelBox(yearX, heading.y + yearY, 46, 13, heading.yearAnchor ?? heading.anchor),
    ...(!heading.year ? [labelBox(302, heading.y + 25, 40, 12)] : []),
    ...(subheading ? [labelBox(subtitleX, heading.y + subtitleY, textUnits(subheading) * subtitleSize, subtitleSize, heading.anchor, .26)] : []),
    ...(focus ? [labelBox(focus.x, focus.y, focus.size * 1.35, focus.size)] : []),
  ]);
  const rows = dates.cells.length / 7;
  const firstRow = grid.firstRow ?? 29;
  const divider = grid.firstRow === undefined ? 12 : Math.min(12, firstRow - (grid.dateSize ?? 16) - 2);
  const bottom = Math.max(firstRow + (rows - 1) * grid.rowHeight + 12, grid.rules === 'grid' ? divider + rows * grid.rowHeight : 0);
  const scale = Math.min(numberInRange(data.gridSize, 82, 110, 100) / 100, (width - margin * 2) / grid.width);
  const calendar = { x: grid.x - grid.width * scale / 2, y: grid.y - 15 * scale,
    width: grid.width * scale, height: (15 + bottom) * scale };
  const anchor = positions.find(item => item.id === data.layoutPosition)?.id;
  if (anchor) {
    const index = positions.findIndex(item => item.id === anchor);
    const inset = 14;
    const gap = Math.min(13, height - 2 * margin - header.height - calendar.height);
    const total = header.height + gap + calendar.height;
    const footerY = template.calendar.footer?.y ?? 610;
    const usable = data.message && footerY > height * .75 ? Math.min(height, footerY - 14) : height;
    const top = inset + Math.max(0, usable - total - 2 * inset) * Math.floor(index / 3) / 2;
    const blockWidth = Math.max(header.width, calendar.width);
    const padding = Math.min(inset, (width - blockWidth) / 2);
    const blockX = padding + (width - blockWidth - 2 * padding) * (index % 3) / 2;
    const left = box => blockX + (blockWidth - box.width) / 2;
    // Snap the two blocks together. A subsequent drag can move either alone.
    header.dx = left(header) - header.x;
    header.dy = top - header.y;
    calendar.dx = left(calendar) - calendar.x;
    calendar.dy = top + header.height + gap - calendar.y;
  }
  function place(part, box, x, y, offsetX, offsetY) {
    const px = numberInRange(data[part + 'XPercent'], 0, 100, null);
    const py = numberInRange(data[part + 'YPercent'], 0, 100, null);
    let dx = (px === null ? box.dx ?? 0 : px * width / 100 - x) + numberInRange(offsetX, -22, 22, 0);
    let dy = (py === null ? box.dy ?? 0 : py * height / 100 - y) + numberInRange(offsetY, -22, 22, 0);
    if (anchor || preset || px !== null || py !== null || dx || dy || data.headerStyle || data.gridStyle || Number(data.headingSize) > 100 || scale > 1) {
      dx = clamp(dx, margin - box.x, width - margin - box.x - box.width);
      dy = clamp(dy, margin - box.y, height - margin - box.y - box.height);
    }
    return { dx, dy, x: x + dx, y: y + dy,
      bounds: { x: box.x + dx, y: box.y + dy, width: box.width, height: box.height } };
  }
  const h = place('header', header, title.x + title.width / 2, heading.y, 0, data.headingOffset);
  const g = place('grid', calendar, grid.x, grid.y, data.gridX, data.gridY);
  const a = h.bounds, b = g.bounds;
  const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  return {
    headerXPercent: h.x / width * 100, headerYPercent: h.y / height * 100,
    gridXPercent: g.x / width * 100, gridYPercent: g.y / height * 100,
    headerBounds: a, gridBounds: b, overlap,
    heading, grid, focus, monthName, headingSize, subheading, subtitleSize, divider, scale,
    headerDX: h.dx, headerDY: h.dy, gridX: g.x, gridY: g.y,
  };
}
