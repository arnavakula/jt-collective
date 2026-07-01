import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getClient, query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import { buildIdiWorkbook, type IdiExportLead } from '@/lib/idi/export';
import type { LeadStatus } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const EXPORTABLE_STATUSES = new Set<LeadStatus>(['scraped', 'enriching', 'ready']);

// POST (not GET) so the lead status transition isn't triggered by link prefetch.
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  let body: { status?: unknown; batchId?: unknown; limit?: unknown; markEnriching?: unknown };
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const status = typeof body.status === 'string' && EXPORTABLE_STATUSES.has(body.status as LeadStatus)
    ? (body.status as LeadStatus)
    : 'scraped';
  const batchId = typeof body.batchId === 'string' ? body.batchId : null;
  const limit = typeof body.limit === 'number' && body.limit > 0 ? Math.floor(body.limit) : 5000;
  const markEnriching = body.markEnriching !== false;

  const leads = await query<IdiExportLead & { id: string }>(
    `SELECT id, fl_property_id, owner_name, original_address, value, property_type, reported_by
       FROM leads
      WHERE status = $1
        AND ($2::uuid IS NULL OR batch_id = $2)
      ORDER BY value DESC NULLS LAST
      LIMIT $3`,
    [status, batchId, limit]
  );

  if (leads.length === 0) {
    return NextResponse.json({ error: 'No leads match the selected status/batch' }, { status: 404 });
  }

  // Transition scraped → enriching (sent to IDI) for the exported leads.
  if (markEnriching && status === 'scraped') {
    const ids = leads.map((l) => l.id);
    const client = await getClient();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE leads SET status = 'enriching', updated_at = NOW()
          WHERE id = ANY($1::uuid[]) AND status = 'scraped'`,
        [ids]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    const ip = getRequestIp(request);
    for (const l of leads) {
      await logAction({
        userId: auth.session.id,
        action: 'lead_exported_to_idi',
        entityType: 'leads',
        entityId: l.id,
        before: { status: 'scraped' },
        after: { status: 'enriching' },
        ipAddress: ip,
      });
    }
  }

  const buffer = buildIdiWorkbook(leads);
  const dateSlug = new Date().toISOString().slice(0, 10);
  const fileName = `idi-export-${dateSlug}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'X-Export-Count': String(leads.length),
    },
  });
}
