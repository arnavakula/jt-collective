import Link from 'next/link';
import { redirect } from 'next/navigation';
import clsx from 'clsx';
import { Phone } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { EmptyState } from '@/components/ui/EmptyState';
import { CallbacksTable, type CallbackRow } from '@/components/calls/CallbacksTable';
import { AllCallsFilters } from '@/components/calls/AllCallsFilters';
import { LogCallButton } from '@/components/calls/LogCallButton';
import { formatDate, formatRelative } from '@/lib/format';
import type { CallDirection, CallLine } from '@/types';

type SearchParams = Record<string, string | string[] | undefined>;

function asString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

type View = 'callbacks' | 'all';

const TABS: { key: View; label: string }[] = [
  { key: 'callbacks', label: 'Callbacks' },
  { key: 'all', label: 'All Calls' },
];

export default async function CallsPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');

  const requested = (asString(searchParams.view) as View | undefined) ?? 'callbacks';
  const view: View = TABS.some((t) => t.key === requested) ? requested : 'callbacks';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-900">Calls</h1>
        <LogCallButton />
      </div>

      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-6">
          {TABS.map((t) => {
            const isActive = t.key === view;
            return (
              <Link
                key={t.key}
                href={`/calls?view=${t.key}`}
                className={clsx(
                  'border-b-2 px-1 pb-2 text-sm font-medium transition',
                  isActive
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-900'
                )}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {view === 'callbacks' ? <CallbacksSection /> : <AllCallsSection searchParams={searchParams} />}
    </div>
  );
}

async function CallbacksSection() {
  let rows: CallbackRow[] = [];
  let dbError: string | null = null;
  try {
    rows = await query<CallbackRow>(
      `SELECT c.id, c.lead_id, c.line, c.call_at, c.notes, c.callback_due_at,
              l.owner_name AS lead_owner_name,
              (u.first_name || ' ' || u.last_name) AS answered_by_name
         FROM calls c
         LEFT JOIN leads l ON c.lead_id = l.id
         LEFT JOIN users u ON c.answered_by = u.id
        WHERE c.callback_required = TRUE
          AND c.callback_completed = FALSE
        ORDER BY
          CASE
            WHEN c.callback_due_at < NOW() THEN 0
            WHEN DATE(c.callback_due_at) = CURRENT_DATE THEN 1
            ELSE 2
          END ASC,
          c.callback_due_at ASC`
    );
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load callbacks: {dbError}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Phone}
        heading="No pending callbacks"
        subtext="When a logged call requires follow-up, it'll appear here."
      />
    );
  }

  return <CallbacksTable rows={rows} />;
}

type AllCallRow = {
  id: string;
  lead_id: string | null;
  lead_owner_name: string | null;
  line: CallLine;
  call_direction: CallDirection;
  call_at: string;
  notes: string | null;
  callback_required: boolean;
  callback_due_at: string | null;
  callback_completed: boolean;
  answered_by_name: string | null;
};

async function AllCallsSection({ searchParams }: { searchParams: SearchParams }) {
  const line = asString(searchParams.line);
  const direction = asString(searchParams.direction);
  const hasCallback = asString(searchParams.has_callback);
  const days = parseInt(asString(searchParams.days) ?? '30', 10) || 30;

  const filters: string[] = ['c.call_at >= NOW() - $1::interval'];
  const params: unknown[] = [`${days} days`];
  if (line && ['jt', 'turner', 'other'].includes(line)) {
    params.push(line);
    filters.push(`c.line = $${params.length}`);
  }
  if (direction && ['inbound', 'outbound'].includes(direction)) {
    params.push(direction);
    filters.push(`c.call_direction = $${params.length}`);
  }
  if (hasCallback === 'true') filters.push('c.callback_required = TRUE');
  if (hasCallback === 'false') filters.push('c.callback_required = FALSE');

  let rows: AllCallRow[] = [];
  let dbError: string | null = null;
  try {
    rows = await query<AllCallRow>(
      `SELECT c.id, c.lead_id, c.line, c.call_direction, c.call_at, c.notes,
              c.callback_required, c.callback_due_at, c.callback_completed,
              l.owner_name AS lead_owner_name,
              (u.first_name || ' ' || u.last_name) AS answered_by_name
         FROM calls c
         LEFT JOIN leads l ON c.lead_id = l.id
         LEFT JOIN users u ON c.answered_by = u.id
        WHERE ${filters.join(' AND ')}
        ORDER BY c.call_at DESC
        LIMIT 500`,
      params
    );
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load calls: {dbError}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <AllCallsFilters />
      {rows.length === 0 ? (
        <EmptyState
          icon={Phone}
          heading="No calls in this range"
          subtext="Try widening the range or clearing filters."
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Date</TH>
              <TH>Lead</TH>
              <TH>Direction</TH>
              <TH>Line</TH>
              <TH>Answered by</TH>
              <TH>Notes</TH>
              <TH>Callback</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => {
              const note = r.notes ?? '';
              const truncated = note.length > 80 ? `${note.slice(0, 80)}…` : note;
              return (
                <TR key={r.id}>
                  <TD className="text-gray-500 text-xs whitespace-nowrap">
                    {formatRelative(r.call_at)}
                  </TD>
                  <TD>
                    {r.lead_id ? (
                      <Link
                        href={`/leads/${r.lead_id}`}
                        className="text-gray-900 hover:underline"
                      >
                        {r.lead_owner_name ?? 'Unknown'}
                      </Link>
                    ) : (
                      <span className="text-gray-500 italic">Unknown</span>
                    )}
                  </TD>
                  <TD>
                    <span
                      className={clsx(
                        'rounded-full px-2 py-0.5 text-xs font-medium',
                        r.call_direction === 'inbound'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-purple-100 text-purple-700'
                      )}
                    >
                      {r.call_direction}
                    </span>
                  </TD>
                  <TD className="capitalize text-gray-700">{r.line}</TD>
                  <TD className="text-gray-700 text-xs">{r.answered_by_name ?? '—'}</TD>
                  <TD className="text-gray-800 text-xs max-w-sm truncate">{truncated || '—'}</TD>
                  <TD className="text-xs">
                    {r.callback_required ? (
                      <span
                        className={clsx(
                          'rounded-full px-2 py-0.5 font-medium',
                          r.callback_completed
                            ? 'bg-green-100 text-green-800'
                            : 'bg-amber-100 text-amber-800'
                        )}
                      >
                        {r.callback_completed
                          ? 'Done'
                          : r.callback_due_at
                            ? `Due ${formatDate(r.callback_due_at)}`
                            : 'Required'}
                      </span>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </div>
  );
}
