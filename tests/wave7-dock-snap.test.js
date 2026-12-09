/**
 * Wave 7/8 — dock drag snap-to-edge (pure geometry).
 *
 * snapDockPos measures the CIRCLE's rect (never the pointer or the wider
 * hint pill): nearest vertical edge wins by circle center, and `top` is
 * read off the circle itself — Y never changes during a re-snap.
 * resolveDockTop maps a stored position (incl. legacy bottom-based saves)
 * to a top offset against the current pane height.
 */
import { describe, it, expect } from 'vitest';
import { snapDockPos, resolveDockTop } from '../web/src/components/ContextDock.jsx';

function pane(width, height, left = 0, top = 0) {
  return { getBoundingClientRect: () => ({ left, top, width, height }) };
}

function circle(left, top, size = 48) {
  return {
    getBoundingClientRect: () => ({ left, top, width: size, height: size }),
  };
}

describe('snapDockPos (circle-based)', () => {
  it('right half snaps to inline-end, top from the circle rect', () => {
    // pane 360 wide; circle center x = 300+24 = 324 > 180 → end
    expect(snapDockPos(circle(300, 200), pane(360, 640))).toEqual({ side: 'end', top: 200 });
  });

  it('left half snaps to inline-start', () => {
    expect(snapDockPos(circle(20, 200), pane(360, 640))).toEqual({ side: 'start', top: 200 });
  });

  it('center exactly on the middle goes to start (<= rule)', () => {
    // center x = 156+24 = 180 = width/2
    expect(snapDockPos(circle(156, 100), pane(360, 640))).toEqual({ side: 'start', top: 100 });
  });

  it('decision uses the circle center, not a wide hint above it', () => {
    // Circle center is in the right half even though a wide hint pill
    // (300px, anchored to the column) would extend into the left half.
    const p = pane(360, 640);
    expect(snapDockPos(circle(280, 300), p).side).toBe('end');
  });

  it('respects pane offset within the viewport', () => {
    const p = pane(360, 640, 100, 50);
    // circle left 400 → rel 300, center 324 → end; top 350 → rel 300
    expect(snapDockPos(circle(400, 350), p)).toEqual({ side: 'end', top: 300 });
  });

  it('top is clamped at 0 when the circle is dragged above the pane', () => {
    expect(snapDockPos(circle(20, -30), pane(360, 640)).top).toBe(0);
  });
});

describe('resolveDockTop', () => {
  it('null top (default home) sits 12px above the pane bottom', () => {
    expect(resolveDockTop({ side: 'end', top: null }, 640)).toBe(580);
  });

  it('stored top passes through, clamped inside the pane', () => {
    expect(resolveDockTop({ side: 'start', top: 200 }, 640)).toBe(200);
    expect(resolveDockTop({ side: 'start', top: 9999 }, 640)).toBe(588);
  });

  it('legacy bottom migrates to an equivalent top', () => {
    // bottom 40 → top = 640 - 40 - 48
    expect(resolveDockTop({ side: 'end', top: null, bottom: 40 }, 640)).toBe(552);
  });

  it('tiny pane clamps to 0', () => {
    expect(resolveDockTop({ side: 'end', top: null }, 40)).toBe(0);
  });
});
