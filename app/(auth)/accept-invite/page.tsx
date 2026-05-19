'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function AcceptInviteForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token') ?? '';

  const [email, setEmail] = useState<string | null>(null);
  const [validating, setValidating] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (!token) {
        setValidationError('Missing invite token.');
        setValidating(false);
        return;
      }
      try {
        const res = await fetch(`/api/auth/accept-invite?token=${encodeURIComponent(token)}`);
        const data = (await res.json().catch(() => ({}))) as { email?: string; error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setValidationError(data.error ?? 'This invite link is no longer valid.');
        } else if (data.email) {
          setEmail(data.email);
        }
      } finally {
        if (!cancelled) setValidating(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    if (password.length < 12) {
      setFormError('Password must be at least 12 characters.');
      return;
    }
    if (password !== confirm) {
      setFormError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(data.error ?? 'Could not accept invite.');
        return;
      }
      router.replace('/login');
    } finally {
      setSubmitting(false);
    }
  }

  if (validating) return <p className="text-sm text-slate-300">Validating invite…</p>;

  if (validationError) {
    return (
      <>
        <h1 className="text-xl font-semibold text-white">Invite invalid</h1>
        <p className="mt-2 text-sm text-red-400">{validationError}</p>
      </>
    );
  }

  return (
    <>
      <h1 className="text-xl font-semibold text-white">Set your password</h1>
      {email && <p className="mt-1 text-sm text-slate-400">For {email}</p>}
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">New password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={12}
            required
            className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Confirm password</label>
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            minLength={12}
            required
            className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
        {formError && <p className="text-sm text-red-400">{formError}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 py-2 text-sm font-medium text-white transition"
        >
          {submitting ? 'Saving…' : 'Set password'}
        </button>
      </form>
    </>
  );
}

export default function AcceptInvitePage() {
  return (
    <div className="w-full max-w-sm rounded-xl bg-slate-800/90 shadow-2xl ring-1 ring-white/10 p-8">
      <Suspense fallback={<p className="text-sm text-slate-300">Loading…</p>}>
        <AcceptInviteForm />
      </Suspense>
    </div>
  );
}
