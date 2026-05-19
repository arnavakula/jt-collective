import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  const rows = await query(
    `SELECT c.*,
            l.owner_name AS lead_owner_name,
            l.value AS lead_value,
            l.status AS lead_status,
            (u.first_name || ' ' || u.last_name) AS answered_by_name
       FROM calls c
       LEFT JOIN leads l ON c.lead_id = l.id
       LEFT JOIN users u ON c.answered_by = u.id
      WHERE c.id = $1`,
    [params.id]
  );
  if (rows.length === 0) {
    return NextResponse.json({ error: 'Call not found' }, { status: 404 });
  }
  return NextResponse.json(rows[0]);
}
