import { getClient, query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import type { CanonicalRow } from '@/lib/import/columns';
import type { LeadStatus, VerificationSource } from '@/types';

export type ApplyMode = 'import' | 'idi';

export type ApplyOptions = {
  mode: ApplyMode;
  dryRun: boolean;
  userId: string | null;
  ipAddress?: string;
  /** Batch to attach newly-created leads to (import mode). */
  batchId?: string | null;
};

export type UnmatchedRow = {
  fl_property_id: string;
  owner_name: string | null;
  rowNumber: number;
};

export type RowError = {
  fl_property_id: string;
  rowNumber: number;
  message: string;
};

export type ApplySummary = {
  total: number;
  created: number;
  updated: number;
  /** Existing leads that matched but needed no change. */
  unchanged: number;
  /** IDI rows with no matching lead (idi mode never creates). */
  unmatched: UnmatchedRow[];
  errors: RowError[];
};

type ExistingLead = {
  id: string;
  fl_property_id: string;
  status: LeadStatus;
  confirmed_address: string | null;
};

// Statuses from which an enriched lead may advance to 'ready'. Anything further
// along the pipeline is left untouched (never downgrade).
const ADVANCEABLE: ReadonlySet<LeadStatus> = new Set<LeadStatus>(['scraped', 'enriching']);

/**
 * Apply parsed rows to the leads table.
 * - `import` mode: upserts (creates missing leads, fills/enriches existing).
 * - `idi` mode: enrich-only; unmatched rows are reported, never created.
 * Returns a summary; when `dryRun` is true no writes happen.
 */
export async function applyRows(rows: CanonicalRow[], opts: ApplyOptions): Promise<ApplySummary> {
  // Dedupe within the file (last occurrence wins).
  const byId = new Map<string, CanonicalRow>();
  for (const row of rows) byId.set(row.fl_property_id, row);
  const deduped = Array.from(byId.values());

  const summary: ApplySummary = {
    total: deduped.length,
    created: 0,
    updated: 0,
    unchanged: 0,
    unmatched: [],
    errors: [],
  };

  if (deduped.length === 0) return summary;

  const existingRows = await query<ExistingLead>(
    `SELECT id, fl_property_id, status, confirmed_address
       FROM leads
      WHERE fl_property_id = ANY($1::text[])`,
    [deduped.map((r) => r.fl_property_id)]
  );
  const existing = new Map(existingRows.map((e) => [e.fl_property_id, e]));

  // ---- dry run: classify only -------------------------------------------
  if (opts.dryRun) {
    for (const row of deduped) {
      const match = existing.get(row.fl_property_id);
      if (!match) {
        if (opts.mode === 'idi') {
          summary.unmatched.push(rowRef(row));
        } else if (!row.owner_name) {
          summary.errors.push({ ...idRef(row), message: 'Missing Owner Name — cannot create lead' });
        } else {
          summary.created++;
        }
        continue;
      }
      if (computeUpdate(match, row, opts.mode).hasChanges) summary.updated++;
      else summary.unchanged++;
    }
    return summary;
  }

  // ---- commit: write in a transaction -----------------------------------
  const audits: (() => Promise<void>)[] = [];
  const client = await getClient();
  try {
    await client.query('BEGIN');

    for (const row of deduped) {
      const match = existing.get(row.fl_property_id);

      if (!match) {
        if (opts.mode === 'idi') {
          summary.unmatched.push(rowRef(row));
          continue;
        }
        if (!row.owner_name) {
          summary.errors.push({ ...idRef(row), message: 'Missing Owner Name — cannot create lead' });
          continue;
        }
        const verified = !!row.confirmed_address;
        const status: LeadStatus = verified ? 'ready' : 'scraped';
        const source: VerificationSource = 'import';
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO leads
             (fl_property_id, owner_name, property_type, reported_by, value,
              original_address, confirmed_address, confidence, heir_name, notes,
              deceased, status, batch_id, verified_at, verification_source)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
                   ${verified ? 'NOW()' : 'NULL'}, ${verified ? '$14' : 'NULL'})
           RETURNING id`,
          verified
            ? [row.fl_property_id, row.owner_name, row.property_type, row.reported_by, row.value,
               row.original_address, row.confirmed_address, row.confidence, row.heir_name, row.notes,
               row.deceased, status, opts.batchId ?? null, source]
            : [row.fl_property_id, row.owner_name, row.property_type, row.reported_by, row.value,
               row.original_address, row.confirmed_address, row.confidence, row.heir_name, row.notes,
               row.deceased, status, opts.batchId ?? null]
        );
        summary.created++;
        const newId = inserted.rows[0]!.id;
        audits.push(() =>
          logAction({
            userId: opts.userId,
            action: 'lead_imported',
            entityType: 'leads',
            entityId: newId,
            after: { fl_property_id: row.fl_property_id, status, verification_source: source },
            ipAddress: opts.ipAddress,
            notes: `bulk import (${opts.mode})`,
          })
        );
        continue;
      }

      const { setClauses, values, after, hasChanges } = computeUpdate(match, row, opts.mode);
      if (!hasChanges) {
        summary.unchanged++;
        continue;
      }
      values.push(match.id);
      await client.query(
        `UPDATE leads SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`,
        values
      );
      summary.updated++;
      audits.push(() =>
        logAction({
          userId: opts.userId,
          action: opts.mode === 'idi' ? 'lead_verified_idi' : 'lead_imported',
          entityType: 'leads',
          entityId: match.id,
          before: { status: match.status },
          after,
          ipAddress: opts.ipAddress,
          notes: opts.mode === 'idi' ? 'IDI verification import' : 'bulk import update',
        })
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // Best-effort audit writes (non-transactional, mirrors lib/cadence.ts style).
  for (const write of audits) await write().catch(() => undefined);

  return summary;
}

// Build the UPDATE for an existing lead. Enrichment fields prefer incoming
// values; base fields are filled only when currently empty (COALESCE).
function computeUpdate(existing: ExistingLead, row: CanonicalRow, mode: ApplyMode) {
  const setClauses: string[] = [];
  const values: unknown[] = [];
  const after: Record<string, unknown> = {};
  const push = (col: string, val: unknown) => {
    values.push(val);
    setClauses.push(`${col} = $${values.length}`);
    after[col] = val;
  };
  const fillIfEmpty = (col: string, val: unknown) => {
    if (val === null || val === undefined) return;
    values.push(val);
    setClauses.push(`${col} = COALESCE(${col}, $${values.length})`);
  };

  // Enrichment fields: overwrite when incoming present.
  if (row.confirmed_address) push('confirmed_address', row.confirmed_address);
  if (row.heir_name) push('heir_name', row.heir_name);
  if (row.confidence) push('confidence', row.confidence);
  if (row.deceased) push('deceased', true); // set true, never unset

  // Base fields: only fill blanks.
  fillIfEmpty('property_type', row.property_type);
  fillIfEmpty('reported_by', row.reported_by);
  fillIfEmpty('value', row.value);
  fillIfEmpty('original_address', row.original_address);
  fillIfEmpty('notes', row.notes);

  // Status advance + verification provenance.
  const willHaveAddress = !!row.confirmed_address || !!existing.confirmed_address;
  if (willHaveAddress && ADVANCEABLE.has(existing.status)) {
    push('status', 'ready');
    setClauses.push('verified_at = NOW()');
    const source: VerificationSource = mode === 'idi' ? 'idi' : 'import';
    push('verification_source', source);
  }

  return { setClauses, values, after, hasChanges: setClauses.length > 0 };
}

function rowRef(row: CanonicalRow): UnmatchedRow {
  return { fl_property_id: row.fl_property_id, owner_name: row.owner_name, rowNumber: row.rowNumber };
}
function idRef(row: CanonicalRow) {
  return { fl_property_id: row.fl_property_id, rowNumber: row.rowNumber };
}
