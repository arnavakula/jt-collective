import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getRequestIp } from '@/lib/request-ip';
import { logAction } from '@/lib/audit';
import { bulkImportFromSource } from '@/lib/import/fetch';

export const runtime = 'nodejs';
// Streaming keeps memory bounded; allow a long window for a large fetch. For a
// giant one-time load, prefer the CLI (scripts/import-bulk.ts) via the proxy.
export const maxDuration = 3600;

/**
 * On-demand automated import: fetch the configured official data source and run
 * it through the bulk engine — no manual upload. Backs the "Fetch latest leads"
 * button on the Leads page.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  let dryRun = false;
  try {
    const body = (await request.json()) as { dryRun?: unknown };
    dryRun = body?.dryRun === true;
  } catch {
    // no body → commit
  }

  try {
    const { batchId, summary, sourceUrl } = await bulkImportFromSource({
      userId: auth.session.id,
      dryRun,
    });
    if (batchId) {
      await logAction({
        userId: auth.session.id,
        action: 'bulk_fetch',
        entityType: 'batches',
        entityId: batchId,
        after: { inserted: summary.inserted, updated: summary.updated, sourceUrl },
        ipAddress: getRequestIp(request),
        notes: 'auto-fetch import (on demand)',
      });
    }
    return NextResponse.json({ ok: true, dryRun, summary });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }
}
