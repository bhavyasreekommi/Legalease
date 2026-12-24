import crypto from 'node:crypto';
import type express from 'express';
import {
  createAuthSession,
  deleteAuthSession,
  getAuthSessionUser,
} from './db/database';
import type { AuthUser } from '../shared/types';

export const SESSION_COOKIE_NAME = 'legalease_session';
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

/**
 * Hash a user password using per-user random salt and Node built-in scrypt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verify a candidate password against a stored scrypt hash in constant time.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexDigest, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function normalizeEmail(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) || trimmed.length > 254) {
    return null;
  }
  return trimmed;
}

export function normalizePhone(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return hasPlus ? `+${digits}` : digits;
}

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function issueSessionForUser(
  req: express.Request,
  res: express.Response,
  userId: string
): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const userAgent = typeof req.headers['user-agent'] === 'string'
    ? req.headers['user-agent'].slice(0, 240)
    : null;

  createAuthSession({ tokenHash, userId, userAgent, expiresAt });

  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = req.secure || forwardedProto === 'https';
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const cookieAttrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'SameSite=None',
    'Partitioned',
  ];
  if (isHttps || req.hostname === 'localhost') {
    cookieAttrs.push('Secure');
  }
  res.setHeader('Set-Cookie', cookieAttrs.join('; '));
  return token;
}

export function clearSessionCookie(req: express.Request, res: express.Response): void {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = req.secure || forwardedProto === 'https';
  const cookieAttrs = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    'SameSite=None',
    'Partitioned',
  ];
  if (isHttps || req.hostname === 'localhost') {
    cookieAttrs.push('Secure');
  }
  res.setHeader('Set-Cookie', cookieAttrs.join('; '));
}

export interface ExtractedToken {
  token: string;
  source: 'bearer' | 'cookie';
}

export function extractSessionToken(req: express.Request): ExtractedToken | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 16) return { token, source: 'bearer' };
  }
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.length >= 16) {
    return { token: cookieToken, source: 'cookie' };
  }
  return null;
}

function isSameOriginOrCustomHeader(req: express.Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

export function resolveAuthenticatedUser(req: express.Request): {
  user: AuthUser;
  tokenHash: string;
  source: 'bearer' | 'cookie';
} | null {
  const extracted = extractSessionToken(req);
  if (!extracted) return null;
  const tokenHash = hashSessionToken(extracted.token);
  const user = getAuthSessionUser(tokenHash);
  if (!user) return null;
  return { user, tokenHash, source: extracted.source };
}

export function destroyRequestSession(req: express.Request, res: express.Response): void {
  const extracted = extractSessionToken(req);
  if (extracted) {
    deleteAuthSession(hashSessionToken(extracted.token));
  }
  clearSessionCookie(req, res);
}

/**
 * Express middleware enforcing authenticated sessions and CSRF protection for cookie mutations.
 */
export function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const resolved = resolveAuthenticatedUser(req);
  if (!resolved) {
    res.status(401).json({ error: 'Please sign in to access your LegalEase workspace.' });
    return;
  }
  const isMutation =
    req.method === 'POST' ||
    req.method === 'PUT' ||
    req.method === 'PATCH' ||
    req.method === 'DELETE';
  if (isMutation && resolved.source === 'cookie' && !isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }
  (req as express.Request & { authUser: AuthUser; authTokenHash: string }).authUser =
    resolved.user;
  (req as express.Request & { authUser: AuthUser; authTokenHash: string }).authTokenHash =
    resolved.tokenHash;
  (req as express.Request & { sessionId: string }).sessionId = resolved.user.id;
  next();
}

// Lightweight sliding-window auth rate limiter (per IP + action key)
const authAttempts = new Map<string, number[]>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 25;

export function checkAuthRateLimit(req: express.Request, bucketKey: string): boolean {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || 'local')
    .split(',')[0]
    .trim();
  const key = `${ip}:${bucketKey}`;
  const now = Date.now();
  const timestamps = (authAttempts.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (timestamps.length >= MAX_ATTEMPTS) {
    authAttempts.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  authAttempts.set(key, timestamps);
  if (authAttempts.size > 5000) {
    for (const [k, list] of authAttempts.entries()) {
      const fresh = list.filter((t) => now - t < WINDOW_MS);
      if (fresh.length === 0) authAttempts.delete(k);
      else authAttempts.set(k, fresh);
    }
  }
  return true;
}
