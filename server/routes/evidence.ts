import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { getDb, withTransaction } from '../db.ts';
import {
  ELA_DIR,
  EVIDENCE_FILES_DIR,
  MAX_EVIDENCE_FILE_BYTES,
  REPORTS_DIR,
  ensureStorageDirectories,
  resolveSafePath,
} from '../config.ts';
import {
  appendAdminAuditEvent,
  appendChainOfCustodyEvent,
  generateEvidenceId,
  generateId,
  generateReportId,
  generateVerificationId,
  recordSystemError,
  sha256Buffer,
  verifyChainOfCustodyIntegrity,
} from '../security.ts';
import { isElaSupportedMime, validateEvidenceFile } from '../fileValidator.ts';
import {
  compareMetadataFields,
  extractEvidenceMetadata,
  type ExtractedMetadata,
} from '../metadataExtractor.ts';
import { runErrorLevelAnalysis } from '../elaEngine.ts';
import { generateVerificationPdf } from '../pdfReport.ts';
import { requireInvestigator, type AuthRequest } from '../middleware.ts';

const router = Router();

function getMaxUploadBytes(): number {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT value_json FROM platform_settings WHERE key = ?')
      .get('max_file_size_mb') as { value_json: string } | undefined;
    if (row) {
      const mb = Number(JSON.parse(row.value_json));
      if (Number.isFinite(mb) && mb >= 1 && mb <= 200) {
        return mb * 1024 * 1024;
      }
    }
  } catch {
    // default
  }
  return MAX_EVIDENCE_FILE_BYTES;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 }, // Dynamic setting enforced in route handler
});

function getAuthorizedEvidence(
  evidenceIdOrRecordId: string,
  userId: string,
  requireVerifyPermission = false,
): {
  record: Record<string, unknown>;
  isOwner: boolean;
  permission: 'owner' | 'view' | 'verify';
} | null {
  const db = getDb();
  const record = db
    .prepare(`
      SELECT er.*, u.full_name as owner_name, u.email as owner_email, u.organization as owner_org,
             eh.sha256_hash, eh.algorithm, eh.computed_at as hash_computed_at,
             esr.storage_key, esr.storage_backend, esr.stored_at,
             em.status as metadata_status, em.summary_json, em.fields_json,
             em.missing_fields_json, em.unsupported_notes_json, em.extracted_at
      FROM evidence_records er
      JOIN users u ON u.id = er.owner_id
      JOIN evidence_hashes eh ON eh.evidence_record_id = er.id
      JOIN evidence_storage_refs esr ON esr.evidence_record_id = er.id
      JOIN evidence_metadata em ON em.evidence_record_id = er.id
      WHERE er.evidence_id = ? OR er.id = ?
    `)
    .get(evidenceIdOrRecordId, evidenceIdOrRecordId) as Record<string, unknown> | undefined;

  if (!record) return null;
  if (record.owner_id === userId) {
    return { record, isOwner: true, permission: 'owner' };
  }

  const share = db
    .prepare(
      'SELECT permission FROM evidence_shares WHERE evidence_record_id = ? AND shared_with_user_id = ?',
    )
    .get(record.id as string, userId) as { permission: 'view' | 'verify' } | undefined;

  if (!share) return null;
  if (requireVerifyPermission && share.permission !== 'verify') return null;
  return { record, isOwner: false, permission: share.permission };
}

// Investigator dashboard live analytics
router.get('/dashboard/stats', requireInvestigator, (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;

  const totalRow = db
    .prepare(`
      SELECT COUNT(*) as total
      FROM evidence_records er
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
    `)
    .get(userId, userId) as { total: number };

  const matchRow = db
    .prepare(`
      SELECT COUNT(*) as total
      FROM verification_attempts va
      JOIN evidence_records er ON er.id = va.evidence_record_id
      WHERE va.result = 'MATCH'
        AND (er.owner_id = ? OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?))
    `)
    .get(userId, userId) as { total: number };

  const mismatchRow = db
    .prepare(`
      SELECT COUNT(*) as total
      FROM verification_attempts va
      JOIN evidence_records er ON er.id = va.evidence_record_id
      WHERE va.result = 'MISMATCH'
        AND (er.owner_id = ? OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?))
    `)
    .get(userId, userId) as { total: number };

  const reportsRow = db
    .prepare(`
      SELECT COUNT(*) as total
      FROM pdf_reports pr
      JOIN evidence_records er ON er.id = pr.evidence_record_id
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
    `)
    .get(userId, userId) as { total: number };

  const categoryBreakdown = db
    .prepare(`
      SELECT er.category, COUNT(*) as count
      FROM evidence_records er
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
      GROUP BY er.category
    `)
    .all(userId, userId) as Array<{ category: string; count: number }>;

  const recentEvidence = db
    .prepare(`
      SELECT er.evidence_id, er.title, er.original_filename, er.category, er.format_label,
             er.file_size_bytes, er.latest_status, er.registered_at,
             eh.sha256_hash
      FROM evidence_records er
      JOIN evidence_hashes eh ON eh.evidence_record_id = er.id
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
      ORDER BY er.registered_at DESC
      LIMIT 6
    `)
    .all(userId, userId);

  const recentActivity = db
    .prepare(`
      SELECT c.event_id, c.evidence_id, c.action, c.actor_name, c.actor_role,
             c.occurred_at, c.sequence_number, c.details_json
      FROM chain_of_custody_events c
      JOIN evidence_records er ON er.id = c.evidence_record_id
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
      ORDER BY c.sequence_number DESC
      LIMIT 8
    `)
    .all(userId, userId);

  const chainCheck = verifyChainOfCustodyIntegrity();

  res.json({
    counts: {
      totalEvidence: totalRow.total,
      matches: matchRow.total,
      mismatches: mismatchRow.total,
      totalVerifications: matchRow.total + mismatchRow.total,
      reportsGenerated: reportsRow.total,
    },
    categoryBreakdown,
    recentEvidence,
    recentActivity,
    chainIntegrity: {
      intact: chainCheck.intact,
      checkedAt: chainCheck.checkedAt,
    },
  });
});

// Search, filter, sort, paginate evidence records
router.get('/evidence', requireInvestigator, (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
  const sort = req.query.sort === 'oldest' ? 'ASC' : 'DESC';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 12));
  const offset = (page - 1) * limit;

  const whereClauses: string[] = [
    '(er.owner_id = ? OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?))',
  ];
  const params: Array<string | number> = [userId, userId];

  if (q) {
    const like = `%${q}%`;
    whereClauses.push(
      '(er.evidence_id LIKE ? OR er.original_filename LIKE ? OR er.title LIKE ? OR er.case_reference LIKE ?)',
    );
    params.push(like, like, like, like);
  }
  if (['image', 'video', 'audio', 'document'].includes(category)) {
    whereClauses.push('er.category = ?');
    params.push(category);
  }
  if (['unverified', 'MATCH', 'MISMATCH'].includes(status)) {
    whereClauses.push('er.latest_status = ?');
    params.push(status);
  }
  if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    whereClauses.push('er.registered_at >= ?');
    params.push(`${dateFrom}T00:00:00.000Z`);
  }
  if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    whereClauses.push('er.registered_at <= ?');
    params.push(`${dateTo}T23:59:59.999Z`);
  }

  const whereSql = whereClauses.join(' AND ');

  const totalRow = db
    .prepare(`SELECT COUNT(*) as total FROM evidence_records er WHERE ${whereSql}`)
    .get(...params) as { total: number };

  const items = db
    .prepare(`
      SELECT er.id, er.evidence_id, er.owner_id, er.title, er.case_reference,
             er.original_filename, er.category, er.detected_mime, er.format_label,
             er.file_size_bytes, er.latest_status, er.registered_at,
             eh.sha256_hash,
             u.full_name as owner_name,
             (SELECT COUNT(*) FROM verification_attempts va WHERE va.evidence_record_id = er.id) as verification_count,
             (SELECT COUNT(*) FROM pdf_reports pr WHERE pr.evidence_record_id = er.id) as report_count
      FROM evidence_records er
      JOIN evidence_hashes eh ON eh.evidence_record_id = er.id
      JOIN users u ON u.id = er.owner_id
      WHERE ${whereSql}
      ORDER BY er.registered_at ${sort}
      LIMIT ? OFFSET ?
    `)
    .all(...params, limit, offset);

  res.json({
    items,
    pagination: {
      page,
      limit,
      total: totalRow.total,
      totalPages: Math.max(1, Math.ceil(totalRow.total / limit)),
    },
  });
});

// Register new digital evidence
router.post('/evidence/register', requireInvestigator, upload.single('file'), async (req: AuthRequest, res) => {
  ensureStorageDirectories();
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Please select an evidence file to upload.' });
    return;
  }

  const maxBytes = getMaxUploadBytes();
  if (file.size > maxBytes) {
    res.status(413).json({
      error: `File exceeds the maximum allowed evidence size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    });
    return;
  }

  const rawTitle = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const caseReference = typeof req.body.caseReference === 'string' ? req.body.caseReference.trim().slice(0, 100) : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 1200) : '';
  const safeOriginalName = path.basename(file.originalname || 'evidence_file').slice(0, 200);
  const title = (rawTitle || safeOriginalName).slice(0, 160);

  // 1. Validate magic bytes (blocks renamed/spoofed files)
  const validation = await validateEvidenceFile(file.buffer, safeOriginalName);
  if (!validation.valid || !validation.category || !validation.detectedMime || !validation.formatLabel) {
    res.status(400).json({
      error: validation.error || 'Unsupported file format.',
      spoofDetected: Boolean(validation.spoofDetected),
    });
    return;
  }

  // 2. Compute immutable SHA-256 reference fingerprint from raw unmodified bytes BEFORE any processing
  const referenceSha256 = sha256Buffer(file.buffer);

  // 3. Extract real metadata without modifying original buffer
  const metadata = await extractEvidenceMetadata(file.buffer, {
    originalFilename: safeOriginalName,
    category: validation.category,
    mime: validation.detectedMime,
    formatLabel: validation.formatLabel,
    fileSizeBytes: file.size,
  });

  // 4. Generate unique Evidence ID
  const db = getDb();
  let evidenceId = generateEvidenceId();
  let attempts = 0;
  while (db.prepare('SELECT id FROM evidence_records WHERE evidence_id = ?').get(evidenceId)) {
    evidenceId = generateEvidenceId();
    attempts++;
    if (attempts > 10) {
      res.status(500).json({ error: 'Unable to allocate a unique Evidence ID.' });
      return;
    }
  }

  const recordId = generateId('evr');
  const storageKey = `${evidenceId}_${generateId('bin')}${validation.extension || ''}`.replace(
    /[^a-zA-Z0-9._-]/g,
    '_',
  );
  const vaultFilePath = resolveSafePath(EVIDENCE_FILES_DIR, storageKey);
  const now = new Date().toISOString();

  // 5. Persist original bytes privately to vault, then atomically record everything in SQLite
  try {
    fs.writeFileSync(vaultFilePath, file.buffer, { mode: 0o600 });

    withTransaction((tx) => {
      tx.prepare(`
        INSERT INTO evidence_records (
          id, evidence_id, owner_id, title, case_reference, description,
          original_filename, category, detected_mime, format_label, file_size_bytes,
          latest_status, registered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', ?)
      `).run(
        recordId,
        evidenceId,
        req.user!.id,
        title,
        caseReference,
        description,
        safeOriginalName,
        validation.category!,
        validation.detectedMime!,
        validation.formatLabel!,
        file.size,
        now,
      );

      tx.prepare(`
        INSERT INTO evidence_storage_refs (id, evidence_record_id, storage_key, storage_backend, byte_length, stored_at)
        VALUES (?, ?, ?, 'private_local_vault', ?, ?)
      `).run(generateId('esr'), recordId, storageKey, file.size, now);

      tx.prepare(`
        INSERT INTO evidence_hashes (id, evidence_record_id, algorithm, sha256_hash, computed_at, recorded_by_user_id)
        VALUES (?, ?, 'SHA-256', ?, ?, ?)
      `).run(generateId('eh'), recordId, referenceSha256, now, req.user!.id);

      tx.prepare(`
        INSERT INTO evidence_metadata (
          id, evidence_record_id, status, summary_json, fields_json,
          missing_fields_json, unsupported_notes_json, extracted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateId('emd'),
        recordId,
        metadata.status,
        JSON.stringify(metadata.summary),
        JSON.stringify(metadata.fields),
        JSON.stringify(metadata.missingFields),
        JSON.stringify(metadata.unsupportedNotes),
        metadata.extractedAt,
      );

      appendChainOfCustodyEvent(tx, {
        evidenceRecordId: recordId,
        evidenceId,
        actorUserId: req.user!.id,
        actorName: req.user!.full_name,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'EVIDENCE_REGISTERED',
        details: {
          originalFilename: safeOriginalName,
          formatLabel: validation.formatLabel,
          fileSizeBytes: file.size,
          sha256: referenceSha256,
          caseReference: caseReference || null,
        },
      });
    });

    res.status(201).json({
      evidence: {
        id: recordId,
        evidence_id: evidenceId,
        title,
        case_reference: caseReference,
        description,
        original_filename: safeOriginalName,
        category: validation.category,
        detected_mime: validation.detectedMime,
        format_label: validation.formatLabel,
        file_size_bytes: file.size,
        latest_status: 'unverified',
        registered_at: now,
        sha256_hash: referenceSha256,
        metadata,
      },
    });
  } catch (err) {
    // Clean up orphaned vault file if transaction failed
    try {
      if (fs.existsSync(vaultFilePath)) fs.unlinkSync(vaultFilePath);
    } catch {
      // ignore cleanup error
    }
    recordSystemError({
      route: '/api/evidence/register',
      method: 'POST',
      statusCode: 500,
      message: err instanceof Error ? err.message : 'Evidence registration error',
      userId: req.user!.id,
    });
    res.status(500).json({ error: 'Evidence registration failed. No partial record was saved.' });
  }
});

// Digital Evidence Footprint detail view
router.get('/evidence/:evidenceId', requireInvestigator, (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth) {
    res.status(404).json({ error: 'Evidence record not found or you do not have permission to access it.' });
    return;
  }

  const db = getDb();
  const r = auth.record;
  const recordId = r.id as string;

  const verifications = db
    .prepare(`
      SELECT va.*, u.full_name as verifier_name, u.email as verifier_email,
             pr.report_id, pr.file_size_bytes as report_size_bytes, pr.generated_at as report_generated_at
      FROM verification_attempts va
      JOIN users u ON u.id = va.verified_by_user_id
      LEFT JOIN pdf_reports pr ON pr.verification_attempt_id = va.id
      WHERE va.evidence_record_id = ?
      ORDER BY va.verified_at DESC
    `)
    .all(recordId)
    .map((v) => {
      const row = v as Record<string, unknown>;
      return {
        ...row,
        metadata_diff: JSON.parse((row.metadata_diff_json as string) || '[]'),
      };
    });

  const custodyEvents = db
    .prepare(`
      SELECT event_id, sequence_number, actor_name, actor_email, actor_role,
             action, details_json, occurred_at, prev_event_hash, event_hash
      FROM chain_of_custody_events
      WHERE evidence_record_id = ?
      ORDER BY sequence_number ASC
    `)
    .all(recordId)
    .map((ev) => {
      const row = ev as Record<string, unknown>;
      return {
        ...row,
        details: JSON.parse((row.details_json as string) || '{}'),
      };
    });

  const elaAnalyses = db
    .prepare(`
      SELECT ea.id, ea.quality, ea.scale_factor, ea.mean_error, ea.max_error, ea.created_at,
             u.full_name as performed_by_name
      FROM ela_analyses ea
      JOIN users u ON u.id = ea.performed_by_user_id
      WHERE ea.evidence_record_id = ?
      ORDER BY ea.created_at DESC
    `)
    .all(recordId);

  const shares = db
    .prepare(`
      SELECT es.id, es.permission, es.granted_at, u.full_name, u.email
      FROM evidence_shares es
      JOIN users u ON u.id = es.shared_with_user_id
      WHERE es.evidence_record_id = ?
      ORDER BY es.granted_at DESC
    `)
    .all(recordId);

  const adminGrants = db
    .prepare(`
      SELECT g.id, g.reason, g.granted_at, g.expires_at, g.revoked_at,
             u.full_name as admin_name, u.email as admin_email
      FROM evidence_access_grants g
      JOIN users u ON u.id = g.admin_user_id
      WHERE g.evidence_record_id = ?
      ORDER BY g.granted_at DESC
    `)
    .all(recordId);

  const chainCheck = verifyChainOfCustodyIntegrity(recordId);

  res.json({
    footprint: {
      id: r.id,
      evidence_id: r.evidence_id,
      title: r.title,
      case_reference: r.case_reference,
      description: r.description,
      original_filename: r.original_filename,
      category: r.category,
      detected_mime: r.detected_mime,
      format_label: r.format_label,
      file_size_bytes: r.file_size_bytes,
      latest_status: r.latest_status,
      registered_at: r.registered_at,
      owner_name: r.owner_name,
      owner_email: r.owner_email,
      owner_org: r.owner_org,
      storage_backend: r.storage_backend,
      storage_reference: r.storage_key,
      stored_at: r.stored_at,
      sha256_hash: r.sha256_hash,
      algorithm: r.algorithm,
      hash_computed_at: r.hash_computed_at,
      ela_supported: isElaSupportedMime(r.detected_mime as string),
      is_owner: auth.isOwner,
      permission: auth.permission,
      metadata: {
        status: r.metadata_status,
        summary: JSON.parse((r.summary_json as string) || '{}'),
        fields: JSON.parse((r.fields_json as string) || '[]'),
        missingFields: JSON.parse((r.missing_fields_json as string) || '[]'),
        unsupportedNotes: JSON.parse((r.unsupported_notes_json as string) || '[]'),
        extractedAt: r.extracted_at,
      },
    },
    verifications,
    custodyEvents,
    elaAnalyses,
    shares,
    adminGrants,
    chainIntegrity: chainCheck,
  });
});

// Download original unmodified evidence privately + log Chain of Custody event
router.get('/evidence/:evidenceId/download', requireInvestigator, (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth) {
    res.status(404).json({ error: 'Evidence record not found or access denied.' });
    return;
  }

  const r = auth.record;
  const filePath = resolveSafePath(EVIDENCE_FILES_DIR, r.storage_key as string);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Stored evidence file could not be located in the vault.' });
    return;
  }

  withTransaction((tx) => {
    appendChainOfCustodyEvent(tx, {
      evidenceRecordId: r.id as string,
      evidenceId: r.evidence_id as string,
      actorUserId: req.user!.id,
      actorName: req.user!.full_name,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'EVIDENCE_ACCESSED',
      details: { accessType: 'original_download' },
    });
  });

  res.setHeader('Content-Type', (r.detected_mime as string) || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${String(r.original_filename).replace(/["\r\n]/g, '_')}"`,
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

// Secure inline image preview for ELA side-by-side comparison
router.get('/evidence/:evidenceId/preview', requireInvestigator, (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth) {
    res.status(404).json({ error: 'Evidence record not found or access denied.' });
    return;
  }
  const r = auth.record;
  if (r.category !== 'image') {
    res.status(400).json({ error: 'Preview is only available for image evidence.' });
    return;
  }
  const filePath = resolveSafePath(EVIDENCE_FILES_DIR, r.storage_key as string);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Original file missing from vault.' });
    return;
  }
  res.setHeader('Content-Type', r.detected_mime as string);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(filePath);
});

// SHA-256 Verification Engine + Automatic PDF Report Generation
router.post('/evidence/:evidenceId/verify', requireInvestigator, upload.single('file'), async (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, true);
  if (!auth) {
    res.status(404).json({
      error: 'Evidence record not found or you do not have permission to verify it.',
    });
    return;
  }

  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Please upload the evidence copy to be verified.' });
    return;
  }

  const maxBytes = getMaxUploadBytes();
  if (file.size > maxBytes) {
    res.status(413).json({
      error: `Verification file exceeds the maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    });
    return;
  }

  const r = auth.record;
  const safeName = path.basename(file.originalname || 'submitted_copy').slice(0, 200);

  // Validate submitted copy signature
  const validation = await validateEvidenceFile(file.buffer, safeName);
  if (!validation.valid || !validation.category || !validation.detectedMime || !validation.formatLabel) {
    res.status(400).json({
      error: validation.error || 'Submitted file format could not be validated.',
      spoofDetected: Boolean(validation.spoofDetected),
    });
    return;
  }

  // Compute fresh SHA-256 hash — NEVER overwrite reference hash
  const computedSha256 = sha256Buffer(file.buffer);
  const referenceSha256 = r.sha256_hash as string;
  const isMatch = computedSha256 === referenceSha256;
  const result: 'MATCH' | 'MISMATCH' = isMatch ? 'MATCH' : 'MISMATCH';

  const explanation = isMatch
    ? 'Cryptographic SHA-256 comparison confirmed an exact bit-for-bit match with the protected reference fingerprint recorded at registration. This confirms post-registration integrity of the digital content; it does not independently establish pre-registration authenticity or source trustworthiness.'
    : `Cryptographic SHA-256 comparison detected a MISMATCH. The submitted copy (${file.size.toLocaleString('en-US')} bytes) does not match the protected reference fingerprint of the original registered evidence (${Number(r.file_size_bytes).toLocaleString('en-US')} bytes). Even a single modified byte alters the SHA-256 digest. The original reference record and hash have been preserved unchanged.`;

  // Real metadata extraction & comparison against registered metadata
  const submittedMetadata = await extractEvidenceMetadata(file.buffer, {
    originalFilename: safeName,
    category: validation.category,
    mime: validation.detectedMime,
    formatLabel: validation.formatLabel,
    fileSizeBytes: file.size,
  });

  const originalMetadata: ExtractedMetadata = {
    status: r.metadata_status as ExtractedMetadata['status'],
    summary: JSON.parse((r.summary_json as string) || '{}'),
    fields: JSON.parse((r.fields_json as string) || '[]'),
    missingFields: JSON.parse((r.missing_fields_json as string) || '[]'),
    unsupportedNotes: JSON.parse((r.unsupported_notes_json as string) || '[]'),
    extractedAt: r.extracted_at as string,
  };

  const metadataDiff = compareMetadataFields(originalMetadata, submittedMetadata);
  const now = new Date().toISOString();
  const verificationRowId = generateId('ver');
  const verificationId = generateVerificationId();
  const reportId = generateReportId();
  const reportRowId = generateId('rpt');

  try {
    // Persist verification attempt + update latest_status + append CoC event
    withTransaction((tx) => {
      tx.prepare(`
        INSERT INTO verification_attempts (
          id, verification_id, evidence_record_id, evidence_id, verified_by_user_id,
          submitted_filename, submitted_mime, submitted_size_bytes,
          reference_sha256, computed_sha256, result, metadata_diff_json, explanation, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        verificationRowId,
        verificationId,
        r.id as string,
        r.evidence_id as string,
        req.user!.id,
        safeName,
        validation.detectedMime!,
        file.size,
        referenceSha256,
        computedSha256,
        result,
        JSON.stringify(metadataDiff),
        explanation,
        now,
      );

      // Only update summary status indicator on evidence_records; NEVER touch evidence_hashes!
      tx.prepare('UPDATE evidence_records SET latest_status = ? WHERE id = ?').run(
        result,
        r.id as string,
      );

      appendChainOfCustodyEvent(tx, {
        evidenceRecordId: r.id as string,
        evidenceId: r.evidence_id as string,
        actorUserId: req.user!.id,
        actorName: req.user!.full_name,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: result === 'MATCH' ? 'EVIDENCE_VERIFIED_MATCH' : 'EVIDENCE_VERIFIED_MISMATCH',
        details: {
          verificationId,
          submittedFilename: safeName,
          computedSha256,
          referenceSha256,
        },
      });
    });

    // Pull updated custody events for PDF report
    const db = getDb();
    const custodyEvents = db
      .prepare(`
        SELECT sequence_number, event_id, action, actor_name, actor_role, occurred_at, event_hash
        FROM chain_of_custody_events
        WHERE evidence_record_id = ?
        ORDER BY sequence_number ASC
      `)
      .all(r.id as string) as Array<{
      sequence_number: number;
      event_id: string;
      action: string;
      actor_name: string;
      actor_role: string;
      occurred_at: string;
      event_hash: string;
    }>;

    // Generate authentic PDF report with embedded logo
    const pdf = await generateVerificationPdf({
      reportId,
      evidenceId: r.evidence_id as string,
      title: r.title as string,
      caseReference: (r.case_reference as string) || '',
      originalFilename: r.original_filename as string,
      category: r.category as string,
      formatLabel: r.format_label as string,
      detectedMime: r.detected_mime as string,
      fileSizeBytes: Number(r.file_size_bytes),
      registeredAt: r.registered_at as string,
      ownerName: r.owner_name as string,
      ownerEmail: r.owner_email as string,
      verifierName: req.user!.full_name,
      verifierEmail: req.user!.email,
      referenceSha256,
      computedSha256,
      submittedFilename: safeName,
      submittedSizeBytes: file.size,
      result,
      verifiedAt: now,
      explanation,
      metadataFields: originalMetadata.fields.map((f) => ({ label: f.label, value: f.value })),
      missingFields: originalMetadata.missingFields,
      custodyEvents: custodyEvents.map((e) => ({
        sequenceNumber: e.sequence_number,
        eventId: e.event_id,
        action: e.action,
        actorName: e.actor_name,
        actorRole: e.actor_role,
        occurredAt: e.occurred_at,
        eventHash: e.event_hash,
      })),
      generatedAt: now,
    });

    withTransaction((tx) => {
      tx.prepare(`
        INSERT INTO pdf_reports (
          id, report_id, verification_attempt_id, evidence_record_id, evidence_id,
          generated_by_user_id, storage_key, file_size_bytes, report_sha256, generated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        reportRowId,
        reportId,
        verificationRowId,
        r.id as string,
        r.evidence_id as string,
        req.user!.id,
        pdf.storageKey,
        pdf.fileSizeBytes,
        pdf.reportSha256,
        now,
      );

      appendChainOfCustodyEvent(tx, {
        evidenceRecordId: r.id as string,
        evidenceId: r.evidence_id as string,
        actorUserId: req.user!.id,
        actorName: req.user!.full_name,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'REPORT_GENERATED',
        details: {
          reportId,
          verificationId,
          result,
          reportSha256: pdf.reportSha256,
        },
      });
    });

    res.status(201).json({
      verification: {
        id: verificationRowId,
        verification_id: verificationId,
        evidence_id: r.evidence_id,
        reference_sha256: referenceSha256,
        computed_sha256: computedSha256,
        result,
        submitted_filename: safeName,
        submitted_size_bytes: file.size,
        submitted_mime: validation.detectedMime,
        verified_at: now,
        verifier_name: req.user!.full_name,
        verifier_email: req.user!.email,
        explanation,
        metadata_diff: metadataDiff,
        report_id: reportId,
        report_size_bytes: pdf.fileSizeBytes,
        report_sha256: pdf.reportSha256,
      },
    });
  } catch (err) {
    recordSystemError({
      route: `/api/evidence/${req.params.evidenceId}/verify`,
      method: 'POST',
      statusCode: 500,
      message: err instanceof Error ? err.message : 'Verification failure',
      userId: req.user!.id,
    });
    res.status(500).json({ error: 'Verification failed due to an unexpected server error.' });
  }
});

// Run real Error Level Analysis on supported registered image evidence
router.post('/evidence/:evidenceId/ela', requireInvestigator, async (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth) {
    res.status(404).json({ error: 'Evidence record not found or access denied.' });
    return;
  }

  const r = auth.record;
  if (!isElaSupportedMime(r.detected_mime as string)) {
    res.status(400).json({
      error: `Error Level Analysis is not supported for ${r.format_label} (${r.detected_mime}). Supported formats are JPEG, PNG, WebP, TIFF, and BMP.`,
    });
    return;
  }

  const qualityRaw = Number(req.body?.quality);
  const scaleRaw = Number(req.body?.scaleFactor);
  const quality = Number.isFinite(qualityRaw) ? Math.max(50, Math.min(98, Math.round(qualityRaw))) : 90;
  const scaleFactor = Number.isFinite(scaleRaw) ? Math.max(5, Math.min(40, Math.round(scaleRaw))) : 15;

  const originalPath = resolveSafePath(EVIDENCE_FILES_DIR, r.storage_key as string);
  if (!fs.existsSync(originalPath)) {
    res.status(404).json({ error: 'Original evidence file is missing from the private vault.' });
    return;
  }

  try {
    const buffer = fs.readFileSync(originalPath);
    const elaResult = await runErrorLevelAnalysis(buffer, { quality, scaleFactor });
    const elaId = generateId('elr');
    const now = new Date().toISOString();

    withTransaction((tx) => {
      tx.prepare(`
        INSERT INTO ela_analyses (
          id, evidence_record_id, evidence_id, performed_by_user_id,
          quality, scale_factor, storage_key, mean_error, max_error, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        elaId,
        r.id as string,
        r.evidence_id as string,
        req.user!.id,
        elaResult.quality,
        elaResult.scaleFactor,
        elaResult.storageKey,
        elaResult.meanError,
        elaResult.maxError,
        now,
      );

      appendChainOfCustodyEvent(tx, {
        evidenceRecordId: r.id as string,
        evidenceId: r.evidence_id as string,
        actorUserId: req.user!.id,
        actorName: req.user!.full_name,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'ELA_PERFORMED',
        details: {
          elaId,
          quality: elaResult.quality,
          scaleFactor: elaResult.scaleFactor,
          meanError: elaResult.meanError,
          maxError: elaResult.maxError,
        },
      });
    });

    res.status(201).json({
      analysis: {
        id: elaId,
        evidence_id: r.evidence_id,
        quality: elaResult.quality,
        scale_factor: elaResult.scaleFactor,
        width: elaResult.width,
        height: elaResult.height,
        mean_error: elaResult.meanError,
        max_error: elaResult.maxError,
        disclaimer: elaResult.disclaimer,
        created_at: now,
      },
    });
  } catch (err) {
    recordSystemError({
      route: `/api/evidence/${req.params.evidenceId}/ela`,
      method: 'POST',
      statusCode: 500,
      message: err instanceof Error ? err.message : 'ELA failed',
      userId: req.user!.id,
    });
    res.status(500).json({ error: 'Unable to run Error Level Analysis on this image.' });
  }
});

router.get('/evidence/:evidenceId/ela/:elaId/image', requireInvestigator, (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth) {
    res.status(404).json({ error: 'Evidence record not found or access denied.' });
    return;
  }

  const db = getDb();
  const row = db
    .prepare('SELECT storage_key FROM ela_analyses WHERE id = ? AND evidence_record_id = ?')
    .get(req.params.elaId, auth.record.id as string) as { storage_key: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'ELA output not found.' });
    return;
  }

  const targetPath = resolveSafePath(ELA_DIR, row.storage_key);
  if (!fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'ELA output file missing.' });
    return;
  }

  res.setHeader('Content-Type', 'image/png');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.query.download === '1') {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${String(auth.record.evidence_id)}_ELA.png"`,
    );
  }
  res.sendFile(targetPath);
});

// Share evidence with another registered investigator
const shareSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  permission: z.enum(['view', 'verify']).default('view'),
});

router.post('/evidence/:evidenceId/share', requireInvestigator, (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth || !auth.isOwner) {
    res.status(403).json({ error: 'Only the owning investigator can share this evidence.' });
    return;
  }

  const parsed = shareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid recipient email and permission level.' });
    return;
  }

  const db = getDb();
  const target = db
    .prepare("SELECT id, full_name, email FROM users WHERE email = ? AND role = 'investigator' AND status = 'active'")
    .get(parsed.data.email) as { id: string; full_name: string; email: string } | undefined;

  if (!target) {
    res.status(404).json({ error: 'No active investigator account found with that email.' });
    return;
  }
  if (target.id === req.user!.id) {
    res.status(400).json({ error: 'You already own this evidence record.' });
    return;
  }

  const now = new Date().toISOString();
  withTransaction((tx) => {
    tx.prepare(`
      INSERT INTO evidence_shares (id, evidence_record_id, shared_with_user_id, shared_by_user_id, permission, granted_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(evidence_record_id, shared_with_user_id) DO UPDATE SET permission = excluded.permission, granted_at = excluded.granted_at
    `).run(generateId('shr'), auth.record.id as string, target.id, req.user!.id, parsed.data.permission, now);

    appendChainOfCustodyEvent(tx, {
      evidenceRecordId: auth.record.id as string,
      evidenceId: auth.record.evidence_id as string,
      actorUserId: req.user!.id,
      actorName: req.user!.full_name,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'EVIDENCE_SHARED',
      details: {
        sharedWithEmail: target.email,
        permission: parsed.data.permission,
      },
    });
  });

  res.json({ ok: true });
});

// Explicit time-bound Admin content access grant (logged in both CoC & Admin audit logs)
const adminGrantSchema = z.object({
  adminEmail: z.string().trim().toLowerCase().email(),
  reason: z.string().trim().min(5).max(300),
  durationHours: z.number().int().min(1).max(72).default(24),
});

router.post('/evidence/:evidenceId/grant-admin', requireInvestigator, (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth || !auth.isOwner) {
    res.status(403).json({ error: 'Only the owning investigator can authorize administrator content access.' });
    return;
  }

  const parsed = adminGrantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid grant details.' });
    return;
  }

  const db = getDb();
  const admin = db
    .prepare("SELECT id, email, full_name FROM users WHERE email = ? AND role = 'admin' AND status = 'active'")
    .get(parsed.data.adminEmail) as { id: string; email: string; full_name: string } | undefined;

  if (!admin) {
    res.status(404).json({ error: 'No active administrator account matches that email address.' });
    return;
  }

  const now = Date.now();
  const grantedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + parsed.data.durationHours * 60 * 60 * 1000).toISOString();
  const grantId = generateId('grt');

  withTransaction((tx) => {
    tx.prepare(`
      INSERT INTO evidence_access_grants (id, evidence_record_id, admin_user_id, granted_by_user_id, reason, granted_at, expires_at, revoked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(grantId, auth.record.id as string, admin.id, req.user!.id, parsed.data.reason, grantedAt, expiresAt);

    appendChainOfCustodyEvent(tx, {
      evidenceRecordId: auth.record.id as string,
      evidenceId: auth.record.evidence_id as string,
      actorUserId: req.user!.id,
      actorName: req.user!.full_name,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'ADMIN_ACCESS_GRANTED',
      details: {
        adminEmail: admin.email,
        reason: parsed.data.reason,
        expiresAt,
      },
    });

    appendAdminAuditEvent(
      {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'EVIDENCE_ACCESS_GRANTED_TO_ADMIN',
        targetType: 'evidence',
        targetId: auth.record.evidence_id as string,
        details: { adminEmail: admin.email, expiresAt },
      },
      tx,
    );
  });

  res.status(201).json({ ok: true, grantId, expiresAt });
});

router.get('/evidence/:evidenceId/chain-integrity', requireInvestigator, (req: AuthRequest, res) => {
  const auth = getAuthorizedEvidence(req.params.evidenceId, req.user!.id, false);
  if (!auth) {
    res.status(404).json({ error: 'Evidence record not found or access denied.' });
    return;
  }
  res.json(verifyChainOfCustodyIntegrity(auth.record.id as string));
});

// List all verifications for investigator
router.get('/verifications', requireInvestigator, (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const rows = db
    .prepare(`
      SELECT va.id, va.verification_id, va.evidence_id, va.submitted_filename,
             va.submitted_size_bytes, va.reference_sha256, va.computed_sha256,
             va.result, va.verified_at,
             er.title as evidence_title, er.category, er.format_label,
             pr.report_id, pr.file_size_bytes as report_size_bytes
      FROM verification_attempts va
      JOIN evidence_records er ON er.id = va.evidence_record_id
      LEFT JOIN pdf_reports pr ON pr.verification_attempt_id = va.id
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
      ORDER BY va.verified_at DESC
      LIMIT 100
    `)
    .all(userId, userId);

  res.json({ items: rows });
});

// List all PDF reports for investigator
router.get('/reports', requireInvestigator, (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const rows = db
    .prepare(`
      SELECT pr.id, pr.report_id, pr.evidence_id, pr.file_size_bytes, pr.report_sha256, pr.generated_at,
             er.title as evidence_title, er.original_filename,
             va.verification_id, va.result, va.verified_at
      FROM pdf_reports pr
      JOIN evidence_records er ON er.id = pr.evidence_record_id
      JOIN verification_attempts va ON va.id = pr.verification_attempt_id
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
      ORDER BY pr.generated_at DESC
      LIMIT 100
    `)
    .all(userId, userId);

  res.json({ items: rows });
});

// Download real PDF report
router.get('/reports/:reportId/download', requireInvestigator, (req: AuthRequest, res) => {
  const db = getDb();
  const report = db
    .prepare(`
      SELECT pr.*, er.owner_id
      FROM pdf_reports pr
      JOIN evidence_records er ON er.id = pr.evidence_record_id
      WHERE pr.report_id = ?
    `)
    .get(req.params.reportId) as
    | {
        report_id: string;
        evidence_record_id: string;
        evidence_id: string;
        storage_key: string;
        owner_id: string;
      }
    | undefined;

  if (!report) {
    res.status(404).json({ error: 'PDF report not found.' });
    return;
  }

  const isOwner = report.owner_id === req.user!.id;
  const isShared = Boolean(
    db
      .prepare('SELECT id FROM evidence_shares WHERE evidence_record_id = ? AND shared_with_user_id = ?')
      .get(report.evidence_record_id, req.user!.id),
  );
  if (!isOwner && !isShared) {
    res.status(403).json({ error: 'Access denied to this verification report.' });
    return;
  }

  const filePath = resolveSafePath(REPORTS_DIR, report.storage_key);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Report PDF file is missing from storage.' });
    return;
  }

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${report.report_id}.pdf"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

// Investigator Chain-of-Custody explorer across authorized evidence
router.get('/custody', requireInvestigator, (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const events = db
    .prepare(`
      SELECT c.event_id, c.sequence_number, c.evidence_id, c.actor_name, c.actor_email,
             c.actor_role, c.action, c.details_json, c.occurred_at, c.prev_event_hash, c.event_hash,
             er.title as evidence_title
      FROM chain_of_custody_events c
      JOIN evidence_records er ON er.id = c.evidence_record_id
      WHERE er.owner_id = ?
         OR EXISTS (SELECT 1 FROM evidence_shares s WHERE s.evidence_record_id = er.id AND s.shared_with_user_id = ?)
      ORDER BY c.sequence_number DESC
      LIMIT 150
    `)
    .all(userId, userId)
    .map((ev) => {
      const row = ev as Record<string, unknown>;
      return {
        ...row,
        details: JSON.parse((row.details_json as string) || '{}'),
      };
    });

  const chainIntegrity = verifyChainOfCustodyIntegrity();
  res.json({ events, chainIntegrity });
});

// Note: Also expose investigator's own activity for Profile tab
router.get('/profile/activity', requireInvestigator, (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const evidenceCount = db
    .prepare('SELECT COUNT(*) as total FROM evidence_records WHERE owner_id = ?')
    .get(userId) as { total: number };
  const verificationCount = db
    .prepare('SELECT COUNT(*) as total FROM verification_attempts WHERE verified_by_user_id = ?')
    .get(userId) as { total: number };
  const reportCount = db
    .prepare('SELECT COUNT(*) as total FROM pdf_reports WHERE generated_by_user_id = ?')
    .get(userId) as { total: number };

  res.json({
    ownedEvidence: evidenceCount.total,
    verificationsPerformed: verificationCount.total,
    reportsGenerated: reportCount.total,
  });
});

export default router;
