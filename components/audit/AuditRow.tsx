'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { Copy, ChevronDown, ChevronRight } from 'lucide-react';
import type { AuditLogEntry } from '@/types';

export type AuditRowData = AuditLogEntry & {
  user_name: string | null;
  user_role: string | null;
};

const ACTION_STYLES: Record<string, string> = {
  created: 'bg-emerald-100 text-emerald-800',
  updated: 'bg-blue-100 text-blue-800',
  deleted: 'bg-red-100 text-red-800',
  sent: 'bg-indigo-100 text-indigo-800',
  signed_uploaded: 'bg-purple-100 text-purple-800',
  login: 'bg-gray-100 text-gray-700',
  logout: 'bg-gray-100 text-gray-700',
  login_failed: 'bg-amber-100 text-amber-900',
  printed: 'bg-indigo-100 text-indigo-800',
  queued: 'bg-slate-100 text-slate-800',
  callback_completed: 'bg-emerald-100 text-emerald-800',
};

function actionClass(action: string): string {
  if (ACTION_STYLES[action]) return ACTION_STYLES[action]!;
  if (action.startsWith('cadence_')) return 'bg-cyan-100 text-cyan-800';
  return 'bg-gray-100 text-gray-700';
}

function formatTimestamp(ts: string): string {
  const d = new Date(ts);
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${date} at ${time}`;
}

function describeAction(entry: AuditRowData): string {
  const who = entry.user_name ?? 'System';
  switch (entry.entity_type) {
    case 'leads':
      if (entry.action === 'created') return `${who} added a new lead`;
      if (entry.action === 'updated') return `${who} updated a lead`;
      if (entry.action === 'status_advanced_by_letter') return `${who} advanced a lead via letter mailing`;
      if (entry.action === 'cadence_auto_archived') return `Lead auto-archived after final notice`;
      return `${who} ${entry.action} a lead`;
    case 'agreements':
      if (entry.action === 'created') return `${who} created a Recovery Agreement`;
      if (entry.action === 'signed_uploaded') return `${who} uploaded a signed agreement`;
      return `${who} ${entry.action} a Recovery Agreement`;
    case 'claims':
      if (entry.action === 'created') return `${who} filed a claim`;
      if (entry.action === 'updated') return `${who} updated a claim`;
      return `${who} ${entry.action} a claim`;
    case 'users':
      if (entry.action === 'created') return `${who} created a user account`;
      if (entry.action === 'invited') return `${who} invited a teammate`;
      return `${who} ${entry.action} a user account`;
    case 'calls':
      if (entry.action === 'created') return `${who} logged a call`;
      if (entry.action === 'callback_completed') return `${who} completed a callback`;
      return `${who} ${entry.action} a call`;
    case 'letter_sends':
      if (entry.action === 'printed') return `${who} printed a letter batch`;
      if (entry.action === 'queued') return `${who} queued a letter`;
      if (entry.action.startsWith('cadence_queued_'))
        return `Cadence engine queued ${entry.action.replace('cadence_queued_', '').replace('_', ' ')}`;
      return `${who} ${entry.action} a letter`;
    case 'letter_templates':
      return `${who} ${entry.action} a letter template`;
    case 'settings':
      return `${who} updated settings`;
    case 'documents':
      return `${who} ${entry.action} a document`;
    case 'auth':
      if (entry.action === 'login') return `${who} signed in`;
      if (entry.action === 'logout') return `${who} signed out`;
      if (entry.action === 'login_failed') return `Failed sign-in attempt`;
      return `${who} ${entry.action}`;
    default:
      return `${who} performed ${entry.action} on ${entry.entity_type}`;
  }
}

function diffKeys(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null
): { key: string; before: unknown; after: unknown; changed: boolean }[] {
  const keys = new Set<string>();
  if (before) for (const k of Object.keys(before)) keys.add(k);
  if (after) for (const k of Object.keys(after)) keys.add(k);
  const rows = Array.from(keys).map((key) => {
    const b = before?.[key];
    const a = after?.[key];
    const changed = JSON.stringify(b) !== JSON.stringify(a);
    return { key, before: b, after: a, changed };
  });
  return rows.filter((r) => r.changed);
}

function renderValue(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v.length > 80 ? `${v.slice(0, 80)}…` : v;
  return JSON.stringify(v);
}

export function AuditRow({ entry }: { entry: AuditRowData }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasDiff = entry.action === 'updated' && (entry.before_state || entry.after_state);
  const diff = hasDiff ? diffKeys(entry.before_state, entry.after_state) : [];

  async function copyId() {
    if (!entry.entity_id) return;
    try {
      await navigator.clipboard.writeText(entry.entity_id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  return (
    <>
      <tr className="border-b border-gray-100 hover:bg-gray-50">
        <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">
          {formatTimestamp(entry.timestamp)}
        </td>
        <td className="px-4 py-2 text-sm">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-gray-900">{entry.user_name ?? 'System'}</span>
            {entry.user_role && (
              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] uppercase text-gray-600">
                {entry.user_role}
              </span>
            )}
          </div>
        </td>
        <td className="px-4 py-2">
          <span className={clsx('rounded-full px-2 py-0.5 text-xs font-medium', actionClass(entry.action))}>
            {entry.action}
          </span>
        </td>
        <td className="px-4 py-2 text-xs text-gray-700">
          <span className="capitalize">{entry.entity_type.replace(/_/g, ' ')}</span>
          {entry.entity_id && (
            <button
              type="button"
              onClick={() => void copyId()}
              className="ml-1 inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[10px] text-gray-700 hover:bg-gray-200"
              title="Copy full UUID"
            >
              {entry.entity_id.slice(0, 8)}…
              <Copy className="h-3 w-3" />
              {copied && <span className="text-emerald-600">copied</span>}
            </button>
          )}
        </td>
        <td className="px-4 py-2 text-sm text-gray-800">
          <div className="flex items-center justify-between gap-2">
            <span>{describeAction(entry)}</span>
            {hasDiff && diff.length > 0 && (
              <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-indigo-600 hover:bg-indigo-50"
              >
                {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                {open ? 'Hide changes' : 'View Changes'}
              </button>
            )}
          </div>
        </td>
      </tr>
      {open && diff.length > 0 && (
        <tr className="bg-amber-50/30">
          <td colSpan={5} className="px-6 py-3">
            <div className="rounded-md ring-1 ring-amber-200 overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-amber-50">
                  <tr>
                    <th className="px-3 py-1.5 text-left font-medium text-gray-700 w-1/4">Field</th>
                    <th className="px-3 py-1.5 text-left font-medium text-gray-700 w-3/8">Before</th>
                    <th className="px-3 py-1.5 text-left font-medium text-gray-700 w-3/8">After</th>
                  </tr>
                </thead>
                <tbody>
                  {diff.map((d) => (
                    <tr key={d.key} className="border-t border-amber-100 bg-yellow-50/60">
                      <td className="px-3 py-1.5 font-mono text-gray-700">{d.key}</td>
                      <td className="px-3 py-1.5 text-gray-700">{renderValue(d.before)}</td>
                      <td className="px-3 py-1.5 text-gray-900 font-medium">{renderValue(d.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
