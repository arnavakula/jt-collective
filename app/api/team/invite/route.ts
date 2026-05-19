import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAdmin } from '@/lib/api-auth';
import { query, getClient } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import { sendEmail, inviteEmailHtml } from '@/lib/email';

type InviteBody = {
  firstName?: unknown;
  lastName?: unknown;
  email?: unknown;
  method?: unknown;
  password?: unknown;
};

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;
  const { session } = auth;

  let body: InviteBody;
  try {
    body = (await request.json()) as InviteBody;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const method = body.method === 'set_now' ? 'set_now' : 'email_link';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!firstName || !lastName) {
    return NextResponse.json({ error: 'First and last name are required' }, { status: 400 });
  }
  if (!email || !isEmail(email)) {
    return NextResponse.json({ error: 'Valid email is required' }, { status: 400 });
  }
  if (method === 'set_now' && password.length < 12) {
    return NextResponse.json(
      { error: 'Temporary password must be at least 12 characters' },
      { status: 400 }
    );
  }

  const existing = await query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.length > 0) {
    return NextResponse.json({ error: 'A user with this email already exists' }, { status: 409 });
  }

  const ip = getRequestIp(request);
  const token = randomUUID();

  const client = await getClient();
  let newUserId: string;
  try {
    await client.query('BEGIN');

    if (method === 'email_link') {
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, first_name, last_name, role, status, must_change_password, invited_by)
         VALUES ($1, NULL, $2, $3, 'employee', 'active', TRUE, $4)
         RETURNING id`,
        [email, firstName, lastName, session.id]
      );
      newUserId = userRes.rows[0].id;
      await client.query(
        `INSERT INTO user_invites (email, token, invited_by, method, expires_at)
         VALUES ($1, $2, $3, 'email_link', NOW() + INTERVAL '48 hours')`,
        [email, token, session.id]
      );
    } else {
      const hash = await hashPassword(password);
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, first_name, last_name, role, status, must_change_password, invited_by)
         VALUES ($1, $2, $3, $4, 'employee', 'active', TRUE, $5)
         RETURNING id`,
        [email, hash, firstName, lastName, session.id]
      );
      newUserId = userRes.rows[0].id;
      await client.query(
        `INSERT INTO user_invites (email, token, invited_by, method, temp_password_hash, expires_at)
         VALUES ($1, $2, $3, 'set_now', $4, NOW() + INTERVAL '48 hours')`,
        [email, token, session.id, hash]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  if (method === 'email_link') {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
    const acceptUrl = `${appUrl}/accept-invite?token=${encodeURIComponent(token)}`;
    try {
      await sendEmail(
        email,
        "You've been invited to JT Collective CRM",
        inviteEmailHtml(`${firstName} ${lastName}`, acceptUrl)
      );
    } catch (err) {
      console.error('[invite] failed to send invite email', err);
    }
  }

  await logAction({
    userId: session.id,
    action: 'created',
    entityType: 'users',
    entityId: newUserId,
    after: { email, first_name: firstName, last_name: lastName, role: 'employee' },
    ipAddress: ip,
    notes: `Invite method: ${method}`,
  });

  return NextResponse.json({ id: newUserId, method }, { status: 201 });
}
