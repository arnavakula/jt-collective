import Link from 'next/link';
import { redirect } from 'next/navigation';
import clsx from 'clsx';
import { ClipboardList } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { buildAuditFilter } from '@/lib/audit-query';
import { Table, THead, TR, TH } from '@/components/ui/Table';
import { EmptyState } from '@/components/ui/EmptyState';
import { AuditFilters } from '@/components/audit/AuditFilters';
import { AuditRow, type AuditRowData } from '@/components/audit/AuditRow';

const PAGE_SIZE = 100;

type SearchParams = Record<string, string | string[] | undefined>;

function asString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function toUrlParams(searchParams: SearchParams): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) out.append(k, item);
    } else {
      out.set(k, v);
    }
  }
  return out;
}

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');
  if (session.role !== 'admin') redirect('/leads');

  const urlParams = toUrlParams(searchParams);
  const page = Math.max(1, parseInt(asString(searchParams.page) ?? '1', 10) || 1);
  const offset = (page - 1) * PAGE_SIZE;

  const { where, params } = buildAuditFilter(urlParams);

  let rows: AuditRowData[] = [];
  let total = 0;
  let dbError: string | null = null;
  try {
    rows = await query<AuditRowData>(
      `SELECT al.*,
              (u.first_name || ' ' || u.last_name) AS user_name,
              u.role AS user_role
         FROM audit_log al
         LEFT JOIN users u ON al.user_id = u.id
         ${where}
         ORDER BY al.timestamp DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, PAGE_SIZE, offset]
    );
    const countRows = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM audit_log al ${where}`,
      params
    );
    total = parseInt(countRows[0]?.count ?? '0', 10);
  } catch (err) {
    dbError = (err as Error).message;
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function pageHref(p: number): string {
    const next = new URLSearchParams(urlParams);
    next.set('page', String(p));
    return `/audit?${next.toString()}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-900">Audit log</h1>
        <p className="text-xs text-gray-500">{total.toLocaleString()} entries</p>
      </div>

      <AuditFilters />

      {dbError ? (
        <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
          Could not load audit log: {dbError}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          heading="No matching audit entries"
          subtext="Try widening the filters or clearing the date range."
        />
      ) : (
        <>
          <Table>
            <THead>
              <TR>
                <TH className="w-44">Timestamp</TH>
                <TH>User</TH>
                <TH>Action</TH>
                <TH>Entity</TH>
                <TH>Description</TH>
              </TR>
            </THead>
            <tbody>
              {rows.map((r) => (
                <AuditRow key={r.id} entry={r} />
              ))}
            </tbody>
          </Table>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                {page > 1 && (
                  <Link
                    href={pageHref(page - 1)}
                    className={clsx(
                      'rounded-md px-3 py-1 ring-1 ring-gray-300 hover:bg-gray-50'
                    )}
                  >
                    Previous
                  </Link>
                )}
                {page < totalPages && (
                  <Link
                    href={pageHref(page + 1)}
                    className={clsx(
                      'rounded-md px-3 py-1 ring-1 ring-gray-300 hover:bg-gray-50'
                    )}
                  >
                    Next
                  </Link>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
