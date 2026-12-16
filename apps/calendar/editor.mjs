import { escapeMarkup as e, templateById } from '../../packages/core/catalog.mjs?v=layout2';
import { calendarArt } from '../../packages/core/calendar-art.mjs?v=layout2';
import { createStudio } from '../../packages/core/studio.mjs?v=year3';
import { compose, withEvents, months, pad } from '../../packages/core/series.mjs?v=layout2';
import { calendarPanel } from '../../packages/browser/calendar-panel.mjs?v=layout2';
import {
  createFontPicker,
  loadSelectedFontLabels,
  updateFontLabel,
} from '../../packages/browser/font-picker.mjs?v=layout2';
import { loadArtworkFonts, missingCharactersMessage } from '../../packages/browser/font-library.mjs?v=year3';
import { downloadArtwork, preparePhoto } from '../../packages/browser/media.mjs?v=year3';

import { bindLayoutPanel } from '../../packages/browser/layout-panel.mjs?v=layout2';
import { defaultLayout } from '../../packages/core/calendar-layout.mjs?v=layout2';
import { stylePatch } from '../../packages/core/calendar-sync.mjs?v=layout2';
import { monthlyDraft } from './drafts.mjs?v=year3';

function neutral() {
  const t = structuredClone(templateById('calendar-paper-botanical'));
  t.name = '基础日历';
  t.id = 'basic';
  t.calendar.illustration = {
    ...t.calendar.illustration,
    src: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E',
    x: 70,
    y: 36,
    width: 220,
    height: 186,
  };
  t.calendar.defaults.message = '';
  return t;
}
export async function mountCalendar(ctx) {
  const { root, data, api, modal, popup, notify, collection: c, isCurrent } = ctx;
  const now = new Date();
  const y = ctx.year || data.settings?.year || now.getFullYear(),
    m = ctx.month || data.settings?.month || now.getMonth() + 1;
  if (!Number.isInteger(y) || y < 1900 || y > 2100 || !months.includes(m)) throw Error('请选择有效年月');
  const prefix = y + '-' + pad(m) + '-';
  const s = c?.slots[m - 1];
  const owned = s && data.rights.includes(s.id);
  const trial = Boolean(s && !owned);
  const template = s
    ? compose(
        c,
        s,
        owned && !c.source ? '/api/calendar/art/' + s.id : s.preview || neutral().calendar.illustration.src,
      )
    : neutral();
  const key = [data.user?.id || 'guest', template.id, y, m];
  let local, guest;
  try {
    local = await monthlyDraft(key);
    if (data.user && !local) guest = await monthlyDraft(['guest', template.id, y, m]);
  } catch {
    notify('无法读取本机草稿，请检查浏览器存储权限');
  }
  if (!isCurrent()) return;
  const remote=owned && !!data.user && !c?.demo;
  const request = {
    collection: remote ? c.id : '',
    year: y,
    month: m,
    weekStart: data.settings?.weekStart ?? template.calendar.defaults.weekStart,
  };
  const model = data.user
    ? await api('month', { ...request, remember: !trial&&!c?.demo })
    : { events: [], data: {} };
  if (!remote && local) model.data = local;
  if (ctx.migrated?.months && !remote) {
    for(const n of months) {
      const target=[key[0],c.slots[n-1].id,y,n];
      if(n!==m && !await monthlyDraft(target)) await monthlyDraft(target,{...ctx.migrated.months[n-1],year:y,month:n-1});
    }
  }
  if (ctx.migrated) {
    if(!local && !remote) model.data=ctx.migrated;
    else guest=ctx.migrated;
  }
  if (!isCurrent()) return;
  if (remote && !model.slot) throw Error('该月的授权已变化，请刷新后重试');
  const events = model.events;
  const studio = createStudio(
    {
      load: (k) =>
        k === 'drafts'
          ? [
              {
                template: template.id,
                id: 'current',
                data: { weekStart: request.weekStart, ...model.data, year: y, month: m - 1 },
              },
            ]
          : [],
      save: () => true,
    },
    () => template,
  );
  studio.open(template.id, 'current');
  const value = () => studio.editing.data;
  let dirty = Boolean(ctx.migrated && !remote && !local),
    tab = ctx.activeTab || 'photo',
    include = true,
    saving = Promise.resolve(),
    timeout,
    version = model.version;
  let style = { available: owned && data.styleEnabled },
    photoRequest = 0;
  const controller = new AbortController();
  const bindings = { signal: controller.signal };
  const $ = (sel) => root.querySelector(sel);
  const picker = createFontPicker({
    apply(field, choice, name) {
      if (!isCurrent()) return;
      const patch = { [field]: choice };
      if (field === 'headingFont' && ['handwritten', 'serif'].includes(value().headerStyle)) patch.headerStyle = '';
      if (field === 'gridFont' && value().gridStyle === 'handwritten') patch.gridStyle = '';
      change(patch);
      updateFontLabel($('[data-font-field="' + field + '"]'), name);
    },
  });
  const allOwned = c?.slots.every((slot) => data.rights.includes(slot.id));
  const mixedRights = c && !allOwned && c.slots.some((slot) => data.rights.includes(slot.id));
  root.innerHTML = `<div class="row bar">
    <div class="tools editor-switch">
    ${s ? '<a class="back" href="#detail/' + c.id + '/' + m + '" aria-label="返回' + e(c.name) + '系列详情">←</a>' : ''}
    <select id="series" aria-label="切换系列"><option value="basic">基础日历</option>${data.collections
      .filter(
        (x) => x === c || ctx.listed(x) || x.slots.some((a) => data.rights.includes(a.id)),
      )
      .map(
        (x) =>
          '<option value="' +
          x.id +
          '" ' +
          (x === c ? 'selected' : '') +
          '>' +
          e(x.name) +
          (data.rights.includes(x.slots[m - 1].id) ? '' : ' · 试编辑') +
          '</option>',
      )
      .join('')}</select></div>
    <div class="tools editor-month">
      <button data-nav="-1" aria-label="上个月">‹</button><b>${y} 年 ${m} 月</b><button data-nav="1" aria-label="下个月">›</button>
      <button id="today">今天</button>
    </div>
    <div class="tools editor-actions"><button data-undo="-1">撤销</button><button data-undo="1">重做</button><button id="reset">重置</button>
    <button class="outline" id="see-year">全年预览</button>
    <button class="outline" id="save">保存草稿</button>${trial ? '<a class="primary" href="#detail/' + c.id + '/' + m + '">' + (data.products.some((p) => p.available && p.id === s.id) ? '购买该月' : '返回系列') + '</a>' : '<button class="primary" id="export">导出</button>'}</div></div>
    <div class="year-tools">
    ${!owned ? '<p class="fine">' + (trial ? (s.preview ? '试编辑 · 正式应用和导出需解锁该月。' : '本月可上传自己的照片或编辑排版。') : '') + ' 照片和排版按年月自动保存在此浏览器。</p>' : '<span class="editor-unlocked">✓ ' + (allOwned ? '整套已解锁' : '本月已解锁') + '</span>'}
    <div class="tools">
    ${(owned && local) || guest ? '<button class="outline" id="restore-trial">载入本机' + (guest ? '访客' : '试编辑') + '草稿</button>' : ''}
    ${owned?'<button id="apply-month">应用到我的日历</button>':''}
    <button id="see-mix">我的年度组合</button></div></div>
    <div id="year-strip" role="group" aria-label="${y} 年月份">${months.map(n => {
      const status = !c ? '自由编辑' : data.rights.includes(c.slots[n-1].id) ? '已解锁' : '试编辑';
      return `<button data-month="${n}" aria-pressed="${n===m}" aria-label="编辑 ${n} 月" title="${n} 月 · ${status}">
        <span class="mini" aria-hidden="true"></span><b>${n} 月</b>${mixedRights ? '<small>' + status + '</small>' : ''}</button>`;
    }).join('')}</div>
    <div class="work"><aside class="box calendar-panel">
      <h2>日历排版</h2><div id="panel"></div>
      <button class="outline" id="copy-style">样式应用到全年</button>
      ${!owned ? '<button id="clear-local" type="button">清除本月草稿</button>' : ''}
    </aside>
    <div class="stage" data-trial="${trial}"><div id="canvas"></div><small id="fontstate"></small></div>
    <aside class="box agenda"><div class="row"><h2>本月安排</h2><button id="add">${data.user ? '＋ 添加' : '＋ 添加标记'}</button></div><div id="events"></div>
    ${data.user ? '<label class="check"><input id="include" type="checkbox" checked> 预览和导出包含事件</label><p class="fine">点击日期添加安排，或在「日历」中编辑短标记。一天有多项安排时，画面显示首项与其余项数。</p>' : '<p class="fine">点击日期即可添加或编辑标记。登录后可管理个人事件。</p>'}<div id="saved" role="status"></div></aside></div>`;
  const storageOwner=data.user?.id||'guest';
  const sourceFor=(collection,slot)=>collection.source||!data.rights.includes(slot.id)
    ? slot.preview||neutral().calendar.illustration.src : '/api/calendar/art/'+slot.id;
  const cache=new Map();
  async function pageRecord(n,collection=c) {
    const slot=collection?.slots[n-1];
    const t=slot?compose(collection,slot,sourceFor(collection,slot)):neutral();
    if(n===m && collection===c) return {t,fields:value(),events};
    const granted=slot&&!collection.demo&&data.rights.includes(slot.id)&&data.user;
    const localKey=[storageOwner,t.id,y,n];
    const record=granted?await api('month',{...request,collection:collection.id,month:n}):{data:await monthlyDraft(localKey)};
    if(granted&&record.slot!==slot.id) throw Error('月份授权已变化，请刷新');
    const fields={...t.calendar.defaults,weekStart:data.settings?.weekStart ?? t.calendar.defaults.weekStart,...record.data,year:y,month:n-1};
    return {t,fields,events:record.events||[],version:record.version,granted,localKey};
  }
  const strip=$('#year-strip');
  function thumbnail(n) {
    const box=strip.querySelector('[data-month="'+n+'"] .mini');
    const record=cache.get(n);
    if(!record) return;
    const raw=n===m?value():record.fields;
    const fields=include ? withEvents(raw,record.events) : raw;
    box.innerHTML=calendarArt(record.t,{...fields,paperTexture:0},'year-thumb-'+n);
  }
  async function refreshStrip() {
    for(const n of months) {
      if(!isCurrent()) return;
      const record=await pageRecord(n);
      if(!isCurrent()) return;
      cache.set(n,record);
      thumbnail(n);
    }
  }
  function copyStyle() {
    modal(`<h2>样式应用到全年</h2>
      <form class="year-style">
        <p>将 ${m} 月的样式应用到 ${y} 年其余 11 个月。各月插画、照片、寄语和日期标记会保留。</p>
        <label><input type="radio" name="scope" value="fonts" checked>
          <span><b>只同步字体和颜色</b><small>保留各月的字号、版式和位置</small></span></label>
        <label><input type="radio" name="scope" value="grid">
          <span><b>只同步日期网格</b><small>包含日期样式、星期语言和每周起始日，位置不变</small></span></label>
        <label><input type="radio" name="scope" value="complete">
          <span><b>同步完整排版</b><small>覆盖各月标题和日期的位置，可能遮挡插画</small></span></label>
        <div class="tools"><button type="button" class="outline" data-current>只改本月</button>
          <button class="primary" type="submit">应用到全年</button></div>
        <small role="status"></small>
      </form>`);
    const form=popup.querySelector('.year-style');
    form.querySelector('[data-current]').onclick=()=>popup.close();
    form.onsubmit=async ev=>{
      ev.preventDefault();
      const scope=form.elements.scope.value;
      const status=form.querySelector('[role=status]');
      const controls=popup.querySelectorAll('button,input');
      const preventClose=event=>event.preventDefault();
      popup.addEventListener('cancel',preventClose);
      controls.forEach(el=>el.disabled=true);
      let count=0;
      try {
        await save();
        const source=value();
        for (const n of months) {
          if(n===m) continue;
          if(!isCurrent()) return;
          status.textContent='正在更新 '+n+' 月…';
          const r=await pageRecord(n);
          if(!isCurrent()) return;
          const fields={...r.fields,...stylePatch(template,source,scope,r.fields)};
          if(r.granted) await api('save',{actor:data.user.id,year:y,slot:r.t.id,data:fields,version:r.version});
          else await monthlyDraft(r.localKey,fields);
          count++;
          cache.set(n,{...r,fields});
          thumbnail(n);
        }
        if(!isCurrent()) return;
        popup.close();
        notify(scope==='complete'?'全年排版已更新，请在全年预览中检查位置':'样式已应用到全年，各月的位置已保留');
      } catch(err) {
        status.textContent='已更新 '+count+' 个月。'+err.message;
      } finally {
        popup.removeEventListener('cancel',preventClose);
        controls.forEach(el=>el.disabled=false);
      }
    };
  }
  async function applyMonth() {
    await save();
    await monthlyDraft([storageOwner,'chosen',y,m],c.id);
    notify('已将 '+c.name+' 应用到 '+y+' 年 '+m+' 月');
  }
  async function previewYear(mixed=false) {
    await save();
    const list=[];
    for(const n of months) {
      const choice=mixed?await monthlyDraft([storageOwner,'chosen',y,n]):null;
      const source=mixed?data.collections.find(x=>x.id===choice&&data.rights.includes(x.slots[n-1].id)):c;
      const r=await pageRecord(n,source||null);
      if(!isCurrent()) return;
      const fields=include ? withEvents(r.fields,r.events) : r.fields;
      list.push(`<a href="#calendar/${source?.id||'basic'}/${y}/${n}">${calendarArt(r.t,fields,'preview-'+n)}<span>${n} 月 · ${e((!mixed && source?.source && source.slots[n-1].name) || source?.name || '基础日历')}</span></a>`);
    }
    modal(`<h2>${y} 年 · ${e(mixed?'我的日历':c?.name||'基础日历')}</h2><div class="preview-year">${list.join('')}</div>`);
    popup.querySelectorAll('a').forEach(a=>a.onclick=()=>popup.close());
    void loadArtworkFonts(popup).catch(()=>notify('字体未能完整加载'));
  }
  void refreshStrip().catch(err=>notify(err.message));
  function view() {
    thumbnail(m);
    const canvas = $('#canvas');
    canvas.innerHTML = calendarArt(template, include ? withEvents(value(), events) : value(), 'live');
    const svg = canvas.firstChild;
    loadArtworkFonts(canvas)
      .then((chars) => {
        if (svg.isConnected) $('#fontstate').textContent = missingCharactersMessage(chars);
      })
      .catch(() => notify('字体加载失败'));
  }
  function panel() {
    $('#panel').innerHTML = calendarPanel(template, value(), tab, style, { layout: true });
    loadSelectedFontLabels(root);
    $('#f-highlight-date').min = prefix + '01';
    $('#f-highlight-date').max = prefix + pad(new Date(Date.UTC(y, m, 0)).getUTCDate());
  }
  function agenda() {
    const entries = data.user ? events : value().highlights;
    $('#events').innerHTML = entries.map((item, i) => {
      const date = e(item.date);
      const weekday = '日一二三四五六'[new Date(item.date).getUTCDay()];
      const action = data.user ? `data-event="${i}"` : `data-action="select-calendar-date" data-date="${date}"`;
      const color = /^#[0-9a-f]{6}$/i.test(item.color) ? ` style="border-inline-start: 3px solid ${item.color}"` : '';
      const time = (item.start || '') + (item.end ? ' – ' + item.end : '');
      return `<button class="event" ${action}${color}>
        <time datetime="${date}" title="${date}"><span>${date.slice(-2)}</span><small>周${weekday}</small></time>
        <span><b>${e(item.title || item.label || '重要日期')}</b>
          ${time ? '<small>' + e(time) + '</small>' : ''}
          ${item.description ? '<small>' + e(item.description) + '</small>' : ''}
        </span></button>`;
    }).join('') || '<p>这个月还没有安排。</p>';
    view();
  }
  function updateStatus(message, state = '') {
    if (!isCurrent()) return;
    const status = $('#saved');
    status.dataset.state = state;
    status.textContent = message;
  }
  function save() {
    clearTimeout(timeout);
    saving = saving
      .catch(() => {})
      .then(async () => {
        if (!dirty) return;
        const snapshot = value();
        updateStatus('正在保存…');
        try {
          if (!remote) {
            await monthlyDraft(key, snapshot);
            dirty = value() !== snapshot;
            updateStatus(dirty ? '有新改动' : '已保存到本机', dirty ? '' : 'saved');
            return;
          }
          const result = await api('save', {
            actor: data.user.id,
            year: y,
            slot: s.id,
            data: snapshot,
            version,
          });
          version = result.version;
          dirty = value() !== snapshot;
          updateStatus(dirty ? '有新改动' : '已保存到账号', dirty ? '' : 'saved');
        } catch (err) {
          updateStatus('未保存 · ' + err.message, 'error');
          throw err;
        }
      });
    return saving;
  }
  function changed() {
    agenda();
    dirty = true;
    updateStatus('有新改动');
    clearTimeout(timeout);
    timeout = setTimeout(() => save().catch((err) => notify(err.message)), 400);
  }
  function change(patch) {
    studio.changeFields(patch);
    changed();
  }
  async function move(year, month, id = c?.id || 'basic') {
    if (year < 1900 || year > 2100 || !months.includes(month)) return;
    await save();
    if (isCurrent()) location.hash = 'calendar/' + id + '/' + year + '/' + month;
  }
  function editMarker(date = prefix + '01') {
    tab = 'calendar';
    panel();
    $('#f-highlight-date').value = date;
    $('#f-highlight-label').value = value().highlights.find((h) => h.date === date)?.label || '';
    $('#f-highlight-label').focus();
  }
  function eventDialog(item = {}) {
    if (!data.user) return editMarker(item.date);
    modal(`<h2>${item.id ? '编辑事件' : '添加事件'}</h2><form>
      <label>标题<input name="title" maxlength="100" required value="${e(item.title)}"></label>
      <label>日期<input type="date" required name="date" min="1900-01-01" max="2100-12-31" value="${item.date || prefix + '01'}"></label>
      <div class="calendar-columns"><label>开始<input name="start" type="time" value="${item.start || ''}"></label><label>结束<input name="end" type="time" value="${item.end || ''}"></label></div>
      <label>个人记录<textarea name="description" maxlength="2000">${e(item.description)}</textarea></label>
      <label>标记颜色<input type="color" name="color" value="${item.color || '#965342'}"></label>
      <button class="primary">保存事件</button>${item.id ? '<button type="button" id="delete">删除事件</button>' : ''}<small class="error"></small></form>`);
    async function submit(remove) {
      try {
        const input = Object.fromEntries(new FormData(popup.querySelector('form')));
        if (remove && !confirm('确认删除该事件？')) return;
        await api(remove ? 'delete-event' : 'event', { ...input, id: item.id });
        events.splice(0, events.length, ...(await api('month', request)).events);
        if (isCurrent()) {
          popup.close();
          agenda();
          notify(remove ? '事件已删除' : '已保存至 ' + input.date);
        }
      } catch (err) {
        popup.querySelector('.error').textContent = err.message;
      }
    }
    popup.querySelector('form').onsubmit = (ev) => {
      ev.preventDefault();
      submit(false);
    };
    if (item.id) popup.querySelector('#delete').onclick = () => submit(true);
  }
  async function download(format) {
    await save();
    const annual = format === 'calendar';
    if (trial) throw Error('解锁该月份后可以导出');
    if (remote) await api('export', { ...request, annual });
    if (annual && !allOwned) throw Error('仅完整系列可导出全年');
    const pages = [],
      assets = [];
    for (const n of annual ? months : [m]) {
      const slot = c?.slots[n - 1];
      const {t,fields:d,events:pageEvents}=await pageRecord(n);
      pages.push(calendarArt(t, include ? withEvents(d, pageEvents) : d, 'out-' + n));
      if(t.annual) assets.push(slot.preview);
      else if (!d.photo || (t.calendar.artwork && d.photoPlacement!=='background')) assets.push(t.calendar.illustration.src);
    }
    const filename =
      (owned ? c.id : 'calendar') +
      '-' +
      y +
      (annual ? '.html' : '-' + pad(m) + '.' + (format === 'jpeg' ? 'jpg' : format));
    if (format === 'print') {
      await loadArtworkFonts($('#canvas'));
      window.print();
    } else
      await downloadArtwork(format, {
        pages: annual ? pages : undefined,
        svg: pages[0],
        filename,
        assets,
        width: 1080,
        height: template.calendar.height*3,
      });
  }
  function exportsDialog() {
    modal(
      '<h2>导出 ' +
        y +
        ' 年 ' +
        m +
        ' 月</h2><p>' +
        (include ? '包含事件' : '不含事件') +
        '</p><div class="stack">' +
        Object.entries({
          png: '高清 PNG · 1080 × '+template.calendar.height*3,
          jpeg: '高清 JPG',
          svg: 'SVG',
          print: '打印 / 存为 PDF',
          ...(allOwned ? { calendar: '全年 HTML 打印版' } : {}),
        })
          .map(([id, name]) => '<button class="outline" data-format="' + id + '">' + name + '</button>')
          .join('') +
        '</div>',
    );
    popup.querySelectorAll('[data-format]').forEach(
      (b) =>
        (b.onclick = async () => {
          popup.close();
          try {
            await download(b.dataset.format);
          } catch (err) {
            notify(err.message);
          }
        }),
    );
  }
  async function editPhoto(file) {
    const token = ++photoRequest;
    const photo = await preparePhoto(file, { calendar: true });
    if (isCurrent() && token === photoRequest) {
      style.preview = null;
      change({ photo, styledPhoto: '', photoVariant: 'original', zoom: 100, offsetX: 0, offsetY: 0 });
      panel();
    }
  }
  async function stylePhoto() {
    const photo = value().photo;
    style.pending = true;
    panel();
    try {
      const result = await fetch('/api/calendar-style', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ styleId: template.calendar.style.id, image: photo }),
        signal: controller.signal,
      });
      if (!result.ok) throw Error('暂时无法生成插画，请检查服务配置或额度');
      const preview = await preparePhoto(await (await fetch((await result.json()).image)).blob(), {
        calendar: true,
      });
      if (value().photo === photo) style.preview = preview;
    } finally {
      style.pending = false;
      if (isCurrent()) panel();
    }
  }
  root.addEventListener(
    'click',
    async (ev) => {
      const b = ev.target.closest('button,[data-action]');
      if (!b) return;
      const a = b.dataset;
      try {
        if (a.month) return await move(y,Number(a.month));
        if (b.id==='copy-style') return await copyStyle();
        if (b.id==='see-year') return await previewYear();
        if (b.id==='see-mix') return await previewYear(true);
        if (b.id==='apply-month') return await applyMonth();
        if (a.nav) {
          const d = new Date(Date.UTC(y, m - 1 + Number(a.nav), 1));
          await move(d.getUTCFullYear(), d.getUTCMonth() + 1);
        }
        if (b.id === 'today') await move(now.getFullYear(), now.getMonth() + 1);
        if (b.id === 'save') {
          if (!remote) dirty = true;
          await save();
          notify(remote ? '已保存到账号' : '已保存到本机');
        }
        if (b.id === 'clear-local' && !owned && confirm('删除本机保存的本月照片和排版？')) {
          clearTimeout(timeout);
          await saving.catch(() => {});
          await monthlyDraft(key, null);
          dirty = false;
          location.reload();
          return;
        }
        if (
          b.id === 'restore-trial' &&
          (local || guest) &&
          confirm(
            owned
              ? '用本机草稿替换本月排版和照片并保存到账号？可撤销。'
              : '用访客草稿替换本月排版和照片？可撤销。',
          )
        ) {
          change({ ...(ctx.migrated || local || guest), year: y, month: m - 1 });
          panel();
        }
        if (b.id === 'export') exportsDialog();
        if (b.id === 'add') eventDialog();
        if (a.event) eventDialog(events[Number(a.event)]);
        if (a.undo) {
          studio.historyStep(Number(a.undo));
          style.preview = null;
          panel();
          changed();
        }
        if (b.id === 'reset' && confirm('恢复本月模板默认排版？个人事件将保留。')) {
          photoRequest++;
          studio.changeFields({
            ...template.calendar.defaults,
            ...defaultLayout(template),
            year: y,
            month: m - 1,
            weekStart: value().weekStart,
            photo: '',
            styledPhoto: '',
            photoVariant: 'original',
            zoom: 100,
            offsetX: 0,
            offsetY: 0,
          });
          style.preview = null;
          panel();
          changed();
        }
        switch (a.action) {
          case 'editor-tab':
            tab = a.tab;
            ctx.rememberTab(tab);
            panel();
            break;
          case 'select-calendar-date':
            if (b.closest('#panel')) editMarker(a.date);
            else eventDialog({ date: a.date });
            break;
          case 'remove-calendar-highlight':
            studio.setCalendarHighlight(a.date, null);
            changed();
            panel();
            break;
          case 'choose-font':
            picker.open(b, a.fontField, value()[a.fontField]);
            break;
          case 'remove-photo':
            photoRequest++;
            style.preview = null;
            change({ photo: '', styledPhoto: '', photoVariant: 'original' });
            panel();
            break;
          case 'calendar-style':
            await stylePhoto();
            break;
          case 'apply-calendar-style':
            change({ styledPhoto: style.preview, photoVariant: 'styled' });
            style.preview = null;
            panel();
            break;
          case 'dismiss-calendar-style':
            style.preview = null;
            panel();
            break;
        }
      } catch (err) {
        notify(err.message);
      }
    },
    bindings,
  );
  root.addEventListener(
    'keydown',
    (ev) => {
      const date = ev.target.dataset.date;
      if (date && ev.target.closest('#canvas') && ['Enter', ' '].includes(ev.key)) {
        ev.preventDefault();
        eventDialog({ date });
      }
    },
    bindings,
  );
  root.addEventListener(
    'submit',
    (ev) => {
      if (!ev.target.matches('[data-calendar-highlight]')) return;
      ev.preventDefault();
      const { date, label } = ev.target.elements;
      studio.setCalendarHighlight(date.value, label.value);
      changed();
      panel();
    },
    bindings,
  );
  function field(el) {
    const k = el.dataset.field;
    if (!k || k === 'month' || k === 'year') return;
    const patch = { [k]: el.type === 'checkbox' ? el.checked : el.value };
    if (k === 'monthFormat' && ['uppercase','short','numeric','chinese','bilingual'].includes(value().headerStyle))
      patch.headerStyle = '';
    change(patch);
    if (k === 'photoPlacement') {
      style.preview = null;
      panel();
    }
  }
  root.addEventListener(
    'input',
    (ev) => {
      if (ev.target.tagName === 'INPUT' && ev.target.type !== 'checkbox') field(ev.target);
    },
    bindings,
  );
  root.addEventListener(
    'change',
    async (ev) => {
      const el = ev.target;
      try {
        if (el.id === 'include') {
          include = el.checked;
          for(const n of months) if(n!==m) thumbnail(n);
          view();
        }
        if (el.id === 'series') await move(y, m, el.value);
        if (el.dataset.photo !== undefined && el.files[0]) await editPhoto(el.files[0]);
        if (el.dataset.field === 'month') await move(y, Number(el.value) + 1);
        if (el.dataset.field === 'year' && el.validity.valid && el.value) await move(Number(el.value), m);
        if (el.type === 'checkbox' || el.tagName === 'SELECT') field(el);
        if (el.dataset.field === 'weekStart') {
          request.weekStart = Number(el.value);
          if (data.user && !trial && !c?.demo) await api('month', { ...request, remember: true });
        }
      } catch (err) {
        notify(err.message);
      }
    },
    bindings,
  );
  window.addEventListener(
    'beforeunload',
    (ev) => {
      if (dirty) {
        ev.preventDefault();
        ev.returnValue = true;
      }
    },
    bindings,
  );
  window.addEventListener(
    'pagehide',
    () => {
      if (!remote && dirty) save().catch(() => {});
    },
    bindings,
  );
  panel();
  agenda();
  bindLayoutPanel({root,template,getData:value,change,signal:controller.signal,notify});
  if(dirty) void save().catch(err=>notify(err.message));
  const active=strip.querySelector('[aria-pressed=true]');
  strip.scrollLeft=active.offsetLeft-strip.offsetLeft-strip.clientWidth/2+active.clientWidth/2;
  return () => {
    picker.destroy();
    controller.abort();
    clearTimeout(timeout);
    if (dirty) return save().catch((err) => notify(err.message));
  };
}
