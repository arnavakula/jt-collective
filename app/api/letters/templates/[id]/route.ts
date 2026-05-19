import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import { findBannedMatch, COMPLIANCE_REJECT_MESSAGE } from '@/lib/letters/compliance';
import type { LetterTemplate } from '@/types';

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  let body: { body_html?: unknown; subject?: unknown; cadence_day?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const existing = await query<LetterTemplate>(
    'SELECT id, name, type, subject, body_html, cadence_day, is_active, created_at, updated_at FROM letter_templates WHERE id = $1',
    [params.id]
  );
  if (existing.length === 0) {
    return NextResponse.json({ error: 'Template not found' }, { status: 404 });
  }
  const before = existing[0]!;

  const updates: { col: string; val: unknown }[] = [];
  if (typeof body.body_html === 'string') {
    const match = findBannedMatch(body.body_html);
    if (match) {
      return NextResponse.json(
        { error: COMPLIANCE_REJECT_MESSAGE, pattern: match.toString() },
        { status: 422 }
      );
    }
    updates.push({ col: 'body_html', val: body.body_html });
  }
  if (typeof body.subject === 'string') {
    updates.push({ col: 'subject', val: body.subject });
  }
  if (typeof body.cadence_day === 'number' && Number.isFinite(body.cadence_day)) {
    updates.push({ col: 'cadence_day', val: Math.trunc(body.cadence_day) });
  }

  if (updates.length === 0) {
    return NextResponse.json({ error: 'No updatable fields supplied' }, { status: 400 });
  }

  const setClauses = updates.map((u, i) => `${u.col} = $${i + 1}`).join(', ');
  const values = updates.map((u) => u.val);
  values.push(params.id);

  const rows = await query<LetterTemplate>(
    `UPDATE letter_templates
     SET ${setClauses}, updated_at = NOW()
     WHERE id = $${values.length}
     RETURNING id, name, type, subject, body_html, cadence_day, is_active, created_at, updated_at`,
    values
  );

  await logAction({
    userId: auth.session.id,
    action: 'updated',
    entityType: 'letter_templates',
    entityId: params.id,
    before: {
      subject: before.subject,
      body_html: before.body_html,
      cadence_day: before.cadence_day,
    },
    after: {
      subject: rows[0]!.subject,
      body_html: rows[0]!.body_html,
      cadence_day: rows[0]!.cadence_day,
    },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ template: rows[0] });
}
