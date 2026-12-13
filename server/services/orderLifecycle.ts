/**
 * Order Lifecycle State Machine, Payment Integrity & Login Brute-Force Protection
 */

import type { OrderStatus, PaymentMethod, PaymentStatus } from '../../src/shared/types';

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  New: ['New', 'Pending', 'Confirmed', 'Processing', 'Packed', 'Cancelled'],
  Pending: ['Pending', 'Confirmed', 'Processing', 'Packed', 'Cancelled'],
  Confirmed: ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Cancelled'],
  Processing: ['Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'],
  Packed: ['Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'],
  Shipped: ['Shipped', 'Out for Delivery', 'Delivered', 'Returned'],
  'Out for Delivery': ['Out for Delivery', 'Delivered', 'Returned'],
  Delivered: ['Delivered', 'Returned', 'Refunded'],
  Cancelled: ['Cancelled', 'Refunded'],
  Returned: ['Returned', 'Refunded'],
  Refunded: ['Refunded'],
};

export function isValidOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  const allowed = ALLOWED_ORDER_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function getAllowedNextStatuses(from: OrderStatus): OrderStatus[] {
  return [...(ALLOWED_ORDER_TRANSITIONS[from] || [from])];
}

export function resolveInitialPaymentStatus(method: PaymentMethod): PaymentStatus {
  // Never trust a frontend "paid" flag: COD starts Unpaid, digital methods start Pending Verification
  return method === 'Cash on Delivery' ? 'Unpaid' : 'Pending Verification';
}

export function validatePaymentReferenceForMethod(
  method: PaymentMethod,
  reference?: string,
): { valid: boolean; reason?: string } {
  if (method === 'Cash on Delivery') return { valid: true };
  const clean = String(reference || '').trim();
  if (!clean) {
    return {
      valid: false,
      reason: `Please provide a valid ${method} transaction or authorization reference.`,
    };
  }
  const compactDigits = clean.replace(/[\s-]/g, '');
  if (/^\d{13,19}$/.test(compactDigits)) {
    return {
      valid: false,
      reason: 'Do not enter raw card numbers. Provide your payment gateway authorization reference instead.',
    };
  }
  if (clean.length < 6 || clean.length > 120) {
    return { valid: false, reason: 'Payment reference must be between 6 and 120 characters.' };
  }
  if (!/^[a-zA-Z0-9._:/ -]+$/.test(clean)) {
    return { valid: false, reason: 'Payment reference contains unsupported characters.' };
  }
  return { valid: true };
}

interface LockoutRecord {
  failures: number;
  lockedUntil: number;
  lastAttemptAt: number;
}

export class LoginAttemptGuard {
  private readonly records = new Map<string, LockoutRecord>();
  private readonly maxFailures: number;
  private readonly lockoutMs: number;
  private readonly maxKeys = 5000;

  constructor(maxFailures = 5, lockoutMs = 10 * 60 * 1000) {
    this.maxFailures = maxFailures;
    this.lockoutMs = lockoutMs;
  }

  private normalizeKey(identifier: string, ip: string): string {
    return `${identifier.trim().toLowerCase()}::${ip.trim()}`;
  }

  check(identifier: string, ip: string, now = Date.now()): { blocked: boolean; retryAfterSeconds: number } {
    const key = this.normalizeKey(identifier, ip);
    const rec = this.records.get(key);
    if (!rec) return { blocked: false, retryAfterSeconds: 0 };
    if (rec.lockedUntil > now) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)),
      };
    }
    if (rec.lockedUntil > 0 && rec.lockedUntil <= now) {
      this.records.delete(key);
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }

  recordFailure(identifier: string, ip: string, now = Date.now()): void {
    if (this.records.size >= this.maxKeys) {
      for (const [k, v] of this.records.entries()) {
        if (now - v.lastAttemptAt > this.lockoutMs * 2) {
          this.records.delete(k);
        }
      }
    }
    const key = this.normalizeKey(identifier, ip);
    const prev = this.records.get(key);
    const failures = (prev ? prev.failures : 0) + 1;
    const lockedUntil = failures >= this.maxFailures ? now + this.lockoutMs : 0;
    this.records.set(key, { failures, lockedUntil, lastAttemptAt: now });
  }

  recordSuccess(identifier: string, ip: string): void {
    this.records.delete(this.normalizeKey(identifier, ip));
  }
}

export const loginAttemptGuard = new LoginAttemptGuard(5, 10 * 60 * 1000);
