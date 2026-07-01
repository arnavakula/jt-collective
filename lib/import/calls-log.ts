import * as XLSX from 'xlsx';
import { getClient, query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { normalizeHeader, cleanText } from './columns';

const SHEET_NAME = 'Call Log';

export type CallLogSummary = {
  total: number;
  inserted: number;
  linkedToLead: number;
  skippedDuplicate: number;
  skippedBadRow: number;
};

type CallRow = {
  callAt: Date;
  clientName: string | null;
  phone: string | null;
  outcome: string | null;
  interested: boolean | null;
  followUp: Date | null;
  notes: string | null;
  rowNumber: number;
};

/** Last 10 digits of a phone number, for matching to leads.confirmed_phone. */
function phoneKey(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const digits = String(raw).replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export function parseCallLog(buffer: Buffer): { rows: CallRow[]; skippedBadRow: number } {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const ws = wb.Sheets[SHEET_NAME];
  if (!ws) throw new Error(`Sheet "${SHEET_NAME}" not found in workbook`);

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, defval: null });

  const col: Record<string, number> = {};
  let headerIdx = -1;
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const row = matrix[i];
    if (!row) continue;
    const map: Record<string, number> = {};
    row.forEach((cell, idx) => {
      const h = normalizeHeader(cell);
      if (h === 'date') map.date = idx;
      else if (h === 'client name') map.clientName = idx;
      else if (h === 'phone number') map.phone = idx;
      else if (h === 'outcome') map.outcome = idx;
      else if (h === 'interested') map.interested = idx;
      else if (h.startsWith('follow')) map.followUp = idx;
      else if (h === 'notes') map.notes = idx;
    });
    if (map.date !== undefined && map.clientName !== undefined) {
      Object.assign(col, map);
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) throw new Error('Could not find Date / Client Name columns in Call Log');

  const rows: CallRow[] = [];
  let skippedBadRow = 0;
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    const clientName = cleanText(row[col.clientName!]);
    const callAt = toDate(row[col.date!]);
    // A real call row needs at least a name or a date.
    if (!clientName && !(row[col.date!] instanceof Date)) {
      skippedBadRow++;
      continue;
    }
    rows.push({
      callAt,
      clientName,
      phone: cleanText(row[col.phone ?? -1]),
      outcome: cleanText(row[col.outcome ?? -1]),
      interested: parseBool(row[col.interested ?? -1]),
      followUp: col.followUp !== undefined && row[col.followUp] instanceof Date ? (row[col.followUp] as Date) : null,
      notes: cleanText(row[col.notes ?? -1]),
      rowNumber: r + 1,
    });
  }
  return { rows, skippedBadRow };
}

export async function importCallLog(
  buffer: Buffer,
  opts: { dryRun: boolean; userId: string | null; ipAddress?: string }
): Promise<CallLogSummary> {
  const { rows, skippedBadRow } = parseCallLog(buffer);
  const summary: CallLogSummary = {
    total: rows.length,
    inserted: 0,
    linkedToLead: 0,
    skippedDuplicate: 0,
    skippedBadRow,
  };
  if (rows.length === 0) return summary;
  if (!opts.userId) {
    // answered_by is NOT NULL FK to users; the importing admin owns these rows.
    throw new Error('Cannot import calls without a user (answered_by is required)');
  }

  // Match phones to leads.
  const leadPhones = await query<{ id: string; confirmed_phone: string }>(
    'SELECT id, confirmed_phone FROM leads WHERE confirmed_phone IS NOT NULL'
  );
  const leadByPhone = new Map<string, string>();
  for (const l of leadPhones) {
    const k = phoneKey(l.confirmed_phone);
    if (k) leadByPhone.set(k, l.id);
  }

  // Idempotency: skip a row if a call already exists at the same instant with the same notes.
  const callAts = rows.map((r) => r.callAt);
  const existing = await query<{ call_at: string; notes: string | null }>(
    'SELECT call_at, notes FROM calls WHERE call_at = ANY($1::timestamptz[])',
    [callAts]
  );
  const existingKeys = new Set(existing.map((e) => `${new Date(e.call_at).getTime()}:${e.notes ?? ''}`));

  const toInsert: {
    leadId: string | null;
    callAt: Date;
    notes: string;
    callbackRequired: boolean;
    callbackDueAt: Date | null;
  }[] = [];

  for (const row of rows) {
    const leadId = row.phone ? leadByPhone.get(phoneKey(row.phone) ?? '') ?? null : null;
    const notes = composeNotes(row);
    const key = `${row.callAt.getTime()}:${notes}`;
    if (existingKeys.has(key)) {
      summary.skippedDuplicate++;
      continue;
    }
    existingKeys.add(key);
    if (leadId) summary.linkedToLead++;
    toInsert.push({
      leadId,
      callAt: row.callAt,
      notes,
      callbackRequired: !!row.followUp,
      callbackDueAt: row.followUp,
    });
  }

  if (opts.dryRun) {
    summary.inserted = toInsert.length;
    return summary;
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');
    for (const c of toInsert) {
      await client.query(
        `INSERT INTO calls
           (lead_id, line, answered_by, call_direction, call_at, notes, callback_required, callback_due_at)
         VALUES ($1, 'other', $2, 'outbound', $3, $4, $5, $6)`,
        [c.leadId, opts.userId, c.callAt, c.notes, c.callbackRequired, c.callbackDueAt]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  summary.inserted = toInsert.length;
  await logAction({
    userId: opts.userId,
    action: 'call_history_imported',
    entityType: 'calls',
    entityId: '00000000-0000-0000-0000-000000000000',
    after: { inserted: summary.inserted, linkedToLead: summary.linkedToLead },
    ipAddress: opts.ipAddress,
    notes: 'workbook migration — Call Log',
  }).catch(() => undefined);

  return summary;
}

// Preserve the sheet's identity + outcome info in the note (lead may be unlinked).
function composeNotes(row: CallRow): string {
  const parts: string[] = [];
  if (row.clientName) parts.push(`Client: ${row.clientName}`);
  if (row.phone) parts.push(`Phone: ${row.phone}`);
  if (row.outcome) parts.push(row.outcome);
  if (row.interested !== null) parts.push(row.interested ? 'Interested' : 'Not interested');
  if (row.notes) parts.push(row.notes);
  return parts.join(' · ') || 'Imported call';
}

function parseBool(raw: unknown): boolean | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  if (s === 'true' || s === 'yes' || s === 'y') return true;
  if (s === 'false' || s === 'no' || s === 'n') return false;
  return null;
}

function toDate(raw: unknown): Date {
  if (raw instanceof Date) return raw;
  if (typeof raw === 'number') return new Date(Math.round((raw - 25569) * 86400 * 1000));
  const d = raw ? new Date(String(raw)) : new Date(NaN);
  return isNaN(d.getTime()) ? new Date() : d;
}
