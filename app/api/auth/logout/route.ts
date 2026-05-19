import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME, getSessionFromCookies } from '@/lib/auth';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function POST(request: Request) {
  const session = await getSessionFromCookies();

  cookies().set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });

  if (session) {
    await logAction({
      userId: session.id,
      action: 'logout',
      entityType: 'users',
      entityId: session.id,
      ipAddress: getRequestIp(request),
    });
  }

  return NextResponse.json({ ok: true });
}
