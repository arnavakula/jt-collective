import clsx from 'clsx';
import type { LeadStatus } from '@/types';

const STATUS_COLORS: Record<string, string> = {
  scraped: 'bg-gray-100 text-gray-700',
  enriching: 'bg-blue-100 text-blue-700',
  ready: 'bg-indigo-100 text-indigo-700',
  mailed_1st: 'bg-yellow-100 text-yellow-800',
  mailed_2nd: 'bg-yellow-100 text-yellow-800',
  mailed_final: 'bg-yellow-200 text-yellow-900',
  responded: 'bg-orange-100 text-orange-700',
  signed: 'bg-purple-100 text-purple-700',
  claim_filed: 'bg-teal-100 text-teal-700',
  paid: 'bg-green-100 text-green-700',
  closed: 'bg-gray-100 text-gray-700',
  archived: 'bg-gray-100 text-gray-700',
  no_response: 'bg-gray-100 text-gray-700',
  deceased: 'bg-red-100 text-red-700',
  // letter_sends statuses
  queued: 'bg-gray-100 text-gray-700',
  printed: 'bg-blue-100 text-blue-700',
  mailed: 'bg-green-100 text-green-700',
};

const STATUS_LABELS: Record<string, string> = {
  scraped: 'Scraped',
  enriching: 'Enriching',
  ready: 'Ready',
  mailed_1st: '1st Notice',
  mailed_2nd: '2nd Notice',
  mailed_final: 'Final Notice',
  responded: 'Responded',
  signed: 'Signed',
  claim_filed: 'Claim Filed',
  paid: 'Paid',
  closed: 'Closed',
  archived: 'Archived',
  no_response: 'No Response',
  deceased: 'Deceased',
  // letter_sends statuses
  queued: 'Queued',
  printed: 'Printed',
  mailed: 'Mailed',
};

export function Badge({
  status,
  label,
  className,
}: {
  status?: LeadStatus | string;
  label?: string;
  className?: string;
}) {
  const colorKey = status ?? 'default';
  const color = STATUS_COLORS[colorKey] ?? 'bg-gray-100 text-gray-700';
  const text = label ?? (status ? STATUS_LABELS[status] ?? status : '');
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        color,
        className
      )}
    >
      {text}
    </span>
  );
}
