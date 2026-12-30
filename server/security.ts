import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from './db.ts';
import { SESSION_TTL_MS } from './config.ts';

const SCRYPT_KEYLEN = 64;
const GENESIS_HASH = '0'.repeat(64);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function sha256String(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function generateEvidenceId(): string {
  const year = new Date().getUTCFullYear();
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `EG-${year}-${hex}`;
}

export function generateReportId(): string {
  const year = new Date().getUTCFullYear();
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `RPT-${year}-${hex}`;
}

export function generateVerificationId(): string {
  const year = new Date().getUTCFullYear();
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `VER-${year}-${hex}`;
}

export function generateEventId(prefix: 'COC' | 'ADM'): string {
  const hex = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `${prefix}-${hex}`;
}

export function createSession(userId: string, role: 'investigator' | 'admin'): {
  token: string;
  expiresAt: string;
} {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256String(rawToken);
  const now = Date.now();
  const createdAt = new Date(now).toISOString();

  // Check custom session TTL setting
  let ttlMs = SESSION_TTL_MS;
  try {
    const row = db
      .prepare('SELECT value_json FROM platform_settings WHERE key = ?')
      .get('session_ttl_hours') as { value_json: string } | undefined;
    if (row) {
      const hours = Number(JSON.parse(row.value_json));
      if (Number.isFinite(hours) && hours >= 1 && hours <= 168) {
        ttlMs = hours * 60 * 60 * 1000;
      }
    }
  } catch {
    // use default
  }

  const expiresAt = new Date(now + ttlMs).toISOString();

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, role, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(tokenHash, userId, role, createdAt, expiresAt);

  return { token: rawToken, expiresAt };
}

export function revokeSession(rawToken: string): void {
  const db = getDb();
  const tokenHash = sha256String(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function revokeAllUserSessions(userId: string): void {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export interface AuthenticatedUser {
  id: string;
  full_name: string;
  email: string;
  role: 'investigator' | 'admin';
  status: 'active' | 'suspended';
  organization: string;
  badge_id: string;
  created_at: string;
  last_login_at: string | null;
}

export function validateSessionToken(rawToken: string): AuthenticatedUser | null {
  const db = getDb();
  const tokenHash = sha256String(rawToken);
  const row = db
    .prepare(`
      SELECT u.id, u.full_name, u.email, u.role, u.status, u.organization, u.badge_id,
             u.created_at, u.last_login_at, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as (AuthenticatedUser & { expires_at: string }) | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  if (row.status !== 'active') {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    role: row.role,
    status: row.status,
    organization: row.organization || '',
    badge_id: row.badge_id || '',
    created_at: row.created_at,
    last_login_at: row.last_login_at,
  };
}

function computeCocEventHash(payload: {
  sequenceNumber: number;
  eventId: string;
  evidenceId: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  detailsJson: string;
  occurredAt: string;
  prevEventHash: string;
}): string {
  const canonical = [
    payload.sequenceNumber,
    payload.eventId,
    payload.evidenceId,
    payload.actorUserId,
    payload.actorRole,
    payload.action,
    payload.detailsJson,
    payload.occurredAt,
    payload.prevEventHash,
  ].join('|');
  return sha256String(canonical);
}

export function appendChainOfCustodyEvent(
  db: DatabaseSync,
  input: {
    evidenceRecordId: string;
    evidenceId: string;
    actorUserId: string;
    actorName: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    details: Record<string, unknown>;
  },
): { eventId: string; sequenceNumber: number; eventHash: string; prevEventHash: string } {
  const last = db
    .prepare(
      'SELECT sequence_number, event_hash FROM chain_of_custody_events ORDER BY sequence_number DESC LIMIT 1',
    )
    .get() as { sequence_number: number; event_hash: string } | undefined;

  const sequenceNumber = last ? last.sequence_number + 1 : 1;
  const prevEventHash = last ? last.event_hash : GENESIS_HASH;
  const id = generateId('coc');
  const eventId = generateEventId('COC');
  const occurredAt = new Date().toISOString();
  const detailsJson = JSON.stringify(input.details);

  const eventHash = computeCocEventHash({
    sequenceNumber,
    eventId,
    evidenceId: input.evidenceId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: input.action,
    detailsJson,
    occurredAt,
    prevEventHash,
  });

  db.prepare(`
    INSERT INTO chain_of_custody_events (
      id, event_id, sequence_number, evidence_record_id, evidence_id,
      actor_user_id, actor_name, actor_email, actor_role, action,
      details_json, occurred_at, prev_event_hash, event_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    eventId,
    sequenceNumber,
    input.evidenceRecordId,
    input.evidenceId,
    input.actorUserId,
    input.actorName,
    input.actorEmail,
    input.actorRole,
    input.action,
    detailsJson,
    occurredAt,
    prevEventHash,
    eventHash,
  );

  return { eventId, sequenceNumber, eventHash, prevEventHash };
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

export function verifyChainOfCustodyIntegrity(evidenceRecordId?: string): ChainIntegrityResult {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT event_id, sequence_number, evidence_record_id, evidence_id,
              actor_user_id, actor_role, action, details_json, occurred_at,
              prev_event_hash, event_hash
       FROM chain_of_custody_events
       ORDER BY sequence_number ASC`,
    )
    .all() as Array<{
    event_id: string;
    sequence_number: number;
    evidence_record_id: string;
    evidence_id: string;
    actor_user_id: string;
    actor_role: string;
    action: string;
    details_json: string;
    occurred_at: string;
    prev_event_hash: string;
    event_hash: string;
  }>;

  let expectedPrev = GENESIS_HASH;
  let matchingCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.prev_event_hash !== expectedPrev) {
      return {
        totalEvents: evidenceRecordId ? matchingCount : rows.length,
        intact: false,
        checkedAt: new Date().toISOString(),
        brokenAtSequence: row.sequence_number,
        brokenEventId: row.event_id,
        reason: 'Previous event hash link mismatch detected',
        latestEventHash: rows[rows.length - 1]?.event_hash ?? null,
      };
    }

    const recomputed = computeCocEventHash({
      sequenceNumber: row.sequence_number,
      eventId: row.event_id,
      evidenceId: row.evidence_id,
      actorUserId: row.actor_user_id,
      actorRole: row.actor_role,
      action: row.action,
      detailsJson: row.details_json,
      occurredAt: row.occurred_at,
      prevEventHash: row.prev_event_hash,
    });

    if (recomputed !== row.event_hash) {
      return {
        totalEvents: evidenceRecordId ? matchingCount : rows.length,
        intact: false,
        checkedAt: new Date().toISOString(),
        brokenAtSequence: row.sequence_number,
        brokenEventId: row.event_id,
        reason: 'Stored event hash does not match recomputed cryptographic hash',
        latestEventHash: rows[rows.length - 1]?.event_hash ?? null,
      };
    }

    if (!evidenceRecordId || row.evidence_record_id === evidenceRecordId) {
      matchingCount++;
    }
    expectedPrev = row.event_hash;
  }

  return {
    totalEvents: evidenceRecordId ? matchingCount : rows.length,
    intact: true,
    checkedAt: new Date().toISOString(),
    brokenAtSequence: null,
    brokenEventId: null,
    reason: null,
    latestEventHash: rows.length > 0 ? rows[rows.length - 1].event_hash : null,
  };
}

function computeAdminAuditHash(payload: {
  sequenceNumber: number;
  auditId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  detailsJson: string;
  occurredAt: string;
  prevEventHash: string;
}): string {
  const canonical = [
    payload.sequenceNumber,
    payload.auditId,
    payload.actorEmail,
    payload.action,
    payload.targetType,
    payload.targetId,
    payload.detailsJson,
    payload.occurredAt,
    payload.prevEventHash,
  ].join('|');
  return sha256String(canonical);
}

export function appendAdminAuditEvent(
  input: {
    actorUserId: string | null;
    actorEmail: string;
    action: string;
    targetType: string;
    targetId?: string;
    details: Record<string, unknown>;
  },
  providedDb?: DatabaseSync,
): void {
  const db = providedDb ?? getDb();
  const last = db
    .prepare(
      'SELECT sequence_number, event_hash FROM admin_audit_events ORDER BY sequence_number DESC LIMIT 1',
    )
    .get() as { sequence_number: number; event_hash: string } | undefined;

  const sequenceNumber = last ? last.sequence_number + 1 : 1;
  const prevEventHash = last ? last.event_hash : GENESIS_HASH;
  const id = generateId('adm');
  const auditId = generateEventId('ADM');
  const occurredAt = new Date().toISOString();
  const targetId = input.targetId ?? '';
  const detailsJson = JSON.stringify(input.details);

  const eventHash = computeAdminAuditHash({
    sequenceNumber,
    auditId,
    actorEmail: input.actorEmail,
    action: input.action,
    targetType: input.targetType,
    targetId,
    detailsJson,
    occurredAt,
    prevEventHash,
  });

  db.prepare(`
    INSERT INTO admin_audit_events (
      id, audit_id, sequence_number, actor_user_id, actor_email,
      action, target_type, target_id, details_json, occurred_at,
      prev_event_hash, event_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    auditId,
    sequenceNumber,
    input.actorUserId,
    input.actorEmail,
    input.action,
    input.targetType,
    targetId,
    detailsJson,
    occurredAt,
    prevEventHash,
    eventHash,
  );
}

export function verifyAdminAuditIntegrity(): ChainIntegrityResult {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT audit_id, sequence_number, actor_email, action, target_type, target_id,
              details_json, occurred_at, prev_event_hash, event_hash
       FROM admin_audit_events
       ORDER BY sequence_number ASC`,
    )
    .all() as Array<{
    audit_id: string;
    sequence_number: number;
    actor_email: string;
    action: string;
    target_type: string;
    target_id: string;
    details_json: string;
    occurred_at: string;
    prev_event_hash: string;
    event_hash: string;
  }>;

  let expectedPrev = GENESIS_HASH;
  for (const row of rows) {
    if (row.prev_event_hash !== expectedPrev) {
      return {
        totalEvents: rows.length,
        intact: false,
        checkedAt: new Date().toISOString(),
        brokenAtSequence: row.sequence_number,
        brokenEventId: row.audit_id,
        reason: 'Admin audit chain link mismatch',
        latestEventHash: rows[rows.length - 1]?.event_hash ?? null,
      };
    }

    const recomputed = computeAdminAuditHash({
      sequenceNumber: row.sequence_number,
      auditId: row.audit_id,
      actorEmail: row.actor_email,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      detailsJson: row.details_json,
      occurredAt: row.occurred_at,
      prevEventHash: row.prev_event_hash,
    });

    if (recomputed !== row.event_hash) {
      return {
        totalEvents: rows.length,
        intact: false,
        checkedAt: new Date().toISOString(),
        brokenAtSequence: row.sequence_number,
        brokenEventId: row.audit_id,
        reason: 'Admin audit hash does not match recomputed value',
        latestEventHash: rows[rows.length - 1]?.event_hash ?? null,
      };
    }

    expectedPrev = row.event_hash;
  }

  return {
    totalEvents: rows.length,
    intact: true,
    checkedAt: new Date().toISOString(),
    brokenAtSequence: null,
    brokenEventId: null,
    reason: null,
    latestEventHash: rows.length > 0 ? rows[rows.length - 1].event_hash : null,
  };
}

export function isAdminEnvConfigured(): boolean {
  const envEmail = (process.env.ADMIN_EMAIL || '').trim();
  const envPass = process.env.ADMIN_INITIAL_PASSWORD || '';
  return envEmail.length > 0 && envPass.length >= 8;
}

export function hasAnyAdminAccount(): boolean {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'")
    .get() as { count: number };
  return row.count > 0;
}

export function syncEnvAdminAccountIfConfigured(): void {
  if (!isAdminEnvConfigured()) return;
  const db = getDb();
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_INITIAL_PASSWORD || '';
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT id, role FROM users WHERE email = ?')
    .get(email) as { id: string; role: string } | undefined;

  if (!existing) {
    const id = generateId('usr');
    db.prepare(`
      INSERT INTO users (id, full_name, email, password_hash, role, status, organization, badge_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 'active', 'TMM Platform Administration', 'ADMIN-001', ?, ?)
    `).run(id, 'Platform Administrator', email, hashPassword(password), now, now);

    appendAdminAuditEvent({
      actorUserId: id,
      actorEmail: email,
      action: 'ADMIN_BOOTSTRAP_FROM_ENV',
      targetType: 'user',
      targetId: id,
      details: { source: 'environment_variable' },
    });
  } else if (existing.role !== 'admin') {
    db.prepare("UPDATE users SET role = 'admin', status = 'active', updated_at = ? WHERE id = ?").run(
      now,
      existing.id,
    );
  }
}

export function recordSystemError(input: {
  route: string;
  method: string;
  statusCode: number;
  message: string;
  userId?: string | null;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO system_errors (id, route, method, status_code, message, user_id, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('err'),
      input.route.slice(0, 200),
      input.method.slice(0, 16),
      input.statusCode,
      input.message.slice(0, 500),
      input.userId ?? null,
      new Date().toISOString(),
    );
  } catch {
    // avoid cascading error
  }
}
