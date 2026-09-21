import { NextResponse } from 'next/server';
import { Readable } from 'node:stream';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { getRequestIp } from '@/lib/request-ip';
import { logAction } from '@/lib/audit';
import { bulkImport } from '@/lib/import/bulk';
import { csvRecordStream, xlsxRecordStream } from '@/lib/import/stream';

export const runtime = 'nodejs';
// Bulk files can take a while; allow the max Cloud Run request window. For the
// truly large state file, use scripts/import-bulk.ts via the Cloud SQL proxy —
// this route is for smaller top-up files that fit in one request.
export const maxDuration = 300;

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });

  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'file is required' }, { status: 400 });
  }
  const dryRun = form.get('dryRun') !== 'false'; // safe preview by default
  const minValueRaw = form.get('minValue');
  const minValue = typeof minValueRaw === 'string' && minValueRaw !== '' ? Number(minValueRaw) || 0 : 0;
  const delimiterRaw = form.get('delimiter');
  const delimiter = typeof delimiterRaw === 'string' && delimiterRaw ? delimiterRaw : undefined;

  const buf = Buffer.from(await file.arrayBuffer());
  const isXlsx = /\.xlsx?$/i.test(file.name);
  // Emit the whole buffer as a single binary chunk. (Readable.from(buffer) would
  // iterate the Buffer byte-by-byte in object mode — not what csv-parse expects.)
  const toStream = (b: Buffer) => {
    const s = new Readable({ read() {} });
    s.push(b);
    s.push(null);
    return s;
  };
  const records = isXlsx
    ? xlsxRecordStream(buf)
    : csvRecordStream(toStream(buf), { delimiter });

  // Create a batch row to group a committed import (mirrors /api/leads/import).
  let batchId: string | null = null;
  if (!dryRun) {
    const code = `IMPORT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const batch = await query<{ id: string }>(
      `INSERT INTO batches (batch_code, run_date, status, record_count, triggered_by)
       VALUES ($1, CURRENT_DATE, 'running', 0, $2) RETURNING id`,
      [code, auth.session.id]
    );
    batchId = batch[0]!.id;
  }

  let summary;
  try {
    summary = await bulkImport(records, { dryRun, batchId, minValue });
  } catch (err) {
    if (batchId) {
      await query(
        `UPDATE batches SET status = 'failed', error_message = $1, updated_at = NOW() WHERE id = $2`,
        [String((err as Error).message).slice(0, 2000), batchId]
      ).catch(() => undefined);
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }

  if (batchId) {
    await query(
      `UPDATE batches SET status = 'completed', record_count = $1, updated_at = NOW() WHERE id = $2`,
      [summary.inserted + summary.updated, batchId]
    ).catch(() => undefined);
    await logAction({
      userId: auth.session.id,
      action: 'bulk_import',
      entityType: 'batches',
      entityId: batchId,
      after: { inserted: summary.inserted, updated: summary.updated },
      ipAddress: getRequestIp(request),
      notes: 'bulk lead import (upload)',
    });
  }

  return NextResponse.json({ dryRun, summary });
}
