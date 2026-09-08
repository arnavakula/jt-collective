'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/format';

export type AwaitingRow = {
  id: string;
  lead_id: string;
  owner_name: string;
  template_name: string;
  sent_at: string | null;
};

/**
 * Lists letter sends that have been printed but not yet confirmed as mailed, and
 * lets an operator mark them mailed in bulk. Marking mailed is what starts the
 * follow-up cadence (Second/Final notices key off status='mailed'). Defaults to
 * everything selected, since the usual action is "the whole batch went out."
 */
export function AwaitingMailingClient({ rows }: { rows: AwaitingRow[] }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const router = useRouter();

  const allSelected = rows.length > 0 && selected.size === rows.length;
  const someSelected = selected.size > 0 && !allSelected;

  function toggle(id: string) {
    setSelected((curr) => {
      const next = new Set(curr);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(rows.map((r) => r.id)));
  }

  async function markMailed() {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/letters/mark-mailed', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ letterSendIds: Array.from(selected) }),
      });
      const data: { marked?: number; skipped?: number; error?: string } = await res.json();
      if (!res.ok) {
        toast(data.error ?? 'Failed to mark letters as mailed', 'error');
        return;
      }
      const n = data.marked ?? 0;
      const skipped = data.skipped ?? 0;
      const suffix = skipped > 0 ? ` (${skipped} already handled)` : '';
      toast(`Marked ${n} letter${n === 1 ? '' : 's'} as mailed${suffix}`, 'success');
      setSelected(new Set());
      router.refresh();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-700">
          <span className="font-semibold">{rows.length}</span> letter{rows.length === 1 ? '' : 's'} printed,
          awaiting mailing
        </p>
        <Button
          variant="secondary"
          onClick={() => void markMailed()}
          disabled={selected.size === 0}
          loading={busy}
        >
          Mark as mailed{selected.size > 0 ? ` (${selected.size})` : ''}
        </Button>
      </div>
      <p className="text-xs text-gray-500">
        Confirm these once the batch is in the mail. This starts the follow-up cadence — the Second
        and Final notices are scheduled from the date you mark them mailed.
      </p>

      <Table>
        <THead>
          <TR>
            <TH className="w-10">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected;
                }}
                onChange={toggleAll}
                aria-label="Select all"
              />
            </TH>
            <TH>Owner</TH>
            <TH>Template</TH>
            <TH>Printed</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => {
            const checked = selected.has(r.id);
            return (
              <TR key={r.id}>
                <TD>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(r.id)}
                    aria-label={`Select ${r.owner_name}`}
                  />
                </TD>
                <TD>
                  <Link href={`/leads/${r.lead_id}`} className="text-gray-900 hover:underline">
                    {r.owner_name}
                  </Link>
                </TD>
                <TD className="text-gray-700">{r.template_name}</TD>
                <TD className="text-gray-500 text-xs">
                  {r.sent_at ? formatDate(r.sent_at) : '—'}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
