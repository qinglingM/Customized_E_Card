import { templateById } from './catalog.mjs?v=layout2';
import { monthlyCalendar } from './calendar-masters.mjs?v=layout2';

export const months = Array.from({ length: 12 }, (_, i) => i + 1);
export const pad = (n) => String(n).padStart(2, '0');
export const slotId = (id, n) => id + '-' + pad(n);
export const presets = [
  'paper-botanical',
  'tidal-light',
  'pear-print',
  'party-scrapbook',
  'plum-thread',
  'amber-cup',
  'garden-table',
];
export const layoutLabels = [
  '上方花笺',
  '下方海岸',
  '右侧版画',
  '上方拼贴',
  '刺绣边框',
  '中央静物',
  '满版油彩',
];
export const starters = [
  [
    'flora',
    '四季花笺',
    '植物水彩',
    '淡彩枝叶与暖白纸纹，收藏每月盛开的花。',
    'paper-botanical',
    12,
    '冬青水彩',
  ],
  ['tide', '沿海慢行', '海岸水彩', '沿着海岸线，看潮汐、灯塔与远方的帆。', 'tidal-light', 8, '潮汐灯塔'],
  [
    'harvest',
    '果实年鉴',
    '果实版画',
    '以雕版线条和明亮色块，记录时令果实。',
    'pear-print',
    9,
    '青梨版画',
  ],
].map(([id, name, style, description, preset, month, title]) => {
  const cover = templateById('calendar-' + preset).calendar.illustration.src;
  return {
    id,
    name,
    style,
    description,
    preset,
    cover,
    status: 'preview',
    slots: months.map((n) => ({
      id: slotId(id, n),
      month: n,
      name: n === month ? title : n + ' 月',
      preset,
      preview: n === month ? cover : null,
      approved: 0,
      dx: 0,
      dy: 0,
      hy: 0,
    })),
  };
});

// Composition is monthly. The series supplies the shared type, palette and paper.
export function compose(series, slot, src = slot.preview) {
  if(series.demo) {
    const t=series.design;
    return {...t,id:slot.id,calendar:{...t.calendar,defaults:{...t.calendar.defaults,...slot.initial},
      illustration:{...t.calendar.illustration,src:slot.preview}}};
  }
  if (series.source) {
    const t = templateById(series.source);
    return {...t,id:slot.id,calendar:monthlyCalendar(t,slot.month,src)};
  }
  const base = templateById('calendar-' + series.preset);
  const layout = templateById('calendar-' + slot.preset).calendar;
  const shared = base.calendar.defaults;
  const defaults = { ...layout.defaults };
  for (const key of [
    'headingFont',
    'headingColor',
    'gridFont',
    'gridColor',
    'footerFont',
    'footerColor',
    'paperTexture',
  ])
    defaults[key] = shared[key];
  return {
    ...base,
    id: slot.id,
    name: series.name + ' · ' + slot.name,
    calendar: {
      ...layout,
      defaults,
      style: base.calendar.style,
      paper: base.calendar.paper,
      datePanel: layout.datePanel ? { ...layout.datePanel, fill: base.calendar.paper } : undefined,
      illustration: { ...layout.illustration, src },
      heading: { ...layout.heading, y: layout.heading.y + slot.hy },
      grid: { ...layout.grid, x: layout.grid.x + slot.dx, y: layout.grid.y + slot.dy },
    },
  };
}

export function layoutFits(series, slot) {
  const {
    grid: g,
    heading: h,
    footer,
    width,
    height,
    illustration: a,
    datePanel,
  } = compose(series, slot).calendar;
  const bottom = g.y + (g.firstRow ?? 29) + 5 * g.rowHeight + 13;
  const left = g.x - g.width / 2,
    right = g.x + g.width / 2;
  const separated = bottom <= a.y || g.y - 16 >= a.y + a.height || right <= a.x || left >= a.x + a.width;
  return (
    left >= 0 &&
    right <= width &&
    g.y - 16 > h.y + (h.subtitle?.[1] ?? 25) &&
    h.y + (h.year?.[1] ?? -28) > 13 &&
    bottom < (footer?.y ?? height - 30) - 9 &&
    (separated || Boolean(datePanel))
  );
}

export function withEvents(data, events) {
  const notes = new Map(data.highlights.map((h) => [h.date, h.label]));
  const groups = new Map();
  for (const item of events) {
    const list = groups.get(item.date) ?? [];
    list.push(item.title);
    groups.set(item.date, list);
  }
  for (const [date, list] of groups) {
    const label = [notes.get(date), list[0]].filter(Boolean).join(' · ');
    const chars = Array.from(label);
    notes.set(
      date,
      (chars.length > 10 ? chars.slice(0, 9).join('') + '…' : label) +
        (list.length > 1 ? ' +' + (list.length - 1) : ''),
    );
  }
  return { ...data, highlights: [...notes].map(([date, label]) => ({ date, label })) };
}
