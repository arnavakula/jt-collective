import { query } from './db';
import { logAction } from './audit';
import type { RepresentativeInfo } from './settings-shared';

export {
  REP_KEYS,
  REP_LICENSE_TYPES,
  isRepInfoComplete,
} from './settings-shared';
export type { RepKey, RepLicenseType, RepresentativeInfo } from './settings-shared';

export async function loadAllSettings(): Promise<Record<string, string>> {
  const rows = await query<{ key: string; value: string }>(
    'SELECT key, value FROM settings'
  );
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export async function loadRepInfo(): Promise<RepresentativeInfo> {
  const settings = await loadAllSettings();
  return {
    name: settings.REP_NAME ?? '',
    address: settings.REP_ADDRESS ?? '',
    email: settings.REP_EMAIL ?? '',
    phone: settings.REP_PHONE ?? '',
    licenseNumber: settings.REP_LICENSE_NUMBER ?? '',
    licenseType: settings.REP_LICENSE_TYPE ?? '',
  };
}

export async function setSettings(
  updates: Record<string, string>,
  userId: string
): Promise<void> {
  const entries = Object.entries(updates);
  if (entries.length === 0) return;
  for (const [key, value] of entries) {
    await query(
      `INSERT INTO settings (key, value, updated_by, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (key) DO UPDATE SET
         value = EXCLUDED.value,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [key, value, userId]
    );
  }
  await logAction({
    userId,
    action: 'updated',
    entityType: 'settings',
    entityId: '00000000-0000-0000-0000-000000000000',
    after: updates,
  });
}
