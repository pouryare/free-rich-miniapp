/**
 * Offline verification for the serverless layer — no npm install needed.
 *   node scripts/verify.mjs      (or: npm run verify)
 *
 * Covers: ≥10 Rich HTML block types through the server-side validator, the
 * 32,768-character limit on the sendRich endpoint, tag/URL rejection, block /
 * media / table limits, target authorization, upload handling.
 */
import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

register('./sdk-loader.mjs', import.meta.url);

const sdk = await import('sdk');
const { validateRichHtml, countBlocks, countMedia, validateUploads, base64Size } = await import('../tgcloud/lib/validate.js');
const { base64ToBytes } = await import('../tgcloud/lib/base64.js');
const { default: sendRich } = await import('../tgcloud/endpoints/sendRich.js');
const { LIMITS } = await import('../tgcloud/lib/limits.js');

const ctx = { initData: { user: { id: 1001 } } };
const reject = async (input, pattern) =>
  assert.rejects(() => sendRich(input, ctx), (e) => e instanceof sdk.EndpointError && pattern.test(e.message));

/* ── 1. at least 10 block types are valid Rich HTML, with the block count the client uses ── */

const BLOCKS = [
  ['heading', '<h1>Title</h1>', 1, 0],
  ['paragraph + inline marks', '<p><b>b</b><i>i</i><u>u</u><s>s</s><mark>m</mark><sub>2</sub><sup>3</sup><code>c</code></p>', 1, 0],
  ['spoiler', '<p><tg-spoiler>secret</tg-spoiler></p>', 1, 0],
  ['link', '<p><a href="https://example.com/?a=1&amp;b=2">x</a></p>', 1, 0],
  ['blockquote + cite', '<blockquote>quote<cite>Author</cite></blockquote>', 1, 0],
  ['pull quote', '<aside>pull<cite>Author</cite></aside>', 1, 0],
  ['code block', '<pre><code class="language-js">let a = 1 &lt; 2;</code></pre>', 1, 0],
  ['divider', '<hr/>', 1, 0],
  ['footer', '<footer>fine print</footer>', 1, 0],
  ['bulleted list', '<ul><li>a</li><li>b</li></ul>', 3, 0],
  ['ordered list', '<ol start="3"><li>a</li><li>b</li></ol>', 3, 0],
  ['checklist', '<ul><li><input type="checkbox" checked>a</li><li><input type="checkbox">b</li></ul>', 3, 0],
  ['table', '<table bordered><tr><th>h</th><th>h2</th></tr><tr><td>a</td><td>b</td></tr></table>', 1, 0],
  ['details', '<details open><summary>More</summary><p>hidden</p></details>', 2, 0],
  ['formula block', '<tg-math-block>E = mc^2</tg-math-block>', 1, 0],
  ['inline formula', '<p><tg-math>a^2</tg-math></p>', 1, 0],
  ['map', '<tg-map lat="35.7" long="51.4" zoom="13"/>', 1, 0],
  ['photo + caption', '<img src="https://example.com/a.jpg"/><figcaption>cap<cite>credit</cite></figcaption>', 1, 1],
  ['video', '<video src="https://example.com/a.mp4"></video>', 1, 1],
  ['audio', '<audio src="https://example.com/a.mp3"></audio>', 1, 1],
  ['slideshow', '<tg-slideshow><img src="https://e.com/1.jpg"/><img src="https://e.com/2.jpg"/><img src="https://e.com/3.jpg"/></tg-slideshow>', 1, 3],
  ['collage', '<tg-collage><img src="https://e.com/1.jpg"/><img src="https://e.com/2.jpg"/></tg-collage>', 1, 2],
];

for (const [name, html, blocks, media] of BLOCKS) {
  test(`block type: ${name}`, () => {
    const r = validateRichHtml(html);
    assert.equal(r.ok, true, r.message);
    assert.equal(countBlocks(html), blocks, 'block count');
    assert.equal(countMedia(html), media, 'media count');
  });
}
test(`covers at least 10 block types (${BLOCKS.length})`, () => assert.ok(BLOCKS.length >= 10));

/* ── 2. the 32,768-character limit, client and endpoint ── */

test('validator: exactly 32,768 characters passes, one more fails', () => {
  assert.equal(validateRichHtml(`<p>${'a'.repeat(LIMITS.CHARS)}</p>`).ok, true);
  const r = validateRichHtml(`<p>${'a'.repeat(LIMITS.CHARS + 1)}</p>`);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'chars');
});

test('sendRich: refuses 32,769 characters with a structured EndpointError', async () => {
  await assert.rejects(
    () => sendRich({ html: `<p>${'a'.repeat(LIMITS.CHARS + 1)}</p>` }, ctx),
    (e) => e instanceof sdk.EndpointError && e.parameters.field === 'html' && e.parameters.code === 'chars',
  );
});

test('sendRich: refuses empty and non-string html', async () => {
  await reject({ html: '' }, /empty/i);
  await reject({ html: 42 }, /empty/i);
  await reject({}, /empty/i);
});

test('sendRich: entities count as one character each', () => {
  assert.equal(validateRichHtml(`<p>${'&lt;'.repeat(LIMITS.CHARS)}</p>`).ok, true);
});

/* ── 3. unsupported markup is rejected ── */

for (const html of ['<script>alert(1)</script>', '<div>x</div>', '<iframe src="https://e.com"></iframe>', '<p onclick="x">a</p><style>p{}</style>']) {
  test(`rejects unsupported tag in ${html.slice(0, 24)}`, () => assert.equal(validateRichHtml(html).ok, false));
}
test('rejects javascript: links and non-http media', () => {
  assert.equal(validateRichHtml('<p><a href="javascript:alert(1)">x</a></p>').ok, false);
  assert.equal(validateRichHtml('<img src="file:///etc/passwd"/>').ok, false);
  assert.equal(validateRichHtml('<img src="data:image/png;base64,AAAA"/>').ok, false);
});

/* ── 4. block / media / table limits ── */

test('500 blocks pass, 501 fail', () => {
  assert.equal(validateRichHtml('<p>a</p>'.repeat(LIMITS.BLOCKS)).ok, true);
  const r = validateRichHtml('<p>a</p>'.repeat(LIMITS.BLOCKS + 1));
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'blocks');
});

test('50 media pass, 51 fail', () => {
  const gallery = (n) => `<tg-slideshow>${'<img src="https://e.com/a.jpg"/>'.repeat(n)}</tg-slideshow>`;
  assert.equal(validateRichHtml(gallery(LIMITS.MEDIA)).ok, true);
  assert.equal(validateRichHtml(gallery(LIMITS.MEDIA + 1)).reason, 'media');
});

test('20 table columns pass, 21 fail', () => {
  const table = (n) => `<table bordered><tr>${'<td>x</td>'.repeat(n)}</tr></table>`;
  assert.equal(validateRichHtml(table(LIMITS.TABLE_COLUMNS)).ok, true);
  assert.equal(validateRichHtml(table(LIMITS.TABLE_COLUMNS + 1)).reason, 'columns');
});

/* ── 5. sendRich behaviour ── */

test('sendRich: defaults to the caller\u2019s private chat and returns message_id', async () => {
  sdk.calls.length = 0;
  const res = await sendRich({ html: '<h1>Hello</h1>' }, ctx);
  assert.deepEqual(res, { ok: true, message_id: 42 });
  assert.equal(sdk.calls[0].method, 'sendRichMessage');
  assert.deepEqual(sdk.calls[0].params, { chat_id: 1001, rich_message: { html: '<h1>Hello</h1>' } });
});

test('sendRich: sets is_rtl only when asked', async () => {
  sdk.calls.length = 0;
  await sendRich({ html: '<p>x</p>', isRtl: true }, ctx);
  assert.equal(sdk.calls[0].params.rich_message.is_rtl, true);
});

test('sendRich: another chat needs an administrator', async () => {
  await reject({ html: '<p>x</p>', chatId: -1001 }, /administrators/i);
  sdk.api.getChatMember = async () => ({ status: 'administrator' });
  try {
    sdk.calls.length = 0;
    await sendRich({ html: '<p>x</p>', chatId: '-1001' }, ctx);
    assert.equal(sdk.calls[0].params.chat_id, -1001);
  } finally {
    delete sdk.api.getChatMember;
    sdk.api.getChatMember = async () => ({ status: 'member' });
  }
});

test('sendRich: refuses malformed chat ids', async () => {
  await reject({ html: '<p>x</p>', chatId: 'not a chat' }, /invalid chat/i);
});

test('sendRich: drafts stream into the private chat only', async () => {
  sdk.calls.length = 0;
  await sendRich({ html: '<p>x</p>', mode: 'draft' }, ctx);
  assert.equal(sdk.calls[0].method, 'sendRichMessageDraft');
  assert.equal(sdk.calls[0].params.chat_id, 1001);
  assert.ok(sdk.calls[0].params.draft_id > 0);
  sdk.api.getChatMember = async () => ({ status: 'administrator' });
  await reject({ html: '<p>x</p>', mode: 'draft', chatId: -1001 }, /private chat/i);
});

test('sendRich: edit needs a message id', async () => {
  await reject({ html: '<p>x</p>', mode: 'edit' }, /message id/i);
  sdk.calls.length = 0;
  await sendRich({ html: '<p>x</p>', mode: 'edit', messageId: '7' }, ctx);
  assert.equal(sdk.calls[0].method, 'editMessageText');
  assert.equal(sdk.calls[0].params.message_id, 7);
});

test('sendRich: unknown mode is refused', async () => reject({ html: '<p>x</p>', mode: 'nuke' }, /mode/i));

test('sendRich: a BotApiError becomes a friendly EndpointError', async () => {
  sdk.api.sendRichMessage = async () => { throw new sdk.BotApiError('Bad Request: chat not found', 400); };
  try {
    await assert.rejects(
      () => sendRich({ html: '<p>x</p>' }, ctx),
      (e) => e instanceof sdk.EndpointError && /chat not found/.test(e.message) && e.parameters.code === 400,
    );
  } finally {
    delete sdk.api.sendRichMessage;
  }
});

/* ── 6. uploads ── */

const PNG_B64 = 'iVBORw0KGgo='; // 8 bytes
test('base64: size and decoding', () => {
  assert.equal(base64Size(PNG_B64), 8);
  assert.deepEqual([...base64ToBytes(PNG_B64)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([...base64ToBytes('TWE=')], [77, 97]);
  assert.deepEqual([...base64ToBytes('TQ==')], [77]);
});

test('sendRich: a local photo becomes an InputFile in rich_message.media', async () => {
  sdk.calls.length = 0;
  const html = '<img src="tg://photo?id=f1_ab"/>';
  await sendRich({ html, uploads: [{ id: 'f1_ab', kind: 'photo', name: 'a.png', mime: 'image/png', data: PNG_B64 }] }, ctx);
  const media = sdk.calls[0].params.rich_message.media;
  assert.equal(media.length, 1);
  assert.equal(media[0].id, 'f1_ab');
  assert.equal(media[0].media.type, 'photo');
  assert.ok(media[0].media.media instanceof sdk.InputFile);
  assert.equal(media[0].media.media.bytes.length, 8);
});

test('sendRich: uploads must be referenced, sized, and only for a normal send', async () => {
  const up = { id: 'f1_ab', kind: 'photo', name: 'a.png', mime: 'image/png', data: PNG_B64 };
  await reject({ html: '<p>x</p>', uploads: [up] }, /not referenced/i);
  await reject({ html: '<img src="tg://photo?id=zzz"/>' }, /not uploaded/i);
  await reject({ html: '<img src="tg://photo?id=f1_ab"/>', mode: 'draft', uploads: [up] }, /normal send/i);
  assert.equal(validateUploads('<img src="tg://photo?id=f1_ab"/>', [{ ...up, data: '***' }]).ok, false);
});

test('validateUploads: enforces the per-kind and total size limits', () => {
  const big = 'A'.repeat(Math.ceil(((10 * 1024 * 1024 + 1) * 4) / 3));
  assert.equal(validateUploads('<img src="tg://photo?id=a"/>', [{ id: 'a', kind: 'photo', data: big }]).ok, false);
  assert.equal(validateUploads('<img src="tg://photo?id=a"/>', [{ id: 'a', kind: 'photo', data: PNG_B64 }], { maxTotal: 4 }).ok, false);
});

test('validateUploads: the total cap is spent on the base64 text, not the file', () => {
  // 12 base64 chars decode to 9 bytes: under a 10-byte budget by file size,
  // over it by what actually travels in the request body.
  const data = 'A'.repeat(12);
  assert.equal(base64Size(data), 9);
  assert.equal(validateUploads('<img src="tg://photo?id=a"/>', [{ id: 'a', kind: 'photo', data }], { maxTotal: 10 }).ok, false);
  assert.equal(validateUploads('<img src="tg://photo?id=a"/>', [{ id: 'a', kind: 'photo', data }], { maxTotal: 12 }).ok, true);
});
