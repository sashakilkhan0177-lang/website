/**
 * MongoDB Connection Recovery, Manual Stock Adjustment, Reserved-Order Conflict & Combo Pricing Test Suite
 * (`server/tests/stockAdjustmentAndMongo.test.ts`)
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getServerConfig } from '../../config/env';
import { createApp } from '../app';
import { db } from '../db';
import { adminUserRepository, inventoryTransactionRepository, productRepository } from '../repositories';
import { createSession, hashPassword, revokeSession } from '../security';
import { mongoLifecycle, sanitizeDatabaseError } from '../services/mongoLifecycle';

describe('MongoDB Connection Recovery, Manual Stock Adjustment & Combo Sync', () => {
  let server: http.Server;
  let baseUrl = '';
  let adminToken = '';
  let supportToken = '';
  const tokensToClean: string[] = [];

  before(async () => {
    db.resetInMemoryForTests();
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to start test HTTP server');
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

  beforeEach(async () => {
    db.resetInMemoryForTests();
    const admin = await adminUserRepository.create({
      id: `adm-stk-${Date.now()}`,
      name: 'Inventory Lead',
      email: 'inv.lead@brelvano.test',
      role: 'Super Admin',
      passwordHash: hashPassword('StrongPass#2026'),
      active: true,
      createdAt: new Date().toISOString(),
    });
    const support = await adminUserRepository.create({
      id: `adm-sup-${Date.now()}`,
      name: 'Support Staff',
      email: 'support.staff@brelvano.test',
      role: 'Customer Support',
      passwordHash: hashPassword('SupportPass#2026'),
      active: true,
      createdAt: new Date().toISOString(),
    });
    const adminSess = createSession({
      subjectId: admin.id,
      email: admin.email,
      kind: 'admin',
      role: admin.role,
    });
    const supSess = createSession({
      subjectId: support.id,
      email: support.email,
      kind: 'admin',
      role: support.role,
    });
    adminToken = adminSess.token;
    supportToken = supSess.token;
    tokensToClean.push(adminToken, supportToken);
  });

  it('does NOT latch failed MongoDB cold-start forever and recovers on next request', async () => {
    const prevUri = process.env.MONGODB_URI;
    const origConnect = mongoLifecycle.connect.bind(mongoLifecycle);
    const origEnsureIndexes = mongoLifecycle.ensureModelIndexes.bind(mongoLifecycle);
    const origSeed = (db as unknown as { seedMongoIfEmpty: () => Promise<void> }).seedMongoIfEmpty;

    let connectCalls = 0;
    let fakeConnected = false;
    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(mongoLifecycle), 'isConnected');

    try {
      process.env.MONGODB_URI = 'mongodb+srv://test:pass@cluster0.example.mongodb.net/brelvano';
      db.resetConnectionStateForTests();

      mongoLifecycle.connect = async () => {
        connectCalls += 1;
        if (connectCalls === 1) {
          return false; // Simulate cold-start transient failure
        }
        fakeConnected = true;
        return true;
      };
      mongoLifecycle.ensureModelIndexes = async () => {};
      (db as unknown as { seedMongoIfEmpty: () => Promise<void> }).seedMongoIfEmpty = async () => {};
      Object.defineProperty(mongoLifecycle, 'isConnected', {
        configurable: true,
        get: () => fakeConnected,
      });

      // Attempt 1 fails silently (returns without throwing and WITHOUT latching failure)
      await db.ensureInitialized();
      assert.equal(connectCalls, 1);
      assert.equal(fakeConnected, false);

      // Attempt 2 automatically retries connect() and succeeds!
      await db.ensureInitialized();
      assert.equal(connectCalls, 2);
      assert.equal(fakeConnected, true);

      // Attempt 3 reuses warm connected state without calling connect() again
      await db.ensureInitialized();
      assert.equal(connectCalls, 2);
    } finally {
      if (descriptor) {
        Object.defineProperty(Object.getPrototypeOf(mongoLifecycle), 'isConnected', descriptor);
      }
      delete (mongoLifecycle as { isConnected?: boolean }).isConnected;
      mongoLifecycle.connect = origConnect;
      mongoLifecycle.ensureModelIndexes = origEnsureIndexes;
      (db as unknown as { seedMongoIfEmpty: () => Promise<void> }).seedMongoIfEmpty = origSeed;
      if (prevUri === undefined) delete process.env.MONGODB_URI;
      else process.env.MONGODB_URI = prevUri;
      db.resetInMemoryForTests();
    }
  });

  it('strips accidental wrapping quotes from MONGODB_URI and redacts URI/IPs from sanitized errors', () => {
    const cfg = getServerConfig({
      MONGODB_URI: ' "mongodb+srv://user:secret@cluster0.mongodb.net/brelvano" ',
    });
    assert.equal(cfg.database.mongodbUri, 'mongodb+srv://user:secret@cluster0.mongodb.net/brelvano');

    const redacted = sanitizeDatabaseError(
      new Error('Failed to connect to mongodb+srv://user:supersecret@10.0.1.5:27017/brelvano from 192.168.1.44'),
    );
    assert.equal(redacted.includes('supersecret'), false);
    assert.equal(redacted.includes('192.168.1.44'), false);
    assert.ok(redacted.includes('[mongodb-uri-redacted]'));
  });

  it('enforces RBAC on stock adjustment endpoints', async () => {
    const prod = (await productRepository.findAll())[0];
    const variant = prod.variants[0];

    const unauth = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: prod.id,
        variantId: variant.id,
        quantity: 1,
        reason: 'Damaged Product',
      }),
    });
    assert.equal(unauth.status, 401);

    const forbidden = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supportToken}`,
      },
      body: JSON.stringify({
        productId: prod.id,
        variantId: variant.id,
        quantity: 1,
        reason: 'Damaged Product',
      }),
    });
    assert.equal(forbidden.status, 403);
  });

  it('reduces stock atomically, deduplicates idempotency keys, prevents negative stock under concurrency, and filters history', async () => {
    const prod = (await productRepository.findAll()).find((p) => p.variants[0].stock >= 6)!;
    const variant = prod.variants[0];
    const initialStock = variant.stock;

    // Invalid quantity rejection
    const badQtyRes = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productId: prod.id,
        variantId: variant.id,
        quantity: initialStock + 10,
        reason: 'Damaged Product',
      }),
    });
    assert.equal(badQtyRes.status, 400);

    // Valid partial stock reduction with idempotencyKey
    const idemKey = `test-idem-${Date.now()}`;
    const reduceRes = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productId: prod.id,
        variantId: variant.id,
        quantity: 2,
        reason: 'Damaged Product',
        notes: 'Seam defect during QC check',
        idempotencyKey: idemKey,
        acknowledgeReservedConflict: true,
      }),
    });
    assert.equal(reduceRes.status, 201);
    const reduceJson = (await reduceRes.json()) as {
      transaction: { id: string; previousStock: number; newStock: number; adjustmentReason: string; adminId: string };
      stock: number;
      duplicate: boolean;
    };
    assert.equal(reduceJson.duplicate, false);
    assert.equal(reduceJson.transaction.previousStock, initialStock);
    assert.equal(reduceJson.transaction.newStock, initialStock - 2);
    assert.equal(reduceJson.transaction.adjustmentReason, 'Damaged Product');
    assert.ok(reduceJson.transaction.adminId.startsWith('adm-'));

    // Duplicate retry returns same transaction without double-deducting
    const dupRes = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productId: prod.id,
        variantId: variant.id,
        quantity: 2,
        reason: 'Damaged Product',
        idempotencyKey: idemKey,
        acknowledgeReservedConflict: true,
      }),
    });
    assert.equal(dupRes.status, 200);
    const dupJson = (await dupRes.json()) as { duplicate: boolean; stock: number };
    assert.equal(dupJson.duplicate, true);
    assert.equal(dupJson.stock, initialStock - 2);

    // Concurrent race test: fire two reductions of remainingStock at once -> only one succeeds
    const latestProd = await productRepository.findById(prod.id);
    const remStock = latestProd!.variants[0].stock;
    const halfPlus = Math.ceil(remStock * 0.75);
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productId: prod.id,
          variantId: variant.id,
          quantity: halfPlus,
          reason: 'Lost Inventory',
          acknowledgeReservedConflict: true,
        }),
      }),
      fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productId: prod.id,
          variantId: variant.id,
          quantity: halfPlus,
          reason: 'Lost Inventory',
          acknowledgeReservedConflict: true,
        }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 400]);

    const postRaceProd = await productRepository.findById(prod.id);
    assert.ok(postRaceProd!.variants[0].stock >= 0);

    // History filter by reason & SKU
    const histRes = await fetch(
      `${baseUrl}/api/v1/admin/inventory/transactions?reason=${encodeURIComponent('Damaged Product')}&sku=${encodeURIComponent(variant.sku)}`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(histRes.status, 200);
    const histJson = (await histRes.json()) as { transactions: Array<{ id: string; adjustmentReason?: string }> };
    assert.ok(histJson.transactions.some((t) => t.id === reduceJson.transaction.id));
    assert.ok((await inventoryTransactionRepository.findAll()).length >= 1);
  });

  it('detects pending-order reserved stock conflicts and syncs Remove All Stock with variant availability & combos', async () => {
    const prods = await productRepository.findAll();
    const p1 = prods[0];
    const p2 = prods[1];
    const v1 = p1.variants[0];
    const v2 = p2.variants[0];

    // Create a valid combo using v1 and v2
    const regularTotal = p1.discountedPrice + v1.priceAdjustment + (p2.discountedPrice + v2.priceAdjustment);
    // Reject combo price <= 0 or > regularTotal
    const badZeroCombo = await fetch(`${baseUrl}/api/v1/admin/combos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Invalid Free Combo',
        items: [
          { productId: p1.id, variantId: v1.id, quantity: 1 },
          { productId: p2.id, variantId: v2.id, quantity: 1 },
        ],
        discountedPrice: 0,
      }),
    });
    assert.equal(badZeroCombo.status, 400);

    const badHighCombo = await fetch(`${baseUrl}/api/v1/admin/combos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Overpriced Combo',
        items: [
          { productId: p1.id, variantId: v1.id, quantity: 1 },
          { productId: p2.id, variantId: v2.id, quantity: 1 },
        ],
        discountedPrice: regularTotal + 500,
      }),
    });
    assert.equal(badHighCombo.status, 400);

    const comboRes = await fetch(`${baseUrl}/api/v1/admin/combos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Obsidian Sync Combo',
        items: [
          { productId: p1.id, variantId: v1.id, quantity: 1 },
          { productId: p2.id, variantId: v2.id, quantity: 1 },
        ],
        discountedPrice: Math.max(100, regularTotal - 500),
      }),
    });
    assert.equal(comboRes.status, 201);
    const comboCreated = (await comboRes.json()) as { combo: { id: string; availableQuantity: number } };
    assert.ok(comboCreated.combo.availableQuantity > 0);

    // Place a Pending order reserving v1 so reserved conflict check triggers
    const orderRes = await fetch(`${baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shippingAddress: {
          fullName: 'Reserved Order Check',
          phone: '+8801712345678',
          email: 'reserved.check@brelvano.test',
          district: 'Dhaka',
          area: 'Banani',
          streetAddress: 'Road 11 House 5',
        },
        items: [{ productId: p1.id, variantId: v1.id, quantity: 2 }],
        paymentMethod: 'Cash on Delivery',
      }),
    });
    assert.equal(orderRes.status, 201);

    // Attempting Remove All Stock WITHOUT acknowledgeReservedConflict fails with 409 RESERVED_STOCK_CONFLICT
    const blockedRemoveAll = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productId: p1.id,
        variantId: v1.id,
        removeAll: true,
        reason: 'Quality Control',
      }),
    });
    assert.equal(blockedRemoveAll.status, 409);
    const conflictJson = (await blockedRemoveAll.json()) as { code?: string };
    assert.equal(conflictJson.code, 'RESERVED_STOCK_CONFLICT');

    // Re-attempt WITH acknowledgeReservedConflict: true succeeds -> stock 0, variant available: false, combo avail: 0
    const confirmedRemoveAll = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productId: p1.id,
        variantId: v1.id,
        removeAll: true,
        reason: 'Quality Control',
        notes: 'Batch quarantined after inspection',
        acknowledgeReservedConflict: true,
      }),
    });
    assert.equal(confirmedRemoveAll.status, 201);
    const removedJson = (await confirmedRemoveAll.json()) as {
      stock: number;
      variantAvailable: boolean;
    };
    assert.equal(removedJson.stock, 0);
    assert.equal(removedJson.variantAvailable, false);

    // Product still exists and variant is marked available: false
    const updatedProduct = await productRepository.findById(p1.id);
    assert.ok(updatedProduct);
    const updatedVar = updatedProduct.variants.find((v) => v.id === v1.id)!;
    assert.equal(updatedVar.stock, 0);
    assert.equal(updatedVar.available, false);

    // Linked combo automatically recalculates availability to 0
    const adminCombosRes = await fetch(`${baseUrl}/api/v1/admin/combos`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminCombosRes.status, 200);
    const adminCombosJson = (await adminCombosRes.json()) as {
      combos: Array<{ id: string; availableQuantity: number }>;
    };
    const syncedCombo = adminCombosJson.combos.find((c) => c.id === comboCreated.combo.id)!;
    assert.equal(syncedCombo.availableQuantity, 0);

    // Second Remove All Stock on 0-stock variant fails cleanly (400)
    const zeroStockErr = await fetch(`${baseUrl}/api/v1/admin/inventory/reduce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productId: p1.id,
        variantId: v1.id,
        removeAll: true,
        reason: 'Quality Control',
        acknowledgeReservedConflict: true,
      }),
    });
    assert.equal(zeroStockErr.status, 400);
  });
});
