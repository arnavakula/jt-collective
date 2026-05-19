'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session-context';
import type { CallDirection, CallLine } from '@/types';

type UserOption = { id: string; name: string; role: string };

type LeadOption = { id: string; owner_name: string; status: string };

export type LogCallPrefill = {
  leadId?: string;
  leadName?: string;
  /** When true, lead is locked (modal opened from a lead detail page). */
  leadLocked?: boolean;
};

const LINE_OPTIONS: { value: CallLine; label: string; hint: string }[] = [
  { value: 'jt', label: "JT's line", hint: '651-274-8583' },
  { value: 'turner', label: "Turner's line", hint: '774-262-9550' },
  { value: 'other', label: 'Other', hint: '' },
];

function nowLocalInputValue(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function tomorrowDateInputValue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function LogCallModal({
  open,
  onClose,
  prefill,
}: {
  open: boolean;
  onClose: () => void;
  prefill?: LogCallPrefill;
}) {
  const { user } = useSession();
  const { toast } = useToast();
  const router = useRouter();

  const [line, setLine] = useState<CallLine>('jt');
  const [direction, setDirection] = useState<CallDirection>('inbound');
  const [answeredBy, setAnsweredBy] = useState<string>(user?.id ?? '');
  const [callAt, setCallAt] = useState<string>(nowLocalInputValue());
  const [notes, setNotes] = useState<string>('');
  const [callbackRequired, setCallbackRequired] = useState(false);
  const [callbackDate, setCallbackDate] = useState<string>(tomorrowDateInputValue());

  const [leadId, setLeadId] = useState<string | null>(prefill?.leadId ?? null);
  const [leadLabel, setLeadLabel] = useState<string>(prefill?.leadName ?? '');
  const [leadSearch, setLeadSearch] = useState<string>(prefill?.leadName ?? '');
  const [leadResults, setLeadResults] = useState<LeadOption[]>([]);
  const [leadDropdownOpen, setLeadDropdownOpen] = useState(false);
  const [leadSearchBusy, setLeadSearchBusy] = useState(false);
  const leadAbortRef = useRef<AbortController | null>(null);

  const [users, setUsers] = useState<UserOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin';
  const leadLocked = Boolean(prefill?.leadLocked && prefill.leadId);

  // Reset state whenever the modal opens.
  useEffect(() => {
    if (!open) return;
    setLine('jt');
    setDirection('inbound');
    setAnsweredBy(user?.id ?? '');
    setCallAt(nowLocalInputValue());
    setNotes('');
    setCallbackRequired(false);
    setCallbackDate(tomorrowDateInputValue());
    setLeadId(prefill?.leadId ?? null);
    setLeadLabel(prefill?.leadName ?? '');
    setLeadSearch(prefill?.leadName ?? '');
    setLeadResults([]);
    setLeadDropdownOpen(false);
    setError(null);
  }, [open, user?.id, prefill?.leadId, prefill?.leadName]);

  // Load user list (for admins) when modal opens.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/users');
        if (!res.ok) return;
        const data: { users: UserOption[] } = await res.json();
        if (!cancelled) setUsers(data.users);
      } catch {
        // non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Lead typeahead — debounced.
  useEffect(() => {
    if (!open || leadLocked) return;
    if (leadSearch.trim().length < 2) {
      setLeadResults([]);
      return;
    }
    const handle = setTimeout(async () => {
      leadAbortRef.current?.abort();
      const ctrl = new AbortController();
      leadAbortRef.current = ctrl;
      setLeadSearchBusy(true);
      try {
        const res = await fetch(
          `/api/leads?search=${encodeURIComponent(leadSearch)}&page=1`,
          { signal: ctrl.signal }
        );
        if (!res.ok) return;
        const data: { rows: { id: string; owner_name: string; status: string }[] } = await res.json();
        setLeadResults(data.rows.slice(0, 10));
        setLeadDropdownOpen(true);
      } catch {
        // ignore aborted / network
      } finally {
        setLeadSearchBusy(false);
      }
    }, 220);
    return () => clearTimeout(handle);
  }, [leadSearch, open, leadLocked]);

  const userOptions = useMemo(() => {
    if (isAdmin) return users;
    if (user) return [{ id: user.id, name: user.name, role: user.role }];
    return [];
  }, [users, isAdmin, user]);

  const notesValid = notes.trim().length >= 10;
  const canSubmit = notesValid && !!answeredBy && !!line && !submitting;

  function selectLead(l: LeadOption) {
    setLeadId(l.id);
    setLeadLabel(l.owner_name);
    setLeadSearch(l.owner_name);
    setLeadDropdownOpen(false);
  }

  function clearLead() {
    setLeadId(null);
    setLeadLabel('');
    setLeadSearch('');
    setLeadResults([]);
  }

  async function submit() {
    setError(null);
    if (!notesValid) {
      setError('Notes must be at least 10 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        line,
        answered_by: answeredBy,
        call_direction: direction,
        call_at: new Date(callAt).toISOString(),
        notes: notes.trim(),
        lead_id: leadId,
        callback_required: callbackRequired,
      };
      if (callbackRequired) {
        // Use end-of-day for the supplied date so the time is in the future.
        const dueAt = new Date(`${callbackDate}T17:00:00`);
        payload.callback_due_at = dueAt.toISOString();
      }
      const res = await fetch('/api/calls', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to log call');
        return;
      }
      const msg = callbackRequired
        ? `Call logged with callback due ${callbackDate}`
        : 'Call logged';
      toast(msg, 'success');
      onClose();
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Log a call">
      <div className="space-y-4">
        <fieldset>
          <legend className="text-xs font-medium text-gray-700 mb-1">Which line was called?</legend>
          <div className="flex flex-col gap-1">
            {LINE_OPTIONS.map((opt) => (
              <label key={opt.value} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="line"
                  value={opt.value}
                  checked={line === opt.value}
                  onChange={() => setLine(opt.value)}
                />
                <span className="text-gray-900">{opt.label}</span>
                {opt.hint && <span className="text-xs text-gray-500">{opt.hint}</span>}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-xs font-medium text-gray-700 mb-1">Direction</legend>
          <div className="flex gap-4 text-sm">
            {(['inbound', 'outbound'] as const).map((d) => (
              <label key={d} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="direction"
                  value={d}
                  checked={direction === d}
                  onChange={() => setDirection(d)}
                />
                <span className="capitalize text-gray-900">{d}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Answered by</label>
          <select
            value={answeredBy}
            onChange={(e) => setAnsweredBy(e.target.value)}
            disabled={!isAdmin}
            className="block w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:bg-gray-50"
          >
            {userOptions.length === 0 && user && (
              <option value={user.id}>{user.name}</option>
            )}
            {userOptions.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.role === 'admin' ? ' (admin)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Date / time</label>
          <input
            type="datetime-local"
            value={callAt}
            onChange={(e) => setCallAt(e.target.value)}
            className="block w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div className="relative">
          <label className="block text-xs font-medium text-gray-700 mb-1">
            Link to a lead {leadLocked && <span className="text-gray-400">(locked)</span>}
          </label>
          {leadLocked ? (
            <div className="flex items-center justify-between rounded-md bg-gray-50 px-3 py-1.5 text-sm text-gray-800 ring-1 ring-gray-200">
              <span>{leadLabel || '—'}</span>
              <span className="text-xs text-gray-500">Pre-filled from lead detail</span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={leadSearch}
                  placeholder="Type an owner name…"
                  onChange={(e) => {
                    setLeadSearch(e.target.value);
                    if (leadId) {
                      setLeadId(null);
                      setLeadLabel('');
                    }
                  }}
                  onFocus={() => {
                    if (leadResults.length > 0) setLeadDropdownOpen(true);
                  }}
                  className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
                {leadId && (
                  <button
                    type="button"
                    onClick={clearLead}
                    className="text-xs text-gray-500 hover:text-gray-800"
                  >
                    Clear
                  </button>
                )}
              </div>
              {leadDropdownOpen && leadResults.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto rounded-md bg-white ring-1 ring-gray-200 shadow-lg text-sm">
                  {leadResults.map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => selectLead(l)}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-indigo-50"
                      >
                        <span className="text-gray-900">{l.owner_name}</span>
                        <span className="text-xs text-gray-500">{l.status}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-[11px] text-gray-500">
                Optional. {leadSearchBusy ? 'Searching…' : 'Some calls cannot be matched to a lead.'}
              </p>
            </>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Notes</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            className="block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            placeholder="What did the caller say?"
          />
          <p className="mt-1 text-[11px] text-gray-500">
            {notes.trim().length} / 10 minimum characters
          </p>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={callbackRequired}
              onChange={(e) => setCallbackRequired(e.target.checked)}
            />
            <span className="text-gray-900">Callback required?</span>
          </label>
          {callbackRequired && (
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Callback due date
              </label>
              <input
                type="date"
                value={callbackDate}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setCallbackDate(e.target.value)}
                className="block w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-md bg-red-50 ring-1 ring-red-200 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={submitting} disabled={!canSubmit}>
            Log call
          </Button>
        </div>
      </div>
    </Modal>
  );
}
