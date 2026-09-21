import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { query } from '@/lib/db';
import { bulkImport, type BulkSummary } from './bulk';
import { csvRecordStream, xlsxRecordStream } from './stream';

// ---------------------------------------------------------------------------
// Automated bulk-data fetch. Instead of an operator uploading a CSV, this pulls
// the official Florida unclaimed-property data file from a configured source URL
// and streams it through the same `bulkImport` engine the upload path uses.
//
// Config (env):
//   BULK_DATA_URL         — the URL of the data file (.csv/.txt/.tsv or .xlsx).
//   BULK_DATA_AUTH_HEADER — optional single header, e.g. "x-api-key: abc123"
//                           or "Authorization: Bearer <token>".
//   MIN_VALUE_THRESHOLD   — optional; skip properties below this dollar value.
//
// Two callers: the on-demand admin button (/api/leads/fetch-bulk) and the
// scheduled cron (/api/cron/import-bulk).
// ---------------------------------------------------------------------------

export type FetchBulkOptions = {
  userId: string | null;
  dryRun?: boolean;
  minValue?: number;
  /** Override the configured source (else BULK_DATA_URL). */
  sourceUrl?: string;
  delimiter?: string;
};

export type FetchBulkResult = {
  batchId: string | null;
  summary: BulkSummary;
  sourceUrl: string;
};

/** Parse BULK_DATA_AUTH_HEADER ("Name: value") into a fetch headers object. */
function authHeaders(): Record<string, string> {
  const raw = process.env.BULK_DATA_AUTH_HEADER;
  if (!raw) return {};
  const i = raw.indexOf(':');
  if (i <= 0) return {};
  return { [raw.slice(0, i).trim()]: raw.slice(i + 1).trim() };
}

export async function bulkImportFromSource(opts: FetchBulkOptions): Promise<FetchBulkResult> {
  const url = opts.sourceUrl ?? process.env.BULK_DATA_URL;
  if (!url) {
    throw new Error(
      'No bulk data source configured. Set BULK_DATA_URL to the URL of the official data file.'
    );
  }

  const res = await fetch(url, { headers: authHeaders(), redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Could not fetch data source (${res.status} ${res.statusText}).`);
  }

  const ct = (res.headers.get('content-type') ?? '').toLowerCase();
  const isXlsx = /\.xlsx?(\?|#|$)/i.test(url) || ct.includes('spreadsheetml') || ct.includes('ms-excel');
  const isZip = /\.zip(\?|#|$)/i.test(url) || ct.includes('zip');
  if (isZip) {
    throw new Error(
      'Zipped sources are not supported yet — point BULK_DATA_URL at a .csv or .xlsx file (unzip first, or ask to add zip support).'
    );
  }

  let records: AsyncIterable<Record<string, unknown>>;
  if (isXlsx) {
    // SheetJS is not streaming; fine for the sizes served over an xlsx endpoint.
    const buf = Buffer.from(await res.arrayBuffer());
    records = xlsxRecordStream(buf);
  } else {
    // Stream the CSV body straight through the parser — memory-bounded even for
    // a very large file.
    const nodeStream = Readable.fromWeb(res.body as unknown as WebReadableStream);
    records = csvRecordStream(nodeStream, { delimiter: opts.delimiter });
  }

  const dryRun = opts.dryRun ?? false;
  const minValue = opts.minValue ?? (Number(process.env.MIN_VALUE_THRESHOLD ?? 0) || 0);

  let batchId: string | null = null;
  if (!dryRun) {
    const code = `FETCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const b = await query<{ id: string }>(
      `INSERT INTO batches (batch_code, run_date, status, record_count, triggered_by)
       VALUES ($1, CURRENT_DATE, 'running', 0, $2) RETURNING id`,
      [code, opts.userId]
    );
    batchId = b[0]!.id;
  }

  let summary: BulkSummary;
  try {
    summary = await bulkImport(records, { dryRun, batchId, minValue });
  } catch (err) {
    if (batchId) {
      await query(
        `UPDATE batches SET status = 'failed', error_message = $1, updated_at = NOW() WHERE id = $2`,
        [String((err as Error).message).slice(0, 2000), batchId]
      ).catch(() => undefined);
    }
    throw err;
  }

  if (batchId) {
    await query(
      `UPDATE batches SET status = 'completed', record_count = $1, updated_at = NOW() WHERE id = $2`,
      [summary.inserted + summary.updated, batchId]
    ).catch(() => undefined);
  }

  return { batchId, summary, sourceUrl: url };
}
