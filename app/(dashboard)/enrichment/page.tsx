import { redirect } from 'next/navigation';
import { Search } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { EnrichRow } from '@/components/enrichment/EnrichRow';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatCurrency } from '@/lib/format';

type WorklistRow = {
  id: string;
  owner_name: string;
  property_type: string | null;
  reported_by: string | null;
  value: string | null;
  original_address: string | null;
  confidence: 'HIGH' | 'MID' | 'LOW' | null;
};

export default async function EnrichmentPage() {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');

  let rows: WorklistRow[] = [];
  let totalValue = 0;
  let dbError: string | null = null;
  try {
    rows = await query<WorklistRow>(
      `SELECT id, owner_name, property_type, reported_by, value, original_address, confidence
         FROM leads
        WHERE status = 'scraped'
        ORDER BY value DESC NULLS LAST`
    );
    const sumRow = await query<{ s: string }>(
      `SELECT COALESCE(SUM(value), 0)::text AS s FROM leads WHERE status = 'scraped'`
    );
    totalValue = parseFloat(sumRow[0]?.s ?? '0') || 0;
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load enrichment queue: {dbError}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-lg font-semibold text-gray-900">Enrichment queue</h1>
          <p className="text-sm text-gray-600">
            <span className="font-semibold">{rows.length.toLocaleString()}</span> lead
            {rows.length === 1 ? '' : 's'} awaiting enrichment ·{' '}
            <span className="font-semibold">{formatCurrency(totalValue)}</span> potential value
          </p>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Search}
          heading="Nothing to enrich"
          subtext="When the scraper imports new leads, they'll appear here sorted by value."
        />
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-12 items-center gap-2 px-4 py-2 text-xs uppercase tracking-wide text-gray-500">
            <span className="col-span-1" />
            <span className="col-span-3">Owner</span>
            <span className="col-span-1">Type</span>
            <span className="col-span-2">Reported by</span>
            <span className="col-span-1 text-right">Value</span>
            <span className="col-span-2">Original address</span>
            <span className="col-span-2 text-right">Actions</span>
          </div>
          {rows.map((row) => (
            <EnrichRow key={row.id} lead={row} />
          ))}
        </div>
      )}
    </div>
  );
}
