import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import type { Claim, ClaimStatus } from '@/types';

const CLAIM_STATUSES: ClaimStatus[] = [
  'preparing',
  'submitted',
  'under_review',
  'additional_docs_requested',
  'approved',
  'paid',
  'denied',
  'closed',
];

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  let body: {
    status?: unknown;
    state_claim_number?: unknown;
    status_notes?: unknown;
    payout_amount?: unknown;
    payout_date?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const existing = await query<Claim & { lead_id: string }>(
    `SELECT c.*, a.lead_id
       FROM claims c
       JOIN agreements a ON a.id = c.agreement_id
      WHERE c.id = $1`,
    [params.id]
  );
  if (existing.length === 0) {
    return NextResponse.json({ error: 'Claim not found' }, { status: 404 });
  }
  const before = existing[0]!;

  const updates: { col: string; val: unknown }[] = [];

  if (typeof body.status === 'string') {
    if (!(CLAIM_STATUSES as string[]).includes(body.status)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    }
    updates.push({ col: 'status', val: body.status });
  }
  if (typeof body.state_claim_number === 'string') {
    updates.push({ col: 'state_claim_number', val: body.state_claim_number.trim() || null });
  }
  if (typeof body.status_notes === 'string') {
    updates.push({ col: 'status_notes', val: body.status_notes });
  }
  if (typeof body.payout_amount === 'number' && Number.isFinite(body.payout_amount)) {
    updates.push({ col: 'payout_amount', val: body.payout_amount });
  }
  if (typeof body.payout_date === 'string' && body.payout_date) {
    const d = new Date(body.payout_date);
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json({ error: 'payout_date is not a valid date' }, { status: 400 });
    }
    updates.push({ col: 'payout_date', val: d.toISOString().slice(0, 10) });
  }

  if (updates.length === 0) {
    return NextResponse.json({ error: 'No updatable fields supplied' }, { status: 400 });
  }

  const setClauses = updates.map((u, i) => `${u.col} = $${i + 1}`).join(', ');
  const values = updates.map((u) => u.val);
  values.push(params.id);

  const updated = await query<Claim>(
    `UPDATE claims
        SET ${setClauses}, updated_at = NOW()
      WHERE id = $${values.length}
      RETURNING *`,
    values
  );
  const after = updated[0]!;

  if (after.status === 'paid' && before.status !== 'paid') {
    await query(
      "UPDATE leads SET status = 'paid', updated_at = NOW() WHERE id = $1 AND status NOT IN ('closed','deceased')",
      [before.lead_id]
    );
  }

  await logAction({
    userId: auth.session.id,
    action: 'updated',
    entityType: 'claims',
    entityId: params.id,
    before: {
      status: before.status,
      state_claim_number: before.state_claim_number,
      payout_amount: before.payout_amount,
      payout_date: before.payout_date,
    },
    after: {
      status: after.status,
      state_claim_number: after.state_claim_number,
      payout_amount: after.payout_amount,
      payout_date: after.payout_date,
    },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json(after);
}
