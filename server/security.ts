/**
 * Security, Password Hashing (bcryptjs + scrypt legacy), Signed HMAC + MongoDB Sessions,
 * HTTP-only Cookies, CSRF Verification & Input Sanitization (`server/security.ts`)
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { getServerConfig } from '../config/env';
import type { AdminRole } from '../src/shared/types';
import { resolveActiveStorageMode, sessionRepository } from './repositories';
import { HttpError } from './utils';
import { hashPassword, verifyPassword } from './utils/passwords';

export { hashPassword, verifyPassword };

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface SessionRecord {
  sid?: string;
  token: string;
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  createdAt: number;
  expiresAt: number;
}

interface StoredSessionRecord {
  sid?: string;
  tokenHash: string;
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  createdAt: number;
  expiresAt: number;
}

interface SignedTokenClaims {
  sid: string;
  sub: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  iat: number;
  exp: number;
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

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
export const MOBILE_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const MAX_ACTIVE_SESSIONS = 2000;
const SESSIONS_DIR = path.resolve(process.cwd(), 'data');
const SESSIONS_FILE = path.join(SESSIONS_DIR, '.sessions.json');
const sessions = new Map<string, StoredSessionRecord>();

export const ADMIN_SESSION_COOKIE_NAME = 'brv_admin_session';
export const CUSTOMER_SESSION_COOKIE_NAME = 'brv_customer_session';

function getSigningSecret(): string {
  const cfg = getServerConfig();
  const secret = cfg.security.sessionSecret || cfg.security.jwtSecret;
  if (!secret) {
    throw new HttpError(
      503,
      'Authentication signing secret is not configured on the server.',
      'SESSION_SECRET_MISSING',
    );
  }
  return secret;
}

function signSessionClaims(claims: SignedTokenClaims): string {
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigHex = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigHex}`;
}

export function verifySignedSessionClaims(token: string): SignedTokenClaims | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payloadB64 || !sig) return null;

  let secret = '';
  try {
    secret = getSigningSecret();
  } catch {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<SignedTokenClaims>;
    if (
      !parsed ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.email !== 'string' ||
      (parsed.kind !== 'customer' && parsed.kind !== 'admin') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed as SignedTokenClaims;
  } catch {
    return null;
  }
}

export function signCookieToken(rawToken: string): string {
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(rawToken)
    .digest('hex');
  return `${rawToken}.${sig}`;
}

export function verifySignedCookieToken(cookieValue: string): string | null {
  const lastDot = cookieValue.lastIndexOf('.');
  if (lastDot <= 0) return null;
  const rawToken = cookieValue.slice(0, lastDot);
  const sig = cookieValue.slice(lastDot + 1);
  if (!rawToken || !sig) return null;

  let secret = '';
  try {
    secret = getSigningSecret();
  } catch {
    return null;
  }

  const expected = crypto
    .createHmac('sha256', secret)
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

function appendSessionCookie(
  req: Request,
  res: Response,
  cookieName: string,
  rawToken: string,
  ttlMs = SESSION_TTL_MS,
): void {
  const signedValue = signCookieToken(rawToken);
  const httpsReq = isHttpsRequest(req);
  const maxAgeSeconds = Math.floor(ttlMs / 1000);
  const parts = [
    `${cookieName}=${encodeURIComponent(signedValue)}`,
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

function expireSessionCookie(req: Request, res: Response, cookieName: string): void {
  const httpsReq = isHttpsRequest(req);
  const parts = [
    `${cookieName}=`,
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

export function setAdminSessionCookie(req: Request, res: Response, rawToken: string): void {
  appendSessionCookie(req, res, ADMIN_SESSION_COOKIE_NAME, rawToken, SESSION_TTL_MS);
}

export function clearAdminSessionCookie(req: Request, res: Response): void {
  expireSessionCookie(req, res, ADMIN_SESSION_COOKIE_NAME);
}

export function setCustomerSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  ttlMs = MOBILE_SESSION_TTL_MS,
): void {
  appendSessionCookie(req, res, CUSTOMER_SESSION_COOKIE_NAME, rawToken, ttlMs);
}

export function clearCustomerSessionCookie(req: Request, res: Response): void {
  expireSessionCookie(req, res, CUSTOMER_SESSION_COOKIE_NAME);
}

function shouldUseLocalSessionFile(): boolean {
  const cfg = getServerConfig();
  return !cfg.app.isProduction && !cfg.app.isVercel && cfg.database.allowLocalDevStorage && !cfg.database.mongodbUri;
}

function loadPersistedSessions(): void {
  if (!shouldUseLocalSessionFile()) return;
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
          sid: typeof rec.sid === 'string' ? rec.sid : undefined,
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
    // Ignore corrupt or missing session file
  }
}

function persistSessions(): void {
  if (!shouldUseLocalSessionFile()) return;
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

function buildSessionRecord(params: {
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  ttlMs?: number;
}): { session: SessionRecord; stored: StoredSessionRecord } {
  const now = Date.now();
  pruneExpiredSessions(now);
  const ttl =
    typeof params.ttlMs === 'number' && params.ttlMs > 0
      ? Math.min(params.ttlMs, MOBILE_SESSION_TTL_MS)
      : SESSION_TTL_MS;
  const sid = `sid-${crypto.randomUUID()}`;
  const expiresAt = now + ttl;
  const token = signSessionClaims({
    sid,
    sub: params.subjectId,
    email: params.email,
    kind: params.kind,
    role: params.role,
    iat: now,
    exp: expiresAt,
  });
  const tokenHash = hashSessionToken(token);
  const stored: StoredSessionRecord = {
    sid,
    tokenHash,
    subjectId: params.subjectId,
    email: params.email,
    kind: params.kind,
    role: params.role,
    createdAt: now,
    expiresAt,
  };
  sessions.set(tokenHash, stored);
  persistSessions();

  return {
    stored,
    session: {
      sid,
      token,
      subjectId: stored.subjectId,
      email: stored.email,
      kind: stored.kind,
      role: stored.role,
      createdAt: stored.createdAt,
      expiresAt: stored.expiresAt,
    },
  };
}

export function createSession(params: {
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  ttlMs?: number;
}): SessionRecord {
  const { session, stored } = buildSessionRecord(params);
  if (resolveActiveStorageMode() === 'mongodb') {
    sessionRepository
      .upsert({
        sid: stored.sid,
        tokenHash: stored.tokenHash,
        subjectId: stored.subjectId,
        email: stored.email,
        kind: stored.kind,
        role: stored.role,
        expiresAt: new Date(stored.expiresAt),
      })
      .catch(() => {});
  }
  return session;
}

export async function createPersistedSession(params: {
  subjectId: string;
  email: string;
  kind: 'customer' | 'admin';
  role?: AdminRole;
  ttlMs?: number;
}): Promise<SessionRecord> {
  const { session, stored } = buildSessionRecord(params);
  if (resolveActiveStorageMode() === 'mongodb') {
    await sessionRepository.upsert({
      sid: stored.sid,
      tokenHash: stored.tokenHash,
      subjectId: stored.subjectId,
      email: stored.email,
      kind: stored.kind,
      role: stored.role,
      expiresAt: new Date(stored.expiresAt),
    });
  }
  return session;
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
  const cookies = parseCookies(req.headers.cookie);
  if (expectedKind === 'customer') {
    const rawCustCookie = cookies[CUSTOMER_SESSION_COOKIE_NAME];
    if (rawCustCookie) {
      const verifiedToken = verifySignedCookieToken(rawCustCookie);
      if (verifiedToken) return { token: verifiedToken, source: 'cookie' };
    }
    return null;
  }
  if (!expectedKind || expectedKind === 'admin') {
    const rawAdminCookie = cookies[ADMIN_SESSION_COOKIE_NAME];
    if (rawAdminCookie) {
      const verifiedToken = verifySignedCookieToken(rawAdminCookie);
      if (verifiedToken) return { token: verifiedToken, source: 'cookie' };
    }
    if (!expectedKind) {
      const rawCustCookie = cookies[CUSTOMER_SESSION_COOKIE_NAME];
      if (rawCustCookie) {
        const verifiedToken = verifySignedCookieToken(rawCustCookie);
        if (verifiedToken) return { token: verifiedToken, source: 'cookie' };
      }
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

  const claims = verifySignedSessionClaims(extracted.token);
  if (claims && expectedKind && claims.kind !== expectedKind) {
    return null;
  }

  const tokenHash = hashSessionToken(extracted.token);
  const session = sessions.get(tokenHash);
  if (session) {
    if (session.expiresAt < Date.now()) {
      sessions.delete(tokenHash);
      persistSessions();
      return null;
    }
    if (expectedKind && session.kind !== expectedKind) return null;
    return {
      sid: session.sid,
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

  return null;
}

export async function resolveSessionFromRequest(
  req: Request,
  expectedKind?: 'customer' | 'admin',
): Promise<(SessionRecord & { authSource: 'bearer' | 'cookie' }) | null> {
  const extracted = extractSessionToken(req, expectedKind);
  if (!extracted) return null;

  const claims = verifySignedSessionClaims(extracted.token);
  if (!claims) return null;
  if (expectedKind && claims.kind !== expectedKind) return null;

  const tokenHash = hashSessionToken(extracted.token);
  const storageMode = resolveActiveStorageMode();

  if (storageMode === 'mongodb') {
    const dbSession = await sessionRepository.findByTokenHash(tokenHash);
    if (!dbSession) {
      sessions.delete(tokenHash);
      return null;
    }
    if (expectedKind && dbSession.kind !== expectedKind) return null;
    const expMs =
      dbSession.expiresAt instanceof Date
        ? dbSession.expiresAt.getTime()
        : new Date(dbSession.expiresAt).getTime();
    if (expMs <= Date.now()) {
      sessions.delete(tokenHash);
      return null;
    }
    return {
      sid: dbSession.sid || claims.sid,
      token: extracted.token,
      subjectId: dbSession.subjectId,
      email: dbSession.email,
      kind: dbSession.kind,
      role: (dbSession.role as AdminRole | undefined) || claims.role,
      createdAt: claims.iat,
      expiresAt: expMs,
      authSource: extracted.source,
    };
  }

  return getSessionFromRequest(req, expectedKind);
}

function collectRequestTokenHashes(req: Request): string[] {
  const hashes: string[] = [];
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) hashes.push(hashSessionToken(token));
  }
  const cookies = parseCookies(req.headers.cookie);
  for (const name of [ADMIN_SESSION_COOKIE_NAME, CUSTOMER_SESSION_COOKIE_NAME]) {
    const rawCookie = cookies[name];
    if (rawCookie) {
      const verified = verifySignedCookieToken(rawCookie);
      if (verified) hashes.push(hashSessionToken(verified));
    }
  }
  return hashes;
}

export function revokeSession(req: Request): void {
  const hashes = collectRequestTokenHashes(req);
  let changed = false;
  for (const h of hashes) {
    if (sessions.delete(h)) changed = true;
    if (resolveActiveStorageMode() === 'mongodb') {
      sessionRepository.deleteByTokenHash(h).catch(() => {});
    }
  }
  if (changed) persistSessions();
}

export async function revokePersistedSession(req: Request): Promise<void> {
  const hashes = collectRequestTokenHashes(req);
  let changed = false;
  for (const h of hashes) {
    if (sessions.delete(h)) changed = true;
    if (resolveActiveStorageMode() === 'mongodb') {
      await sessionRepository.deleteByTokenHash(h);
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
  if (resolveActiveStorageMode() === 'mongodb') {
    sessionRepository.deleteForSubject(subjectId, kind).catch(() => {});
  }
}

export async function revokePersistedSessionsForSubject(
  subjectId: string,
  kind?: 'customer' | 'admin',
): Promise<void> {
  let changed = false;
  for (const [tokenHash, rec] of sessions.entries()) {
    if (rec.subjectId === subjectId && (!kind || rec.kind === kind)) {
      sessions.delete(tokenHash);
      changed = true;
    }
  }
  if (changed) persistSessions();
  if (resolveActiveStorageMode() === 'mongodb') {
    await sessionRepository.deleteForSubject(subjectId, kind);
  }
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const MAX_KEYS = 5000;

  return (req: Request, res: Response, next: NextFunction) => {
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
      if (
        key.startsWith('$') ||
        key.includes('.') ||
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype'
      ) {
        continue;
      }
      cleaned[key] = stripDollarKeys(value);
    }
    return cleaned as T;
  }
  return input;
}
