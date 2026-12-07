import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateServerEnv } from '../config/env';
import {
  ALL_MONGOOSE_MODELS,
  BRELVANO_MONGOOSE_COLLECTIONS,
  AuditLogModel,
  CartModel,
  CouponModel,
  NotificationModel,
  OrderModel,
  ProductModel,
  SessionModel,
  UserModel,
} from './models';
import { redactSensitiveData } from './middleware/observability';
import { mongoLifecycle, sanitizeDatabaseError } from './services/mongoLifecycle';
import {
  LoginAttemptGuard,
  getAllowedNextStatuses,
  isValidOrderTransition,
  resolveInitialPaymentStatus,
  validatePaymentReferenceForMethod,
} from './services/orderLifecycle';
import fs from 'fs';
import path from 'path';
import {
  createSession,
  hashSessionToken,
  maskEmailAddress,
  revokeSessionsForSubject,
  stripDollarKeys,
} from './security';
import { hasPermission } from '../src/shared/commerce';

describe('Phase 4 — Environment Validation (Zod)', () => {
  it('accepts safe default environment with warnings when optional integrations are unset', () => {
    const res = validateServerEnv({
      NODE_ENV: 'development',
      PORT: '3000',
    });
    assert.equal(res.ok, true);
    assert.equal(res.errors.length, 0);
    assert.ok(res.warnings.some((w) => w.includes('MONGODB_URI')));
  });

  it('rejects malformed MONGODB_URI that does not start with mongodb:// or mongodb+srv://', () => {
    const res = validateServerEnv({
      NODE_ENV: 'production',
      MONGODB_URI: 'postgres://user:pass@host:5432/db',
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('MONGODB_URI')));
  });

  it('rejects short ENCRYPTION_KEY and invalid REDIS_URL', () => {
    const res = validateServerEnv({
      ENCRYPTION_KEY: 'too-short',
      REDIS_URL: 'http://not-redis',
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('ENCRYPTION_KEY')));
    assert.ok(res.errors.some((e) => e.includes('REDIS_URL')));
  });
});

describe('Phase 3 — MongoDB 20-Collection Mongoose Schema & Index Architecture', () => {
  it('defines and registers all 20 required Brelvano collections', () => {
    assert.equal(BRELVANO_MONGOOSE_COLLECTIONS.length, 20);
    assert.equal(Object.keys(ALL_MONGOOSE_MODELS).length, 20);
    const expected = [
      'users',
      'products',
      'categories',
      'subcategories',
      'orders',
      'payments',
      'coupons',
      'reviews',
      'wishlists',
      'addresses',
      'notifications',
      'auditLogs',
      'carts',
      'inventoryTransactions',
      'campaigns',
      'popups',
      'storeSettings',
      'deviceTokens',
      'sessions',
      'mobileApiKeys',
    ];
    for (const col of expected) {
      assert.ok(
        (BRELVANO_MONGOOSE_COLLECTIONS as readonly string[]).includes(col),
        `Missing required collection: ${col}`,
      );
    }
  });

  it('configures unique, text, and TTL indexes on critical collections', () => {
    const productIndexes = ProductModel.schema.indexes();
    assert.ok(
      productIndexes.some(([fields]) => Object.values(fields).includes('text')),
      'ProductModel must define a text search index',
    );

    const userEmailPath = UserModel.schema.path('email') as { options?: { unique?: boolean } };
    assert.equal(userEmailPath.options?.unique, true);

    const orderNumPath = OrderModel.schema.path('orderNumber') as { options?: { unique?: boolean } };
    assert.equal(orderNumPath.options?.unique, true);

    const couponCodePath = CouponModel.schema.path('code') as { options?: { unique?: boolean } };
    assert.equal(couponCodePath.options?.unique, true);

    const ttlModels = [
      { name: 'NotificationModel', schema: NotificationModel.schema },
      { name: 'AuditLogModel', schema: AuditLogModel.schema },
      { name: 'CartModel', schema: CartModel.schema },
      { name: 'SessionModel', schema: SessionModel.schema },
    ];
    for (const m of ttlModels) {
      const hasTtl = m.schema
        .indexes()
        .some(([, opts]) => typeof (opts as { expireAfterSeconds?: number })?.expireAfterSeconds === 'number');
      assert.ok(hasTtl, `${m.name} must define a TTL retention index`);
    }
  });
});

describe('Phase 5 & 6 — Honest Health Diagnostics, Secret Redaction & Injection Defense', () => {
  it('never fakes Connected when MongoDB is not configured/connected', async () => {
    const snapshot = await mongoLifecycle.checkHealth();
    if (!snapshot.configured) {
      assert.equal(snapshot.status, 'disconnected');
      assert.equal(snapshot.pingOk, false);
      assert.notEqual(snapshot.statusBanner, 'Database Perfectly Connected');
    }
  });

  it('strips MongoDB credentials, URIs, and IPv4 addresses from sanitized database errors', () => {
    const raw = new Error(
      'MongoServerSelectionError: connect ECONNREFUSED mongodb+srv://admin:SuperSecret99@cluster0.xyz.mongodb.net/brelvano at 10.24.0.15:27017',
    );
    const cleaned = sanitizeDatabaseError(raw);
    assert.ok(!cleaned.includes('SuperSecret99'));
    assert.ok(!cleaned.includes('cluster0.xyz.mongodb.net'));
    assert.ok(!cleaned.includes('10.24.0.15'));
    assert.ok(cleaned.includes('[mongodb-uri-redacted]'));
    assert.ok(cleaned.includes('[ip-redacted]'));
  });

  it('redacts sensitive credentials, tokens, and URIs from structured logs', () => {
    const redacted = redactSensitiveData({
      email: 'ops@brelvano.com',
      password: 'MySecretPassword!',
      authorization: 'Bearer abcdef123456',
      mongodbUri: 'mongodb+srv://u:p@cluster.mongodb.net/db',
      nested: {
        apiKey: 're_live_12345',
        cardCvv: '999',
        safeField: 'BRV-123456',
      },
    }) as Record<string, unknown>;

    assert.equal(redacted.email, 'ops@brelvano.com');
    assert.equal(redacted.password, '[REDACTED]');
    assert.equal(redacted.authorization, '[REDACTED]');
    assert.equal(redacted.mongodbUri, '[REDACTED]');
    const nested = redacted.nested as Record<string, unknown>;
    assert.equal(nested.apiKey, '[REDACTED]');
    assert.equal(nested.cardCvv, '[REDACTED]');
    assert.equal(nested.safeField, 'BRV-123456');
  });

  it('strips NoSQL operator keys ($gt, $ne) and prototype pollution keys recursively', () => {
    const payload = JSON.parse(
      '{"email":{"$ne":""},"$where":"1==1","__proto__":{"polluted":true},"nested":{"$gt":0,"ok":"yes"}}',
    );
    const cleaned = stripDollarKeys(payload) as Record<string, unknown>;
    assert.deepEqual(cleaned.email, {});
    assert.equal('$where' in cleaned, false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
    assert.deepEqual(cleaned.nested, { ok: 'yes' });
  });
});

describe('Phase 6 — RBAC Least-Privilege, Login Lockout & Order/Payment Integrity', () => {
  it('enforces least-privilege RBAC across all 6 admin roles', () => {
    assert.equal(hasPermission('Super Admin', 'team:write'), true);
    assert.equal(hasPermission('Admin', 'team:write'), false);
    assert.equal(hasPermission('Product Manager', 'products:write'), true);
    assert.equal(hasPermission('Product Manager', 'settings:write'), false);
    assert.equal(hasPermission('Product Manager', 'orders:write'), false);
    assert.equal(hasPermission('Order Manager', 'orders:write'), true);
    assert.equal(hasPermission('Order Manager', 'products:write'), false);
    assert.equal(hasPermission('Customer Support', 'reviews:write'), true);
    assert.equal(hasPermission('Customer Support', 'settings:write'), false);
  });

  it('blocks brute-force logins after 5 consecutive failures and resets on success', () => {
    const guard = new LoginAttemptGuard(5, 60_000);
    const now = 1_700_000_000_000;
    for (let i = 0; i < 4; i++) {
      guard.recordFailure('admin:owner@brelvano.com', '203.0.113.10', now + i * 1000);
      assert.equal(guard.check('admin:owner@brelvano.com', '203.0.113.10', now + i * 1000).blocked, false);
    }
    guard.recordFailure('admin:owner@brelvano.com', '203.0.113.10', now + 5000);
    const locked = guard.check('admin:owner@brelvano.com', '203.0.113.10', now + 6000);
    assert.equal(locked.blocked, true);
    assert.ok(locked.retryAfterSeconds > 0);

    // Different account/IP is unaffected
    assert.equal(guard.check('admin:other@brelvano.com', '203.0.113.10', now + 6000).blocked, false);

    // Unlocks after lockout window expires
    assert.equal(guard.check('admin:owner@brelvano.com', '203.0.113.10', now + 70_000).blocked, false);

    // Resets immediately on success
    guard.recordFailure('admin:owner@brelvano.com', '203.0.113.10', now + 71_000);
    guard.recordSuccess('admin:owner@brelvano.com', '203.0.113.10');
    assert.equal(guard.check('admin:owner@brelvano.com', '203.0.113.10', now + 72_000).blocked, false);
  });

  it('enforces valid order lifecycle transitions and server-authoritative payment status', () => {
    assert.equal(isValidOrderTransition('New', 'Confirmed'), true);
    assert.equal(isValidOrderTransition('Confirmed', 'Shipped'), true);
    assert.equal(isValidOrderTransition('Shipped', 'Delivered'), true);
    assert.equal(isValidOrderTransition('Refunded', 'Shipped'), false);
    assert.equal(isValidOrderTransition('Cancelled', 'Delivered'), false);
    assert.ok(getAllowedNextStatuses('Shipped').includes('Delivered'));

    assert.equal(resolveInitialPaymentStatus('Cash on Delivery'), 'Unpaid');
    assert.equal(resolveInitialPaymentStatus('bKash'), 'Pending Verification');
    assert.equal(resolveInitialPaymentStatus('Nagad'), 'Pending Verification');
    assert.equal(resolveInitialPaymentStatus('Card'), 'Pending Verification');

    assert.equal(validatePaymentReferenceForMethod('bKash', 'BKX99887766').valid, true);
    assert.equal(validatePaymentReferenceForMethod('bKash', '12').valid, false);
    assert.equal(validatePaymentReferenceForMethod('Nagad', '<script>alert(1)</script>').valid, false);
  });

  it('stores only SHA-256 hashed session tokens on disk and masks emails for public tracking', () => {
    const sess = createSession({
      subjectId: 'usr-qa-hash-check',
      email: 'qahash@brelvano.com',
      kind: 'customer',
    });
    const sessionsFile = path.resolve(process.cwd(), 'data', '.sessions.json');
    try {
      const content = fs.readFileSync(sessionsFile, 'utf8');
      assert.ok(!content.includes(sess.token), 'Raw session token must never be written to data/.sessions.json');
      assert.ok(
        content.includes(hashSessionToken(sess.token)),
        'SHA-256 tokenHash must be persisted instead of plaintext token',
      );
    } finally {
      revokeSessionsForSubject('usr-qa-hash-check', 'customer');
    }

    assert.equal(maskEmailAddress('shakil@example.com'), 's***l@example.com');
    assert.equal(maskEmailAddress('ab@example.com'), 'a***@example.com');
  });
});
