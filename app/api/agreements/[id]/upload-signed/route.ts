import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import { uploadFile, isStorageConfigured } from '@/lib/storage';
import type { Agreement } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: 'Document storage is not configured (set GCS_BUCKET_NAME)' },
      { status: 503 }
    );
  }

  const existing = await query<Agreement>('SELECT * FROM agreements WHERE id = $1', [params.id]);
  if (existing.length === 0) {
    return NextResponse.json({ error: 'Agreement not found' }, { status: 404 });
  }
  const agreement = existing[0]!;

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'file is required' }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const { path } = await uploadFile(
    buffer,
    file.name,
    `agreements/${agreement.lead_id}/signed`,
    file.type || 'application/pdf'
  );

  const updated = await query<Agreement>(
    `UPDATE agreements
        SET signed_pdf_path = $1,
            claimant_signed_at = NOW(),
            updated_at = NOW()
      WHERE id = $2
      RETURNING *`,
    [path, params.id]
  );

  await query(
    "UPDATE leads SET status = 'signed', updated_at = NOW() WHERE id = $1 AND status NOT IN ('claim_filed','paid','closed','deceased')",
    [agreement.lead_id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'signed_uploaded',
    entityType: 'agreements',
    entityId: agreement.id,
    after: { signed_pdf_path: path },
    ipAddress: getRequestIp(request),
  });

  return NextResponse.json({ agreement: updated[0] });
}
