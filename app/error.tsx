'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[app:error]', error);
  }, [error]);

  return (
    <html>
      <body className="bg-gray-50">
        <div className="min-h-screen flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-lg bg-white p-6 ring-1 ring-gray-200 shadow-sm space-y-4">
            <h1 className="text-lg font-semibold text-gray-900">Something went wrong</h1>
            <p className="text-sm text-gray-600">
              An unexpected error occurred. Try again, or reload the page if the problem persists.
            </p>
            {error.digest && (
              <p className="text-xs text-gray-400">Reference: {error.digest}</p>
            )}
            <button
              type="button"
              onClick={reset}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
