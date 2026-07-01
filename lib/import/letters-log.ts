import * as XLSX from 'xlsx';
import { getClient, query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { normalizeAccountNumber, normalizeHeader } from './columns';
import type { LeadStatus, LetterTemplateType } from '@/types';

const SHEET_NAME = 'LETTER_SEND_LOG';

const TOUCH_TEMPLATE: Record<number, LetterTemplateType> = {
  1: 'first_notice',
  2: 'second_notice',
  3: 'final_notice',
};
const TOUCH_STATUS: Record<number, LeadStatus> = {
  1: 'mailed_1st',
  2: 'mailed_2nd',
  3: 'mailed_final',
};
// Leads in these statuses may be advanced by imported mail history (never downgraded).
const OUTREACH_RANK: Record<string, number> = {
  scraped: 0,
  enriching: 1,
  ready: 2,
  mailed_1st: 3,
  mailed_2nd: 4,
  mailed_final: 5,
};

export type LetterLogSummary = {
  total: number;
  inserted: number;
  skippedNoLead: number;
  skippedDuplicate: number;
  skippedBadRow: number;
  leadsAdvanced: number;
  unmatchedAccounts: string[];
};

type LogRow = { fl_property_id: string; touch: number; sentAt: Date; rowNumber: number };

/** Parse the LETTER_SEND_LOG tab into normalized rows. */
export function parseLetterLog(buffer: Buffer): { rows: LogRow[]; skippedBadRow: number } {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const ws = wb.Sheets[SHEET_NAME];
  if (!ws) throw new Error(`Sheet "${SHEET_NAME}" not found in workbook`);

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    blankrows: false,
    defval: null,
  });

  // Locate header + columns.
  let headerIdx = -1;
  let acctCol = -1;
  let touchCol = -1;
  let dateCol = -1;
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const row = matrix[i];
    if (!row) continue;
    row.forEach((cell, idx) => {
      const h = normalizeHeader(cell);
      if (h === 'account number') acctCol = idx;
      else if (h.startsWith('tocuh') || h.startsWith('touch')) touchCol = idx;
      else if (h === 'date sent') dateCol = idx;
    });
    if (acctCol !== -1 && touchCol !== -1) {
      headerIdx = i;
      break;
    }
    acctCol = touchCol = dateCol = -1;
  }
  if (headerIdx === -1) throw new Error('Could not find Account Number / Touch columns in LETTER_SEND_LOG');

  const rows: LogRow[] = [];
  let skippedBadRow = 0;
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    const fl_property_id = normalizeAccountNumber(row[acctCol]);
    const touch = parseTouch(row[touchCol]);
    if (!fl_property_id || !touch || !TOUCH_TEMPLATE[touch]) {
      skippedBadRow++;
      continue;
    }
    rows.push({ fl_property_id, touch, sentAt: toDate(row[dateCol]), rowNumber: r + 1 });
  }
  return { rows, skippedBadRow };
}

export async function importLetterLog(
  buffer: Buffer,
  opts: {
    dryRun: boolean;
    userId: string | null;
    ipAddress?: string;
    /** Dry-run only: accounts that WOULD exist after the leads import in the same run. */
    plannedAccounts?: Set<string>;
  }
): Promise<LetterLogSummary> {
  const { rows, skippedBadRow } = parseLetterLog(buffer);

  const summary: LetterLogSummary = {
    total: rows.length,
    inserted: 0,
    skippedNoLead: 0,
    skippedDuplicate: 0,
    skippedBadRow,
    leadsAdvanced: 0,
    unmatchedAccounts: [],
  };
  if (rows.length === 0) return summary;

  // Template ids by type.
  const templates = await query<{ id: string; type: LetterTemplateType }>(
    'SELECT id, type FROM letter_templates'
  );
  const templateByType = new Map(templates.map((t) => [t.type, t.id]));

  // Lead ids + current status by account.
  const accounts = Array.from(new Set(rows.map((r) => r.fl_property_id)));
  const leads = await query<{ id: string; fl_property_id: string; status: LeadStatus }>(
    'SELECT id, fl_property_id, status FROM leads WHERE fl_property_id = ANY($1::text[])',
    [accounts]
  );
  const leadByAccount = new Map(leads.map((l) => [l.fl_property_id, l]));

  // Existing (lead_id, template_id) sends → idempotency.
  const leadIds = leads.map((l) => l.id);
  const existingSends = leadIds.length
    ? await query<{ lead_id: string; template_id: string }>(
        'SELECT lead_id, template_id FROM letter_sends WHERE lead_id = ANY($1::uuid[])',
        [leadIds]
      )
    : [];
  const existingPairs = new Set(existingSends.map((s) => `${s.lead_id}:${s.template_id}`));

  // Plan inserts (dedup within file too) and compute per-lead max touch.
  const toInsert: { leadId: string; templateId: string; sentAt: Date }[] = [];
  const plannedPairs = new Set<string>();
  const maxTouchByLead = new Map<string, number>();
  const unmatched = new Set<string>();

  for (const row of rows) {
    const lead = leadByAccount.get(row.fl_property_id);
    // Dry-run: a lead we're about to create in the same run counts as matchable.
    const planned = !lead && opts.dryRun && opts.plannedAccounts?.has(row.fl_property_id);
    if (!lead && !planned) {
      summary.skippedNoLead++;
      unmatched.add(row.fl_property_id);
      continue;
    }
    const leadId = lead ? lead.id : `planned:${row.fl_property_id}`;
    const templateId = templateByType.get(TOUCH_TEMPLATE[row.touch]!);
    if (!templateId) {
      summary.skippedBadRow++;
      continue;
    }
    const key = `${leadId}:${templateId}`;
    if (existingPairs.has(key) || plannedPairs.has(key)) {
      summary.skippedDuplicate++;
      continue;
    }
    plannedPairs.add(key);
    if (lead) toInsert.push({ leadId: lead.id, templateId, sentAt: row.sentAt });
    else summary.inserted++; // planned (dry-run) lead — count without a real id
    maxTouchByLead.set(row.fl_property_id, Math.max(maxTouchByLead.get(row.fl_property_id) ?? 0, row.touch));
  }

  // Compute which leads would advance status.
  const statusUpdates: { id: string; from: LeadStatus; to: LeadStatus }[] = [];
  for (const [account, touch] of Array.from(maxTouchByLead)) {
    const lead = leadByAccount.get(account);
    const target = TOUCH_STATUS[touch]!;
    const curStatus: LeadStatus = lead ? lead.status : 'scraped'; // planned leads start pre-outreach
    const curRank = OUTREACH_RANK[curStatus];
    const targetRank = OUTREACH_RANK[target];
    if (curRank !== undefined && targetRank !== undefined && targetRank > curRank) {
      if (lead) statusUpdates.push({ id: lead.id, from: lead.status, to: target });
      else summary.leadsAdvanced++; // planned (dry-run)
    }
  }

  summary.unmatchedAccounts = Array.from(unmatched).slice(0, 100);

  if (opts.dryRun) {
    // planned-lead counts are already accumulated in summary; add the DB-matched ones.
    summary.inserted += toInsert.length;
    summary.leadsAdvanced += statusUpdates.length;
    return summary;
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');
    for (const ins of toInsert) {
      await client.query(
        `INSERT INTO letter_sends (lead_id, template_id, sent_at, queued_at, operator_id, status)
         VALUES ($1, $2, $3, $3, NULL, 'mailed')`,
        [ins.leadId, ins.templateId, ins.sentAt]
      );
    }
    for (const upd of statusUpdates) {
      await client.query('UPDATE leads SET status = $1, updated_at = NOW() WHERE id = $2', [upd.to, upd.id]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  summary.inserted = toInsert.length;
  summary.leadsAdvanced = statusUpdates.length;

  await logAction({
    userId: opts.userId,
    action: 'letter_history_imported',
    entityType: 'letter_sends',
    entityId: '00000000-0000-0000-0000-000000000000',
    after: { inserted: summary.inserted, leadsAdvanced: summary.leadsAdvanced },
    ipAddress: opts.ipAddress,
    notes: 'workbook migration — LETTER_SEND_LOG',
  }).catch(() => undefined);

  return summary;
}

function parseTouch(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? n : null;
}

function toDate(raw: unknown): Date {
  if (raw instanceof Date) return raw;
  if (typeof raw === 'number') {
    // Excel serial date (1900 epoch).
    return new Date(Math.round((raw - 25569) * 86400 * 1000));
  }
  const d = raw ? new Date(String(raw)) : new Date(NaN);
  return isNaN(d.getTime()) ? new Date() : d;
}
