/**
 * Sheet — shared overlay/sheet shell (wave 5 Phase 2).
 *
 * Desktop (≥640px): centered modal, identical to the pre-wave-5 sheets.
 * Phone (<640px): bottom sheet anchored to the viewport bottom with a drag
 * handle; swipe-down on the handle/header closes (body scroll stays native).
 * Height follows the *visual* viewport (`--sheet-vh`) so the software
 * keyboard never covers the first inputs. Backdrop dismiss uses the Phase 0
 * guards (pointer events + opening-tap window).
 *
 * @module components/Sheet
 */
import { useEffect, useRef } from 'react';
import { CloseIcon } from './Icons.jsx';
import { useI18n } from '../i18n/index.js';
import { withinOpenGuard } from '../lib/dismiss.js';

const SWIPE_CLOSE_PX = 120;

/**
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   title?: string,
 *   className?: string,
 *   children: React.ReactNode,
 * }} props
 */
export default function Sheet({ open, onClose, title, className = '', children }) {
  const { t } = useI18n();
  const panelRef = useRef(null);
  const openedAtRef = useRef(0);
  const dragRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    openedAtRef.current = Date.now();
    const panel = panelRef.current;
    const syncVh = () => {
      if (!panel) return;
      const vv = window.visualViewport;
      const h = vv ? vv.height : window.innerHeight;
      panel.style.setProperty('--sheet-vh', `${h}px`);
    };
    syncVh();
    window.addEventListener('resize', syncVh);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', syncVh);
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('resize', syncVh);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', syncVh);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const onBackdropPointerDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (withinOpenGuard(openedAtRef.current, Date.now())) return;
    onClose();
  };

  const onDragStart = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragRef.current = { startY: event.clientY, startT: performance.now(), id: event.pointerId };
  };
  const onDragMove = (event) => {
    const d = dragRef.current;
    if (!d || d.id !== event.pointerId) return;
    const dy = Math.max(0, event.clientY - d.startY);
    if (panelRef.current) panelRef.current.style.transform = `translateY(${dy}px)`;
  };
  const onDragEnd = (event) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    const dy = Math.max(0, event.clientY - d.startY);
    const dt = Math.max(1, performance.now() - d.startT);
    const velocity = dy / dt; // px per ms
    if (panelRef.current) panelRef.current.style.transform = '';
    if (dy > SWIPE_CLOSE_PX || velocity > 0.6) onClose();
  };

  return (
    <div className="overlay sheet-overlay" onPointerDown={onBackdropPointerDown}>
      <div
        ref={panelRef}
        className={`sheet sheet-panel ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title || undefined}
      >
        <div
          className="sheet-handle-zone"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          style={{ touchAction: 'none' }}
        >
          <div className="sheet-handle" aria-hidden="true" />
          <div className="sheet-head">
            {title ? <h3>{title}</h3> : <span />}
            <button type="button" className="sheet-close" onClick={onClose} aria-label={t('window.close')}>
              <CloseIcon />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
