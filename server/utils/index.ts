/**
 * Backend Utility Helpers & Typed HTTP/Domain Errors (`server/utils/index.ts`)
 */
import type { NextFunction, Request, Response } from 'express';
import type {
  AdminUser,
  CustomerUser,
  PublicAdminUser,
  PublicCustomer,
} from '../../src/shared/types';

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, message: string, code = 'HTTP_ERROR', details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class DatabaseUnavailableError extends HttpError {
  constructor(
    message = 'Primary database (MongoDB Atlas) is currently unavailable. Please try again shortly.',
  ) {
    super(503, message, 'DATABASE_UNAVAILABLE');
    this.name = 'DatabaseUnavailableError';
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function getSafeBaseUrl(req: Request): string {
  const candidate = (process.env.API_BASE_URL || process.env.APP_URL || '').trim();
  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // fall through
    }
  }
  const rawHost = String(req.get('host') || 'localhost:3000').replace(/[\r\n\s]/g, '');
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  const proto = req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${safeHost}`;
}

export function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function parseSafeIsoDate(raw: unknown, fallbackIso: string): string | null {
  if (!raw) return fallbackIso;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function detectImageType(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  const hdr6 = buf.subarray(0, 6).toString('ascii');
  if (hdr6 === 'GIF87a' || hdr6 === 'GIF89a') {
    return { ext: 'gif', mime: 'image/gif' };
  }
  return null;
}

export const UPLOAD_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

export function toPublicCustomer(u: CustomerUser): PublicCustomer {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    status: u.status,
    group: u.group,
    wishlistProductIds: u.wishlistProductIds || [],
    addresses: u.addresses || [],
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

export function toPublicAdmin(a: AdminUser): PublicAdminUser {
  return {
    id: a.id,
    name: a.name,
    email: a.email,
    role: a.role,
    active: a.active,
    createdAt: a.createdAt,
    lastLoginAt: a.lastLoginAt,
  };
}

export function slugifyText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
