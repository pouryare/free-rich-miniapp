/**
 * Offline outbox — failed sends are queued in localStorage and retried
 * automatically when connectivity returns. Payloads are the exact endpoint
 * inputs, so a retry resends the identical message (no silent edits).
 * Entries expire after 24h so a forgotten queue cannot fire unexpectedly.
 */

const KEY = 'tfr-outbox';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

// Storage seam: real localStorage in the app, in-memory fallback in tests/SSR.
let memoryStore = null;
function storage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* blocked storage falls through */ }
  if (!memoryStore) {
    const map = new Map();
    memoryStore = {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
      removeItem: (k) => { map.delete(k); },
      clear: () => map.clear(),
    };
  }
  return memoryStore;
}

export function loadOutbox() {
  try {
    const raw = storage().getItem(KEY);
    const items = raw ? JSON.parse(raw) : [];
    const now = Date.now();
    return (Array.isArray(items) ? items : []).filter((i) => i && now - (i.queuedAt || 0) < MAX_AGE_MS);
  } catch {
    return [];
  }
}

export function saveOutbox(items) {
  try { storage().setItem(KEY, JSON.stringify(items)); } catch { /* full/blocked storage: queue is best-effort */ }
}

/** Test helper: wipe the queue. */
export function clearOutbox() {
  try { storage().removeItem(KEY); } catch { /* ignore */ }
}

export function enqueueOutbox(entry) {
  const items = loadOutbox();
  items.push({ ...entry, queuedAt: Date.now() });
  saveOutbox(items.slice(-20));
  return items;
}

/**
 * Drain the queue through `send(name, input)`. Stops at the first failure so
 * ordering is preserved; successes are removed.
 * @returns {Promise<{sent: number, remaining: number}>}
 */
export async function drainOutbox(send) {
  let items = loadOutbox();
  let sent = 0;
  while (items.length) {
    const [head, ...rest] = items;
    let result;
    try {
      result = await send(head.name, head.input);
    } catch {
      break;
    }
    if (!result || !result.ok) break;
    sent += 1;
    items = rest;
    saveOutbox(items);
  }
  return { sent, remaining: items.length };
}
