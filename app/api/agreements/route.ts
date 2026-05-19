import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import { encrypt, isEncryptionConfigured } from '@/lib/crypto';
import { loadRepInfo, isRepInfoComplete } from '@/lib/settings';
import { generateAgreementPDF } from '@/lib/pdf/agreement';
import { uploadFile, getSignedUrl } from '@/lib/storage';
import type { Agreement, Lead } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  if (!isEncryptionConfigured()) {
    return NextResponse.json(
      { error: 'ENCRYPTION_KEY is not configured — refusing to store SSN' },
      { status: 503 }
    );
  }

  let body: {
    lead_id?: unknown;
    claim_amount?: unknown;
    fee_percent?: unknown;
    ssn_tin?: unknown;
    claimant_name?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const leadId = typeof body.lead_id === 'string' ? body.lead_id : '';
  const claimAmount = typeof body.claim_amount === 'number' ? body.claim_amount : NaN;
  const feePercent = typeof body.fee_percent === 'number' ? body.fee_percent : NaN;
  const ssn = typeof body.ssn_tin === 'string' ? body.ssn_tin.trim() : '';
  const claimantName = typeof body.claimant_name === 'string' ? body.claimant_name.trim() : '';

  if (!leadId) return NextResponse.json({ error: 'lead_id is required' }, { status: 400 });
  if (!Number.isFinite(claimAmount) || claimAmount <= 0) {
    return NextResponse.json({ error: 'claim_amount must be a positive number' }, { status: 400 });
  }
  if (!Number.isFinite(feePercent) || feePercent < 0) {
    return NextResponse.json({ error: 'fee_percent must be a number' }, { status: 400 });
  }
  if (feePercent > 30) {
    return NextResponse.json(
      { error: 'fee_percent cannot exceed 30 (FL 717.135(2)(j))' },
      { status: 400 }
    );
  }
  if (!ssn) return NextResponse.json({ error: 'ssn_tin is required' }, { status: 400 });
  if (!claimantName) {
    return NextResponse.json({ error: 'claimant_name is required' }, { status: 400 });
  }

  const repInfo = await loadRepInfo();
  if (!isRepInfoComplete(repInfo)) {
    return NextResponse.json(
      { error: 'Representative credentials are not fully configured (see Settings)' },
      { status: 422 }
    );
  }

  const leadRows = await query<Lead>('SELECT * FROM leads WHERE id = $1', [leadId]);
  if (leadRows.length === 0) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
  }
  const lead = leadRows[0]!;

  const existing = await query<{ id: string }>(
    'SELECT id FROM agreements WHERE lead_id = $1',
    [leadId]
  );
  if (existing.length > 0) {
    return NextResponse.json(
      { error: 'Lead already has a Recovery Agreement' },
      { status: 409 }
    );
  }

  const encryptedSsn = encrypt(ssn);
  const feeAmount = Math.round((claimAmount * feePercent) * 100) / 10000;
  const netAmount = Math.round((claimAmount - feeAmount) * 100) / 100;

  // Persist the row first so the schema-computed columns are authoritative.
  const inserted = await query<Agreement>(
    `INSERT INTO agreements (lead_id, fee_percent, claim_amount, ssn_tin_encrypted, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [leadId, feePercent, claimAmount, encryptedSsn, auth.session.id]
  );
  const agreement = inserted[0]!;

  // Update claimant name on the lead if it was edited.
  if (claimantName !== lead.owner_name) {
    await query(
      'UPDATE leads SET owner_name = $1, updated_at = NOW() WHERE id = $2',
      [claimantName, leadId]
    );
  }

  // Render PDF using the SSN that was just supplied (never re-decrypt for this path).
  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await generateAgreementPDF(
      {
        claim_amount: agreement.claim_amount,
        fee_percent: agreement.fee_percent,
        fee_amount: agreement.fee_amount,
        net_amount: agreement.net_amount,
      },
      { ...lead, owner_name: claimantName },
      repInfo,
      ssn
    );
  } catch (err) {
    // Roll back the row so callers can retry cleanly.
    await query('DELETE FROM agreements WHERE id = $1', [agreement.id]);
    throw err;
  }

  const fileName = `agreement-${randomUUID()}.pdf`;
  const { path } = await uploadFile(
    pdfBuffer,
    fileName,
    `agreements/${leadId}`,
    'application/pdf'
  );

  // Audit & status update.
  await query(
    "UPDATE leads SET status = 'responded', updated_at = NOW() WHERE id = $1 AND status NOT IN ('signed','claim_filed','paid','closed','deceased')",
    [leadId]
  );

  void feeAmount;
  void netAmount;

  await logAction({
    userId: auth.session.id,
    action: 'created',
    entityType: 'agreements',
    entityId: agreement.id,
    after: {
      lead_id: leadId,
      claim_amount: claimAmount,
      fee_percent: feePercent,
      pdf_path: path,
    },
    ipAddress: getRequestIp(request),
  });

  const downloadUrl = await getSignedUrl(path);
  return NextResponse.json(
    { agreement, pdfPath: path, downloadUrl },
    { status: 201 }
  );
}
