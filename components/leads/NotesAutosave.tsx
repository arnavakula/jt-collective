'use client';

import { useEffect, useRef, useState } from 'react';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export function NotesAutosave({ leadId, initial }: { leadId: string; initial: string | null }) {
  const [value, setValue] = useState(initial ?? '');
  const [status, setStatus] = useState<SaveStatus>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function save(text: string) {
    setStatus('saving');
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: text }),
      });
      setStatus(res.ok ? 'saved' : 'error');
    } catch {
      setStatus('error');
    }
  }

  function onChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const next = e.target.value;
    setValue(next);
    setStatus('idle');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(next), 1000);
  }

  function onBlur() {
    if (timer.current) clearTimeout(timer.current);
    if (value !== (initial ?? '')) void save(value);
  }

  return (
    <div>
      <textarea
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        placeholder="Notes…"
        rows={4}
        className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
      />
      <div className="mt-1 text-xs text-gray-500 h-4">
        {status === 'saving' && 'Saving…'}
        {status === 'saved' && 'Saved'}
        {status === 'error' && <span className="text-red-600">Could not save</span>}
      </div>
    </div>
  );
}
