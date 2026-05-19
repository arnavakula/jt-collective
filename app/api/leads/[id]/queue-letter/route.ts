import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  let body: { templateId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const templateId = typeof body.templateId === 'string' ? body.templateId : '';
  if (!templateId) {
    return NextResponse.json({ error: 'templateId is required' }, { status: 400 });
  }

  const tplRows = await query<{ id: string }>(
    'SELECT id FROM letter_templates WHERE id = $1 AND is_active = TRUE',
    [templateId]
  );
  if (tplRows.length === 0) {
    return NextResponse.json({ error: 'Template not found' }, { status: 404 });
  }

  const leadRows = await query<{ id: string }>('SELECT id FROM leads WHERE id = $1', [params.id]);
  if (leadRows.length === 0) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
  }

  const inserted = await query<{ id: string }>(
    `INSERT INTO letter_sends (lead_id, template_id, operator_id, status)
     VALUES ($1, $2, $3, 'queued')
     RETURNING id`,
    [params.id, templateId, auth.session.id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'queued',
    entityType: 'letter_sends',
    entityId: inserted[0]!.id,
    after: { lead_id: params.id, template_id: templateId },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json(inserted[0], { status: 201 });
}
