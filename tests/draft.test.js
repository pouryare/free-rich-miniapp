import { describe, it, expect } from 'vitest';
import { stripLocalMedia } from '../web/src/editor/draft.js';
import en from '../web/src/i18n/en.json';
import fa from '../web/src/i18n/fa.json';

describe('stripLocalMedia', () => {
  it('keeps text and remote media, drops blob: media', () => {
    const { html, removed } = stripLocalMedia('<p>hi</p><img src="blob:x"><img src="https://e.com/a.jpg">');
    expect(removed).toBe(1);
    expect(html).toContain('<p>hi</p>');
    expect(html).toContain('https://e.com/a.jpg');
    expect(html).not.toContain('blob:');
  });

  it('trims local files out of a gallery, and removes it when none are left', () => {
    const g = (images) => `<div class="tg-gallery" data-images="${images}"><img src="${images.split(',')[0]}"></div>`;
    const some = stripLocalMedia(g('https://e.com/1.jpg,blob:a'));
    expect(some.removed).toBe(1);
    expect(some.html).toContain('data-images="https://e.com/1.jpg"');
    expect(stripLocalMedia(g('blob:a,blob:b')).html).not.toContain('tg-gallery');
  });
});

describe('i18n', () => {
  it('en and fa define the same keys', () => {
    expect(Object.keys(fa).sort()).toEqual(Object.keys(en).sort());
  });
});
