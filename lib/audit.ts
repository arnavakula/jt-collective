import { query } from './db';

export type LogActionParams = {
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: object;
  after?: object;
  ipAddress?: string;
  notes?: string;
};

export async function logAction(params: LogActionParams): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_log
         (user_id, action, entity_type, entity_id, before_state, after_state, ip_address, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        params.userId,
        params.action,
        params.entityType,
        params.entityId,
        params.before ? JSON.stringify(params.before) : null,
        params.after ? JSON.stringify(params.after) : null,
        params.ipAddress ?? null,
        params.notes ?? null,
      ]
    );
  } catch (err) {
    console.error('[audit] failed to write log entry', err);
  }
}
