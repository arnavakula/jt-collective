import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { query } from '@/lib/db';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL,
  signToken,
  verifyPassword,
} from '@/lib/auth';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import type { User } from '@/types';

const INVALID = { error: 'Invalid email or password' };

export async function POST(request: Request) {
  let body: { email?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
  }

  const rows = await query<User>('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
  const user = rows[0];

  if (!user || user.status !== 'active' || !user.password_hash) {
    return NextResponse.json(INVALID, { status: 401 });
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) return NextResponse.json(INVALID, { status: 401 });

  await query('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [
    user.id,
  ]);

  const fullName = `${user.first_name} ${user.last_name}`.trim();
  const token = await signToken({
    id: user.id,
    email: user.email,
    role: user.role,
    name: fullName,
  });

  cookies().set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL,
  });

  await logAction({
    userId: user.id,
    action: 'login',
    entityType: 'users',
    entityId: user.id,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({
    role: user.role,
    mustChangePassword: user.must_change_password,
  });
}
