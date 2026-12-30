import type { Request, Response, NextFunction } from 'express';
import { validateSessionToken, type AuthenticatedUser } from './security.ts';

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  authToken?: string;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }

  const user = validateSessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.user = user;
  req.authToken = token;
  next();
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({
        error: 'Access denied. Administrator authorization is required for this resource.',
      });
      return;
    }
    next();
  });
}

export function requireInvestigator(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!req.user || req.user.role !== 'investigator') {
      res.status(403).json({
        error: 'Access denied. Investigator workspace access is restricted to investigator accounts.',
      });
      return;
    }
    next();
  });
}
