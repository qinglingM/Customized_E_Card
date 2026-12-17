import { escapeMarkup as e } from '../../packages/core/catalog.mjs?v=layout2';
import { presets, layoutLabels, compose, layoutFits } from '../../packages/core/series.mjs?v=layout2';
import { calendarArt } from '../../packages/core/calendar-art.mjs?v=layout2';

const layouts = (selected) =>
  presets
    .map(
      (p, i) =>
        '<option value="' +
        p +
        '" ' +
        (selected === p ? 'selected' : '') +
        '>' +
        layoutLabels[i] +
        '</option>',
    )
    .join('');
const upload = '<input type="file" name="image" accept="image/png,image/jpeg,image/webp">';
const basics = (
  c,
) => `<label>系列名称<input name="name" required maxlength="64" value="${e(c?.name)}"></label>
<label>视觉风格<input name="style" required value="${e(c?.style)}"></label>
<label>系列说明<textarea name="description" required maxlength="400">${e(c?.description)}</textarea></label>`;
async function dataURL(file) {
  if (!file?.size) return '';
  if (file.size > 9000000) throw Error('文件最大 9 MB');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}
function priceForm(p) {
  return `<form data-form="price" class="tools"><input type="hidden" name="id" value="${p.id}"><b>${e(p.name)}</b>
  <label>人民币元<input name="price" type="number" min="0.01" step="0.01" required value="${(p.price / 100).toFixed(2)}"></label>
  <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}>启用</label><button class="outline">保存价格</button></form>`;
}
export async function adminPage({ root, data, api, id, month, render, notify, orderRows, isCurrent }) {
  const { orders, products } = await api('admin', { action: 'overview' });
  if (products) data = { ...data, products };
  if (!isCurrent()) return;
  const c = data.collections.find((x) => x.id === id) || data.collections[0];
  const s = c.slots[month - 1] || c.slots[0];
  const ready = c.slots.filter((x) => x.approved).length;
  const locked = c.status === 'live';
  const item = (id) => data.products.find((p) => p.id === id);
  root.innerHTML = `<div class="row"><h1>日历管理</h1><a href="#detail/${c.id}">查看系列 ↗</a></div>
  <div class="tools">${data.collections.map((x) => '<a class="' + (x === c ? 'primary' : 'outline') + '" href="#admin/' + x.id + '">' + e(x.name) + '</a>').join('')}</div>
  <details class="box"><summary>＋ 新建系列</summary><form data-form="create">${basics()}<label>系列基础风格<select name="preset">${layouts()}</select></label><button class="primary">建立 12 个月份及商品</button></form></details>
  <section class="box"><div class="row"><h2>${e(c.name)} · ${c.source?'内置系列':'已审核 '+ready+'/12'}</h2>
  <div class="tools">${Object.entries({
    draft: '转为草稿',
    preview: '按月销售',
    live: '发布系列',
    retired: '下架',
  })
    .filter(([k]) => !c.source && k !== c.status)
    .map(([k, v]) => '<button class="outline" data-status="' + k + '">' + v + '</button>')
    .join('')}</div></div>
  <p>${locked ? '已发布，修改素材前请先下架，已购用户继续保有使用权。' : '按月销售时，已审核月份和内置样稿可单独购买。仅上传已获授权的无日期插画。预览图自动生成，审核前请核对留白和视觉一致性。'}</p>
  <details><summary>编辑系列和封面</summary><form data-form="edit"><fieldset ${locked ? 'disabled' : ''}>${basics(c)}${c.cover ? '<img class="thumb" alt="封面" src="' + c.cover + '">' : ''}<label>更新封面${upload}</label><button class="outline">保存系列</button></fieldset></form></details>
  <div class="slots">${c.slots.map((x) => `<a aria-current="${s === x}" href="#admin/${c.id}/${x.month}">${x.preview ? '<img src="' + x.preview + '" alt="">' : ''}<small>${x.month}月 · ${x.approved ? '已审' : x.preview ? '待审' : '缺图'}</small></a>`).join('')}</div>
  <div class="admin-grid"><div class="stage"><div id="sample"></div><label>检查年份<input type="number" min="1900" max="2100" id="sampleyear" value="2028"></label></div>
  <form data-form="slot"><fieldset ${locked ? 'disabled' : ''}><h2>${s.month} 月模板</h2>
  <label>月份名称<input name="name" required value="${e(s.name)}"></label><label>替换插画${upload}</label>
  <label>独立布局<select name="preset">${layouts(s.preset)}</select></label>
  ${[
    ['dx', '日期水平偏移'],
    ['dy', '日期垂直偏移'],
    ['hy', '标题垂直偏移'],
  ]
    .map(
      ([k, v]) =>
        '<label>' +
        v +
        '<input type="range" min="-22" max="22" name="' +
        k +
        '" value="' +
        s[k] +
        '"></label>',
    )
    .join('')}
  <label class="check"><input type="checkbox" name="approved" ${s.approved ? 'checked' : ''}>确认商用授权、无固定日期、同系列风格和排版合格</label>
  <button class="primary">保存本月</button></fieldset></form></div></section>
  <details class="box"><summary>商品与价格</summary>
  ${data.currency === 'USD' ? '<p>美元商城按单月 US$2.99、全年 US$19.99 销售。下方人民币价格独立保存，启用开关对两种币种均生效。</p>' : ''}
  ${[c.id, ...c.slots.map((x) => x.id)].map((id) => priceForm(item(id))).join('')}
  ${data.products
    .filter((p) => p.kind === 'bundle')
    .map(priceForm)
    .join('')}
  <form data-form="bundle"><h2>新建组合包</h2><label>名称<input name="name" required></label>
  ${data.collections.map((x) => '<label class="check"><input name="collections" type="checkbox" value="' + x.id + '">' + e(x.name) + '</label>').join('')}
  <label>售价（元）<input name="price" type="number" min="0.01" step="0.01" required></label><button class="primary">保存组合包</button></form></details>
  <section class="box"><h2>订单与授权</h2><input type="search" placeholder="搜索用户名或订单号" id="findorder"><div id="history"></div></section>`;
  const find = root.querySelector('#findorder');
  find.oninput = () =>
    (root.querySelector('#history').innerHTML = orderRows(
      orders.filter((o) => (o.handle + o.id).includes(find.value)),
      true,
    ));
  find.oninput();
  const form = root.querySelector('[data-form=slot]'),
    year = root.querySelector('#sampleyear');
  let src = s.preview;
  function draw() {
    const slot = { ...s, preset: form.elements.preset.value };
    for (const k of ['dx', 'dy', 'hy']) slot[k] = Number(form.elements[k].value);
    const t = compose(c, slot, src);
    root.querySelector('#sample').innerHTML = src
      ? calendarArt(
          t,
          { ...t.calendar.defaults, year: Number(year.value), month: s.month - 1 },
          'sample',
        ) + (!layoutFits(c, slot) ? '<p>请调整日期区域</p>' : '')
      : '此月尚缺插画';
  }
  form.oninput = async (ev) => {
    if (ev.target.name !== 'approved') form.elements.approved.checked = false;
    try {
      if (ev.target.name === 'image') src = (await dataURL(ev.target.files[0])) || s.preview;
      draw();
    } catch (err) {
      notify(err.message);
    }
  };
  year.oninput = draw;
  draw();
  async function apply(input) {
    try {
      await api('admin', input);
      await render();
      notify('已保存');
    } catch (err) {
      notify(err.message);
    }
  }
  root
    .querySelectorAll('[data-status]')
    .forEach((b) => (b.onclick = () => apply({ action: 'status', id: c.id, status: b.dataset.status })));
  root.querySelectorAll('[data-form]').forEach(
    (f) =>
      (f.onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          const fields = new FormData(f),
            input = { action: f.dataset.form, id: c.id, month: s.month, ...Object.fromEntries(fields) };
          if (fields.has('image')) input.image = await dataURL(fields.get('image'));
          if (fields.has('price')) input.price = Math.round(Number(input.price) * 100);
          for (const key of ['dx', 'dy', 'hy']) if (fields.has(key)) input[key] = Number(input[key]);
          input.active = fields.has('active');
          input.approved = fields.has('approved');
          input.collections = fields.getAll('collections');
          await apply(input);
        } catch (err) {
          notify(err.message);
        }
      }),
  );
}
