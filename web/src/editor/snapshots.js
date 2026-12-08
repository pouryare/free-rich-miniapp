/**
 * Device-local document snapshots (save points). Stored separately from the
 * draft and never included in sent HTML (blueprint invariant 2).
 */

export const SNAPSHOT_KEY = 'tfr-snapshots';
export const MAX_SNAPSHOTS = 10;

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readList(store) {
  try {
    const raw = store.storage.getItem(SNAPSHOT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(store, list) {
  try {
    store.storage.setItem(SNAPSHOT_KEY, JSON.stringify(list.slice(0, MAX_SNAPSHOTS)));
  } catch {
    // Quota/blocked storage: snapshots are best-effort safety nets.
  }
}

/** Wrap a Map-like or Storage-like backend (tests inject a Map shim). */
export function createSnapshotStore(storage) {
  const backend = storage || defaultStorage();
  if (!backend) {
    const mem = new Map();
    return { storage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) } };
  }
  if (typeof backend.getItem === 'function') return { storage: backend };
  // Plain Map test double.
  return {
    storage: {
      getItem: (k) => (backend.has(k) ? backend.get(k) : null),
      setItem: (k, v) => backend.set(k, v),
    },
  };
}

export function listSnapshots(store) {
  return readList(store).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
}

export function snapshotHtml(store, html, at = Date.now()) {
  const list = readList(store);
  const snap = { id: `s${at}-${Math.random().toString(36).slice(2, 8)}`, html: String(html || ''), at };
  list.unshift(snap);
  writeList(store, list.slice(0, MAX_SNAPSHOTS));
  return snap;
}

export function removeSnapshot(store, id) {
  const before = readList(store);
  const after = before.filter((s) => s.id !== id);
  if (after.length !== before.length) writeList(store, after);
  return after.length !== before.length;
}
