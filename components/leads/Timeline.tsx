import clsx from 'clsx';
import { formatDate } from '@/lib/format';
import type { LetterSend, LetterTemplate, LeadStatus } from '@/types';

type Props = {
  status: LeadStatus;
  sends: (LetterSend & { template_type: LetterTemplate['type'] })[];
};

type Step = {
  label: string;
  detail: string;
  state: 'done' | 'current' | 'pending';
};

export function Timeline({ status, sends }: Props) {
  function sendFor(type: LetterTemplate['type']) {
    return sends.find((s) => s.template_type === type);
  }

  const first = sendFor('first_notice');
  const second = sendFor('second_notice');
  const final = sendFor('final_notice');

  const steps: Step[] = [
    {
      label: 'Day 0 — First Notice',
      detail: first
        ? `${first.status === 'mailed' ? 'Mailed' : first.status === 'printed' ? 'Printed' : 'Queued'} ${
            first.sent_at ? formatDate(first.sent_at) : ''
          }`
        : 'Not queued',
      state: first ? (first.status === 'mailed' ? 'done' : 'current') : 'pending',
    },
    {
      label: 'Day 14 — Second Notice',
      detail: second
        ? `${second.status === 'mailed' ? 'Mailed' : second.status === 'printed' ? 'Printed' : 'Queued'} ${
            second.sent_at ? formatDate(second.sent_at) : ''
          }`
        : 'Not queued',
      state: second ? (second.status === 'mailed' ? 'done' : 'current') : 'pending',
    },
    {
      label: 'Day 28 — Final Notice',
      detail: final
        ? `${final.status === 'mailed' ? 'Mailed' : final.status === 'printed' ? 'Printed' : 'Queued'} ${
            final.sent_at ? formatDate(final.sent_at) : ''
          }`
        : 'Not queued',
      state: final ? (final.status === 'mailed' ? 'done' : 'current') : 'pending',
    },
    {
      label: 'Day 42 — Auto-archive',
      detail: status === 'no_response' ? 'Archived (no response)' : 'Pending',
      state: status === 'no_response' ? 'done' : 'pending',
    },
  ];

  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={i} className="flex items-start gap-3">
          <span
            className={clsx(
              'mt-1 h-3 w-3 rounded-full',
              s.state === 'done' && 'bg-emerald-500',
              s.state === 'current' && 'bg-indigo-500 ring-2 ring-indigo-200',
              s.state === 'pending' && 'bg-white ring-2 ring-gray-300'
            )}
          />
          <div>
            <p className="text-sm font-medium text-gray-900">{s.label}</p>
            <p className="text-xs text-gray-500">{s.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
