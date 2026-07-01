'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import {
  LayoutDashboard,
  Users,
  Search,
  Mail,
  Phone,
  UserCog,
  Settings as SettingsIcon,
  ClipboardList,
  UserCircle,
  Upload,
  LogOut,
  type LucideIcon,
} from 'lucide-react';
import { useSession } from '@/lib/session-context';
import { Avatar } from '@/components/ui/Avatar';

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  adminOnly?: boolean;
};

const NAV: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, adminOnly: true },
  { label: 'Leads', href: '/leads', icon: Users },
  { label: 'Enrichment', href: '/enrichment', icon: Search },
  { label: 'Import / IDI', href: '/import', icon: Upload, adminOnly: true },
  { label: 'Letters', href: '/letters', icon: Mail },
  { label: 'Calls', href: '/calls', icon: Phone },
  { label: 'Team', href: '/team', icon: UserCog, adminOnly: true },
  { label: 'Settings', href: '/settings', icon: SettingsIcon, adminOnly: true },
  { label: 'Audit Log', href: '/audit', icon: ClipboardList, adminOnly: true },
];

export function Sidebar() {
  const pathname = usePathname();
  const { user, logout } = useSession();
  if (!user) return null;

  const items = NAV.filter((n) => !n.adminOnly || user.role === 'admin');

  const [firstName, ...rest] = user.name.split(' ');
  const lastName = rest.join(' ') || '';

  return (
    <aside className="fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center gap-2 px-5 pt-6 pb-8">
        <span className="text-lg font-semibold">JT Collective</span>
        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300 ring-1 ring-indigo-500/40">
          CRM
        </span>
      </div>

      <nav className="flex-1 px-3 space-y-1">
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + '/');
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition',
                active
                  ? 'bg-indigo-600/20 text-white ring-1 ring-indigo-500/40'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 px-3 py-3">
        <Link
          href="/profile"
          className={clsx(
            'mb-2 flex items-center gap-3 rounded-md px-3 py-2 text-sm transition',
            pathname === '/profile'
              ? 'bg-indigo-600/20 text-white ring-1 ring-indigo-500/40'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          )}
        >
          <UserCircle className="h-4 w-4" />
          Profile
        </Link>
        <Link
          href="/profile"
          className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-slate-800"
        >
          <Avatar firstName={firstName ?? ''} lastName={lastName} size="md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{user.name}</p>
            <span
              className={clsx(
                'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium',
                user.role === 'admin'
                  ? 'bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40'
                  : 'bg-slate-700 text-slate-300'
              )}
            >
              {user.role === 'admin' ? 'Admin' : 'Employee'}
            </span>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => {
            void logout();
          }}
          className="mt-2 flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
