import { getPool } from '@/lib/db';
import {
  buildFieldIndex,
  canonicalizeRecord,
  type CanonicalRow,
  type FieldIndex,
} from '@/lib/import/columns';

// ---------------------------------------------------------------------------
// Streaming, set-based bulk upsert engine for the lead-import feature.
//
// Unlike lib/idi/match.ts (which loads everything, dedupes, then writes each row
// individually inside one big transaction), this engine is built for scale: it
// consumes an AsyncIterable of raw records, canonicalizes them on the fly,
// buffers keepers, and flushes each buffer as ONE multi-row `INSERT ... ON
// CONFLICT` statement. It mirrors match.ts's upsert *semantics* (COALESCE-fill
// for base fields, overwrite for enrichment fields, never unset `deceased`) but
// does so entirely in SQL so a multi-hundred-thousand-row file stays
// memory-bounded and makes incremental progress (each batch is its own
// autocommit statement — the whole import is deliberately NOT one transaction).
// ---------------------------------------------------------------------------

export type BulkSummary = {
  parsed: number;
  inserted: number;
  updated: number;
  skippedNoId: number;
  skippedNoOwner: number;
  skippedLowValue: number;
  /** Capped at the first 100 errors so a bad file can't blow up memory. */
  errors: { rowNumber: number; message: string }[];
};

export type BulkOptions = {
  dryRun: boolean;
  batchId: string | null;
  /** Skip rows whose value is non-null and strictly less than this. Default 0. */
  minValue?: number;
  /** Requested rows per INSERT statement. Default 1000. Clamped (see below). */
  batchSize?: number;
  /** Called after each flushed batch (and, in dryRun, after every flushed batch). */
  onProgress?: (parsed: number) => void;
};

// Columns written per row in the flush statement (kept in sync with COLUMNS and
// the VALUES tuple built in buildFlushStatement).
const COLS = 14;

// Postgres caps a single statement at 65535 bind parameters. With COLS params
// per row, the largest safe row count is floor(60000 / COLS) — we budget 60000
// (not the full 65535) to leave generous headroom. At COLS=14 that is 4285 rows
// per statement. The effective batch is min(requested, MAX_ROWS_PER_STATEMENT),
// so an oversized `batchSize` can never overflow the wire protocol.
const MAX_ROWS_PER_STATEMENT = Math.floor(60000 / COLS); // 4285

const COLUMNS = [
  'fl_property_id',
  'owner_name',
  'property_type',
  'reported_by',
  'value',
  'original_address',
  'confirmed_address',
  'confidence',
  'heir_name',
  'notes',
  'deceased',
  'status',
  'batch_id',
  'verification_source',
] as const;

const ERROR_CAP = 100;

export async function bulkImport(
  records: AsyncIterable<Record<string, unknown>>,
  opts: BulkOptions
): Promise<BulkSummary> {
  const minValue = opts.minValue ?? 0;
  const requested = opts.batchSize ?? 1000;
  // Clamp to the parameter-limit ceiling regardless of what the caller requested.
  const effectiveBatch = Math.max(1, Math.min(requested, MAX_ROWS_PER_STATEMENT));

  const summary: BulkSummary = {
    parsed: 0,
    inserted: 0,
    updated: 0,
    skippedNoId: 0,
    skippedNoOwner: 0,
    skippedLowValue: 0,
    errors: [],
  };

  const pool = getPool();
  let buffer: CanonicalRow[] = [];
  let fieldIndex: FieldIndex | null = null;
  let rowNumber = 0; // 1-based source row number, for error reporting.

  const recordError = (rn: number, message: string) => {
    if (summary.errors.length < ERROR_CAP) summary.errors.push({ rowNumber: rn, message });
  };

  // Flush the current buffer as a single upsert statement (or, in dryRun, just
  // count). De-dupes on fl_property_id (last wins) so ON CONFLICT never sees the
  // same conflict target twice within one statement.
  const flush = async () => {
    if (buffer.length === 0) return;

    // De-dupe within this buffer, last occurrence wins.
    const byId = new Map<string, CanonicalRow>();
    for (const row of buffer) byId.set(row.fl_property_id, row);
    const rows = Array.from(byId.values());
    buffer = [];

    if (opts.dryRun) {
      // Dry run: we can't tell insert-vs-update without touching the DB, so we
      // attribute all keepers to `inserted` and leave `updated` at 0.
      summary.inserted += rows.length;
      opts.onProgress?.(summary.parsed);
      return;
    }

    try {
      const { text, params } = buildFlushStatement(rows, opts.batchId);
      const res = await pool.query<{ inserted: boolean }>(text, params);
      for (const r of res.rows) {
        if (r.inserted) summary.inserted++;
        else summary.updated++;
      }
    } catch (err) {
      // Record a representative rowNumber for the failed batch and keep going —
      // one bad batch must not abort the whole file (each batch is autocommit).
      const message = err instanceof Error ? err.message : String(err);
      recordError(rows[0]?.rowNumber ?? -1, `batch flush failed: ${message}`);
    }

    opts.onProgress?.(summary.parsed);
  };

  for await (const raw of records) {
    // Establish the header->field mapping from the first record's keys.
    if (!fieldIndex) fieldIndex = buildFieldIndex(Object.keys(raw));

    rowNumber += 1;
    const row = canonicalizeRecord(raw, fieldIndex, rowNumber);

    // Classify -----------------------------------------------------------------
    if (row === null) {
      // No usable fl_property_id.
      summary.skippedNoId++;
      continue;
    }
    if (!row.owner_name) {
      // owner_name is NOT NULL in the leads table; a row without it can't insert.
      summary.skippedNoOwner++;
      continue;
    }
    if (row.value !== null && row.value < minValue) {
      summary.skippedLowValue++;
      continue;
    }

    // Keeper.
    summary.parsed++;
    buffer.push(row);
    if (buffer.length >= effectiveBatch) await flush();
  }

  // Flush the remainder.
  await flush();

  return summary;
}

/**
 * Build the multi-row upsert statement + flat parameter array for a de-duped
 * batch of rows. Column order matches COLUMNS. Every new row uses status
 * 'scraped' (base-state import data has no confirmed address) and
 * verification_source 'import'; batch_id is the caller's opts.batchId.
 *
 * Conflict semantics mirror lib/idi/match.ts:
 *   - base fields    -> COALESCE(existing, incoming)  (fill blanks only)
 *   - enrichment     -> COALESCE(incoming, existing)  (overwrite when present)
 *   - deceased       -> existing OR incoming          (never unset)
 *
 * RETURNING (xmax = 0) distinguishes a freshly-inserted row (xmax 0) from one
 * updated by the ON CONFLICT path, all in a single statement.
 */
function buildFlushStatement(rows: CanonicalRow[], batchId: string | null) {
  const params: unknown[] = [];
  const tuples: string[] = [];

  for (const row of rows) {
    const vals: unknown[] = [
      row.fl_property_id,
      row.owner_name,
      row.property_type,
      row.reported_by,
      row.value,
      row.original_address,
      row.confirmed_address,
      row.confidence,
      row.heir_name,
      row.notes,
      row.deceased,
      'scraped', // status: base-state import rows (no confirmed address)
      batchId, // batch_id (may be null)
      'import', // verification_source
    ];
    const placeholders = vals.map((v) => `$${params.push(v)}`);
    tuples.push(`(${placeholders.join(', ')})`);
  }

  const text = `
    INSERT INTO leads (${COLUMNS.join(', ')})
    VALUES ${tuples.join(', ')}
    ON CONFLICT (fl_property_id) DO UPDATE SET
      owner_name        = COALESCE(leads.owner_name, EXCLUDED.owner_name),
      property_type     = COALESCE(leads.property_type, EXCLUDED.property_type),
      reported_by       = COALESCE(leads.reported_by, EXCLUDED.reported_by),
      value             = COALESCE(leads.value, EXCLUDED.value),
      original_address  = COALESCE(leads.original_address, EXCLUDED.original_address),
      confirmed_address = COALESCE(EXCLUDED.confirmed_address, leads.confirmed_address),
      confidence        = COALESCE(EXCLUDED.confidence, leads.confidence),
      heir_name         = COALESCE(EXCLUDED.heir_name, leads.heir_name),
      notes             = COALESCE(leads.notes, EXCLUDED.notes),
      deceased          = leads.deceased OR EXCLUDED.deceased,
      updated_at        = NOW()
    RETURNING (xmax = 0) AS inserted`;

  return { text, params };
}
