'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ExternalLink, ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/format';
import type { LeadConfidence } from '@/types';

type Outcome = 'ready' | 'skip' | 'deceased';

type LeadRow = {
  id: string;
  owner_name: string;
  property_type: string | null;
  reported_by: string | null;
  value: string | null;
  original_address: string | null;
  confidence: LeadConfidence | null;
};

function beenVerifiedUrl(name: string): string {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? '';
  const first = parts.slice(0, -1).join(' ');
  const params = new URLSearchParams();
  if (first) params.set('firstName', first);
  if (last) params.set('lastName', last);
  return `https://www.beenverified.com/app/optout/search?${params.toString()}`;
}

export function EnrichRow({ lead }: { lead: LeadRow }) {
  const router = useRouter();
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(false);

  const [address, setAddress] = useState(lead.original_address ?? '');
  const [phone, setPhone] = useState('');
  const [confidence, setConfidence] = useState<LeadConfidence>(lead.confidence ?? 'MID');
  const [outcome, setOutcome] = useState<Outcome>('ready');
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (outcome === 'ready') {
        body.confirmed_address = address || null;
        body.confirmed_phone = phone || null;
        body.confidence = confidence;
        body.status = 'ready';
      } else if (outcome === 'skip') {
        body.status = 'archived';
      } else if (outcome === 'deceased') {
        body.deceased = true;
        body.status = 'deceased';
      }
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast(data.error ?? 'Could not save', 'error');
        return;
      }
      toast(
        outcome === 'ready'
          ? 'Lead marked ready'
          : outcome === 'skip'
          ? 'Lead skipped'
          : 'Lead marked deceased',
        'success'
      );
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg ring-1 ring-gray-200 bg-white">
      <div className="grid grid-cols-12 items-center gap-2 px-4 py-3 text-sm">
        <button
          type="button"
          onClick={() => setExpanded((s) => !s)}
          className="col-span-1 text-gray-500 hover:text-gray-800"
          aria-label="Expand"
        >
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        <Link
          href={`/leads/${lead.id}`}
          className="col-span-3 font-medium text-gray-900 hover:underline"
        >
          {lead.owner_name}
        </Link>
        <span className="col-span-1 text-gray-700">{lead.property_type ?? '—'}</span>
        <span className="col-span-2 text-gray-700 truncate">{lead.reported_by ?? '—'}</span>
        <span className="col-span-1 text-right font-medium">{formatCurrency(lead.value)}</span>
        <span className="col-span-2 text-gray-600 truncate">{lead.original_address ?? '—'}</span>
        <div className="col-span-2 flex items-center justify-end gap-2">
          <a
            href={beenVerifiedUrl(lead.owner_name)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
          >
            Look up <ExternalLink className="h-3 w-3" />
          </a>
          <button
            type="button"
            onClick={() => setExpanded((s) => !s)}
            className="text-xs rounded-md ring-1 ring-gray-300 px-2 py-1 hover:bg-gray-50"
          >
            Enrich
          </button>
        </div>
      </div>

      {expanded && (
        <form
          onSubmit={onSubmit}
          className="border-t border-gray-200 px-4 py-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm"
        >
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Confirmed address
            </label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-2 py-1.5 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Confirmed phone
            </label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-2 py-1.5 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Confidence</label>
            <select
              value={confidence}
              onChange={(e) => setConfidence(e.target.value as LeadConfidence)}
              className="w-full rounded-md border border-gray-300 px-2 py-1.5 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="HIGH">HIGH</option>
              <option value="MID">MID</option>
              <option value="LOW">LOW</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Outcome</label>
            <div className="flex items-center gap-3">
              {(['ready', 'skip', 'deceased'] as Outcome[]).map((opt) => (
                <label key={opt} className="inline-flex items-center gap-1 text-sm capitalize">
                  <input
                    type="radio"
                    name={`outcome-${lead.id}`}
                    checked={outcome === opt}
                    onChange={() => setOutcome(opt)}
                  />
                  {opt === 'ready' ? 'Ready for outreach' : opt}
                </label>
              ))}
            </div>
          </div>
          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" loading={saving}>
              Save
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
