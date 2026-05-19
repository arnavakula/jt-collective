import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import type { CallDirection, CallLine } from '@/types';

const PAGE_SIZE = 50;
const VALID_LINES: CallLine[] = ['jt', 'turner', 'other'];
const VALID_DIRECTIONS: CallDirection[] = ['inbound', 'outbound'];

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  const url = new URL(request.url);
  const callbackPending = url.searchParams.get('callback_pending');
  const line = url.searchParams.get('line');
  const direction = url.searchParams.get('direction');
  const leadId = url.searchParams.get('lead_id');
  const fromDate = url.searchParams.get('from_date');
  const toDate = url.searchParams.get('to_date');
  const hasCallback = url.searchParams.get('has_callback');
  const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);

  const filters: string[] = [];
  const params: unknown[] = [];

  if (callbackPending === 'true') {
    filters.push('c.callback_required = TRUE');
    filters.push('c.callback_completed = FALSE');
  }
  if (line && (VALID_LINES as string[]).includes(line)) {
    params.push(line);
    filters.push(`c.line = $${params.length}`);
  }
  if (direction && (VALID_DIRECTIONS as string[]).includes(direction)) {
    params.push(direction);
    filters.push(`c.call_direction = $${params.length}`);
  }
  if (leadId) {
    params.push(leadId);
    filters.push(`c.lead_id = $${params.length}`);
  }
  if (fromDate) {
    params.push(fromDate);
    filters.push(`c.call_at >= $${params.length}`);
  }
  if (toDate) {
    params.push(toDate);
    filters.push(`c.call_at <= $${params.length}`);
  }
  if (hasCallback === 'true') filters.push('c.callback_required = TRUE');
  if (hasCallback === 'false') filters.push('c.callback_required = FALSE');

  const where = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';
  params.push(PAGE_SIZE, (page - 1) * PAGE_SIZE);

  const rows = await query(
    `SELECT c.*,
            l.owner_name AS lead_owner_name,
            l.value AS lead_value,
            l.status AS lead_status,
            (u.first_name || ' ' || u.last_name) AS answered_by_name
       FROM calls c
       LEFT JOIN leads l ON c.lead_id = l.id
       LEFT JOIN users u ON c.answered_by = u.id
       ${where}
       ORDER BY c.call_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return NextResponse.json({ rows, page });
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  let body: {
    line?: unknown;
    answered_by?: unknown;
    call_at?: unknown;
    notes?: unknown;
    lead_id?: unknown;
    call_direction?: unknown;
    callback_required?: unknown;
    callback_due_at?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const line = typeof body.line === 'string' ? body.line : '';
  if (!(VALID_LINES as string[]).includes(line)) {
    return NextResponse.json({ error: 'line must be jt, turner, or other' }, { status: 400 });
  }

  const answeredBy = typeof body.answered_by === 'string' ? body.answered_by : '';
  if (!answeredBy) {
    return NextResponse.json({ error: 'answered_by is required' }, { status: 400 });
  }
  if (auth.session.role !== 'admin' && answeredBy !== auth.session.id) {
    return NextResponse.json(
      { error: 'Employees may only log calls answered by themselves' },
      { status: 403 }
    );
  }

  const callAtRaw = typeof body.call_at === 'string' ? body.call_at : '';
  const callAt = callAtRaw ? new Date(callAtRaw) : new Date();
  if (Number.isNaN(callAt.getTime())) {
    return NextResponse.json({ error: 'call_at is not a valid date' }, { status: 400 });
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (notes.length < 10) {
    return NextResponse.json(
      { error: 'notes must be at least 10 characters' },
      { status: 400 }
    );
  }

  const direction =
    typeof body.call_direction === 'string' && (VALID_DIRECTIONS as string[]).includes(body.call_direction)
      ? (body.call_direction as CallDirection)
      : 'inbound';

  const leadId = typeof body.lead_id === 'string' && body.lead_id ? body.lead_id : null;
  if (leadId) {
    const leadRows = await query<{ id: string }>('SELECT id FROM leads WHERE id = $1', [leadId]);
    if (leadRows.length === 0) {
      return NextResponse.json({ error: 'lead_id not found' }, { status: 404 });
    }
  }

  const userRows = await query<{ id: string; status: string }>(
    'SELECT id, status FROM users WHERE id = $1',
    [answeredBy]
  );
  if (userRows.length === 0) {
    return NextResponse.json({ error: 'answered_by user not found' }, { status: 404 });
  }

  const callbackRequired = body.callback_required === true;
  let callbackDueAt: Date | null = null;
  if (callbackRequired) {
    if (typeof body.callback_due_at !== 'string' || !body.callback_due_at) {
      return NextResponse.json(
        { error: 'callback_due_at is required when callback_required is true' },
        { status: 400 }
      );
    }
    callbackDueAt = new Date(body.callback_due_at);
    if (Number.isNaN(callbackDueAt.getTime())) {
      return NextResponse.json({ error: 'callback_due_at is not a valid date' }, { status: 400 });
    }
    if (callbackDueAt.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: 'callback_due_at must be in the future' },
        { status: 400 }
      );
    }
  }

  const inserted = await query(
    `INSERT INTO calls
       (lead_id, line, answered_by, call_direction, call_at, notes,
        callback_required, callback_due_at, callback_completed)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE)
     RETURNING *`,
    [
      leadId,
      line,
      answeredBy,
      direction,
      callAt.toISOString(),
      notes,
      callbackRequired,
      callbackDueAt?.toISOString() ?? null,
    ]
  );
  const created = inserted[0]!;

  await logAction({
    userId: auth.session.id,
    action: 'created',
    entityType: 'calls',
    entityId: created.id as string,
    after: {
      lead_id: leadId,
      line,
      call_direction: direction,
      callback_required: callbackRequired,
      callback_due_at: callbackDueAt?.toISOString() ?? null,
    },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json(created, { status: 201 });
}
