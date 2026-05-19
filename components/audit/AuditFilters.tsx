'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { Download } from 'lucide-react';

const ENTITY_TYPES = [
  '',
  'leads',
  'agreements',
  'claims',
  'calls',
  'letter_sends',
  'letter_templates',
  'documents',
  'users',
  'settings',
  'auth',
];

const ACTIONS = [
  '',
  'created',
  'updated',
  'deleted',
  'sent',
  'login',
  'logout',
  'login_failed',
  'signed_uploaded',
  'cadence_queued_first_notice',
  'cadence_queued_second_notice',
  'cadence_queued_final_notice',
  'cadence_auto_archived',
];

function chipsLink(
  search: URLSearchParams,
  key: string,
  value: string
): string {
  const next = new URLSearchParams(search);
  if (value) next.set(key, value);
  else next.delete(key);
  next.delete('page');
  const qs = next.toString();
  return qs ? `/audit?${qs}` : '/audit';
}

export function AuditFilters() {
  const params = useSearchParams();
  const search = params ?? new URLSearchParams();

  const entityType = search.get('entity_type') ?? '';
  const action = search.get('action') ?? '';
  const fromDate = search.get('from_date') ?? '';
  const toDate = search.get('to_date') ?? '';
  const entityId = search.get('entity_id') ?? '';

  const exportHref = `/api/audit/export?${search.toString()}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-900">Filters</h2>
        <a
          href={exportHref}
          className="inline-flex items-center gap-2 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-gray-800 ring-1 ring-gray-300 hover:bg-gray-50"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </a>
      </div>

      <Group label="Entity">
        {ENTITY_TYPES.map((t) => (
          <Chip key={t || 'all'} active={entityType === t} href={chipsLink(search, 'entity_type', t)}>
            {t || 'All'}
          </Chip>
        ))}
      </Group>

      <Group label="Action">
        {ACTIONS.map((a) => (
          <Chip key={a || 'all'} active={action === a} href={chipsLink(search, 'action', a)}>
            {a || 'All'}
          </Chip>
        ))}
      </Group>

      <form className="flex flex-wrap items-end gap-3 text-sm" action="/audit" method="get">
        {entityType && <input type="hidden" name="entity_type" value={entityType} />}
        {action && <input type="hidden" name="action" value={action} />}
        <div>
          <label className="block text-[11px] uppercase tracking-wide text-gray-500 mb-1">
            From
          </label>
          <input
            type="date"
            name="from_date"
            defaultValue={fromDate}
            className="rounded-md border border-gray-300 px-2 py-1 text-xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-[11px] uppercase tracking-wide text-gray-500 mb-1">To</label>
          <input
            type="date"
            name="to_date"
            defaultValue={toDate}
            className="rounded-md border border-gray-300 px-2 py-1 text-xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-[11px] uppercase tracking-wide text-gray-500 mb-1">
            Entity ID
          </label>
          <input
            type="text"
            name="entity_id"
            defaultValue={entityId}
            placeholder="UUID"
            className="rounded-md border border-gray-300 px-2 py-1 text-xs w-72 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <button
          type="submit"
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
        >
          Apply
        </button>
        {(fromDate || toDate || entityId) && (
          <Link
            href={chipsLink(
              new URLSearchParams({
                ...(entityType ? { entity_type: entityType } : {}),
                ...(action ? { action } : {}),
              }),
              'reset',
              ''
            )}
            className="text-xs text-gray-500 hover:text-gray-800"
          >
            Clear date / id
          </Link>
        )}
      </form>
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-[11px] uppercase tracking-wide text-gray-500">{label}</span>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  );
}

function Chip({
  active,
  href,
  children,
}: {
  active: boolean;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={clsx(
        'rounded-full px-2.5 py-0.5 ring-1',
        active
          ? 'bg-indigo-600 text-white ring-indigo-600'
          : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50'
      )}
    >
      {children}
    </Link>
  );
}
