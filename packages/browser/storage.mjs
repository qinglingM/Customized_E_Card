const prefix = 'little-rituals:v1:';
const legacyPrefixes = ['lr-', 'lr-mobile-'];
const collections = ['favorites', 'purchased', 'drafts'];

export function isLibraryKey(key) {
  return (
    key === null ||
    collections.some((collection) => key === prefix + collection)
  );
}

function mergeLegacy(collection, lists) {
  if (collection !== 'drafts') return [...new Set(lists.flat())];

  const byId = new Map();
  for (const draft of lists.flat()) {
    if (!draft || typeof draft.id !== 'string') continue;
    const previous = byId.get(draft.id);
    if (!previous || Number(draft.updated) > Number(previous.updated)) {
      byId.set(draft.id, draft);
    }
  }
  return [...byId.values()].sort(
    (a, b) => Number(b.updated) - Number(a.updated),
  );
}

export function createStorage(getStorage = () => window.localStorage) {
  function read(key) {
    try {
      const value = getStorage().getItem(key);
      if (value === null) return null;
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function save(collection, values) {
    try {
      getStorage().setItem(prefix + collection, JSON.stringify(values));
      return true;
    } catch {
      return false;
    }
  }

  return {
    load(collection) {
      const shared = read(prefix + collection);
      if (shared) return shared;

      const legacy = legacyPrefixes.map(
        (legacyPrefix) => read(legacyPrefix + collection) || [],
      );
      const merged = mergeLegacy(collection, legacy);
      if (merged.length) save(collection, merged);
      return merged;
    },
    save,
  };
}
