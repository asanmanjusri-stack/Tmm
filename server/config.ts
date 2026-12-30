import path from 'node:path';
import fs from 'node:fs';

export const APP_ROOT = process.cwd();

export const DATA_DIR = path.resolve(APP_ROOT, 'data');

export const DB_PATH = process.env.EVIDENCE_DB_PATH
  ? path.resolve(APP_ROOT, process.env.EVIDENCE_DB_PATH)
  : path.resolve(DATA_DIR, 'evidence_guard.sqlite');

export const VAULT_DIR = process.env.EVIDENCE_STORAGE_DIR
  ? path.resolve(APP_ROOT, process.env.EVIDENCE_STORAGE_DIR)
  : path.resolve(DATA_DIR, 'evidence_vault');

export const REPORTS_DIR = path.resolve(VAULT_DIR, 'reports');
export const EVIDENCE_FILES_DIR = path.resolve(VAULT_DIR, 'originals');
export const ELA_DIR = path.resolve(VAULT_DIR, 'ela_outputs');

export const LOGO_DISK_PATH = path.resolve(
  APP_ROOT,
  'public',
  'assets',
  'aistudio',
  'a_sleek_modern_cyber_security_style_logo_on_a_dar_62590d75.png',
);

export const LOGO_PUBLIC_URL =
  '/assets/aistudio/a_sleek_modern_cyber_security_style_logo_on_a_dar_62590d75.png';

export const MAX_EVIDENCE_FILE_MB = Math.max(
  1,
  Math.min(200, Number(process.env.MAX_EVIDENCE_FILE_MB) || 50),
);
export const MAX_EVIDENCE_FILE_BYTES = MAX_EVIDENCE_FILE_MB * 1024 * 1024;

export const SESSION_TTL_HOURS = Math.max(
  1,
  Math.min(168, Number(process.env.SESSION_TTL_HOURS) || 24),
);
export const SESSION_TTL_MS = SESSION_TTL_HOURS * 60 * 60 * 1000;

export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

export function ensureStorageDirectories(): void {
  for (const dir of [DATA_DIR, VAULT_DIR, EVIDENCE_FILES_DIR, REPORTS_DIR, ELA_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }
}

export function resolveSafePath(baseDir: string, storageKey: string): string {
  const sanitized = path.basename(storageKey);
  if (!sanitized || sanitized !== storageKey || sanitized.includes('\0')) {
    throw new Error('Invalid storage key');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, sanitized);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal attempt blocked');
  }
  return resolvedTarget;
}
