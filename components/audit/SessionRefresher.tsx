'use client';

import { useEffect } from 'react';

const INTERVAL_MS = 25 * 60 * 1000; // 25 minutes — 5 min before 30-min JWT expiry

export function SessionRefresher() {
  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      try {
        await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
      } catch {
        // best-effort; the next protected request will redirect if the session is gone
      }
    }
    const id = setInterval(() => {
      if (!cancelled) void refresh();
    }, INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return null;
}
