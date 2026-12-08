/**
 * ContextDock — the floating, context-aware button (wave 5 phase 3).
 *
 * One button whose icon follows the live caret/selection context (via
 * detectContext) and whose popover offers exactly the registry actions that
 * make sense there: inserts for an empty doc, marks for a selection, block
 * conversions for a caret, table ops in a cell, caption ops on media, and
 * link ops inside a link. Everything runs through the shared action registry
 * (editor-actions.js) — this component only picks *which* actions show.
 *
 * Extras: a pinned row (manual pins, max 6, localStorage), a block gutter
 * handle that opens the same popover anchored to the active block, one-time
 * hints per state, and the `a11y.dockEnabled` kill switch (disabled prop).
 * Marks and block conversions stay open so several can be applied in a row;
 * inserts/actions close the popover. Buttons preventDefault on mousedown so
 * the live selection survives.
 *
 * @module components/ContextDock
 */

import { useEffect, useRef, useState } from 'react';
import Popover from './Popover.jsx';
import { ActionChip, MarkChips } from './SelectionBubble.jsx';
import {
  TEXT_STYLE_ACTIONS,
  LIST_ACTIONS,
  TABLE_ACTIONS,
  TABLE_MATH_ACTIONS,
  MEDIA_ACTIONS,
  FORMULA_ACTION,
  LINK_ACTION,
  EXTRA_ACTIONS,
  isActionEnabled,
} from '../editor/editor-actions.js';
import { detectContext } from '../editor/context.js';
import {
  WandIcon,
  TextStyleIcon,
  ParagraphIcon,
  TableIcon,
  ImageIcon,
  LinkIcon,
} from './Icons.jsx';
import { useI18n } from '../i18n/index.js';

const PINNED_KEY = 'tfr-dock-pinned';
const MAX_PINS = 6;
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
 * @param {{
 *   editor: object|null,
 *   ctx: object,
 *   onOpenCsvWizard?: () => void,
 *   disabled?: boolean,
 *   onStateChange?: (state: string) => void,
 * }} props
 */
export default function ContextDock({ editor, ctx, onOpenCsvWizard, disabled = false, onStateChange }) {
  const { t } = useI18n();
  const [state, setState] = useState(() => detectContext(editor));
  const [open, setOpen] = useState(false);
  const [gutterOpen, setGutterOpen] = useState(false);
  const [pins, setPins] = useState(loadPins);
  const [hintState, setHintState] = useState(null);
  const [gutterPos, setGutterPos] = useState(null);
  const [btnEl, setBtnEl] = useState(null);
  const [gutterEl, setGutterEl] = useState(null);

  // Track the live context; report it up so App can suppress the bubble.
  // Runs on every transaction (not just selectionUpdate) because content
  // changes can flip empty→block/selection without a selection event.
  useEffect(() => {
    if (!editor) return undefined;
    const update = () => {
      const next = detectContext(editor);
      setState((prev) => (prev === next ? prev : next));
      if (onStateChange) onStateChange(next);
      // Gutter handle follows the caret line (block state only).
      if (next === 'block') {
        try {
          const coords = editor.view.coordsAtPos(editor.state.selection.from, { side: -1 });
          setGutterPos({ top: coords.top });
        } catch {
          setGutterPos(null);
        }
      } else {
        setGutterPos(null);
      }
    };
    update();
    editor.on('selectionUpdate', update);
    editor.on('transaction', update);
    return () => {
      editor.off('selectionUpdate', update);
      editor.off('transaction', update);
    };
  }, [editor, onStateChange]);

  // A context change makes an open popover stale — close it, except in the
  // selection state where marks are meant to be tapped repeatedly. The
  // one-time hint for a state shows until it is tapped (or context moves on).
  useEffect(() => {
    if (state !== 'selection') setOpen(false);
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

  // Collapse the top toolbar while a dock popover is open (plan task 3.3);
  // also hide the selection bubble while the dock owns selection/table —
  // TipTap only re-evaluates shouldShow on transactions, so the stale tippy
  // would linger until the next selection change otherwise.
  useEffect(() => {
    const owns = state === 'selection' || state === 'table';
    document.body.classList.toggle('dock-popover-open', open || gutterOpen);
    document.body.classList.toggle('dock-owns-bubble', owns);
    return () => { document.body.classList.remove('dock-popover-open', 'dock-owns-bubble'); };
  }, [open, gutterOpen, state]);

  if (!editor || disabled) return null;

  const showHint = hintState === state;
  const Icon = STATE_ICON[state] || WandIcon;

  const togglePin = (id) => {
    setPins((prev) => {
      const next = prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id].slice(-MAX_PINS);
      try { localStorage.setItem(PINNED_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const runAndClose = () => setOpen(false);

  // ── per-state action lists, straight from the shared registry ──
  const insertTable = EXTRA_ACTIONS.find((a) => a.id === 'insertTable');
  const captionAction = MEDIA_ACTIONS.find((a) => a.id === 'caption');
  const blockOps = ['duplicateBlock', 'moveBlockUp', 'moveBlockDown', 'deleteBlock']
    .map((id) => EXTRA_ACTIONS.find((a) => a.id === id))
    .filter(Boolean);

  const stateActions = () => {
    switch (state) {
      case 'empty':
        return [...MEDIA_ACTIONS.filter((a) => a.id !== 'caption'), insertTable, FORMULA_ACTION].filter(Boolean);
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
          <span key={`${keyPrefix}-${a.id}`} className="dock-chip-wrap">
            <ActionChip action={a} editor={editor} ctx={ctx} onAction={extra.onAction} />
            <button
              type="button"
              className={`dock-pin${pins.includes(a.id) ? ' pinned' : ''}`}
              title={t('dock.pin')}
              aria-label={t('dock.pin')}
              aria-pressed={pins.includes(a.id)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => togglePin(a.id)}
            >
              📌
            </button>
          </span>
        ))}
    </div>
  );

  const popoverBody = (
    <>
      <div className="dock-head">{t(`dock.${state}`)}</div>
      {pinnedActions.length > 0 && (
        <>
          <div className="dock-section">{t('dock.pinned')}</div>
          {chipRow(pinnedActions, 'pins', { onAction: runAndClose })}
        </>
      )}
      {state === 'selection' && (
        <div className="sb-row">
          <MarkChips editor={editor} ctx={ctx} />
        </div>
      )}
      {state !== 'selection' && state !== 'link' && chipRow(stateActions(), state, { onAction: runAndClose })}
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
    </>
  );

  return (
    <>
      {state !== 'selection' && state !== 'table' && state !== 'empty' && gutterPos && (
        <button
          ref={(el) => setGutterEl(el)}
          type="button"
          className="block-gutter-handle"
          style={{ top: gutterPos.top }}
          title={t('dock.label')}
          aria-label={t('dock.label')}
          aria-haspopup="menu"
          aria-expanded={gutterOpen}
          onClick={() => setGutterOpen((v) => !v)}
        >
          <ParagraphIcon size={14} />
        </button>
      )}
      <div className="context-dock">
        {showHint && (
          <button type="button" className="dock-hint" onClick={() => { setHintState(null); setOpen(true); }}>
            {t(`dock.hint.${state}`)}
          </button>
        )}
        <button
          ref={(el) => setBtnEl(el)}
          type="button"
          className="context-dock-btn"
          title={t('dock.label')}
          aria-label={t('dock.label')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <Icon size={22} />
        </button>
      </div>
      <Popover anchorEl={btnEl} open={open} onClose={() => setOpen(false)} align="end" placement="top" className="dock-popover">
        {popoverBody}
      </Popover>
      <Popover anchorEl={gutterEl} open={gutterOpen} onClose={() => setGutterOpen(false)} align="start" placement="bottom" className="dock-popover">
        {popoverBody}
      </Popover>
    </>
  );
}
