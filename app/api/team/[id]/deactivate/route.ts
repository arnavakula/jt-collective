import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  if (params.id === auth.session.id) {
    return NextResponse.json({ error: 'You cannot deactivate yourself' }, { status: 400 });
  }

  const rows = await query<{ status: string }>(
    `UPDATE users
        SET status = 'inactive', updated_at = NOW()
      WHERE id = $1
      RETURNING status`,
    [params.id]
  );
  if (rows.length === 0) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  await logAction({
    userId: auth.session.id,
    action: 'deactivated',
    entityType: 'users',
    entityId: params.id,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ ok: true });
}
