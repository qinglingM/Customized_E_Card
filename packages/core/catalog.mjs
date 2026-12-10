export const categories = [
  { id: 'card', name: '生日贺卡', bg: '#efdfda' },
  { id: 'calendar', name: '个性日历', bg: '#e3e6d9' },
  { id: 'wedding', name: '婚礼请柬', bg: '#ede8d9' },
  { id: 'magazine', name: '主角杂志', bg: '#e7dce7' },
  { id: 'poster', name: '纪念海报', bg: '#dfe6e7' },
  { id: 'postcard', name: '明信片', bg: '#f1e4cf' },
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
];
export const fonts = ['Georgia', 'Arial', 'Courier New'];
export const templatePrice = '¥9.90';

const names = {
  card: [
    'Make a Wish',
    'A Little Birthday',
    'Blueberry Wishes',
    'Another Sweet Year',
    'Birthday in Bloom',
  ],
  calendar: [
    'A Year of Little Joys',
    'Everyday in Bloom',
    'Twelve Blue Days',
    '365 Sunlit Days',
    'Dear Future Me',
  ],
  wedding: [
    'Together, Always',
    'Garden Ceremony',
    'Something Blue',
    'Love in the Sun',
    'A Lavender Promise',
  ],
  magazine: [
    'The Main Character',
    'The Sunday Edit',
    'After Hours',
    'Golden Girl',
    'Dream Issue',
  ],
  poster: [
    'Our Little Story',
    'Days Worth Keeping',
    'Somewhere With You',
    'Golden Memories',
    'To the Moon',
  ],
  postcard: [
    'With Love From',
    'Slow Days',
    'Wish You Were Here',
    'A Sunny Hello',
    'Letters to You',
  ],
};

export const templates = categories.flatMap((category) =>
  names[category.id].map((name, palette) => ({
    id: `${category.id}-${palette}`,
    cat: category.id,
    categoryName: category.name,
    name,
    style: styles[palette],
    palette,
  })),
);

export function templateById(id) {
  return templates.find((template) => template.id === id);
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
  magazine: {
    name: 'SOPHIE',
    title: 'THE GOOD LIFE',
    message: 'A little more magic, a little more me.',
    sender: 'THE SPECIAL EDITION',
    age: '01',
  },
  poster: {
    name: 'Us, always',
    title: 'A moment to remember',
    message: 'All the little things became the big things.',
    sender: 'Our little universe',
  },
  postcard: {
    name: 'Somewhere beautiful',
    title: 'Wish you were here',
    message: 'Thinking of you from a little corner of the world.',
    sender: 'With love',
  },
};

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
    font: fonts[0],
    size: 100,
    decor: true,
    ...sampleText[template.cat],
  };
}

export function textFields(template) {
  const category = template.cat;
  const isCalendar = category === 'calendar';
  const fields = [
    { key: 'title', label: '标题' },
    { key: 'name', label: isCalendar ? '专属名称' : '姓名 / 主角' },
  ];

  if (category === 'card' || category === 'magazine') {
    fields.push({
      key: 'age',
      label: category === 'card' ? '年龄（可留空）' : '期号',
    });
  }
  if (isCalendar || category === 'wedding' || category === 'poster') {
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
