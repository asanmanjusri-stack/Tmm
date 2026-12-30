export type UserRole = 'investigator' | 'admin';
export type AccountStatus = 'active' | 'suspended';
export type EvidenceCategory = 'image' | 'video' | 'audio' | 'document';
export type VerificationStatus = 'unverified' | 'MATCH' | 'MISMATCH';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  organization: string;
  badge_id: string;
  created_at: string;
  last_login_at: string | null;
}

export interface AuthStatus {
  adminSetupRequired: boolean;
  envAdminConfigured: boolean;
  emailServiceConfigured: boolean;
  allowInvestigatorRegistration: boolean;
  maxFileSizeMb: number;
}

export interface MetadataField {
  key: string;
  label: string;
  value: string;
  group: 'file' | 'timestamps' | 'device' | 'media' | 'document' | 'exif';
}

export interface ExtractedMetadata {
  status: 'available' | 'partial' | 'unavailable';
  summary: Record<string, string>;
  fields: MetadataField[];
  missingFields: string[];
  unsupportedNotes: string[];
  extractedAt: string;
}

export interface MetadataDiffItem {
  label: string;
  originalValue: string;
  submittedValue: string;
  status: 'identical' | 'modified' | 'missing_in_copy' | 'added_in_copy';
}

export interface EvidenceListItem {
  id: string;
  evidence_id: string;
  owner_id: string;
  owner_name: string;
  title: string;
  case_reference: string;
  original_filename: string;
  category: EvidenceCategory;
  detected_mime: string;
  format_label: string;
  file_size_bytes: number;
  latest_status: VerificationStatus;
  registered_at: string;
  sha256_hash: string;
  verification_count: number;
  report_count: number;
}

export interface EvidenceFootprint {
  id: string;
  evidence_id: string;
  title: string;
  case_reference: string;
  description: string;
  original_filename: string;
  category: EvidenceCategory;
  detected_mime: string;
  format_label: string;
  file_size_bytes: number;
  latest_status: VerificationStatus;
  registered_at: string;
  owner_name: string;
  owner_email: string;
  owner_org: string;
  storage_backend: string;
  storage_reference: string;
  stored_at: string;
  sha256_hash: string;
  algorithm: string;
  hash_computed_at: string;
  ela_supported: boolean;
  is_owner: boolean;
  permission: 'owner' | 'view' | 'verify';
  metadata: ExtractedMetadata;
}

export interface VerificationAttemptRecord {
  id: string;
  verification_id: string;
  evidence_id: string;
  evidence_title?: string;
  category?: EvidenceCategory;
  format_label?: string;
  submitted_filename: string;
  submitted_mime: string;
  submitted_size_bytes: number;
  reference_sha256: string;
  computed_sha256: string;
  result: 'MATCH' | 'MISMATCH';
  metadata_diff?: MetadataDiffItem[];
  explanation?: string;
  verified_at: string;
  verifier_name?: string;
  verifier_email?: string;
  report_id?: string | null;
  report_size_bytes?: number | null;
}

export interface CustodyEvent {
  event_id: string;
  sequence_number: number;
  evidence_id?: string;
  evidence_title?: string;
  actor_name: string;
  actor_email: string;
  actor_role: string;
  action: string;
  details: Record<string, unknown>;
  occurred_at: string;
  prev_event_hash: string;
  event_hash: string;
}

export interface ChainIntegrityResult {
  totalEvents: number;
  intact: boolean;
  checkedAt: string;
  brokenAtSequence: number | null;
  brokenEventId: string | null;
  reason: string | null;
  latestEventHash: string | null;
}

export interface ElaAnalysisRecord {
  id: string;
  evidence_id?: string;
  quality: number;
  scale_factor: number;
  mean_error: number;
  max_error: number;
  created_at: string;
  performed_by_name?: string;
}

export interface PdfReportRecord {
  id: string;
  report_id: string;
  evidence_id: string;
  evidence_title: string;
  original_filename: string;
  verification_id: string;
  result: 'MATCH' | 'MISMATCH';
  verified_at: string;
  file_size_bytes: number;
  report_sha256: string;
  generated_at: string;
}

export interface AdminUserRow {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  organization: string;
  badge_id: string;
  created_at: string;
  last_login_at: string | null;
  evidence_count: number;
  verification_count: number;
}

export interface AdminAuditEvent {
  audit_id: string;
  sequence_number: number;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
  occurred_at: string;
  prev_event_hash: string;
  event_hash: string;
}
