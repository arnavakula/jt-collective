-- JT Collective CRM — initial schema
-- All 11 core tables plus indexes.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'employee')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  invited_by UUID REFERENCES users(id),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- user_invites
CREATE TABLE IF NOT EXISTS user_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  token TEXT UNIQUE NOT NULL,
  invited_by UUID NOT NULL REFERENCES users(id),
  method TEXT NOT NULL CHECK (method IN ('email_link', 'set_now')),
  temp_password_hash TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- batches
CREATE TABLE IF NOT EXISTS batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code TEXT UNIQUE NOT NULL,
  run_date DATE NOT NULL,
  record_count INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  error_message TEXT,
  triggered_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- leads
CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fl_property_id TEXT UNIQUE NOT NULL,
  property_type TEXT,
  reported_by TEXT,
  value DECIMAL(12, 2),
  owner_name TEXT NOT NULL,
  original_address TEXT,
  confirmed_address TEXT,
  confirmed_phone TEXT,
  confidence TEXT CHECK (confidence IN ('HIGH', 'MID', 'LOW')),
  status TEXT NOT NULL DEFAULT 'scraped' CHECK (status IN (
    'scraped', 'enriching', 'ready', 'mailed_1st', 'mailed_2nd',
    'mailed_final', 'responded', 'signed', 'claim_filed', 'paid',
    'closed', 'archived', 'no_response', 'deceased'
  )),
  deceased BOOLEAN NOT NULL DEFAULT FALSE,
  batch_id UUID REFERENCES batches(id),
  assigned_to UUID REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- letter_templates
CREATE TABLE IF NOT EXISTS letter_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('first_notice', 'second_notice', 'final_notice')),
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  cadence_day INTEGER NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- letter_sends
CREATE TABLE IF NOT EXISTS letter_sends (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id),
  template_id UUID NOT NULL REFERENCES letter_templates(id),
  sent_at TIMESTAMPTZ,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  operator_id UUID NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'printed', 'mailed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- calls
CREATE TABLE IF NOT EXISTS calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID REFERENCES leads(id),
  line TEXT NOT NULL CHECK (line IN ('jt', 'turner', 'other')),
  answered_by UUID NOT NULL REFERENCES users(id),
  call_direction TEXT NOT NULL DEFAULT 'inbound' CHECK (call_direction IN ('inbound', 'outbound')),
  call_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  callback_required BOOLEAN NOT NULL DEFAULT FALSE,
  callback_due_at TIMESTAMPTZ,
  callback_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- agreements
CREATE TABLE IF NOT EXISTS agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL UNIQUE REFERENCES leads(id),
  fee_percent DECIMAL(5,2) NOT NULL CHECK (fee_percent <= 30),
  claim_amount DECIMAL(12,2) NOT NULL,
  fee_amount DECIMAL(12,2) GENERATED ALWAYS AS (claim_amount * fee_percent / 100) STORED,
  net_amount DECIMAL(12,2) GENERATED ALWAYS AS (claim_amount - (claim_amount * fee_percent / 100)) STORED,
  ssn_tin_encrypted TEXT,
  claimant_signed_at TIMESTAMPTZ,
  signed_pdf_path TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- claims
CREATE TABLE IF NOT EXISTS claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES agreements(id),
  submitted_at TIMESTAMPTZ,
  state_claim_number TEXT,
  status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN (
    'preparing', 'submitted', 'under_review', 'additional_docs_requested',
    'approved', 'paid', 'denied', 'closed'
  )),
  status_notes TEXT,
  payout_amount DECIMAL(12,2),
  payout_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- documents
CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id),
  doc_type TEXT NOT NULL CHECK (doc_type IN (
    'government_id', 'proof_of_address', 'signed_agreement',
    'death_certificate', 'probate_document', 'other'
  )),
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- audit_log
CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  before_state JSONB,
  after_state JSONB,
  ip_address TEXT,
  notes TEXT
);
-- No UPDATE or DELETE allowed on audit_log — enforce via app layer and DB role.

-- Indexes
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS idx_leads_batch_id ON leads(batch_id);
CREATE INDEX IF NOT EXISTS idx_leads_assigned_to ON leads(assigned_to);
CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_letter_sends_lead ON letter_sends(lead_id);
CREATE INDEX IF NOT EXISTS idx_calls_lead ON calls(lead_id);
CREATE INDEX IF NOT EXISTS idx_calls_callback ON calls(callback_required, callback_due_at)
  WHERE callback_required = TRUE AND callback_completed = FALSE;

-- Migration bookkeeping
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
