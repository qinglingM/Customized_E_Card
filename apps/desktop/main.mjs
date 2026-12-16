import { art } from '../../packages/core/art.mjs?v=year2';
import { featuredCalendarId } from '../../packages/core/calendar.mjs?v=year2';
import {
  categories,
  escapeMarkup as e,
  palettes,
  styles,
  studioTemplateById as templateById,
  templatePrice,
  textFields,
} from '../../packages/core/catalog.mjs?v=year2';
import { icon } from '../../packages/browser/icons.mjs?v=year2';
import { calendarPanel } from '../../packages/browser/calendar-panel.mjs?v=year2';
import { fontPicker } from '../../packages/browser/font-picker.mjs?v=year2';
import { mountStudio } from '../../packages/browser/studio-page.mjs?v=year2';

let editTab = 'photo';

function tile(template, { favorites, purchased }) {
  const selected = favorites.includes(template.id);
  return `<article class="tile">
    <button class="tile-image" style="background:${palettes[template.palette].stage}"
      aria-label="编辑 ${e(template.name)}" data-action="open-editor" data-template="${template.id}">
      ${art(template)}
    </button>
    <button class="heart ${selected ? 'on' : ''}" aria-label="${selected ? '取消收藏' : '收藏'}"
      aria-pressed="${selected}" data-action="favorite" data-template="${template.id}">${icon('heart')}</button>
    <div class="tile-name">
      <button class="draftbtn" data-action="open-editor" data-template="${template.id}"><strong>${e(template.name)}</strong></button>
      <small>${purchased.includes(template.id) ? '已解锁' : templatePrice}</small>
    </div>
    <div class="tile-meta">${template.categoryName} · ${template.style}</div>
  </article>`;
}

function footer() {
  return `<footer class="footer">
    <div class="footer-inner">
      <span class="logo">little rituals<i>.</i></span>
      <span>让平凡的日子也值得被纪念。</span>
      <span>© ${new Date().getFullYear()} Little Rituals · 本地体验版</span>
    </div>
  </footer>`;
}

function storefront({ filters }) {
  const heroIds = [featuredCalendarId, 'card-0', 'wedding-3'];
  return `<main class="main">
    <section class="hero">
      <div class="hero-copy">
        <div class="eyebrow">THE LITTLE THINGS ARE THE BIG THINGS.</div>
        <h1>Make it<br><em>beautifully</em><br>yours.</h1>
        <p>把喜欢的人、重要的日子和小小的快乐，<br>变成独一无二的作品。</p>
        <button class="primary" data-action="scroll-catalog">探索模板 ${icon('arrow')}</button>
      </div>
      <div class="hero-art">${heroIds
        .map(
          (id, index) => `
        <button class="hero-piece ${'abc'[index]}" data-action="open-editor" data-template="${id}"
          aria-label="${e(templateById(id).name)}">${art(templateById(id), undefined, 'hero-' + id)}</button>`,
        )
        .join('')}
      </div>
    </section>
    <div class="strip">
      <span>${icon('spark')}<b>原创美学模板</b> 让每个日子都有自己的样子</span>
      <span>${icon('check')}<b>先创作，再购买</b> 自由编辑与预览</span>
      <span>${icon('heart')}<b>${templatePrice} / 模板</b> 一份小小的心意</span>
    </div>
    <section class="section" id="catalog">
      <div class="section-head"><div>
        <div class="eyebrow">THE TEMPLATE SHOP</div>
        <h2>Made to be yours.</h2><p>挑选一款让你心动的设计，加入属于自己的故事。</p>
      </div><span class="muted" id="count" aria-live="polite"></span></div>
      <div class="catalog-head">
        <div class="filters" id="filters"></div>
        <label class="search">${icon('search')}
          <input id="search" type="search" aria-label="搜索模板" placeholder="搜索模板、风格…" value="${e(filters.query)}">
        </label>
        <select class="secondary style-filter" aria-label="风格筛选" data-style>
          <option value="all">所有风格</option>
          ${styles.map((style) => `<option ${filters.style === style ? 'selected' : ''}>${style}</option>`).join('')}
        </select>
      </div>
      <div class="gallery" id="gallery"></div>
    </section>
  </main>${footer()}`;
}

function favoritesPage(view) {
  return `<main class="main">
    <div class="section-head"><div>
      <div class="eyebrow">YOUR LITTLE FAVORITES</div>
      <h2>收藏的美好</h2><p>把让你心动的模板留在这里。</p>
    </div><button class="secondary" data-action="navigate" data-page="home">发现更多</button></div>
    <div class="gallery">${
      view.favorites.map((id) => tile(templateById(id), view)).join('') ||
      '<div class="empty">还没有收藏模板，去发现你的心动设计吧。</div>'
    }</div>
  </main>${footer()}`;
}

function draftsPage(view) {
  return `<main class="main">
    <div class="section-head"><div>
      <div class="eyebrow">MADE WITH LOVE</div>
      <h2>我的创作</h2><p>每一件作品，都是属于你的故事。</p>
    </div><button class="primary" data-action="navigate" data-page="home">开始创作</button></div>
    <h3>我的作品 · ${view.drafts.length}</h3>
    ${
      view.drafts
        .map((draft) => {
          const template = templateById(draft.template);
          return `<div class="draftrow">
        ${art(template, draft.data, 'draft-' + e(draft.id))}
        <div class="grow"><strong>${e(draft.data.name || template.name)}</strong>
          <div class="muted">${e(template.name)} · ${view.purchased.includes(template.id) ? '已解锁' : '草稿'}</div>
        </div>
        <button class="secondary" data-action="open-editor" data-template="${template.id}"
          data-draft="${e(draft.id)}">继续编辑</button>
        <button data-action="delete-draft" data-draft="${e(draft.id)}" aria-label="删除草稿">删除</button>
      </div>`;
        })
        .join('') ||
      '<div class="empty">还没有作品，开始你的第一份小小仪式感。</div>'
    }
    <h3>已解锁模板 · ${view.purchased.length}</h3>
    <div class="gallery">${
      view.purchased.map((id) => tile(templateById(id), view)).join('') ||
      '<div class="empty">暂无已解锁模板。</div>'
    }</div>
  </main>${footer()}`;
}

function field({ key, label, type = 'text' }, data) {
  const value = e(data[key]);
  return `<div class="field">
    <label for="f-${key}">${label}</label>
    ${
      type === 'textarea'
        ? `<textarea id="f-${key}" maxlength="180" data-field="${key}">${value}</textarea>`
        : `<input id="f-${key}" type="${type}" ${type === 'number' ? 'min="1900" max="2100"' : 'maxlength="80"'}
        value="${value}" data-field="${key}">`
    }
  </div>`;
}

function range(label, key, data, min, max) {
  return `<label for="f-${key}">${label}</label>
    <input id="f-${key}" type="range" min="${min}" max="${max}" value="${e(data[key])}" data-field="${key}">`;
}

function accessLabel(unlocked) {
  return unlocked ? '导出作品' : '解锁模板 · ' + templatePrice;
}

function editor({ editing: { template, data }, styleState, unlocked }) {
  return `<main class="studio${template.calendar ? ' calendar-studio' : ''}">
    <div class="studio-top">
      <button class="secondary" data-action="editor-back">${icon('back')} 返回</button>
      <h2>${e(template.name)}</h2>
      <div class="actions">
        <button class="secondary" data-action="save-draft">保存草稿</button>
        <button class="primary" data-action="checkout">${accessLabel(unlocked)}</button>
      </div>
    </div>
    <div class="studio-grid">
      <aside class="panel${template.calendar ? ' calendar-panel' : ''}">
        ${template.calendar ? calendarPanel(template, data, editTab, styleState) : `<h3>Make it yours.</h3><p>把这一份美好，变成属于你的作品。</p>
        ${textFields(template)
          .map((item) => field(item, data))
          .join('')}
        <div class="field">
          <label for="editor-photo">添加你的照片</label>
          <label class="upload">${data.photo ? '更换照片' : '＋ 上传照片'}
            <input type="file" id="editor-photo" accept="image/*" data-photo>
          </label>
          ${
            data.photo
              ? `<button class="secondary" data-action="remove-photo">移除照片</button>
            ${range('图片缩放', 'zoom', data, 100, 200)}
            ${range('水平位置', 'offsetX', data, -120, 120)}
            ${range('垂直位置', 'offsetY', data, -120, 120)}`
              : ''
          }
        </div>
        <div class="field"><label>主题配色</label><div class="swatches">
          ${palettes
            .map(
              (
                palette,
                index,
              ) => `<button title="${palette.name}" aria-label="${palette.name}"
            aria-pressed="${Number(data.palette) === index}" class="swatch ${Number(data.palette) === index ? 'active' : ''}"
            style="background:${palette.accent}" data-action="palette" data-palette="${index}"></button>`,
            )
            .join('')}
        </div></div>
        <div class="field">
          ${fontPicker('font', data.font, 'Georgia')}
          ${range('文字大小', 'size', data, 80, 115)}
        </div>
        <label class="decor-setting"><input type="checkbox" ${data.decor ? 'checked' : ''} data-field="decor"> 显示装饰元素</label>`}
        <div class="actions editor-tip">
          <button class="secondary" data-action="history" data-step="-1">撤销</button>
          <button class="secondary" data-action="history" data-step="1">重做</button>
          <button class="secondary" data-action="reset">重置</button>
        </div>
        <div class="notice">照片和作品保存在当前浏览器中。${template.calendar ? '' : '付款为模拟操作。'}</div>
      </aside>
      <section class="workspace">
        <span class="preview-label">LIVE PREVIEW / 实时预览</span>
        <div class="canvas" id="canvas"></div>
        <p class="font-warning" role="status" data-font-warning></p>
        ${
          template.cat === 'calendar'
            ? `<div class="pages">
          <button data-action="month" data-step="-1" aria-label="上个月">‹</button>
          <span id="monthLabel"></span>
          <button data-action="month" data-step="1" aria-label="下个月">›</button>
        </div>`
            : ''
        }
        ${template.annual ? '<button class="secondary" data-action="overview">查看全年 · 12 个月</button>' : ''}
        <span class="tag" data-access-message>${unlocked ? '已解锁 · 可导出' : '免费创作与预览 · ' + templatePrice + ' / 模板'}</span>
      </section>
    </div>
    <div class="mobile-actions">
      <button class="secondary" data-action="save-draft">保存草稿</button>
      <button class="primary" data-action="checkout">${accessLabel(unlocked)}</button>
    </div>
  </main>`;
}

function checkout({ editing: { template }, unlocked }) {
  const calendar = template.cat === 'calendar';
  return `<main class="checkout" aria-labelledby="checkout-title">
    <div class="checkout-header">
      <button class="checkout-back" data-action="checkout-back">${icon('back')} 继续编辑</button>
      <h1 id="checkout-title" tabindex="-1">${unlocked ? '导出作品' : '确认作品'}</h1>
    </div>
    <div class="checkout-grid">
      <figure class="checkout-preview">
        <div class="checkout-stage">
          <div class="canvas" id="canvas"></div>
        <p class="font-warning" role="status" data-font-warning></p>
        </div>
        <figcaption class="checkout-caption">作品预览${calendar ? ' · <span id="monthLabel"></span>' : ''}</figcaption>
      </figure>
      <section class="checkout-panel" aria-labelledby="checkout-panel-title">
        ${
          unlocked
            ? `<h2 id="checkout-panel-title" tabindex="-1">选择导出格式</h2>
        <p class="checkout-template">${e(template.name)} · 已解锁</p>
        <div class="checkout-actions">
          <button class="primary" data-action="export" data-format="png">${icon('download')} 下载高清 PNG</button>
          <button class="secondary" data-action="export" data-format="jpeg">下载高清 JPG</button>
          <button class="secondary" data-action="export" data-format="svg">下载矢量 SVG</button>
          <button class="secondary" data-action="export" data-format="print">打印 / 保存为 PDF（当前页）</button>
          ${calendar ? '<button class="secondary" data-action="export" data-format="calendar">下载全年日历（HTML 打印版）</button>' : ''}
        </div>`
            : `<h2 id="checkout-panel-title" tabindex="-1">解锁模板</h2>
        <div class="checkout-order">
          <span class="checkout-template">${e(template.name)}</span>
          <strong class="checkout-price">${templatePrice}</strong>
        </div>
        <p class="checkout-benefits">解锁后可重复编辑，导出高清无水印作品。</p>
        <div class="checkout-actions">
          <button class="primary" data-action="unlock">${calendar && !template.demo ? '购买模板' : '模拟支付并解锁'}</button>
        </div>
        <p class="checkout-note">${calendar && !template.demo ? '购买后可在订单中打开模板。' : '演示模式 · 不会实际扣款'}</p>`
        }
      </section>
    </div>
  </main>`;
}

mountStudio({
  scrollAfterCategory: true,
  page(view) {
    if (view.page === 'editor') return editor(view);
    if (view.page === 'checkout') return checkout(view);
    if (view.page === 'favorites') return favoritesPage(view);
    if (view.page === 'studio') return draftsPage(view);
    return storefront(view);
  },
  chrome({ page, favorites }) {
    document.body.classList.toggle('checkout-view', page === 'checkout');
    if (document.querySelector('#root')) return;
    document.querySelector('#head-heart').innerHTML =
      icon('heart') +
      (favorites.length ? `<span class="dot">${favorites.length}</span>` : '');
    document.querySelector('#head-search').innerHTML = icon('search');
    document.querySelector('#head-studio').innerHTML = icon('book');
    document
      .querySelectorAll('.nav button')
      .forEach((button) =>
        button.classList.toggle('active', button.dataset.page === page),
      );
  },
  gallery(templates, view) {
    document.querySelector('#gallery').innerHTML =
      templates.map((template) => tile(template, view)).join('') ||
      '<div class="empty">没有找到匹配的模板，试试其他关键词。</div>';
    document.querySelector('#count').textContent = templates.length + ' 款模板';
    document.querySelector('#filters').innerHTML = [
      { id: 'all', name: '全部模板' },
      ...categories,
    ]
      .map(
        (category) =>
          `<button class="pill ${view.filters.category === category.id ? 'active' : ''}"
        data-action="filter-category" data-category="${category.id}" aria-pressed="${view.filters.category === category.id}">${category.name}</button>`,
      )
      .join('');
  },
  openEditor() {
    editTab = 'photo';
  },
  editTab(tab) {
    editTab = tab;
  },
  editorAccess({ unlocked }) {
    document
      .querySelectorAll('[data-action="checkout"]')
      .forEach((button) => (button.textContent = accessLabel(unlocked)));
    document.querySelector('[data-access-message]').textContent = unlocked
      ? '已解锁 · 可导出'
      : '免费创作与预览 · ' + templatePrice + ' / 模板';
  },
});
