'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/format';
import type { LetterTemplateType } from '@/types';

export type QueueRow = {
  id: string;
  lead_id: string;
  queued_at: string;
  template_id: string;
  template_name: string;
  template_type: LetterTemplateType;
  owner_name: string;
  confirmed_address: string | null;
};

export function PrintQueueClient({ rows }: { rows: QueueRow[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const router = useRouter();

  const allSelected = rows.length > 0 && selected.size === rows.length;
  const someSelected = selected.size > 0 && !allSelected;

  const todaysCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return rows.filter((r) => r.queued_at.slice(0, 10) === today).length;
  }, [rows]);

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

  async function generate() {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/letters/generate-batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ letterSendIds: Array.from(selected) }),
      });
      const data: {
        downloadUrl?: string;
        fileName?: string;
        count?: number;
        error?: string;
        leads?: { lead_id: string; owner_name: string }[];
      } = await res.json();

      if (!res.ok) {
        if (data.leads && data.leads.length > 0) {
          const names = data.leads.map((l) => l.owner_name).join(', ');
          toast(`${data.error}: ${names}`, 'error');
        } else {
          toast(data.error ?? 'Failed to generate batch', 'error');
        }
        return;
      }

      if (data.downloadUrl) {
        window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
      }
      toast(`Generated ${data.count} letter${data.count === 1 ? '' : 's'}`, 'success');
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
          <span className="font-semibold">{rows.length}</span> letter{rows.length === 1 ? '' : 's'} in queue
          {todaysCount > 0 && (
            <span className="text-gray-500"> · {todaysCount} queued today</span>
          )}
        </p>
        <Button onClick={() => void generate()} disabled={selected.size === 0} loading={busy}>
          Generate PDF Batch{selected.size > 0 ? ` (${selected.size})` : ''}
        </Button>
      </div>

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
            <TH>Address</TH>
            <TH>Template</TH>
            <TH>Queued</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => {
            const checked = selected.has(r.id);
            const missingAddress = !r.confirmed_address || r.confirmed_address.trim() === '';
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
                <TD className="text-gray-700 text-xs">
                  {missingAddress ? (
                    <span className="text-red-700">No confirmed address</span>
                  ) : (
                    r.confirmed_address
                  )}
                </TD>
                <TD className="text-gray-700">{r.template_name}</TD>
                <TD className="text-gray-500 text-xs">{formatDate(r.queued_at)}</TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
