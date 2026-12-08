import { describe, it, expect } from 'vitest';
import {
  parseCsvWithDelimiter,
  detectHeaderRow,
  csvToWizardHtml,
  sniffDelimiter,
} from '../web/src/editor/csv-table.js';
import { normalizeDigits, parseNumericCell } from '../web/src/editor/digits.js';
import { sumColumnValues } from '../web/src/editor/table-math.js';
import { sortRowsByColumn, dedupeRows } from '../web/src/editor/table-rows.js';
import { extractPlaceholders, applyPlaceholdersText } from '../web/src/editor/placeholders.js';
import { runHealthCheck } from '../web/src/editor/health-check.js';
import {
  createSnapshotStore,
  snapshotHtml,
  listSnapshots,
  removeSnapshot,
} from '../web/src/editor/snapshots.js';
import { editorHtmlToMarkdown } from '../web/src/editor/markdown-export.js';
import { createNoteStore, addNote, findNotesForHtml } from '../web/src/editor/margin-notes.js';

describe('csv wizard pure helpers', () => {
  it('sniffs delimiters from the first informative line', () => {
    expect(sniffDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(sniffDelimiter('\n\na\tb\n1\t2')).toBe('\t');
    expect(sniffDelimiter('a,b\n1,2')).toBe(',');
  });

  it('parses with an explicit delimiter override', () => {
    expect(parseCsvWithDelimiter('a;b\n"x;y";2', ';')).toEqual([
      ['a', 'b'],
      ['x;y', '2'],
    ]);
  });

  it('detects the first row with at least two non-empty cells as header', () => {
    const rows = [
      ['', '', ''],
      ['', 'فاطمه مرتضی زاده', '', '', '', '', ''],
      ['', 'ردیف', 'تاریخ', 'شرح', 'بدهکار', 'بستانکار', 'مانده'],
      ['', '', '1405/07/07', 'فروش', '', '43,170,000', '-43,170,000'],
    ];
    expect(detectHeaderRow(rows)).toBe(2);
    expect(detectHeaderRow([['only-one'], [''], []])).toBe(0);
  });

  it('builds title paragraphs above a table and drops fully blank rows', () => {
    const csv = `,,,,,,\n,فاطمه مرتضی زاده,,,,,\n,ردیف,تاریخ,شرح,بدهکار,بستانکار,مانده\n,,1405/07/07,"فروش, فله",,,"43,170,000","-43,170,000"`;
    const out = csvToWizardHtml(csv);
    expect(out.html).toContain('<p>فاطمه مرتضی زاده</p>');
    expect(out.html).toContain('<table>');
    expect(out.html).toContain('<th><p>ردیف</p></th>');
    expect(out.html).toContain('<td><p>فروش, فله</p></td>');
    expect(out.html).not.toContain('<th><p></p></th><th><p></p></th><th><p></p></th><th><p></p></th><th><p></p></th><th><p></p></th><th><p></p></th>');
    expect(out.warnings).toEqual([]);
    expect(out.headerRow).toBe(2);
  });

  it('honours an explicit header row and empty-column dropping', () => {
    const out = csvToWizardHtml('title,x,\na,b,\n1,2,', {
      headerRow: 1,
      dropEmptyColumns: true,
    });
    expect(out.html).toContain('<th><p>a</p></th><th><p>b</p></th>');
    expect(out.html).not.toContain('<th><p></p></th>');
  });

  it('warns for oversized imports without discarding data', () => {
    const rows = ['a,b'];
    for (let i = 0; i < 205; i += 1) rows.push(`${i},${i}`);
    const out = csvToWizardHtml(rows.join('\n'));
    expect(out.warnings).toContain('rows');
    expect(out.html).toContain('<td><p>204</p></td>');
  });
});

describe('digits', () => {
  it('normalizes Persian and Arabic digits to ASCII', () => {
    expect(normalizeDigits('قیمت ۴۳,۱۷۰,۰۰۰ و ٤٢')).toBe('قیمت 43,170,000 و 42');
  });

  it('parses numeric cells with localized digits and thousand separators', () => {
    expect(parseNumericCell('۴۳,۱۷۰,۰۰۰')).toBe(43170000);
    expect(parseNumericCell('-43,170,000')).toBe(-43170000);
    expect(parseNumericCell('12.5%')).toBeNull();
    expect(parseNumericCell('')).toBeNull();
    expect(parseNumericCell('فروش')).toBeNull();
  });
});

describe('table math and rows', () => {
  it('sums a numeric column and reports parse coverage', () => {
    const result = sumColumnValues(['43,170,000', '35,800,000', '', '۱۰۰۰۰']);
    expect(result).toEqual({ total: 78980000, parsed: 3, present: 3, coverage: 1 });
  });

  it('refuses low-coverage column sums', () => {
    const result = sumColumnValues(['10', 'فروش', '20', 'x']);
    expect(result.parsed).toBe(2);
    expect(result.present).toBe(4);
    expect(result.coverage).toBe(0.5);
  });

  it('sorts rows numerically with blanks last in both directions', () => {
    const rows = [['10'], [''], ['2'], ['۱']];
    expect(sortRowsByColumn(rows, 0, 'asc')).toEqual([['۱'], ['2'], ['10'], ['']]);
    expect(sortRowsByColumn(rows, 0, 'desc')).toEqual([['10'], ['2'], ['۱'], ['']]);
  });

  it('dedupes exact trimmed rows keeping the first occurrence', () => {
    expect(dedupeRows([[' a '], ['a'], ['b'], ['b']])).toEqual({ rows: [[' a '], ['b']], removed: 2 });
  });
});

describe('placeholders', () => {
  it('extracts unique placeholder names in order', () => {
    expect(extractPlaceholders('<p>{{name}} owes {{amount}}; hi {{name}}</p>')).toEqual(['name', 'amount']);
  });

  it('replaces supplied values as text and reports the unresolved remainder', () => {
    const out = applyPlaceholdersText('{{name}} owes {{amount}}', { name: '<b>Ada</b>' });
    expect(out.text).toBe('<b>Ada</b> owes {{amount}}');
    expect(out.unresolved).toEqual(['amount']);
  });
});

describe('health check', () => {
  it('returns no issues for clean content', () => {
    const result = runHealthCheck({
      html: '<p>Hello <a href="https://example.com">link</a></p>',
      uploads: [],
      mode: 'rich',
    });
    expect(result.blockers).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('blocks unresolved placeholders', () => {
    const result = runHealthCheck({
      html: '<p>Hi {{customer}}</p>',
      uploads: [],
      mode: 'rich',
    });
    expect(result.blockers.map((i) => i.code)).toContain('placeholder');
  });

  it('warns for uncaptioned media and upload-bearing drafts without blocking', () => {
    const result = runHealthCheck({
      html: '<p><img src="tg://photo?id=f1_a1"></p>',
      uploads: [{ id: 'f1_a1', kind: 'photo' }],
      mode: 'draft',
    });
    expect(result.blockers).toEqual([]);
    expect(result.warnings.map((i) => i.code)).toEqual(
      expect.arrayContaining(['uploadsDraft', 'mediaCaption']),
    );
  });

  it('warns for oversized tables', () => {
    const rows = Array.from({ length: 201 }, (_, i) => `<tr><td><p>${i}</p></td></tr>`).join('');
    const result = runHealthCheck({
      html: `<table><tbody>${rows}</tbody></table>`,
      uploads: [],
      mode: 'rich',
    });
    expect(result.warnings.map((i) => i.code)).toContain('largeTable');
  });
});

describe('snapshots', () => {
  it('caps snapshots at ten and evicts the oldest', () => {
    const storage = new Map();
    const store = createSnapshotStore(storage);
    for (let i = 0; i < 11; i += 1) snapshotHtml(store, `<p>${i}</p>`, 1000 + i);
    const list = listSnapshots(store);
    expect(list).toHaveLength(10);
    expect(list[0].html).toBe('<p>10</p>');
    expect(list.some((s) => s.html === '<p>0</p>')).toBe(false);
  });

  it('removes a snapshot by id and tolerates a full quota', () => {
    const storage = new Map();
    const store = createSnapshotStore(storage);
    const snap = snapshotHtml(store, '<p>x</p>', 5);
    expect(removeSnapshot(store, snap.id)).toBe(true);
    expect(listSnapshots(store)).toEqual([]);

    const hostile = {
      getItem() { throw new Error('blocked'); },
      setItem() { throw new Error('quota'); },
    };
    expect(() => snapshotHtml(createSnapshotStore(hostile), '<p>x</p>', 1)).not.toThrow();
  });
});

describe('markdown export', () => {
  it('converts headings, links, lists, code, tables, and descriptions', () => {
    const html = '<h2>Title</h2><p>See <a href="https://example.com">site</a>.</p><ul><li>One</li><li>Two</li></ul><pre><code>x = 1</code></pre><table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table><figure><img src="https://example.com/a.jpg"><figcaption>Photo</figcaption></figure>';
    const md = editorHtmlToMarkdown(html);
    expect(md).toContain('## Title');
    expect(md).toContain('[site](https://example.com)');
    expect(md).toContain('- One');
    expect(md).toContain('```\nx = 1\n```');
    expect(md).toContain('| A | B |');
    expect(md).toContain('![Photo](https://example.com/a.jpg)');
  });
});

describe('margin note store', () => {
  it('keeps notes outside the editor html and finds anchored notes', () => {
    const storage = new Map();
    const store = createNoteStore(storage);
    addNote(store, { excerpt: 'commission', note: 'verify total', occurrence: 0, createdAt: 7 });
    expect(findNotesForHtml(store, '<p>commission due</p>')).toEqual([
      { excerpt: 'commission', note: 'verify total', occurrence: 0, createdAt: 7 },
    ]);
    const serialized = JSON.stringify([...storage.values()]);
    expect(serialized).not.toContain('<p>commission due</p>');
  });
});
