'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import clsx from 'clsx';

type Tab = { key: string; label: string };

export function Tabs({ leadId, tabs }: { leadId: string; tabs: Tab[] }) {
  const params = useSearchParams();
  const active = params.get('tab') ?? tabs[0]?.key;
  return (
    <div className="border-b border-gray-200">
      <nav className="-mb-px flex gap-6">
        {tabs.map((t) => {
          const isActive = t.key === active;
          return (
            <Link
              key={t.key}
              href={`/leads/${leadId}?tab=${t.key}`}
              className={clsx(
                'border-b-2 px-1 pb-2 text-sm font-medium transition',
                isActive
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-900'
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
