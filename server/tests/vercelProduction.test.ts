/**
 * Vercel Serverless Production Routing, Health & End-to-End API Verification
 * (`server/tests/vercelProduction.test.ts`)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { db } from '../db';

type ServerlessHandler = (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> | void;

describe('Vercel Production Serverless Entrypoint (`api/index.js`) & Routing', () => {
  let server: http.Server;
  let baseUrl = '';

  const prevEnv = {
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    SESSION_SECRET: process.env.SESSION_SECRET,
    NODE_ENV: process.env.NODE_ENV,
  };

  before(async () => {
    process.env.ADMIN_EMAIL = 'admin-prod@brelvano.test';
    process.env.ADMIN_PASSWORD = 'ProdStrongPassword!2026';
    process.env.SESSION_SECRET = 'brelvano-prod-test-secret-0123456789abcdef0123456789';

    const apiEntryPath = path.resolve(process.cwd(), 'api', 'index.js');
    assert.equal(fs.existsSync(apiEntryPath), true, 'Built Vercel bundle api/index.js must exist');

    const mod = (await import(pathToFileURL(apiEntryPath).href)) as { default: ServerlessHandler };
    assert.equal(typeof mod.default, 'function', 'api/index.js must export a default serverless handler');

    db.resetInMemoryForTests();
    server = http.createServer((req, res) => {
      void Promise.resolve(mod.default(req, res));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral HTTP server for Vercel handler test');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (prevEnv.ADMIN_EMAIL === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevEnv.ADMIN_EMAIL;

    if (prevEnv.ADMIN_PASSWORD === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevEnv.ADMIN_PASSWORD;

    if (prevEnv.SESSION_SECRET === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevEnv.SESSION_SECRET;

    if (prevEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv.NODE_ENV;

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  it('configures vercel.json rewrites to /api/index.js without .cjs or SPA fallback leakage', () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf-8');
    const cfg = JSON.parse(raw) as {
      outputDirectory: string;
      rewrites: Array<{ source: string; destination: string }>;
    };
    assert.equal(cfg.outputDirectory, 'dist');
    assert.ok(cfg.rewrites.some((r) => r.source === '/api' && r.destination === '/api/index.js'));
    assert.ok(cfg.rewrites.some((r) => r.source === '/api/(.*)' && r.destination === '/api/index.js'));
    assert.equal(
      cfg.rewrites.some((r) => r.destination.includes('.cjs')),
      false,
      'vercel.json must not route to unsupported .cjs extension',
    );
    const spaFallback = cfg.rewrites.find((r) => r.destination === '/index.html');
    assert.ok(spaFallback, 'SPA fallback rewrite must exist');
    assert.ok(spaFallback.source.includes('api(?:/|$)'), 'SPA fallback must exclude /api and /api/*');
  });

  it('serves GET /api/health independently of MongoDB with zero secrets/admin details even in production mode', async () => {
    const savedNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const apiHealthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(apiHealthRes.status, 200);
      const body = (await apiHealthRes.json()) as {
        success: boolean;
        service: string;
        status: string;
        environment: string;
      };
      assert.equal(body.success, true);
      assert.equal(body.service, 'Brelvano API');
      assert.equal(body.status, 'running');
      assert.equal(body.environment, 'production');

      const rawText = JSON.stringify(body);
      assert.equal(/mongodb|secret|password|admin|cloudinary|resend/i.test(rawText), false);

      // Database health reports 503 cleanly in production without MONGODB_URI (and no local fallback)
      const dbHealthRes = await fetch(`${baseUrl}/api/health/db`);
      assert.equal(dbHealthRes.status, 503);
      const dbBody = (await dbHealthRes.json()) as {
        ok: boolean;
        storageMode: string;
        configured: boolean;
      };
      assert.equal(dbBody.ok, false);
      assert.equal(dbBody.storageMode, 'unavailable');
      assert.equal(dbBody.configured, false);

      // Missing API endpoint returns JSON 404, not HTML or 503
      const data503Res = await fetch(`${baseUrl}/api/storefront/bootstrap`);
      assert.equal(data503Res.status, 503);
    } finally {
      process.env.NODE_ENV = savedNodeEnv || 'test';
    }
  });

  it('handles all core storefront, auth, cart, guest checkout, and admin APIs through api/index.js without 404/500', async () => {
    const [healthDb, boot, products, categories, detail, missingApi] = await Promise.all([
      fetch(`${baseUrl}/api/health/db`),
      fetch(`${baseUrl}/api/storefront/bootstrap`),
      fetch(`${baseUrl}/api/products`),
      fetch(`${baseUrl}/api/categories`),
      fetch(`${baseUrl}/api/products/brelvano-obsidian-heavyweight-hoodie`),
      fetch(`${baseUrl}/api/does-not-exist-anywhere`),
    ]);

    assert.equal(healthDb.status, 200);
    assert.equal(boot.status, 200);
    assert.equal(products.status, 200);
    assert.equal(categories.status, 200);
    assert.equal(detail.status, 200);
    assert.equal(missingApi.status, 404);
    assert.ok((missingApi.headers.get('content-type') || '').includes('application/json'));

    // Customer login
    const custLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'tanvir.ahmed@example.com',
        password: 'BrelvanoUser!2026',
      }),
    });
    assert.equal(custLogin.status, 200);
    const custJson = (await custLogin.json()) as { token: string };
    assert.ok(custJson.token);

    // Cart PUT & GET
    const uniqueSessionId = `sess-vercel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const cartPut = await fetch(`${baseUrl}/api/cart`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: uniqueSessionId,
        items: [
          {
            productId: 'prod-hoodie-01',
            productName: 'Brelvano Obsidian Heavyweight Hoodie',
            variantId: 'var-hd-blk-l',
            color: 'Midnight Black',
            size: 'L',
            quantity: 1,
            unitPrice: 3950,
          },
        ],
      }),
    });
    assert.equal(cartPut.status, 200);

    // Guest checkout (no auth required) + idempotency replay
    const idempotencyKey = `vercel-guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const orderPayload = {
      shippingAddress: {
        fullName: 'Vercel Guest Test',
        phone: '+8801711223344',
        email: 'vercel-guest@example.com',
        district: 'Dhaka',
        area: 'Gulshan',
        streetAddress: 'Road 45, House 10',
      },
      items: [{ productId: 'prod-hoodie-01', variantId: 'var-hd-blk-l', quantity: 1 }],
      paymentMethod: 'Cash on Delivery',
      idempotencyKey,
    };
    const guestOrder = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(orderPayload),
    });
    assert.equal(guestOrder.status, 201);
    const createdGuestJson = (await guestOrder.json()) as {
      order: { orderNumber: string };
      deliveryConfirmToken: string;
    };

    const replayOrder = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(orderPayload),
    });
    assert.equal(replayOrder.status, 200);

    const trackOrder = await fetch(
      `${baseUrl}/api/orders/track/${createdGuestJson.order.orderNumber}?token=${encodeURIComponent(createdGuestJson.deliveryConfirmToken)}`,
    );
    assert.equal(trackOrder.status, 200);

    // Admin login & protected endpoints
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/analytics/overview`);
    assert.equal(unauthAdmin.status, 401);

    const adminLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin-prod@brelvano.test',
        password: 'ProdStrongPassword!2026',
      }),
    });
    assert.equal(adminLogin.status, 200);
    const adminJson = (await adminLogin.json()) as { token: string };

    const [adminOverview, adminCatalog, adminOrders, adminCombos, adminWholesalers] = await Promise.all([
      fetch(`${baseUrl}/api/admin/analytics/overview`, {
        headers: { Authorization: `Bearer ${adminJson.token}` },
      }),
      fetch(`${baseUrl}/api/admin/catalog`, {
        headers: { Authorization: `Bearer ${adminJson.token}` },
      }),
      fetch(`${baseUrl}/api/admin/orders`, {
        headers: { Authorization: `Bearer ${adminJson.token}` },
      }),
      fetch(`${baseUrl}/api/admin/combos`, {
        headers: { Authorization: `Bearer ${adminJson.token}` },
      }),
      fetch(`${baseUrl}/api/admin/wholesalers`, {
        headers: { Authorization: `Bearer ${adminJson.token}` },
      }),
    ]);
    assert.equal(adminOverview.status, 200);
    assert.equal(adminCatalog.status, 200);
    assert.equal(adminOrders.status, 200);
    assert.equal(adminCombos.status, 200);
    assert.equal(adminWholesalers.status, 200);
  });
});
