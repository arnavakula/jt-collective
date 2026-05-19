import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { buildAuditFilter } from '@/lib/audit-query';

type Row = {
  timestamp: string;
  user_name: string | null;
  user_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  ip_address: string | null;
  notes: string | null;
};

function csvCell(value: unknown): string {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export async function GET(request: Request): Promise<Response> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const url = new URL(request.url);
  const { where, params } = buildAuditFilter(url.searchParams);

  const rows = await query<Row>(
    `SELECT al.timestamp, al.action, al.entity_type, al.entity_id, al.ip_address, al.notes,
            (u.first_name || ' ' || u.last_name) AS user_name,
            u.role AS user_role
       FROM audit_log al
       LEFT JOIN users u ON al.user_id = u.id
       ${where}
       ORDER BY al.timestamp DESC`,
    params
  );

  const headers = ['Timestamp', 'User', 'Role', 'Action', 'Entity Type', 'Entity ID', 'IP Address', 'Notes'];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.timestamp,
        r.user_name ?? 'System',
        r.user_role ?? '',
        r.action,
        r.entity_type,
        r.entity_id ?? '',
        r.ip_address ?? '',
        r.notes ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  const csv = lines.join('\n');

  const datestamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="audit-log-${datestamp}.csv"`,
    },
  });
}
