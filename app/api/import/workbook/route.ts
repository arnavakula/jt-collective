import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getRequestIp } from '@/lib/request-ip';
import { importWorkbook } from '@/lib/import/workbook';

export const runtime = 'nodejs';
export const maxDuration = 300;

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

  try {
    const summary = await importWorkbook(Buffer.from(await file.arrayBuffer()), {
      dryRun,
      userId: auth.session.id,
      ipAddress: getRequestIp(request),
    });
    return NextResponse.json({ dryRun, ...summary });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
