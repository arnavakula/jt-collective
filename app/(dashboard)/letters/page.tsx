import Link from 'next/link';
import clsx from 'clsx';
import { redirect } from 'next/navigation';
import { Mail } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrintQueueClient, type QueueRow } from '@/components/letters/PrintQueueClient';
import { AwaitingMailingClient, type AwaitingRow } from '@/components/letters/AwaitingMailingClient';
import { TemplatesList } from '@/components/letters/TemplatesList';
import { formatDate } from '@/lib/format';
import type { LetterSendStatus, LetterTemplate, LetterTemplateType } from '@/types';

type SearchParams = Record<string, string | string[] | undefined>;

function asString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

type View = 'queue' | 'history' | 'templates';

const TABS: { key: View; label: string; adminOnly?: boolean }[] = [
  { key: 'queue', label: 'Print Queue' },
  { key: 'history', label: 'All Letters' },
  { key: 'templates', label: 'Templates', adminOnly: true },
];

export default async function LettersPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');

  const requested = (asString(searchParams.view) as View | undefined) ?? 'queue';
  const view: View = TABS.some((t) => t.key === requested && (!t.adminOnly || session.role === 'admin'))
    ? requested
    : 'queue';

  const visibleTabs = TABS.filter((t) => !t.adminOnly || session.role === 'admin');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-900">Letters</h1>
      </div>

      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-6">
          {visibleTabs.map((t) => {
            const isActive = t.key === view;
            return (
              <Link
                key={t.key}
                href={`/letters?view=${t.key}`}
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

      {view === 'queue' && <PrintQueueSection />}
      {view === 'history' && <AllLettersSection searchParams={searchParams} />}
      {view === 'templates' && session.role === 'admin' && <TemplatesSection />}
    </div>
  );
}

async function PrintQueueSection() {
  let rows: QueueRow[] = [];
  let printed: AwaitingRow[] = [];
  let dbError: string | null = null;
  try {
    rows = await query<QueueRow>(
      `SELECT
          ls.id,
          ls.lead_id,
          ls.queued_at,
          t.id AS template_id,
          t.name AS template_name,
          t.type AS template_type,
          l.owner_name,
          l.confirmed_address
       FROM letter_sends ls
       JOIN letter_templates t ON t.id = ls.template_id
       JOIN leads l ON l.id = ls.lead_id
       WHERE ls.status = 'queued'
       ORDER BY ls.queued_at ASC`
    );
    printed = await query<AwaitingRow>(
      `SELECT
          ls.id,
          ls.lead_id,
          ls.sent_at,
          t.name AS template_name,
          l.owner_name
       FROM letter_sends ls
       JOIN letter_templates t ON t.id = ls.template_id
       JOIN leads l ON l.id = ls.lead_id
       WHERE ls.status = 'printed'
       ORDER BY ls.sent_at ASC NULLS LAST`
    );
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load queue: {dbError}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-gray-900">Print queue</h2>
        {rows.length === 0 ? (
          <EmptyState
            icon={Mail}
            heading="No letters in queue"
            subtext="When leads reach 'ready', the cadence engine queues a First Notice automatically."
          />
        ) : (
          <PrintQueueClient rows={rows} />
        )}
      </section>

      {printed.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-900">Awaiting mailing</h2>
          {/* key on the row set so selection re-seeds (select-all) after a partial mark + refresh */}
          <AwaitingMailingClient key={printed.map((r) => r.id).join(',')} rows={printed} />
        </section>
      )}
    </div>
  );
}

type HistoryRow = {
  id: string;
  lead_id: string;
  owner_name: string;
  template_name: string;
  template_type: LetterTemplateType;
  status: LetterSendStatus;
  queued_at: string;
  sent_at: string | null;
  operator_name: string | null;
};

async function AllLettersSection({ searchParams }: { searchParams: SearchParams }) {
  const status = asString(searchParams.status);
  const days = parseInt(asString(searchParams.days) ?? '30', 10) || 30;

  const filters: string[] = ['ls.queued_at >= NOW() - $1::interval'];
  const params: unknown[] = [`${days} days`];
  if (status && ['queued', 'printed', 'mailed'].includes(status)) {
    filters.push(`ls.status = $${params.length + 1}`);
    params.push(status);
  }

  let rows: HistoryRow[] = [];
  let dbError: string | null = null;
  try {
    rows = await query<HistoryRow>(
      `SELECT
          ls.id, ls.lead_id, ls.status, ls.queued_at, ls.sent_at,
          l.owner_name,
          t.name AS template_name, t.type AS template_type,
          CASE WHEN ls.operator_id IS NULL THEN NULL
               ELSE (u.first_name || ' ' || u.last_name)
          END AS operator_name
       FROM letter_sends ls
       JOIN letter_templates t ON t.id = ls.template_id
       JOIN leads l ON l.id = ls.lead_id
       LEFT JOIN users u ON u.id = ls.operator_id
       WHERE ${filters.join(' AND ')}
       ORDER BY ls.queued_at DESC
       LIMIT 500`,
      params
    );
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load history: {dbError}
      </div>
    );
  }

  const buildHref = (overrides: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    p.set('view', 'history');
    if (days !== 30) p.set('days', String(days));
    if (status) p.set('status', status);
    for (const [k, v] of Object.entries(overrides)) {
      if (v === undefined) p.delete(k);
      else p.set(k, v);
    }
    return `/letters?${p.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-gray-700">Status:</span>
        {(['all', 'queued', 'printed', 'mailed'] as const).map((s) => {
          const active = (s === 'all' && !status) || s === status;
          const href = buildHref({ status: s === 'all' ? undefined : s });
          return (
            <Link
              key={s}
              href={href}
              className={clsx(
                'rounded-full px-2.5 py-0.5 text-xs ring-1',
                active
                  ? 'bg-indigo-600 text-white ring-indigo-600'
                  : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50'
              )}
            >
              {s}
            </Link>
          );
        })}
        <span className="ml-4 text-gray-700">Range:</span>
        {[7, 30, 90].map((d) => (
          <Link
            key={d}
            href={buildHref({ days: String(d) })}
            className={clsx(
              'rounded-full px-2.5 py-0.5 text-xs ring-1',
              d === days
                ? 'bg-indigo-600 text-white ring-indigo-600'
                : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50'
            )}
          >
            {d}d
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Mail}
          heading="No letters in this range"
          subtext="Try widening the range or clearing the status filter."
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Lead</TH>
              <TH>Template</TH>
              <TH>Status</TH>
              <TH>Queued</TH>
              <TH>Sent</TH>
              <TH>Operator</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD>
                  <Link href={`/leads/${r.lead_id}`} className="text-gray-900 hover:underline">
                    {r.owner_name}
                  </Link>
                </TD>
                <TD className="text-gray-700">{r.template_name}</TD>
                <TD>
                  <Badge status={r.status} />
                </TD>
                <TD className="text-gray-500 text-xs">{formatDate(r.queued_at)}</TD>
                <TD className="text-gray-500 text-xs">{r.sent_at ? formatDate(r.sent_at) : '—'}</TD>
                <TD className="text-gray-700 text-xs">{r.operator_name ?? 'system'}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}

async function TemplatesSection() {
  let templates: LetterTemplate[] = [];
  let dbError: string | null = null;
  try {
    templates = await query<LetterTemplate>(
      `SELECT id, name, type, subject, body_html, cadence_day, is_active, created_at, updated_at
       FROM letter_templates
       WHERE is_active = TRUE
       ORDER BY cadence_day ASC`
    );
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load templates: {dbError}
      </div>
    );
  }

  return <TemplatesList initialTemplates={templates} />;
}
