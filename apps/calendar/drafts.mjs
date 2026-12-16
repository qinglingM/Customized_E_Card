// Browser drafts contain edits only. They never grant rights or store a paid template.
let database;
function open() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const req = indexedDB.open('little-rituals-months', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('drafts');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return database;
}
export async function monthlyDraft(key, value) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', value === undefined ? 'readonly' : 'readwrite');
    const drafts = tx.objectStore('drafts');
    const req =
      value === undefined
        ? drafts.get(key)
        : value === null
          ? drafts.delete(key)
          : drafts.put(value, key);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

export async function monthlyKeys(actor) {
  const db = await open();
  return new Promise((resolve,reject) => {
    const req = db.transaction('drafts').objectStore('drafts').getAllKeys();
    req.onsuccess = () => resolve(req.result.filter(key=>Array.isArray(key) && key[0]===actor));
    req.onerror = () => reject(req.error);
  });
}
