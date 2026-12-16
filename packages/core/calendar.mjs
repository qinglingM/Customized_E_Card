export const featuredCalendarId = 'calendar-paper-botanical';

export const paperCalendar = {
  width: 360,
  height: 640,
  exportScale: 3,
  paper: '#f8f5ec',
  illustration: {
    src: new URL('../../assets/calendars/winter-botanical.png', import.meta.url).href,
    x: 108,
    y: 83,
    width: 144,
    height: 144,
  },
  heading: { x: 180, y: 294 },
  grid: { x: 180, y: 357, width: 276, rowHeight: 30 },
  style: {
    id: 'botanical-watercolor',
    name: '植物水彩',
  },
  defaults: {
    title: '',
    message: '把平凡的日子，慢慢收藏。',
    locale: 'en',
    weekStart: 0,
    adjacentDates: false,
    highlights: [],
    monthFormat: 'long',
    headingFont: 'serif',
    headingColor: '#793b42',
    headingSize: 100,
    headingOffset: 0,
    gridFont: 'serif',
    gridColor: '#2c3029',
    gridSize: 100,
    gridX: 0,
    gridY: 0,
    footerFont: 'sans-serif',
    footerColor: '#55584d',
    footerSize: 100,
    photoPlacement: 'illustration',
    styledPhoto: '',
    photoVariant: 'original',
    paperTexture: 45,
    blur: 0,
    backgroundBlur: 0,
  },
};

export function numberInRange(value, min, max, fallback) {
  const number = value == null || value === '' ? NaN : Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

const locales = { en: 'en-US', zh: 'zh-CN' };

function dateAt(year, month, day) {
  return new Date(Date.UTC(year, month, day));
}

export function monthData(settings) {
  const year = Math.trunc(numberInRange(settings.year, 1900, 2100, 2027));
  const month = Math.trunc(numberInRange(settings.month, 0, 11, 0));
  const start = Number(settings.weekStart) === 1 ? 1 : 0;
  const locale = settings.locale === 'zh' ? locales.zh : locales.en;
  const first = dateAt(year, month, 1);
  const offset = (first.getUTCDay() - start + 7) % 7;
  const dayCount = dateAt(year, month + 1, 0).getUTCDate();
  const rows = Math.ceil((offset + dayCount) / 7);
  const weekdays = (locale === locales.zh
    ? ['日', '一', '二', '三', '四', '五', '六']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  const columns = Array.from({ length: 7 }, (_, index) => {
    const weekday = (index + start) % 7;
    return { text: weekdays[weekday], weekend: weekday === 0 || weekday === 6 };
  });
  const cells = Array.from({ length: rows * 7 }, (_, index) => {
    const day = index - offset + 1;
    const date = dateAt(year, month, day);
    return {
      id: date.toISOString().slice(0, 10),
      day: date.getUTCDate(),
      column: index % 7,
      row: Math.floor(index / 7),
      current: day >= 1 && day <= dayCount,
    };
  });
  return {
    year, month, columns, cells,
    name: first.toLocaleString(locales.en, { month: 'long', timeZone: 'UTC' }),
  };
}

export function validCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
    && value >= '1900-01-01' && value <= '2100-12-31';
}

export function calendarHighlights(value) {
  if (!Array.isArray(value)) return [];
  const entries = new Map();
  for (const entry of value) {
    if (!validCalendarDate(entry?.date)) continue;
    const label = Array.from(String(entry.label ?? '').trim()).slice(0, 12).join('');
    entries.set(entry.date, { date: entry.date, label });
  }
  return Array.from(entries.values()).sort((a, b) => a.date.localeCompare(b.date));
}
