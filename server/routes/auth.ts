import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import {
  appendAdminAuditEvent,
  createSession,
  generateId,
  hasAnyAdminAccount,
  hashPassword,
  isAdminEnvConfigured,
  recordSystemError,
  revokeAllUserSessions,
  revokeSession,
  sha256String,
  verifyPassword,
} from '../security.ts';
import { PASSWORD_RESET_TTL_MS } from '../config.ts';
import { isEmailServiceConfigured, sendPasswordResetEmail } from '../mailer.ts';
import { requireAuth, type AuthRequest } from '../middleware.ts';

const router = Router();

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(180),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain at least one letter.')
    .regex(/[0-9]/, 'Password must contain at least one number.'),
  organization: z.string().trim().max(140).optional().default(''),
  badgeId: z.string().trim().max(60).optional().default(''),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.').max(128),
});

const adminSetupSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email('Please enter a valid administrator email.').max(180),
  password: z
    .string()
    .min(10, 'Administrator password must be at least 10 characters long.')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain at least one letter.')
    .regex(/[0-9]/, 'Password must contain at least one number.'),
  organization: z.string().trim().max(140).optional().default('TMM Platform Administration'),
});

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  organization: z.string().trim().max(140).optional().default(''),
  badgeId: z.string().trim().max(60).optional().default(''),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters long.')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain at least one letter.')
    .regex(/[0-9]/, 'Password must contain at least one number.'),
});

const forgotSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

const resetSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters long.')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain at least one letter.')
    .regex(/[0-9]/, 'Password must contain at least one number.'),
});

function getSettingBoolean(key: string, fallback: boolean): boolean {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT value_json FROM platform_settings WHERE key = ?')
      .get(key) as { value_json: string } | undefined;
    if (!row) return fallback;
    return Boolean(JSON.parse(row.value_json));
  } catch {
    return fallback;
  }
}

function getSettingNumber(key: string, fallback: number): number {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT value_json FROM platform_settings WHERE key = ?')
      .get(key) as { value_json: string } | undefined;
    if (!row) return fallback;
    const n = Number(JSON.parse(row.value_json));
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

router.get('/status', (_req, res) => {
  const adminExists = hasAnyAdminAccount();
  const envConfigured = isAdminEnvConfigured();
  res.json({
    adminSetupRequired: !adminExists && !envConfigured,
    envAdminConfigured: envConfigured,
    emailServiceConfigured: isEmailServiceConfigured(),
    allowInvestigatorRegistration: getSettingBoolean('allow_investigator_registration', true),
    maxFileSizeMb: getSettingNumber('max_file_size_mb', 50),
  });
});

router.post('/register', (req, res) => {
  if (!getSettingBoolean('allow_investigator_registration', true)) {
    res.status(403).json({
      error: 'New investigator registrations are currently paused by the platform administrator.',
    });
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  const { fullName, email, password, organization, badgeId } = parsed.data;
  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }

  const now = new Date().toISOString();
  const id = generateId('usr');
  const passwordHash = hashPassword(password);

  // Role is hardcoded to 'investigator' on the server — clients cannot elevate privileges.
  db.prepare(`
    INSERT INTO users (id, full_name, email, password_hash, role, status, organization, badge_id, created_at, updated_at, last_login_at)
    VALUES (?, ?, ?, ?, 'investigator', 'active', ?, ?, ?, ?, ?)
  `).run(id, fullName, email, passwordHash, organization, badgeId, now, now, now);

  appendAdminAuditEvent({
    actorUserId: id,
    actorEmail: email,
    action: 'INVESTIGATOR_REGISTERED',
    targetType: 'user',
    targetId: id,
    details: { organization: organization || null },
  });

  const session = createSession(id, 'investigator');
  res.status(201).json({
    token: session.token,
    expiresAt: session.expiresAt,
    user: {
      id,
      full_name: fullName,
      email,
      role: 'investigator',
      status: 'active',
      organization,
      badge_id: badgeId,
      created_at: now,
      last_login_at: now,
    },
  });
});

router.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login credentials.' });
    return;
  }

  const { email, password } = parsed.data;
  const db = getDb();
  const user = db
    .prepare(`
      SELECT id, full_name, email, password_hash, role, status, organization, badge_id, created_at, last_login_at
      FROM users WHERE email = ?
    `)
    .get(email) as
    | {
        id: string;
        full_name: string;
        email: string;
        password_hash: string;
        role: 'investigator' | 'admin';
        status: 'active' | 'suspended';
        organization: string;
        badge_id: string;
        created_at: string;
        last_login_at: string | null;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (user.role !== 'investigator') {
    res.status(403).json({
      error: 'Administrator accounts must sign in through the separate Administrator Login portal.',
    });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({
      error: 'This investigator account has been suspended. Please contact a platform administrator.',
    });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, user.id);

  const session = createSession(user.id, 'investigator');
  res.json({
    token: session.token,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      status: user.status,
      organization: user.organization || '',
      badge_id: user.badge_id || '',
      created_at: user.created_at,
      last_login_at: now,
    },
  });
});

// One-time secure first-run Admin Setup endpoint; permanently locked once an admin exists
// or ADMIN_EMAIL + ADMIN_INITIAL_PASSWORD environment variables are configured.
router.post('/admin/setup', (req, res) => {
  if (isAdminEnvConfigured()) {
    res.status(403).json({
      error: 'Administrator account is managed by server environment configuration.',
    });
    return;
  }

  const parsed = adminSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup data.' });
    return;
  }

  try {
    const result = withTransaction((db) => {
      const countRow = db
        .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'")
        .get() as { count: number };
      if (countRow.count > 0) {
        const err = new Error('ADMIN_ALREADY_CLAIMED');
        throw err;
      }

      const { fullName, email, password, organization } = parsed.data;
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        const err = new Error('EMAIL_EXISTS');
        throw err;
      }

      const id = generateId('usr');
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO users (id, full_name, email, password_hash, role, status, organization, badge_id, created_at, updated_at, last_login_at)
        VALUES (?, ?, ?, ?, 'admin', 'active', ?, 'ADMIN-001', ?, ?, ?)
      `).run(id, fullName, email, hashPassword(password), organization, now, now, now);

      appendAdminAuditEvent(
        {
          actorUserId: id,
          actorEmail: email,
          action: 'ADMIN_INITIAL_SETUP_CLAIMED',
          targetType: 'user',
          targetId: id,
          details: { source: 'first_run_setup' },
        },
        db,
      );

      return { id, fullName, email, organization, now };
    });

    const session = createSession(result.id, 'admin');
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: result.id,
        full_name: result.fullName,
        email: result.email,
        role: 'admin',
        status: 'active',
        organization: result.organization,
        badge_id: 'ADMIN-001',
        created_at: result.now,
        last_login_at: result.now,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ADMIN_ALREADY_CLAIMED') {
      res.status(403).json({
        error: 'Initial administrator setup has already been completed and is permanently locked.',
      });
      return;
    }
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({
        error: 'That email address is already registered to an investigator account.',
      });
      return;
    }
    res.status(500).json({ error: 'Failed to complete administrator setup.' });
  }
});

router.post('/admin/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
    return;
  }

  const { email, password } = parsed.data;
  const db = getDb();
  const user = db
    .prepare(`
      SELECT id, full_name, email, password_hash, role, status, organization, badge_id, created_at, last_login_at
      FROM users WHERE email = ?
    `)
    .get(email) as
    | {
        id: string;
        full_name: string;
        email: string;
        password_hash: string;
        role: 'investigator' | 'admin';
        status: 'active' | 'suspended';
        organization: string;
        badge_id: string;
        created_at: string;
        last_login_at: string | null;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    appendAdminAuditEvent({
      actorUserId: null,
      actorEmail: email,
      action: 'ADMIN_LOGIN_FAILED',
      targetType: 'auth',
      details: { reason: 'invalid_credentials' },
    });
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  if (user.role !== 'admin') {
    appendAdminAuditEvent({
      actorUserId: user.id,
      actorEmail: email,
      action: 'ADMIN_LOGIN_DENIED_NON_ADMIN',
      targetType: 'auth',
      targetId: user.id,
      details: { role: user.role },
    });
    res.status(403).json({
      error: 'Access denied. This account does not have administrator privileges.',
    });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({ error: 'This administrator account is suspended.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, user.id);

  appendAdminAuditEvent({
    actorUserId: user.id,
    actorEmail: user.email,
    action: 'ADMIN_LOGIN_SUCCESS',
    targetType: 'user',
    targetId: user.id,
    details: {},
  });

  const session = createSession(user.id, 'admin');
  res.json({
    token: session.token,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      status: user.status,
      organization: user.organization || '',
      badge_id: user.badge_id || '',
      created_at: user.created_at,
      last_login_at: now,
    },
  });
});

router.post('/logout', requireAuth, (req: AuthRequest, res) => {
  if (req.authToken) {
    revokeSession(req.authToken);
  }
  if (req.user?.role === 'admin') {
    appendAdminAuditEvent({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      action: 'ADMIN_LOGOUT',
      targetType: 'user',
      targetId: req.user.id,
      details: {},
    });
  }
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

router.patch('/profile', requireAuth, (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE users SET full_name = ?, organization = ?, badge_id = ?, updated_at = ?
    WHERE id = ?
  `).run(parsed.data.fullName, parsed.data.organization, parsed.data.badgeId, now, req.user!.id);

  const updated = db
    .prepare(`
      SELECT id, full_name, email, role, status, organization, badge_id, created_at, last_login_at
      FROM users WHERE id = ?
    `)
    .get(req.user!.id);

  res.json({ user: updated });
});

router.post('/change-password', requireAuth, (req: AuthRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
    return;
  }

  const db = getDb();
  const row = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { password_hash: string } | undefined;

  if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(parsed.data.newPassword),
    now,
    req.user!.id,
  );

  // Revoke other active sessions while issuing a fresh one
  revokeAllUserSessions(req.user!.id);
  const nextSession = createSession(req.user!.id, req.user!.role);

  if (req.user!.role === 'admin') {
    appendAdminAuditEvent({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'ADMIN_PASSWORD_CHANGED',
      targetType: 'user',
      targetId: req.user!.id,
      details: {},
    });
  }

  res.json({
    ok: true,
    token: nextSession.token,
    expiresAt: nextSession.expiresAt,
  });
});

function resolvePublicBaseUrl(req: {
  headers: Record<string, string | string[] | undefined>;
  protocol: string;
  get: (name: string) => string | undefined;
}): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && configured !== 'MY_APP_URL') {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall back to request headers
    }
  }

  const forwardedProto = req.headers['x-forwarded-proto'];
  const protoRaw = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  const proto = protoRaw?.split(',')[0]?.trim().toLowerCase() === 'https' ? 'https' : req.protocol === 'https' ? 'https' : 'http';

  const forwardedHost = req.headers['x-forwarded-host'];
  const hostRaw = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
  const host = (hostRaw?.split(',')[0] || req.get('host') || 'localhost:3000').trim();

  // Only allow safe hostname characters
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host) ? host : 'localhost:3000';
  return `${proto}://${safeHost}`;
}

router.post('/forgot-password', async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid registered email address.' });
    return;
  }

  if (!isEmailServiceConfigured()) {
    recordSystemError({
      route: '/api/auth/forgot-password',
      method: 'POST',
      statusCode: 503,
      message: 'Password reset requested while SMTP email service is not configured.',
    });
    res.status(503).json({
      error:
        'Password reset email delivery is not configured yet. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in server secrets (for Gmail, use smtp.gmail.com and a Google App Password) to send reset emails.',
    });
    return;
  }

  const db = getDb();
  const user = db
    .prepare('SELECT id, full_name, email, role, status FROM users WHERE email = ?')
    .get(parsed.data.email) as
    | { id: string; full_name: string; email: string; role: 'investigator' | 'admin'; status: string }
    | undefined;

  // Return uniform acceptance message when SMTP is configured to prevent account enumeration
  if (!user || user.status !== 'active') {
    res.json({
      ok: true,
      message:
        'If an active account matches that email address, a password reset link has been sent. Please check your inbox and spam folder.',
    });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256String(rawToken);
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + PASSWORD_RESET_TTL_MS).toISOString();

  // Insert the new reset token first; only invalidate prior unused tokens after SMTP accepts delivery
  db.prepare(`
    INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, used_at)
    VALUES (?, ?, ?, ?, NULL)
  `).run(tokenHash, user.id, createdAt, expiresAt);

  const baseUrl = resolvePublicBaseUrl(req);
  const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

  try {
    await sendPasswordResetEmail({
      to: user.email,
      recipientName: user.full_name,
      resetUrl,
      expiresMinutes: Math.round(PASSWORD_RESET_TTL_MS / 60000),
      accountRole: user.role,
    });

    db.prepare(
      'UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL AND token_hash != ?',
    ).run(createdAt, user.id, tokenHash);

    if (user.role === 'admin') {
      appendAdminAuditEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'ADMIN_PASSWORD_RESET_EMAIL_SENT',
        targetType: 'user',
        targetId: user.id,
        details: {},
      });
    }

    res.json({
      ok: true,
      message:
        'Password reset email sent. Please open the single-use link in your inbox (or spam folder) within 30 minutes.',
    });
  } catch (err) {
    // Roll back only the newly created token if the email could not be delivered
    try {
      db.prepare('DELETE FROM password_resets WHERE token_hash = ?').run(tokenHash);
    } catch {
      // ignore cleanup failure
    }
    const errMessage = err instanceof Error ? err.message : 'SMTP delivery failed';
    recordSystemError({
      route: '/api/auth/forgot-password',
      method: 'POST',
      statusCode: 502,
      message: `Password reset email delivery failed: ${errMessage}`,
      userId: user.id,
    });
    res.status(502).json({
      error:
        'Failed to deliver the password reset email through the configured mail server. Verify SMTP credentials (for Gmail, confirm an App Password is used) and try again.',
    });
  }
});

router.get('/reset-password/validate', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token || token.length < 16 || token.length > 256) {
    res.status(400).json({ valid: false, error: 'This password reset link is missing or malformed.' });
    return;
  }

  const db = getDb();
  const tokenHash = sha256String(token);
  const resetRow = db
    .prepare(`
      SELECT pr.expires_at, pr.used_at, u.email, u.role, u.status
      FROM password_resets pr
      JOIN users u ON u.id = pr.user_id
      WHERE pr.token_hash = ?
    `)
    .get(tokenHash) as
    | { expires_at: string; used_at: string | null; email: string; role: 'investigator' | 'admin'; status: string }
    | undefined;

  if (!resetRow) {
    res.status(400).json({ valid: false, error: 'This password reset link is invalid.' });
    return;
  }
  if (resetRow.used_at) {
    res.status(400).json({
      valid: false,
      error: 'This password reset link has already been used. Please request a new reset email.',
    });
    return;
  }
  if (new Date(resetRow.expires_at).getTime() <= Date.now()) {
    res.status(400).json({
      valid: false,
      error: 'This password reset link has expired. Please request a new reset email.',
    });
    return;
  }
  if (resetRow.status !== 'active') {
    res.status(403).json({
      valid: false,
      error: 'This account is suspended. Please contact a platform administrator.',
    });
    return;
  }

  res.json({
    valid: true,
    role: resetRow.role,
    expiresAt: resetRow.expires_at,
  });
});

router.post('/reset-password', (req, res) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }

  const tokenHash = sha256String(parsed.data.token);
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  let resetResult: { role: 'investigator' | 'admin' };
  try {
    resetResult = withTransaction((tx) => {
      const resetRow = tx
        .prepare(`
          SELECT pr.token_hash, pr.user_id, pr.expires_at, pr.used_at, u.email, u.role, u.status
          FROM password_resets pr
          JOIN users u ON u.id = pr.user_id
          WHERE pr.token_hash = ?
        `)
        .get(tokenHash) as
        | {
            token_hash: string;
            user_id: string;
            expires_at: string;
            used_at: string | null;
            email: string;
            role: 'investigator' | 'admin';
            status: string;
          }
        | undefined;

      if (!resetRow || resetRow.used_at || new Date(resetRow.expires_at).getTime() <= nowMs) {
        throw new Error('TOKEN_INVALID');
      }
      if (resetRow.status !== 'active') {
        throw new Error('USER_SUSPENDED');
      }

      const consume = tx
        .prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
        .run(now, tokenHash);
      if (Number(consume.changes) !== 1) {
        throw new Error('TOKEN_INVALID');
      }

      tx.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        hashPassword(parsed.data.newPassword),
        now,
        resetRow.user_id,
      );
      tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(resetRow.user_id);

      appendAdminAuditEvent(
        {
          actorUserId: resetRow.user_id,
          actorEmail: resetRow.email,
          action:
            resetRow.role === 'admin'
              ? 'ADMIN_PASSWORD_RESET_COMPLETED'
              : 'INVESTIGATOR_PASSWORD_RESET_COMPLETED',
          targetType: 'user',
          targetId: resetRow.user_id,
          details: {},
        },
        tx,
      );

      return { role: resetRow.role };
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'USER_SUSPENDED') {
      res.status(403).json({ error: 'This account is suspended and cannot reset its password.' });
      return;
    }
    if (err instanceof Error && err.message === 'TOKEN_INVALID') {
      res.status(400).json({ error: 'This password reset link is invalid, already used, or expired.' });
      return;
    }
    throw err;
  }

  res.json({
    ok: true,
    role: resetResult.role,
    message: 'Password updated successfully. Redirecting you to Sign In…',
  });
});

export default router;
