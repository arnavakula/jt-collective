'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { REP_LICENSE_TYPES } from '@/lib/settings-shared';

const LICENSE_LABELS: Record<string, string> = {
  PI_CLASS_C: 'PI Class C (Private Investigator)',
  FL_CPA: 'Florida CPA',
  FL_BAR: 'Florida Bar (Attorney)',
};

export function SettingsForm({
  initial,
}: {
  initial: Record<string, string>;
}) {
  const [values, setValues] = useState({
    REP_NAME: initial.REP_NAME ?? '',
    REP_ADDRESS: initial.REP_ADDRESS ?? '',
    REP_EMAIL: initial.REP_EMAIL ?? '',
    REP_PHONE: initial.REP_PHONE ?? '',
    REP_LICENSE_NUMBER: initial.REP_LICENSE_NUMBER ?? '',
    REP_LICENSE_TYPE: initial.REP_LICENSE_TYPE ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const router = useRouter();

  function update<K extends keyof typeof values>(key: K, value: string) {
    setValues((curr) => ({ ...curr, [key]: value }));
  }

  async function submit() {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(values),
      });
      const data: { error?: string } = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to save');
        return;
      }
      toast('Settings saved', 'success');
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl space-y-4">
      <Input
        label="Representative name"
        value={values.REP_NAME}
        onChange={(e) => update('REP_NAME', e.target.value)}
        placeholder="e.g. JT Lallak"
      />
      <Input
        label="Mailing address"
        value={values.REP_ADDRESS}
        onChange={(e) => update('REP_ADDRESS', e.target.value)}
        placeholder="Street, City, State ZIP"
      />
      <Input
        label="Email"
        type="email"
        value={values.REP_EMAIL}
        onChange={(e) => update('REP_EMAIL', e.target.value)}
      />
      <Input
        label="Phone"
        value={values.REP_PHONE}
        onChange={(e) => update('REP_PHONE', e.target.value)}
      />
      <Input
        label="License number"
        value={values.REP_LICENSE_NUMBER}
        onChange={(e) => update('REP_LICENSE_NUMBER', e.target.value)}
      />
      <Select
        label="License type"
        value={values.REP_LICENSE_TYPE}
        onChange={(e) => update('REP_LICENSE_TYPE', e.target.value)}
      >
        <option value="">— Select —</option>
        {REP_LICENSE_TYPES.map((t) => (
          <option key={t} value={t}>
            {LICENSE_LABELS[t] ?? t}
          </option>
        ))}
      </Select>

      {error && (
        <div className="rounded-md bg-red-50 ring-1 ring-red-200 px-3 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button onClick={() => void submit()} loading={saving}>
          Save settings
        </Button>
      </div>
    </div>
  );
}
