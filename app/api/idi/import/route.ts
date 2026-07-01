import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getRequestIp } from '@/lib/request-ip';
import { parseSheet } from '@/lib/import/parse';
import { applyRows } from '@/lib/idi/match';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });

  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'file is required' }, { status: 400 });
  }
  const dryRun = form.get('dryRun') !== 'false';
  const sheetName = typeof form.get('sheet') === 'string' ? (form.get('sheet') as string) : undefined;

  let parsed;
  try {
    parsed = parseSheet(Buffer.from(await file.arrayBuffer()), { sheetName });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }

  const summary = await applyRows(parsed.rows, {
    mode: 'idi',
    dryRun,
    userId: auth.session.id,
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({
    dryRun,
    sheetName: parsed.sheetName,
    skippedRows: parsed.skipped,
    unmappedHeaders: parsed.unmappedHeaders,
    summary,
  });
}
