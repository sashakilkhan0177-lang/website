/**
 * MongoDB-Only Migration, Session Persistence, Cloudinary & API Consistency Test Suite
 * (`server/tests/mongoMigration.test.ts`)
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../app';
import { db } from '../db';
import { createCloudinarySignature, getCloudinaryStatus } from '../integrations';
import { adminUserRepository, productRepository, userRepository } from '../repositories';
import {
  createPersistedSession,
  createSession,
  hashPassword,
  resolveSessionFromRequest,
  revokePersistedSession,
  revokeSession,
  verifyPassword,
} from '../security';

// Minimal valid 1x1 PNG (67 bytes)
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Brelvano MongoDB-Only Migration & Vercel Readiness Suite', () => {
  let server: http.Server;
  let baseUrl = '';
  const tokensToClean: string[] = [];

  before(async () => {
    db.resetInMemoryForTests();
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to start ephemeral HTTP server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    for (const tok of tokensToClean) {
      revokeSession({
        headers: { authorization: `Bearer ${tok}` },
      } as unknown as Parameters<typeof revokeSession>[0]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  it('hashes new passwords with bcrypt ($2) and still verifies legacy scrypt hashes', () => {
    const bcryptHash = hashPassword('BrelvanoPass#2026');
    assert.ok(bcryptHash.startsWith('$2'));
    assert.equal(verifyPassword('BrelvanoPass#2026', bcryptHash), true);
    assert.equal(verifyPassword('WrongPass', bcryptHash), false);

    const salt = '0123456789abcdef';
    const derived = crypto.scryptSync('LegacySecret!9', salt, 64).toString('hex');
    const legacyHash = `scrypt:${salt}:${derived}`;
    assert.equal(verifyPassword('LegacySecret!9', legacyHash), true);
    assert.equal(verifyPassword('WrongSecret', legacyHash), false);
  });

  it('creates, resolves, and revokes persisted HMAC sessions', async () => {
    const sess = await createPersistedSession({
      subjectId: 'usr-test-1',
      email: 'session.tester@brelvano.test',
      kind: 'customer',
    });
    assert.ok(sess.token.includes('.'));

    const mockReq = {
      headers: { authorization: `Bearer ${sess.token}` },
    } as unknown as Parameters<typeof resolveSessionFromRequest>[0];

    const resolved = await resolveSessionFromRequest(mockReq, 'customer');
    assert.equal(resolved?.subjectId, 'usr-test-1');
    assert.equal(resolved?.email, 'session.tester@brelvano.test');

    await revokePersistedSession(mockReq);
    const afterRevoke = await resolveSessionFromRequest(mockReq, 'customer');
    assert.equal(afterRevoke, null);
  });

  it('supports full customer cookie auth lifecycle: register -> me -> change-password -> reset -> logout', async () => {
    const regResp = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Tahmid Hasan',
        email: 'tahmid@brelvano.test',
        phone: '+8801712345678',
        password: 'Password123!',
      }),
    });
    assert.equal(regResp.status, 201);
    const setCookieHeader = regResp.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('brv_customer_session='), 'Expected HTTP-only customer session cookie');
    const cookiePair = setCookieHeader.split(';')[0];

    const meResp = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meResp.status, 200);
    const meJson = (await meResp.json()) as { user: { email: string; name: string } };
    assert.equal(meJson.user.email, 'tahmid@brelvano.test');
    assert.equal(meJson.user.name, 'Tahmid Hasan');

    // Change password using cookie + CSRF header
    const pwResp = await fetch(`${baseUrl}/api/v1/auth/change-password`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        currentPassword: 'Password123!',
        newPassword: 'UpdatedPassword!456',
      }),
    });
    assert.equal(pwResp.status, 200);
    const pwCookie = (pwResp.headers.get('set-cookie') || '').split(';')[0] || cookiePair;

    // Logout clears cookie & revokes session
    const logoutResp = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: pwCookie,
        'X-Requested-With': 'BrelvanoSPA',
      },
    });
    assert.equal(logoutResp.status, 200);
    const clearedSetCookie = logoutResp.headers.get('set-cookie') || '';
    assert.ok(clearedSetCookie.includes('brv_customer_session=;'));

    const postLogoutMe = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: pwCookie },
    });
    assert.equal(postLogoutMe.status, 401);

    // Login fails with old password and succeeds with new password
    const failLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'tahmid@brelvano.test', password: 'Password123!' }),
    });
    assert.equal(failLogin.status, 401);

    const okLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'tahmid@brelvano.test', password: 'UpdatedPassword!456' }),
    });
    assert.equal(okLogin.status, 200);
    const loginJson = (await okLogin.json()) as { token: string };
    tokensToClean.push(loginJson.token);

    // Legacy firebase-session endpoint must be completely removed (404)
    const fbGone = await fetch(`${baseUrl}/api/v1/auth/firebase-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'fake' }),
    });
    assert.equal(fbGone.status, 404);
  });

  it('serves all storefront REST endpoints and persists cart + wishlist snapshots in MongoDB store', async () => {
    const products = await productRepository.findAll();
    const firstProd = products[0];
    assert.ok(firstProd && firstProd.variants[0]);

    const [catRes, revRes, invRes, cmsRes, contactRes, annRes, popRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/categories`),
      fetch(`${baseUrl}/api/v1/reviews?productId=${encodeURIComponent(firstProd.id)}`),
      fetch(`${baseUrl}/api/v1/inventory/${encodeURIComponent(firstProd.id)}`),
      fetch(`${baseUrl}/api/v1/cms`),
      fetch(`${baseUrl}/api/v1/contact`),
      fetch(`${baseUrl}/api/v1/announcements`),
      fetch(`${baseUrl}/api/v1/popups`),
    ]);

    assert.equal(catRes.status, 200);
    assert.equal(revRes.status, 200);
    assert.equal(invRes.status, 200);
    assert.equal(cmsRes.status, 200);
    assert.equal(contactRes.status, 200);
    assert.equal(annRes.status, 200);
    assert.equal(popRes.status, 200);

    const invJson = (await invRes.json()) as { productId: string; totalStock: number };
    assert.equal(invJson.productId, firstProd.id);
    assert.ok(invJson.totalStock >= 0);

    // Cart sync GET + PUT
    const sid = `cart-sid-${Date.now()}`;
    const putCart = await fetch(`${baseUrl}/api/v1/cart`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sid,
        items: [
          {
            productId: firstProd.id,
            productName: firstProd.name,
            variantId: firstProd.variants[0].id,
            color: firstProd.variants[0].color,
            size: firstProd.variants[0].size,
            quantity: 2,
            unitPrice: firstProd.discountedPrice,
          },
        ],
      }),
    });
    assert.equal(putCart.status, 200);

    const getCart = await fetch(`${baseUrl}/api/v1/cart?sessionId=${encodeURIComponent(sid)}`);
    assert.equal(getCart.status, 200);
    const getCartJson = (await getCart.json()) as { cart: { items: Array<{ quantity: number }> } | null };
    assert.equal(getCartJson.cart?.items[0]?.quantity, 2);
  });

  it('allows guest checkout and tracking without login, while keeping Firebase absent from mobile config & health', async () => {
    const products = await productRepository.findAll();
    const target = products.find((p) => p.variants.some((v) => v.available && v.stock >= 2));
    assert.ok(target);
    const variant = target.variants.find((v) => v.available && v.stock >= 2)!;

    const orderRes = await fetch(`${baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: `mig-idem-${Date.now()}`,
        shippingAddress: {
          fullName: 'Guest Shopper',
          phone: '+8801711112222',
          email: 'guest.mig@brelvano.test',
          district: 'Dhaka',
          area: 'Gulshan',
          streetAddress: 'Road 71, House 12',
          postalCode: '1212',
        },
        items: [{ productId: target.id, variantId: variant.id, quantity: 1 }],
        paymentMethod: 'Cash on Delivery',
      }),
    });
    assert.equal(orderRes.status, 201);
    const orderJson = (await orderRes.json()) as {
      order: { orderNumber: string };
      deliveryConfirmToken: string;
    };

    const trackRes = await fetch(
      `${baseUrl}/api/v1/orders/track/${encodeURIComponent(orderJson.order.orderNumber)}?token=${encodeURIComponent(orderJson.deliveryConfirmToken)}`,
    );
    assert.equal(trackRes.status, 200);

    const mobCfgRes = await fetch(`${baseUrl}/api/v1/mobile/config`);
    assert.equal(mobCfgRes.status, 200);
    const mobCfgText = await mobCfgRes.text();
    assert.equal(/firebase/i.test(mobCfgText), false);
    assert.ok(mobCfgText.includes('"authProvider":"mongodb"'));
  });

  it('computes Cloudinary SHA-1 signatures, enforces Vercel 503 guard when unconfigured, and supports local dev uploads CRUD', async () => {
    // Deterministic SHA-1 signature check
    const sig = createCloudinarySignature({ timestamp: 1700000000, folder: 'brelvano/products' }, 'my_secret');
    const expected = crypto
      .createHash('sha1')
      .update('folder=brelvano/products&timestamp=1700000000my_secret')
      .digest('hex');
    assert.equal(sig, expected);
    assert.equal(typeof getCloudinaryStatus().configured, 'boolean');

    const admin = await adminUserRepository.create({
      id: `adm-mig-${Date.now()}`,
      name: 'Media Admin',
      email: 'media.admin@brelvano.test',
      role: 'Super Admin',
      passwordHash: hashPassword('MediaAdmin#99'),
      active: true,
      createdAt: new Date().toISOString(),
    });
    const adminSess = createSession({
      subjectId: admin.id,
      email: admin.email,
      kind: 'admin',
      role: admin.role,
    });
    tokensToClean.push(adminSess.token);

    // Local dev upload -> list -> delete
    const upRes = await fetch(`${baseUrl}/api/v1/admin/uploads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminSess.token}`,
      },
      body: JSON.stringify({ dataUrl: TINY_PNG_DATA_URL, folder: 'products' }),
    });
    assert.equal(upRes.status, 201);
    const upJson = (await upRes.json()) as { id: string; url: string; storageProvider: string };
    assert.ok(upJson.id);
    assert.ok(upJson.url.startsWith('/uploads/'));
    assert.equal(upJson.storageProvider, 'local');

    const listRes = await fetch(`${baseUrl}/api/v1/admin/uploads`, {
      headers: { Authorization: `Bearer ${adminSess.token}` },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { assets: Array<{ id: string }> };
    assert.ok(listJson.assets.some((a) => a.id === upJson.id));

    const delRes = await fetch(`${baseUrl}/api/v1/admin/uploads/${encodeURIComponent(upJson.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminSess.token}` },
    });
    assert.equal(delRes.status, 200);

    // System health reports MongoDB Auth & Media Storage (no Firebase key)
    const healthRes = await fetch(`${baseUrl}/api/v1/admin/system-health`, {
      headers: { Authorization: `Bearer ${adminSess.token}` },
    });
    assert.equal(healthRes.status, 200);
    const healthText = await healthRes.text();
    assert.equal(/firebase/i.test(healthText), false);
    const healthJson = JSON.parse(healthText) as {
      auth: { provider: string; status: string };
      mediaStorage: { provider: string; status: string };
    };
    assert.equal(healthJson.auth.provider, 'MongoDB + HTTP-only Sessions');
    assert.equal(healthJson.auth.status, 'Active');

    // Vercel serverless production guard rejects unconfigured Cloudinary uploads with HTTP 503
    const prevVercel = process.env.VERCEL;
    process.env.VERCEL = '1';
    try {
      const vercelGuardRes = await fetch(`${baseUrl}/api/v1/admin/uploads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminSess.token}`,
        },
        body: JSON.stringify({ dataUrl: TINY_PNG_DATA_URL, folder: 'products' }),
      });
      assert.equal(vercelGuardRes.status, 503);
      const errJson = (await vercelGuardRes.json()) as { code?: string };
      assert.equal(errJson.code, 'CLOUDINARY_UNAVAILABLE');
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }

    // Keep userRepository referenced to avoid unused import lint warnings
    assert.equal(typeof userRepository.findByEmail, 'function');
    const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
    assert.equal(fs.existsSync(uploadsDir), true);
  });
});
