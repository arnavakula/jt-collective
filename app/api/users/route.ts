import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';

export async function GET(): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  // Employees only see themselves; admins see all active users.
  if (auth.session.role !== 'admin') {
    return NextResponse.json({
      users: [
        {
          id: auth.session.id,
          name: auth.session.name,
          email: auth.session.email,
          role: auth.session.role,
        },
      ],
    });
  }

  const rows = await query<{
    id: string;
    name: string;
    email: string;
    role: string;
  }>(
    `SELECT id, (first_name || ' ' || last_name) AS name, email, role
       FROM users
      WHERE status = 'active'
      ORDER BY first_name, last_name`
  );

  return NextResponse.json({ users: rows });
}
