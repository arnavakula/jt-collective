'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { formatDate } from '@/lib/format';
import { TemplateEditor } from './TemplateEditor';
import type { LetterTemplate } from '@/types';

const TYPE_LABEL: Record<string, string> = {
  first_notice: 'Day 0',
  second_notice: 'Day 14',
  final_notice: 'Day 28',
};

export function TemplatesList({ initialTemplates }: { initialTemplates: LetterTemplate[] }) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [editing, setEditing] = useState<LetterTemplate | null>(null);

  function onSaved(updated: LetterTemplate) {
    setTemplates((curr) => curr.map((t) => (t.id === updated.id ? updated : t)));
    setEditing(null);
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {templates.map((t) => (
          <div
            key={t.id}
            className="rounded-lg bg-white p-4 ring-1 ring-gray-200 shadow-sm flex flex-col"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm font-semibold text-gray-900">{t.name}</p>
                <p className="text-xs text-gray-500">{TYPE_LABEL[t.type] ?? `Day ${t.cadence_day}`}</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-gray-500">
              Last edited {formatDate(t.updated_at)}
            </p>
            <div className="mt-4">
              <Button size="sm" variant="secondary" onClick={() => setEditing(t)}>
                Edit
              </Button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <TemplateEditor
          template={editing}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}
