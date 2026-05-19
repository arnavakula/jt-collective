'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import clsx from 'clsx';

type Filter = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
};

const FILTERS: Filter[] = [
  {
    key: 'line',
    label: 'Line',
    options: [
      { value: '', label: 'All' },
      { value: 'jt', label: 'JT' },
      { value: 'turner', label: 'Turner' },
      { value: 'other', label: 'Other' },
    ],
  },
  {
    key: 'direction',
    label: 'Direction',
    options: [
      { value: '', label: 'All' },
      { value: 'inbound', label: 'Inbound' },
      { value: 'outbound', label: 'Outbound' },
    ],
  },
  {
    key: 'has_callback',
    label: 'Callback',
    options: [
      { value: '', label: 'All' },
      { value: 'true', label: 'Yes' },
      { value: 'false', label: 'No' },
    ],
  },
  {
    key: 'days',
    label: 'Range',
    options: [
      { value: '7', label: '7d' },
      { value: '30', label: '30d' },
      { value: '90', label: '90d' },
      { value: '365', label: '1y' },
    ],
  },
];

export function AllCallsFilters() {
  const params = useSearchParams();

  function hrefFor(key: string, value: string): string {
    const next = new URLSearchParams(params?.toString() ?? '');
    next.set('view', 'all');
    if (value) next.set(key, value);
    else next.delete(key);
    return `/calls?${next.toString()}`;
  }

  return (
    <div className="flex flex-wrap items-end gap-4 text-sm">
      {FILTERS.map((f) => {
        const current = params?.get(f.key) ?? (f.key === 'days' ? '30' : '');
        return (
          <div key={f.key} className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-wide text-gray-500">{f.label}</span>
            <div className="flex gap-1">
              {f.options.map((opt) => {
                const active = opt.value === current;
                return (
                  <Link
                    key={opt.value || 'all'}
                    href={hrefFor(f.key, opt.value)}
                    className={clsx(
                      'rounded-full px-2.5 py-0.5 text-xs ring-1',
                      active
                        ? 'bg-indigo-600 text-white ring-indigo-600'
                        : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50'
                    )}
                  >
                    {opt.label}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
