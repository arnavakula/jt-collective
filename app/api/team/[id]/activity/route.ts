import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';

const PAGE_SIZE = 50;

const CATEGORY_FILTERS: Record<string, string> = {
  enrichment: `entity_type = 'leads' AND action = 'updated'`,
  calls: `entity_type = 'calls'`,
  letters: `entity_type IN ('letter_sends','letter_templates')`,
  edits: `action = 'updated'`,
  logins: `action IN ('login','logout')`,
};

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const url = new URL(request.url);
  const category = url.searchParams.get('category') ?? 'all';
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') ?? '0', 10));

  const extra = CATEGORY_FILTERS[category];
  const where = ['user_id = $1'];
  if (extra) where.push(extra);

  const rows = await query<{
    id: string;
    timestamp: string;
    action: string;
    entity_type: string;
    entity_id: string | null;
  }>(
    `SELECT id, timestamp, action, entity_type, entity_id
       FROM audit_log
      WHERE ${where.join(' AND ')}
      ORDER BY timestamp DESC
      LIMIT $2 OFFSET $3`,
    [params.id, PAGE_SIZE, offset]
  );

  return NextResponse.json({ entries: rows, hasMore: rows.length === PAGE_SIZE });
}
