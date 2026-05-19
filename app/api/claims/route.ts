import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import type { Claim } from '@/types';

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  let body: { agreement_id?: unknown; submitted_at?: unknown; state_claim_number?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const agreementId = typeof body.agreement_id === 'string' ? body.agreement_id : '';
  if (!agreementId) {
    return NextResponse.json({ error: 'agreement_id is required' }, { status: 400 });
  }

  const agreementRows = await query<{ id: string; lead_id: string; claimant_signed_at: string | null }>(
    'SELECT id, lead_id, claimant_signed_at FROM agreements WHERE id = $1',
    [agreementId]
  );
  if (agreementRows.length === 0) {
    return NextResponse.json({ error: 'Agreement not found' }, { status: 404 });
  }
  const agreement = agreementRows[0]!;
  if (!agreement.claimant_signed_at) {
    return NextResponse.json(
      { error: 'Agreement has not been signed yet — upload the signed PDF first' },
      { status: 422 }
    );
  }

  const existing = await query<{ id: string }>(
    'SELECT id FROM claims WHERE agreement_id = $1',
    [agreementId]
  );
  if (existing.length > 0) {
    return NextResponse.json({ error: 'Claim already exists for this agreement' }, { status: 409 });
  }

  const submittedAt =
    typeof body.submitted_at === 'string' && body.submitted_at
      ? new Date(body.submitted_at)
      : new Date();
  if (Number.isNaN(submittedAt.getTime())) {
    return NextResponse.json({ error: 'submitted_at is not a valid date' }, { status: 400 });
  }

  const stateClaimNumber =
    typeof body.state_claim_number === 'string' && body.state_claim_number
      ? body.state_claim_number.trim()
      : null;

  const inserted = await query<Claim>(
    `INSERT INTO claims (agreement_id, submitted_at, state_claim_number, status)
     VALUES ($1, $2, $3, 'submitted')
     RETURNING *`,
    [agreementId, submittedAt.toISOString(), stateClaimNumber]
  );

  await query(
    "UPDATE leads SET status = 'claim_filed', updated_at = NOW() WHERE id = $1 AND status NOT IN ('paid','closed','deceased')",
    [agreement.lead_id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'created',
    entityType: 'claims',
    entityId: inserted[0]!.id,
    after: {
      agreement_id: agreementId,
      submitted_at: submittedAt.toISOString(),
      state_claim_number: stateClaimNumber,
    },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json(inserted[0], { status: 201 });
}
