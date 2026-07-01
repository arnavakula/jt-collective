'use client';

import { useRef, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

type Summary = {
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  unmatched: { fl_property_id: string; owner_name: string | null; rowNumber: number }[];
  errors: { fl_property_id: string; rowNumber: number; message: string }[];
};

type ApiResult = {
  dryRun: boolean;
  sheetName: string;
  skippedRows: number;
  unmappedHeaders: string[];
  summary: Summary;
};

export function ImportClient() {
  return (
    <div className="space-y-6">
      <WorkbookCard />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <UploadCard
          title="1 · Import existing leads"
          description="Upload an .xlsx/.csv of leads you already have. Matched accounts are updated; new ones are created. Already-enriched rows land as Ready."
          endpoint="/api/leads/import"
          actionLabel="lead import"
        />
        <ExportCard />
        <UploadCard
          title="3 · Import IDI results"
          description="Upload the enriched file IDI returns. Rows are matched on Account Number; heir + confirmed address are written and leads advance to Ready. Unmatched rows are reported, never created."
          endpoint="/api/idi/import"
          actionLabel="IDI import"
        />
      </div>
    </div>
  );
}

type WorkbookResult = {
  dryRun: boolean;
  sheetsFound: string[];
  sheetsMissing: string[];
  leads: { total: number; created: number; updated: number; unchanged: number; unmatched: unknown[]; errors: unknown[] };
  batches: { batchesCreated: number; leadsLinked: number };
  letters: { total: number; inserted: number; skippedNoLead: number; skippedDuplicate: number; skippedBadRow: number; leadsAdvanced: number };
  calls: { total: number; inserted: number; linkedToLead: number; skippedDuplicate: number; skippedBadRow: number };
};

function WorkbookCard() {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<WorkbookResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(dryRun: boolean) {
    if (!file) {
      toast('Choose the operations workbook first', 'error');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('dryRun', String(dryRun));
      const res = await fetch('/api/import/workbook', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as WorkbookResult & { error?: string };
      if (!res.ok) {
        toast(data.error ?? 'Import failed', 'error');
        return;
      }
      setResult(data);
      if (!dryRun) {
        toast(
          `Migrated: ${data.leads.created} leads, ${data.letters.inserted} letters, ${data.calls.inserted} calls`,
          'success'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3 ring-2 ring-indigo-100">
      <div>
        <h2 className="text-sm font-semibold text-gray-900">Migrate operations workbook</h2>
        <p className="mt-1 text-xs text-gray-500">
          Upload the full multi-tab JT operations spreadsheet. Imports leads (LEADS- Research +
          APPROVED_IMPORT), letter history (LETTER_SEND_LOG), and calls (Call Log). Derived/empty
          tabs are ignored. Re-running is safe (idempotent). Always Preview first.
        </p>
      </div>

      <input
        type="file"
        accept=".xlsx,.xls"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setResult(null);
        }}
        className="block w-full text-xs text-gray-600 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-indigo-700 hover:file:bg-indigo-100"
      />

      <div className="flex gap-2">
        <Button size="sm" variant="secondary" loading={busy} onClick={() => send(true)}>
          Preview
        </Button>
        <Button size="sm" loading={busy} disabled={!result} onClick={() => send(false)}>
          Confirm migration
        </Button>
      </div>

      {result && (
        <div className="rounded-md bg-gray-50 ring-1 ring-gray-200 p-3 text-xs text-gray-700 space-y-2">
          <p className="font-medium text-gray-900">{result.dryRun ? 'Preview' : 'Migration complete'}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <p className="font-medium text-gray-800">Leads</p>
              <p>{result.leads.total} rows → {result.leads.created} new, {result.leads.updated} updated, {result.leads.unchanged} unchanged</p>
              <p className="text-gray-500">Batches: {result.batches.batchesCreated} created, {result.batches.leadsLinked} leads linked</p>
            </div>
            <div>
              <p className="font-medium text-gray-800">Letters</p>
              <p>{result.letters.total} rows → {result.letters.inserted} inserted, {result.letters.leadsAdvanced} leads advanced</p>
              <p className="text-gray-500">{result.letters.skippedNoLead} no-lead · {result.letters.skippedDuplicate} dup · {result.letters.skippedBadRow} bad</p>
            </div>
            <div>
              <p className="font-medium text-gray-800">Calls</p>
              <p>{result.calls.total} rows → {result.calls.inserted} inserted, {result.calls.linkedToLead} linked to a lead</p>
            </div>
            <div>
              <p className="font-medium text-gray-800">Sheets</p>
              <p className="text-gray-500">Found: {result.sheetsFound.join(', ') || '—'}</p>
              {result.sheetsMissing.length > 0 && (
                <p className="text-amber-700">Missing: {result.sheetsMissing.join(', ')}</p>
              )}
            </div>
          </div>
          {result.dryRun && <p className="text-gray-500">Review the numbers, then click Confirm migration.</p>}
        </div>
      )}
    </Card>
  );
}

function UploadCard({
  title,
  description,
  endpoint,
  actionLabel,
}: {
  title: string;
  description: string;
  endpoint: string;
  actionLabel: string;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(dryRun: boolean) {
    if (!file) {
      toast('Choose a file first', 'error');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('dryRun', String(dryRun));
      const res = await fetch(endpoint, { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as ApiResult & { error?: string };
      if (!res.ok) {
        toast(data.error ?? 'Upload failed', 'error');
        return;
      }
      setResult(data);
      if (!dryRun) {
        toast(
          `${actionLabel}: ${data.summary.created} created, ${data.summary.updated} updated`,
          'success'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        <p className="mt-1 text-xs text-gray-500">{description}</p>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setResult(null);
        }}
        className="block w-full text-xs text-gray-600 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-indigo-700 hover:file:bg-indigo-100"
      />

      <div className="flex gap-2">
        <Button size="sm" variant="secondary" loading={busy} onClick={() => send(true)}>
          Preview
        </Button>
        <Button
          size="sm"
          loading={busy}
          disabled={!result || result.summary.total === 0}
          onClick={() => send(false)}
        >
          Confirm import
        </Button>
      </div>

      {result && <SummaryView result={result} />}
    </Card>
  );
}

function ExportCard() {
  const { toast } = useToast();
  const [status, setStatus] = useState('scraped');
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const res = await fetch('/api/idi/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        toast(data.error ?? 'Export failed', 'error');
        return;
      }
      const count = res.headers.get('X-Export-Count') ?? '?';
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `idi-export-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(
        `Exported ${count} leads${status === 'scraped' ? ' (moved to Enriching)' : ''}`,
        'success'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-gray-900">2 · Export for IDI</h2>
        <p className="mt-1 text-xs text-gray-500">
          Download the IDI-format spreadsheet to drop into their Dropbox. Exporting Scraped leads
          moves them to Enriching (awaiting IDI).
        </p>
      </div>

      <label className="block text-xs font-medium text-gray-700">
        Leads to export
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        >
          <option value="scraped">Scraped (new, not yet sent)</option>
          <option value="enriching">Enriching (re-export)</option>
          <option value="ready">Ready (already verified)</option>
        </select>
      </label>

      <Button size="sm" loading={busy} onClick={download}>
        Download IDI export
      </Button>
    </Card>
  );
}

function SummaryView({ result }: { result: ApiResult }) {
  const s = result.summary;
  return (
    <div className="rounded-md bg-gray-50 ring-1 ring-gray-200 p-3 text-xs text-gray-700 space-y-2">
      <p className="font-medium text-gray-900">
        {result.dryRun ? 'Preview' : 'Done'} · sheet &ldquo;{result.sheetName}&rdquo;
      </p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
        <span>Rows: {s.total}</span>
        <span>Created: {s.created}</span>
        <span>Updated: {s.updated}</span>
        <span>Unchanged: {s.unchanged}</span>
        <span>Unmatched: {s.unmatched.length}</span>
        <span>Errors: {s.errors.length}</span>
      </div>
      {result.skippedRows > 0 && (
        <p className="text-gray-500">{result.skippedRows} row(s) skipped (no account number).</p>
      )}
      {result.unmappedHeaders.length > 0 && (
        <p className="text-amber-700">
          Unmapped columns: {result.unmappedHeaders.join(', ')}
        </p>
      )}
      {s.unmatched.length > 0 && (
        <details>
          <summary className="cursor-pointer text-gray-600">Unmatched accounts</summary>
          <ul className="mt-1 max-h-40 overflow-auto">
            {s.unmatched.slice(0, 50).map((u) => (
              <li key={`${u.fl_property_id}-${u.rowNumber}`}>
                row {u.rowNumber}: {u.fl_property_id} {u.owner_name ? `(${u.owner_name})` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
      {s.errors.length > 0 && (
        <details>
          <summary className="cursor-pointer text-red-700">Errors</summary>
          <ul className="mt-1 max-h-40 overflow-auto">
            {s.errors.slice(0, 50).map((e) => (
              <li key={`${e.fl_property_id}-${e.rowNumber}`} className="text-red-700">
                row {e.rowNumber}: {e.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      {result.dryRun && s.total > 0 && (
        <p className="text-gray-500">Review the numbers above, then click Confirm import.</p>
      )}
    </div>
  );
}
