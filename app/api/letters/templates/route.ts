import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/api-auth';
import { query } from '@/lib/db';
import type { LetterTemplate } from '@/types';

export async function GET(): Promise<NextResponse> {
  const auth = await requireSession();
  if ('response' in auth) return auth.response;

  const rows = await query<LetterTemplate>(
    `SELECT id, name, type, subject, body_html, cadence_day, is_active, created_at, updated_at
     FROM letter_templates
     WHERE is_active = TRUE
     ORDER BY cadence_day ASC`
  );
  return NextResponse.json({ templates: rows });
}
