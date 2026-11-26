import { describe, expect, it } from 'vitest';
import {
  columnIndexToLabel,
  deleteGridColumn,
  deleteGridRow,
  detectCsvDelimiter,
  duplicateGridRow,
  insertGridColumn,
  insertGridRow,
  parseCsvDocument,
  pasteGridBlock,
  serializeCsvDocument,
  setGridCell,
  sortGridRows,
} from 'src/services/csvDocument';

describe('CSV / TSV document model', () => {
  it('auto-detects comma, tab, and semicolon delimiters and preserves BOM and CRLF', () => {
    const bomCrlf = '\uFEFFname,description,color\r\n"林雾","主角, 带着""双引号""\r\n第二行",#4FC3F7\r\n';
    const doc = parseCsvDocument(bomCrlf, { fileName: 'character-gallery.csv' });

    expect(doc.delimiter).toBe(',');
    expect(doc.hasBom).toBe(true);
    expect(doc.eol).toBe('\r\n');
    expect(doc.hasHeader).toBe(true);
    expect(doc.rows).toEqual([
      ['name', 'description', 'color'],
      ['林雾', '主角, 带着"双引号"\r\n第二行', '#4FC3F7'],
    ]);

    const serialized = serializeCsvDocument(doc);
    expect(serialized.startsWith('\uFEFF')).toBe(true);
    expect(parseCsvDocument(serialized).rows).toEqual(doc.rows);

    expect(detectCsvDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
    expect(detectCsvDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectCsvDelimiter('a,b', 'table.tsv')).toBe('\t');
  });

  it('supports cell edits, row/column insert/duplicate/delete, and spreadsheet column labels', () => {
    expect(columnIndexToLabel(0)).toBe('A');
    expect(columnIndexToLabel(25)).toBe('Z');
    expect(columnIndexToLabel(26)).toBe('AA');
    expect(columnIndexToLabel(27)).toBe('AB');

    let rows = [
      ['name', 'type'],
      ['林雾', '主角'],
    ];
    rows = insertGridRow(rows, 2);
    rows = setGridCell(rows, 2, 0, '苏砚');
    rows = setGridCell(rows, 2, 1, '配角');
    rows = duplicateGridRow(rows, 1);
    expect(rows).toEqual([
      ['name', 'type'],
      ['林雾', '主角'],
      ['林雾', '主角'],
      ['苏砚', '配角'],
    ]);

    rows = insertGridColumn(rows, 1, { hasHeader: true, headerName: 'color' });
    expect(rows[0]).toEqual(['name', 'color', 'type']);

    rows = deleteGridRow(rows, 2);
    rows = deleteGridColumn(rows, 1);
    expect(rows).toEqual([
      ['name', 'type'],
      ['林雾', '主角'],
      ['苏砚', '配角'],
    ]);
  });

  it('sorts numeric and text columns while keeping header pinned', () => {
    const rows = [
      ['name', 'priority'],
      ['角色B', '10'],
      ['角色A', '2'],
      ['角色C', '100'],
    ];

    const asc = sortGridRows(rows, 1, 'asc', true);
    expect(asc.map((r) => r[1])).toEqual(['priority', '2', '10', '100']);

    const desc = sortGridRows(rows, 1, 'desc', true);
    expect(desc.map((r) => r[1])).toEqual(['priority', '100', '10', '2']);
  });

  it('pastes multi-cell Excel/TSV blocks and auto-expands the grid', () => {
    const initial = [
      ['name', 'type'],
      ['林雾', '主角'],
    ];
    const pasted = pasteGridBlock(initial, 1, 1, '主要角色\t#FF0000\n配角\t#00FF00\n');
    expect(pasted).toEqual([
      ['name', 'type', ''],
      ['林雾', '主要角色', '#FF0000'],
      ['', '配角', '#00FF00'],
    ]);
  });
});
