import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getUserById, Role, SafeUser, sanitizeUser } from './db.js';

export const SESSION_COOKIE_NAME = 'campuscare_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILURES = 5;

const SESSION_SECRET = process.env.SESSION_SECRET || 'campuscare-dev-session-secret-not-for-prod';

export function isDemoMode(): boolean {
  if (process.env.DEMO_MODE !== undefined) return process.env.DEMO_MODE === 'true';
  return process.env.NODE_ENV !== 'production';
}

declare global {
  namespace Express {
    interface Request {
      user?: SafeUser;
    }
  }
}

function sign(payloadB64: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
}

export function createSessionToken(userId: string, tokenVersion: number): string {
  const payload = Buffer.from(
    JSON.stringify({
      userId,
      tokenVersion,
      jti: crypto.randomUUID(),
      exp: Date.now() + SESSION_TTL_MS,
    })
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string): { userId: string; tokenVersion: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = sign(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed?.userId || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return { userId: String(parsed.userId), tokenVersion: Number(parsed.tokenVersion ?? 1) };
  } catch {
    return null;
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function setSessionCookie(res: Response, userId: string, tokenVersion = 1) {
  const token = createSessionToken(userId, tokenVersion);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
}

// Origin check for state-changing requests (CSRF defense alongside SameSite=Lax)
export function requireSameOrigin(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  const host = req.headers.host || '';
  const allowed = new Set<string>([
    `http://${host}`,
    `https://${host}`,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
  ]);
  if (process.env.ALLOWED_ORIGIN) allowed.add(process.env.ALLOWED_ORIGIN);
  if (!allowed.has(origin)) {
    return res.status(403).json({ error: 'Invalid request origin.' });
  }
  next();
}

const loginFailures = new Map<string, number[]>();

function rateKey(req: Request, email: string): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `${ip}|${email.trim().toLowerCase()}`;
}

export function isLoginRateLimited(req: Request, email: string): boolean {
  const key = rateKey(req, email);
  const cutoff = Date.now() - RATE_WINDOW_MS;
  const recent = (loginFailures.get(key) || []).filter((ts) => ts > cutoff);
  loginFailures.set(key, recent);
  return recent.length >= MAX_FAILURES;
}

export function recordLoginFailure(req: Request, email: string) {
  const key = rateKey(req, email);
  const cutoff = Date.now() - RATE_WINDOW_MS;
  const recent = (loginFailures.get(key) || []).filter((ts) => ts > cutoff);
  recent.push(Date.now());
  loginFailures.set(key, recent);
}

export function clearLoginFailures(req: Request, email: string) {
  loginFailures.delete(rateKey(req, email));
}

export function attachSession(req: Request, _res: Response, next: NextFunction) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    const verified = verifySessionToken(token);
    if (verified) {
      const user = getUserById(verified.userId);
      if (user && user.active && user.tokenVersion === verified.tokenVersion) {
        req.user = sanitizeUser(user) ?? undefined;
      }
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource.' });
    }
    next();
  };
}
