'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

type FetchSummary = {
  inserted: number;
  updated: number;
  skippedNoId: number;
  skippedNoOwner: number;
  skippedLowValue: number;
};

/**
 * Pulls the latest official data file from the configured source and imports it
 * (no manual upload). Backs the Leads-page action. If BULK_DATA_URL isn't set,
 * the API returns a clear error and this surfaces it as a toast.
 */
export function ScrapeButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  async function trigger() {
    setLoading(true);
    try {
      const res = await fetch('/api/leads/fetch-bulk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dryRun: false }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        summary?: FetchSummary;
        error?: string;
      };
      if (!res.ok) {
        toast(data.error ?? 'Could not fetch latest leads', 'error');
        return;
      }
      const s = data.summary;
      toast(
        s ? `Imported ${s.inserted} new, ${s.updated} updated` : 'Fetch complete',
        'success'
      );
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button variant="secondary" onClick={trigger} loading={loading}>
      <RefreshCw className="h-4 w-4" />
      Fetch latest leads
    </Button>
  );
}
