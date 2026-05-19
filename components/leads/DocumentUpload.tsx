'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';

const DOC_TYPES = [
  { value: 'government_id', label: 'Government ID' },
  { value: 'proof_of_address', label: 'Proof of address' },
  { value: 'signed_agreement', label: 'Signed agreement' },
  { value: 'death_certificate', label: 'Death certificate' },
  { value: 'probate_document', label: 'Probate document' },
  { value: 'other', label: 'Other' },
];

export function DocumentUpload({ leadId }: { leadId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState(DOC_TYPES[0]!.value);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) {
      toast('Choose a file first', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('doc_type', docType);
      const res = await fetch(`/api/leads/${leadId}/documents`, { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast(data.error ?? 'Upload failed', 'error');
        return;
      }
      toast('Document uploaded', 'success');
      setOpen(false);
      setFile(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>Upload document</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Upload document">
        <form onSubmit={onSubmit} className="space-y-4">
          <Select
            label="Document type"
            value={docType}
            onChange={(e) => setDocType(e.target.value)}
          >
            {DOC_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">File</label>
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm"
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} type="button">
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Upload
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
