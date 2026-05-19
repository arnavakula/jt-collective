import clsx from 'clsx';
import type { ReactNode } from 'react';

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx('rounded-lg bg-white shadow-sm ring-1 ring-gray-200 p-4', className)}>
      {children}
    </div>
  );
}
