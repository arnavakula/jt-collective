import { redirect } from 'next/navigation';
import Link from 'next/link';
import { Mail, Phone, Users, DollarSign } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { Card } from '@/components/ui/Card';
import { formatCurrency, formatRelative } from '@/lib/format';

type StatRow = { count: string };
type CallbackRow = { overdue: string; due_today: string };
type FunnelRow = { status: string; count: string };
type ActivityRow = {
  id: string;
  timestamp: string;
  action: string;
  entity_type: string;
  user_name: string | null;
};

const FUNNEL_STAGES = [
  { key: 'Scraped', statuses: ['scraped'] },
  { key: 'Enriched', statuses: ['ready', 'enriching'] },
  { key: 'Mailed', statuses: ['mailed_1st', 'mailed_2nd', 'mailed_final'] },
  { key: 'Responded', statuses: ['responded'] },
  { key: 'Signed', statuses: ['signed'] },
  { key: 'Recovered', statuses: ['paid'] },
];

async function fetchStats() {
  const [pipelineRows, activeRows, lettersRows, callbacksRows, funnelRows, activityRows] =
    await Promise.all([
      query<{ pipeline_value: string }>(
        `SELECT COALESCE(SUM(value), 0)::text AS pipeline_value
           FROM leads
          WHERE status NOT IN ('closed','archived','no_response','deceased')`
      ),
      query<StatRow>(
        `SELECT COUNT(*)::text AS count
           FROM leads
          WHERE status NOT IN ('closed','archived','no_response','deceased')`
      ),
      query<StatRow>(
        `SELECT COUNT(*)::text AS count
           FROM letter_sends
          WHERE status = 'queued' AND DATE(queued_at) = CURRENT_DATE`
      ),
      query<CallbackRow>(
        `SELECT
            COUNT(*) FILTER (WHERE callback_due_at < NOW())::text AS overdue,
            COUNT(*) FILTER (WHERE DATE(callback_due_at) = CURRENT_DATE)::text AS due_today
           FROM calls
          WHERE callback_required = TRUE AND callback_completed = FALSE`
      ),
      query<FunnelRow>(
        `SELECT status, COUNT(*)::text AS count
           FROM leads
          WHERE created_at >= NOW() - INTERVAL '30 days'
          GROUP BY status`
      ),
      query<ActivityRow>(
        `SELECT al.id, al.timestamp, al.action, al.entity_type,
                (u.first_name || ' ' || u.last_name) AS user_name
           FROM audit_log al
           LEFT JOIN users u ON u.id = al.user_id
          ORDER BY al.timestamp DESC
          LIMIT 20`
      ),
    ]);

  return {
    pipelineValue: parseFloat(pipelineRows[0]?.pipeline_value ?? '0'),
    activeLeads: parseInt(activeRows[0]?.count ?? '0', 10),
    lettersDue: parseInt(lettersRows[0]?.count ?? '0', 10),
    overdue: parseInt(callbacksRows[0]?.overdue ?? '0', 10),
    dueToday: parseInt(callbacksRows[0]?.due_today ?? '0', 10),
    funnel: funnelRows,
    activity: activityRows,
  };
}

function funnelCounts(rows: FunnelRow[]): { label: string; count: number }[] {
  const map = new Map<string, number>();
  for (const r of rows) map.set(r.status, parseInt(r.count, 10));
  return FUNNEL_STAGES.map((s) => ({
    label: s.key,
    count: s.statuses.reduce((acc, st) => acc + (map.get(st) ?? 0), 0),
  }));
}

function describeActivity(row: ActivityRow): string {
  const who = row.user_name ?? 'System';
  return `${who} ${row.action.replace(/_/g, ' ')} ${row.entity_type.replace(/_/g, ' ')}`;
}

export default async function AdminDashboardPage() {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');
  if (session.role !== 'admin') redirect('/leads');

  let stats: Awaited<ReturnType<typeof fetchStats>> | null = null;
  let dbError: string | null = null;
  try {
    stats = await fetchStats();
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load dashboard stats: {dbError}
      </div>
    );
  }
  if (!stats) return null;

  const funnel = funnelCounts(stats.funnel);
  const funnelMax = Math.max(1, ...funnel.map((f) => f.count));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={<DollarSign className="h-4 w-4 text-indigo-600" />}
          label="Pipeline Value"
          value={formatCurrency(stats.pipelineValue)}
        />
        <StatCard
          icon={<Users className="h-4 w-4 text-indigo-600" />}
          label="Active Leads"
          value={stats.activeLeads.toLocaleString()}
        />
        <StatCard
          icon={<Mail className="h-4 w-4 text-indigo-600" />}
          label="Letters Due Today"
          value={stats.lettersDue.toLocaleString()}
          href="/letters"
        />
        <StatCard
          icon={<Phone className="h-4 w-4 text-indigo-600" />}
          label="Pending Callbacks"
          value={`${stats.overdue + stats.dueToday}`}
          subValue={
            stats.overdue > 0 ? (
              <span className="text-red-600">{stats.overdue} overdue</span>
            ) : (
              <span className="text-gray-500">{stats.dueToday} due today</span>
            )
          }
          href="/calls"
        />
      </div>

      <Card>
        <h2 className="text-sm font-semibold text-gray-900">Conversion funnel — last 30 days</h2>
        <div className="mt-4 space-y-2">
          {funnel.map((stage) => (
            <div key={stage.label} className="flex items-center gap-3">
              <span className="w-24 text-xs text-gray-600">{stage.label}</span>
              <div className="flex-1 h-6 bg-gray-100 rounded">
                <div
                  className="h-6 rounded bg-indigo-500"
                  style={{ width: `${(stage.count / funnelMax) * 100}%` }}
                />
              </div>
              <span className="w-10 text-right text-xs text-gray-700">{stage.count}</span>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <h2 className="text-sm font-semibold text-gray-900">Recent activity</h2>
          {stats.activity.length === 0 ? (
            <p className="mt-3 text-sm text-gray-500">No activity yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {stats.activity.map((row) => (
                <li key={row.id} className="flex items-center justify-between text-sm">
                  <span className="text-gray-800">{describeActivity(row)}</span>
                  <span className="text-xs text-gray-500">{formatRelative(row.timestamp)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="text-sm font-semibold text-gray-900">Today&apos;s worklist</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li className="flex items-center justify-between">
              <Link href="/enrichment" className="text-indigo-600 hover:underline">
                Enrichment queue
              </Link>
            </li>
            <li className="flex items-center justify-between">
              <Link href="/letters" className="text-indigo-600 hover:underline">
                Print queue
              </Link>
              <span className="text-xs text-gray-500">{stats.lettersDue}</span>
            </li>
            <li className="flex items-center justify-between">
              <Link href="/calls" className="text-indigo-600 hover:underline">
                Overdue callbacks
              </Link>
              <span className={stats.overdue > 0 ? 'text-xs text-red-600' : 'text-xs text-gray-500'}>
                {stats.overdue}
              </span>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  subValue,
  href,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  subValue?: React.ReactNode;
  href?: string;
}) {
  const body = (
    <Card className="h-full">
      <div className="flex items-center gap-2 text-xs text-gray-500">
        {icon}
        <span>{label}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold text-gray-900">{value}</p>
      {subValue && <p className="mt-1 text-xs">{subValue}</p>}
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
