import { art } from '../core/art.mjs';
import { findTemplates } from '../core/catalog.mjs';
import { createStudio } from '../core/studio.mjs';
import { downloadArtwork, preparePhoto } from './media.mjs';
import { createStorage, isLibraryKey } from './storage.mjs';

const blankFilters = { category: 'all', style: 'all', query: '' };
const storageError = '无法保存到当前浏览器，请检查存储空间';
const exportNotice = {
  svg: '已生成 SVG',
  calendar: '全年日历已生成，可打开后打印为 PDF',
};

export function mountStudio(layout) {
  const studio = createStudio(createStorage());
  const app = document.querySelector('#app');
  const overlay = document.querySelector('#overlay');
  const toast = document.querySelector('#toast');
  let page = 'home';
  let browsePage = 'home';
  let filters = { ...blankFilters };
  let timer;
  let photoRequest = 0;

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
    };
  }

  function refreshGallery(view = state()) {
    layout.gallery(findTemplates(filters), view);
  }

  function refreshPreview() {
    const { template, data } = studio.editing;
    const canvas = document.querySelector('#canvas');
    canvas.innerHTML = art(template, data, 'live');
    const month = document.querySelector('#monthLabel');
    if (month) month.textContent = `${(Number(data.month) || 0) + 1} 月 / 12`;
  }

  function render() {
    const view = state();
    app.innerHTML = layout.page(view);
    layout.chrome(view);
    if (page === 'home' || page === 'categories') refreshGallery(view);
    if (page === 'editor') refreshPreview();
  }

  function go(nextPage) {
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
    if (nextPage === 'home' || nextPage === 'categories') {
      filters = { ...blankFilters, category: category || 'all' };
    }
    go(nextPage);
  }

  function closeDialog() {
    overlay.classList.add('hidden');
    overlay.replaceChildren();
  }

  function showDialog(kind) {
    overlay.classList.remove('hidden');
    overlay.innerHTML = layout.dialog(kind, studio.editing.template);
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

    const editorId = studio.editing?.id;
    const request = ++photoRequest;
    try {
      const photo = await preparePhoto(file);
      if (
        request !== photoRequest ||
        page !== 'editor' ||
        studio.editing?.id !== editorId
      )
        return;
      reportWrite(studio.change('photo', photo));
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

  async function exportWork(format) {
    const artwork = studio.createExport(format);
    if (!artwork) return;
    if (format === 'print') {
      closeDialog();
      window.print();
      return;
    }

    try {
      await downloadArtwork(format, artwork);
      notify(exportNotice[format] || '作品已生成');
    } catch {
      notify('导出失败，请重试或下载 SVG');
    }
  }

  const actions = {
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
      browsePage = page === 'editor' ? 'home' : page;
      layout.openEditor?.();
      go('editor');
    },
    'editor-back': () => go(browsePage),
    'editor-tab': (element) => layout.editTab?.(element.dataset.tab),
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
      refreshPreview();
    },
    history: (element) => {
      const written = studio.historyStep(Number(element.dataset.step));
      if (written !== null) {
        reportWrite(written);
        render();
      }
    },
    reset: () => {
      if (window.confirm('恢复模板默认内容？')) {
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
      reportWrite(studio.change('photo', ''));
      render();
    },
    checkout: () => {
      reportWrite(studio.save());
      showDialog(studio.canExport() ? 'export' : 'checkout');
    },
    unlock: () => {
      if (!reportWrite(studio.unlock())) return;
      render();
      notify('测试解锁成功');
      showDialog('export');
    },
    export: (element) => void exportWork(element.dataset.format),
    'close-dialog': closeDialog,
  };

  document.addEventListener('click', (event) => {
    if (event.target === overlay) {
      closeDialog();
      return;
    }
    const element = event.target.closest('[data-action]');
    if (element) actions[element.dataset.action]?.(element);
  });

  function updateField(input) {
    const value = input.type === 'checkbox' ? input.checked : input.value;
    reportWrite(studio.change(input.dataset.field, value));
    refreshPreview();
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

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDialog();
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

  render();
}
