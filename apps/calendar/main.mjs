import { priceCatalog, formatMoney } from '../../packages/core/pricing.mjs';
import {annuals,annualProducts,annualId,extendRights,selection,choiceId} from '../../packages/core/annual.mjs?v=layout2';
import { templates, studioTemplateById as templateById, studioExtras } from '../../packages/core/catalog.mjs?v=layout2';
import { createStudio } from '../../packages/core/studio.mjs?v=year3';
import { monthlyKeys, monthlyDraft } from './drafts.mjs?v=year3';
import { loadArtworkFonts } from '../../packages/browser/font-library.mjs?v=year3';
import { art as singleArt, landscape } from '../../packages/core/art.mjs?v=layout2';
import { escapeMarkup as e, singles, palettes, defaults, singlePrice } from '../../packages/core/catalog.mjs?v=layout2';
import { calendarArt } from '../../packages/core/calendar-art.mjs?v=layout2';
import { compose, starters, pad } from '../../packages/core/series.mjs?v=layout2';
import { mountCalendar } from './editor.mjs?v=cherry';
import { createStorage } from '../../packages/browser/storage.mjs?v=year3';
import { adminPage } from './admin.mjs?v=usd';

// Original creative templates use the same month editor, but keep local demo unlocks.
const demos=studioExtras.map(t=>{
  const original=defaults(t);
  const base=templateById('calendar-paper-botanical').calendar;
  const palette=palettes[t.palette];
  const graphic='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 314 204">'+landscape(0,0,314,204,palette,t.palette)+'</svg>');
  const calendar=t.calendar||{...base,height:480,paper:palette.bg,
    illustration:{x:23,y:23,width:314,height:204,src:graphic},
    heading:{x:180,y:289,size:35,year:[180,20],subtitle:[180,-42],italic:true},
    grid:{x:180,y:335,width:308,rowHeight:17,firstRow:22,dateSize:10,weekdaySize:10,rules:'none'},
    footer:{x:180,y:465,width:300},defaults:{...base.defaults,headingColor:palette.ink,gridColor:palette.ink,footerColor:palette.ink,
      title:original.title,message:original.message,paperTexture:0}};
  const id='demo-'+t.id;
  return {id,source:t.id,demo:true,status:'live',design:{...t,calendar},name:t.name,style:t.style,
    description:'本机体验，模拟解锁不会扣款。',preset:'paper-botanical',
    slots:Array.from({length:12},(_,i)=>({id:id+'-'+pad(i+1),month:i+1,name:t.name,
      preview:calendar.illustration.src,initial:original.months?.[i]}))};
});
// The original monthly sets and demos remain available to existing owners and drafts.
const hiddenIds = new Set([...starters, ...demos, ...annuals.filter(c => c.status === 'retired')].map(c => c.id));
const listed = c => !hiddenIds.has(c.id) && ['live', 'preview'].includes(c.status);
const collectionId=id=>demos.find(d=>d.source===id)?.id || annualId(id);
const root = document.querySelector('#root'),
  popup = document.querySelector('#popup');
const menuButton = document.querySelector('#menu-button');
const navigation = document.querySelector('#studio-nav');
const setMenu = open => menuButton.setAttribute('aria-expanded', String(open));
menuButton.addEventListener('click', event => {
  const open = menuButton.getAttribute('aria-expanded') !== 'true';
  setMenu(open);
  if (open && event.detail === 0) navigation.querySelector('a')?.focus();
});
document.addEventListener('click', event => {
  if (!menuButton.contains(event.target)) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menuButton.getAttribute('aria-expanded') === 'true') {
    setMenu(false);
    menuButton.focus();
  }
});
const storage = createStorage();
const studio = createStudio(storage);
const editURL = (id, draft, back = route) => templateById(id)?.cat==='calendar' && !draft
  ? '#detail/'+collectionId(id) : '?' + new URLSearchParams({
  edit:id, back, ...(draft ? {draft} : {})
});
function heart(id) {
  const on = storage.load('favorites').includes(id);
  const text = on ? '已收藏' : '收藏';
  return `<button type="button" class="save-heart" data-heart="${e(id)}" aria-pressed="${on}" title="${text}">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.7">
      <path d="M12 21C9 18 2 13 2 8.1C2 2.5 8.6 1.2 12 5.8C15 1.2 22 2.5 22 8.1C22 13 15 18 12 21Z"/>
    </svg><span>${text}</span></button>`;
}
function tile(t, draft) {
  const url = e(editURL(t.id,draft?.id));
  return `<article class="paper-card">
    <a class="collection" href="${url}"><div class="sheet">${singleArt(t,draft?.data,'tile-'+(draft?.id||t.id))}</div>
      <h2>${e(draft?.data.title || t.name)}</h2></a>
    ${heart(t.id)}
    <div class="row card-meta">${draft?`<button data-delete="${e(draft.id)}">删除草稿</button>`:
      route==='favorites' ? `<span>${t.cat==='wedding'?'婚礼请柬':'生日贺卡'}</span>` : ''}
      <a href="${url}">${draft?'继续编辑':'编辑'} →</a></div></article>`;
}
async function monthTile(actor, slot, year, month) {
  const c = data.collections.find(c => c.slots.some(s => s.id === slot));
  if (!c && slot !== 'basic') return '';
  const href = `#calendar/${c?.id || 'basic'}/${year}/${month}`;
  const title = e(c?.name || '基础日历');
  const source = c?.slots[month-1];
  const draft = await monthlyDraft([actor,slot,year,month]).catch(() => null);
  let preview = `<span class="month-number">${pad(month)}</span>`;
  if (draft && source?.preview && (c.source || owned(source))) {
    const template = compose(c,source);
    const fields = { ...template.calendar.defaults, ...draft, year, month:month-1, paperTexture:0 };
    if (!Array.isArray(fields.highlights)) fields.highlights = [];
    preview = calendarArt(template, fields, 'draft-'+slot+'-'+year);
  }
  const date = `${year} 年 ${month} 月`;
  return `<article class="paper-card month-draft"><a href="${href}" class="collection">
    <div class="sheet">${preview}</div><h2>${title}</h2><span class="draft-date">${date}</span></a>
    <div class="row card-meta"><span>${date}</span>${draft?'<span class="draft-saved">✓ 已保存到本机</span>':''}
    <a href="${href}">继续编辑 →</a></div></article>`;
}
async function showLibrary(generation) {
  const library = studio.library();
  const titles = {cards:'生日贺卡',wedding:'婚礼请柬',works:'我的创作',favorites:'我的收藏'};
  let html = '';
  if (route==='works') {
    const actor=data.user?.id || 'guest';
    const keys = await monthlyKeys(actor).catch(()=>[]);
    for(const {slot,year} of data.savedMonths||[]) {
      if(!keys.some(k=>k[1]===slot&&k[2]===year)) keys.push([actor,slot,year,Number(slot.slice(-2))]);
    }
    if (generation!==seq) return;
    const months = (await Promise.all(keys.filter(k=>k[1]!=='chosen').reverse()
      .map(([,slot,y,m])=>monthTile(actor,slot,Number(y),Number(m))))).join('');
    if (generation !== seq) return;
    const drafts = library.drafts.sort((a,b)=>b.updated-a.updated).map(d=>tile(templateById(d.template),d)).join('');
    html = '<div class="single-grid">'+months+drafts+'</div>';
    if (!months&&!drafts) html='<p>本机还没有草稿。<a href="#cards">制作第一张贺卡 →</a></p>';
  } else if (route==='favorites') {
    const saved = new Set(storage.load('favorites'));
    const series = data.collections.filter(c => (listed(c) || count(c)) && saved.has(c.source || 'series:' + c.id));
    const other = library.favorites.filter(id => templateById(id)?.cat !== 'calendar');
    html = '<div class="cards">'+series.map(card).join('')+'</div><div class="single-grid">'+other.map(id=>tile(templateById(id))).join('')+'</div>';
    if (!series.length && !other.length) html='<p>还没有收藏。点击模板下的「♡ 收藏」就能在这里找到它。</p>';
  } else {
    const items = templates.filter(t=>t.cat===(route==='cards'?'card':'wedding'));
    html='<div class="single-grid">'+items.map(t=>tile(t)).join('')+'</div>';
  }
  const stationery = route === 'cards' || route === 'wedding';
  root.innerHTML = `<div class="mast ${stationery?'stationery':''}"><h1>${titles[route]}</h1></div>
    ${stationery ? `<div class="row stationery-tools"><b>挑选${route==='cards'?'贺卡':'请柬'}</b>
      <a href="${route==='cards'?'#wedding':'#cards'}">${route==='cards'?'婚礼请柬':'生日贺卡'} →</a></div>` : ''}${html}`;
  if (route==='works') void loadArtworkFonts(root).catch(()=>notify('部分字体未加载'));
}
root.addEventListener('click', event=>{
  const b=event.target.closest('[data-heart],[data-delete]');
  if (!b) return;
  if (b.dataset.heart) {
    if (studio.toggleFavorite(b.dataset.heart)===null) return notify('收藏保存失败');
    if (route==='favorites') void showLibrary(seq);
    else {
      b.setAttribute('aria-pressed', String(storage.load('favorites').includes(b.dataset.heart)));
      b.title = b.getAttribute('aria-pressed') === 'true' ? '已收藏' : '收藏';
      b.querySelector('span').textContent = b.title;
    }
  } else if (confirm('删除这份本机草稿？')) {
    if (studio.deleteDraft(b.dataset.delete)) void showLibrary(seq);
    else notify('未能删除草稿');
  }
});

let editing = templateById(new URLSearchParams(location.search).get('edit'));
if (editing?.cat==="calendar") {
  const draft=studio.library().drafts.find(d=>d.id===new URLSearchParams(location.search).get('draft')&&d.template===editing.id);
  const id=collectionId(editing.id);
  history.replaceState(null,'','./#'+(draft?'calendar/'+id+'/'+Number(draft.data.year)+'/'+(Number(draft.data.month)+1)+'/'+encodeURIComponent(draft.id):'detail/'+id));
  editing=null;
}
async function openWorkspace() {
  const side = matchMedia('(max-width:720px)').matches?'mobile':'desktop';
  const css = await fetch('../'+side+'/styles.css?v=cherry').then(r=>r.text());
  const style = document.createElement('style');
  style.textContent = '@scope (#app) { '+css.replaceAll(':root',':scope').replaceAll('body {',':scope {')+' }';
  document.head.append(style);
  root.className='workspace-root';
  root.innerHTML='<div id="app"></div><div id="toast" class="toast hidden" role="status"></div>';
  await import('../'+side+'/main.mjs?v=cherry');
}
const providers = { deferred: '订单已提交', local: '仅保存在本机', stripe: 'Stripe', paypal: 'PayPal' };
const money = (n) => formatMoney(n, data.currency);
const currentYear = new Date().getFullYear();
let data,
  route,
  seq = 0,
  timer,
  cleanup,
  year = currentYear;
function notify(message) {
  const n = document.querySelector('#notice');
  n.textContent = message;
  n.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (n.hidden = true), 4200);
}
async function api(path, input) {
  const res = await fetch(
    '/api/calendar/' + path,
    input === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...input, actor: input.actor ?? data?.user?.id }),
        },
  );
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('当前为静态预览，请连接日历服务');
  const json = await res.json();
  if (!res.ok) throw Error(json.error);
  return json;
}
function modal(content) {
  popup.innerHTML = '<button class="close" aria-label="关闭" data-close>×</button>' + content;
  if (!popup.open) popup.showModal();
}
const owned = (s) => data.rights.includes(s.id);
const count = (c) => c.slots.filter(owned).length;
function product(id) {
  const p = data.products.find(p=>p.id===id&&p.available);
  if (p?.kind==='series' && id.startsWith('year-')) {
    const c=data.collections.find(c=>c.id===id);
    if(c && count(c)>0) return selection(data,choiceId(c,p.slots.filter(k=>!data.rights.includes(k))));
  }
  return p || selection(data,id);
}
const offer = (c) => product(c.id) || c.slots.map((s) => product(s.id)).find(Boolean);
const label = (c) =>
  count(c) === 12
    ? '整套已解锁'
    : count(c)
      ? '已拥有 ' + count(c) + ' 个月'
      : c.status === 'live'
        ? '全 12 个月'
        : offer(c) ? '按月购买' : '自由编辑';
const monthLink = (c, n) => '#calendar/' + c.id + '/' + year + '/' + n;
const localKey = 'little-rituals:calendar:pending:v1';
function staticStore() {
  const months = starters.flatMap((c) => c.slots.filter((s) => s.preview).map((s) => ({
    id: s.id, name: c.name + ' · ' + s.month + ' 月', kind: 'month',
    price: singlePrice, slots: [s.id], available: true,
  })));
  const rights = createStorage().load('purchased').filter((id) => singles.some((t) => t.id === id));
  return priceCatalog({ collections: [...annuals,...starters], products: [...annualProducts, ...months], rights:extendRights(rights), channels: [], offline: true }, 'USD');
}
function localOrders() {
  let records;
  try {
    records = JSON.parse(localStorage.getItem(localKey) || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(records)) return [];
  return records.filter(Boolean).flatMap(({ product: id, created, amount, currency }) => {
    const p = product(id);
    if (!p || !Number.isFinite(created) || !Number.isInteger(amount)) return [];
    return [{ id: 'local-' + (currency === 'USD' ? 'USD-' : '') + p.id, currency: currency === 'USD' ? 'USD' : 'CNY', product: p.id, name: p.name, slots: p.slots,
      amount, created, status: 'pending', provider: 'local' }];
  });
}
function saveLocalOrder(p) {
  const rows = localOrders().filter((o) => o.product !== p.id || o.currency !== data.currency);
  rows.unshift({ product: p.id, created: Date.now(), amount: p.price, currency: data.currency });
  localStorage.setItem(localKey, JSON.stringify(rows));
}
const editLink = (c, s) =>
  `<a class="primary edit-month" href="${monthLink(c, s.month)}">编辑 ${s.month} 月${s.preview ? '日历' : '排版'}</a>`;
function art(c, s, id = 'preview') {
  const template = compose(c, s);
  return calendarArt(
    template,
    { ...template.calendar.defaults, year, month: s.month - 1, paperTexture: 0 },
    id + '-' + s.id,
  );
}
function card(c) {
  const sample = (c.source && c.slots[c.id === 'year-fig-table' ? 0 : templateById(c.source).calendar?.defaults.month || 0]) || c.slots.find(owned) || c.slots.find((s) => product(s.id)) || c.slots.find((s) => s.preview),
    p = product(c.id) || product(sample?.id);
  const url = '#detail/'+c.id;
  const info = sample?.since ? '购于 ' + new Date(sample.since).toLocaleDateString()
    : c.source ? '12 个月' : p ? money(p.price) + (p.kind === 'month' ? ' / 月' : ' / 系列') : '查看月份';
  return `<article class="series-card paper-card">
    <a class="collection" href="${url}">
      <div class="mat" data-theme="${e(c.preset)}">
        ${count(c) || !c.source ? `<span class="stamp">${label(c)}</span>` : ''}
        ${c.cover && !c.slots.some((s) => s.preview === c.cover) ? '<img class="cover" src="' + e(c.cover) + '" alt="">' : sample ? art(c, sample) : '<span>封面筹备中</span>'}
      </div>
      <h2>${e(c.name)}</h2>
    </a>
    ${heart(c.source||'series:'+c.id)}
    <div class="row card-meta"><span>${e(c.style)} · ${info}</span><a href="${url}">查看全年 →</a></div>
  </article>`;
}
const featured = ['year-fig-table','year-rabbit-meadow','year-sewing-basket','year-winter-tea'];
function showStore(mine) {
  const list = data.collections.filter(mine ? count : listed);
  const mast = mine
    ? `<div class="mast"><div><h1>我的日历</h1><p>按月查看已购插画。换一年，仍可使用。</p></div>
        <div class="tools"><a class="primary" href="#calendar">打开日历</a><a class="outline" href="#store">浏览系列</a></div></div>`
    : `<h1 class="store-art"><img src="../../assets/studio/masthead.webp" width="3600" height="624" alt="Calendar Studio" fetchpriority="high"></h1>`;
  root.innerHTML = `${mast}
  <div class="filters"><div class="tools"><button type="button" id="all-designs" class="primary" title="清除筛选">全部</button><span class="result-count" role="status"></span></div><div class="tools"><input type="search" id="query" placeholder="搜索系列或风格" aria-label="搜索系列">
  <select id="sort" aria-label="排序">${mine?'':'<option value="featured">推荐排序</option>'}<option value="latest">最新发布</option><option value="low">价格从低到高</option><option value="high">价格从高到低</option></select>
  <select id="price" aria-label="系列价格"><option>全部价格</option>${data.currency === 'USD' ? '<option>US$10 以内</option><option>US$10 至 US$20</option><option>US$20 以上</option>' : '<option>50 元以内</option><option>50 至 100 元</option><option>100 元以上</option>'}</select></div></div>
  <section class="cards" id="results"></section><section id="bundles"></section>
  <footer>Calendar Studio <span>${data.sandbox ? '支付测试环境' : ''}</span></footer>`;

  const q = root.querySelector('#query'),
    total = root.querySelector('.result-count'),
    sort = root.querySelector('#sort'),
    price = root.querySelector('#price');
  function filter() {
    const query = q.value.trim().toLowerCase();
    const results = list.filter((c) => {
      const amount = offer(c)?.price;
      const low = data.currency === 'USD' ? 1000 : 5000;
      return (
        [true, amount <= low, amount > low && amount <= low * 2, amount > low * 2][price.selectedIndex] &&
        (c.name + c.style + c.description).toLowerCase().includes(query)
      );
    });
    if (sort.value === 'featured') {
      const rank = c => featured.includes(c.id) ? featured.indexOf(c.id) : featured.length;
      results.sort((a,b) => rank(a)-rank(b));
    } else if (sort.value === 'low' || sort.value === 'high')
      results.sort(
        (a, b) =>
          ((offer(a)?.price ?? Infinity) - (offer(b)?.price ?? Infinity)) *
          (sort.value === 'low' ? 1 : -1),
      );
    total.textContent = results.length + ' 款';
    root.querySelector('#results').innerHTML = results.map(card).join('') ||
      '<p>' +
        (mine && !list.length
          ? '还没有已购月份。<a href="#store">浏览日历商城 →</a>'
          : '没有符合条件的系列。') +
        '</p>';
  }
  q.oninput = price.onchange = sort.onchange = filter;
  root.querySelector('#all-designs').onclick = () => {
    q.value = '';
    price.selectedIndex = sort.selectedIndex = 0;
    filter();
  };
  filter();
  if (!mine) {
    const visibleSlots = new Set(list.flatMap(c => c.slots.map(s => s.id)));
    root.querySelector('#bundles').innerHTML = data.products
      .filter(p => p.kind === 'bundle' && p.available && p.slots.every(id => visibleSlots.has(id)))
      .map(
        (p) =>
          '<div class="box row"><div><h2>' +
          e(p.name) +
          '</h2>' +
          data.collections
            .filter((c) => p.slots.includes(c.slots[0].id))
            .map((c) => '<a href="#detail/' + c.id + '">' + e(c.name) + ' ↗</a>')
            .join('　') +
          '</div>' +
          buyButton(p, '购买组合包') +
          '</div>',
      )
      .join('');
  }
}
function buyButton(p, text, style = 'primary') {
  if (!p || p.slots.every((id) => data.rights.includes(id))) return '';
  return '<button class="' + style + '" data-buy="' + p.id + '">' + text + ' · ' + money(p.price) + '</button>';
}
function detail(c, month) {
  const s = c.slots[month - 1] || c.slots.find(owned) || c.slots.find((s) => product(s.id)) || c.slots.find((s) => s.preview) || c.slots[0];
  const p = product(c.id);
  root.innerHTML = `<a class="back" href="#store">← 日历商城</a><section class="detail">
  <div class="mat large" data-theme="${c.preset}">${s.preview ? '<button class="zoom" aria-label="放大预览">' + art(c, s, 'large') + '</button>' : '<div class="empty">' + pad(s.month) + ' 月 · 自定义照片</div>'}</div>
  <div><div class="eyebrow">${e(c.style)}　 /　 ${label(c)}</div><div class="series-title"><h1>${e(c.name)}</h1>${heart(c.source||'series:'+c.id)}</div><p>${e(c.description)}</p>
  ${s.since ? '<p class="fine">购于 ' + new Date(s.since).toLocaleString() + '</p>' : ''}
  <div class="row"><b>${s.month} 月 · ${e(s.name)}</b><div class="tools"><button data-step="-1" aria-label="上一年">‹</button>${year} 年<button data-step="1" aria-label="下一年">›</button></div></div>
  <section class="slots">${c.slots
    .map(
      (
        slot,
      ) => `<a href="#detail/${c.id}/${slot.month}" aria-current="${s === slot}" class="${!slot.preview ? 'missing' : ''}">
    ${slot.preview ? art(c, slot) : '<span class="num">' + pad(slot.month) + '</span>'}
    <small><span class="slot-month">${slot.month} 月</span><span class="slot-price">${owned(slot) ? '已购' : product(slot.id) ? money(product(slot.id).price) : slot.preview ? '查看' : '自定义'}</span></small></a>`,
    )
    .join('')}</section>
  <div class="tools month-actions">${editLink(c, s)}${owned(s) ? '<a class="outline" href="' + monthLink(c, s.month) + '">应用到我的日历</a>' : buyButton(product(s.id), '购买 ' + s.month + ' 月')}${buyButton(p, count(c)?'补齐全年':'解锁全年')}
  ${c.demo&&!count(c)?'<button id="demo-unlock" class="outline">模拟解锁全年</button>':''}
  ${c.source&&!c.demo&&count(c)<11?'<button class="outline" id="choose-months">多选月份</button>':''}</div>
  <p class="fine">已购月份可跨年编辑和导出。仅供个人使用，不含版权转让或素材再分发权。</p></div></section>`;
  root.querySelector('#demo-unlock')?.addEventListener('click',()=>{
    if(!storage.save('purchased',[...new Set([...storage.load('purchased'),c.source])])) return notify('无法保存解锁记录');
    void render();
  });
  root.querySelector('#choose-months')?.addEventListener('click',()=>{
    modal(`<h2>选择月份</h2><div class="pick-months">${c.slots.map(slot=>`<label><input type="checkbox" value="${slot.id}" ${owned(slot)||!product(slot.id)?'disabled':''}> ${slot.month} 月${owned(slot)?' · 已购':''}</label>`).join('')}</div><button class="primary" id="confirm-months" disabled>请选择月份</button><div id="annual-offer"></div>`);
    const confirm=popup.querySelector('#confirm-months');
    popup.querySelector('.pick-months').onchange=()=>{
      const ids=[...popup.querySelectorAll('input:checked')].map(x=>x.value);
      const item=product(ids.length===1?ids[0]:choiceId(c,ids));
      confirm.disabled=!item;
      confirm.textContent=item?'解锁 '+ids.length+' 个月 · '+money(item.price):'请选择月份';
      confirm.onclick=()=>requestPurchase(item);
      popup.querySelector('#annual-offer').innerHTML = item && p && item.price > p.price
        ? '<p class="fine">解锁全年还可节省 ' + money(item.price - p.price) + '。</p>' +
          buyButton(p, count(c) ? '补齐全年' : '解锁全年', 'outline')
        : '';
    };
  });
  root
    .querySelector('.zoom')
    ?.addEventListener('click', () =>
      modal('<div class="enlarged">' + art(c, s, 'zoom') + '</div>' + editLink(c, s)),
    );
  root.querySelectorAll('[data-step]').forEach(
    (btn) =>
      (btn.onclick = () => {
        year = Math.min(2100, Math.max(1900, year + Number(btn.dataset.step)));
        detail(c, s.month);
      }),
  );
}
function login(register = false, purchaseId) {
  if (data.offline) return notify('当前为静态预览，连接日历服务后可以登录');
  modal(`<h2>${register ? '创建账号' : '登录日历'}</h2><form id="login">
    <label>用户名<input name="handle" autocomplete="username" required pattern="[A-Za-z0-9_\\-]{3,40}" placeholder="3–40 位英文、数字、短横线或下划线"></label>
    <label>密码<input type="password" autocomplete="${register ? 'new' : 'current'}-password" minlength="12" maxlength="128" name="password" required placeholder="至少 12 位"></label>
    <button class="primary">${register ? '注册并登录' : '登录'}</button></form>
    <button id="toggle">${register ? '已有账号，去登录' : '还没有账号？注册'}</button><p class="error"></p>`);
  popup.querySelector('#toggle').onclick = () => login(!register, purchaseId);
  popup.querySelector('form').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api(register ? 'register' : 'login', Object.fromEntries(new FormData(ev.target)));
      popup.close();
      await render();
      if (purchaseId && product(purchaseId) && !popup.open) requestPurchase(product(purchaseId));
    } catch (err) {
      popup.querySelector('.error').textContent = err.message;
    }
  };
}
function requestPurchase(p) {
  if (!p) return notify('请刷新页面查看最新商品');
  if (p.slots.every((id) => data.rights.includes(id))) return notify('已解锁，可直接编辑和导出');
  const overlap = p.slots.filter((id) => data.rights.includes(id)).length;
  if (data.channels.includes('paypal')) {
    if (!data.user) return login(false, p.id);
    location.assign('./pay.html?' + new URLSearchParams({ product: p.id, amount: p.price }));
    return;
  }
  const stripe = data.channels.includes('stripe');
  const label = stripe ? (data.sandbox ? '前往 Stripe 测试支付' : '前往 Stripe 支付') :
    data.offline ? '保存待付款订单' : '提交待付款订单';
  const note = stripe
    ? (data.sandbox ? '测试环境，不会实际扣款。' : '支持信用卡和借记卡。可用的钱包以 Stripe 收银台显示为准。')
    : data.offline ? '仅保存在此浏览器，未提交到商家，也不会扣款。'
      : '在线支付暂未开放。提交后不会扣款，开通后可在订单页继续支付。' +
        (data.temporary ? ' 当前服务重启后会清空订单。' : '');
  modal(`<h2>${e(p.name)}</h2><h1>${money(p.price)}${data.currency === 'USD' ? '' : ' <small>CNY</small>'}</h1>
    <p>含 ${p.slots.length} 个月份的个人使用权，一次购买，跨年可用。</p>
    ${overlap ? '<p>其中 ' + overlap + ' 个月已拥有，本次按商品全价购买，不抵扣已有月份。</p>' : ''}
    <div class="stack"><button class="primary" data-provider="${stripe ? 'stripe' : 'deferred'}">${label}</button>
    <small>${note}</small></div><p class="error" role="alert"></p>`);
  const btn = popup.querySelector('[data-provider]');
  const error = popup.querySelector('.error');
  btn.onclick = async () => {
    if (!data.offline && !data.user) return login(false, p.id);
    btn.disabled = true;
    error.textContent = '';
    try {
      if (data.offline) {
        saveLocalOrder(p);
        return showPending();
      }
      btn.textContent = stripe ? '正在打开 Stripe…' : '正在提交…';
      const result = await api('checkout', {
        product: p.id, provider: btn.dataset.provider, amount: p.price, currency: data.currency, confirmOverlap: Boolean(overlap),
      });
      try {
        localStorage.setItem(localKey, JSON.stringify(localOrders().filter((o) => o.product !== p.id || o.currency !== data.currency)));
      } catch {
        // The server order remains available even if a local draft cannot be cleared.
      }
      if (!popup.open || !btn.isConnected) return;
      if (result.pending) return showPending();
      goToStripe(result);
    } catch (err) {
      error.textContent = err.message;
      btn.disabled = false;
      btn.textContent = label;
    }
  };
}
function showPending() {
  popup.close();
  if (route === 'orders') render();
  else location.hash = 'orders';
}
function goToStripe({ link }) {
  if (typeof link !== 'string' || !link.startsWith('https://checkout.stripe.com/'))
    throw Error('无法打开 Stripe，请到订单页重试');
  location.assign(link);
}
const states = {
  paid: '已支付',
  closed: '已关闭',
  pending: '待支付',
  refunded: '已退款',
  partial: '部分退款',
};
function orderRows(rows, admin = false) {
  return (
    rows
      .map(
        (o) => `<div class="order"><div><b>${e(o.name)}　${formatMoney(o.amount, o.currency)}</b>
    <p>${admin ? e(o.handle) + ' · ' : ''}${providers[o.provider]} · ${new Date(o.created).toLocaleString()} · <span class="order-state" data-state="${e(o.status)}">${states[o.status]}</span> ${o.refunded ? '已退 ' + formatMoney(o.refunded, o.currency) : ''}</p>
    <small>${e(o.id)}</small>${singles.some((t) => t.id === o.product)
      ? ' <a href="' + e(editURL(o.product,null,'orders')) + '">编辑模板 →</a>'
      : `<details><summary>授权明细</summary>${o.slots
      .map((id) => {
        const c = data.collections.find((x) => x.slots.some((s) => s.id === id));
        return e(c?.name || id) + ' ' + Number(id.slice(-2)) + ' 月';
      })
      .join(
        '、',
      )}<p>${o.paid ? '支付时间 ' + new Date(o.paid).toLocaleString() : ''}</p></details>`}</div><div class="tools">
    ${o.status === 'pending' && !admin && ['local','deferred'].includes(o.provider)
      ? (o.currency !== data.currency ? '<small>旧币种订单，请按当前价格重新选购</small>'
         : o.provider === 'local' && !data.offline ? '<button data-buy="' + o.product + '">提交到账号</button>'
         : data.channels.length ? '<button data-buy="' + o.product + '">继续支付</button>' : '') +
        '<button class="outline" data-cancel="' + o.id + '">取消订单</button>'
      : o.status === 'pending' && !admin && data.channels.includes(o.provider) ? '<button data-resume="' + o.id + '">继续支付</button>' : ''}
    ${data.channels.includes(o.provider) && ['paid', 'pending', 'partial'].includes(o.status) ? '<button class="outline" data-refresh="' + o.id + '">核对交易</button>' : ''}</div></div>`,
      )
      .join('') || '<p>暂无订单</p>'
  );
}
let editorTab;
async function render() {
  const generation = ++seq;
  const dispose = cleanup;
  cleanup = null;
  await dispose?.();
  if (seq !== generation) return;
  popup.close();
  const [page = 'store', id, y, m, oldDraft] = location.hash.slice(1).split('/');
  if(page !== 'calendar') editorTab = undefined;
  route = editing ? (editing.cat==='card'?'cards':'edit') : page || 'store';
  try {
    const next = await api('state');
    if (seq !== generation) return;
    data = next;
  } catch (err) {
    if (seq !== generation) return;
    if (document.querySelector('meta[name=calendar-service]')) {
      root.textContent = err.message;
      return;
    }
    data = staticStore();
  }
  if (seq !== generation) return;
  // An archived template may be absent from the server response but still back a local draft.
  const archived = annuals.filter(c => c.status === 'retired' && !data.collections.some(x => x.id === c.id));
  data.collections = [...data.collections, ...archived, ...demos];
  for(const demo of demos) if(storage.load('purchased').includes(demo.source)) data.rights.push(...demo.slots.map(s=>s.id));
  for (const c of data.collections) {
    if (!c.source || c.demo) continue;
    // The API omits local asset URLs. Resolve each month from the client catalog.
    const series=annuals.find(item=>item.id===c.id);
    if (!series) continue;
    for (const slot of c.slots) {
      const master=series.slots[slot.month-1];
      slot.preview=master.preview;
      slot.name=master.name;
    }
  }
  data.collections.sort((a,b)=>Number(!!b.source)-Number(!!a.source));
  if (route === 'detail' && hiddenIds.has(id) && !data.user?.admin &&
      !data.collections.some(c => c.id === id && count(c))) {
    history.replaceState(null, '', '#store');
    route = 'store';
  }
  const links = [
    ['store', '日历商城'],
    ['cards','生日贺卡'],
    ['works','我的创作'],
    ['favorites','我的收藏'],
    ['mine', '我的日历'],
    ['orders', '订单'],
    ...(data.user?.admin ? [['admin', '管理后台']] : []),
  ];
  root.dataset.page = editing ? 'workspace' : route === 'buy' ? 'store' : route;
  setMenu(false);
  navigation.innerHTML = links
    .map(
      ([to, text]) =>
        '<a aria-current="' +
        (route === to || (['detail','calendar','singles','buy'].includes(route) && to === 'store') || (['wedding','edit'].includes(route) && to === 'cards')) +
        '" href="#' +
        to +
        '">' +
        text +
        '</a>',
    )
    .join('');
  if (editing) {
    for (const a of document.querySelectorAll('header a')) a.href='./'+a.hash;
    if (root.querySelector('#app')) return;
    return openWorkspace();
  }
  document.querySelector('#account').innerHTML = data.offline
    ? ''
    : data.user
      ? '<button data-logout title="退出登录">' + e(data.user.handle) + ' · 退出</button>'
      : '<button class="outline" data-login>登录</button>';
  root.innerHTML = '';
  try {
    if (['cards','works','favorites','wedding'].includes(route)) return await showLibrary(generation);
    if (['orders', 'admin'].includes(route) && !data.user && !(data.offline && route === 'orders')) {
      root.innerHTML = data.offline
        ? '<section class="box"><h2>我的日历</h2><p>请连接日历服务查看已购系列。</p><a href="#store">返回日历商城 →</a></section>'
        : '<section class="box"><h2>登录后查看你的日历和订单</h2><button class="primary" data-login>登录或注册</button></section>';
      return;
    }
    if (route === 'calendar') {
      const chosen = !id ? await monthlyDraft([data.user?.id||'guest','chosen',data.settings?.year||currentYear,data.settings?.month||new Date().getMonth()+1]).catch(()=>null) : null;
      if (seq!==generation) return;
      const collection = data.collections.find(c => c.id === (id || chosen || data.settings?.collection));
      const migrated = oldDraft && studio.library().drafts.find(d =>
        d.id === decodeURIComponent(oldDraft) && d.template === collection?.source)?.data;
      if (collection && !listed(collection) && !count(collection) && !data.user?.admin && !migrated) {
        const keys = await monthlyKeys(data.user?.id || 'guest').catch(() => []);
        if (generation !== seq) return;
        if (!keys.some(([, slot]) => collection.slots.some(s => s.id === slot))) {
          history.replaceState(null, '', '#store');
          return render();
        }
      }
      if (id && id !== 'basic' && !collection) throw Error('该系列暂不可用，请返回商城重新选择');
      if (Number.isInteger(Number(y)) && Number(y) >= 1900 && Number(y) <= 2100) year = Number(y);
      const options = {
        root,
        data,
        api,
        modal,
        popup,
        notify,
        migrated,
        activeTab: editorTab,
        rememberTab: next => { editorTab = next; },
        listed,
        collection,
        year: Number(y),
        month: Number(m),
        isCurrent: () => seq === generation,
      };
      const dispose = await mountCalendar(options);
      if (seq === generation) cleanup = dispose;
      else dispose?.();
    } else if (route === 'orders') {
      const orders = data.offline ? [] : (await api('orders', {})).orders;
      if (generation !== seq) return;
      // A redirect is only a prompt to recheck this account's order, never proof of payment.
      if (checkoutReturn && !data.offline) {
        const { cancelled, order, provider, token } = checkoutReturn;
        checkoutReturn = null;
        const current = orders.find(o => o.id === order && o.provider === provider);
        if (cancelled) notify('已返回订单页，未支付的订单可以继续支付');
        else if (current?.status === 'paid') notify('支付成功，日历已解锁');
        else if (current?.status === 'pending' && data.channels.includes(provider)) {
          root.textContent = '正在向 ' + providers[provider] + ' 核对支付结果…';
          try {
            if (provider === 'paypal' && token)
              await api('paypal-capture', { id: current.id, checkout: token });
            else await api('refresh', { id: current.id });
            if (generation === seq) return render();
            return;
          } catch {
            if (generation !== seq) return;
            notify('支付结果暂未确认，请稍后点击「核对交易」');
          }
        }
      }
      const drafts = localOrders().filter((o) => !data.rights.includes(o.product) &&
        !orders.some((row) => row.product === o.product && row.currency === o.currency && row.status === 'pending'));
      if (generation !== seq) return;
      root.innerHTML =
        '<div class="row"><h1>我的订单</h1><a href="#mine">我的日历 →</a></div>' + orderRows([...orders, ...drafts]);
      if (orders.some((o) => o.status === 'pending' && data.channels.includes(o.provider))) {
        // A hosted checkout can redirect before the signed notification arrives.
        // Observe our own order state only, without polling any payment gateway.
        let attempts = 0;
        const poll = async () => {
          if (generation !== seq || ++attempts > 20) return;
          try {
            const latest = await api('orders', {});
            if (generation !== seq) return;
            if (latest.orders.some((o, i) => o.status !== orders[i]?.status || o.id !== orders[i]?.id)) {
              await render();
              return;
            }
            pending = setTimeout(poll, 4000);
          } catch {
            if (generation === seq) notify('订单状态未更新，请稍后点击核对交易');
          }
        };
        let pending = setTimeout(poll, 4000);
        cleanup = () => clearTimeout(pending);
      }
    } else if (route === 'admin' && data.user?.admin)
      await adminPage({
        root,
        data:{...data,collections:data.collections.filter(c=>!c.demo)},
        api,
        id,
        month: Number(y),
        modal,
        popup,
        render,
        notify,
        orderRows,
        isCurrent: () => generation === seq,
      });
    else if (route === 'detail' && data.collections.some((c) => c.id === id))
      detail(
        data.collections.find((c) => c.id === id),
        Number(y),
      );
    else {
      showStore(route === 'mine');
      if (route === 'buy') {
        history.replaceState(null, '', '#store');
        route = 'store';
        requestPurchase(product(id));
      }
    }
  } catch (error) {
    if (seq === generation) root.textContent = error.message;
  }
}
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button,a');
  if (!b) return;
  const x = b.dataset;
  try {
    if ('close' in x) popup.close();
    if ('login' in x) login();
    if ('logout' in x) {
      await cleanup?.();
      cleanup = null;
      await api('logout', {});
      location.replace('./');
    }
    if (x.buy) requestPurchase(product(x.buy));
    if (x.cancel) {
      if (x.cancel.startsWith('local-')) localStorage.setItem(localKey, JSON.stringify(localOrders().filter((o) => o.id !== x.cancel)));
      else await api('cancel-order', { id: x.cancel });
      await render();
    }
    if (x.refresh) {
      await api('refresh', { id: x.refresh });
      await render();
      notify('交易状态已核对');
    }
    if (x.resume) {
      b.disabled = true;
      try {
        if (data.channels.includes('paypal')) {
          const row = (await api('orders', {})).orders.find(o => o.id === x.resume);
          if (!row || row.status !== 'pending' || row.provider !== 'paypal') return render();
          if (b.isConnected) location.assign('./pay.html?' + new URLSearchParams({
            product: row.product, amount: row.amount,
          }));
          return;
        }
        const result = await api('checkout', { order: x.resume, currency: data.currency });
        if (b.isConnected) goToStripe(result);
      } finally {
        b.disabled = false;
      }
    }
  } catch (error) {
    notify(error.message);
  }
});
window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  // All twelve previews are already loaded. Keep the picture, editor and buy action in sync.
  if (route === 'detail' && root.dataset.page === 'detail') {
    const [page, id, month] = location.hash.slice(1).split('/');
    const current = root.querySelector('.detail .slots a[aria-current="true"]');
    if (page === 'detail' && current?.hash.split('/')[1] === id) {
      const series = data.collections.find(c => c.id === id);
      if (series && (!month || series.slots[Number(month) - 1])) {
        ++seq;
        popup.close();
        detail(series, Number(month));
        return;
      }
    }
  }
  render();
});
window.addEventListener('pageshow', (ev) => {
  if (ev.persisted) render();
});
let checkoutReturn;
const returnParams = new URLSearchParams(location.search);
if (['stripe', 'paypal', 'cancel'].includes(returnParams.get('return'))) {
  checkoutReturn = { provider: returnParams.get('return'), token: returnParams.get('token'),
    cancelled: returnParams.get('return') === 'cancel', order: returnParams.get('order') };
  history.replaceState(null, '', './#orders');
}
render();
