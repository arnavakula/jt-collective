import Link from 'next/link';
import clsx from 'clsx';
import { redirect } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { Avatar } from '@/components/ui/Avatar';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { TeamHeader } from '@/components/team/TeamHeader';
import { formatRelative } from '@/lib/format';

type TeamRow = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: 'admin' | 'employee';
  status: 'active' | 'inactive';
  last_login_at: string | null;
};

export default async function TeamPage() {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');
  if (session.role !== 'admin') redirect('/leads');

  let users: TeamRow[] = [];
  let dbError: string | null = null;
  try {
    users = await query<TeamRow>(
      `SELECT id, first_name, last_name, email, role, status, last_login_at
         FROM users
        ORDER BY status DESC, created_at ASC`
    );
  } catch (err) {
    dbError = (err as Error).message;
  }

  return (
    <div className="space-y-6">
      <TeamHeader />

      {dbError ? (
        <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
          Could not load users: {dbError}
        </div>
      ) : (
        <Table>
          <THead>
            <TR>
              <TH></TH>
              <TH>Name</TH>
              <TH>Email</TH>
              <TH>Role</TH>
              <TH>Status</TH>
              <TH>Last login</TH>
              <TH></TH>
            </TR>
          </THead>
          <TBody>
            {users.map((u) => (
              <TR key={u.id} className={clsx(u.status === 'inactive' && 'opacity-60')}>
                <TD>
                  <Avatar firstName={u.first_name} lastName={u.last_name} size="sm" />
                </TD>
                <TD>
                  <Link href={`/team/${u.id}`} className="font-medium text-gray-900 hover:underline">
                    {u.first_name} {u.last_name}
                  </Link>
                </TD>
                <TD className="text-gray-600">{u.email}</TD>
                <TD>
                  <span
                    className={clsx(
                      'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                      u.role === 'admin'
                        ? 'bg-indigo-100 text-indigo-700'
                        : 'bg-gray-100 text-gray-700'
                    )}
                  >
                    {u.role === 'admin' ? 'Admin' : 'Employee'}
                  </span>
                </TD>
                <TD>
                  <span
                    className={clsx(
                      'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                      u.status === 'active'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-gray-100 text-gray-700'
                    )}
                  >
                    {u.status === 'active' ? 'Active' : 'Inactive'}
                  </span>
                </TD>
                <TD className="text-gray-500">{formatRelative(u.last_login_at)}</TD>
                <TD>
                  <Link href={`/team/${u.id}`} className="text-sm text-indigo-600 hover:underline">
                    View profile
                  </Link>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}
