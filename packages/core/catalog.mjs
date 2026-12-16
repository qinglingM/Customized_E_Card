import { featuredCalendarId, paperCalendar } from './calendar.mjs?v=year2';
import { calendarDesigns } from './calendar-designs.mjs?v=year2';

export const categories = [
  { id: 'card', name: '生日贺卡', bg: '#efdfda' },
  { id: 'calendar', name: '个性日历', bg: '#e3e6d9' },
  { id: 'wedding', name: '婚礼请柬', bg: '#ede8d9' },
];

export const palettes = [
  {
    name: '奶油玫瑰',
    bg: '#f8e8df',
    ink: '#854d49',
    accent: '#c77c79',
    light: '#e6b7a7',
    dark: '#647753',
    stage: '#ead8d2',
  },
  {
    name: '复古森林',
    bg: '#f1eedc',
    ink: '#3d5540',
    accent: '#8b9d75',
    light: '#c7cbb0',
    dark: '#b57450',
    stage: '#dfe4d7',
  },
  {
    name: '蓝调时刻',
    bg: '#e9eef5',
    ink: '#344b73',
    accent: '#7090b4',
    light: '#b9c8df',
    dark: '#a66d67',
    stage: '#dbe3ed',
  },
  {
    name: '柠檬苏打',
    bg: '#fff3c9',
    ink: '#795233',
    accent: '#e8a441',
    light: '#f4cc79',
    dark: '#778755',
    stage: '#f1e5cb',
  },
  {
    name: '紫色梦境',
    bg: '#efe4f1',
    ink: '#60466f',
    accent: '#ad88bb',
    light: '#d0b6d8',
    dark: '#766d9b',
    stage: '#e6dce9',
  },
];

export const styles = [
  'Soft Romance',
  'Sunday in Bloom',
  'Blue Hour',
  'Sunny Side',
  'Dream Journal',
  paperCalendar.style.name,
  ...new Set(calendarDesigns.map(({ style }) => style).filter(style => style !== paperCalendar.style.name)),
];
export const singlePrice = 990;
export const templatePrice = '¥' + (singlePrice / 100).toFixed(2);

const names = {
  card: [
    'Make a Wish',
    'A Little Birthday',
    'Blueberry Wishes',
    'Another Sweet Year',
    'Birthday in Bloom',
  ],
  wedding: [
    'Together, Always',
    'Garden Ceremony',
    'Something Blue',
    'Love in the Sun',
    'A Lavender Promise',
  ],
};

const botanicalTemplate = {
  id: featuredCalendarId,
  cat: 'calendar',
  categoryName: '个性日历',
  name: '冬青水彩',
  style: paperCalendar.style.name,
  palette: 0,
  calendar: paperCalendar,
};

const annual = {
  ...botanicalTemplate, id: 'calendar-seasons', name: '四季来信', annual: true,
  style: '十二个月',
};
const extras = [annual,...['A Year of Little Joys','Everyday in Bloom','Twelve Blue Days','365 Sunlit Days','Dear Future Me'].map((name,palette)=>({
  id:'calendar-'+palette, name, cat:'calendar', categoryName:'个性日历', palette, style:styles[palette], demo:true
}))];
annual.demo = true;
export const templates = [
  botanicalTemplate,
  ...calendarDesigns,
  ...categories.filter(({ id }) => names[id]).flatMap((category) =>
    names[category.id].map((name, palette) => ({
      id: `${category.id}-${palette}`,
      cat: category.id,
      categoryName: category.name,
      name,
      style: styles[palette],
      palette,
    })),
  ),
];

export const studioExtras = extras;
export const singles = templates.filter((t) => t.cat === 'calendar');
export const singleProducts = singles.map(({ id, name }) => ({
  id, name, kind: 'single', price: singlePrice, slots: [id], available: true,
}));

export function templateById(id) {
  return templates.find(template=>template.id===id);
}

export function studioTemplateById(id) {
  return [...templates,...extras].find((template) => template.id === id);
}

export function findTemplates({
  category = 'all',
  style = 'all',
  query = '',
} = {}) {
  const search = query.trim().toLowerCase();
  return templates.filter(
    (template) =>
      (category === 'all' || template.cat === category) &&
      (style === 'all' || template.style === style) &&
      `${template.name} ${template.style} ${template.categoryName}`
        .toLowerCase()
        .includes(search),
  );
}

export function escapeMarkup(value) {
  const entities = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  };
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) => entities[character],
  );
}

const sampleText = {
  card: {
    name: 'Sophie',
    title: 'Happy Birthday',
    message: 'May your days be filled with little wonders.',
    sender: 'With love, Emma',
    age: '21',
  },
  calendar: {
    name: 'Little moments',
    title: 'A year of little joys',
    message: 'Make room for beautiful things.',
    sender: '',
    date: '',
  },
  wedding: {
    name: 'Emma & James',
    title: 'Together, always',
    message: 'Please join us to celebrate our wedding.',
    sender: 'The Garden House · 4:00 PM',
    age: '',
  },
};

const wishes = ['把第一场雪藏进信里。','和喜欢的人分一块甜点。','在窗边等一朵花开。','把午后留给野餐。','去看海，去吹风。','给夏天写一张明信片。','沿着灯塔走到日落。','把生日过成一场派对。','收好夏末的最后一朵花。','给秋天泡一杯热茶。','围坐在灯下，慢慢吃饭。','谢谢这一年的每一次相遇。'];
const motifs = ['winter-botanical.png','party-scrapbook.svg','plum-thread.svg','garden-table.svg','tidal-light.svg','amber-cup.svg','tidal-light.svg','party-scrapbook.svg','plum-thread.svg','amber-cup.svg','garden-table.svg','winter-botanical.png'];
export const seasonalArt = motifs.map(file => new URL('../../assets/calendars/' + file, import.meta.url).href);
const inks = ['694752','a34e49','ab5262','466847','30766e','97612e','335978','a54f36','884566','98502e','405947','94373e'];
export function defaults(template) {
  return {
    palette: template.palette,
    photo: '',
    zoom: 100,
    offsetX: 0,
    offsetY: 0,
    year: new Date().getFullYear() + 1,
    month: 0,
    date: '2027-06-12',
    font: 'Georgia',
    size: 100,
    decor: true,
    ...sampleText[template.cat],
    ...template.calendar?.defaults,
    ...(template.annual ? {message:wishes[0], headingColor:'#'+inks[0], months:wishes.map((message,i)=>({message,headingColor:'#'+inks[i]}))} : {}),

  };
}

export function textFields(template) {
  const category = template.cat;
  const isCalendar = category === 'calendar';
  const fields = [
    { key: 'title', label: '标题' },
    { key: 'name', label: isCalendar ? '专属名称' : '姓名 / 主角' },
  ];

  if (category === 'card') {
    fields.push({ key: 'age', label: '年龄（可留空）' });
  }
  if (isCalendar || category === 'wedding') {
    fields.push({
      key: 'date',
      label: isCalendar ? '重要日期（可选）' : '纪念日期',
      type: 'date',
    });
  }
  if (isCalendar) {
    fields.push({ key: 'year', label: '年份', type: 'number' });
  }
  fields.push({ key: 'message', label: '寄语 / 祝福', type: 'textarea' });
  if (!isCalendar) {
    fields.push({ key: 'sender', label: '署名 / 附加信息' });
  }
  return fields;
}
