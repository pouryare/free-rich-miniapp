/**
 * Wave 12 — dock search must find Undo/Redo by name ("un" → "Undo").
 *
 * Undo/redo were hardcoded buttons outside the action registry, so the
 * Wave 11 search pool (registry actions only) could never return them —
 * and the search branch hides the history row entirely. They now live in
 * the registry as UNDO_ACTION / REDO_ACTION, and the search pool includes
 * them. The pool below mirrors ContextDock's allSearchableActions().
 */
import { describe, it, expect } from 'vitest';
import {
  TEXT_STYLE_ACTIONS,
  LIST_ACTIONS,
  TABLE_ACTIONS,
  TABLE_MATH_ACTIONS,
  MEDIA_ACTIONS,
  FORMULA_ACTION,
  LINK_ACTION,
  EXTRA_ACTIONS,
  UNDO_ACTION,
  REDO_ACTION,
  filterActions,
} from '../web/src/editor/editor-actions.js';

function flatTextStyles() {
  const out = [];
  for (const action of TEXT_STYLE_ACTIONS) {
    if (action.children) out.push(...action.children);
    else out.push(action);
  }
  return out;
}

// Mirrors ContextDock's allSearchableActions() pool.
function searchPool() {
  const seen = new Set();
  const out = [];
  const pool = [UNDO_ACTION, REDO_ACTION, ...flatTextStyles(), ...LIST_ACTIONS, ...TABLE_ACTIONS,
    ...TABLE_MATH_ACTIONS, ...MEDIA_ACTIONS, FORMULA_ACTION, LINK_ACTION, ...EXTRA_ACTIONS];
  for (const a of pool) {
    if (!a || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

const t = (key) => ({
  'toolbar.undo': 'Undo',
  'toolbar.redo': 'Redo',
  'block.blockquote': 'Quote',
}[key] || key);

describe('dock search pool includes history actions', () => {
  it('query "un" finds Undo', () => {
    const hits = filterActions(searchPool(), 'un', t);
    expect(hits.map((a) => a.id)).toContain('undo');
  });

  it('query "re" finds Redo', () => {
    const hits = filterActions(searchPool(), 're', t);
    expect(hits.map((a) => a.id)).toContain('redo');
  });

  it('undo/redo registry actions are well-formed', () => {
    expect(UNDO_ACTION.id).toBe('undo');
    expect(UNDO_ACTION.i18nKey).toBe('toolbar.undo');
    expect(typeof UNDO_ACTION.icon).toBe('function');
    expect(typeof UNDO_ACTION.run).toBe('function');
    expect(REDO_ACTION.id).toBe('redo');
    expect(REDO_ACTION.i18nKey).toBe('toolbar.redo');
  });
});
