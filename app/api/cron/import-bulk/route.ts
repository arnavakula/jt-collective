import { NextResponse } from 'next/server';
import { bulkImportFromSource } from '@/lib/import/fetch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 3600;

/**
 * Scheduled automated import. Point Cloud Scheduler at this route (POST) with
 * header `x-cron-secret: <CRON_SECRET>` on whatever cadence the state refreshes
 * its data. Self-gated by CRON_SECRET (middleware excludes /api/cron/*).
 */
export async function POST(request: Request): Promise<NextResponse> {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 500 });
  }
  const supplied = request.headers.get('x-cron-secret') ?? request.headers.get('authorization');
  const normalized = supplied?.replace(/^Bearer\s+/i, '');
  if (normalized !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { batchId, summary } = await bulkImportFromSource({ userId: null });
    return NextResponse.json({ ok: true, batchId, ...summary });
  } catch (err) {
    console.error('[cron/import-bulk] failed', err);
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
