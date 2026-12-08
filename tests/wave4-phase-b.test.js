import { describe, it, expect } from 'vitest';
import { createPresetStore, listPresets, savePreset, deletePreset } from '../web/src/editor/presets.js';
import {
  createLibraryMetaStore,
  getLibraryMeta,
  setLibraryMeta,
  listFolders,
  filterLibraryItems,
} from '../web/src/editor/library-meta.js';

describe('destination presets', () => {
  it('saves, lists sorted, replaces by name, and deletes', () => {
    const store = createPresetStore(new Map());
    savePreset(store, { name: 'Channel', chatId: '@chan', mode: 'rich', rtl: true });
    savePreset(store, { name: 'Invoices', chatId: '-1001', mode: 'edit', rtl: false, businessConnectionId: 'biz1' });
    savePreset(store, { name: 'Channel', chatId: '@new', mode: 'draft' });
    const list = listPresets(store);
    expect(list.map((p) => p.name)).toEqual(['Channel', 'Invoices']);
    expect(list[0]).toEqual({ name: 'Channel', chatId: '@new', mode: 'draft', rtl: false, businessConnectionId: '' });
    expect(deletePreset(store, 'Invoices')).toBe(true);
    expect(listPresets(store)).toHaveLength(1);
  });

  it('rejects empty names and unknown modes', () => {
    const store = createPresetStore(new Map());
    expect(savePreset(store, { name: '  ' })).toBeNull();
    expect(savePreset(store, { name: 'X', mode: 'nope' }).mode).toBe('rich');
  });
});

describe('library sidecar metadata', () => {
  it('stores folder and tags per item without touching server fields', () => {
    const store = createLibraryMetaStore(new Map());
    const item = { kind: 'template', name: 'invoice' };
    setLibraryMeta(store, item, { folder: 'Finance', tags: [' monthly ', 'fa'] });
    expect(getLibraryMeta(store, item)).toEqual({ folder: 'Finance', tags: ['monthly', 'fa'] });
    expect(getLibraryMeta(store, { kind: 'draft', name: 'other' })).toEqual({ folder: '', tags: [] });
  });

  it('lists folders and filters by search text and folder', () => {
    const store = createLibraryMetaStore(new Map());
    const items = [
      { kind: 'template', name: 'invoice' },
      { kind: 'template', name: 'announcement' },
      { kind: 'draft', name: 'report' },
    ];
    setLibraryMeta(store, items[0], { folder: 'Finance', tags: ['billing'] });
    setLibraryMeta(store, items[1], { folder: 'News', tags: [] });
    expect(listFolders(store, items)).toEqual(['Finance', 'News']);
    expect(filterLibraryItems(store, items, { query: 'BILL' }).map((i) => i.name)).toEqual(['invoice']);
    expect(filterLibraryItems(store, items, { folder: 'News' }).map((i) => i.name)).toEqual(['announcement']);
    expect(filterLibraryItems(store, items, {}).map((i) => i.name)).toEqual(['invoice', 'announcement', 'report']);
  });
});
