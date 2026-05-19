import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/auth';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function POST(request: Request) {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  let body: { currentPassword?: unknown; newPassword?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (newPassword.length < 12) {
    return NextResponse.json(
      { error: 'New password must be at least 12 characters' },
      { status: 400 }
    );
  }

  const rows = await query<{ password_hash: string | null }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [auth.session.id]
  );
  const hash = rows[0]?.password_hash;
  if (!hash) {
    return NextResponse.json({ error: 'No password is set' }, { status: 400 });
  }
  const ok = await verifyPassword(currentPassword, hash);
  if (!ok) {
    return NextResponse.json({ error: 'Current password is incorrect' }, { status: 400 });
  }

  const newHash = await hashPassword(newPassword);
  await query(
    `UPDATE users
        SET password_hash = $1,
            must_change_password = FALSE,
            updated_at = NOW()
      WHERE id = $2`,
    [newHash, auth.session.id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'password_changed',
    entityType: 'users',
    entityId: auth.session.id,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ ok: true });
}
