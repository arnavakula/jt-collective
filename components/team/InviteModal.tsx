'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

type Method = 'email_link' | 'set_now';

export function InviteModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [method, setMethod] = useState<Method>('email_link');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setFirstName('');
    setLastName('');
    setEmail('');
    setMethod('email_link');
    setPassword('');
    setError(null);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/team/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName,
          lastName,
          email,
          method,
          password: method === 'set_now' ? password : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not create invite');
        return;
      }
      toast(
        method === 'email_link'
          ? `Invite sent to ${email}`
          : `Account created for ${firstName} ${lastName}`,
        'success'
      );
      reset();
      onClose();
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Invite Employee">
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="First name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            required
          />
          <Input
            label="Last name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            required
          />
        </div>
        <Input
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-gray-700">Password setup</legend>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="method"
              checked={method === 'email_link'}
              onChange={() => setMethod('email_link')}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium text-gray-900">Send invite link</span>
              <span className="block text-xs text-gray-500">
                Employee receives an email link that expires in 48 hours.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="method"
              checked={method === 'set_now'}
              onChange={() => setMethod('set_now')}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium text-gray-900">Set password now</span>
              <span className="block text-xs text-gray-500">
                You enter a temporary password; the employee must change it on first login.
              </span>
            </span>
          </label>
        </fieldset>

        {method === 'set_now' && (
          <Input
            label="Temporary password"
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={12}
            hint="At least 12 characters."
            required
          />
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            Send invite
          </Button>
        </div>
      </form>
    </Modal>
  );
}
