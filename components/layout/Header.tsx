'use client';

import { usePathname } from 'next/navigation';
import { Bell } from 'lucide-react';

const TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/leads': 'Leads',
  '/enrichment': 'Enrichment',
  '/letters': 'Letters',
  '/calls': 'Calls',
  '/team': 'Team',
  '/audit': 'Audit Log',
  '/profile': 'Profile',
  '/settings': 'Settings',
};

function deriveTitle(pathname: string): string {
  const direct = TITLES[pathname];
  if (direct) return direct;
  for (const [prefix, label] of Object.entries(TITLES)) {
    if (pathname.startsWith(prefix + '/')) return label;
  }
  return '';
}

export function Header() {
  const pathname = usePathname();
  const title = deriveTitle(pathname);
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-gray-200 bg-white px-6">
      <h1 className="text-base font-semibold text-gray-900">{title}</h1>
      <div className="flex items-center gap-4">
        <span className="text-xs text-gray-500">{today}</span>
        <button
          type="button"
          className="rounded p-1.5 text-gray-500 hover:bg-gray-100"
          aria-label="Notifications"
        >
          <Bell className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
