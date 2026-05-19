import clsx from 'clsx';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import type { Lead, Agreement } from '@/types';

type Props = {
  lead: Lead;
  agreement: Agreement | null;
};

export function ComplianceBanner({ lead, agreement }: Props) {
  const issues: string[] = [];

  if (!lead.confirmed_address) issues.push('No confirmed mailing address');
  if (lead.deceased) issues.push('Lead is marked deceased — heir workflow pending');
  if (agreement && parseFloat(agreement.fee_percent) > 30) {
    issues.push('Recovery Agreement fee exceeds 30% (FL 717.135(2)(j))');
  }

  if (issues.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-md bg-emerald-50 ring-1 ring-emerald-200 px-3 py-2 text-sm text-emerald-900">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        All compliance checks passed
      </div>
    );
  }

  return (
    <div
      className={clsx(
        'rounded-md ring-1 px-3 py-2 text-sm',
        'bg-red-50 ring-red-200 text-red-900'
      )}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
        <ul className="space-y-1">
          {issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
