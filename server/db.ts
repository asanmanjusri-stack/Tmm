import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DB_PATH, ensureStorageDirectories } from './config.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  ensureStorageDirectories();
  const dbDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  initializeSchema(db);
  dbInstance = db;
  return db;
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('investigator', 'admin')) DEFAULT 'investigator',
      status TEXT NOT NULL CHECK (status IN ('active', 'suspended')) DEFAULT 'active',
      organization TEXT DEFAULT '',
      badge_id TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('investigator', 'admin')),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS evidence_records (
      id TEXT PRIMARY KEY,
      evidence_id TEXT NOT NULL UNIQUE,
      owner_id TEXT NOT NULL,
      title TEXT NOT NULL,
      case_reference TEXT DEFAULT '',
      description TEXT DEFAULT '',
      original_filename TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('image', 'video', 'audio', 'document')),
      detected_mime TEXT NOT NULL,
      format_label TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      latest_status TEXT NOT NULL CHECK (latest_status IN ('unverified', 'MATCH', 'MISMATCH')) DEFAULT 'unverified',
      registered_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_evidence_owner ON evidence_records(owner_id);
    CREATE INDEX IF NOT EXISTS idx_evidence_category ON evidence_records(category);
    CREATE INDEX IF NOT EXISTS idx_evidence_status ON evidence_records(latest_status);
    CREATE INDEX IF NOT EXISTS idx_evidence_registered ON evidence_records(registered_at);

    CREATE TABLE IF NOT EXISTS evidence_storage_refs (
      id TEXT PRIMARY KEY,
      evidence_record_id TEXT NOT NULL UNIQUE,
      storage_key TEXT NOT NULL UNIQUE,
      storage_backend TEXT NOT NULL DEFAULT 'private_local_vault',
      byte_length INTEGER NOT NULL,
      stored_at TEXT NOT NULL,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS evidence_hashes (
      id TEXT PRIMARY KEY,
      evidence_record_id TEXT NOT NULL UNIQUE,
      algorithm TEXT NOT NULL DEFAULT 'SHA-256',
      sha256_hash TEXT NOT NULL,
      computed_at TEXT NOT NULL,
      recorded_by_user_id TEXT NOT NULL,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE RESTRICT,
      FOREIGN KEY (recorded_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS evidence_metadata (
      id TEXT PRIMARY KEY,
      evidence_record_id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      fields_json TEXT NOT NULL,
      missing_fields_json TEXT NOT NULL,
      unsupported_notes_json TEXT NOT NULL,
      extracted_at TEXT NOT NULL,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS evidence_shares (
      id TEXT PRIMARY KEY,
      evidence_record_id TEXT NOT NULL,
      shared_with_user_id TEXT NOT NULL,
      shared_by_user_id TEXT NOT NULL,
      permission TEXT NOT NULL CHECK (permission IN ('view', 'verify')) DEFAULT 'view',
      granted_at TEXT NOT NULL,
      UNIQUE (evidence_record_id, shared_with_user_id),
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE CASCADE,
      FOREIGN KEY (shared_with_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (shared_by_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS evidence_access_grants (
      id TEXT PRIMARY KEY,
      evidence_record_id TEXT NOT NULL,
      admin_user_id TEXT NOT NULL,
      granted_by_user_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE CASCADE,
      FOREIGN KEY (admin_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (granted_by_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS verification_attempts (
      id TEXT PRIMARY KEY,
      verification_id TEXT NOT NULL UNIQUE,
      evidence_record_id TEXT NOT NULL,
      evidence_id TEXT NOT NULL,
      verified_by_user_id TEXT NOT NULL,
      submitted_filename TEXT NOT NULL,
      submitted_mime TEXT NOT NULL,
      submitted_size_bytes INTEGER NOT NULL,
      reference_sha256 TEXT NOT NULL,
      computed_sha256 TEXT NOT NULL,
      result TEXT NOT NULL CHECK (result IN ('MATCH', 'MISMATCH')),
      metadata_diff_json TEXT NOT NULL,
      explanation TEXT NOT NULL,
      verified_at TEXT NOT NULL,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE RESTRICT,
      FOREIGN KEY (verified_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_verifications_evidence ON verification_attempts(evidence_record_id);
    CREATE INDEX IF NOT EXISTS idx_verifications_user ON verification_attempts(verified_by_user_id);
    CREATE INDEX IF NOT EXISTS idx_verifications_date ON verification_attempts(verified_at);

    CREATE TABLE IF NOT EXISTS chain_of_custody_events (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL UNIQUE,
      sequence_number INTEGER NOT NULL UNIQUE,
      evidence_record_id TEXT NOT NULL,
      evidence_id TEXT NOT NULL,
      actor_user_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      details_json TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      prev_event_hash TEXT NOT NULL,
      event_hash TEXT NOT NULL,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE RESTRICT,
      FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_coc_evidence ON chain_of_custody_events(evidence_record_id, sequence_number);

    CREATE TABLE IF NOT EXISTS pdf_reports (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL UNIQUE,
      verification_attempt_id TEXT NOT NULL,
      evidence_record_id TEXT NOT NULL,
      evidence_id TEXT NOT NULL,
      generated_by_user_id TEXT NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      file_size_bytes INTEGER NOT NULL,
      report_sha256 TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      FOREIGN KEY (verification_attempt_id) REFERENCES verification_attempts(id) ON DELETE RESTRICT,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE RESTRICT,
      FOREIGN KEY (generated_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS admin_audit_events (
      id TEXT PRIMARY KEY,
      audit_id TEXT NOT NULL UNIQUE,
      sequence_number INTEGER NOT NULL UNIQUE,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT DEFAULT '',
      details_json TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      prev_event_hash TEXT NOT NULL,
      event_hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by_user_id TEXT
    );

    CREATE TABLE IF NOT EXISTS system_errors (
      id TEXT PRIMARY KEY,
      route TEXT NOT NULL,
      method TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      message TEXT NOT NULL,
      user_id TEXT,
      occurred_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ela_analyses (
      id TEXT PRIMARY KEY,
      evidence_record_id TEXT NOT NULL,
      evidence_id TEXT NOT NULL,
      performed_by_user_id TEXT NOT NULL,
      quality INTEGER NOT NULL,
      scale_factor INTEGER NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      mean_error REAL NOT NULL,
      max_error REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (evidence_record_id) REFERENCES evidence_records(id) ON DELETE RESTRICT,
      FOREIGN KEY (performed_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    -- Database-level immutability triggers protecting reference hashes & audit logs
    CREATE TRIGGER IF NOT EXISTS trg_block_update_evidence_hashes
    BEFORE UPDATE ON evidence_hashes
    BEGIN
      SELECT RAISE(ABORT, 'Protected reference hashes cannot be modified');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_block_delete_evidence_hashes
    BEFORE DELETE ON evidence_hashes
    BEGIN
      SELECT RAISE(ABORT, 'Protected reference hashes cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_block_update_coc_events
    BEFORE UPDATE ON chain_of_custody_events
    BEGIN
      SELECT RAISE(ABORT, 'Chain-of-custody events are append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_block_delete_coc_events
    BEFORE DELETE ON chain_of_custody_events
    BEGIN
      SELECT RAISE(ABORT, 'Chain-of-custody events cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_block_update_admin_audit
    BEFORE UPDATE ON admin_audit_events
    BEGIN
      SELECT RAISE(ABORT, 'Administrative audit events are append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_block_delete_admin_audit
    BEFORE DELETE ON admin_audit_events
    BEGIN
      SELECT RAISE(ABORT, 'Administrative audit events cannot be deleted');
    END;
  `);

  // Seed default platform settings if absent
  const upsertSetting = db.prepare(`
    INSERT OR IGNORE INTO platform_settings (key, value_json, updated_at, updated_by_user_id)
    VALUES (?, ?, ?, NULL)
  `);
  const now = new Date().toISOString();
  upsertSetting.run('max_file_size_mb', JSON.stringify(50), now);
  upsertSetting.run('session_ttl_hours', JSON.stringify(24), now);
  upsertSetting.run('allow_investigator_registration', JSON.stringify(true), now);
  upsertSetting.run('ela_default_quality', JSON.stringify(90), now);
  upsertSetting.run('ela_default_scale', JSON.stringify(15), now);
  upsertSetting.run('require_admin_grant_for_content', JSON.stringify(true), now);
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}
