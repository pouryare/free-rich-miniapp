/**
 * Margin notes — private drafting annotations kept in a localStorage sidecar.
 * They are anchored by an excerpt + occurrence index and NEVER enter editor
 * HTML, sent messages, drafts, or snapshots (blueprint invariant 2).
 */

export const NOTES_KEY = 'tfr-margin-notes';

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

export function createNoteStore(storage) {
  return { storage: asStorage(storage || defaultStorage()) };
}

function readNotes(store) {
  try {
    const raw = store.storage.getItem(NOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeNotes(store, notes) {
  try {
    store.storage.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    // best-effort sidecar
  }
}

export function listNotes(store) {
  return readNotes(store);
}

export function addNote(store, note) {
  const notes = readNotes(store);
  const saved = {
    excerpt: String(note.excerpt || ''),
    note: String(note.note || ''),
    occurrence: Number.isInteger(note.occurrence) ? note.occurrence : 0,
    createdAt: note.createdAt || Date.now(),
  };
  notes.push(saved);
  writeNotes(store, notes);
  return saved;
}

export function removeNote(store, index) {
  const notes = readNotes(store);
  if (!Number.isInteger(index) || index < 0 || index >= notes.length) return false;
  notes.splice(index, 1);
  writeNotes(store, notes);
  return true;
}

function plainText(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

/** Notes whose excerpt still occurs in the document text, in stored order. */
export function findNotesForHtml(store, html) {
  const text = plainText(html);
  return readNotes(store).filter((n) => n.excerpt && text.includes(n.excerpt));
}
