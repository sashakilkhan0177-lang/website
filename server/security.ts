import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import type { AdminRole } from '../src/shared/types';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface SessionRecord {
  token: string;
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  createdAt: number;
  expiresAt: number;
}

interface StoredSessionRecord {
  tokenHash: string;
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  createdAt: number;
  expiresAt: number;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function maskEmailAddress(email: string): string {
  const clean = String(email || '').trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function maskPersonName(name: string): string {
  const clean = String(name || '').trim();
  if (!clean) return 'Client';
  return clean
    .split(/\s+/)
    .map((part) => {
      if (part.length <= 1) return '*';
      if (part.length === 2) return `${part[0]}*`;
      return `${part[0]}***${part[part.length - 1]}`;
    })
    .join(' ');
}

import { getServerConfig } from '../config/env';

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_ACTIVE_SESSIONS = 2000;
const SESSIONS_DIR = path.resolve(process.cwd(), 'data');
const SESSIONS_FILE = path.join(SESSIONS_DIR, '.sessions.json');
const sessions = new Map<string, StoredSessionRecord>();

export const ADMIN_SESSION_COOKIE_NAME = 'brv_admin_session';

function getCookieSecret(): string {
  return getServerConfig().security.sessionSecret;
}

export function signCookieToken(rawToken: string): string {
  const sig = crypto
    .createHmac('sha256', getCookieSecret())
    .update(rawToken)
    .digest('hex');
  return `${rawToken}.${sig}`;
}

export function verifySignedCookieToken(cookieValue: string): string | null {
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return null;
  const rawToken = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!rawToken || !sig) return null;
  const expected = crypto
    .createHmac('sha256', getCookieSecret())
    .update(rawToken)
    .digest('hex');
  return safeEqualString(sig, expected) ? rawToken : null;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const origin = String(req.headers.origin || '').toLowerCase();
  return req.secure || xfProto.includes('https') || origin.startsWith('https://');
}

export function setAdminSessionCookie(req: Request, res: Response, rawToken: string): void {
  const signedValue = signCookieToken(rawToken);
  const httpsReq = isHttpsRequest(req);
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(signedValue)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
    httpsReq ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (httpsReq) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearAdminSessionCookie(req: Request, res: Response): void {
  const httpsReq = isHttpsRequest(req);
  const parts = [
    `${ADMIN_SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    httpsReq ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (httpsReq) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function loadPersistedSessions(): void {
  try {
    if (!fs.existsSync(SESSIONS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    if (!Array.isArray(raw)) return;
    const now = Date.now();
    for (const rec of raw) {
      if (
        rec &&
        typeof rec.subjectId === 'string' &&
        typeof rec.expiresAt === 'number' &&
        rec.expiresAt > now
      ) {
        const tokenHash =
          typeof rec.tokenHash === 'string' && rec.tokenHash.length === 64
            ? rec.tokenHash
            : typeof rec.token === 'string' && rec.token.length > 0
              ? hashSessionToken(rec.token)
              : '';
        if (!tokenHash) continue;
        sessions.set(tokenHash, {
          tokenHash,
          subjectId: rec.subjectId,
          email: String(rec.email || ''),
          kind: rec.kind === 'admin' ? 'admin' : 'customer',
          role: rec.role,
          createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : now,
          expiresAt: rec.expiresAt,
        });
      }
    }
  } catch {
    // Ignore corrupt or missing session file; starts clean
  }
}

function persistSessions(): void {
  try {
    if (!fs.existsSync(SESSIONS_DIR)) {
      fs.mkdirSync(SESSIONS_DIR, { recursive: true, mode: 0o700 });
    }
    const tmp = `${SESSIONS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(sessions.values())), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, SESSIONS_FILE);
    fs.chmodSync(SESSIONS_FILE, 0o600);
  } catch {
    // Non-fatal in read-only environments
  }
}

loadPersistedSessions();

function pruneExpiredSessions(now: number): void {
  for (const [tokHash, rec] of sessions.entries()) {
    if (rec.expiresAt < now) {
      sessions.delete(tokHash);
    }
  }
  while (sessions.size >= MAX_ACTIVE_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}

export const MOBILE_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export function createSession(params: {
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  ttlMs?: number;
}): SessionRecord {
  const now = Date.now();
  pruneExpiredSessions(now);
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const ttl =
    typeof params.ttlMs === 'number' && params.ttlMs > 0
      ? Math.min(params.ttlMs, MOBILE_SESSION_TTL_MS)
      : SESSION_TTL_MS;
  const stored: StoredSessionRecord = {
    tokenHash,
    subjectId: params.subjectId,
    email: params.email,
    kind: params.kind,
    role: params.role,
    createdAt: now,
    expiresAt: now + ttl,
  };
  sessions.set(tokenHash, stored);
  persistSessions();
  return {
    token,
    subjectId: stored.subjectId,
    email: stored.email,
    kind: stored.kind,
    role: stored.role,
    createdAt: stored.createdAt,
    expiresAt: stored.expiresAt,
  };
}

export function extractSessionToken(
  req: Request,
  expectedKind?: 'customer' | 'admin',
): { token: string; source: 'bearer' | 'cookie' } | null {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  if (!expectedKind || expectedKind === 'admin') {
    const cookies = parseCookies(req.headers.cookie);
    const rawCookie = cookies[ADMIN_SESSION_COOKIE_NAME];
    if (rawCookie) {
      const verifiedToken = verifySignedCookieToken(rawCookie);
      if (verifiedToken) return { token: verifiedToken, source: 'cookie' };
    }
  }
  return null;
}

export function verifyCookieCsrf(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw) return true;
  const origin = String(req.headers.origin || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === host.toLowerCase()) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getSessionFromRequest(
  req: Request,
  expectedKind?: 'customer' | 'admin',
): (SessionRecord & { authSource: 'bearer' | 'cookie' }) | null {
  const extracted = extractSessionToken(req, expectedKind);
  if (!extracted) return null;
  const tokenHash = hashSessionToken(extracted.token);
  const session = sessions.get(tokenHash);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(tokenHash);
    persistSessions();
    return null;
  }
  if (expectedKind && session.kind !== expectedKind) return null;
  return {
    token: extracted.token,
    subjectId: session.subjectId,
    email: session.email,
    kind: session.kind,
    role: session.role,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    authSource: extracted.source,
  };
}

export function revokeSession(req: Request): void {
  let changed = false;
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token && sessions.delete(hashSessionToken(token))) {
      changed = true;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[ADMIN_SESSION_COOKIE_NAME];
  if (rawCookie) {
    const verified = verifySignedCookieToken(rawCookie);
    if (verified && sessions.delete(hashSessionToken(verified))) {
      changed = true;
    }
  }
  if (changed) persistSessions();
}

export function revokeSessionsForSubject(subjectId: string, kind?: 'customer' | 'admin'): void {
  let changed = false;
  for (const [tokenHash, rec] of sessions.entries()) {
    if (rec.subjectId === subjectId && (!kind || rec.kind === kind)) {
      sessions.delete(tokenHash);
      changed = true;
    }
  }
  if (changed) persistSessions();
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const MAX_KEYS = 5000;

  return (req: Request, res: Response, next: NextFunction) => {
    // Use Express req.ip (respects trust proxy = 1) so clients cannot spoof X-Forwarded-For[0]
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();

    if (hits.size > MAX_KEYS) {
      for (const [k, timestamps] of hits.entries()) {
        const recent = timestamps.filter((ts) => now - ts < windowMs);
        if (recent.length === 0) hits.delete(k);
        else hits.set(k, recent);
      }
    }

    const list = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    list.push(now);
    hits.set(key, list);
    next();
  };
}

export function stripDollarKeys<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripDollarKeys(item)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      cleaned[key] = stripDollarKeys(value);
    }
    return cleaned as T;
  }
  return input;
}
