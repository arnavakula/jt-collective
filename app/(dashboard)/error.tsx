'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/Button';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[dashboard:error]', error);
  }, [error]);

  return (
    <div className="rounded-lg bg-white p-6 ring-1 ring-gray-200 shadow-sm space-y-3">
      <h1 className="text-base font-semibold text-gray-900">Something went wrong</h1>
      <p className="text-sm text-gray-600">
        An unexpected error occurred while loading this page. The team has been notified.
      </p>
      {error.digest && <p className="text-xs text-gray-400">Reference: {error.digest}</p>}
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
