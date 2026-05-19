import { NextResponse } from 'next/server';
import { getSessionFromCookies, hashPassword } from '@/lib/auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function POST(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: { password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 12) {
    return NextResponse.json(
      { error: 'Password must be at least 12 characters' },
      { status: 400 }
    );
  }

  const hash = await hashPassword(password);
  await query(
    `UPDATE users
       SET password_hash = $1,
           must_change_password = FALSE,
           updated_at = NOW()
     WHERE id = $2`,
    [hash, session.id]
  );

  await logAction({
    userId: session.id,
    action: 'password_changed',
    entityType: 'users',
    entityId: session.id,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ ok: true });
}
