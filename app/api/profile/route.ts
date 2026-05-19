import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function PATCH(request: Request) {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  let body: { firstName?: unknown; lastName?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
  if (!firstName || !lastName) {
    return NextResponse.json({ error: 'First and last name are required' }, { status: 400 });
  }

  const before = await query<{ first_name: string; last_name: string }>(
    'SELECT first_name, last_name FROM users WHERE id = $1',
    [auth.session.id]
  );
  if (before.length === 0) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  await query(
    `UPDATE users
        SET first_name = $1,
            last_name = $2,
            updated_at = NOW()
      WHERE id = $3`,
    [firstName, lastName, auth.session.id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'updated',
    entityType: 'users',
    entityId: auth.session.id,
    before: before[0],
    after: { first_name: firstName, last_name: lastName },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ ok: true });
}
