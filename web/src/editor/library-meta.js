/**
 * Library sidecar metadata — folders and tags per library item, kept in
 * localStorage keyed by `${kind}:${name}`. The server remains the source of
 * truth for item content; this only organizes how items are presented.
 */

export const LIBRARY_META_KEY = 'tfr-library-meta';

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function asStorage(backend) {
  if (!backend) {
    const mem = new Map();
    return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
  }
  if (typeof backend.getItem === 'function') return backend;
  return {
    getItem: (k) => (backend.has(k) ? backend.get(k) : null),
    setItem: (k, v) => backend.set(k, v),
  };
}

export function createLibraryMetaStore(storage) {
  return { storage: asStorage(storage || defaultStorage()) };
}

export function libraryKey(item) {
  return `${item.kind}:${item.name}`;
}

function read(store) {
  try {
    const raw = store.storage.getItem(LIBRARY_META_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function write(store, meta) {
  try {
    store.storage.setItem(LIBRARY_META_KEY, JSON.stringify(meta));
  } catch {
    // best-effort local metadata
  }
}

export function getLibraryMeta(store, item) {
  const meta = read(store)[libraryKey(item)];
  return {
    folder: (meta && meta.folder) || '',
    tags: meta && Array.isArray(meta.tags) ? meta.tags : [],
  };
}

export function setLibraryMeta(store, item, patch) {
  const meta = read(store);
  const key = libraryKey(item);
  const current = meta[key] || { folder: '', tags: [] };
  meta[key] = {
    folder: String(patch.folder !== undefined ? patch.folder : current.folder || '').slice(0, 60),
    tags: (patch.tags !== undefined ? patch.tags : current.tags || [])
      .map((t) => String(t).trim().slice(0, 30))
      .filter(Boolean)
      .slice(0, 12),
  };
  write(store, meta);
  return meta[key];
}

export function listFolders(store, items) {
  const folders = new Set();
  for (const item of items || []) {
    const folder = getLibraryMeta(store, item).folder;
    if (folder) folders.add(folder);
  }
  return [...folders].sort((a, b) => a.localeCompare(b));
}

/** Filter library items by case-insensitive name/folder/tag search + folder. */
export function filterLibraryItems(store, items, { query = '', folder = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  return (items || []).filter((item) => {
    const meta = getLibraryMeta(store, item);
    if (folder && meta.folder !== folder) return false;
    if (!q) return true;
    const haystack = `${item.name} ${item.kind} ${meta.folder} ${meta.tags.join(' ')}`.toLowerCase();
    return haystack.includes(q);
  });
}
