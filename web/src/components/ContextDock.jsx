/**
 * ContextDock — the single floating, context-aware button (wave 7).
 *
 * One draggable button whose icon follows the live caret/selection context
 * (via detectContext) and whose popover offers exactly the registry actions
 * that make sense there: inserts for an empty doc, marks for a selection,
 * block conversions for a caret, table ops in a cell, caption ops on media,
 * link ops inside a link — plus undo/redo, the direct table/link/formula
 * actions the old toolbar owned, and the layout tools (preview, outline,
 * focus, save) that used to live in the header. A search field at the top
 * of the popover (Wave 11) filters every registry action by its translated
 * label. Typing `/` at line start (or the Insert chip) opens the insert
 * palette as a mode inside this popover (Wave 13). A non-empty selection
 * is saved on open and restored before any chip runs, so a touch tap can
 * never collapse it first. Everything runs through
 * the shared action registry (editor-actions.js) — this component only picks
 * *which* actions show. The old toolbar row is gone; this is now the only
 * formatting surface besides the transient selection bubble.
 *
 * Dragging: long-press (or press-and-move past a small threshold) drags the
 * button; releasing snaps it to the nearest pane edge. Position persists in
 * localStorage (`tfr-dock-pos`); a double-tap resets it to the default
 * bottom-inline-end corner. The button is anchored to the editor pane
 * (position:absolute), never the viewport, so the keyboard opening can
 * never strand it over the text.
 *
 * Extras: a pinned row (long-press a chip to pin/unpin, max 6, localStorage),
 * one-time hints per state, and the `a11y.dockEnabled` kill switch
 * (disabled prop). Marks, block conversions, undo/redo and direct actions
 * stay open so several can be applied in a row; inserts/actions that point
 * at a dialog close the popover. Buttons preventDefault on mousedown so the
 * live selection survives.
 *
 * @module components/ContextDock
 */

import { useEffect, useRef, useState } from 'react';
import Popover from './Popover.jsx';
import { ActionChip, MarkChips } from './SelectionBubble.jsx';
import InsertPalette from './InsertPalette.jsx';
import {
  TEXT_STYLE_ACTIONS,
  LIST_ACTIONS,
  TABLE_ACTIONS,
  TABLE_MATH_ACTIONS,
  MEDIA_ACTIONS,
  FORMULA_ACTION,
  LINK_ACTION,
  EXTRA_ACTIONS,
  REDO_ACTION,
  UNDO_ACTION,
  filterActions,
  insertFormula,
  insertLink,
  insertTable,
  isActionEnabled,
  isInTableCell,
} from '../editor/editor-actions.js';
import { detectContext } from '../editor/context.js';
import {
  FocusIcon,
  ImageIcon,
  LinkIcon,
  OutlineIcon,
  ParagraphIcon,
  PreviewIcon,
  RedoIcon,
  SaveIcon,
  TableIcon,
  TextStyleIcon,
  ToolsIcon,
  UndoIcon,
  WandIcon,
} from './Icons.jsx';
import { useI18n } from '../i18n/index.js';

const PINNED_KEY = 'tfr-dock-pinned';
const POS_KEY = 'tfr-dock-pos';
const MAX_PINS = 6;
const DRAG_THRESHOLD_PX = 8;
const HINT_STATES = ['selection', 'table', 'empty'];

const STATE_ICON = {
  empty: WandIcon,
  selection: TextStyleIcon,
  block: ParagraphIcon,
  table: TableIcon,
  media: ImageIcon,
  link: LinkIcon,
};

function loadPins() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PINNED_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string').slice(0, MAX_PINS) : [];
  } catch {
    return [];
  }
}

/** Flat text-style actions (heading children in, parent out) — same rule as the bubble. */
function flatTextStyles() {
  const out = [];
  for (const action of TEXT_STYLE_ACTIONS) {
    if (action.children) out.push(...action.children);
    else out.push(action);
  }
  return out;
}

/**
 * Dock position — the CIRCLE's anchor, never the hint pill's.
 * `side` chooses the pane's inline-start/end edge; `top` is the circle's
 * offset from the pane top, preserved exactly across drags and re-snaps
 * (Y must never drift when only the side changes). Legacy saves stored
 * `bottom` instead of `top` — migrated once in loadDockPos.
 */
const DOCK_HOME = { side: 'end', top: null };

function loadDockPos() {
  try {
    const parsed = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return { ...DOCK_HOME };
    const side = parsed.side === 'start' ? 'start' : 'end';
    let top = parsed.top;
    if (top == null && typeof parsed.bottom === 'number') {
      // legacy {side, bottom} → top derived later against the pane; keep bottom until then
      return { side, top: null, bottom: parsed.bottom };
    }
    top = top == null ? null : Math.max(0, Math.min(2000, Number(top) || 0));
    return { side, top };
  } catch {
    return { ...DOCK_HOME };
  }
}

function saveDockPos(pos) {
  try {
    const { side, top } = pos;
    localStorage.setItem(POS_KEY, JSON.stringify({ side, top }));
  } catch {}
}

/**
 * Resolve a stored position against the pane's current size.
 * `top: null` = sit 12px above the pane bottom (the default home);
 * a legacy `bottom` converts to an equivalent `top`.
 * @param {{side: string, top: number|null, bottom?: number}} pos
 * @param {number} paneHeight
 * @returns {number} top offset in px
 */
export function resolveDockTop(pos, paneHeight) {
  if (typeof pos?.top === 'number') return Math.max(0, Math.min(pos.top, Math.max(0, paneHeight - 52)));
  if (typeof pos?.bottom === 'number') return Math.max(0, paneHeight - pos.bottom - 48);
  return Math.max(0, paneHeight - 60);
}

/**
 * Snap the dragged CIRCLE to the nearest vertical (inline-start/end) edge.
 * Vertical position is taken from the circle's own rect — the pointer and
 * the wider hint pill must never define it, and Y is never rewritten here.
 * @param {HTMLElement} circle the dock button element
 * @param {HTMLElement} container pane element
 * @returns {{side: 'start'|'end', top: number}}
 */
export function snapDockPos(circle, container) {
  const r = container.getBoundingClientRect();
  const c = circle.getBoundingClientRect();
  const centerX = c.left + c.width / 2 - r.left;
  const side = centerX <= r.width / 2 ? 'start' : 'end';
  const top = Math.max(0, Math.round(c.top - r.top));
  return { side, top };
}

/**
 * Snap from the pointer-up point (Wave 10): the drag end position can no
 * longer be read off the circle after `dragPos` clears, because the button
 * re-renders at its OLD snapped edge first (sometimes) and the measured rect
 * then reports the old side. The pointer point was never moved by React.
 * @param {{x: number, y: number}} point pointer-up client coords
 * @param {{left: number, top: number, width: number}} paneRect
 * @param {{size: number}} circle
 * @returns {{side: 'start'|'end', top: number}}
 */
export function snapFromPoint(point, paneRect, circle) {
  const relX = point.x - paneRect.left;
  const relY = point.y - paneRect.top;
  const side = relX <= paneRect.width / 2 ? 'start' : 'end';
  const top = Math.max(0, Math.round(relY - circle.size / 2));
  return { side, top };
}

/**
 * @param {{
 *   editor: object|null,
 *   ctx: object,
 *   onOpenCsvWizard?: () => void,
 *   onPaletteRef?: (fn: () => void) => void,
 *   disabled?: boolean,
 *   onStateChange?: (state: string) => void,
 *   onOpenTools?: () => void,
 *   onTogglePreview?: () => void,
 *   previewOpen?: boolean,
 *   onToggleOutline?: () => void,
 *   outlineOpen?: boolean,
 *   onToggleFocus?: () => void,
 *   onSaveDraft?: () => void,
 *   dirty?: boolean,
 *   saving?: boolean,
 * }} props
 */
export default function ContextDock({
  editor,
  ctx,
  onOpenCsvWizard,
  disabled = false,
  onStateChange,
  onOpenTools,
  onTogglePreview,
  previewOpen = false,
  onToggleOutline,
  outlineOpen = false,
  onToggleFocus,
  onPaletteRef,
  onSaveDraft,
  dirty = false,
  saving = false,
}) {
  const { t } = useI18n();
  const [state, setState] = useState(() => detectContext(editor));
  const [open, setOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState(false);
  const savedSelRef = useRef(null);
  const paletteOpenRef = useRef(null);
  const [query, setQuery] = useState('');
  const [pins, setPins] = useState(loadPins);
  const [hintState, setHintState] = useState(null);
  const [pinHint, setPinHint] = useState(() => {
    try { return !localStorage.getItem('tfr-hint-dock-pin'); } catch { return false; }
  });
  const [btnEl, setBtnEl] = useState(null);
  const [dockPos, setDockPos] = useState(loadDockPos);
  const [dragPos, setDragPos] = useState(null);
  const dragRef = useRef(null);
  const suppressClickRef = useRef(false);

  // Track the live context; report it up so App can suppress the bubble.
  // Runs on every transaction (not just selectionUpdate) because content
  // changes can flip empty→block/selection without a selection event.
  useEffect(() => {
    if (!editor) return undefined;
    const update = () => {
      const next = detectContext(editor);
      setState((prev) => (prev === next ? prev : next));
      if (onStateChange) onStateChange(next);
    };
    update();
    editor.on('selectionUpdate', update);
    editor.on('transaction', update);
    window.addEventListener('resize', update);
    return () => {
      editor.off('selectionUpdate', update);
      editor.off('transaction', update);
      window.removeEventListener('resize', update);
    };
  }, [editor, onStateChange]);

  // Wave 13: a touch tap on the dock/hint can collapse the editor selection
  // before the popover opens (marks then silently no-op on Android). Save
  // the range on open and restore it before any action runs.
  const saveSelection = () => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    savedSelRef.current = from !== to ? { from, to } : null;
  };
  const restoreSelection = () => {
    const saved = savedSelRef.current;
    if (!editor || !saved) return;
    const { doc } = editor.state;
    const from = Math.max(1, Math.min(saved.from, doc.content.size));
    const to = Math.max(from, Math.min(saved.to, doc.content.size));
    editor.commands.setTextSelection({ from, to });
  };
  const openDock = (asPalette = false) => {
    saveSelection();
    setPaletteMode(asPalette);
    setOpen(true);
  };
  const closeDock = () => { setOpen(false); setPaletteMode(false); };
  paletteOpenRef.current = () => openDock(true);
  useEffect(() => {
    if (onPaletteRef) onPaletteRef(paletteOpenRef.current);
  }, [onPaletteRef]);

  // A context change makes an open popover stale — close it, except in the
  // selection state where marks are meant to be tapped repeatedly. The
  // one-time hint for a state shows until it is tapped (or context moves on).
  useEffect(() => {
    if (state !== 'selection') { setOpen(false); setPaletteMode(false); }
    if (HINT_STATES.includes(state)) {
      let seen = true;
      try { seen = !!localStorage.getItem(`tfr-hint-dock-${state}`); } catch {}
      if (!seen) {
        setHintState(state);
        try { localStorage.setItem(`tfr-hint-dock-${state}`, '1'); } catch {}
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Hide the selection bubble while the dock owns selection/table —
  // TipTap only re-evaluates shouldShow on transactions, so a stale tippy
  // would linger.
  useEffect(() => {
    const owns = state === 'selection' || state === 'table';
    document.body.classList.toggle('dock-owns-bubble', owns);
    return () => { document.body.classList.remove('dock-owns-bubble'); };
  }, [state]);

  // ── drag / snap-to-edge ──────────────────────────────────────────────
  // Drag follows the pointer free (left/top), the CIRCLE's center drives
  // the side decision, and Y is read off the circle's own rect — so the
  // hint pill (absolute, out of flow) and the pointer can never shift it.
  useEffect(() => {
    const onMove = (event) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = event.clientX - d.startX;
      const dy = event.clientY - d.startY;
      if (!d.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) d.moved = true;
      if (d.moved) setDragPos({ x: event.clientX, y: event.clientY });
    };
    const onUp = (event) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDragPos(null);
      if (!d || !d.moved) return;
      suppressClickRef.current = true;
      const pane = btnEl?.closest?.('.editor-pane');
      if (pane && btnEl) {
        // Snap from the pointer-up point, measured now — after setDragPos(null)
        // the circle may already sit at its old edge (the Wave 10 snap-back).
        const r = pane.getBoundingClientRect();
        const c = btnEl.getBoundingClientRect();
        const px = typeof event?.clientX === 'number' ? event.clientX : r.left + c.left + c.width / 2;
        const py = typeof event?.clientY === 'number' ? event.clientY : r.top + c.top + c.height / 2;
        const snapped = snapFromPoint({ x: px, y: py }, r, { size: c.width || 48 });
        setDockPos(snapped);
        saveDockPos(snapped);
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [btnEl]);

  const onDockPointerDown = (event) => {
    event.preventDefault();
    dragRef.current = {
      startX: event.clientX, startY: event.clientY,
      lastX: event.clientX, lastY: event.clientY, moved: false,
    };
  };

  const onDockClick = () => {
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    if (open) closeDock(); else openDock(false);
  };

  const onDockDoubleClick = () => {
    suppressClickRef.current = true;
    setOpen(false);
    setDockPos({ ...DOCK_HOME });
    saveDockPos({ ...DOCK_HOME });
  };

  const paneEl = btnEl?.closest?.('.editor-pane');
  const paneHeight = paneEl ? paneEl.getBoundingClientRect().height : 0;
  const dockTop = resolveDockTop(dockPos, paneHeight);
  const dockStyle = dragPos && paneEl
    ? (() => {
        const pane = paneEl.getBoundingClientRect();
        return {
          left: Math.max(0, dragPos.x - pane.left - 24),
          right: 'auto',
          top: Math.max(0, dragPos.y - pane.top - 24),
          bottom: 'auto',
        };
      })()
    : {
        top: dockTop,
        bottom: 'auto',
        ...(dockPos.side === 'start'
          ? { insetInlineStart: 12, insetInlineEnd: 'auto' }
          : { insetInlineEnd: 12, insetInlineStart: 'auto' }),
      };

  if (!editor || disabled) return null;

  const showHint = hintState === state;

  const togglePin = (action) => {
    const id = typeof action === 'string' ? action : action.id;
    setPinHint(false);
    try { localStorage.setItem('tfr-hint-dock-pin', '1'); } catch {}
    setPins((prev) => {
      const next = prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id].slice(-MAX_PINS);
      try { localStorage.setItem(PINNED_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const runAndClose = () => { restoreSelection(); closeDock(); };
  const Icon = STATE_ICON[state] || WandIcon;

  // Direct (menu-less) actions the old toolbar owned: table / link / formula.
  // Same table-cell guard as the toolbar's direct() helper.
  const direct = (fn) => {
    if (!editor) return;
    if (isInTableCell(editor)) {
      ctx.notify('toast.tableCellPlainText', 'info');
      return;
    }
    Promise.resolve(fn(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
  };

  const canUndo = !!editor && editor.can().undo();
  const canRedo = !!editor && editor.can().redo();

  const layoutTools = [
    onOpenTools && { key: 'tools', Icon: ToolsIcon, label: t('tools.title'), active: false, onClick: () => { setOpen(false); onOpenTools(); } },
    onTogglePreview && { key: 'preview', Icon: PreviewIcon, label: t('titlebar.preview'), active: previewOpen, onClick: () => onTogglePreview() },
    onToggleOutline && { key: 'outline', Icon: OutlineIcon, label: t('outline.title'), active: outlineOpen, onClick: () => onToggleOutline() },
    onToggleFocus && { key: 'focus', Icon: FocusIcon, label: t('focus.enter'), active: false, onClick: () => { setOpen(false); onToggleFocus(); } },
  ].filter(Boolean);

  // ── per-state action lists, straight from the shared registry ──
  const insertTableAction = EXTRA_ACTIONS.find((a) => a.id === 'insertTable');
  const captionAction = MEDIA_ACTIONS.find((a) => a.id === 'caption');
  const blockOps = ['duplicateBlock', 'moveBlockUp', 'moveBlockDown', 'deleteBlock']
    .map((id) => EXTRA_ACTIONS.find((a) => a.id === id))
    .filter(Boolean);

  // Wave 11 search: every registry action, headings flattened, de-duplicated.
  const allSearchableActions = () => {
    const seen = new Set();
    const out = [];
    const pool = [UNDO_ACTION, REDO_ACTION, ...stateActions(), ...flatTextStyles(), ...LIST_ACTIONS, ...TABLE_ACTIONS,
      ...TABLE_MATH_ACTIONS, ...MEDIA_ACTIONS, FORMULA_ACTION, LINK_ACTION, ...EXTRA_ACTIONS];
    for (const a of pool) {
      if (!a || seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
    }
    return out;
  };

  const stateActions = () => {
    switch (state) {
      case 'empty':
        return [...MEDIA_ACTIONS.filter((a) => a.id !== 'caption'), insertTableAction, FORMULA_ACTION].filter(Boolean);
      case 'block':
        return [...flatTextStyles(), ...LIST_ACTIONS, ...blockOps];
      case 'table':
        return [...TABLE_ACTIONS, ...TABLE_MATH_ACTIONS];
      case 'media':
        return [captionAction, ...blockOps].filter(Boolean);
      case 'link':
        return [];
      default:
        return [];
    }
  };

  const pinnedActions = pins
    .map((id) => [...stateActions(), ...flatTextStyles(), ...LIST_ACTIONS, ...TABLE_ACTIONS, ...TABLE_MATH_ACTIONS,
      ...MEDIA_ACTIONS, FORMULA_ACTION, ...EXTRA_ACTIONS].find((a) => a && a.id === id))
    .filter((a) => a && isActionEnabled(a, editor));

  const linkHref = state === 'link' ? editor.getAttributes('link').href || '' : '';

  const chipRow = (actions, keyPrefix, extra = {}) => (
    <div className="sb-row" key={keyPrefix}>
      {actions
        .filter((a) => a && isActionEnabled(a, editor))
        .map((a) => (
          <ActionChip
            key={`${keyPrefix}-${a.id}`}
            action={a}
            editor={editor}
            ctx={ctx}
            onAction={extra.onAction ? (action) => { restoreSelection(); extra.onAction(action); } : undefined}
            onRestore={restoreSelection}
            onLongPress={togglePin}
            pinned={pins.includes(a.id)}
            showLabel
          />
        ))}
    </div>
  );

  const runPaletteAction = (action) => {
    restoreSelection();
    Promise.resolve(action.run(editor, ctx)).catch(() => ctx.notify('toast.networkError', 'error'));
    closeDock();
  };

  const popoverBody = paletteMode ? (
    <>
      <div className="dock-head">{t('dock.insert')}</div>
      <InsertPalette editor={editor} onRun={runPaletteAction} onBack={() => setPaletteMode(false)} />
    </>
  ) : (
    <>
      <div className="dock-head">{t(`dock.${state}`)}</div>
      <div className="dock-search">
        <input
          type="search"
          className="dock-search-input"
          value={query}
          placeholder={t('dock.searchPlaceholder')}
          aria-label={t('dock.searchPlaceholder')}
          onChange={(e) => setQuery(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
        />
      </div>
      {query ? (
        <>
          {filterActions(allSearchableActions(), query, t).length > 0
            ? chipRow(filterActions(allSearchableActions(), query, t), 'search', { onAction: runAndClose })
            : <div className="dock-pin-hint">{t('dock.noResults')}</div>}
        </>
      ) : (<>
      {pinHint && <div className="dock-pin-hint">{t('dock.pinHint')}</div>}
      <div className="sb-row dock-history">
        <button
          type="button"
          className="sb-btn"
          title={t('dock.insert')}
          aria-label={t('dock.insert')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setPaletteMode(true)}
        >
          <WandIcon size={16} />
          <span className="sb-label">{t('dock.insert')}</span>
        </button>
        <button
          type="button"
          className="sb-btn"
          title={t('toolbar.undo')}
          aria-label={t('toolbar.undo')}
          disabled={!canUndo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => editor && editor.chain().focus().undo().run()}
        >
          <UndoIcon size={16} />
          <span className="sb-label">{t('toolbar.undo')}</span>
        </button>
        <button
          type="button"
          className="sb-btn"
          title={t('toolbar.redo')}
          aria-label={t('toolbar.redo')}
          disabled={!canRedo}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => editor && editor.chain().focus().redo().run()}
        >
          <RedoIcon size={16} />
          <span className="sb-label">{t('toolbar.redo')}</span>
        </button>
        <span className="table-bubble-sep" />
        <button
          type="button"
          className={`sb-btn${editor && editor.isActive('table') ? ' active' : ''}`}
          title={t('toolbar.table')}
          aria-label={t('toolbar.table')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { direct(insertTable); setOpen(false); }}
        >
          <TableIcon size={16} />
          <span className="sb-label">{t('toolbar.table')}</span>
        </button>
        <button
          type="button"
          className={`sb-btn${editor && editor.isActive('link') ? ' active' : ''}`}
          title={t('toolbar.link')}
          aria-label={t('toolbar.link')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { direct(insertLink); setOpen(false); }}
        >
          <LinkIcon size={16} />
          <span className="sb-label">{t('toolbar.link')}</span>
        </button>
        <button
          type="button"
          className="sb-btn"
          title={t('toolbar.formula')}
          aria-label={t('toolbar.formula')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { direct(insertFormula); setOpen(false); }}
        >
          <TextStyleIcon size={16} />
          <span className="sb-label">{t('toolbar.formula')}</span>
        </button>
      </div>
      {layoutTools.length > 0 && (
        <div className="sb-row dock-layout">
          {layoutTools.map((tool) => (
            <button
              key={tool.key}
              type="button"
              className={`sb-btn${tool.active ? ' active' : ''}`}
              title={tool.label}
              aria-label={tool.label}
              aria-pressed={tool.active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={tool.onClick}
            >
              <tool.Icon size={16} />
              <span className="sb-label">{tool.label}</span>
            </button>
          ))}
          {onSaveDraft && (
            <button
              type="button"
              className="sb-btn"
              title={t('titlebar.saveDraft')}
              aria-label={t('titlebar.saveDraft')}
              disabled={saving}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onSaveDraft(); }}
            >
              <SaveIcon size={16} />
              <span className="sb-label">{t('titlebar.saveDraft')}</span>
              {dirty && <span className="dock-dirty-dot" aria-hidden="true" />}
            </button>
          )}
        </div>
      )}
      {pinnedActions.length > 0 && (
        <>
          <div className="dock-section">{t('dock.pinned')}</div>
          {chipRow(pinnedActions, 'pins', { onAction: runAndClose })}
        </>
      )}
      {state === 'selection' && (
        <div className="sb-row">
          <MarkChips editor={editor} ctx={ctx} onAction={runAndClose} onRestore={restoreSelection} onLongPress={togglePin} pins={pins} />
        </div>
      )}
      {state === 'block' && (
        <>
          <div className="dock-section">{t('dock.sectionText')}</div>
          {chipRow(flatTextStyles(), 'block-text', { onAction: runAndClose })}
          <div className="dock-section">{t('dock.sectionLists')}</div>
          {chipRow(LIST_ACTIONS, 'block-lists', { onAction: runAndClose })}
          <div className="dock-section">{t('dock.sectionBlock')}</div>
          {chipRow(blockOps, 'block-ops', { onAction: runAndClose })}
        </>
      )}
      {state !== 'selection' && state !== 'link' && state !== 'block' && chipRow(stateActions(), state, { onAction: runAndClose })}
      {state === 'empty' && onOpenCsvWizard && (
        <button
          type="button"
          className="sb-btn wide dock-csv"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { setOpen(false); onOpenCsvWizard(); }}
        >
          {t('tools.importCsv')}
        </button>
      )}
      {state === 'link' && linkHref && (
        <div className="dock-link-row">
          <button
            type="button"
            className="sb-btn wide"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { window.open(linkHref, '_blank', 'noopener'); setOpen(false); }}
          >
            {t('dock.openLink')}
          </button>
          <button
            type="button"
            className="sb-btn wide"
            onMouseDown={(e) => e.preventDefault()}
            onClick={async () => {
              try { await navigator.clipboard.writeText(linkHref); } catch {}
              setOpen(false);
            }}
          >
            {t('dock.copyLink')}
          </button>
          <ActionChip action={LINK_ACTION} editor={editor} ctx={ctx} onAction={runAndClose} />
          <button
            type="button"
            className="sb-btn wide danger"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { editor.chain().focus().unsetLink().run(); setOpen(false); }}
          >
            {t('dock.removeLink')}
          </button>
        </div>
      )}
      </>)}
    </>
  );

  return (
    <>
      <div className="context-dock" style={dockStyle}>
        {showHint && (
          <button type="button" className="dock-hint" onPointerDown={(e) => e.preventDefault()} onClick={() => { setHintState(null); openDock(false); }}>
            {t(`dock.hint.${state}`)}
          </button>
        )}
        <button
          ref={(el) => setBtnEl(el)}
          type="button"
          className={`context-dock-btn${dragPos ? ' dragging' : ''}`}
          title={t('dock.label')}
          aria-label={t('dock.label')}
          aria-haspopup="menu"
          aria-expanded={open}
          style={{ touchAction: 'none' }}
          onPointerDown={onDockPointerDown}
          onClick={onDockClick}
          onDoubleClick={onDockDoubleClick}
        >
          <Icon size={22} />
        </button>
      </div>
      <Popover anchorEl={btnEl} open={open} onClose={closeDock} align="end" placement="top" className="dock-popover">
        {popoverBody}
      </Popover>
    </>
  );
}
