import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { loadAllSettings, REP_KEYS, REP_LICENSE_TYPES, setSettings } from '@/lib/settings';

export async function GET(): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;
  const settings = await loadAllSettings();
  return NextResponse.json({ settings });
}

export async function PATCH(request: Request): Promise<NextResponse> {
  const auth = await requireAdmin();
  if ('response' in auth) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const updates: Record<string, string> = {};
  for (const key of REP_KEYS) {
    if (key in body) {
      const value = body[key];
      if (typeof value !== 'string') {
        return NextResponse.json({ error: `${key} must be a string` }, { status: 400 });
      }
      if (key === 'REP_LICENSE_TYPE' && value && !(REP_LICENSE_TYPES as readonly string[]).includes(value)) {
        return NextResponse.json(
          { error: `REP_LICENSE_TYPE must be one of: ${REP_LICENSE_TYPES.join(', ')}` },
          { status: 400 }
        );
      }
      updates[key] = value.trim();
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No settings supplied' }, { status: 400 });
  }

  await setSettings(updates, auth.session.id);
  const settings = await loadAllSettings();
  return NextResponse.json({ settings });
}
