'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/format';
import type { CallLine } from '@/types';

export type CallbackRow = {
  id: string;
  lead_id: string | null;
  lead_owner_name: string | null;
  line: CallLine;
  call_at: string;
  notes: string | null;
  callback_due_at: string;
  answered_by_name: string | null;
};

type Priority = 'overdue' | 'today' | 'future';

function priorityOf(dueAt: string): Priority {
  const due = new Date(dueAt).getTime();
  const now = Date.now();
  if (due < now) return 'overdue';
  const today = new Date();
  const dueDate = new Date(dueAt);
  if (
    dueDate.getFullYear() === today.getFullYear() &&
    dueDate.getMonth() === today.getMonth() &&
    dueDate.getDate() === today.getDate()
  ) {
    return 'today';
  }
  return 'future';
}

function formatDueLabel(dueAt: string): string {
  const due = new Date(dueAt);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDay = new Date(due);
  dueDay.setHours(0, 0, 0, 0);
  const diffDays = Math.round((dueDay.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    const days = Math.abs(diffDays);
    return `Overdue by ${days} day${days === 1 ? '' : 's'}`;
  }
  if (diffDays === 0) return 'Today';
  return `In ${diffDays} day${diffDays === 1 ? '' : 's'}`;
}

const PRIORITY_DOT: Record<Priority, string> = {
  overdue: 'bg-red-500',
  today: 'bg-amber-500',
  future: 'bg-gray-300',
};

const PRIORITY_DUE_COLOR: Record<Priority, string> = {
  overdue: 'text-red-700',
  today: 'text-amber-700',
  future: 'text-gray-700',
};

export function CallbacksTable({ rows }: { rows: CallbackRow[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  function toggle(id: string) {
    setExpanded((curr) => {
      const next = new Set(curr);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function complete(id: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/calls/${id}/complete`, { method: 'POST' });
      if (!res.ok) {
        const data: { error?: string } = await res.json().catch(() => ({}));
        toast(data.error ?? 'Failed to mark complete', 'error');
        return;
      }
      toast('Callback marked complete', 'success');
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  const overdue = rows.filter((r) => priorityOf(r.callback_due_at) === 'overdue').length;
  const todayCount = rows.filter((r) => priorityOf(r.callback_due_at) === 'today').length;
  const upcoming = rows.filter((r) => priorityOf(r.callback_due_at) === 'future').length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="text-gray-600">Pending callbacks:</span>
        <span className={clsx('font-medium', overdue > 0 ? 'text-red-700' : 'text-gray-700')}>
          Overdue: {overdue}
        </span>
        <span className={clsx('font-medium', todayCount > 0 ? 'text-amber-700' : 'text-gray-700')}>
          Due Today: {todayCount}
        </span>
        <span className="font-medium text-gray-700">Upcoming: {upcoming}</span>
      </div>

      <Table>
        <THead>
          <TR>
            <TH className="w-6" />
            <TH>Lead</TH>
            <TH>Line</TH>
            <TH>Call date</TH>
            <TH>Notes</TH>
            <TH>Due</TH>
            <TH />
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => {
            const p = priorityOf(r.callback_due_at);
            const isOpen = expanded.has(r.id);
            const noteText = r.notes ?? '';
            const truncated = noteText.length > 100 ? `${noteText.slice(0, 100)}…` : noteText;
            return (
              <TR key={r.id}>
                <TD>
                  <span className={clsx('inline-block h-2.5 w-2.5 rounded-full', PRIORITY_DOT[p])} />
                </TD>
                <TD>
                  {r.lead_id ? (
                    <Link
                      href={`/leads/${r.lead_id}`}
                      className="text-gray-900 hover:underline"
                    >
                      {r.lead_owner_name ?? 'Unknown'}
                    </Link>
                  ) : (
                    <span className="text-gray-500 italic">Unknown</span>
                  )}
                </TD>
                <TD className="capitalize text-gray-700">{r.line}</TD>
                <TD className="text-gray-500 text-xs">{formatDate(r.call_at)}</TD>
                <TD className="text-gray-800 text-xs max-w-md">
                  {noteText ? (
                    <>
                      <span className="whitespace-pre-wrap">{isOpen ? noteText : truncated}</span>
                      {noteText.length > 100 && (
                        <button
                          type="button"
                          onClick={() => toggle(r.id)}
                          className="ml-1 text-indigo-600 hover:underline"
                        >
                          {isOpen ? 'Hide' : 'Show more'}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-gray-400">—</span>
                  )}
                </TD>
                <TD className={clsx('text-xs font-medium', PRIORITY_DUE_COLOR[p])}>
                  {formatDueLabel(r.callback_due_at)}
                </TD>
                <TD>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void complete(r.id)}
                    loading={busy === r.id}
                  >
                    Mark Complete
                  </Button>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
