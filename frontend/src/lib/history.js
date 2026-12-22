/** history.js — the last imports, kept in this browser only. */

const KEY = 'crate-history';
const MAX_ENTRIES = 20;

export function loadHistory(storage = globalThis.localStorage) {
  try {
    const entries = JSON.parse(storage.getItem(KEY));
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

function save(entries, storage) {
  try { storage.setItem(KEY, JSON.stringify(entries)); } catch { /* full or blocked: history is optional */ }
  return entries;
}

export function addToHistory(entry, storage = globalThis.localStorage) {
  return save([entry, ...loadHistory(storage).filter((e) => e.id !== entry.id)].slice(0, MAX_ENTRIES), storage);
}

export const clearHistory = (storage = globalThis.localStorage) => save([], storage);
