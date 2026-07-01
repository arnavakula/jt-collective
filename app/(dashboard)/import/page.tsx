import { redirect } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import { ImportClient } from '@/components/import/ImportClient';

export default async function ImportPage() {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');
  if (session.role !== 'admin') redirect('/leads');

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Import &amp; IDI verification</h1>
        <p className="text-sm text-gray-600">
          Bulk-load existing leads, send leads to IDI for verification, and import IDI&apos;s enriched
          results back into the pipeline.
        </p>
      </div>
      <ImportClient />
    </div>
  );
}
