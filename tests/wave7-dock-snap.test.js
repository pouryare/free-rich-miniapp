/**
 * Wave 7 — dock drag snap-to-edge (pure geometry).
 *
 * snapDockPos maps a free drag point (viewport coords) to the nearest
 * pane edge: left half → inline-start, right half → inline-end, with the
 * distance from the pane's bottom edge preserved.
 */
import { describe, it, expect } from 'vitest';
import { snapDockPos } from '../web/src/components/ContextDock.jsx';

function pane(width, height, left = 0, top = 0) {
  return {
    getBoundingClientRect: () => ({ left, top, width, height }),
  };
}

describe('snapDockPos', () => {
  it('right half snaps to inline-end, bottom distance preserved', () => {
    const p = pane(360, 640);
    expect(snapDockPos(320, 600, p)).toEqual({ side: 'end', bottom: 40 });
  });

  it('left half snaps to inline-start', () => {
    const p = pane(360, 640);
    expect(snapDockPos(40, 600, p)).toEqual({ side: 'start', bottom: 40 });
  });

  it('exact middle goes to start (<= rule)', () => {
    const p = pane(360, 640);
    expect(snapDockPos(180, 640, p).side).toBe('start');
    expect(snapDockPos(180, 640, p).bottom).toBe(0);
  });

  it('respects pane offset within the viewport', () => {
    const p = pane(360, 640, 100, 50);
    // x=420 → relX=320 (right half), y=650 → relY=600 → bottom=40
    expect(snapDockPos(420, 650, p)).toEqual({ side: 'end', bottom: 40 });
  });

  it('clamps bottom at 0 when dragged below the pane', () => {
    const p = pane(360, 640);
    expect(snapDockPos(320, 900, p).bottom).toBe(0);
  });
});
