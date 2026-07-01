-- IDI verification & bulk import — heirs and verification provenance.
-- IDI returns the heir / current contact (often a different person than the
-- original owner) plus the address to actually mail. We reuse the existing
-- confirmed_address / confirmed_phone columns for the current mailing address
-- and add the heir + provenance fields here.

ALTER TABLE leads ADD COLUMN IF NOT EXISTS heir_name TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS heir_relationship TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS verification_source TEXT
  CHECK (verification_source IN ('idi', 'manual', 'import'));
