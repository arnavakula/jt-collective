'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

export function SignedAgreementUpload({ agreementId }: { agreementId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) {
      toast('Choose a scanned signed PDF first', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`/api/agreements/${agreementId}/upload-signed`, {
        method: 'POST',
        body: fd,
      });
      const data: { error?: string } = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error ?? 'Upload failed', 'error');
        return;
      }
      toast('Signed agreement uploaded', 'success');
      setFile(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <div>
        <label className="block text-xs font-medium text-gray-700 mb-1">
          Upload scanned signed PDF
        </label>
        <input
          type="file"
          accept="application/pdf,image/*"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block text-sm"
        />
      </div>
      <Button type="submit" loading={submitting} disabled={!file}>
        Upload signed
      </Button>
    </form>
  );
}
