import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { getClient, query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import { generateLetterPDF } from '@/lib/pdf/letter';
import { recipientName, type LetterLead } from '@/lib/letters/substitute';
import { generateBatchPDF } from '@/lib/pdf/batch';
import { uploadFile, getSignedUrl } from '@/lib/storage';
import type { LetterSend, LetterTemplate, LetterTemplateType, LeadStatus } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

type Row = LetterSend & {
  template_name: string;
  template_type: LetterTemplateType;
  template_body: string;
  lead_owner_name: string;
  lead_confirmed_address: string | null;
  lead_property_type: string | null;
  lead_reported_by: string | null;
  lead_heir_name: string | null;
  lead_heir_relationship: string | null;
};

const NEXT_STATUS: Record<LetterTemplateType, LeadStatus> = {
  first_notice: 'mailed_1st',
  second_notice: 'mailed_2nd',
  final_notice: 'mailed_final',
};

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  let body: { letterSendIds?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const ids = Array.isArray(body.letterSendIds) ? body.letterSendIds.filter((x) => typeof x === 'string') as string[] : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: 'letterSendIds must be a non-empty array' }, { status: 400 });
  }

  const rows = await query<Row>(
    `SELECT
        ls.id, ls.lead_id, ls.template_id, ls.status, ls.queued_at, ls.sent_at,
        ls.operator_id, ls.created_at,
        t.name AS template_name, t.type AS template_type, t.body_html AS template_body,
        l.owner_name AS lead_owner_name,
        l.confirmed_address AS lead_confirmed_address,
        l.property_type AS lead_property_type,
        l.reported_by AS lead_reported_by,
        l.heir_name AS lead_heir_name,
        l.heir_relationship AS lead_heir_relationship
     FROM letter_sends ls
     JOIN letter_templates t ON t.id = ls.template_id
     JOIN leads l ON l.id = ls.lead_id
     WHERE ls.id = ANY($1::uuid[])`,
    [ids]
  );

  if (rows.length === 0) {
    return NextResponse.json({ error: 'No matching letter sends found' }, { status: 404 });
  }

  const missingAddress = rows.filter((r) => !r.lead_confirmed_address || r.lead_confirmed_address.trim() === '');
  if (missingAddress.length > 0) {
    return NextResponse.json(
      {
        error: 'Some leads have no confirmed mailing address',
        leads: missingAddress.map((r) => ({ lead_id: r.lead_id, owner_name: r.lead_owner_name })),
      },
      { status: 400 }
    );
  }

  const notQueued = rows.filter((r) => r.status !== 'queued');
  if (notQueued.length > 0) {
    return NextResponse.json(
      {
        error: 'Some letter sends are not in queued status',
        sends: notQueued.map((r) => ({ id: r.id, status: r.status })),
      },
      { status: 409 }
    );
  }

  const generatedAt = new Date();

  // Render individual letter PDFs in parallel.
  const entries = await Promise.all(
    rows.map(async (r) => {
      const lead: LetterLead = {
        owner_name: r.lead_owner_name,
        confirmed_address: r.lead_confirmed_address,
        property_type: r.lead_property_type,
        reported_by: r.lead_reported_by,
        heir_name: r.lead_heir_name,
        heir_relationship: r.lead_heir_relationship,
      };
      const tpl: Pick<LetterTemplate, 'body_html'> = { body_html: r.template_body };
      const pdfBytes = await generateLetterPDF(lead, tpl, generatedAt);
      return {
        row: r,
        entry: {
          recipientName: recipientName(lead),
          templateName: r.template_name,
          pdfBytes,
        },
      };
    })
  );

  const merged = await generateBatchPDF(
    entries.map((e) => e.entry),
    generatedAt
  );

  const dateSlug = generatedAt.toISOString().slice(0, 10);
  const fileName = `${dateSlug}-batch.pdf`;
  const uploaded = await uploadFile(merged, fileName, 'print-batches', 'application/pdf');

  // Database updates: mark sends as printed, advance lead statuses, audit.
  const client = await getClient();
  try {
    await client.query('BEGIN');

    await client.query(
      `UPDATE letter_sends
       SET status = 'printed', sent_at = NOW()
       WHERE id = ANY($1::uuid[])`,
      [rows.map((r) => r.id)]
    );

    // Advance lead status only when forward progress is valid for that template type.
    for (const r of rows) {
      const nextStatus = NEXT_STATUS[r.template_type];
      await client.query(
        `UPDATE leads
         SET status = $1, updated_at = NOW()
         WHERE id = $2
           AND status NOT IN ('responded', 'signed', 'claim_filed', 'paid', 'closed', 'deceased')`,
        [nextStatus, r.lead_id]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const ipAddress = getRequestIp(request);
  for (const r of rows) {
    await logAction({
      userId: auth.session.id,
      action: 'printed',
      entityType: 'letter_sends',
      entityId: r.id,
      before: { status: 'queued' },
      after: { status: 'printed', batch_path: uploaded.path },
      ipAddress,
    });
    await logAction({
      userId: auth.session.id,
      action: 'status_advanced_by_letter',
      entityType: 'leads',
      entityId: r.lead_id,
      after: { status: NEXT_STATUS[r.template_type], template_type: r.template_type },
      ipAddress,
    });
  }

  const downloadUrl = await getSignedUrl(uploaded.path);

  return NextResponse.json({
    ok: true,
    count: rows.length,
    path: uploaded.path,
    downloadUrl,
    fileName,
  });
}
