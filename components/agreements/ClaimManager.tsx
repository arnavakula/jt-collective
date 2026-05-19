'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { ClaimStatusTracker } from './ClaimStatusTracker';
import { formatCurrency, formatDate } from '@/lib/format';
import type { Claim, ClaimStatus } from '@/types';

const STATE_STATUS_URL =
  'https://www.fltreasurehunt.gov/ControlServlet?ActionForm=ClaimChkStatusExternal&Action=DIRECT';

const STATUS_OPTIONS: { value: ClaimStatus; label: string }[] = [
  { value: 'preparing', label: 'Preparing' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_review', label: 'Under review' },
  { value: 'additional_docs_requested', label: 'Additional docs requested' },
  { value: 'approved', label: 'Approved' },
  { value: 'paid', label: 'Paid' },
  { value: 'denied', label: 'Denied' },
  { value: 'closed', label: 'Closed' },
];

export function ClaimManager({
  agreementId,
  claim,
}: {
  agreementId: string;
  claim: Claim | null;
}) {
  if (!claim) return <CreateClaim agreementId={agreementId} />;
  return <ManageClaim claim={claim} />;
}

function CreateClaim({ agreementId }: { agreementId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [stateClaimNumber, setStateClaimNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/claims', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          agreement_id: agreementId,
          state_claim_number: stateClaimNumber || undefined,
        }),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to create claim');
        return;
      }
      toast('Claim created — lead moved to claim_filed', 'success');
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-700">
        Agreement is signed. Record the claim filing to advance this lead to{' '}
        <span className="font-medium">claim_filed</span>.
      </p>
      <Input
        label="State claim number (optional — assigned after filing)"
        value={stateClaimNumber}
        onChange={(e) => setStateClaimNumber(e.target.value)}
      />
      {error && (
        <div className="rounded-md bg-red-50 ring-1 ring-red-200 px-3 py-2 text-xs text-red-800">
          {error}
        </div>
      )}
      <div className="flex justify-end">
        <Button onClick={() => void submit()} loading={submitting}>
          Record claim
        </Button>
      </div>
    </div>
  );
}

function ManageClaim({ claim }: { claim: Claim }) {
  const router = useRouter();
  const { toast } = useToast();
  const [status, setStatus] = useState<ClaimStatus>(claim.status);
  const [stateClaimNumber, setStateClaimNumber] = useState(claim.state_claim_number ?? '');
  const [statusNotes, setStatusNotes] = useState(claim.status_notes ?? '');
  const [payoutAmount, setPayoutAmount] = useState<string>(
    claim.payout_amount ? String(parseFloat(claim.payout_amount).toFixed(2)) : ''
  );
  const [payoutDate, setPayoutDate] = useState(claim.payout_date ? claim.payout_date.slice(0, 10) : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        status,
        state_claim_number: stateClaimNumber,
        status_notes: statusNotes,
      };
      if (payoutAmount) payload.payout_amount = parseFloat(payoutAmount);
      if (payoutDate) payload.payout_date = payoutDate;

      const res = await fetch(`/api/claims/${claim.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to update');
        return;
      }
      toast('Claim updated', 'success');
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <ClaimStatusTracker status={status} />

      <div className="flex flex-wrap items-center gap-4 text-xs">
        <span className="text-gray-500">
          Submitted {claim.submitted_at ? formatDate(claim.submitted_at) : '—'}
        </span>
        {claim.payout_amount && (
          <span className="text-gray-500">
            · Paid {formatCurrency(claim.payout_amount)}
            {claim.payout_date ? ` on ${formatDate(claim.payout_date)}` : ''}
          </span>
        )}
        <Link
          href={STATE_STATUS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto text-indigo-600 hover:underline"
        >
          Check State Status →
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select
          label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as ClaimStatus)}
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        <Input
          label="State claim number"
          value={stateClaimNumber}
          onChange={(e) => setStateClaimNumber(e.target.value)}
        />
        <Input
          label="Payout amount"
          type="number"
          step="0.01"
          min="0"
          value={payoutAmount}
          onChange={(e) => setPayoutAmount(e.target.value)}
        />
        <Input
          label="Payout date"
          type="date"
          value={payoutDate}
          onChange={(e) => setPayoutDate(e.target.value)}
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-700 mb-1">Status notes</label>
        <textarea
          value={statusNotes}
          onChange={(e) => setStatusNotes(e.target.value)}
          rows={3}
          className="block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
        />
      </div>

      {error && (
        <div className="rounded-md bg-red-50 ring-1 ring-red-200 px-3 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="flex justify-end">
        <Button onClick={() => void save()} loading={submitting}>
          Save changes
        </Button>
      </div>
    </div>
  );
}
