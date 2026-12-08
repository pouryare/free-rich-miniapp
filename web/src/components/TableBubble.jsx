/**
 * TableBubble — floating row/column controls that appear while the caret sits
 * inside a table, so a table can be reshaped with the mouse after the toolbar
 * inserted it. Column widths are dragged directly on the table borders (the
 * Table extension is configured with `resizable`).
 *
 * @module components/TableBubble
 */

import { BubbleMenu } from '@tiptap/react';
import { TrashIcon } from './Icons.jsx';
import { useI18n } from '../i18n/index.js';
import { sumColumnValues, formatTableNumber } from '../editor/table-math.js';
import { sortRowsByColumn, dedupeRows } from '../editor/table-rows.js';

/**
 * @param {{ editor: object|null }} props
 */
export default function TableBubble({ editor }) {
  const { t } = useI18n();
  if (!editor) return null;

  const cmd = (fn) => () => fn(editor.chain().focus()).run();

  const tableInfo = () => {
    const { from } = editor.state.selection;
    const $pos = editor.state.doc.resolve(from);
    let tablePos = -1;
    let rowIndex = -1;
    let colIndex = -1;
    for (let d = $pos.depth; d >= 0; d -= 1) {
      const node = $pos.node(d);
      if (node.type.name === 'table') { tablePos = $pos.before(d); break; }
      if (node.type.name === 'tableRow' && rowIndex === -1) rowIndex = $pos.index(d - 1);
      if ((node.type.name === 'tableCell' || node.type.name === 'tableHeader') && colIndex === -1) colIndex = $pos.index(d - 1);
    }
    if (tablePos === -1) return null;
    const table = editor.state.doc.nodeAt(tablePos);
    const rows = [];
    table.descendants((node) => {
      if (node.type.name !== 'tableRow') return true;
      const cells = [];
      node.forEach((cell) => cells.push(cell.textContent || ''));
      rows.push(cells);
      return false;
    });
    return { tablePos, table, rows, colIndex: colIndex < 0 ? 0 : colIndex };
  };

  const replaceRow = (info, insertHtml) => {
    const end = info.tablePos + info.table.nodeSize;
    editor.chain().focus().deleteRange({ from: info.tablePos, to: end }).insertContent(insertHtml).run();
  };

  const rowsToHtml = (rows) => {
    const width = Math.max(...rows.map((r) => r.length), 1);
    const cell = (value, header) => {
      const tag = header ? 'th' : 'td';
      const text = String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<${tag}><p>${text}</p></${tag}>`;
    };
    const body = rows.map((r, ri) => `<tr>${Array.from({ length: width }, (_, ci) => cell(r[ci] || '', ri === 0)).join('')}</tr>`).join('');
    return `<table><tbody>${body}</tbody></table>`;
  };

  const applyRows = (nextRows) => {
    const info = tableInfo();
    if (!info) return;
    replaceRow(info, rowsToHtml(nextRows));
  };

  const sumColumn = () => {
    const info = tableInfo();
    if (!info) return;
    const values = info.rows.slice(1).map((r) => r[info.colIndex] || '');
    const result = sumColumnValues(values);
    if (result.coverage < 0.8 || result.present === 0) {
      window.alert(t('table.lowCoverage'));
      return;
    }
    const totalRow = Array.from({ length: Math.max(...info.rows.map((r) => r.length)) }, (_, ci) => {
      if (ci === 0) return 'Σ';
      if (ci === info.colIndex) return formatTableNumber(result.total);
      return '';
    });
    applyRows([...info.rows, totalRow]);
  };

  const sortColumn = (dir) => () => {
    const info = tableInfo();
    if (!info) return;
    const [head, ...body] = info.rows;
    applyRows([head, ...sortRowsByColumn(body, info.colIndex, dir)]);
  };

  const dedupe = () => {
    const info = tableInfo();
    if (!info) return;
    const [head, ...body] = info.rows;
    const { rows } = dedupeRows(body);
    applyRows([head, ...rows]);
  };

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="tableBubble"
      shouldShow={({ editor: ed }) => ed.isActive('table')}
      tippyOptions={{ placement: 'top', duration: 120 }}
    >
      <div className="table-bubble">
        <button type="button" className="table-bubble-btn" title={t('table.addRow')} onClick={cmd((c) => c.addRowAfter())}>
          + {t('table.row')}
        </button>
        <button
          type="button"
          className="table-bubble-btn"
          title={t('table.addColumn')}
          onClick={cmd((c) => c.addColumnAfter())}
        >
          + {t('table.column')}
        </button>
        <span className="table-bubble-sep" />
        <button type="button" className="table-bubble-btn" title={t('table.deleteRow')} onClick={cmd((c) => c.deleteRow())}>
          − {t('table.row')}
        </button>
        <button
          type="button"
          className="table-bubble-btn"
          title={t('table.deleteColumn')}
          onClick={cmd((c) => c.deleteColumn())}
        >
          − {t('table.column')}
        </button>
        <span className="table-bubble-sep" />
        <button type="button" className="table-bubble-btn" title={t('table.sumColumn')} onClick={sumColumn}>Σ</button>
        <button type="button" className="table-bubble-btn" title={t('table.sortAsc')} onClick={sortColumn('asc')}>↑</button>
        <button type="button" className="table-bubble-btn" title={t('table.sortDesc')} onClick={sortColumn('desc')}>↓</button>
        <button type="button" className="table-bubble-btn" title={t('table.dedupe')} onClick={dedupe}>⧉</button>
        <span className="table-bubble-sep" />
        <button
          type="button"
          className="table-bubble-btn danger"
          title={t('table.delete')}
          onClick={cmd((c) => c.deleteTable())}
        >
          <TrashIcon size={15} />
        </button>
      </div>
    </BubbleMenu>
  );
}
