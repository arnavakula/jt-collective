import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getSessionFromCookies } from '@/lib/auth';
import { query } from '@/lib/db';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Table, THead, TBody, TR, TH, TD } from '@/components/ui/Table';
import { Tabs } from '@/components/leads/Tabs';
import { InlineEdit } from '@/components/leads/InlineEdit';
import { NotesAutosave } from '@/components/leads/NotesAutosave';
import { DeceasedToggle } from '@/components/leads/DeceasedToggle';
import { Timeline } from '@/components/leads/Timeline';
import { ComplianceBanner } from '@/components/leads/ComplianceBanner';
import { DocumentUpload } from '@/components/leads/DocumentUpload';
import { LogCallButton } from '@/components/calls/LogCallButton';
import { AgreementForm } from '@/components/agreements/AgreementForm';
import { SignedAgreementUpload } from '@/components/agreements/SignedAgreementUpload';
import { ClaimManager } from '@/components/agreements/ClaimManager';
import { loadRepInfo, isRepInfoComplete, type RepresentativeInfo } from '@/lib/settings';
import { formatCurrency, formatDate, formatRelative } from '@/lib/format';
import type {
  Lead,
  LetterSend,
  LetterTemplate,
  Call,
  Agreement,
  Claim,
  DocumentRecord,
} from '@/types';

type TabKey = 'overview' | 'letters' | 'calls' | 'documents' | 'agreement' | 'history';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'letters', label: 'Letters' },
  { key: 'calls', label: 'Calls' },
  { key: 'documents', label: 'Documents' },
  { key: 'agreement', label: 'Agreement' },
  { key: 'history', label: 'History' },
];

type HistoryEntry = {
  id: string;
  timestamp: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  user_name: string | null;
};

async function loadHistory(leadId: string): Promise<HistoryEntry[]> {
  return query<HistoryEntry>(
    `WITH related AS (
       SELECT $1::uuid AS entity_id, 'leads'::text AS entity_type
       UNION ALL
       SELECT id, 'letter_sends' FROM letter_sends WHERE lead_id = $1
       UNION ALL
       SELECT id, 'calls' FROM calls WHERE lead_id = $1
       UNION ALL
       SELECT id, 'agreements' FROM agreements WHERE lead_id = $1
       UNION ALL
       SELECT id, 'documents' FROM documents WHERE lead_id = $1
       UNION ALL
       SELECT c.id, 'claims'
         FROM claims c
         JOIN agreements a ON a.id = c.agreement_id
        WHERE a.lead_id = $1
     )
     SELECT al.id, al.timestamp, al.action, al.entity_type, al.entity_id,
            (u.first_name || ' ' || u.last_name) AS user_name
       FROM audit_log al
       LEFT JOIN users u ON u.id = al.user_id
       JOIN related r ON r.entity_id = al.entity_id AND r.entity_type = al.entity_type
      ORDER BY al.timestamp DESC
      LIMIT 200`,
    [leadId]
  );
}

function describeHistoryEntry(e: HistoryEntry): string {
  const who = e.user_name ?? 'System';
  if (e.entity_type === 'leads') {
    if (e.action === 'created') return `${who} added this lead`;
    if (e.action === 'updated') return `${who} updated lead fields`;
    return `${who} ${e.action} the lead`;
  }
  if (e.entity_type === 'letter_sends') {
    if (e.action.startsWith('cadence_queued_'))
      return `Cadence queued ${e.action.replace('cadence_queued_', '').replace('_', ' ')}`;
    if (e.action === 'printed') return `${who} printed a letter`;
    if (e.action === 'queued') return `${who} queued a letter`;
    return `${who} ${e.action} a letter`;
  }
  if (e.entity_type === 'calls') {
    if (e.action === 'created') return `${who} logged a call`;
    if (e.action === 'callback_completed') return `${who} completed a callback`;
    return `${who} ${e.action} a call`;
  }
  if (e.entity_type === 'agreements') {
    if (e.action === 'created') return `${who} created a Recovery Agreement`;
    if (e.action === 'signed_uploaded') return `${who} uploaded a signed agreement`;
    return `${who} ${e.action} an agreement`;
  }
  if (e.entity_type === 'claims') {
    if (e.action === 'created') return `${who} filed a claim`;
    return `${who} ${e.action} a claim`;
  }
  if (e.entity_type === 'documents') return `${who} ${e.action} a document`;
  return `${who} performed ${e.action} on ${e.entity_type}`;
}

type LetterSendWithTemplate = LetterSend & {
  template_name: string;
  template_type: LetterTemplate['type'];
  operator_name: string | null;
};

type CallWithUser = Call & { answered_by_name: string | null };

type DocumentWithUploader = DocumentRecord & { uploader_name: string | null };

type BatchInfo = { batch_code: string } | null;

async function loadAll(leadId: string) {
  const leadRows = await query<Lead>('SELECT * FROM leads WHERE id = $1', [leadId]);
  if (leadRows.length === 0) return null;
  const lead = leadRows[0]!;

  const [batch, sends, calls, docs, agreementRows, repInfo] = await Promise.all([
    lead.batch_id
      ? query<BatchInfo & { batch_code: string }>(
          'SELECT batch_code FROM batches WHERE id = $1',
          [lead.batch_id]
        ).then((r) => r[0] ?? null)
      : Promise.resolve(null as BatchInfo),
    query<LetterSendWithTemplate>(
      `SELECT ls.*, lt.name AS template_name, lt.type AS template_type,
              (u.first_name || ' ' || u.last_name) AS operator_name
         FROM letter_sends ls
         JOIN letter_templates lt ON lt.id = ls.template_id
         LEFT JOIN users u ON u.id = ls.operator_id
        WHERE ls.lead_id = $1
        ORDER BY ls.queued_at DESC`,
      [leadId]
    ),
    query<CallWithUser>(
      `SELECT c.*, (u.first_name || ' ' || u.last_name) AS answered_by_name
         FROM calls c
         LEFT JOIN users u ON u.id = c.answered_by
        WHERE c.lead_id = $1
        ORDER BY c.call_at DESC`,
      [leadId]
    ),
    query<DocumentWithUploader>(
      `SELECT d.*, (u.first_name || ' ' || u.last_name) AS uploader_name
         FROM documents d
         LEFT JOIN users u ON u.id = d.uploaded_by
        WHERE d.lead_id = $1
        ORDER BY d.created_at DESC`,
      [leadId]
    ),
    query<Agreement>('SELECT * FROM agreements WHERE lead_id = $1', [leadId]),
    loadRepInfo(),
  ]);

  const agreement = agreementRows[0] ?? null;
  const claim = agreement
    ? (
        await query<Claim>('SELECT * FROM claims WHERE agreement_id = $1', [agreement.id])
      )[0] ?? null
    : null;

  const history = await loadHistory(leadId);

  return {
    lead,
    batch,
    sends,
    calls,
    docs,
    agreement,
    claim,
    repInfo,
    history,
  };
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { tab?: string };
}) {
  const session = await getSessionFromCookies();
  if (!session) redirect('/login');

  let data: Awaited<ReturnType<typeof loadAll>> | null = null;
  let dbError: string | null = null;
  try {
    data = await loadAll(params.id);
    if (!data) notFound();
  } catch (err) {
    dbError = (err as Error).message;
  }

  if (dbError) {
    return (
      <div className="rounded-md bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900">
        Could not load lead: {dbError}
      </div>
    );
  }
  if (!data) return null;

  const { lead, batch, sends, calls, docs, agreement, claim, repInfo, history } = data;
  const tab = (TABS.find((t) => t.key === searchParams.tab)?.key ?? 'overview') as TabKey;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Link href="/leads" className="inline-flex items-center text-sm text-gray-500 hover:text-gray-800">
          <ArrowLeft className="h-3 w-3 mr-1" /> All Leads
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-gray-900">{lead.owner_name}</h1>
          <span className="rounded-md bg-indigo-50 px-2 py-1 text-sm font-semibold text-indigo-700">
            {formatCurrency(lead.value)}
          </span>
          <Badge status={lead.status} />
        </div>
      </div>

      <Tabs leadId={lead.id} tabs={TABS} />

      {tab === 'overview' && (
        <OverviewTab lead={lead} batchCode={batch?.batch_code ?? null} sends={sends} agreement={agreement} />
      )}
      {tab === 'letters' && <LettersTab leadId={lead.id} sends={sends} />}
      {tab === 'calls' && (
        <CallsTab leadId={lead.id} leadName={lead.owner_name} calls={calls} />
      )}
      {tab === 'documents' && <DocumentsTab leadId={lead.id} docs={docs} />}
      {tab === 'agreement' && (
        <AgreementTab
          lead={lead}
          agreement={agreement}
          claim={claim}
          rep={repInfo}
          isAdmin={session.role === 'admin'}
        />
      )}
      {tab === 'history' && <HistoryTab entries={history} />}
    </div>
  );
}

function OverviewTab({
  lead,
  batchCode,
  sends,
  agreement,
}: {
  lead: Lead;
  batchCode: string | null;
  sends: LetterSendWithTemplate[];
  agreement: Agreement | null;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <h2 className="text-sm font-semibold text-gray-900">Property details</h2>
          <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-y-2 text-sm">
            <Field label="FL Property ID">{lead.fl_property_id}</Field>
            <Field label="Property type">{lead.property_type ?? '—'}</Field>
            <Field label="Reported by">{lead.reported_by ?? '—'}</Field>
            <Field label="Value">{formatCurrency(lead.value)}</Field>
            <Field label="Batch">{batchCode ?? '—'}</Field>
            <Field label="Scraped">{formatDate(lead.created_at)}</Field>
          </dl>
        </Card>

        <Card>
          <h2 className="text-sm font-semibold text-gray-900">Contact info</h2>
          <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-y-3 text-sm">
            <Field label="Owner name">{lead.owner_name}</Field>
            <Field label="Original address">
              <span className="line-through text-gray-400">{lead.original_address ?? '—'}</span>
            </Field>
            <Field label="Confirmed address">
              <InlineEdit leadId={lead.id} field="confirmed_address" value={lead.confirmed_address} />
            </Field>
            <Field label="Confirmed phone">
              <InlineEdit leadId={lead.id} field="confirmed_phone" value={lead.confirmed_phone} />
            </Field>
            <Field label="Confidence">
              <InlineEdit
                leadId={lead.id}
                field="confidence"
                value={lead.confidence}
                type="select"
                options={[
                  { value: 'HIGH', label: 'HIGH' },
                  { value: 'MID', label: 'MID' },
                  { value: 'LOW', label: 'LOW' },
                ]}
              />
            </Field>
            <Field label="Deceased">
              <DeceasedToggle leadId={lead.id} initial={lead.deceased} />
            </Field>
          </dl>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Heir / current contact</h2>
            {lead.verified_at && (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
                Verified{lead.verification_source ? ` · ${lead.verification_source.toUpperCase()}` : ''}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500">
            From IDI / import. Letters are addressed to the heir when set, otherwise the owner.
          </p>
          <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-y-3 text-sm">
            <Field label="Heir name">
              <InlineEdit leadId={lead.id} field="heir_name" value={lead.heir_name} />
            </Field>
            <Field label="Relationship">
              <InlineEdit leadId={lead.id} field="heir_relationship" value={lead.heir_relationship} />
            </Field>
          </dl>
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <h2 className="text-sm font-semibold text-gray-900">Outreach timeline</h2>
          <div className="mt-3">
            <Timeline status={lead.status} sends={sends} />
          </div>
        </Card>

        <ComplianceBanner lead={lead} agreement={agreement} />

        <Card>
          <h2 className="text-sm font-semibold text-gray-900">Notes</h2>
          <div className="mt-2">
            <NotesAutosave leadId={lead.id} initial={lead.notes} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-gray-900">{children}</dd>
    </div>
  );
}

function LettersTab({ leadId, sends }: { leadId: string; sends: LetterSendWithTemplate[] }) {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-900">Letter history</h2>
        <Link
          href={`/letters?lead_id=${leadId}`}
          className="text-sm text-indigo-600 hover:underline"
        >
          Manage letter queue →
        </Link>
      </div>
      <div className="mt-4">
        {sends.length === 0 ? (
          <p className="text-sm text-gray-500">No letters queued for this lead yet.</p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Template</TH>
                <TH>Queued</TH>
                <TH>Status</TH>
                <TH>Operator</TH>
              </TR>
            </THead>
            <TBody>
              {sends.map((s) => (
                <TR key={s.id}>
                  <TD>{s.template_name}</TD>
                  <TD className="text-gray-600">{formatDate(s.queued_at)}</TD>
                  <TD className="capitalize">{s.status}</TD>
                  <TD className="text-gray-600">{s.operator_name ?? 'System'}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    </Card>
  );
}

function CallsTab({
  leadId,
  leadName,
  calls,
}: {
  leadId: string;
  leadName: string;
  calls: CallWithUser[];
}) {
  const prefill = { leadId, leadName, leadLocked: true };
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-900">Call history</h2>
        <LogCallButton prefill={prefill} size="sm" variant="secondary" />
      </div>
      {calls.length === 0 ? (
        <Card>
          <p className="text-sm text-gray-500">No calls logged for this lead.</p>
        </Card>
      ) : (
        calls.map((c) => (
        <Card key={c.id}>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                c.call_direction === 'inbound'
                  ? 'bg-blue-100 text-blue-700'
                  : 'bg-purple-100 text-purple-700'
              }`}
            >
              {c.call_direction}
            </span>
            <span className="text-gray-700 capitalize">{c.line} line</span>
            <span className="text-gray-500 text-xs">{formatRelative(c.call_at)}</span>
            <span className="text-gray-500 text-xs">· {c.answered_by_name ?? '—'}</span>
            {c.callback_required && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                Callback{c.callback_completed ? ' done' : ''}
              </span>
            )}
          </div>
          {c.notes && <p className="mt-2 text-sm text-gray-800 whitespace-pre-wrap">{c.notes}</p>}
        </Card>
        ))
      )}
    </div>
  );
}

function DocumentsTab({
  leadId,
  docs,
}: {
  leadId: string;
  docs: DocumentWithUploader[];
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end">
        <DocumentUpload leadId={leadId} />
      </div>
      {docs.length === 0 ? (
        <Card>
          <p className="text-sm text-gray-500">No documents uploaded yet.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {docs.map((d) => (
            <Card key={d.id}>
              <p className="text-xs uppercase tracking-wide text-gray-500">
                {d.doc_type.replace(/_/g, ' ')}
              </p>
              <p className="mt-1 text-sm font-medium text-gray-900 truncate">{d.file_name}</p>
              <p className="mt-1 text-xs text-gray-500">
                Uploaded by {d.uploader_name ?? '—'} · {formatDate(d.created_at)}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function AgreementTab({
  lead,
  agreement,
  claim,
  rep,
  isAdmin,
}: {
  lead: Lead;
  agreement: Agreement | null;
  claim: Claim | null;
  rep: RepresentativeInfo;
  isAdmin: boolean;
}) {
  const repComplete = isRepInfoComplete(rep);

  if (!agreement) {
    if (!isAdmin) {
      return (
        <Card>
          <p className="text-sm text-gray-700">
            No Recovery Agreement has been created for this lead yet.
          </p>
        </Card>
      );
    }
    return (
      <Card>
        <h2 className="text-sm font-semibold text-gray-900">Create Recovery Agreement</h2>
        <p className="mt-1 text-xs text-gray-500">
          Generates the FL 717.135-compliant PDF. The claimant must sign by hand (wet signature) and the
          scanned copy uploaded back here.
        </p>
        <div className="mt-4">
          <AgreementForm lead={lead} rep={rep} repComplete={repComplete} />
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="text-sm font-semibold text-gray-900">Recovery Agreement</h2>
        <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-y-2 text-sm">
          <Field label="Claim amount">{formatCurrency(agreement.claim_amount)}</Field>
          <Field label="Fee %">{agreement.fee_percent}%</Field>
          <Field label="Fee amount">{formatCurrency(agreement.fee_amount)}</Field>
          <Field label="Net to claimant">{formatCurrency(agreement.net_amount)}</Field>
          <Field label="Created">{formatDate(agreement.created_at)}</Field>
          <Field label="Signed">
            {agreement.claimant_signed_at ? formatDate(agreement.claimant_signed_at) : 'Pending'}
          </Field>
        </dl>
        {isAdmin && !agreement.claimant_signed_at && (
          <div className="mt-4 border-t border-gray-100 pt-4">
            <SignedAgreementUpload agreementId={agreement.id} />
          </div>
        )}
      </Card>

      {isAdmin && agreement.claimant_signed_at && (
        <Card>
          <h2 className="text-sm font-semibold text-gray-900">Claim tracking</h2>
          <div className="mt-4">
            <ClaimManager agreementId={agreement.id} claim={claim} />
          </div>
        </Card>
      )}
    </div>
  );
}

function HistoryTab({ entries }: { entries: HistoryEntry[] }) {
  if (entries.length === 0) {
    return (
      <Card>
        <p className="text-sm text-gray-500">No history for this lead yet.</p>
      </Card>
    );
  }
  return (
    <Card>
      <h2 className="text-sm font-semibold text-gray-900">Lead history</h2>
      <ol className="mt-4 space-y-3">
        {entries.map((e) => (
          <li key={e.id} className="flex gap-4 text-sm">
            <time className="w-40 shrink-0 text-xs text-gray-500">
              {formatRelative(e.timestamp)}
            </time>
            <div className="flex-1">
              <p className="text-gray-900">{describeHistoryEntry(e)}</p>
              <p className="text-[11px] uppercase tracking-wide text-gray-400">
                {e.entity_type.replace(/_/g, ' ')} · {e.action}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
