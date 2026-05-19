'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/format';
import type { Lead } from '@/types';
import type { RepresentativeInfo } from '@/lib/settings-shared';

type Props = {
  lead: Lead;
  rep: RepresentativeInfo;
  repComplete: boolean;
};

const LICENSE_LABELS: Record<string, string> = {
  PI_CLASS_C: 'PI Class C (Private Investigator)',
  FL_CPA: 'Florida CPA',
  FL_BAR: 'Florida Bar (Attorney)',
};

function maskSsnDisplay(digits: string): string {
  if (digits.length < 4) return '';
  return `•••-••-${digits.slice(-4)}`;
}

export function AgreementForm({ lead, rep, repComplete }: Props) {
  const router = useRouter();
  const { toast } = useToast();

  const [claimAmount, setClaimAmount] = useState<string>(
    lead.value ? String(parseFloat(lead.value).toFixed(2)) : '0.00'
  );
  const [feePercent, setFeePercent] = useState<string>('25');
  const [claimantName, setClaimantName] = useState<string>(lead.owner_name);
  const [ssnDigits, setSsnDigits] = useState<string>('');
  const [ssnFocused, setSsnFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const claimNum = parseFloat(claimAmount) || 0;
  const feeNum = parseFloat(feePercent) || 0;
  const feeAmount = useMemo(() => (claimNum * feeNum) / 100, [claimNum, feeNum]);
  const netAmount = useMemo(() => claimNum - feeAmount, [claimNum, feeAmount]);

  const feeOver = feeNum > 30;
  const feeAt30 = feeNum === 30;
  const feeAt29 = feeNum >= 29 && feeNum < 30;

  const ssnValid = ssnDigits.length === 9;
  const canSubmit =
    repComplete &&
    !feeOver &&
    claimNum > 0 &&
    feeNum >= 0 &&
    ssnValid &&
    claimantName.trim().length > 0 &&
    !submitting;

  function handleSsnChange(raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, 9);
    setSsnDigits(digits);
  }

  function ssnDisplayValue(): string {
    if (ssnFocused) return ssnDigits;
    return maskSsnDisplay(ssnDigits);
  }

  async function submit() {
    setError(null);
    if (!repComplete) {
      setError('Representative credentials are not configured. Visit Settings first.');
      return;
    }
    if (feeOver) {
      setError('Fee percent cannot exceed 30% (FL 717.135(2)(j)).');
      return;
    }
    if (!ssnValid) {
      setError('SSN / TIN must be 9 digits.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/agreements', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lead_id: lead.id,
          claim_amount: claimNum,
          fee_percent: feeNum,
          ssn_tin: ssnDigits,
          claimant_name: claimantName.trim(),
        }),
      });
      const data: { error?: string; downloadUrl?: string } = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to create agreement');
        return;
      }
      toast('Agreement created — PDF downloading', 'success');
      if (data.downloadUrl) {
        window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      }
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {!repComplete && (
        <div className="flex items-start gap-2 rounded-md bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            Representative credentials are not configured.{' '}
            <a href="/settings" className="underline">
              Fill them in on the Settings page
            </a>{' '}
            before generating a Recovery Agreement.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="Claim amount"
          type="number"
          step="0.01"
          min="0"
          value={claimAmount}
          onChange={(e) => setClaimAmount(e.target.value)}
          hint="Pre-filled from scraped value. Edit if the filed amount differs."
        />

        <div>
          <Input
            label="Fee percentage"
            type="number"
            step="0.5"
            min="0"
            max="30"
            value={feePercent}
            onChange={(e) => setFeePercent(e.target.value)}
            hint="Hard-capped at 30% by FL 717.135(2)(j)."
          />
          {feeAt29 && !feeAt30 && (
            <p className="mt-1 text-xs text-amber-700">
              You&apos;re close to the statutory maximum.
            </p>
          )}
          {feeAt30 && (
            <p className="mt-1 text-xs text-red-700">
              This is the maximum fee allowed under FL 717.135(2)(j).
            </p>
          )}
          {feeOver && (
            <p className="mt-1 text-xs text-red-700">
              Fee exceeds 30% and will be rejected by the state. Reduce before submitting.
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Calculated fee amount</label>
          <div className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200">
            {formatCurrency(feeAmount)}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">
            Net amount to claimant
          </label>
          <div className="rounded-md bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-900 ring-1 ring-indigo-200">
            {formatCurrency(netAmount)}
          </div>
        </div>
      </div>

      <Input
        label="Claimant name"
        value={claimantName}
        onChange={(e) => setClaimantName(e.target.value)}
      />

      <div>
        <label className="block text-xs font-medium text-gray-700 mb-1">Claimant SSN / TIN</label>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={ssnDisplayValue()}
          onChange={(e) => handleSsnChange(e.target.value)}
          onFocus={() => setSsnFocused(true)}
          onBlur={() => setSsnFocused(false)}
          placeholder="9 digits"
          className={clsx(
            'block w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2',
            ssnDigits.length === 9
              ? 'border-gray-300 focus:ring-indigo-500 focus:border-indigo-500'
              : 'border-gray-300 focus:ring-indigo-500 focus:border-indigo-500'
          )}
        />
        <p className="mt-1 text-xs text-gray-500">
          This information is encrypted at rest and required on the official FL-DFS form.
        </p>
      </div>

      <div className="rounded-md bg-gray-50 ring-1 ring-gray-200 p-3">
        <p className="text-xs uppercase tracking-wide text-gray-500">Claimant&apos;s representative</p>
        <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-y-1 text-sm">
          <RepField label="Name" value={rep.name} />
          <RepField label="Address" value={rep.address} />
          <RepField label="Email" value={rep.email} />
          <RepField label="Phone" value={rep.phone} />
          <RepField label="License #" value={rep.licenseNumber} />
          <RepField label="License type" value={LICENSE_LABELS[rep.licenseType] ?? rep.licenseType} />
        </dl>
      </div>

      {error && (
        <div className="rounded-md bg-red-50 ring-1 ring-red-200 px-3 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="flex justify-end">
        <Button onClick={() => void submit()} disabled={!canSubmit} loading={submitting}>
          Generate Agreement PDF
        </Button>
      </div>
    </div>
  );
}

function RepField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="text-gray-900">{value || <span className="text-red-600">— missing —</span>}</dd>
    </div>
  );
}
