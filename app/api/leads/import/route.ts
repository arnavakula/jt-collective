import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { getRequestIp } from '@/lib/request-ip';
import { parseSheet } from '@/lib/import/parse';
import { applyRows } from '@/lib/idi/match';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });

  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'file is required' }, { status: 400 });
  }
  const dryRun = form.get('dryRun') !== 'false'; // default to a safe preview
  const sheetName = typeof form.get('sheet') === 'string' ? (form.get('sheet') as string) : undefined;

  let parsed;
  try {
    parsed = parseSheet(Buffer.from(await file.arrayBuffer()), { sheetName });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }

  // Create a batch to group committed imports.
  let batchId: string | null = null;
  if (!dryRun && parsed.rows.length > 0) {
    const code = `IMPORT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const batch = await query<{ id: string }>(
      `INSERT INTO batches (batch_code, run_date, status, record_count, triggered_by)
       VALUES ($1, CURRENT_DATE, 'completed', $2, $3) RETURNING id`,
      [code, parsed.rows.length, auth.session.id]
    );
    batchId = batch[0]!.id;
  }

  const summary = await applyRows(parsed.rows, {
    mode: 'import',
    dryRun,
    userId: auth.session.id,
    ipAddress: getRequestIp(request),
    batchId,
  });

  return NextResponse.json({
    dryRun,
    sheetName: parsed.sheetName,
    skippedRows: parsed.skipped,
    unmappedHeaders: parsed.unmappedHeaders,
    summary,
  });
}
