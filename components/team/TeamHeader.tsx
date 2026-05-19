'use client';

import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { InviteModal } from './InviteModal';

export function TeamHeader() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center justify-between">
      <h1 className="text-lg font-semibold text-gray-900">Team</h1>
      <Button onClick={() => setOpen(true)}>
        <UserPlus className="h-4 w-4" />
        Invite Employee
      </Button>
      <InviteModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
