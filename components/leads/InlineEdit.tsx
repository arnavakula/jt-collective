'use client';

import { useState, useRef, useEffect } from 'react';
import { Pencil, Check, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';

type Option = { value: string; label: string };

type Props = {
  leadId: string;
  field: string;
  value: string | null;
  type?: 'text' | 'select';
  options?: Option[];
  placeholder?: string;
  className?: string;
};

export function InlineEdit({
  leadId,
  field,
  value,
  type = 'text',
  options,
  placeholder = '—',
  className,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: draft === '' ? null : draft }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast(data.error ?? 'Could not save', 'error');
        return;
      }
      setEditing(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    const display = value ?? placeholder;
    const empty = !value;
    return (
      <div className={`group inline-flex items-center gap-2 ${className ?? ''}`}>
        <span className={empty ? 'text-gray-400' : 'text-gray-900'}>{display}</span>
        <button
          type="button"
          onClick={() => {
            setDraft(value ?? '');
            setEditing(true);
          }}
          className="opacity-0 group-hover:opacity-100 transition rounded p-1 hover:bg-gray-100"
          aria-label="Edit"
        >
          <Pencil className="h-3 w-3 text-gray-500" />
        </button>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-1">
      {type === 'select' ? (
        <select
          ref={(el) => {
            inputRef.current = el;
          }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="rounded-md border border-gray-300 px-2 py-1 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        >
          <option value="">—</option>
          {options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          ref={(el) => {
            inputRef.current = el;
          }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save();
            if (e.key === 'Escape') setEditing(false);
          }}
          className="rounded-md border border-gray-300 px-2 py-1 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      )}
      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="rounded p-1 hover:bg-emerald-100 disabled:opacity-50"
        aria-label="Save"
      >
        <Check className="h-3 w-3 text-emerald-600" />
      </button>
      <button
        type="button"
        onClick={() => setEditing(false)}
        className="rounded p-1 hover:bg-gray-100"
        aria-label="Cancel"
      >
        <X className="h-3 w-3 text-gray-600" />
      </button>
    </div>
  );
}
