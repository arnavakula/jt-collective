import clsx from 'clsx';
import { notFound, redirect } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { AdminActions } from '@/components/team/AdminActions';
import { ActivityFeed } from '@/components/team/ActivityFeed';
import { formatCurrency, formatDate, formatRelative } from '@/lib/format';

type UserRow = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: 'admin' | 'employee';
  status: 'active' | 'inactive';
  invited_by: string | null;
  last_login_at: string | null;
  created_at: string;
};

type Stats = {
  leadsEnriched: number;
  callsLogged: number;
  lettersGenerated: number;
  dollarValue: number;
  thisWeek: number;
  addedByName: string | null;
};

async function loadUser(id: string): Promise<UserRow | null> {
  const rows = await query<UserRow>(
    `SELECT id, first_name, last_name, email, role, status, invited_by, last_login_at, created_at
       FROM users WHERE id = $1 LIMIT 1`,
    [id]
  );
  return rows[0] ?? null;
}

async function loadStats(user: UserRow): Promise<Stats> {
  const [enrich, calls, letters, dollars, week, inviter] = await Promise.all([
    query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
         FROM audit_log
        WHERE user_id = $1 AND entity_type = 'leads' AND action = 'updated'`,
      [user.id]
    ),
    query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM calls WHERE answered_by = $1`,
      [user.id]
    ),
    query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM letter_sends WHERE operator_id = $1`,
      [user.id]
    ),
    query<{ s: string | null }>(
      `SELECT COALESCE(SUM(l.value), 0)::text AS s
         FROM leads l
         JOIN audit_log al ON al.entity_id = l.id AND al.entity_type = 'leads'
        WHERE al.user_id = $1`,
      [user.id]
    ),
    query<{ c: string }>(
      `SELECT COUNT(*)::text AS c
         FROM audit_log
        WHERE user_id = $1 AND timestamp >= NOW() - INTERVAL '7 days'`,
      [user.id]
    ),
    user.invited_by
      ? query<{ first_name: string; last_name: string }>(
          `SELECT first_name, last_name FROM users WHERE id = $1`,
          [user.invited_by]
        )
      : Promise.resolve([]),
  ]);

  return {
    leadsEnriched: parseInt(enrich[0]?.c ?? '0', 10),
    callsLogged: parseInt(calls[0]?.c ?? '0', 10),
    lettersGenerated: parseInt(letters[0]?.c ?? '0', 10),
    dollarValue: parseFloat(dollars[0]?.s ?? '0') || 0,
    thisWeek: parseInt(week[0]?.c ?? '0', 10),
    addedByName: inviter[0] ? `${inviter[0].first_name} ${inviter[0].last_name}` : null,
  };
}

export default async function TeamProfilePage({ params }: { params: { id: string } }) {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');
  if (session.role !== 'admin') redirect('/leads');

  let user: UserRow | null = null;
  let stats: Stats | null = null;
  let dbError: string | null = null;
  try {
    user = await loadUser(params.id);
    if (!user) notFound();
    stats = await loadStats(user);
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load profile: {dbError}
      </div>
    );
  }
  if (!user || !stats) return null;

  const fullName = `${user.first_name} ${user.last_name}`;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start gap-6">
          <Avatar firstName={user.first_name} lastName={user.last_name} size="lg" />
          <div className="flex-1 min-w-[260px]">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold text-gray-900">{fullName}</h1>
              <span
                className={clsx(
                  'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                  user.role === 'admin'
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'bg-gray-100 text-gray-700'
                )}
              >
                {user.role === 'admin' ? 'Admin' : 'Employee'}
              </span>
              <span
                className={clsx(
                  'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                  user.status === 'active'
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-gray-100 text-gray-700'
                )}
              >
                {user.status === 'active' ? 'Active' : 'Inactive'}
              </span>
            </div>
            <p className="mt-1 text-sm text-gray-600">{user.email}</p>
            <p className="mt-2 text-xs text-gray-500">
              {stats.addedByName ? `Added by ${stats.addedByName} on ` : 'Added on '}
              {formatDate(user.created_at)} · Last login {formatRelative(user.last_login_at)} ·{' '}
              {stats.thisWeek} action{stats.thisWeek === 1 ? '' : 's'} this week
            </p>
          </div>
          <AdminActions
            userId={user.id}
            userName={fullName}
            active={user.status === 'active'}
            isSelf={user.id === session.id}
          />
        </div>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <p className="text-xs text-gray-500">Leads enriched</p>
          <p className="mt-1 text-2xl font-semibold text-gray-900">{stats.leadsEnriched}</p>
        </Card>
        <Card>
          <p className="text-xs text-gray-500">Calls logged</p>
          <p className="mt-1 text-2xl font-semibold text-gray-900">{stats.callsLogged}</p>
        </Card>
        <Card>
          <p className="text-xs text-gray-500">Letters generated</p>
          <p className="mt-1 text-2xl font-semibold text-gray-900">{stats.lettersGenerated}</p>
        </Card>
        <Card>
          <p className="text-xs text-gray-500">Total value worked</p>
          <p className="mt-1 text-2xl font-semibold text-gray-900">
            {formatCurrency(stats.dollarValue)}
          </p>
        </Card>
      </div>

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Activity</h2>
        <ActivityFeed userId={user.id} />
      </Card>
    </div>
  );
}
