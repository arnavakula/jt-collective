import { redirect } from 'next/navigation';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import { loadAllSettings, loadRepInfo, isRepInfoComplete } from '@/lib/settings';
import { Card } from '@/components/ui/Card';
import { SettingsForm } from '@/components/settings/SettingsForm';

export default async function SettingsPage() {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');
  if (session.role !== 'admin') redirect('/leads');

  let settings: Record<string, string> = {};
  let complete = false;
  let dbError: string | null = null;
  try {
    settings = await loadAllSettings();
    const rep = await loadRepInfo();
    complete = isRepInfoComplete(rep);
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load settings: {dbError}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-900">Settings</h1>
      </div>

      {complete ? (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 ring-1 ring-emerald-200 px-3 py-2 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Representative credentials are configured. Recovery Agreements can be generated.
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-md bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            Representative credentials are not fully configured. Recovery Agreements cannot be generated
            until every field below is filled in.
          </span>
        </div>
      )}

      <Card>
        <h2 className="text-sm font-semibold text-gray-900">Claimant&apos;s representative</h2>
        <p className="mt-1 text-xs text-gray-500">
          Required by FL 717.135(2). These values are embedded into every generated Recovery Agreement
          PDF.
        </p>
        <div className="mt-4">
          <SettingsForm initial={settings} />
        </div>
      </Card>
    </div>
  );
}
