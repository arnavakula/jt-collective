import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import type { Lead, LeadStatus, LeadConfidence } from '@/types';

const EDITABLE_FIELDS = [
  'confirmed_address',
  'confirmed_phone',
  'confidence',
  'notes',
  'status',
  'deceased',
  'heir_name',
  'heir_relationship',
] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];

const VALID_STATUSES = new Set<LeadStatus>([
  'scraped', 'enriching', 'ready', 'mailed_1st', 'mailed_2nd', 'mailed_final',
  'responded', 'signed', 'claim_filed', 'paid', 'closed', 'archived',
  'no_response', 'deceased',
]);

const ADMIN_ONLY_STATUSES = new Set<LeadStatus>(['claim_filed', 'paid', 'closed']);

const VALID_CONFIDENCES = new Set<LeadConfidence>(['HIGH', 'MID', 'LOW']);

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;
  const rows = await query<Lead>('SELECT * FROM leads WHERE id = $1', [params.id]);
  if (rows.length === 0) return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
  return NextResponse.json(rows[0]);
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const updates: Partial<Record<EditableField, unknown>> = {};
  for (const key of EDITABLE_FIELDS) {
    if (key in body) updates[key] = body[key];
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No editable fields provided' }, { status: 400 });
  }

  if (typeof updates.status === 'string') {
    if (!VALID_STATUSES.has(updates.status as LeadStatus)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    }
    if (
      ADMIN_ONLY_STATUSES.has(updates.status as LeadStatus) &&
      auth.session.role !== 'admin'
    ) {
      return NextResponse.json(
        { error: 'Only admins can move leads into this status' },
        { status: 403 }
      );
    }
  }
  if (typeof updates.confidence === 'string' && !VALID_CONFIDENCES.has(updates.confidence as LeadConfidence)) {
    return NextResponse.json({ error: 'Invalid confidence' }, { status: 400 });
  }
  if ('deceased' in updates && typeof updates.deceased !== 'boolean') {
    return NextResponse.json({ error: 'deceased must be boolean' }, { status: 400 });
  }

  const before = await query<Lead>('SELECT * FROM leads WHERE id = $1', [params.id]);
  if (before.length === 0) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
  }

  const setClauses: string[] = [];
  const values: unknown[] = [];
  let idx = 1;
  for (const [key, value] of Object.entries(updates)) {
    setClauses.push(`${key} = $${idx++}`);
    values.push(value);
  }
  setClauses.push('updated_at = NOW()');
  values.push(params.id);

  const after = await query<Lead>(
    `UPDATE leads SET ${setClauses.join(', ')} WHERE id = $${idx} RETURNING *`,
    values
  );

  const beforeSnap: Record<string, unknown> = {};
  const afterSnap: Record<string, unknown> = {};
  const beforeRecord = before[0] as unknown as Record<string, unknown>;
  const afterRecord = after[0] as unknown as Record<string, unknown>;
  for (const key of Object.keys(updates)) {
    beforeSnap[key] = beforeRecord[key];
    afterSnap[key] = afterRecord[key];
  }

  await logAction({
    userId: auth.session.id,
    action: 'updated',
    entityType: 'leads',
    entityId: params.id,
    before: beforeSnap,
    after: afterSnap,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json(after[0]);
}
