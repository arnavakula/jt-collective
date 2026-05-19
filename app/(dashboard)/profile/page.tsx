import { redirect } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { Card } from '@/components/ui/Card';
import { Avatar } from '@/components/ui/Avatar';
import { ProfileNameForm } from '@/components/team/ProfileNameForm';
import { ChangePasswordForm } from '@/components/team/ChangePasswordForm';

type Me = {
  first_name: string;
  last_name: string;
  email: string;
  role: 'admin' | 'employee';
};

export default async function ProfilePage() {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');

  let me: Me | null = null;
  let dbError: string | null = null;
  try {
    const rows = await query<Me>(
      `SELECT first_name, last_name, email, role FROM users WHERE id = $1`,
      [session.id]
    );
    me = rows[0] ?? null;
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
  if (!me) return null;

  return (
    <div className="space-y-6 max-w-3xl">
      <Card>
        <div className="flex items-center gap-4">
          <Avatar firstName={me.first_name} lastName={me.last_name} size="lg" />
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              {me.first_name} {me.last_name}
            </h1>
            <p className="text-sm text-gray-600">{me.email}</p>
            <p className="mt-1 text-xs text-gray-500 capitalize">{me.role}</p>
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="mb-4 text-sm font-semibold text-gray-900">Update name</h2>
        <ProfileNameForm initialFirstName={me.first_name} initialLastName={me.last_name} />
      </Card>

      <Card>
        <h2 className="mb-4 text-sm font-semibold text-gray-900">Change password</h2>
        <ChangePasswordForm />
      </Card>
    </div>
  );
}
