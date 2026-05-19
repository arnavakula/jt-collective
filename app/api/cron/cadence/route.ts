import { NextResponse } from 'next/server';
import { processCadence } from '@/lib/cadence';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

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
    const result = await processCadence();
    const total =
      result.firstNoticesQueued +
      result.secondNoticesQueued +
      result.finalNoticesQueued +
      result.archived;
    return NextResponse.json({ ok: true, actions: total, ...result });
  } catch (err) {
    console.error('[cron/cadence] failed', err);
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
