import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { query } from '@/lib/db';

type BatchRow = {
  id: string;
  batch_code: string;
  run_date: string;
  status: string;
  record_count: number | null;
  error_message: string | null;
  created_at: string;
};

export async function GET() {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  const rows = await query<BatchRow>(
    `SELECT id, batch_code, run_date, status, record_count, error_message, created_at
       FROM batches
      ORDER BY created_at DESC
      LIMIT 10`
  );
  return NextResponse.json({ batches: rows });
}
