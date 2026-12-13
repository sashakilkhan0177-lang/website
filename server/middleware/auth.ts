/**
 * Authentication, RBAC Authorization, Database Readiness & Centralized Error Middleware
 * (`server/middleware/auth.ts`)
 */
import type { NextFunction, Request, Response } from 'express';
import { hasPermission } from '../../src/shared/commerce';
import type { AdminPermission } from '../../src/shared/types';
import { adminUserRepository, assertDatabaseAvailable, userRepository } from '../repositories';
import { resolveSessionFromRequest, verifyCookieCsrf } from '../security';
import type { AuthenticatedAdminRequest, AuthenticatedCustomerRequest } from '../types';
import { DatabaseUnavailableError, HttpError } from '../utils';
import { logStructured } from './observability';

/**
 * Ensures active storage is available before handling data routes.
 * In production, if MongoDB Atlas is unavailable, fails safely with HTTP 503.
 * Health endpoints bypass this check so operators can always diagnose outages.
 */
export function requireDatabaseReady(req: Request, _res: Response, next: NextFunction): void {
  if (
    req.path === '/health' ||
    req.path === '/health/db' ||
    req.path === '/v1/health' ||
    req.path === '/v1/health/db' ||
    req.path === '/v1/admin/system-health' ||
    req.path === '/admin/system-health'
  ) {
    next();
    return;
  }
  try {
    assertDatabaseAvailable();
    next();
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      logStructured('error', 'Database readiness check failed', {
        path: req.path,
        method: req.method,
        requestId: (req as Request & { requestId?: string }).requestId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    next(err);
  }
}

export function requireAdmin(permission?: AdminPermission) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const session = await resolveSessionFromRequest(req, 'admin');
      if (!session || !session.role) {
        res.status(401).json({ error: 'Admin authentication required.' });
        return;
      }
      if (session.authSource === 'cookie' && !verifyCookieCsrf(req)) {
        res.status(403).json({ error: 'Cross-site request validation failed.' });
        return;
      }
      const admin = await adminUserRepository.findById(session.subjectId);
      if (!admin || !admin.active) {
        res.status(401).json({ error: 'Admin account is no longer active.' });
        return;
      }
      if (permission && !hasPermission(admin.role, permission)) {
        res.status(403).json({
          error: `Insufficient permission (${permission}) for role ${admin.role}.`,
        });
        return;
      }
      (req as AuthenticatedAdminRequest).adminUser = admin;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function requireCustomer(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = await resolveSessionFromRequest(req, 'customer');
    if (!session) {
      res.status(401).json({ error: 'Please sign in to access your account.' });
      return;
    }
    if (session.authSource === 'cookie' && !verifyCookieCsrf(req)) {
      res.status(403).json({ error: 'Cross-site request validation failed.' });
      return;
    }
    const user = await userRepository.findById(session.subjectId);
    if (!user || user.status !== 'Active') {
      res.status(401).json({ error: 'Account unavailable.' });
      return;
    }
    (req as AuthenticatedCustomerRequest).customerUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function apiErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.path.startsWith('/api')) {
    next(err);
    return;
  }

  const requestId = (req as Request & { requestId?: string }).requestId;

  if (err instanceof DatabaseUnavailableError) {
    res.status(503).json({
      error: err.message,
      code: err.code,
      requestId,
    });
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
      requestId,
    });
    return;
  }

  const errObj = err as { status?: number; type?: string; code?: number; message?: string };
  if (errObj?.type === 'entity.parse.failed' || errObj?.status === 400) {
    res.status(400).json({ error: 'Invalid JSON request payload.', requestId });
    return;
  }
  if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
    res.status(413).json({ error: 'Request payload is too large.', requestId });
    return;
  }
  if (errObj?.code === 11000) {
    res.status(409).json({ error: 'A record with this unique identifier already exists.', requestId });
    return;
  }

  logStructured('error', 'Unhandled API error', {
    requestId,
    path: req.path,
    method: req.method,
    error: err instanceof Error ? err.message : String(err),
  });
  res.status(500).json({
    error: 'An unexpected server error occurred. Please try again.',
    requestId,
  });
}
