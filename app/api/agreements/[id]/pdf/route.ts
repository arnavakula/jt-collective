import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { getSignedUrl } from '@/lib/storage';

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;
  void auth;

  const rows = await query<{ signed_pdf_path: string | null }>(
    'SELECT signed_pdf_path FROM agreements WHERE id = $1',
    [params.id]
  );
  if (rows.length === 0) {
    return NextResponse.json({ error: 'Agreement not found' }, { status: 404 });
  }
  const path = rows[0]?.signed_pdf_path;
  if (!path) {
    return NextResponse.json({ error: 'Signed PDF has not been uploaded yet' }, { status: 404 });
  }

  const signedUrl = await getSignedUrl(path);
  return NextResponse.json({ url: signedUrl, path });
}
