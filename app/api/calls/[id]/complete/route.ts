import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  const existing = await query<{ id: string; callback_required: boolean; callback_completed: boolean }>(
    'SELECT id, callback_required, callback_completed FROM calls WHERE id = $1',
    [params.id]
  );
  if (existing.length === 0) {
    return NextResponse.json({ error: 'Call not found' }, { status: 404 });
  }
  const before = existing[0]!;
  if (!before.callback_required) {
    return NextResponse.json({ error: 'Call has no callback to complete' }, { status: 400 });
  }
  if (before.callback_completed) {
    return NextResponse.json({ ok: true, alreadyComplete: true });
  }

  const updated = await query(
    `UPDATE calls
        SET callback_completed = TRUE, updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [params.id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'callback_completed',
    entityType: 'calls',
    entityId: params.id,
    before: { callback_completed: false },
    after: { callback_completed: true },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json(updated[0]);
}
