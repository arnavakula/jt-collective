'use client';

import { Phone } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { openLogCallModal } from './LogCallTrigger';
import type { LogCallPrefill } from './LogCallModal';

export function LogCallButton({
  prefill,
  label = 'Log a call',
  variant = 'primary',
  size = 'md',
}: {
  prefill?: LogCallPrefill;
  label?: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <Button variant={variant} size={size} onClick={() => openLogCallModal(prefill)}>
      <Phone className="h-3.5 w-3.5" />
      {label}
    </Button>
  );
}
