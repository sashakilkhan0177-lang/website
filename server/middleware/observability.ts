/**
 * Production Observability, Structured Logging & HTTP Hardening Middleware
 *
 * - Attaches a sanitized X-Request-Id to every request & response
 * - Redacts sensitive fields before writing structured JSON logs
 * - Configures Helmet security headers while preserving iframe preview compatibility
 * - Enables gzip/deflate response compression
 */

import crypto from 'crypto';
import compression from 'compression';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';

const SENSITIVE_KEY_PATTERN =
  /pass(word|code)?|token|secret|authorization|cookie|api[-_]?key|private[-_]?key|credit|card|cvv|mongodb|uri/i;

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .replace(/mongodb(\+srv)?:\/\/[^\s)]+/gi, '[MONGODB_URI_REDACTED]');
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function logStructured(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {},
) {
  const payload = {
    ts: new Date().toISOString(),
    level,
    service: 'brelvano-api',
    event,
    ...(redactSensitiveData(meta) as Record<string, unknown>),
  };
  const line = JSON.stringify(payload);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const incoming = String(req.headers['x-request-id'] || '').trim();
  const safeId =
    incoming && /^[a-zA-Z0-9._-]{8,64}$/.test(incoming)
      ? incoming
      : `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  (req as Request & { requestId: string }).requestId = safeId;
  res.setHeader('X-Request-Id', safeId);
  next();
}

export function apiRequestLoggerMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith('/api')) {
    next();
    return;
  }
  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const reqId = (req as Request & { requestId?: string }).requestId || 'unknown';
    if (res.statusCode >= 500) {
      logStructured('error', 'http_request_error', {
        requestId: reqId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs,
      });
    } else if (res.statusCode === 401 || res.statusCode === 403 || res.statusCode === 429) {
      logStructured('warn', 'http_security_event', {
        requestId: reqId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs,
      });
    }
  });
  next();
}

export const helmetMiddleware = helmet({
  // Keep preview iframe & Vite dev client working cleanly
  frameguard: false,
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
});

export const compressionMiddleware = compression({
  threshold: 1024,
});
