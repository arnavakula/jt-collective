import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function generateTempPassword(length = 12): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i]! % ALPHABET.length];
  }
  return out;
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const user = await query<{ id: string }>('SELECT id FROM users WHERE id = $1', [params.id]);
  if (user.length === 0) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  const tempPassword = generateTempPassword(12);
  const hash = await hashPassword(tempPassword);

  await query(
    `UPDATE users
        SET password_hash = $1,
            must_change_password = TRUE,
            updated_at = NOW()
      WHERE id = $2`,
    [hash, params.id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'password_reset',
    entityType: 'users',
    entityId: params.id,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ tempPassword });
}
