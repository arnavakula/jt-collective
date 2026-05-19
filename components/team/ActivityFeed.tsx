'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Mail, Phone, Edit3, LogIn, Search, Activity } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { formatRelative } from '@/lib/format';

type Entry = {
  id: string;
  timestamp: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
};

const CATEGORIES = [
  { key: 'all', label: 'All' },
  { key: 'enrichment', label: 'Enrichment' },
  { key: 'calls', label: 'Calls' },
  { key: 'letters', label: 'Letters' },
  { key: 'edits', label: 'Edits' },
  { key: 'logins', label: 'Logins' },
] as const;

function iconFor(entry: Entry) {
  if (entry.entity_type === 'calls') return Phone;
  if (entry.entity_type === 'letter_sends' || entry.entity_type === 'letter_templates') return Mail;
  if (entry.action === 'login' || entry.action === 'logout') return LogIn;
  if (entry.entity_type === 'leads' && entry.action === 'updated') return Search;
  if (entry.action === 'updated') return Edit3;
  return Activity;
}

function describe(entry: Entry): string {
  const verb = entry.action.replace(/_/g, ' ');
  const what = entry.entity_type.replace(/_/g, ' ');
  return `${verb} ${what}`;
}

export function ActivityFeed({ userId }: { userId: string }) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]['key']>('all');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);

  async function load(reset: boolean) {
    setLoading(true);
    const offset = reset ? 0 : entries.length;
    const params = new URLSearchParams({
      category,
      offset: String(offset),
    });
    const res = await fetch(`/api/team/${userId}/activity?${params}`);
    const data = (await res.json().catch(() => ({}))) as { entries?: Entry[]; hasMore?: boolean };
    setEntries(reset ? data.entries ?? [] : [...entries, ...(data.entries ?? [])]);
    setHasMore(!!data.hasMore);
    setLoading(false);
  }

  useEffect(() => {
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, userId]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            onClick={() => setCategory(c.key)}
            className={clsx(
              'rounded-full px-3 py-1 text-xs font-medium ring-1 transition',
              category === c.key
                ? 'bg-indigo-600 text-white ring-indigo-600'
                : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50'
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      <ul className="divide-y divide-gray-100 rounded-md ring-1 ring-gray-200 bg-white">
        {entries.length === 0 && !loading && (
          <li className="px-4 py-6 text-center text-sm text-gray-500">No activity yet.</li>
        )}
        {entries.map((entry) => {
          const Icon = iconFor(entry);
          return (
            <li key={entry.id} className="flex items-center gap-3 px-4 py-2 text-sm">
              <Icon className="h-4 w-4 text-gray-400" />
              <span className="flex-1 capitalize text-gray-800">{describe(entry)}</span>
              <time
                className="text-xs text-gray-500"
                title={new Date(entry.timestamp).toLocaleString()}
              >
                {formatRelative(entry.timestamp)}
              </time>
            </li>
          );
        })}
      </ul>

      {hasMore && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => load(false)} loading={loading}>
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}
