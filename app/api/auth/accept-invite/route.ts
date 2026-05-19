import { NextResponse } from 'next/server';
import { query, getClient } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

type InviteRow = {
  id: string;
  email: string;
  token: string;
  invited_by: string;
  method: 'email_link' | 'set_now';
  expires_at: string;
  accepted_at: string | null;
};

async function lookupInvite(token: string): Promise<InviteRow | null> {
  const rows = await query<InviteRow>(
    `SELECT id, email, token, invited_by, method, expires_at, accepted_at
       FROM user_invites
      WHERE token = $1
      LIMIT 1`,
    [token]
  );
  return rows[0] ?? null;
}

function isValid(invite: InviteRow): { ok: true } | { ok: false; status: number; error: string } {
  if (invite.accepted_at) return { ok: false, status: 400, error: 'Invite already accepted' };
  if (new Date(invite.expires_at).getTime() < Date.now()) {
    return { ok: false, status: 400, error: 'Invite has expired' };
  }
  return { ok: true };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token');
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });

  const invite = await lookupInvite(token);
  if (!invite) return NextResponse.json({ error: 'Invite not found' }, { status: 404 });
  const v = isValid(invite);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: v.status });

  return NextResponse.json({ email: invite.email });
}

export async function POST(request: Request) {
  let body: { token?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const token = typeof body.token === 'string' ? body.token : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });
  if (password.length < 12) {
    return NextResponse.json(
      { error: 'Password must be at least 12 characters' },
      { status: 400 }
    );
  }

  const invite = await lookupInvite(token);
  if (!invite) return NextResponse.json({ error: 'Invite not found' }, { status: 404 });
  const v = isValid(invite);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: v.status });

  const hash = await hashPassword(password);
  const client = await getClient();
  let userId: string;
  try {
    await client.query('BEGIN');
    const userRows = await client.query<{ id: string }>(
      `UPDATE users
         SET password_hash = $1,
             must_change_password = FALSE,
             updated_at = NOW()
       WHERE email = $2
       RETURNING id`,
      [hash, invite.email]
    );
    if (userRows.rows.length === 0) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'User not found for invite' }, { status: 404 });
    }
    userId = userRows.rows[0].id;
    await client.query(
      'UPDATE user_invites SET accepted_at = NOW() WHERE id = $1',
      [invite.id]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await logAction({
    userId,
    action: 'invite_accepted',
    entityType: 'users',
    entityId: userId,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ ok: true });
}
