import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function EmptyState({
  icon: Icon,
  heading,
  subtext,
  action,
}: {
  icon?: LucideIcon;
  heading: string;
  subtext?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
      {Icon && <Icon className="h-8 w-8 text-gray-400" />}
      <p className="mt-3 text-sm font-medium text-gray-900">{heading}</p>
      {subtext && <p className="mt-1 text-sm text-gray-500">{subtext}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
