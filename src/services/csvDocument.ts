/**
 * RFC 4180-compatible CSV/TSV parser, serializer, and pure grid editing operations.
 * Preserves UTF-8 BOM, line endings (\r\n vs \n), multiline quoted cells, and
 * auto-detects delimiters (comma, tab, semicolon) matching ANH delimited role files.
 */

export type CsvDelimiter = ',' | '\t' | ';';

export interface CsvDocument {
  rows: string[][];
  delimiter: CsvDelimiter;
  hasBom: boolean;
  eol: '\r\n' | '\n';
  hasHeader: boolean;
}

const DELIMITER_CANDIDATES: readonly CsvDelimiter[] = ['\t', ',', ';'];

function countDelimiterOutsideQuotes(line: string, delimiter: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && ch === delimiter) {
      count += 1;
    }
  }
  return count;
}

export function detectCsvDelimiter(content: string, fileName?: string): CsvDelimiter {
  if (fileName && /\.tsv$/i.test(fileName)) return '\t';
  const body = content.startsWith('\uFEFF') ? content.slice(1) : content;
  const sampleLines = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 12);

  if (sampleLines.length === 0) return ',';

  let best: CsvDelimiter = ',';
  let bestScore = -1;

  for (const candidate of DELIMITER_CANDIDATES) {
    const counts = sampleLines
      .map((line) => countDelimiterOutsideQuotes(line, candidate))
      .filter((count) => count > 0);
    if (!counts.length) continue;

    // Favor consistent column counts across lines as well as total matches.
    const total = counts.reduce((sum, n) => sum + n, 0);
    const first = counts[0]!;
    const consistent = counts.every((n) => n === first) ? 1.5 : 1;
    const score = total * consistent;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

export function scanCsvRows(content: string, delimiter: CsvDelimiter): string[][] {
  if (!content.length) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let inQuotes = false;
  let fieldStarted = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          value += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        value += ch;
      }
      continue;
    }

    if (ch === '"' && !fieldStarted && value.length === 0) {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }

    if (ch === delimiter) {
      row.push(value);
      value = '';
      fieldStarted = false;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
      fieldStarted = false;
      if (ch === '\r' && content[i + 1] === '\n') {
        i += 1;
      }
      continue;
    }

    value += ch;
    fieldStarted = true;
  }

  // Push trailing row only if there is non-empty content after the last newline
  // (or if the line already had delimiters).
  if (fieldStarted || row.length > 0 || value.length > 0) {
    row.push(value);
    rows.push(row);
  }

  return rows;
}

/** Ensures every row has the same column count (at least minCols). */
export function normalizeGridRows(rows: string[][], minCols = 1): string[][] {
  const maxCols = Math.max(
    minCols,
    ...rows.map((row) => row.length),
  );
  if (rows.length === 0) {
    return [Array.from({ length: maxCols }, () => '')];
  }
  return rows.map((row) => {
    if (row.length === maxCols) return [...row];
    return [...row, ...Array.from({ length: maxCols - row.length }, () => '')];
  });
}

function guessHasHeader(rows: string[][]): boolean {
  if (rows.length < 2) return rows.length === 1;
  const first = rows[0]!;
  const nonEmpty = first.filter((cell) => cell.trim().length > 0);
  if (nonEmpty.length === 0) return false;
  // If every cell in the first row looks like a pure number, it's probably data.
  const allNumeric = nonEmpty.every((cell) => /^[+-]?\d+(?:\.\d+)?$/.test(cell.trim()));
  return !allNumeric;
}

export function parseCsvDocument(
  content: string,
  options?: { delimiter?: CsvDelimiter; fileName?: string; hasHeader?: boolean },
): CsvDocument {
  const hasBom = content.startsWith('\uFEFF');
  const body = hasBom ? content.slice(1) : content;
  const eol: '\r\n' | '\n' = body.includes('\r\n') ? '\r\n' : '\n';
  const delimiter = options?.delimiter ?? detectCsvDelimiter(body, options?.fileName);
  const rawRows = scanCsvRows(body, delimiter);
  const rows = normalizeGridRows(rawRows, 1);
  const hasHeader = options?.hasHeader ?? guessHasHeader(rawRows);
  return {
    rows,
    delimiter,
    hasBom,
    eol,
    hasHeader,
  };
}

export function escapeCsvCell(value: string, delimiter: CsvDelimiter): string {
  const needsQuote =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');
  if (!needsQuote) return value;
  return `"${value.replace(/"/gu, '""')}"`;
}

export function serializeCsvDocument(doc: Pick<CsvDocument, 'rows' | 'delimiter' | 'hasBom' | 'eol'>): string {
  const lines = doc.rows.map((row) =>
    row.map((cell) => escapeCsvCell(cell ?? '', doc.delimiter)).join(doc.delimiter),
  );
  const body = lines.join(doc.eol);
  return (doc.hasBom ? '\uFEFF' : '') + body;
}

/** Converts a 0-based column index into spreadsheet letters (A, B, ..., Z, AA, AB...). */
export function columnIndexToLabel(index: number): string {
  let n = index;
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

export function cloneGridRows(rows: string[][]): string[][] {
  return rows.map((row) => [...row]);
}

export function setGridCell(rows: string[][], rowIndex: number, colIndex: number, value: string): string[][] {
  const next = cloneGridRows(rows);
  const targetRow = next[rowIndex];
  if (!targetRow || colIndex < 0 || colIndex >= targetRow.length) return next;
  targetRow[colIndex] = value;
  return next;
}

export function insertGridRow(rows: string[][], index: number): string[][] {
  const colCount = Math.max(1, rows[0]?.length ?? 1);
  const next = cloneGridRows(rows);
  const safeIndex = Math.max(0, Math.min(index, next.length));
  next.splice(safeIndex, 0, Array.from({ length: colCount }, () => ''));
  return next;
}

export function duplicateGridRow(rows: string[][], index: number): string[][] {
  if (index < 0 || index >= rows.length) return cloneGridRows(rows);
  const next = cloneGridRows(rows);
  next.splice(index + 1, 0, [...next[index]!]);
  return next;
}

export function deleteGridRow(rows: string[][], index: number): string[][] {
  if (rows.length <= 1) {
    return [Array.from({ length: Math.max(1, rows[0]?.length ?? 1) }, () => '')];
  }
  if (index < 0 || index >= rows.length) return cloneGridRows(rows);
  const next = cloneGridRows(rows);
  next.splice(index, 1);
  return next;
}

export function insertGridColumn(
  rows: string[][],
  index: number,
  options?: { hasHeader?: boolean; headerName?: string },
): string[][] {
  const next = cloneGridRows(rows);
  if (next.length === 0) return [[options?.headerName ?? '']];
  const safeIndex = Math.max(0, Math.min(index, next[0]!.length));
  for (let r = 0; r < next.length; r++) {
    const val = r === 0 && options?.hasHeader ? (options.headerName ?? `列${safeIndex + 1}`) : '';
    next[r]!.splice(safeIndex, 0, val);
  }
  return next;
}

export function deleteGridColumn(rows: string[][], index: number): string[][] {
  const colCount = rows[0]?.length ?? 0;
  if (colCount <= 1 || index < 0 || index >= colCount) return cloneGridRows(rows);
  return rows.map((row) => {
    const copy = [...row];
    copy.splice(index, 1);
    return copy;
  });
}

export function sortGridRows(
  rows: string[][],
  colIndex: number,
  direction: 'asc' | 'desc',
  hasHeader: boolean,
): string[][] {
  if (rows.length <= (hasHeader ? 2 : 1)) return cloneGridRows(rows);
  const header = hasHeader ? [[...rows[0]!]] : [];
  const body = (hasHeader ? rows.slice(1) : rows).map((row) => [...row]);
  const factor = direction === 'asc' ? 1 : -1;

  body.sort((a, b) => {
    const av = (a[colIndex] ?? '').trim();
    const bv = (b[colIndex] ?? '').trim();
    if (av === bv) return 0;
    if (av === '') return 1;
    if (bv === '') return -1;
    const an = Number(av);
    const bn = Number(bv);
    if (!Number.isNaN(an) && !Number.isNaN(bn)) {
      return (an - bn) * factor;
    }
    return av.localeCompare(bv, 'zh-CN', { numeric: true, sensitivity: 'base' }) * factor;
  });

  return [...header, ...body];
}

/**
 * Pastes a multi-cell TSV/CSV clipboard block starting at (startRow, startCol),
 * automatically expanding rows and columns if needed.
 */
export function pasteGridBlock(
  rows: string[][],
  startRow: number,
  startCol: number,
  clipboardText: string,
): string[][] {
  if (!clipboardText) return cloneGridRows(rows);
  const normalizedClip = clipboardText.replace(/\r\n/gu, '\n').replace(/\r/gu, '\n');
  const trimmedClip = normalizedClip.endsWith('\n')
    ? normalizedClip.slice(0, -1)
    : normalizedClip;
  const clipDelimiter: CsvDelimiter = trimmedClip.includes('\t') ? '\t' : ',';
  const pastedRows = scanCsvRows(trimmedClip, clipDelimiter);
  if (pastedRows.length === 0) return cloneGridRows(rows);

  const next = cloneGridRows(rows);
  const requiredRows = startRow + pastedRows.length;
  const requiredCols = Math.max(
    next[0]?.length ?? 1,
    startCol + Math.max(...pastedRows.map((r) => r.length)),
  );

  for (const row of next) {
    while (row.length < requiredCols) row.push('');
  }
  while (next.length < requiredRows) {
    next.push(Array.from({ length: requiredCols }, () => ''));
  }

  for (let r = 0; r < pastedRows.length; r++) {
    const sourceRow = pastedRows[r]!;
    for (let c = 0; c < sourceRow.length; c++) {
      next[startRow + r]![startCol + c] = sourceRow[c] ?? '';
    }
  }

  return next;
}
