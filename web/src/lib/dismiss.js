/**
 * Dismiss helpers — shared by Popover and every sheet/dialog backdrop.
 *
 * The mobile instant-close bug: a touch tap synthesizes pointer/mouse events,
 * and a panel that mounts in response to that same tap can receive the tail
 * of the opening gesture as an "outside" event and close immediately. Two
 * guards prevent it:
 *   1. `isOutsideTap` — taps inside the panel or on its anchor never dismiss
 *      (the anchor's own click handler owns toggling).
 *   2. `withinOpenGuard` — taps within OPEN_GUARD_MS of opening are ignored,
 *      covering synthesized mouse events and WebView viewport jitter that
 *      arrive right after the opening tap.
 */

export const OPEN_GUARD_MS = 350;

/**
 * Whether a pointer target counts as "outside" the panel + anchor.
 * @param {EventTarget|null} target
 * @param {HTMLElement|null} panelEl
 * @param {HTMLElement|null} anchorEl
 * @returns {boolean}
 */
export function isOutsideTap(target, panelEl, anchorEl) {
  if (!target) return true;
  if (panelEl && panelEl.contains(target)) return false;
  if (anchorEl && anchorEl.contains(target)) return false;
  return true;
}

/**
 * Whether `now` is still within the guard window after `openedAt`
 * (the opening gesture's tail must not dismiss the surface it just opened).
 * @param {number} openedAt
 * @param {number} now
 * @param {number} [guardMs]
 * @returns {boolean}
 */
export function withinOpenGuard(openedAt, now, guardMs = OPEN_GUARD_MS) {
  return now - openedAt < guardMs;
}
