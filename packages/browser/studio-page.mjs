import { art } from '../core/art.mjs?v=year2';
import { monthData, validCalendarDate } from '../core/calendar.mjs?v=year2';
import { findTemplates, studioTemplateById as templateById } from '../core/catalog.mjs?v=year2';
import { calendarPage, createStudio, isPhotoData } from '../core/studio.mjs?v=year2';
import { showCalendarTab } from './calendar-panel.mjs?v=year2';
import { downloadArtwork, preparePhoto } from './media.mjs?v=year2';
import { createStorage, isLibraryKey } from './storage.mjs?v=year2';
import { loadArtworkFonts, missingCharactersMessage } from './font-library.mjs?v=year2';
import { createFontPicker, loadSelectedFontLabels, updateFontLabel } from './font-picker.mjs?v=year2';

const blankFilters = { category: 'all', style: 'all', query: '' };
const storageError = '无法保存到当前浏览器，请检查存储空间';
const exportNotice = {
  svg: '已生成 SVG',
  calendar: '全年日历已生成，可打开后打印为 PDF',
};

export function mountStudio(layout) {
  const storage = createStorage();
  const online = Boolean(document.querySelector('meta[name=calendar-service]'));
  let calendarRights = [];
  const studio = createStudio({
    save(key, values) {
      if (key !== 'purchased' || !online) return storage.save(key, values);
      // Keep account rights out of the browser's shared demo purchases.
      const local = storage.load(key);
      return storage.save(key, [...new Set([...local, ...values.filter((id) => templateById(id)?.cat !== 'calendar' || templateById(id)?.demo)])]);
    },
    load(key) {
      const values = storage.load(key);
      if (key !== 'purchased' || !online) return values;
      return [...values.filter((id) => templateById(id)?.cat !== 'calendar' || templateById(id)?.demo), ...calendarRights];
    },
  });
  const app = document.querySelector('#app');
  const toast = document.querySelector('#toast');
  let page = 'home';
  const direct = templateById(new URLSearchParams(location.search).get('edit'));
  const integrated = !!document.querySelector('#root');
  const params = new URLSearchParams(location.search);
  let fromCalendar = !!direct;
  let browsePage = 'home';
  let filters = { ...blankFilters };
  let timer;
  let photoRequest = 0;
  let pendingStyle;
  let stylePreview;
  let fontPreview = 0;
  const picker = createFontPicker({
    apply(field, selection, name) {
      if (page !== 'editor') return;
      reportWrite(studio.change(field, selection));
      const trigger = app.querySelector(`[data-font-field="${field}"]`);
      if (trigger) {
        delete trigger.dataset.selectedFont;
        updateFontLabel(trigger, name);
      }
      refreshPreview();
    },
  });
  const stylePath = document.querySelector('meta[name="calendar-style-endpoint"]')?.content;
  const styleUrl = stylePath && URL.parse(stylePath, document.baseURI);
  const styleAvailable = Boolean(styleUrl && styleUrl.origin === location.origin && /^https?:$/.test(styleUrl.protocol));

  function notify(message) {
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(timer);
    timer = setTimeout(() => toast.classList.add('hidden'), 2700);
  }

  function state() {
    const library = studio.library();
    return {
      ...library,
      page,
      filters,
      editing: studio.editing,
      unlocked: library.purchased.includes(studio.editing?.template.id),
      styleState: {
        available: styleAvailable,
        pending: Boolean(pendingStyle && pendingStyle.id === studio.editing?.id),
        preview: stylePreview?.image,
      },
    };
  }

  function refreshGallery(view = state()) {
    layout.gallery(findTemplates(filters), view);
  }

  function refreshPreview() {
    const { template, data } = studio.editing;
    const canvas = document.querySelector('#canvas');
    canvas.innerHTML = art(template, data, page === 'editor' ? 'live' : 'checkout');
    const generation = ++fontPreview;
    const warning = app.querySelector('[data-font-warning]');
    if (warning) {
      warning.textContent = '';
      void loadArtworkFonts(canvas).then(missing => {
        if (generation === fontPreview) warning.textContent = missingCharactersMessage(missing);
      }).catch(() => {
        if (generation === fontPreview) warning.textContent = '作品字体加载失败，请重试或更换字体。';
      });
    }
    const month = document.querySelector('#monthLabel');
    if (month) {
      const current = template.calendar ? monthData(data) : null;
      month.textContent = current ? `${current.year} 年 ${current.month + 1} 月` : `${(Number(data.month) || 0) + 1} 月 / 12`;
      const yearInput = document.querySelector('#f-year');
      if(yearInput && current && document.activeElement!==yearInput)yearInput.value=String(current.year);
      const monthInput = document.querySelector('#f-month');
      if (monthInput && current) monthInput.value = String(current.month);
    }
  }

  function overview() {
    const {template,data} = studio.editing;
    const dialog = document.createElement('dialog');
    dialog.className = 'annual-view';
    dialog.setAttribute('aria-label','全年预览');
    dialog.innerHTML = `<div class="annual-top"><div><small>LITTLE RITUALS　 /　 ${monthData(data).year}</small>
      <h2>四季来信</h2><p>选择一个月份，单独更换照片、寄语和样式。</p></div>
      <button class="secondary" type="button">返回编辑</button></div>
      <div class="annual-grid">${Array.from({length:12},(_,i)=>{
        const item = calendarPage(template,data,i);
        return `<button type="button" data-index="${i}" aria-label="编辑 ${i+1} 月">${art(template,item,'annual-'+i)}<span>${i+1} 月</span></button>`;
      }).join('')}</div>`;
    document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    dialog.onclick = event => {
      const button = event.target.closest('button');
      if (!button) return;
      dialog.close();
      if (button.dataset.index !== undefined) {
        photoRequest++;
        cancelStyle();
        reportWrite(studio.change('month',Number(button.dataset.index)));
        layout.openEditor?.(template);
        render();
        window.scrollTo(0,0);
      }
    };
    dialog.showModal();
    void loadArtworkFonts(dialog).catch(()=>notify('部分字体加载失败'));
  }

  function render() {
    const view = state();
    app.innerHTML = layout.page(view);
    layout.chrome(view);
    if (page === 'home' || page === 'categories') refreshGallery(view);
    if (page === 'editor' || page === 'checkout') refreshPreview();
    if (page === 'editor') loadSelectedFontLabels(app);
  }

  function go(nextPage) {
    if (nextPage !== 'editor') cancelStyle();
    page = nextPage;
    render();
    window.scrollTo(0, 0);
  }

  function scrollCatalog() {
    document
      .querySelector('#catalog')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function navigate(nextPage, category) {
    fromCalendar = false;
    if (nextPage === 'home' || nextPage === 'categories') {
      filters = { ...blankFilters, category: category || 'all' };
    }
    go(nextPage);
  }

  function reportWrite(written) {
    if (written === false) notify(storageError);
    return written;
  }

  async function usePhoto(file, input) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('请选择图片文件');
      input.value = '';
      return;
    }

    if (!studio.editing || page !== 'editor') return;
    const { id: editorId, template } = studio.editing;
    const request = ++photoRequest;
    try {
      const photo = await preparePhoto(file, { calendar: Boolean(template.calendar) });
      if (
        request !== photoRequest ||
        page !== 'editor' ||
        studio.editing?.id !== editorId
      )
        return;
      cancelStyle();
      const fields = template.calendar
        ? { photo, styledPhoto: '', photoVariant: 'original', zoom: 100, offsetX: 0, offsetY: 0 }
        : { photo };
      reportWrite(studio.changeFields(fields));
      render();
    } catch {
      if (
        request === photoRequest &&
        page === 'editor' &&
        studio.editing?.id === editorId
      ) {
        notify('图片无法读取，请尝试 JPG 或 PNG');
        input.value = '';
      }
    }
  }

  function cancelStyle() {
    pendingStyle?.controller.abort();
    pendingStyle = undefined;
    stylePreview = undefined;
  }

  async function previewCalendarStyle(button) {
    const { id, template, data } = studio.editing;
    if (!styleAvailable || !template.calendar || !data.photo || data.photoPlacement === 'background' || pendingStyle) return;
    const request = { id, controller: new AbortController() };
    pendingStyle = request;
    stylePreview = undefined;
    button.disabled = true;
    button.textContent = '正在生成…';
    try {
      const response = await fetch(styleUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ styleId: template.calendar.style.id, image: data.photo }),
        signal: AbortSignal.any([request.controller.signal, AbortSignal.timeout(120000)]),
      });
      if (!response.ok) {
        const { error } = await response.json().catch(() => ({}));
        const messages = {
          photo_too_large: '照片太大，请换一张较小的照片',
          style_rate_limited: '生成服务繁忙，请稍后再试',
          style_unavailable: '图片生成服务暂不可用',
          style_api_key_rejected: '千问拒绝了密钥，请检查密钥来源与模型权限',
          style_endpoint_invalid: '千问服务地址无效，请检查本地配置',
          style_quota_unavailable: '千问账号暂时没有可用额度',
          image_service_unreachable: '暂时无法连接千问，请检查网络后重试',
          style_timeout: '生成超时，请重试',
        };
        throw new Error(messages[error] || '图片生成失败，请重试');
      }
      const { image } = await response.json();
      if (!isPhotoData(image)) throw new Error('无法读取生成的图片');
      const blob = await fetch(image).then((result) => result.blob());
      const styledPhoto = await preparePhoto(blob, { calendar: true });
      if (pendingStyle !== request || studio.editing.id !== id || studio.editing.data.photo !== data.photo) return;
      stylePreview = { id, photo: data.photo, image: styledPhoto };
    } catch (error) {
      if (pendingStyle === request) {
        notify(error.name === 'TimeoutError' ? '生成超时，请重试' : error.message || '图片生成失败，请重试');
      }
    } finally {
      if (pendingStyle === request) {
        pendingStyle = undefined;
        if (page === 'editor' && studio.editing.id === id) render();
      }
    }
  }

  function applyStylePreview() {
    const { id, data } = studio.editing;
    if (!stylePreview || stylePreview.id !== id || stylePreview.photo !== data.photo || data.photoPlacement === 'background') return;
    const { image } = stylePreview;
    cancelStyle();
    reportWrite(studio.changeFields({ styledPhoto: image, photoVariant: 'styled' }));
    render();
  }

  async function exportWork(format) {
    const artwork = studio.createExport(format);
    if (!artwork) return;
    try {
      if (format === 'print') {
        const canvas = app.querySelector('#canvas');
        const missing = missingCharactersMessage(await loadArtworkFonts(canvas));
        if (missing) throw new Error(missing);
        if (page === 'checkout' && canvas.isConnected) window.print();
        return;
      }
      await downloadArtwork(format, artwork);
      notify(exportNotice[format] || '作品已生成');
    } catch (error) {
      notify(`导出失败 · ${error.message || '请重试'}`);
    }
  }

  const actions = {
    overview,
    navigate: (element) => navigate(element.dataset.page),
    'choose-category': (element) => {
      navigate('categories', element.dataset.category);
      if (layout.scrollAfterCategory) scrollCatalog();
    },
    'filter-category': (element) => {
      filters = { ...filters, category: element.dataset.category };
      refreshGallery();
    },
    'scroll-catalog': scrollCatalog,
    'choose-font': (element) => {
      if (page !== 'editor') return;
      const field = element.dataset.fontField;
      void picker.open(element, field, studio.editing.data[field]);
    },
    'search-focus': (element) => {
      navigate(element.dataset.page);
      document.querySelector('#search')?.focus();
    },
    favorite: (element) => {
      const selected = studio.toggleFavorite(element.dataset.template);
      if (selected === null) return notify(storageError);
      if (page === 'home' || page === 'categories') {
        const view = state();
        refreshGallery(view);
        layout.chrome(view);
      } else {
        render();
      }
      notify(selected ? '已收藏这份美好' : '已取消收藏');
    },
    'open-editor': (element) => {
      if (!studio.open(element.dataset.template, element.dataset.draft)) return;
      cancelStyle();
      browsePage = page === 'editor' ? 'home' : page;
      layout.openEditor?.(studio.editing.template);
      go('editor');
    },
    'editor-back': () => {
      if (integrated) return location.assign('./#'+(params.get('back') || 'store'));
      if (fromCalendar) return location.assign('../calendar/#singles');
      go(browsePage);
    },
    'editor-tab': (element) => changeTab(element.dataset.tab),
    'save-draft': () => {
      if (reportWrite(studio.save())) notify('你的作品已保存到「我的创作」');
    },
    'delete-draft': (element) => {
      if (
        window.confirm('删除这个本地作品？') &&
        reportWrite(studio.deleteDraft(element.dataset.draft))
      )
        render();
    },
    month: (element) => {
      reportWrite(studio.moveMonth(Number(element.dataset.step)));
      if (studio.editing.template.annual) { photoRequest++; cancelStyle(); return render(); }
      refreshPreview();
      syncHighlightDate();
    },
    history: (element) => {
      const written = studio.historyStep(Number(element.dataset.step));
      if (written !== null) {
        cancelStyle();
        reportWrite(written);
        render();
      }
    },
    reset: () => {
      if (window.confirm('恢复模板默认内容？')) {
        cancelStyle();
        reportWrite(studio.reset());
        render();
      }
    },
    palette: (element) => {
      reportWrite(studio.change('palette', Number(element.dataset.palette)));
      render();
    },
    'remove-photo': () => {
      photoRequest++;
      cancelStyle();
      const fields = studio.editing.template.calendar ? { photo: '', styledPhoto: '', photoVariant: 'original' } : { photo: '' };
      reportWrite(studio.changeFields(fields));
      render();
    },
    'calendar-style': (element) => void previewCalendarStyle(element),
    'apply-calendar-style': applyStylePreview,
    'dismiss-calendar-style': () => {
      cancelStyle();
      render();
    },
    'select-calendar-date': (element) => selectCalendarDate(element.dataset.date),
    'remove-calendar-highlight': (element) => {
      reportWrite(studio.setCalendarHighlight(element.dataset.date, null));
      render();
    },
    checkout: () => {
      reportWrite(studio.save());
      go('checkout');
      app.querySelector('#checkout-title').focus({ preventScroll: true });
    },
    'checkout-back': () => go('editor'),
    unlock: () => {
      if (studio.editing.template.cat === 'calendar' && !studio.editing.template.demo) {
        if (!reportWrite(studio.save())) return;
        location.assign('../calendar/#buy/' + studio.editing.template.id);
        return;
      }
      if (!reportWrite(studio.unlock())) return;
      render();
      notify('测试解锁成功');
      app.querySelector('#checkout-panel-title').focus({ preventScroll: true });
    },
    export: (element) => void exportWork(element.dataset.format),
  };

  function changeTab(tab) {
    layout.editTab?.(tab);
    if (studio.editing?.template.calendar) showCalendarTab(tab, app);
  }

  function selectCalendarDate(date) {
    if (page !== 'editor' || !validCalendarDate(date)) return;
    const [year, month] = date.split('-').map(Number);
    const current = monthData(studio.editing.data);
    if (current.year !== year || current.month !== month - 1) {
      reportWrite(studio.changeFields({ year, month: month - 1 }));
      render();
    }
    changeTab('calendar');
    const form = app.querySelector('[data-calendar-highlight]');
    form.elements.date.value = date;
    form.elements.label.value = studio.editing.data.highlights.find((entry) => entry.date === date)?.label ?? '';
    form.elements.label.focus();
  }

  function syncHighlightDate() {
    const form = app.querySelector('[data-calendar-highlight]');
    if (!form) return;
    const { year, month } = monthData(studio.editing.data);
    form.elements.date.value = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    form.elements.label.value = '';
  }

  document.addEventListener('click', (event) => {
    const element = event.target.closest('[data-action]');
    if (element) actions[element.dataset.action]?.(element);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const date = event.target.closest('svg [data-action="select-calendar-date"]');
    if (!date) return;
    event.preventDefault();
    selectCalendarDate(date.dataset.date);
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!form.matches('[data-calendar-highlight]')) return;
    event.preventDefault();
    const { date, label } = form.elements;
    if (!validCalendarDate(date.value)) return;
    reportWrite(studio.setCalendarHighlight(date.value, label.value));
    const selectedDate = date.value;
    render();
    selectCalendarDate(selectedDate);
  });

  function updateField(input) {
    const value = input.type === 'checkbox' ? input.checked : input.value;
    const calendar = studio.editing?.template.calendar;
    if (calendar && input.dataset.field === 'year' && !input.validity.valid) return;
    if (calendar && input.dataset.field === 'year' && value === '') return;
    reportWrite(studio.change(input.dataset.field, value));
    if (studio.editing.template.annual && input.dataset.field==='month') {photoRequest++;cancelStyle();return render();}
    refreshPreview();
    if (calendar && ['year', 'month'].includes(input.dataset.field)) syncHighlightDate();
    if (calendar && input.dataset.field === 'photoPlacement') {
      cancelStyle();
      render();
      app.querySelector('#f-photoPlacement')?.focus({ preventScroll: true });
    }
  }

  document.addEventListener('input', ({ target }) => {
    if (target.id === 'search') {
      filters = { ...filters, query: target.value };
      refreshGallery();
    } else if (
      target.dataset.field &&
      target.tagName !== 'SELECT' &&
      target.type !== 'checkbox'
    ) {
      updateField(target);
    }
  });

  document.addEventListener('change', ({ target }) => {
    if (target.dataset.photo !== undefined) {
      void usePhoto(target.files[0], target);
    } else if (target.dataset.style !== undefined) {
      filters = { ...filters, style: target.value };
      refreshGallery();
    } else if (
      target.dataset.field &&
      (target.tagName === 'SELECT' || target.type === 'checkbox')
    ) {
      updateField(target);
    }
  });

  window.addEventListener('storage', (event) => {
    if (!isLibraryKey(event.key)) return;
    if (page === 'editor') {
      const view = state();
      layout.chrome(view);
      layout.editorAccess(view);
    } else {
      render();
    }
  });

  async function refreshRights() {
    try {
      const response = await fetch('/api/calendar/state', { cache: 'no-store' });
      if (!response.ok) throw Error('读取订单失败');
      const { rights } = await response.json();
      calendarRights = rights.filter((id) => templateById(id)?.cat === 'calendar');
    } catch {
      calendarRights = [];
    }
    if (page === 'editor') layout.editorAccess(state());
    else render();
  }
  if (online) {
    void refreshRights();
    window.addEventListener('pageshow', (ev) => { if (ev.persisted) void refreshRights(); });
  }
  if (fromCalendar) {
    actions['open-editor']({dataset: {template: direct.id, draft: params.get('draft')}});
    if (direct.annual && !params.has('draft')) overview();
  } else render();
}
