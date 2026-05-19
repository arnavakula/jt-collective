-- Letters & cadence — make operator_id nullable so the cadence engine
-- can queue system-generated letter sends (no human operator).
ALTER TABLE letter_sends ALTER COLUMN operator_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_letter_sends_status_queued
  ON letter_sends(status)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS idx_letter_sends_template ON letter_sends(template_id);
