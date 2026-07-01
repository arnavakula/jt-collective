import * as XLSX from 'xlsx';
import {
  type CanonicalField,
  type CanonicalRow,
  matchHeader,
  normalizeAccountNumber,
  parseMoney,
  normalizeConfidence,
  normalizeBatchCode,
  cleanMultiline,
  cleanText,
} from './columns';

export type ParseResult = {
  sheetName: string;
  rows: CanonicalRow[];
  /** Rows that had no recognizable account number (skipped). */
  skipped: number;
  /** Header cells we couldn't map to a canonical field (informational). */
  unmappedHeaders: string[];
};

export type ParseOptions = {
  /** Force a specific worksheet by name; defaults to the first sheet with a usable header. */
  sheetName?: string;
};

type Matrix = unknown[][];

/** Parse an uploaded .xlsx/.csv buffer into canonical lead rows. */
export function parseSheet(buffer: Buffer, opts: ParseOptions = {}): ParseResult {
  const wb = XLSX.read(buffer, { type: 'buffer' });

  const candidateNames = opts.sheetName
    ? [opts.sheetName]
    : wb.SheetNames;

  let chosen: { name: string; matrix: Matrix; headerIdx: number; colMap: Map<CanonicalField, number> } | null = null;
  for (const name of candidateNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      blankrows: false,
      defval: null,
      raw: true,
    });
    const headerIdx = findHeaderRow(matrix);
    if (headerIdx === -1) continue;
    const colMap = buildColumnMap(matrix[headerIdx]);
    chosen = { name, matrix, headerIdx, colMap };
    break;
  }

  if (!chosen) {
    throw new Error(
      'Could not find a header row with an "Account Number" column in the file. ' +
        'Check that the sheet has a header row.'
    );
  }

  const { name, matrix, headerIdx, colMap } = chosen;
  const headerRow = matrix[headerIdx];
  const unmappedHeaders = headerRow
    .filter((cell) => cell !== null && cell !== '' && matchHeader(cell) === null)
    .map((cell) => String(cell).trim());

  const rows: CanonicalRow[] = [];
  let skipped = 0;

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    const get = (field: CanonicalField): unknown => {
      const idx = colMap.get(field);
      return idx === undefined ? null : row[idx] ?? null;
    };

    const fl_property_id = normalizeAccountNumber(get('fl_property_id'));
    if (!fl_property_id) {
      skipped++;
      continue;
    }

    rows.push({
      fl_property_id,
      owner_name: cleanText(get('owner_name')),
      property_type: cleanText(get('property_type')),
      reported_by: cleanText(get('reported_by')),
      value: parseMoney(get('value')),
      original_address: cleanMultiline(get('original_address')),
      owner_city: cleanText(get('owner_city')),
      confirmed_address: cleanMultiline(get('confirmed_address')),
      heir_name: cleanMultiline(get('heir_name')),
      confidence: normalizeConfidence(get('confidence')),
      notes: cleanMultiline(get('notes')),
      batch_code: normalizeBatchCode(get('batch_code')),
      deceased: false,
      rowNumber: r + 1,
    });
  }

  return { sheetName: name, rows, skipped, unmappedHeaders };
}

/** First row that contains a cell mapping to fl_property_id. */
function findHeaderRow(matrix: Matrix): number {
  const limit = Math.min(matrix.length, 25);
  for (let i = 0; i < limit; i++) {
    const row = matrix[i];
    if (!row) continue;
    if (row.some((cell) => matchHeader(cell) === 'fl_property_id')) return i;
  }
  return -1;
}

function buildColumnMap(headerRow: unknown[]): Map<CanonicalField, number> {
  const map = new Map<CanonicalField, number>();
  headerRow.forEach((cell, idx) => {
    const field = matchHeader(cell);
    // First match wins, so left-most column takes precedence on duplicates.
    if (field && !map.has(field)) map.set(field, idx);
  });
  return map;
}
