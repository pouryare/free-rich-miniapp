import { describe, it, expect, beforeEach } from 'vitest';
import { isOutsideTap, withinOpenGuard, OPEN_GUARD_MS } from '../web/src/lib/dismiss.js';

function el() {
  const panel = document.createElement('div');
  const panelChild = document.createElement('span');
  panel.appendChild(panelChild);
  const anchor = document.createElement('button');
  const outside = document.createElement('div');
  document.body.append(panel, anchor, outside);
  return { panel, panelChild, anchor, outside };
}

describe('wave5 dismiss helpers', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('inside panel is not outside', () => {
    const { panel, panelChild } = el();
    expect(isOutsideTap(panelChild, panel, null)).toBe(false);
    expect(isOutsideTap(panel, panel, null)).toBe(false);
  });

  it('on anchor is not outside (anchor owns toggle)', () => {
    const { panel, anchor } = el();
    expect(isOutsideTap(anchor, panel, anchor)).toBe(false);
  });

  it('outside both panel and anchor is outside', () => {
    const { panel, anchor, outside } = el();
    expect(isOutsideTap(outside, panel, anchor)).toBe(true);
  });

  it('null panel means nothing is mounted to contain the tap', () => {
    const { outside } = el();
    expect(isOutsideTap(outside, null, null)).toBe(true);
    expect(isOutsideTap(null, null, null)).toBe(true);
  });

  it('open guard covers the opening tap window only', () => {
    const t = 1000;
    expect(withinOpenGuard(t, t + 1)).toBe(true);
    expect(withinOpenGuard(t, t + OPEN_GUARD_MS - 1)).toBe(true);
    expect(withinOpenGuard(t, t + OPEN_GUARD_MS)).toBe(false);
    expect(withinOpenGuard(t, t + 5000)).toBe(false);
  });

  it('custom guard window is honored', () => {
    expect(withinOpenGuard(0, 50, 100)).toBe(true);
    expect(withinOpenGuard(0, 150, 100)).toBe(false);
  });
});
