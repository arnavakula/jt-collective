import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const serviceUrl = process.env.SCRAPER_SERVICE_URL;
  const secret = process.env.SCRAPER_SECRET;
  if (!serviceUrl || !secret) {
    return NextResponse.json(
      { error: 'Scraper service is not configured' },
      { status: 500 }
    );
  }

  let scraperResponse: { batchId?: string; error?: string };
  try {
    const res = await fetch(`${serviceUrl.replace(/\/$/, '')}/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-scraper-secret': secret,
      },
      body: JSON.stringify({ triggeredBy: auth.session.id }),
    });
    scraperResponse = (await res.json().catch(() => ({}))) as typeof scraperResponse;
    if (!res.ok) {
      return NextResponse.json(
        { error: scraperResponse.error ?? `Scraper responded ${res.status}` },
        { status: 502 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: `Could not reach scraper: ${(err as Error).message}` },
      { status: 502 }
    );
  }

  if (scraperResponse.batchId) {
    await logAction({
      userId: auth.session.id,
      action: 'scrape_triggered',
      entityType: 'batches',
      entityId: scraperResponse.batchId,
      ipAddress: getRequestIp(request),
    });
  }

  return NextResponse.json({
    message: 'Scrape run started',
    batchId: scraperResponse.batchId,
  });
}
