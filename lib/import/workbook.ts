import { getClient, query } from '@/lib/db';
import { applyRows, type ApplySummary } from '@/lib/idi/match';
import { parseSheet } from './parse';
import { deriveHeirFromNotes } from './columns';
import { importLetterLog, type LetterLogSummary } from './letters-log';
import { importCallLog, type CallLogSummary } from './calls-log';
import type { CanonicalRow } from './columns';

// Tabs of the JT ops workbook we migrate. Everything else is a lossless copy,
// a derived view, empty, or unlinkable (see the analysis in README Prompt 12).
const LEAD_SHEETS = ['LEADS- Research', 'APPROVED_IMPORT'] as const;

export type BatchLinkSummary = {
  batchesCreated: number;
  leadsLinked: number;
};

export type WorkbookSummary = {
  leads: ApplySummary;
  batches: BatchLinkSummary;
  letters: LetterLogSummary;
  calls: CallLogSummary;
  sheetsFound: string[];
  sheetsMissing: string[];
};

/**
 * Migrate the multi-tab JT operations workbook into the CRM.
 * Order matters: leads first (letters/calls match on them), then batch links,
 * then letter history, then calls.
 */
export async function importWorkbook(
  buffer: Buffer,
  opts: { dryRun: boolean; userId: string | null; ipAddress?: string }
): Promise<WorkbookSummary> {
  const sheetsFound: string[] = [];
  const sheetsMissing: string[] = [];

  // ---- LEADS (LEADS- Research + APPROVED_IMPORT) ----
  const leadRows: CanonicalRow[] = [];
  for (const sheet of LEAD_SHEETS) {
    try {
      const parsed = parseSheet(buffer, { sheetName: sheet });
      sheetsFound.push(sheet);
      // The Research/Outreach tabs stash heir + "Deceased" in the notes column.
      if (sheet === 'LEADS- Research') {
        for (const row of parsed.rows) {
          if (!row.heir_name && row.notes) {
            const { heirName, deceased, residualNotes } = deriveHeirFromNotes(row.notes);
            row.heir_name = heirName;
            row.deceased = deceased;
            row.notes = residualNotes;
          }
        }
      }
      leadRows.push(...parsed.rows);
    } catch {
      sheetsMissing.push(sheet);
    }
  }

  // Research first, APPROVED_IMPORT second → the cleaner enrichment overwrites.
  const leads = await applyRows(leadRows, {
    mode: 'import',
    dryRun: opts.dryRun,
    userId: opts.userId,
    ipAddress: opts.ipAddress,
  });

  // ---- BATCHES (create from sheet codes, link leads) ----
  const batches = await linkBatches(leadRows, opts);

  // ---- LETTER HISTORY (LETTER_SEND_LOG) ----
  const plannedAccounts = opts.dryRun
    ? new Set(leadRows.map((r) => r.fl_property_id))
    : undefined;
  const letters = await runSheet(
    () => importLetterLog(buffer, { ...opts, plannedAccounts }),
    () => emptyLetters()
  );

  // ---- CALLS (Call Log) ----
  const calls = await runSheet(
    () => importCallLog(buffer, opts),
    () => emptyCalls()
  );

  return { leads, batches, letters, calls, sheetsFound, sheetsMissing };
}

/** Create `batches` rows from the distinct sheet batch codes and link leads by account. */
async function linkBatches(
  leadRows: CanonicalRow[],
  opts: { dryRun: boolean; userId: string | null }
): Promise<BatchLinkSummary> {
  const codeToAccounts = new Map<string, string[]>();
  for (const row of leadRows) {
    if (!row.batch_code) continue;
    const list = codeToAccounts.get(row.batch_code) ?? [];
    list.push(row.fl_property_id);
    codeToAccounts.set(row.batch_code, list);
  }
  const codes = Array.from(codeToAccounts.keys());
  if (codes.length === 0) return { batchesCreated: 0, leadsLinked: 0 };

  const existing = await query<{ batch_code: string }>(
    'SELECT batch_code FROM batches WHERE batch_code = ANY($1::text[])',
    [codes]
  );
  const existingCodes = new Set(existing.map((e) => e.batch_code));
  const missingCodes = codes.filter((c) => !existingCodes.has(c));

  if (opts.dryRun) {
    // Count leads that would get linked (those without a batch yet is unknown pre-import;
    // report the full population that carries a code).
    const leadsLinked = Array.from(codeToAccounts.values()).reduce((n, a) => n + a.length, 0);
    return { batchesCreated: missingCodes.length, leadsLinked };
  }

  const client = await getClient();
  let leadsLinked = 0;
  try {
    await client.query('BEGIN');
    // Upsert batch rows.
    for (const code of missingCodes) {
      await client.query(
        `INSERT INTO batches (batch_code, run_date, status, triggered_by)
         VALUES ($1, CURRENT_DATE, 'completed', $2)
         ON CONFLICT (batch_code) DO NOTHING`,
        [code, opts.userId]
      );
    }
    // Resolve all code → id.
    const rows = await client.query<{ id: string; batch_code: string }>(
      'SELECT id, batch_code FROM batches WHERE batch_code = ANY($1::text[])',
      [codes]
    );
    const idByCode = new Map(rows.rows.map((r) => [r.batch_code, r.id]));
    // Link leads that don't already have a batch.
    for (const [code, accounts] of Array.from(codeToAccounts)) {
      const batchId = idByCode.get(code);
      if (!batchId) continue;
      const res = await client.query(
        `UPDATE leads SET batch_id = $1, updated_at = NOW()
          WHERE fl_property_id = ANY($2::text[]) AND batch_id IS NULL`,
        [batchId, accounts]
      );
      leadsLinked += res.rowCount ?? 0;
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return { batchesCreated: missingCodes.length, leadsLinked };
}

// A sheet may be absent from a given upload; degrade gracefully to an empty summary.
async function runSheet<T>(fn: () => Promise<T>, fallback: () => T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if ((err as Error).message?.includes('not found')) return fallback();
    throw err;
  }
}

function emptyLetters(): LetterLogSummary {
  return {
    total: 0, inserted: 0, skippedNoLead: 0, skippedDuplicate: 0,
    skippedBadRow: 0, leadsAdvanced: 0, unmatchedAccounts: [],
  };
}
function emptyCalls(): CallLogSummary {
  return { total: 0, inserted: 0, linkedToLead: 0, skippedDuplicate: 0, skippedBadRow: 0 };
}
