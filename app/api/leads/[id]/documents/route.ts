import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import { uploadFile, isStorageConfigured } from '@/lib/storage';
import { logAction } from '@/lib/audit';
import { getRequestIp } from '@/lib/request-ip';
import type { DocumentType, DocumentRecord } from '@/types';

const VALID_DOC_TYPES = new Set<DocumentType>([
  'government_id',
  'proof_of_address',
  'signed_agreement',
  'death_certificate',
  'probate_document',
  'other',
]);

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: 'Document storage is not configured (set GCS_BUCKET_NAME)' },
      { status: 503 }
    );
  }

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });

  const file = form.get('file');
  const docType = form.get('doc_type');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'file is required' }, { status: 400 });
  }
  if (typeof docType !== 'string' || !VALID_DOC_TYPES.has(docType as DocumentType)) {
    return NextResponse.json({ error: 'Invalid doc_type' }, { status: 400 });
  }

  const leadExists = await query<{ id: string }>('SELECT id FROM leads WHERE id = $1', [params.id]);
  if (leadExists.length === 0) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const { path } = await uploadFile(
    buffer,
    file.name,
    `lead-documents/${params.id}`,
    file.type || 'application/octet-stream'
  );

  const inserted = await query<DocumentRecord>(
    `INSERT INTO documents (lead_id, doc_type, file_name, file_path, uploaded_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [params.id, docType, file.name, path, auth.session.id]
  );

  await logAction({
    userId: auth.session.id,
    action: 'uploaded',
    entityType: 'documents',
    entityId: inserted[0]!.id,
    after: { doc_type: docType, file_name: file.name },
    ipAddress: getRequestIp(request),
    notes: `lead=${params.id}`,
  });

  return NextResponse.json(inserted[0], { status: 201 });
}
