import { art } from './art.mjs';
import { defaults, templateById } from './catalog.mjs';

const historyLimit = 60;
const photoData = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function validDraft(draft) {
  return (
    draft &&
    typeof draft.id === 'string' &&
    templateById(draft.template) &&
    draft.data &&
    typeof draft.data === 'object'
  );
}

function draftData(template, saved) {
  const data = { ...defaults(template), ...saved };
  if (typeof data.photo !== 'string' || !photoData.test(data.photo))
    data.photo = '';
  for (const key of ['title', 'name', 'message', 'age', 'sender']) {
    if (Object.hasOwn(data, key)) data[key] = String(data[key] ?? '');
  }
  return data;
}

export function createStudio(storage) {
  let editing = null;
  let past = [];
  let future = [];

  function library() {
    return {
      favorites: storage.load('favorites').filter(templateById),
      purchased: storage.load('purchased').filter(templateById),
      drafts: storage
        .load('drafts')
        .filter(validDraft)
        .map((draft) => ({
          ...draft,
          data: draftData(templateById(draft.template), draft.data),
        })),
    };
  }

  function open(templateId, draftId) {
    const template = templateById(templateId);
    if (!template) return false;

    const draft =
      draftId &&
      storage
        .load('drafts')
        .find(
          (candidate) =>
            validDraft(candidate) &&
            candidate.id === draftId &&
            candidate.template === template.id,
        );
    editing = {
      id:
        draft?.id ||
        Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
      template,
      data: draftData(template, draft?.data),
    };
    past = [];
    future = [];
    return true;
  }

  function save() {
    if (!editing) return false;

    const draft = {
      id: editing.id,
      template: editing.template.id,
      data: editing.data,
      updated: Date.now(),
    };
    const drafts = storage.load('drafts').filter(validDraft);
    const index = drafts.findIndex((item) => item.id === draft.id);
    if (index === -1) drafts.unshift(draft);
    else drafts[index] = draft;
    return storage.save('drafts', drafts);
  }

  function record(data) {
    past.push(editing.data);
    if (past.length > historyLimit) past.shift();
    future = [];
    editing = { ...editing, data };
    return save();
  }

  function change(field, value) {
    if (!editing || editing.data[field] === value) return null;
    return record({ ...editing.data, [field]: value });
  }

  function historyStep(direction) {
    const source = direction < 0 ? past : future;
    const destination = direction < 0 ? future : past;
    if (!editing || !source.length) return null;
    destination.push(editing.data);
    editing = { ...editing, data: source.pop() };
    return save();
  }

  function canExport(templateId = editing?.template.id) {
    return Boolean(
      templateId && storage.load('purchased').includes(templateId),
    );
  }

  function createExport(format) {
    if (!editing || !canExport()) return null;
    const { template, data } = editing;

    if (format === 'calendar' && template.cat === 'calendar') {
      const pages = Array.from({ length: 12 }, (_, month) =>
        art(template, { ...data, month }, `month-${month}`),
      );
      return { filename: `${template.id}-year.html`, pages };
    }

    if (!['svg', 'png', 'jpeg', 'print'].includes(format)) return null;
    return {
      filename: `${template.id}.${format === 'jpeg' ? 'jpg' : format}`,
      svg: art(template, data, 'export'),
      width: 1440,
      height: template.cat === 'postcard' ? 1040 : 1920,
    };
  }

  return {
    get editing() {
      return editing;
    },
    library,
    open,
    save,
    change,
    historyStep,
    canExport,
    createExport,
    reset: () => (editing ? record(defaults(editing.template)) : null),
    moveMonth: (direction) => {
      if (!editing || editing.template.cat !== 'calendar') return null;
      return change(
        'month',
        ((Number(editing.data.month) || 0) + direction + 12) % 12,
      );
    },
    toggleFavorite(id) {
      const favorites = storage.load('favorites');
      const selected = !favorites.includes(id);
      const values = selected
        ? [...favorites, id]
        : favorites.filter((item) => item !== id);
      return storage.save('favorites', values) ? selected : null;
    },
    deleteDraft: (id) =>
      storage.save(
        'drafts',
        storage.load('drafts').filter((draft) => draft?.id !== id),
      ),
    unlock() {
      if (!editing) return false;
      const purchased = storage.load('purchased');
      const id = editing.template.id;
      return (
        purchased.includes(id) || storage.save('purchased', [...purchased, id])
      );
    },
  };
}
