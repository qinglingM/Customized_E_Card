// Months match the 1-based collection slots. Each painting reserves its own
// space for the title, date grid and photo. Optional palettes tint the paper
// and text, while the series supplies the typography and calendar settings.
const masters = {
  'calendar-fig-table': {
    1: { art: 'fig-table-almond', name: '无花果瓷盘', paper: '#fae7c3' },
    2: { art: 'fig-apple-pie-rose', paper: '#f7c2c7', name: '苹果派', x: 180, y: 78, width: 264, photo: [56, 294, 266, 185] },
    3: { art: 'fig-apple-branch-spring', paper: '#d9f19c', name: '苹果花枝', x: 228, y: 302, width: 222, photo: [52, 28, 260, 165] },
    4: { art: 'fig-pear-bowl-jade', paper: '#a3e5d5', name: '青梨果碗', x: 136, y: 303, width: 230, photo: [79, 31, 252, 161] },
    5: { art: 'fig-avocado-toast-vanilla', paper: '#fde998', name: '牛油果吐司', x: 180, y: 221, width: 264, photo: [82, 14, 245, 131] },
    6: { art: 'fig-cherry-glass-lilac', paper: '#d3cbf4', name: '樱桃冰饮', x: 231, y: 77, width: 215, photo: [79, 319, 248, 146] },
    7: {
      art: 'fig-lychee', name: '盛夏荔枝', x: 194, y: 205, width: 246, photo: [55, 15, 265, 132],
      paper: '#ace8c9', headingColor: '#922445', gridColor: '#184836',
    },
    8: {
      art: 'fig-mangosteen', name: '紫玉山竹', x: 121, y: 60, width: 218, footerWidth: 158, photo: [76, 272, 248, 172],
      paper: '#fddc72', headingColor: '#60254e', gridColor: '#393142',
    },
    9: {
      art: 'fig-sweet-peppers', name: '三色彩椒', x: 214, y: 310, width: 240, photo: [18, 28, 224, 164],
      paper: '#dfc3f7', headingColor: '#71264e', gridColor: '#33305c',
    },
    10: {
      art: 'fig-passionfruit', name: '百香果与花', x: 220, y: 111, width: 232, headingWidth: 167, photo: [60, 324, 244, 149],
      paper: '#fdc0a4', headingColor: '#602754', gridColor: '#483039',
    },
    11: {
      art: 'fig-pomegranate', name: '红心石榴', x: 134, y: 289, width: 224, footerWidth: 175, photo: [63, 24, 265, 165],
      paper: '#fbdfb2', headingColor: '#8a2232', gridColor: '#473329',
    },
    12: {
      art: 'fig-blood-orange', name: '血橙暖茶', x: 180, y: 83, width: 264, photo: [40, 302, 270, 153],
      paper: '#b7d3fa', headingColor: '#8c2936', gridColor: '#183c41',
    },
  },
};

export function monthMaster(template, month) {
  const master = masters[template.id]?.[month];
  if (!master) return { name: template.name, preview: template.calendar.illustration.src };
  return {
    ...master,
    preview: new URL('../../assets/calendars/' + master.art + '.png', import.meta.url).href,
  };
}

export function monthlyCalendar(template, month, src) {
  const base = masters[template.id]
    ? { ...template.calendar, masterTemplate: template.id, masterMonth: month }
    : template.calendar;
  const master = monthMaster(template, month);
  const illustration = { ...base.illustration, src: src || master.preview };
  if (!master.art) return { ...base, illustration };
  const { x, y, width, photo, paper, headingColor, gridColor } = master;
  const painted = {
    ...base,
    illustration,
    paper: paper ?? base.paper,
    defaults: {
      ...base.defaults,
      headingColor: headingColor ?? base.defaults.headingColor,
      gridColor: gridColor ?? base.defaults.gridColor,
      footerColor: gridColor ?? base.defaults.footerColor,
    },
    // The painted masters contain no printed dates, including January.
    artwork: { patches: [] },
  };
  // January keeps the original template's exact type and photo geometry.
  if (!photo) return painted;
  const [photoX, photoY, photoWidth, photoHeight] = photo;
  return {
    ...painted,
    illustration: { ...illustration, x: photoX, y: photoY, width: photoWidth, height: photoHeight },
    heading: { ...base.heading, x, y, width: master.headingWidth ?? width, year: [x, 18], subtitle: [x, 32] },
    grid: { ...base.grid, x, y: y + 53, width },
    footer: { ...base.footer, x, y: y + 175, width: master.footerWidth ?? Math.min(width, base.footer.width) },
  };
}
