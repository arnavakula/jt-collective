import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { buildAuditFilter } from '@/lib/audit-query';

const PAGE_SIZE = 100;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const url = new URL(request.url);
  const { where, params } = buildAuditFilter(url.searchParams);
  const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const limitParamIndex = params.length + 1;
  const offsetParamIndex = params.length + 2;
  const limitedParams = [...params, PAGE_SIZE, offset];

  const rows = await query(
    `SELECT al.*,
            (u.first_name || ' ' || u.last_name) AS user_name,
            u.role AS user_role
       FROM audit_log al
       LEFT JOIN users u ON al.user_id = u.id
       ${where}
       ORDER BY al.timestamp DESC
       LIMIT $${limitParamIndex} OFFSET $${offsetParamIndex}`,
    limitedParams
  );

  const totalRows = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM audit_log al ${where}`,
    params
  );

  return NextResponse.json({
    rows,
    page,
    pageSize: PAGE_SIZE,
    total: parseInt(totalRows[0]?.count ?? '0', 10),
  });
}
