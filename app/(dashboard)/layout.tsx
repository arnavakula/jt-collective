import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import { SessionProvider } from '@/lib/session-context';
import { ToastProvider } from '@/components/ui/Toast';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { LogCallTrigger } from '@/components/calls/LogCallTrigger';
import { SessionRefresher } from '@/components/audit/SessionRefresher';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');

  return (
    <SessionProvider initialUser={session}>
      <ToastProvider>
        <div className="min-h-screen bg-gray-50">
          <Sidebar />
          <div className="pl-60">
            <Header />
            <main className="px-6 py-6">{children}</main>
          </div>
          <LogCallTrigger />
          <SessionRefresher />
        </div>
      </ToastProvider>
    </SessionProvider>
  );
}
