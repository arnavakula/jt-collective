'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

type Props = {
  userId: string;
  userName: string;
  active: boolean;
  isSelf: boolean;
};

export function AdminActions({ userId, userName, active, isSelf }: Props) {
  const router = useRouter();
  const { toast } = useToast();

  const [confirm, setConfirm] = useState<null | 'reset' | 'deactivate' | 'reactivate'>(null);
  const [submitting, setSubmitting] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  async function call(path: string, onOk?: (data: Record<string, unknown>) => void) {
    setSubmitting(true);
    try {
      const res = await fetch(path, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        toast((data.error as string) ?? 'Action failed', 'error');
        return;
      }
      onOk?.(data);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => setConfirm('reset')}>
        Reset password
      </Button>
      {active ? (
        <Button variant="danger" onClick={() => setConfirm('deactivate')} disabled={isSelf}>
          Deactivate account
        </Button>
      ) : (
        <Button variant="secondary" onClick={() => setConfirm('reactivate')}>
          Reactivate account
        </Button>
      )}

      <Modal
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        title={`Reset password for ${userName}`}
      >
        <p className="text-sm text-gray-700">
          A new temporary password will be generated. The user will be required to change it on next
          login.
        </p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button
            loading={submitting}
            onClick={() =>
              call(`/api/team/${userId}/reset-password`, (data) => {
                setTempPassword((data.tempPassword as string) ?? null);
                setConfirm(null);
              })
            }
          >
            Reset password
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirm === 'deactivate'}
        onClose={() => setConfirm(null)}
        title={`Deactivate ${userName}`}
      >
        <p className="text-sm text-gray-700">
          They will no longer be able to log in. Their data and history are retained.
        </p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={submitting}
            onClick={() =>
              call(`/api/team/${userId}/deactivate`, () => {
                toast(`${userName} deactivated`, 'success');
                setConfirm(null);
              })
            }
          >
            Deactivate
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirm === 'reactivate'}
        onClose={() => setConfirm(null)}
        title={`Reactivate ${userName}`}
      >
        <p className="text-sm text-gray-700">They will be able to log in again immediately.</p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button
            loading={submitting}
            onClick={() =>
              call(`/api/team/${userId}/reactivate`, () => {
                toast(`${userName} reactivated`, 'success');
                setConfirm(null);
              })
            }
          >
            Reactivate
          </Button>
        </div>
      </Modal>

      <Modal
        open={tempPassword !== null}
        onClose={() => setTempPassword(null)}
        title="Temporary password"
      >
        <p className="text-sm text-amber-700 bg-amber-50 ring-1 ring-amber-200 rounded-md px-3 py-2">
          Share this securely. It won&apos;t be shown again.
        </p>
        <div className="mt-4 flex items-center gap-2">
          <code className="flex-1 rounded-md bg-gray-100 px-3 py-2 text-sm font-mono">
            {tempPassword}
          </code>
          <Button
            variant="secondary"
            onClick={() => {
              if (tempPassword) {
                void navigator.clipboard.writeText(tempPassword);
                toast('Copied to clipboard', 'success');
              }
            }}
          >
            Copy
          </Button>
        </div>
        <div className="mt-4 flex items-center justify-end">
          <Button onClick={() => setTempPassword(null)}>Done</Button>
        </div>
      </Modal>
    </div>
  );
}
