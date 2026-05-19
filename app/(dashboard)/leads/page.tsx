import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Users } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import {
  fetchLeads,
  LEAD_PAGE_SIZE,
  type LeadSortColumn,
  type LeadOrder,
} from '@/lib/leads-query';
import { Badge } from '@/components/ui/Badge';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { EmptyState } from '@/components/ui/EmptyState';
import { LeadsFilters } from '@/components/leads/LeadsFilters';
import { ScrapeButton } from '@/components/leads/ScrapeButton';
import { formatCurrency, formatDate } from '@/lib/format';
import type { LeadStatus } from '@/types';

type SearchParams = Record<string, string | string[] | undefined>;

function asString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function asStringArray(value: string | string[] | undefined): string[] | undefined {
  if (!value) return undefined;
  return Array.isArray(value) ? value : [value];
}

function nextSort(
  currentSort: LeadSortColumn,
  currentOrder: LeadOrder,
  column: LeadSortColumn
): { sort: LeadSortColumn; order: LeadOrder } {
  if (currentSort === column) {
    return { sort: column, order: currentOrder === 'asc' ? 'desc' : 'asc' };
  }
  return { sort: column, order: 'desc' };
}

function buildHref(
  searchParams: SearchParams,
  overrides: Record<string, string | undefined>
): string {
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(searchParams)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      for (const v of val) params.append(key, v);
    } else {
      params.set(key, val);
    }
  }
  for (const [key, val] of Object.entries(overrides)) {
    params.delete(key);
    if (val !== undefined) params.set(key, val);
  }
  const qs = params.toString();
  return qs ? `/leads?${qs}` : '/leads';
}

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');

  const statuses = asStringArray(searchParams.status);
  const confidence = asString(searchParams.confidence);
  const batchId = asString(searchParams.batch);
  const search = asString(searchParams.search);
  const sort = (asString(searchParams.sort) ?? 'value') as LeadSortColumn;
  const order = (asString(searchParams.order) ?? 'desc') as LeadOrder;
  const page = parseInt(asString(searchParams.page) ?? '1', 10) || 1;

  let result: Awaited<ReturnType<typeof fetchLeads>> | null = null;
  let dbError: string | null = null;
  try {
    result = await fetchLeads({ statuses, confidence, batchId, search, sort, order, page });
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load leads: {dbError}
      </div>
    );
  }
  if (!result) return null;

  const totalPages = Math.max(1, Math.ceil(result.total / LEAD_PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-900">Leads</h1>
        {session.role === 'admin' && <ScrapeButton />}
      </div>

      <LeadsFilters />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <p className="text-gray-700">
          <span className="font-semibold">{result.total.toLocaleString()}</span> leads
        </p>
        <p className="text-gray-700">
          Pipeline value:{' '}
          <span className="font-semibold">{formatCurrency(result.pipelineValue)}</span>
        </p>
      </div>

      {result.rows.length === 0 ? (
        <EmptyState
          icon={Users}
          heading="No leads found"
          subtext="Run the scraper to import records from fltreasurehunt.gov."
        />
      ) : (
        <>
          <Table>
            <THead>
              <TR>
                <SortableTH
                  column="owner_name"
                  label="Owner"
                  sort={sort}
                  order={order}
                  searchParams={searchParams}
                />
                <TH>Property Type</TH>
                <TH>Reported By</TH>
                <SortableTH
                  column="value"
                  label="Value"
                  sort={sort}
                  order={order}
                  searchParams={searchParams}
                  className="text-right"
                />
                <TH>Confidence</TH>
                <SortableTH
                  column="status"
                  label="Status"
                  sort={sort}
                  order={order}
                  searchParams={searchParams}
                />
                <TH>Batch</TH>
                <SortableTH
                  column="created_at"
                  label="Created"
                  sort={sort}
                  order={order}
                  searchParams={searchParams}
                />
              </TR>
            </THead>
            <TBody>
              {result.rows.map((row) => (
                <TR key={row.id}>
                  <TD>
                    <Link
                      href={`/leads/${row.id}`}
                      className="font-medium text-gray-900 hover:underline"
                    >
                      {row.owner_name}
                    </Link>
                  </TD>
                  <TD className="text-gray-700">{row.property_type ?? '—'}</TD>
                  <TD className="text-gray-700">{row.reported_by ?? '—'}</TD>
                  <TD className="text-right font-medium">{formatCurrency(row.value)}</TD>
                  <TD>{row.confidence ?? '—'}</TD>
                  <TD>
                    <Badge status={row.status as LeadStatus} />
                  </TD>
                  <TD className="text-gray-500 text-xs">{row.batch_code ?? '—'}</TD>
                  <TD className="text-gray-500 text-xs">{formatDate(row.created_at)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                {page > 1 && (
                  <Link
                    href={buildHref(searchParams, { page: String(page - 1) })}
                    className="rounded-md px-3 py-1 ring-1 ring-gray-300 hover:bg-gray-50"
                  >
                    Previous
                  </Link>
                )}
                {page < totalPages && (
                  <Link
                    href={buildHref(searchParams, { page: String(page + 1) })}
                    className="rounded-md px-3 py-1 ring-1 ring-gray-300 hover:bg-gray-50"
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

function SortableTH({
  column,
  label,
  sort,
  order,
  searchParams,
  className,
}: {
  column: LeadSortColumn;
  label: string;
  sort: LeadSortColumn;
  order: LeadOrder;
  searchParams: SearchParams;
  className?: string;
}) {
  const target = nextSort(sort, order, column);
  const active = sort === column;
  const arrow = active ? (order === 'asc' ? '↑' : '↓') : '';
  return (
    <TH className={className}>
      <Link
        href={buildHref(searchParams, { sort: target.sort, order: target.order, page: undefined })}
        className="hover:text-gray-900"
      >
        {label} {arrow}
      </Link>
    </TH>
  );
}
