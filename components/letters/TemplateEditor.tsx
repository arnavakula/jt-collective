'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { findBannedMatch, COMPLIANCE_REJECT_MESSAGE } from '@/lib/letters/compliance';
import type { LetterTemplate } from '@/types';

const MERGE_FIELDS = [
  '{Owner Name}',
  '{Confirmed Mailing Address}',
  '{Property Type}',
  '{Reported By}',
] as const;

export function TemplateEditor({
  template,
  onClose,
  onSaved,
}: {
  template: LetterTemplate;
  onClose: () => void;
  onSaved: (t: LetterTemplate) => void;
}) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.body_html);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== template.body_html) {
      editorRef.current.innerHTML = template.body_html;
    }
  }, [template.body_html]);

  function insertField(field: string) {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !el.contains(selection.anchorNode)) {
      el.innerHTML = `${el.innerHTML}${field}`;
    } else {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(field));
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    setBody(el.innerHTML);
  }

  async function save() {
    setError(null);
    const html = editorRef.current?.innerHTML ?? body;
    const match = findBannedMatch(html);
    if (match) {
      setError(COMPLIANCE_REJECT_MESSAGE);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/letters/templates/${template.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body_html: html, subject }),
      });
      const data: { template?: LetterTemplate; error?: string } = await res.json();
      if (!res.ok || !data.template) {
        setError(data.error ?? 'Failed to save');
        return;
      }
      toast('Template saved', 'success');
      onSaved(data.template);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Edit — ${template.name}`}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Subject</label>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="block w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Body</label>
          <div className="rounded-md ring-1 ring-gray-300">
            <div className="flex flex-wrap items-center gap-1 border-b border-gray-200 bg-gray-50 px-2 py-1.5">
              <span className="text-[10px] uppercase tracking-wide text-gray-500 mr-2">
                Insert
              </span>
              {MERGE_FIELDS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => insertField(f)}
                  className="rounded bg-white px-2 py-0.5 text-xs ring-1 ring-gray-300 hover:bg-gray-100"
                >
                  {f}
                </button>
              ))}
            </div>
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={(e) => setBody((e.target as HTMLDivElement).innerHTML)}
              className="min-h-[220px] max-h-[420px] overflow-y-auto px-3 py-2 text-sm focus:outline-none"
            />
          </div>
          <p className="mt-1 text-[11px] text-gray-500">
            Letters may not include fee amounts, percentages, or contract language. Compliance check
            runs on save.
          </p>
        </div>

        {error && (
          <div className="rounded-md bg-red-50 ring-1 ring-red-200 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}
