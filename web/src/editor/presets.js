/**
 * Destination presets — device-local send profiles (chat + mode + RTL +
 * business connection). Applying a preset only copies values into Settings
 * state; the non-private confirmation at send time still applies.
 */

export const PRESETS_KEY = 'tfr-presets';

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

export function createPresetStore(storage) {
  return { storage: asStorage(storage || defaultStorage()) };
}

function read(store) {
  try {
    const raw = store.storage.getItem(PRESETS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(store, list) {
  try {
    store.storage.setItem(PRESETS_KEY, JSON.stringify(list));
  } catch {
    // best-effort local metadata
  }
}

export function listPresets(store) {
  return read(store).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

export function savePreset(store, preset) {
  const name = String(preset.name || '').trim().slice(0, 60);
  if (!name) return null;
  const saved = {
    name,
    chatId: String(preset.chatId || ''),
    mode: ['rich', 'draft', 'edit'].includes(preset.mode) ? preset.mode : 'rich',
    rtl: !!preset.rtl,
    businessConnectionId: String(preset.businessConnectionId || ''),
  };
  const list = read(store).filter((p) => p.name !== name);
  list.push(saved);
  write(store, list);
  return saved;
}

export function deletePreset(store, name) {
  const before = read(store);
  const after = before.filter((p) => p.name !== name);
  if (after.length !== before.length) write(store, after);
  return after.length !== before.length;
}
