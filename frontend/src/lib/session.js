/**
 * session.js — keeps the import in progress across reloads and logins.
 *
 * IndexedDB rather than localStorage, because the search results of a long
 * list exceed the localStorage quota. Every failure is ignored: without
 * storage the app works as before, it just forgets on reload.
 */

const DB = 'crate';
const STORE = 'session';
const KEY = 'current';
const VERSION = 1;                         // bump when the saved shape changes
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function withStore(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function loadSession() {
  try {
    const saved = await withStore('readonly', (store) => store.get(KEY));
    if (saved?.version !== VERSION || Date.now() - saved.savedAt > MAX_AGE_MS) return null;
    return saved.state;
  } catch {
    return null;
  }
}

export const saveSession = (state) =>
  withStore('readwrite', (store) => store.put({ version: VERSION, savedAt: Date.now(), state }, KEY)).catch(() => {});

export const clearSession = () =>
  withStore('readwrite', (store) => store.delete(KEY)).catch(() => {});
