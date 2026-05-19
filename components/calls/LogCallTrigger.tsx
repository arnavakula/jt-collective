'use client';

import { useCallback, useEffect, useState } from 'react';
import { Phone } from 'lucide-react';
import { LogCallModal, type LogCallPrefill } from './LogCallModal';

const OPEN_EVENT = 'jtcrm:log-call:open';

export function openLogCallModal(prefill?: LogCallPrefill) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<LogCallPrefill | undefined>(OPEN_EVENT, { detail: prefill }));
}

export function LogCallTrigger() {
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<LogCallPrefill | undefined>();

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<LogCallPrefill | undefined>).detail;
      setPrefill(detail);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, handler as EventListener);
    return () => window.removeEventListener(OPEN_EVENT, handler as EventListener);
  }, []);

  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPrefill(undefined);
          setOpen(true);
        }}
        aria-label="Log a call"
        className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-3 text-sm font-medium text-white shadow-lg ring-1 ring-indigo-500/40 hover:bg-indigo-500"
      >
        <Phone className="h-4 w-4" />
        Log call
      </button>
      <LogCallModal open={open} onClose={close} prefill={prefill} />
    </>
  );
}
