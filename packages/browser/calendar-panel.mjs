import { monthData } from '../core/calendar.mjs?v=layout2';
import { fontPicker } from './font-picker.mjs?v=layout2';
import { escapeMarkup as e } from '../core/catalog.mjs?v=layout2';
import { layoutPanel } from './layout-panel.mjs?v=layout2';

const tabs = [
  ['photo', '图片'],
  ['text', '文字'],
  ['calendar', '日历'],
  ['effects', '效果'],
];

export function showCalendarTab(tab, root = document) {
  root.querySelectorAll('[data-calendar-group]').forEach((group) => {
    group.hidden = group.dataset.calendarGroup !== tab;
  });
  root.querySelectorAll('.calendar-tabs button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
  });
}

function field(title, key, input) {
  return `<label class="calendar-field" for="f-${key}"><span>${title}</span>${input}</label>`;
}

function input(title, key, value, type = 'text', attributes = '') {
  return field(title, key, `<input id="f-${key}" type="${type}" value="${e(value)}" data-field="${key}" ${attributes}>`);
}

function select(title, key, value, options) {
  return field(title, key, `<select id="f-${key}" data-field="${key}">${options.map(([id, text]) =>
    `<option value="${e(id)}" ${String(value) === String(id) ? 'selected' : ''}>${e(text)}</option>`,
  ).join('')}</select>`);
}

function range(title, key, data, min, max) {
  return input(title, key, data[key], 'range', `min="${min}" max="${max}"`);
}

function typeControls(data, group, title, { min = 72, max = 132 } = {}) {
  return `<fieldset class="calendar-controls"><legend>${title}</legend><div class="calendar-columns">
    ${fontPicker(`${group}Font`, data[`${group}Font`], group === 'footer' ? 'sans-serif' : 'serif')}
    ${input('颜色', `${group}Color`, data[`${group}Color`], 'color')}
  </div>${range('大小', `${group}Size`, data, min, max)}</fieldset>`;
}

function styleControls(data, style, illustrationLabel, styleState) {
  const { available, pending, preview } = styleState;
  if (preview) return `<figure class="calendar-style-preview"><figcaption>${e(style.name)}预览</figcaption><img src="${e(preview)}" alt="生成的插画"><div class="calendar-inline">
    <button type="button" class="primary" data-action="apply-calendar-style">应用到日历</button>
    <button type="button" class="secondary" data-action="dismiss-calendar-style">取消预览</button>
  </div></figure>`;

  const fullPage = data.photoPlacement === 'background';
  const disabled = !available || !data.photo || fullPage || pending;
  const hints = [];
  if (!data.photo) hints.push('请先上传照片。');
  else if (fullPage) hints.push(`切换到「${e(illustrationLabel)}」可转换照片。`);
  if (!available) hints.push('当前页面未连接图片生成服务。');

  return `<div class="calendar-style-controls">
    <button type="button" class="secondary" data-action="calendar-style" aria-describedby="calendar-style-hint" ${disabled ? 'disabled' : ''}>${pending ? '正在生成…' : `转成${e(style.name)}`}</button>
    <small class="calendar-style-note" id="calendar-style-hint">${hints.join('') || '点击转换后，照片会发送给千问生成插画。'}</small>
  </div>`;
}

function photoPanel(data, { style, illustration: { label = '顶部插画位' } }, styleState) {
  const variants = [['original', '原图'], ['styled', style.name]];
  const illustration = data.photoPlacement !== 'background';
  return `<label class="upload" for="editor-photo">${data.photo ? '更换照片' : '上传照片'}
    <input type="file" id="editor-photo" accept="image/*" data-photo>
  </label>
  ${styleControls(data, style, label, styleState)}
  ${data.photo ? `<div class="calendar-inline">
    <button type="button" class="secondary" data-action="remove-photo">恢复模板插画</button>
  </div>
  ${illustration && data.styledPhoto ? select('使用图片', 'photoVariant', data.photoVariant, variants) : ''}
  ${select('照片位置', 'photoPlacement', data.photoPlacement, [['illustration', label], ['background', '整页背景']])}
  ${range('图片缩放', 'zoom', data, 100, 220)}
  ${range('水平裁切', 'offsetX', data, -100, 100)}
  ${range('垂直裁切', 'offsetY', data, -100, 100)}` : ''}`;
}

function datesPanel(data) {
  const { year, month } = monthData(data);
  const options = Array.from({ length: 12 }, (_, month) => [month, `${month + 1} 月`]);
  const days = data.highlights.map(({ date, label }) => `<li><button type="button" class="calendar-date-link" data-action="select-calendar-date" data-date="${date}">${date}${label ? ' · ' + e(label) : ''}</button><button type="button" class="calendar-date-remove" data-action="remove-calendar-highlight" data-date="${date}" aria-label="删除 ${date} 的标记">删除</button></li>`).join('');
  return `<div class="calendar-columns">
    ${input('年份', 'year', data.year, 'number', 'min="1900" max="2100" step="1"')}
    ${select('月份', 'month', data.month, options)}
    ${select('星期语言', 'locale', data.locale, [['en', '英语'], ['zh', '中文']])}
    ${select('一周从', 'weekStart', data.weekStart, [[0, '周日开始'], [1, '周一开始']])}
  </div>
  <label class="calendar-check"><input type="checkbox" ${data.adjacentDates ? 'checked' : ''} data-field="adjacentDates">显示相邻月份日期</label>
  <fieldset class="calendar-controls"><legend>重要日期</legend>
    <form data-calendar-highlight><div class="calendar-columns">
      ${field('日期', 'highlight-date', `<input id="f-highlight-date" name="date" type="date" value="${year}-${String(month + 1).padStart(2, '0')}-01" min="1900-01-01" max="2100-12-31" required>`)}
      ${field('备注（选填）', 'highlight-label', '<input id="f-highlight-label" name="label" type="text" placeholder="生日、纪念日…" maxlength="12">')}
    </div><button class="secondary" type="submit">保存日期标记</button></form>
    ${days ? `<ul class="calendar-date-list">${days}</ul>` : ''}
  </fieldset>`;
}

export function calendarPanel(template, data, activeTab, styleState, { layout = false } = {}) {
  const sections = layout ? [tabs[0], ['layout', '排版'], ...tabs.slice(1)] : tabs;
  const contents = {
    photo: photoPanel(data, template.calendar, styleState),
    layout: layout && activeTab === 'layout' ? layoutPanel(template) : '',
    text: `${input('副标题（选填）', 'title', data.title, 'text', 'maxlength="40"')}
      ${select('月份写法', 'monthFormat', data.monthFormat, [['long', 'January'], ['chinese', '1 月'], ['numeric', '01']])}
      ${typeControls(data, 'heading', '月份标题')}${range('标题垂直位置', 'headingOffset', data, -22, 22)}
      ${typeControls(data, 'grid', '日期网格', { min: 82, max: 110 })}
      <div class="calendar-columns">${range('日期水平位置', 'gridX', data, -22, 22)}${range('日期垂直位置', 'gridY', data, -22, 22)}</div>
      ${input('页脚寄语', 'message', data.message, 'text', 'maxlength="65"')}${typeControls(data, 'footer', '寄语样式')}`,
    calendar: datesPanel(data),
    effects: data.photo && data.photoPlacement === 'background'
      ? range('日期区模糊（可选）', 'backgroundBlur', data, 0, 12)
      : `${range('纸纹强度', 'paperTexture', data, 0, 100)}${range('图片模糊', 'blur', data, 0, 12)}`,
  };
  return `<div class="calendar-tabs" role="group" aria-label="日历编辑面板">${sections.map(([id, title]) => `<button type="button" data-action="editor-tab" data-tab="${id}" aria-pressed="${id === activeTab}">${title}</button>`).join('')}</div>
    ${sections.map(([id, title]) => `<section class="calendar-panel-group" data-calendar-group="${id}" aria-label="${title}" ${id === activeTab ? '' : 'hidden'}>${contents[id]}</section>`).join('')}`;
}
