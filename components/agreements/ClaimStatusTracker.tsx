import clsx from 'clsx';
import type { ClaimStatus } from '@/types';

const STEPS: { key: ClaimStatus; label: string }[] = [
  { key: 'preparing', label: 'Preparing' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'under_review', label: 'Under review' },
  { key: 'approved', label: 'Approved' },
  { key: 'paid', label: 'Paid' },
];

function indexOf(status: ClaimStatus): number {
  const idx = STEPS.findIndex((s) => s.key === status);
  if (idx >= 0) return idx;
  if (status === 'additional_docs_requested') return 2; // bucket with under_review
  if (status === 'denied' || status === 'closed') return STEPS.length - 1;
  return 0;
}

export function ClaimStatusTracker({ status }: { status: ClaimStatus }) {
  const currentIdx = indexOf(status);
  const isTerminalNegative = status === 'denied' || status === 'closed';

  return (
    <div>
      <ol className="flex items-center">
        {STEPS.map((step, i) => {
          const reached = i <= currentIdx && !isTerminalNegative;
          const isCurrent = i === currentIdx;
          return (
            <li key={step.key} className="flex-1 flex items-center">
              <div className="flex items-center gap-2">
                <span
                  className={clsx(
                    'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ring-1',
                    reached
                      ? isCurrent
                        ? 'bg-indigo-600 text-white ring-indigo-600'
                        : 'bg-indigo-100 text-indigo-700 ring-indigo-200'
                      : 'bg-white text-gray-400 ring-gray-300'
                  )}
                >
                  {i + 1}
                </span>
                <span
                  className={clsx(
                    'text-xs',
                    isCurrent
                      ? 'font-semibold text-gray-900'
                      : reached
                        ? 'text-gray-700'
                        : 'text-gray-400'
                  )}
                >
                  {step.label}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div
                  className={clsx(
                    'flex-1 mx-2 h-px',
                    i < currentIdx ? 'bg-indigo-300' : 'bg-gray-200'
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
      {isTerminalNegative && (
        <p className="mt-2 text-xs font-medium text-red-700">
          Claim {status === 'denied' ? 'was denied' : 'closed'}.
        </p>
      )}
    </div>
  );
}
