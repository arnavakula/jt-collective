import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { fetchLeads, type LeadOrder, type LeadSortColumn } from '@/lib/leads-query';

export async function GET(request: Request) {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  const url = new URL(request.url);
  const statuses = url.searchParams.getAll('status');
  const confidence = url.searchParams.get('confidence') ?? undefined;
  const batchId = url.searchParams.get('batch_id') ?? undefined;
  const search = url.searchParams.get('search') ?? undefined;
  const sort = (url.searchParams.get('sort') ?? undefined) as LeadSortColumn | undefined;
  const order = (url.searchParams.get('order') ?? undefined) as LeadOrder | undefined;
  const page = parseInt(url.searchParams.get('page') ?? '1', 10) || 1;

  const result = await fetchLeads({
    statuses: statuses.length > 0 ? statuses : undefined,
    confidence,
    batchId,
    search,
    sort,
    order,
    page,
  });

  return NextResponse.json(result);
}
