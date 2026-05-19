import { NextResponse } from 'next/server';
import { getSessionFromCookies, type SessionUser } from './auth';

export async function requireSession():
  Promise<{ session: SessionUser } | { response: NextResponse }> {
  const session = await getSessionFromCookies();
  if (!session) {
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return { session };
}

export async function requireAdmin():
  Promise<{ session: SessionUser } | { response: NextResponse }> {
  const result = await requireSession();
  if ('response' in result) return result;
  if (result.session.role !== 'admin') {
    return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return result;
}
