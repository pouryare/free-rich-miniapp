import { describe, expect, it } from 'vitest';
import { humanErrorKey } from '../web/src/lib/errors.js';
import { parseSmartPaste } from '../web/src/editor/smart-paste.js';
import { matchTypingTrigger, matchInlineTrigger } from '../web/src/editor/typing-shortcuts.js';
import { extractOutline } from '../web/src/editor/outline.js';
import { cleanText, normalizeFa } from '../web/src/editor/cleanup.js';
import { csvToTableHtml } from '../web/src/editor/csv-table.js';
import { limitUsage } from '../web/src/lib/limits-display.js';

describe('humanErrorKey maps server failures to calm copy keys', () => {
  it('maps expired auth', () => {
    expect(humanErrorKey('unauthorized (expired)')).toBe('error.sessionExpired');
  });
  it('maps missing initData', () => {
    expect(humanErrorKey('unauthorized (missing_initdata)')).toBe('error.sessionExpired');
  });
  it('maps bad token hash', () => {
    expect(humanErrorKey('unauthorized (bad_hash)')).toBe('error.authFailed');
  });
  it('maps missing server token', () => {
    expect(humanErrorKey('unauthorized (no_bot_token)')).toBe('error.serverConfig');
  });
  it('maps blocks limit', () => {
    expect(humanErrorKey('Too many blocks — Telegram allows 500')).toBe('error.tooManyBlocks');
  });
  it('maps admin permission', () => {
    expect(humanErrorKey('Only chat administrators can post there through this bot.')).toBe('error.notAdmin');
  });
  it('falls back to generic', () => {
    expect(humanErrorKey('something else entirely')).toBe('error.generic');
    expect(humanErrorKey('')).toBe('error.generic');
    expect(humanErrorKey(null)).toBe('error.generic');
  });
});

describe('parseSmartPaste converts Markdown-ish text to editor HTML', () => {
  it('converts headings', () => {
    const html = parseSmartPaste('# Title\n\nBody text');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('Body text');
  });
  it('converts bold italic code', () => {
    const html = parseSmartPaste('a **b** and *i* and `c`');
    expect(html).toContain('<strong>b</strong>');
    expect(html).toContain('<em>i</em>');
    expect(html).toContain('<code>c</code>');
  });
  it('converts bullet list', () => {
    const html = parseSmartPaste('- one\n- two');
    expect(html).toContain('<ul>');
    expect(html).toContain('one');
    expect(html).toContain('two');
  });
  it('converts numbered list', () => {
    const html = parseSmartPaste('1. one\n2. two');
    expect(html).toContain('<ol>');
  });
  it('detects heading only at line start', () => {
    const html = parseSmartPaste('Email me # later');
    expect(html).not.toContain('<h1>');
  });
  it('escapes raw html in pasted text', () => {
    const html = parseSmartPaste('<script>alert(1)</script>');
    expect(html).not.toContain('<script>');
  });
  it('returns empty for empty input', () => {
    expect(parseSmartPaste('')).toBe('');
    expect(parseSmartPaste(null)).toBe('');
  });
});

describe('typing triggers', () => {
  it('matches heading trigger', () => {
    expect(matchTypingTrigger('# ')).toEqual({ action: 'heading', level: 1 });
    expect(matchTypingTrigger('### ')).toEqual({ action: 'heading', level: 3 });
  });
  it('matches list triggers', () => {
    expect(matchTypingTrigger('- ')).toEqual({ action: 'bulletList' });
    expect(matchTypingTrigger('1. ')).toEqual({ action: 'orderedList' });
    expect(matchTypingTrigger('- [ ] ')).toEqual({ action: 'taskList' });
  });
  it('matches divider and quote', () => {
    expect(matchTypingTrigger('---')).toEqual({ action: 'divider' });
    expect(matchTypingTrigger('> ')).toEqual({ action: 'blockquote' });
  });
  it('returns null for plain text', () => {
    expect(matchTypingTrigger('hello')).toBeNull();
    expect(matchTypingTrigger('#no-space')).toBeNull();
  });
  it('matches inline bold when closing asterisks typed', () => {
    expect(matchInlineTrigger('**bold**', 8)).toEqual({ mark: 'bold', from: 0, to: 8 });
  });
});

describe('extractOutline reads headings from editor HTML every call', () => {
  it('returns level and text in order', () => {
    const out = extractOutline('<h1>Top</h1><p>x</p><h2>Sub <b>bold</b></h2>');
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ level: 1, text: 'Top' });
    expect(out[1]).toMatchObject({ level: 2, text: 'Sub bold' });
  });
  it('returns empty for no headings', () => {
    expect(extractOutline('<p>plain</p>')).toEqual([]);
    expect(extractOutline('')).toEqual([]);
  });
});

describe('cleanText and normalizeFa', () => {
  it('collapses double spaces', () => {
    expect(cleanText('a  b')).toBe('a b');
  });
  it('removes space before punctuation', () => {
    expect(cleanText('hello , world .')).toBe('hello, world.');
  });
  it('normalizes Arabic yeh and keheh to Persian', () => {
    expect(normalizeFa('ي ك')).toBe('ی ک');
    expect(normalizeFa('‎')).toBe('');
  });
});

describe('csvToTableHtml', () => {
  it('builds a table with header row', () => {
    const html = csvToTableHtml('name,age\nAli,30\nSara,25');
    expect(html).toContain('<table>');
    expect(html).toContain('name');
    expect(html).toContain('Ali');
  });
  it('handles quoted commas', () => {
    const html = csvToTableHtml('a,b\n"x,y",2');
    expect(html).toContain('x,y');
  });
  it('returns empty for empty input', () => {
    expect(csvToTableHtml('')).toBe('');
  });
});

describe('limitUsage reports meters', () => {
  it('computes usage fractions', () => {
    const u = limitUsage({ chars: 40000, blocks: 250, media: 25 });
    expect(u.chars.ratio).toBe(1);
    expect(u.blocks.ratio).toBeCloseTo(0.5);
    expect(u.media.ratio).toBeCloseTo(0.5);
    expect(u.over).toBe('chars');
  });
  it('reports null over when within limits', () => {
    const u = limitUsage({ chars: 10, blocks: 1, media: 0 });
    expect(u.over).toBeNull();
  });
});

import { buildShareUrl, parseShareUrl, MAX_SHARE_HTML } from '../web/src/editor/share-link.js';
import { insertSnippetAt } from '../web/src/editor/formula-pad.js';
import { parseCsv } from '../web/src/editor/csv-table.js';

describe('share links round-trip through the URL fragment', () => {
  it('encodes and decodes editor HTML', () => {
    const html = '<h1>سلام</h1><p>body &amp; more</p>';
    const url = buildShareUrl(html, 'https://app.example/');
    expect(url.startsWith('https://app.example/#d=')).toBe(true);
    expect(parseShareUrl(url)).toBe(html);
  });
  it('refuses oversized drafts', () => {
    expect(buildShareUrl('x'.repeat(MAX_SHARE_HTML + 1), 'https://a/')).toBeNull();
  });
  it('returns empty for links without a payload', () => {
    expect(parseShareUrl('https://a/')).toBe('');
    expect(parseShareUrl('')).toBe('');
  });
});

describe('formula pad snippet insertion', () => {
  it('places the caret inside empty braces', () => {
    const out = insertSnippetAt('x', 1, '\\frac{}{}');
    expect(out.value).toBe('x\\frac{}{}');
    expect(out.caret).toBe(1 + '\\frac{'.length);
  });
  it('appends plain snippets at the caret', () => {
    const out = insertSnippetAt('ab', 1, '\\pi');
    expect(out.value).toBe('a\\pib');
    expect(out.caret).toBe(1 + '\\pi'.length);
  });
});

describe('parseCsv handles quotes and tabs', () => {
  it('keeps quoted commas together', () => {
    expect(parseCsv('a,b\n"x,y",2')[1]).toEqual(['x,y', '2']);
  });
});

describe('parseCsv delimiter sniffing and BOM', () => {
  it('detects semicolon-delimited files (Excel locales)', () => {
    expect(parseCsv('name;age\nAli;30')[0]).toEqual(['name', 'age']);
    expect(parseCsv('name;age\nAli;30')[1]).toEqual(['Ali', '30']);
  });
  it('detects tab-delimited files', () => {
    expect(parseCsv('name\tage\nAli\t30')[1]).toEqual(['Ali', '30']);
  });
  it('strips a UTF-8 BOM from the first header cell', () => {
    expect(parseCsv('\ufeffname,age\nAli,30')[0]).toEqual(['name', 'age']);
  });
  it('csvToTableHtml builds multi-column tables for semicolon input', () => {
    expect(csvToTableHtml('a;b\n1;2')).toContain('<th><p>a</p></th><th><p>b</p></th>');
  });
  it('wraps empty cells in a paragraph (tableHeader needs block content)', () => {
    const html = csvToTableHtml('a,\n,2');
    expect(html).toContain('<th><p></p></th>');
    expect(html).toContain('<td><p></p></td>');
  });
  it('drops leading fully-empty rows but keeps later data rows', () => {
    const html = csvToTableHtml(',,\nname,age\nAli,30\n,\nSara,25');
    expect(html).toContain('<th><p>name</p></th>');
    expect(html).not.toContain('<th><p></p></th><th><p></p></th><th><p></p></th>');
  });
});

import { enqueueOutbox, loadOutbox, drainOutbox, clearOutbox } from '../web/src/editor/outbox.js';

describe('offline outbox', () => {
  it('queues, drains in order, and stops on failure', async () => {
    clearOutbox();
    enqueueOutbox({ name: 'sendRich', input: { html: '<p>1</p>' } });
    enqueueOutbox({ name: 'sendRich', input: { html: '<p>2</p>' } });
    expect(loadOutbox()).toHaveLength(2);
    let calls = 0;
    const result = await drainOutbox(async () => {
      calls += 1;
      return calls === 1 ? { ok: true } : { ok: false };
    });
    expect(result.sent).toBe(1);
    expect(result.remaining).toBe(1);
    expect(loadOutbox()).toHaveLength(1);
    clearOutbox();
  });
});

describe('limitUsage visibility threshold (meters appear at 80%)', () => {
  it('hides every meter below 80 percent', () => {
    const u = limitUsage({ chars: 1000, blocks: 100, media: 10 });
    expect(u.chars.visible).toBe(false);
    expect(u.blocks.visible).toBe(false);
    expect(u.media.visible).toBe(false);
  });
  it('shows a meter exactly at 80 percent', () => {
    expect(limitUsage({ chars: 0, blocks: 400, media: 0 }).blocks.visible).toBe(true);
    expect(limitUsage({ chars: 0, blocks: 399, media: 0 }).blocks.visible).toBe(false);
  });
  it('shows the character meter with its own progress fraction', () => {
    const u = limitUsage({ chars: 32768, blocks: 0, media: 0 });
    expect(u.chars.visible).toBe(true);
    expect(u.chars.ratio).toBe(1);
    expect(u.chars.over).toBe(false);
  });
});
