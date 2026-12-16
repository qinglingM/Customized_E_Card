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

const mobileIcons = {
  home: '<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-6h6v6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  type: '<path d="M4 5h16M12 5v14M8 19h8"/>',
  photo:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="2"/><path d="m3 17 5-5 4 4 4-6 5 6"/>',
  palette: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/>',
  adjust:
    '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="9" cy="18" r="2" fill="currentColor"/>',
};
const tabs = [
  ['text', 'type', '文字'],
  ['photo', 'photo', '照片'],
  ['color', 'palette', '配色'],
  ['style', 'adjust', '样式'],
];
const navigation = [
  ['home', 'home', '首页'],
  ['categories', 'grid', '分类'],
  ['favorites', 'heart', '收藏'],
  ['studio', 'book', '我的'],
];
let editTab = 'text';

function tile(template, view) {
  const selected = view.favorites.includes(template.id);
  return `<article class="tile">
    <button class="tile-image" aria-label="编辑 ${e(template.name)}" style="background:${palettes[template.palette].stage}"
      data-action="open-editor" data-template="${template.id}">${art(template)}</button>
    <button class="heart ${selected ? 'on' : ''}" aria-pressed="${selected}"
      aria-label="${selected ? '取消收藏' : '收藏'}" data-action="favorite" data-template="${template.id}">${icon('heart')}</button>
    <div class="tile-name">
      <button class="draftbtn" data-action="open-editor" data-template="${template.id}"><strong>${e(template.name)}</strong></button>
      <small>${view.purchased.includes(template.id) ? '已解锁' : templatePrice}</small>
    </div>
    <div class="tile-meta">${template.categoryName} · ${template.style}</div>
  </article>`;
}

function categoryCards({ page, filters }) {
  return `<div class="m-cats">${categories
    .map(
      (category, index) => `
    <button class="m-cat ${page === 'categories' && filters.category === category.id ? 'chosen' : ''}"
      data-action="choose-category" data-category="${category.id}">
      <div class="m-cat-art" style="background:${category.bg}">
        ${art(templateById(category.id === 'calendar' ? featuredCalendarId : category.id + '-' + (index % 5)), undefined, 'category-' + category.id)}
      </div>
      <span>${category.name}</span>
    </button>`,
    )
    .join('')}</div>`;
}

function search({ filters }) {
  return `<label class="m-search">${icon('search')}
    <input id="search" type="search" aria-label="搜索模板" placeholder="搜一个值得纪念的时刻…" value="${e(filters.query)}">
  </label>`;
}

function catalog({ page, filters }) {
  return `<section class="section" id="catalog">
    <div class="section-head"><div>
      <div class="eyebrow">THE TEMPLATE SHOP</div><h2>${page === 'categories' ? '全部模板' : '为你精选'}</h2>
    </div><span class="muted">${templatePrice} / 款</span></div>
    <div class="catalog-head">
      <div id="filters" class="filters"></div>
      <div class="m-filter-row">
        <span class="muted" id="count" aria-live="polite"></span>
        <select aria-label="风格筛选" data-style>
          <option value="all">全部风格</option>
          ${styles.map((style) => `<option ${filters.style === style ? 'selected' : ''}>${style}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="gallery" id="gallery"></div>
  </section>`;
}

function home(view) {
  return `<main class="main">
    <div class="m-greeting"><div class="eyebrow">A LITTLE MAGIC FOR EVERY DAY</div>
      <h1>把日子过成作品<span>.</span></h1><p>为喜欢的人、喜欢的自己，创造一点美好。</p>
    </div>
    ${search(view)}
    <section class="m-hero">
      <div class="m-hero-copy">
        <div class="eyebrow">THE LITTLE MOMENTS</div>
        <h2>Make it<br><em>beautifully</em><br>yours.</h2><p>每一份心意，都独一无二。</p>
        <button class="primary" data-action="scroll-catalog">探索模板 ${icon('arrow')}</button>
      </div>
      <div class="m-hero-art">${[featuredCalendarId, 'card-0', 'wedding-2']
        .map(
          (id) => `
        <button aria-label="${e(templateById(id).name)}" data-action="open-editor" data-template="${id}">
          ${art(templateById(id), undefined, 'hero-' + id)}
        </button>`,
        )
        .join('')}
      </div>
    </section>
    <section class="section">
      <div class="section-head"><div><h2>今天，想创造什么？</h2></div>
        <button class="m-link" data-action="navigate" data-page="categories">全部分类 ›</button>
      </div>
      ${categoryCards(view)}
    </section>
    ${catalog(view)}
  </main>`;
}

function categoriesPage(view) {
  return `<main class="main m-category-page">
    <h1 class="m-title">发现你的灵感</h1><p class="m-sub">每一种生活场景，都有专属设计。</p>
    ${search(view)}
    ${categoryCards(view)}
    ${catalog(view)}
  </main>`;
}

function favoritesPage(view) {
  return `<main class="main">
    <div class="section-head"><div>
      <div class="eyebrow">YOUR LITTLE FAVORITES</div>
      <h1 class="m-title">收藏的美好</h1><p>把让你心动的模板留在这里。</p>
    </div><button class="secondary" data-action="navigate" data-page="home">发现更多</button></div>
    <div class="gallery">${
      view.favorites.map((id) => tile(templateById(id), view)).join('') ||
      '<div class="empty">还没有收藏模板，去发现你的心动设计吧。</div>'
    }</div>
  </main>`;
}

function draftsPage(view) {
  return `<main class="main">
    <div class="section-head"><div>
      <div class="eyebrow">MADE WITH LOVE</div><h1 class="m-title">我的创作</h1><p>每一件作品，都是属于你的故事。</p>
    </div><button class="primary" data-action="navigate" data-page="home">开始创作</button></div>
    <h3>我的作品 · ${view.drafts.length}</h3>
    ${
      view.drafts
        .map((draft) => {
          const template = templateById(draft.template);
          return `<article class="draftrow">
        ${art(template, draft.data, 'draft-' + e(draft.id))}
        <div class="grow"><strong>${e(draft.data.name || template.name)}</strong>
          <div class="muted">${e(template.name)} · ${view.purchased.includes(template.id) ? '已解锁' : '草稿'}</div>
        </div>
        <button class="secondary" data-action="open-editor" data-template="${template.id}"
          data-draft="${e(draft.id)}">继续编辑</button>
        <button aria-label="删除草稿" data-action="delete-draft" data-draft="${e(draft.id)}">删除</button>
      </article>`;
        })
        .join('') ||
      '<div class="empty">还没有作品，开始你的第一份小小仪式感。</div>'
    }
    <h3>已解锁模板 · ${view.purchased.length}</h3>
    <div class="gallery">${
      view.purchased.map((id) => tile(templateById(id), view)).join('') ||
      '<div class="empty">暂无已解锁模板。</div>'
    }</div>
  </main>`;
}

function textField({ key, label, type = 'text' }, data) {
  return `<div class="field"><label for="f-${key}">${label}</label>
    ${
      type === 'textarea'
        ? `<textarea id="f-${key}" maxlength="180" data-field="${key}">${e(data[key])}</textarea>`
        : `<input id="f-${key}" type="${type}" ${type === 'number' ? 'min="1900" max="2100"' : 'maxlength="80"'}
        value="${e(data[key])}" data-field="${key}">`
    }
  </div>`;
}

function range(label, key, data, min, max) {
  return `<label for="f-${key}">${label}</label>
    <input id="f-${key}" type="range" min="${min}" max="${max}" value="${e(data[key])}" data-field="${key}">`;
}

function editPanels(template, data) {
  return `<div class="m-edit-tabs" role="group" aria-label="编辑面板">
    ${tabs
      .map(
        ([id, symbol, label]) => `
      <button class="${id === editTab ? 'active' : ''}" data-action="editor-tab" data-tab="${id}"
        aria-pressed="${id === editTab}">${icon(symbol, mobileIcons)}${label}</button>`,
      )
      .join('')}
  </div>
  <div class="panel">
    <section data-edit-group="text" ${editTab === 'text' ? '' : 'hidden'}>
      ${textFields(template)
        .map((field) => textField(field, data))
        .join('')}
    </section>
    <section data-edit-group="photo" ${editTab === 'photo' ? '' : 'hidden'}>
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
    </section>
    <section data-edit-group="color" ${editTab === 'color' ? '' : 'hidden'}>
      <div class="field">
        <label>主题配色</label><div class="swatches">
          ${palettes
            .map(
              (
                palette,
                index,
              ) => `<button aria-label="${palette.name}" title="${palette.name}"
            aria-pressed="${Number(data.palette) === index}" class="swatch ${Number(data.palette) === index ? 'active' : ''}"
            style="background:${palette.accent}" data-action="palette" data-palette="${index}"></button>`,
            )
            .join('')}
        </div>
      </div>
    </section>
    <section data-edit-group="style" ${editTab === 'style' ? '' : 'hidden'}>
      <div class="field">
        ${fontPicker('font', data.font, 'Georgia')}
        ${range('文字大小', 'size', data, 80, 115)}
      </div>
      <label class="decor-setting"><input type="checkbox" ${data.decor ? 'checked' : ''} data-field="decor"> 显示装饰元素</label>
    </section>
  </div>`;
}

function accessLabel(unlocked) {
  return unlocked ? '导出作品' : '解锁 · ' + templatePrice;
}

function editor({ editing: { template, data }, styleState, unlocked }) {
  return `<main class="studio${template.calendar ? ' calendar-studio' : ''}">
    <div class="studio-top">
      <button class="m-edit-back" aria-label="返回" data-action="editor-back">${icon('back')}</button>
      <h2>${e(template.name)}</h2>
      <button class="m-edit-save" data-action="save-draft">保存草稿</button>
    </div>
    <div class="studio-grid">
      <section class="workspace">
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
        <div class="m-edit-tools">
          <button data-action="history" data-step="-1">↶ 撤销</button>
          <button data-action="history" data-step="1">↷ 重做</button>
          <button data-action="reset">重置</button>
        </div>
      </section>
      ${template.calendar ? `<div class="panel calendar-panel">${calendarPanel(template, data, editTab, styleState)}</div>` : editPanels(template, data)}
    </div>
    <div class="mobile-actions">
      <button class="secondary" data-action="save-draft">保存</button>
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
  </main>`;
}

mountStudio({
  scrollAfterCategory: true,
  page(view) {
    if (view.page === 'editor') return editor(view);
    if (view.page === 'checkout') return checkout(view);
    if (view.page === 'categories') return categoriesPage(view);
    if (view.page === 'favorites') return favoritesPage(view);
    if (view.page === 'studio') return draftsPage(view);
    return home(view);
  },
  chrome({ page }) {
    document.body.classList.toggle(
      'editor-view',
      page === 'editor' || page === 'checkout',
    );
    document.body.classList.toggle('checkout-view', page === 'checkout');
    if (document.querySelector('#root')) return;
    document.querySelector('#head-search').innerHTML = icon('search');
    document.querySelector('.bottomnav').innerHTML = navigation
      .map(
        ([next, symbol, label]) => `
      <button class="${next === page ? 'active' : ''}" ${next === page ? 'aria-current="page"' : ''}
        data-action="navigate" data-page="${next}"><span class="nav-icon">${icon(symbol, mobileIcons)}</span>${label}</button>`,
      )
      .join('');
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
    document
      .querySelectorAll('.m-cat')
      .forEach((button) =>
        button.classList.toggle(
          'chosen',
          view.page === 'categories' &&
            view.filters.category === button.dataset.category,
        ),
      );
  },
  openEditor(template) {
    editTab = template.calendar ? 'photo' : 'text';
  },
  editTab(tab) {
    editTab = tab;
    document
      .querySelectorAll('[data-edit-group]')
      .forEach((group) => (group.hidden = group.dataset.editGroup !== tab));
    document.querySelectorAll('.m-edit-tabs button').forEach((button) => {
      const selected = button.dataset.tab === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  },
  editorAccess({ unlocked }) {
    document.querySelector('[data-action="checkout"]').textContent =
      accessLabel(unlocked);
    document.querySelector('[data-access-message]').textContent = unlocked
      ? '已解锁 · 可导出'
      : '免费创作与预览 · ' + templatePrice + ' / 模板';
  },
});
