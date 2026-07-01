export type UserRole = 'admin' | 'employee';
export type UserStatus = 'active' | 'inactive';

export interface User {
  id: string;
  email: string;
  password_hash: string | null;
  first_name: string;
  last_name: string;
  role: UserRole;
  status: UserStatus;
  must_change_password: boolean;
  invited_by: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export type InviteMethod = 'email_link' | 'set_now';

export interface UserInvite {
  id: string;
  email: string;
  token: string;
  invited_by: string;
  method: InviteMethod;
  temp_password_hash: string | null;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export type BatchStatus = 'running' | 'completed' | 'failed';

export interface Batch {
  id: string;
  batch_code: string;
  run_date: string;
  record_count: number;
  status: BatchStatus;
  error_message: string | null;
  triggered_by: string | null;
  created_at: string;
  updated_at: string;
}

export type LeadConfidence = 'HIGH' | 'MID' | 'LOW';

export type LeadStatus =
  | 'scraped'
  | 'enriching'
  | 'ready'
  | 'mailed_1st'
  | 'mailed_2nd'
  | 'mailed_final'
  | 'responded'
  | 'signed'
  | 'claim_filed'
  | 'paid'
  | 'closed'
  | 'archived'
  | 'no_response'
  | 'deceased';

export interface Lead {
  id: string;
  fl_property_id: string;
  property_type: string | null;
  reported_by: string | null;
  value: string | null;
  owner_name: string;
  original_address: string | null;
  confirmed_address: string | null;
  confirmed_phone: string | null;
  confidence: LeadConfidence | null;
  status: LeadStatus;
  deceased: boolean;
  batch_id: string | null;
  assigned_to: string | null;
  notes: string | null;
  heir_name: string | null;
  heir_relationship: string | null;
  verified_at: string | null;
  verification_source: VerificationSource | null;
  created_at: string;
  updated_at: string;
}

export type VerificationSource = 'idi' | 'manual' | 'import';

export type LetterTemplateType = 'first_notice' | 'second_notice' | 'final_notice';

export interface LetterTemplate {
  id: string;
  name: string;
  type: LetterTemplateType;
  subject: string;
  body_html: string;
  cadence_day: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type LetterSendStatus = 'queued' | 'printed' | 'mailed';

export interface LetterSend {
  id: string;
  lead_id: string;
  template_id: string;
  sent_at: string | null;
  queued_at: string;
  operator_id: string;
  status: LetterSendStatus;
  created_at: string;
}

export type CallLine = 'jt' | 'turner' | 'other';
export type CallDirection = 'inbound' | 'outbound';

export interface Call {
  id: string;
  lead_id: string | null;
  line: CallLine;
  answered_by: string;
  call_direction: CallDirection;
  call_at: string;
  notes: string | null;
  callback_required: boolean;
  callback_due_at: string | null;
  callback_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface Agreement {
  id: string;
  lead_id: string;
  fee_percent: string;
  claim_amount: string;
  fee_amount: string;
  net_amount: string;
  ssn_tin_encrypted: string | null;
  claimant_signed_at: string | null;
  signed_pdf_path: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type ClaimStatus =
  | 'preparing'
  | 'submitted'
  | 'under_review'
  | 'additional_docs_requested'
  | 'approved'
  | 'paid'
  | 'denied'
  | 'closed';

export interface Claim {
  id: string;
  agreement_id: string;
  submitted_at: string | null;
  state_claim_number: string | null;
  status: ClaimStatus;
  status_notes: string | null;
  payout_amount: string | null;
  payout_date: string | null;
  created_at: string;
  updated_at: string;
}

export type DocumentType =
  | 'government_id'
  | 'proof_of_address'
  | 'signed_agreement'
  | 'death_certificate'
  | 'probate_document'
  | 'other';

export interface DocumentRecord {
  id: string;
  lead_id: string;
  doc_type: DocumentType;
  file_name: string;
  file_path: string;
  uploaded_by: string;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  user_id: string | null;
  timestamp: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  ip_address: string | null;
  notes: string | null;
}
