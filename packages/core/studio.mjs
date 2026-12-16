import { art } from './art.mjs?v=year2';
import { calendarHighlights, monthData, validCalendarDate } from './calendar.mjs?v=year2';
import { defaults, studioTemplateById as templateById, seasonalArt } from './catalog.mjs?v=year2';

const historyLimit = 60;
const photoData = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function isPhotoData(value) {
  return typeof value === 'string' && photoData.test(value);
}

function isStoredDraft(draft) {
  return (
    draft &&
    typeof draft.id === 'string' &&
    typeof draft.template === 'string' &&
    draft.data &&
    typeof draft.data === 'object'
  );
}

function draftData(template, saved) {
  const data = { ...defaults(template), ...saved };
  if (!isPhotoData(data.photo)) data.photo = '';
  if (template.calendar) {
    data.highlights = calendarHighlights(data.highlights);
    if (!data.photo || !isPhotoData(data.styledPhoto)) data.styledPhoto = '';
    if (!data.styledPhoto || data.photoVariant !== 'styled') data.photoVariant = 'original';
  }
  for (const key of ['title', 'name', 'message', 'age', 'sender']) {
    if (Object.hasOwn(data, key)) data[key] = String(data[key] ?? '');
  }
  return data;
}

// Keep only the active page expanded for the existing editor controls.
const shared = ['year','locale','weekStart','adjacentDates','highlights'];
function pageFields(data) {
  return Object.fromEntries(Object.entries(data).filter(([key]) => !shared.includes(key) && !['month','months'].includes(key)));
}
export function calendarPage(template,data,month) {
  if (!template.annual) return {...data,month};
  if (month === Number(data.month)) return data;
  const common = Object.fromEntries(shared.map(key=>[key,data[key]]));
  return draftData(template,{...common,...data.months[month],month,months:data.months});
}
export function createStudio(storage, resolveTemplate = templateById) {
  let editing = null;
  let past = [];
  let future = [];

  function library() {
    return {
      favorites: storage.load('favorites').filter(templateById),
      purchased: storage.load('purchased').filter(templateById),
      drafts: storage
        .load('drafts')
        .filter((draft) => isStoredDraft(draft) && templateById(draft.template))
        .map((draft) => ({
          ...draft,
          data: draftData(templateById(draft.template), draft.data),
        })),
    };
  }

  function open(templateId, draftId) {
    const template = resolveTemplate(templateId);
    if (!template) return false;

    const draft =
      draftId &&
      storage
        .load('drafts')
        .find(
          (candidate) =>
            isStoredDraft(candidate) &&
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
      data: editing.template.annual
        ? {...editing.data, months:editing.data.months.map((v,i)=>i===Number(editing.data.month)?{}:v)}
        : editing.data,

      updated: Date.now(),
    };
    const drafts = storage.load('drafts').filter(isStoredDraft);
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
    return changeFields({ [field]: value });
  }

  function changeFields(fields) {
    if (!editing || Object.entries(fields).every(([field, value]) => editing.data[field] === value)) return null;
    if (editing.template.annual && 'month' in fields) {
      const data = editing.data;
      const months = data.months.slice();
      months[Number(data.month)] = pageFields(data);
      return record({...calendarPage(editing.template,{...data,months},Number(fields.month)),...fields});
    }
    return record({ ...editing.data, ...fields });
  }

  function setCalendarHighlight(date, label) {
    if (!editing?.template.calendar || !validCalendarDate(date)) return null;
    const highlights = editing.data.highlights.filter((entry) => entry.date !== date);
    if (label !== null) highlights.push({ date, label });
    return change('highlights', calendarHighlights(highlights));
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
    const calendar = template.calendar;
    const useTemplateArt = calendar && (!data.photo || (calendar.artwork && data.photoPlacement !== 'background'));
    const assets = template.annual ? [...new Set(seasonalArt)] : useTemplateArt ? [calendar.illustration.src] : [];

    if (format === 'calendar' && template.cat === 'calendar') {
      const pages = Array.from({ length: 12 }, (_, month) =>
        art(template, calendarPage(template,data,month), `month-${month}`),
      );
      const year = monthData(data).year;
      return { filename: `${template.id}-${calendar ? year : 'year'}.html`, pages, assets };
    }

    if (!['svg', 'png', 'jpeg', 'print'].includes(format)) return null;
    const { year, month } = calendar ? monthData(data) : {};
    const dateSuffix = calendar ? `-${year}-${String(month + 1).padStart(2, '0')}` : '';
    return {
      filename: `${template.id}${dateSuffix}.${format === 'jpeg' ? 'jpg' : format}`,
      svg: art(template, data, 'export'),
      assets,
      width: calendar ? calendar.width * calendar.exportScale : 1440,
      height: calendar ? calendar.height * calendar.exportScale : 1920,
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
    changeFields,
    setCalendarHighlight,
    historyStep,
    canExport,
    createExport,
    reset: () => (editing ? record(defaults(editing.template)) : null),
    moveMonth: (direction) => {
      if (!editing || editing.template.cat !== 'calendar') return null;
      if (editing.template.calendar) {
        const {year,month}=monthData(editing.data);
        const next=new Date(Date.UTC(year,month+direction,1));
        if(next.getUTCFullYear()<1900||next.getUTCFullYear()>2100)return null;
        return changeFields({year:next.getUTCFullYear(),month:next.getUTCMonth()});
      }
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
