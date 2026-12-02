/**
 * The client serializer and the server validator must agree: every message the
 * editor can produce has to pass validateRichHtml, with the same block and
 * media counts the serializer reported.
 */
import { describe, it, expect } from 'vitest';
import { serializeEditorHtml } from '../web/src/lib/html-serializer.js';
import { validateRichHtml, countBlocks, countMedia } from '../tgcloud/lib/validate.js';
import { ALLOWED_TAGS } from '../tgcloud/lib/limits.js';

const EDITOR_DOCS = {
  heading: '<h2>Title</h2>',
  'inline marks': '<p><strong>b</strong><em>i</em><u>u</u><s>s</s><mark>m</mark><sub>2</sub><sup>3</sup><code>c</code></p>',
  spoiler: '<p><span data-spoiler="">shh</span></p>',
  'inline math': '<p><span data-inline-math="">a^2</span></p>',
  quote: '<blockquote data-attribution="Ann"><p>hello</p></blockquote>',
  'pull quote': '<blockquote data-pullquote="" data-attribution="Ann"><p>hello</p></blockquote>',
  code: '<pre><code class="language-js">a &lt; b</code></pre>',
  divider: '<p>a</p><hr>',
  footer: '<footer>small</footer>',
  'bullet list': '<ul><li><p>a</p></li><li><p>b</p></li></ul>',
  'ordered list': '<ol start="2"><li><p>a</p></li></ol>',
  table: '<table><tr><th><p>h</p></th><td><p>x</p></td></tr></table>',
  details: '<details data-summary="More"><p>hidden</p></details>',
  'formula block': '<div class="tg-math" data-formula="E=mc^2"></div>',
  map: '<div class="tg-map" data-lat="35.7" data-lon="51.4"></div>',
  photo: '<img src="https://e.com/a.jpg" data-caption="cap" data-credit="Ann">',
  video: '<video src="https://e.com/a.mp4"></video>',
  audio: '<audio src="https://e.com/a.mp3"></audio>',
  gallery: '<div class="tg-gallery" data-kind="collage" data-images="https://e.com/1.jpg,https://e.com/2.jpg"></div>',
};

describe('client serializer ↔ server validator', () => {
  for (const [name, editorHtml] of Object.entries(EDITOR_DOCS)) {
    it(`${name}: valid, same block and media counts`, () => {
      const out = serializeEditorHtml(editorHtml, { inlineChecklist: true });
      expect(out.html).not.toBe('');
      const check = validateRichHtml(out.html);
      expect(check.ok, check.message).toBe(true);
      expect(countBlocks(out.html)).toBe(out.blocks);
      expect(countMedia(out.html)).toBe(out.media);
    });
  }

  it('inlined checklists validate and count the same', () => {
    const out = serializeEditorHtml('<ul data-type="taskList"><li data-checked="true"><p>a</p></li><li><p>b</p></li></ul>', { inlineChecklist: true });
    expect(validateRichHtml(out.html).ok).toBe(true);
    expect(countBlocks(out.html)).toBe(out.blocks);
  });

  it('every tag the serializer emits is on the server allowlist', () => {
    const all = Object.values(EDITOR_DOCS).join('');
    const out = serializeEditorHtml(all, { inlineChecklist: true }).html;
    for (const m of out.matchAll(/<\/?([a-z][\w-]*)/g)) expect(ALLOWED_TAGS).toContain(m[1]);
  });
});
