'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';

export function DeceasedToggle({
  leadId,
  initial,
}: {
  leadId: string;
  initial: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [checked, setChecked] = useState(initial);
  const [saving, setSaving] = useState(false);

  async function onToggle() {
    const next = !checked;
    setChecked(next);
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deceased: next, status: next ? 'deceased' : undefined }),
      });
      if (!res.ok) {
        setChecked(!next);
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        toast(data.error ?? 'Could not save', 'error');
        return;
      }
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={saving}
        onChange={onToggle}
        className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
      />
      Deceased
    </label>
  );
}
