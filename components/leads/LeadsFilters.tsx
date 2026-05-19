'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Search } from 'lucide-react';

const STATUS_OPTIONS = [
  { value: 'scraped', label: 'Scraped' },
  { value: 'ready', label: 'Ready' },
  { value: 'mailed_1st', label: '1st Notice' },
  { value: 'mailed_2nd', label: '2nd Notice' },
  { value: 'mailed_final', label: 'Final Notice' },
  { value: 'responded', label: 'Responded' },
  { value: 'signed', label: 'Signed' },
  { value: 'claim_filed', label: 'Claim Filed' },
  { value: 'paid', label: 'Paid' },
  { value: 'no_response', label: 'No Response' },
  { value: 'archived', label: 'Archived' },
];

export function LeadsFilters() {
  const router = useRouter();
  const params = useSearchParams();
  const currentSearch = params.get('search') ?? '';
  const [searchInput, setSearchInput] = useState(currentSearch);
  const currentStatuses = new Set(params.getAll('status'));

  function updateParams(mutate: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params.toString());
    mutate(next);
    next.delete('page');
    router.push(`/leads?${next.toString()}`);
  }

  function toggleStatus(value: string) {
    updateParams((next) => {
      const existing = next.getAll('status');
      next.delete('status');
      if (existing.includes(value)) {
        existing.filter((s) => s !== value).forEach((s) => next.append('status', s));
      } else {
        existing.forEach((s) => next.append('status', s));
        next.append('status', value);
      }
    });
  }

  function onSubmitSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    updateParams((next) => {
      if (searchInput) next.set('search', searchInput);
      else next.delete('search');
    });
  }

  function clearAll() {
    router.push('/leads');
    setSearchInput('');
  }

  return (
    <div className="space-y-3">
      <form onSubmit={onSubmitSearch} className="flex items-center gap-2">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="search"
            placeholder="Search by owner name…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full rounded-md border border-gray-300 pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <button
          type="submit"
          className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Search
        </button>
        {(currentStatuses.size > 0 || currentSearch) && (
          <button
            type="button"
            onClick={clearAll}
            className="text-xs text-gray-500 hover:text-gray-800"
          >
            Clear all
          </button>
        )}
      </form>

      <div className="flex flex-wrap gap-1.5">
        {STATUS_OPTIONS.map((opt) => {
          const active = currentStatuses.has(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => toggleStatus(opt.value)}
              className={clsx(
                'rounded-full px-3 py-1 text-xs font-medium ring-1 transition',
                active
                  ? 'bg-indigo-600 text-white ring-indigo-600'
                  : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50'
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
