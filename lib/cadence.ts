import { getClient, query } from './db';
import { logAction } from './audit';

export type CadenceResult = {
  firstNoticesQueued: number;
  secondNoticesQueued: number;
  finalNoticesQueued: number;
  archived: number;
};

async function getTemplateIdByType(type: 'first_notice' | 'second_notice' | 'final_notice'): Promise<string | null> {
  const rows = await query<{ id: string }>(
    'SELECT id FROM letter_templates WHERE type = $1 AND is_active = TRUE LIMIT 1',
    [type]
  );
  return rows[0]?.id ?? null;
}

export async function processCadence(): Promise<CadenceResult> {
  const result: CadenceResult = {
    firstNoticesQueued: 0,
    secondNoticesQueued: 0,
    finalNoticesQueued: 0,
    archived: 0,
  };

  const firstId = await getTemplateIdByType('first_notice');
  const secondId = await getTemplateIdByType('second_notice');
  const finalId = await getTemplateIdByType('final_notice');

  const client = await getClient();
  try {
    await client.query('BEGIN');

    // 1. Queue First Notice for newly-ready leads (no existing first_notice send)
    if (firstId) {
      const { rows: firstQueued } = await client.query<{ id: string; lead_id: string }>(
        `INSERT INTO letter_sends (lead_id, template_id, operator_id, status)
         SELECT l.id, $1, NULL, 'queued'
         FROM leads l
         WHERE l.status = 'ready'
           AND NOT EXISTS (
             SELECT 1 FROM letter_sends ls
             WHERE ls.lead_id = l.id AND ls.template_id = $1
           )
         RETURNING id, lead_id`,
        [firstId]
      );
      result.firstNoticesQueued = firstQueued.length;
      for (const row of firstQueued) {
        await client.query(
          `INSERT INTO audit_log (user_id, action, entity_type, entity_id, after_state, notes)
           VALUES (NULL, 'cadence_queued_first_notice', 'letter_sends', $1, $2, 'system cadence')`,
          [row.id, JSON.stringify({ lead_id: row.lead_id, template_id: firstId })]
        );
      }
    }

    // 2. Queue Second Notice 14 days after first notice was mailed
    if (firstId && secondId) {
      const { rows: secondQueued } = await client.query<{ id: string; lead_id: string }>(
        `INSERT INTO letter_sends (lead_id, template_id, operator_id, status)
         SELECT l.id, $2, NULL, 'queued'
         FROM leads l
         JOIN letter_sends first_send
           ON first_send.lead_id = l.id
          AND first_send.template_id = $1
          AND first_send.status = 'mailed'
          AND first_send.sent_at <= NOW() - INTERVAL '14 days'
         WHERE l.status = 'mailed_1st'
           AND NOT EXISTS (
             SELECT 1 FROM letter_sends ls
             WHERE ls.lead_id = l.id AND ls.template_id = $2
           )
         RETURNING id, lead_id`,
        [firstId, secondId]
      );
      result.secondNoticesQueued = secondQueued.length;
      for (const row of secondQueued) {
        await client.query(
          `INSERT INTO audit_log (user_id, action, entity_type, entity_id, after_state, notes)
           VALUES (NULL, 'cadence_queued_second_notice', 'letter_sends', $1, $2, 'system cadence')`,
          [row.id, JSON.stringify({ lead_id: row.lead_id, template_id: secondId })]
        );
      }
    }

    // 3. Queue Final Notice 14 days after second notice was mailed (Day +28 cumulative)
    if (secondId && finalId) {
      const { rows: finalQueued } = await client.query<{ id: string; lead_id: string }>(
        `INSERT INTO letter_sends (lead_id, template_id, operator_id, status)
         SELECT l.id, $2, NULL, 'queued'
         FROM leads l
         JOIN letter_sends second_send
           ON second_send.lead_id = l.id
          AND second_send.template_id = $1
          AND second_send.status = 'mailed'
          AND second_send.sent_at <= NOW() - INTERVAL '14 days'
         WHERE l.status = 'mailed_2nd'
           AND NOT EXISTS (
             SELECT 1 FROM letter_sends ls
             WHERE ls.lead_id = l.id AND ls.template_id = $2
           )
         RETURNING id, lead_id`,
        [secondId, finalId]
      );
      result.finalNoticesQueued = finalQueued.length;
      for (const row of finalQueued) {
        await client.query(
          `INSERT INTO audit_log (user_id, action, entity_type, entity_id, after_state, notes)
           VALUES (NULL, 'cadence_queued_final_notice', 'letter_sends', $1, $2, 'system cadence')`,
          [row.id, JSON.stringify({ lead_id: row.lead_id, template_id: finalId })]
        );
      }
    }

    // 4. Auto-archive 14 days after final notice was mailed (Day +42 cumulative)
    if (finalId) {
      const { rows: archived } = await client.query<{ id: string }>(
        `UPDATE leads
         SET status = 'no_response', updated_at = NOW()
         WHERE status = 'mailed_final'
           AND id IN (
             SELECT lead_id FROM letter_sends
             WHERE template_id = $1
               AND status = 'mailed'
               AND sent_at <= NOW() - INTERVAL '14 days'
           )
         RETURNING id`,
        [finalId]
      );
      result.archived = archived.length;
      for (const row of archived) {
        await client.query(
          `INSERT INTO audit_log (user_id, action, entity_type, entity_id, before_state, after_state, notes)
           VALUES (NULL, 'cadence_auto_archived', 'leads', $1, $2, $3, 'system cadence — 14 days after final notice')`,
          [
            row.id,
            JSON.stringify({ status: 'mailed_final' }),
            JSON.stringify({ status: 'no_response' }),
          ]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // Best-effort: surface a single audit summary entry too.
  await logAction({
    userId: null,
    action: 'cadence_run',
    entityType: 'system',
    entityId: '00000000-0000-0000-0000-000000000000',
    after: result as unknown as object,
    notes: 'cadence engine run',
  }).catch(() => undefined);

  return result;
}
