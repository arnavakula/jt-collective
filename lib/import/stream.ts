/**
 * File-stream adapters for the bulk importer.
 *
 * These turn a raw file (a large CSV/TSV from a state bulk-data request, or a
 * smaller XLSX top-up) into a memory-bounded `AsyncIterable` of header-keyed
 * record objects. `lib/import/bulk.ts::bulkImport()` consumes that iterable and
 * does the mapping/upsert, so the adapters here deliberately do NOT interpret
 * columns — they only decode the file format.
 */
import { Readable } from 'node:stream';
import { parse } from 'csv-parse';
import * as XLSX from 'xlsx';

/** One decoded record: header cell -> raw cell value. */
export type ImportRecord = Record<string, unknown>;

export type CsvStreamOptions = {
  /** Field delimiter — ',' (default), '\t', or '|'. */
  delimiter?: string;
};

export type XlsxStreamOptions = {
  /** Worksheet name to read; defaults to the first sheet in the workbook. */
  sheet?: string;
};

/**
 * Stream a CSV/TSV `Readable` into header-keyed record objects.
 *
 * The input is piped through `csv-parse` (a Node stream transform), which is
 * itself async-iterable, so rows are yielded one at a time and never fully
 * buffered — safe for the multi-hundred-MB state files.
 */
export async function* csvRecordStream(
  input: Readable,
  opts: CsvStreamOptions = {}
): AsyncIterable<ImportRecord> {
  const parser = parse({
    columns: true, // first row is the header; emit objects keyed by it
    bom: true, // strip a UTF-8 BOM if the export includes one
    skip_empty_lines: true,
    relax_quotes: true, // tolerate stray quotes in messy government exports
    relax_column_count: true, // don't blow up on ragged rows
    trim: true,
    delimiter: opts.delimiter,
  });

  // `input.pipe(parser)` returns the parser, which is async-iterable. Yielding
  // one record at a time keeps memory bounded to a single row (plus the
  // parser's small internal buffer) regardless of file size.
  for await (const record of input.pipe(parser)) {
    yield record as ImportRecord;
  }
}

/**
 * Read an XLSX/XLS buffer into header-keyed record objects.
 *
 * NOTE: SheetJS loads the entire workbook into memory, so this is NOT truly
 * streaming. It's intended for the smaller top-up spreadsheets, not the big
 * bulk-data file (use `csvRecordStream` for that). We still expose it as an
 * async generator so both adapters share the `AsyncIterable` contract and the
 * caller can `for await` over either one.
 */
export async function* xlsxRecordStream(
  buffer: Buffer,
  opts: XlsxStreamOptions = {}
): AsyncIterable<ImportRecord> {
  const wb = XLSX.read(buffer, { type: 'buffer' });

  const sheetName = opts.sheet ?? wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('Workbook has no sheets.');
  }
  const sheet = wb.Sheets[sheetName];
  if (!sheet) {
    throw new Error(
      `Sheet "${sheetName}" not found. Available: ${wb.SheetNames.join(', ')}`
    );
  }

  // `raw: false` formats cells as strings (matching how a CSV export would look);
  // `defval: null` keeps empty cells present so headers line up across rows.
  const records = XLSX.utils.sheet_to_json<ImportRecord>(sheet, {
    defval: null,
    raw: false,
  });

  for (const record of records) {
    yield record;
  }
}
