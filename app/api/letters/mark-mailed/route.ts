import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { getClient } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export const runtime = 'nodejs';

type Body = { letterSendIds?: unknown; all?: unknown };

/**
 * Mark printed letter sends as physically mailed.
 *
 * The Print Queue moves sends `queued -> printed` (and advances the lead to
 * mailed_1st/2nd/final). But the cadence engine (`lib/cadence.ts`) gates every
 * follow-up on `letter_sends.status = 'mailed'` plus `sent_at` age, so without a
 * printed -> mailed step the Second/Final notices never queue. This route is that
 * step: an operator confirms a batch was dropped in the mail.
 *
 * `sent_at` is (re)stamped to NOW() here so the 14-day cadence clock measures from
 * the actual mail date, not the earlier print date. Lead status is left untouched
 * (already advanced at print time). Only sends currently in `printed` are flipped,
 * so re-running is safe/idempotent — already-mailed or still-queued sends are skipped.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const all = body.all === true;
  const ids = Array.isArray(body.letterSendIds)
    ? (body.letterSendIds.filter((x) => typeof x === 'string') as string[])
    : [];

  if (!all && ids.length === 0) {
    return NextResponse.json(
      { error: 'Provide letterSendIds (a non-empty array) or all:true' },
      { status: 400 }
    );
  }

  const client = await getClient();
  let marked: { id: string; lead_id: string }[];
  try {
    await client.query('BEGIN');
    const res = await client.query<{ id: string; lead_id: string }>(
      all
        ? `UPDATE letter_sends
             SET status = 'mailed', sent_at = NOW()
           WHERE status = 'printed'
           RETURNING id, lead_id`
        : `UPDATE letter_sends
             SET status = 'mailed', sent_at = NOW()
           WHERE status = 'printed' AND id = ANY($1::uuid[])
           RETURNING id, lead_id`,
      all ? [] : [ids]
    );
    await client.query('COMMIT');
    marked = res.rows;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const ipAddress = getRequestIp(request);
  for (const r of marked) {
    await logAction({
      userId: auth.session.id,
      action: 'mailed',
      entityType: 'letter_sends',
      entityId: r.id,
      before: { status: 'printed' },
      after: { status: 'mailed' },
      ipAddress,
    });
  }

  return NextResponse.json({
    ok: true,
    marked: marked.length,
    requested: all ? marked.length : ids.length,
    skipped: all ? 0 : ids.length - marked.length,
  });
}
