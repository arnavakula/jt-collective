'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

export function ScrapeButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  async function trigger() {
    setLoading(true);
    try {
      const res = await fetch('/api/scraper/trigger', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast(data.error ?? 'Could not start scrape', 'error');
        return;
      }
      toast('Scrape run started', 'success');
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button variant="secondary" onClick={trigger} loading={loading}>
      <RefreshCw className="h-4 w-4" />
      Run scraper
    </Button>
  );
}
