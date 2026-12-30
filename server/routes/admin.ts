import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import { EVIDENCE_FILES_DIR, resolveSafePath } from '../config.ts';
import {
  appendAdminAuditEvent,
  appendChainOfCustodyEvent,
  generateId,
  hashPassword,
  revokeAllUserSessions,
  verifyAdminAuditIntegrity,
  verifyChainOfCustodyIntegrity,
} from '../security.ts';
import { requireAdmin, type AuthRequest } from '../middleware.ts';

const router = Router();

// Protect every route in this router with strict server-side Admin RBAC
router.use(requireAdmin);

router.get('/overview', (_req, res) => {
  const db = getDb();

  const invTotal = db
    .prepare("SELECT COUNT(*) as total FROM users WHERE role = 'investigator'")
    .get() as { total: number };
  const invActive = db
    .prepare("SELECT COUNT(*) as total FROM users WHERE role = 'investigator' AND status = 'active'")
    .get() as { total: number };
  const invSuspended = db
    .prepare("SELECT COUNT(*) as total FROM users WHERE role = 'investigator' AND status = 'suspended'")
    .get() as { total: number };
  const adminTotal = db
    .prepare("SELECT COUNT(*) as total FROM users WHERE role = 'admin'")
    .get() as { total: number };

  const evTotal = db
    .prepare('SELECT COUNT(*) as total FROM evidence_records')
    .get() as { total: number };
  const verTotal = db
    .prepare('SELECT COUNT(*) as total FROM verification_attempts')
    .get() as { total: number };
  const verMatch = db
    .prepare("SELECT COUNT(*) as total FROM verification_attempts WHERE result = 'MATCH'")
    .get() as { total: number };
  const verMismatch = db
    .prepare("SELECT COUNT(*) as total FROM verification_attempts WHERE result = 'MISMATCH'")
    .get() as { total: number };
  const reportsTotal = db
    .prepare('SELECT COUNT(*) as total FROM pdf_reports')
    .get() as { total: number };
  const errTotal = db
    .prepare('SELECT COUNT(*) as total FROM system_errors')
    .get() as { total: number };

  const categoryBreakdown = db
    .prepare('SELECT category, COUNT(*) as count FROM evidence_records GROUP BY category')
    .all() as Array<{ category: string; count: number }>;

  const recentActivity = db
    .prepare(`
      SELECT audit_id, sequence_number, actor_email, action, target_type, target_id, details_json, occurred_at
      FROM admin_audit_events
      ORDER BY sequence_number DESC
      LIMIT 12
    `)
    .all()
    .map((row) => {
      const r = row as Record<string, unknown>;
      return { ...r, details: JSON.parse((r.details_json as string) || '{}') };
    });

  const cocIntegrity = verifyChainOfCustodyIntegrity();
  const auditIntegrity = verifyAdminAuditIntegrity();

  res.json({
    counts: {
      totalInvestigators: invTotal.total,
      activeInvestigators: invActive.total,
      suspendedInvestigators: invSuspended.total,
      totalAdmins: adminTotal.total,
      totalEvidence: evTotal.total,
      totalVerifications: verTotal.total,
      matches: verMatch.total,
      mismatches: verMismatch.total,
      reportsGenerated: reportsTotal.total,
      systemErrors: errTotal.total,
    },
    categoryBreakdown,
    recentActivity,
    integrity: {
      chainOfCustody: cocIntegrity,
      adminAudit: auditIntegrity,
    },
  });
});

router.get('/users', (req, res) => {
  const db = getDb();
  const roleFilter = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  const clauses: string[] = ['1=1'];
  const params: string[] = [];

  if (roleFilter === 'investigator' || roleFilter === 'admin') {
    clauses.push('u.role = ?');
    params.push(roleFilter);
  }
  if (statusFilter === 'active' || statusFilter === 'suspended') {
    clauses.push('u.status = ?');
    params.push(statusFilter);
  }
  if (q) {
    clauses.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.organization LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  const users = db
    .prepare(`
      SELECT u.id, u.full_name, u.email, u.role, u.status, u.organization, u.badge_id,
             u.created_at, u.last_login_at,
             (SELECT COUNT(*) FROM evidence_records er WHERE er.owner_id = u.id) as evidence_count,
             (SELECT COUNT(*) FROM verification_attempts va WHERE va.verified_by_user_id = u.id) as verification_count
      FROM users u
      WHERE ${clauses.join(' AND ')}
      ORDER BY u.created_at DESC
    `)
    .all(...params);

  res.json({ users });
});

const statusSchema = z.object({
  status: z.enum(['active', 'suspended']),
});

router.patch('/users/:userId/status', (req: AuthRequest, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid account status.' });
    return;
  }

  const targetId = req.params.userId;
  if (targetId === req.user!.id && parsed.data.status === 'suspended') {
    res.status(400).json({ error: 'You cannot suspend your own administrator account.' });
    return;
  }

  const db = getDb();
  const target = db
    .prepare('SELECT id, email, role, status FROM users WHERE id = ?')
    .get(targetId) as { id: string; email: string; role: string; status: string } | undefined;

  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  const now = new Date().toISOString();
  withTransaction((tx) => {
    tx.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(
      parsed.data.status,
      now,
      targetId,
    );

    if (parsed.data.status === 'suspended') {
      tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }

    appendAdminAuditEvent(
      {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: parsed.data.status === 'suspended' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_ACTIVATED',
        targetType: 'user',
        targetId,
        details: { targetEmail: target.email, previousStatus: target.status, role: target.role },
      },
      tx,
    );
  });

  if (parsed.data.status === 'suspended') {
    revokeAllUserSessions(targetId);
  }

  res.json({ ok: true, status: parsed.data.status });
});

const createAdminSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(180),
  password: z
    .string()
    .min(10, 'Administrator password must be at least 10 characters long.')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must include a letter.')
    .regex(/[0-9]/, 'Password must include a number.'),
  organization: z.string().trim().max(140).optional().default('TMM Platform Administration'),
});

router.post('/users/admin', (req: AuthRequest, res) => {
  const parsed = createAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid administrator details.' });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(parsed.data.email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }

  const id = generateId('usr');
  const now = new Date().toISOString();
  withTransaction((tx) => {
    tx.prepare(`
      INSERT INTO users (id, full_name, email, password_hash, role, status, organization, badge_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 'active', ?, 'ADMIN', ?, ?)
    `).run(id, parsed.data.fullName, parsed.data.email, hashPassword(parsed.data.password), parsed.data.organization, now, now);

    appendAdminAuditEvent(
      {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'ADMIN_ACCOUNT_CREATED',
        targetType: 'user',
        targetId: id,
        details: { createdAdminEmail: parsed.data.email },
      },
      tx,
    );
  });

  res.status(201).json({
    ok: true,
    user: {
      id,
      full_name: parsed.data.fullName,
      email: parsed.data.email,
      role: 'admin',
      status: 'active',
      created_at: now,
    },
  });
});

// Metadata-only evidence activity overview (no private file contents exposed without explicit grant!)
router.get('/evidence-activity', (req: AuthRequest, res) => {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(`
      SELECT er.evidence_id, er.category, er.format_label, er.file_size_bytes,
             er.latest_status, er.registered_at,
             u.full_name as owner_name, u.email as owner_email,
             (SELECT COUNT(*) FROM verification_attempts va WHERE va.evidence_record_id = er.id) as verification_count,
             (SELECT COUNT(*) FROM pdf_reports pr WHERE pr.evidence_record_id = er.id) as report_count,
             EXISTS (
               SELECT 1 FROM evidence_access_grants g
               WHERE g.evidence_record_id = er.id
                 AND g.admin_user_id = ?
                 AND g.revoked_at IS NULL
                 AND g.expires_at > ?
             ) as has_content_grant
      FROM evidence_records er
      JOIN users u ON u.id = er.owner_id
      ORDER BY er.registered_at DESC
      LIMIT 100
    `)
    .all(req.user!.id, nowIso);

  res.json({ items: rows });
});

// Enforces explicit investigator-granted access before an admin can download private evidence bytes
router.get('/evidence/:evidenceId/download', (req: AuthRequest, res) => {
  const db = getDb();
  const nowIso = new Date().toISOString();

  const record = db
    .prepare(`
      SELECT er.id, er.evidence_id, er.original_filename, er.detected_mime, esr.storage_key
      FROM evidence_records er
      JOIN evidence_storage_refs esr ON esr.evidence_record_id = er.id
      WHERE er.evidence_id = ?
    `)
    .get(req.params.evidenceId) as
    | {
        id: string;
        evidence_id: string;
        original_filename: string;
        detected_mime: string;
        storage_key: string;
      }
    | undefined;

  if (!record) {
    res.status(404).json({ error: 'Evidence record not found.' });
    return;
  }

  const grant = db
    .prepare(`
      SELECT id, reason, expires_at FROM evidence_access_grants
      WHERE evidence_record_id = ? AND admin_user_id = ? AND revoked_at IS NULL AND expires_at > ?
      LIMIT 1
    `)
    .get(record.id, req.user!.id, nowIso) as { id: string; reason: string; expires_at: string } | undefined;

  if (!grant) {
    appendAdminAuditEvent({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'ADMIN_EVIDENCE_CONTENT_DENIED',
      targetType: 'evidence',
      targetId: record.evidence_id,
      details: { reason: 'no_active_owner_grant' },
    });
    res.status(403).json({
      error:
        'Explicit investigator permission is required to download private evidence contents. Ask the owning investigator to grant time-bound administrator access from their Evidence Footprint page.',
    });
    return;
  }

  const filePath = resolveSafePath(EVIDENCE_FILES_DIR, record.storage_key);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Evidence file not found in vault.' });
    return;
  }

  withTransaction((tx) => {
    appendChainOfCustodyEvent(tx, {
      evidenceRecordId: record.id,
      evidenceId: record.evidence_id,
      actorUserId: req.user!.id,
      actorName: req.user!.full_name,
      actorEmail: req.user!.email,
      actorRole: 'admin',
      action: 'ADMIN_AUTHORIZED_ACCESS',
      details: { grantId: grant.id, reason: grant.reason },
    });

    appendAdminAuditEvent(
      {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'ADMIN_AUTHORIZED_EVIDENCE_DOWNLOAD',
        targetType: 'evidence',
        targetId: record.evidence_id,
        details: { grantId: grant.id },
      },
      tx,
    );
  });

  res.setHeader('Content-Type', record.detected_mime);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${record.original_filename.replace(/["\r\n]/g, '_')}"`,
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

router.get('/audit-logs', (_req, res) => {
  const db = getDb();
  const logs = db
    .prepare(`
      SELECT audit_id, sequence_number, actor_email, action, target_type, target_id,
             details_json, occurred_at, prev_event_hash, event_hash
      FROM admin_audit_events
      ORDER BY sequence_number DESC
      LIMIT 200
    `)
    .all()
    .map((row) => {
      const r = row as Record<string, unknown>;
      return { ...r, details: JSON.parse((r.details_json as string) || '{}') };
    });

  const integrity = verifyAdminAuditIntegrity();
  res.json({ logs, integrity });
});

router.get('/system-errors', (_req, res) => {
  const db = getDb();
  const errors = db
    .prepare('SELECT id, route, method, status_code, message, user_id, occurred_at FROM system_errors ORDER BY occurred_at DESC LIMIT 100')
    .all();
  res.json({ errors });
});

router.get('/chain-check', (_req, res) => {
  res.json({
    chainOfCustody: verifyChainOfCustodyIntegrity(),
    adminAudit: verifyAdminAuditIntegrity(),
  });
});

router.get('/settings', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT key, value_json, updated_at FROM platform_settings')
    .all() as Array<{ key: string; value_json: string; updated_at: string }>;

  const settings: Record<string, unknown> = {};
  for (const row of rows) {
    settings[row.key] = JSON.parse(row.value_json);
  }
  res.json({ settings });
});

const settingsSchema = z.object({
  max_file_size_mb: z.number().int().min(1).max(200).optional(),
  session_ttl_hours: z.number().int().min(1).max(168).optional(),
  allow_investigator_registration: z.boolean().optional(),
  ela_default_quality: z.number().int().min(50).max(98).optional(),
  ela_default_scale: z.number().int().min(5).max(40).optional(),
});

router.patch('/settings', (req: AuthRequest, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings payload.' });
    return;
  }

  const now = new Date().toISOString();
  withTransaction((tx) => {
    const stmt = tx.prepare(`
      INSERT INTO platform_settings (key, value_json, updated_at, updated_by_user_id)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by_user_id = excluded.updated_by_user_id
    `);
    for (const [key, val] of Object.entries(parsed.data)) {
      if (val !== undefined) {
        stmt.run(key, JSON.stringify(val), now, req.user!.id);
      }
    }

    appendAdminAuditEvent(
      {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'PLATFORM_SETTINGS_UPDATED',
        targetType: 'settings',
        targetId: 'global',
        details: parsed.data,
      },
      tx,
    );
  });

  res.json({ ok: true });
});

export default router;
