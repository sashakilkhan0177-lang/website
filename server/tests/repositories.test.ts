/**
 * Comprehensive Backend Architecture, Repository, Transaction, Concurrency,
 * Migration, API v1 Compatibility, and RBAC Security Test Suite
 * (`server/tests/repositories.test.ts`)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../app';
import { db } from '../db';
import {
  BRELVANO_REPOSITORIES,
  addressRepository,
  adminUserRepository,
  assertDatabaseAvailable,
  categoryRepository,
  couponRepository,
  inventoryTransactionRepository,
  orderRepository,
  paymentRepository,
  productRepository,
  resolveActiveStorageMode,
  reviewRepository,
  userRepository,
  wishlistRepository,
} from '../repositories';
import { createSession, hashPassword, revokeSession } from '../security';
import {
  inspectLocalDataSource,
  mergeWithoutDuplicates,
  runSafeMigrationToMongo,
} from '../services/migrationService';
import { mongoLifecycle } from '../services/mongoLifecycle';
import { orderService } from '../services/orderService';
import { DatabaseUnavailableError } from '../utils';

function buildShippingAddress(email = 'buyer@brelvano.test') {
  return {
    fullName: 'Farhana Rahman',
    phone: '+8801712345678',
    email,
    district: 'Dhaka',
    area: 'Gulshan 2',
    streetAddress: 'House 14, Road 71',
    postalCode: '1212',
    notes: 'Call before delivery',
  };
}

describe('1. Direct Repository Architecture & CRUD (20 Core Repositories)', () => {
  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  it('registers all 20 core Mongoose-backed repositories', () => {
    assert.equal(Object.keys(BRELVANO_REPOSITORIES).length, 20);
    assert.ok(BRELVANO_REPOSITORIES.users);
    assert.ok(BRELVANO_REPOSITORIES.products);
    assert.ok(BRELVANO_REPOSITORIES.orders);
    assert.ok(BRELVANO_REPOSITORIES.payments);
    assert.ok(BRELVANO_REPOSITORIES.inventoryTransactions);
    assert.ok(BRELVANO_REPOSITORIES.popups);
  });

  it('supports individual product create, read, update, paginate/filter/sort, and delete', async () => {
    const created = await productRepository.create({
      id: 'prod-test-001',
      name: 'Obsidian Silk Trench',
      slug: 'obsidian-silk-trench',
      sku: 'BRV-TST-001',
      categoryId: 'cat-womens',
      subcategory: "Women's Clothing",
      brand: 'Brelvano',
      status: 'Active',
      description: 'Tailored obsidian silk luxury trench coat.',
      regularPrice: 18500,
      discountedPrice: 16200,
      images: ['/images/products/trench.jpg'],
      featured: true,
      trending: true,
      bestSeller: false,
      newArrival: true,
      ratingAverage: 0,
      ratingCount: 0,
      sizeSelectionEnabled: true,
      specifications: { Material: '100% mulberry silk', Care: 'Dry clean only' },
      specialOffer: false,
      variants: [
        {
          id: 'var-test-001-m',
          color: 'Obsidian Black',
          colorHex: '#0B0B0B',
          size: 'M',
          sku: 'BRV-TST-001-BLK-M',
          stock: 10,
          priceAdjustment: 0,
          available: true,
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    assert.equal(created.id, 'prod-test-001');
    const fetched = await productRepository.findBySlugOrId('obsidian-silk-trench');
    assert.equal(fetched?.name, 'Obsidian Silk Trench');

    const updated = await productRepository.updateById('prod-test-001', { discountedPrice: 15000 });
    assert.equal(updated?.discountedPrice, 15000);

    const pageRes = await productRepository.query({
      category: 'cat-womens',
      q: 'Obsidian Silk Trench',
      sort: 'price_asc',
      page: 1,
      limit: 5,
    });
    assert.equal(pageRes.items.length, 1);
    assert.equal(pageRes.items[0].id, 'prod-test-001');
    assert.equal(pageRes.pagination.total, 1);

    const deleted = await productRepository.deleteById('prod-test-001');
    assert.equal(deleted?.id, 'prod-test-001');
    assert.equal(await productRepository.findById('prod-test-001'), null);
  });

  it('supports wishlist, address, category, and review rating aggregation repositories', async () => {
    const user = await userRepository.create({
      id: 'usr-repo-1',
      name: 'Nadia Karim',
      email: 'nadia@brelvano.test',
      phone: '+8801812000001',
      passwordHash: hashPassword('StrongPass!99'),
      status: 'Active',
      group: 'Standard',
      wishlistProductIds: [],
      addresses: [],
      createdAt: new Date().toISOString(),
    });
    assert.equal(user.email, 'nadia@brelvano.test');

    const firstProd = (await productRepository.findAll())[0];
    assert.ok(firstProd);

    const savedWl = await wishlistRepository.setForUser(user.id, [firstProd.id]);
    assert.ok(savedWl.productIds.includes(firstProd.id));
    const clearedWl = await wishlistRepository.setForUser(user.id, []);
    assert.equal(clearedWl.productIds.length, 0);

    await addressRepository.replaceForUser(user.id, [buildShippingAddress(user.email)]);
    const addrs = await addressRepository.findByUserId(user.id);
    assert.equal(addrs.length, 1);
    assert.equal(addrs[0].district, 'Dhaka');

    await reviewRepository.create({
      id: 'rev-agg-1',
      productId: firstProd.id,
      userId: user.id,
      customerName: user.name,
      rating: 5,
      title: 'Superb',
      comment: 'Impeccable stitching.',
      verifiedPurchase: true,
      status: 'Approved',
      createdAt: new Date().toISOString(),
    });
    await reviewRepository.create({
      id: 'rev-agg-2',
      productId: firstProd.id,
      userId: user.id,
      customerName: user.name,
      rating: 4,
      title: 'Great',
      comment: 'Luxurious drape.',
      verifiedPurchase: true,
      status: 'Approved',
      createdAt: new Date().toISOString(),
    });
    const stats = await reviewRepository.aggregateRatingStats(firstProd.id);
    assert.ok(stats.ratingCount >= 2);
    assert.ok(stats.ratingAverage >= 4 && stats.ratingAverage <= 5);

    const catCount = (await categoryRepository.findAll()).length;
    assert.ok(catCount >= 2);
  });
});

describe('2. Production Fail-Safe, MongoDB Failure & Reconnection Lifecycle', () => {
  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  it('strictly refuses local file fallback in NODE_ENV=production when MongoDB is disconnected', () => {
    const mode = resolveActiveStorageMode({
      NODE_ENV: 'production',
      ALLOW_LOCAL_DEV_STORAGE: 'true',
      MONGODB_URI: '',
    });
    assert.equal(mode, 'unavailable');

    assert.throws(
      () =>
        assertDatabaseAvailable({
          NODE_ENV: 'production',
          ALLOW_LOCAL_DEV_STORAGE: 'true',
          MONGODB_URI: '',
        }),
      (err: unknown) => err instanceof DatabaseUnavailableError && err.statusCode === 503,
    );
  });

  it('refuses silent local fallback when MONGODB_URI is set but disconnected, or ALLOW_LOCAL_DEV_STORAGE=false', () => {
    assert.equal(
      resolveActiveStorageMode({
        NODE_ENV: 'development',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/brelvano',
        ALLOW_LOCAL_DEV_STORAGE: 'true',
      }),
      'unavailable',
    );
    assert.equal(
      resolveActiveStorageMode({
        NODE_ENV: 'development',
        MONGODB_URI: '',
        ALLOW_LOCAL_DEV_STORAGE: 'false',
      }),
      'unavailable',
    );
  });

  it('handles reconnect lifecycle safely when MONGODB_URI is missing without crashing', async () => {
    const prevUri = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      const ok = await mongoLifecycle.reconnect();
      assert.equal(ok, false);
      assert.equal(mongoLifecycle.currentState, 'disconnected');
      assert.equal(mongoLifecycle.transactionsSupported, false);
    } finally {
      if (prevUri !== undefined) process.env.MONGODB_URI = prevUri;
    }
  });
});

describe('3. Concurrency, Anti-Overselling, Idempotency & Transaction Rollback', () => {
  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  it('prevents negative inventory under concurrent atomic stock deductions', async () => {
    const product = (await productRepository.findAll())[0];
    const variant = product.variants[0];
    variant.stock = 3;
    variant.available = true;
    await productRepository.updateById(product.id, { variants: product.variants });

    const attempts = await Promise.all(
      Array.from({ length: 8 }, () =>
        productRepository.atomicDeductVariantStock(product.id, variant.id, 1),
      ),
    );

    const successes = attempts.filter(Boolean);
    assert.equal(successes.length, 3);

    const refreshed = await productRepository.findById(product.id);
    const refreshedVariant = refreshed?.variants.find((v) => v.id === variant.id);
    assert.equal(refreshedVariant?.stock, 0);
  });

  it('prevents overselling under concurrent order creation for scarce inventory', async () => {
    const product = (await productRepository.findAll())[0];
    const variant = product.variants[0];
    variant.stock = 2;
    variant.available = true;
    await productRepository.updateById(product.id, { variants: product.variants });

    const initialOrderCount = (await orderRepository.findAll()).length;

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, idx) =>
        orderService.createOrder(
          {
            shippingAddress: buildShippingAddress(`concurrent-${idx}@brelvano.test`),
            items: [{ productId: product.id, variantId: variant.id, quantity: 1 }],
            paymentMethod: 'Cash on Delivery',
            idempotencyKey: `conc-order-${idx}`,
          },
          { baseUrl: 'http://localhost:3000', skipEmails: true },
        ),
      ),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 2);
    assert.equal(rejected.length, 3);

    const refreshed = await productRepository.findById(product.id);
    assert.equal(refreshed?.variants.find((v) => v.id === variant.id)?.stock, 0);
    assert.equal((await orderRepository.findAll()).length, initialOrderCount + 2);
  });

  it('prevents duplicate orders for simultaneous and sequential retries with the same idempotencyKey', async () => {
    const product = (await productRepository.findAll())[0];
    const variant = product.variants[0];
    variant.stock = 10;
    variant.available = true;
    await productRepository.updateById(product.id, { variants: product.variants });

    const payload = {
      shippingAddress: buildShippingAddress('idem@brelvano.test'),
      items: [{ productId: product.id, variantId: variant.id, quantity: 2 }],
      paymentMethod: 'Cash on Delivery' as const,
      idempotencyKey: 'idem-key-unique-777',
    };

    const [r1, r2, r3] = await Promise.all([
      orderService.createOrder(payload, { baseUrl: 'http://localhost:3000', skipEmails: true }),
      orderService.createOrder(payload, { baseUrl: 'http://localhost:3000', skipEmails: true }),
      orderService.createOrder(payload, { baseUrl: 'http://localhost:3000', skipEmails: true }),
    ]);

    assert.equal(r1.order.id, r2.order.id);
    assert.equal(r2.order.id, r3.order.id);
    assert.equal([r1, r2, r3].filter((r) => !r.duplicate).length, 1);
    assert.equal([r1, r2, r3].filter((r) => r.duplicate).length, 2);

    // Stock deducted ONLY once (10 - 2 = 8)
    const refreshed = await productRepository.findById(product.id);
    assert.equal(refreshed?.variants.find((v) => v.id === variant.id)?.stock, 8);
  });

  it('rolls back stock, inventory ledger, and coupon usage cleanly when mid-checkout failure occurs', async () => {
    const product = (await productRepository.findAll())[0];
    const variant = product.variants[0];
    variant.stock = 7;
    variant.available = true;
    await productRepository.updateById(product.id, { variants: product.variants });

    const coupon = await couponRepository.create({
      id: 'cpn-rollback-test',
      code: 'ROLLBACK10',
      type: 'percentage',
      value: 10,
      minOrderAmount: 0,
      maxDiscount: 5000,
      usageLimit: 5,
      usedCount: 0,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      active: true,
    });

    const beforeOrders = (await orderRepository.findAll()).length;
    const beforeLedger = (await inventoryTransactionRepository.findRecent(500)).length;

    await assert.rejects(
      () =>
        orderService.createOrder(
          {
            shippingAddress: buildShippingAddress('rollback@brelvano.test'),
            items: [{ productId: product.id, variantId: variant.id, quantity: 3 }],
            couponCode: coupon.code,
            paymentMethod: 'Cash on Delivery',
            idempotencyKey: 'idem-rollback-001',
          },
          {
            baseUrl: 'http://localhost:3000',
            skipEmails: true,
            hooks: {
              beforeOrderPersist: () => {
                throw new Error('Simulated database write failure mid-transaction');
              },
            },
          },
        ),
      /Simulated database write failure/,
    );

    // Verify full compensating rollback
    const refreshedProduct = await productRepository.findById(product.id);
    assert.equal(refreshedProduct?.variants.find((v) => v.id === variant.id)?.stock, 7);

    const refreshedCoupon = await couponRepository.findByCode('ROLLBACK10');
    assert.equal(refreshedCoupon?.usedCount, 0);

    assert.equal((await orderRepository.findAll()).length, beforeOrders);
    assert.equal((await inventoryTransactionRepository.findRecent(500)).length, beforeLedger);
    assert.equal(await paymentRepository.findByOrderNumber('NONEXISTENT'), null);
  });
});

describe('4. Safe Idempotent Database Migration Service', () => {
  it('merges incoming records without duplicating existing documents', () => {
    const existing = [
      { id: 'p1', name: 'Original Jacket' },
      { id: 'p2', name: 'Original Dress' },
    ];
    const incoming = [
      { id: 'p2', name: 'Should Not Overwrite' },
      { id: 'p3', name: 'New Handbag' },
    ];
    const res = mergeWithoutDuplicates(existing, incoming, (x) => x.id);
    assert.equal(res.inserted, 1);
    assert.equal(res.skipped, 1);
    assert.equal(res.merged.length, 3);
    assert.equal(res.merged.find((x) => x.id === 'p2')?.name, 'Original Dress');
  });

  it('performs read-only dry-run migration inspection accurately on a sample JSON snapshot', async () => {
    db.resetInMemoryForTests();
    const tmpFile = path.join(os.tmpdir(), `brelvano-mig-test-${Date.now()}.json`);
    fs.writeFileSync(tmpFile, JSON.stringify(db.devState), 'utf-8');
    try {
      const { inventory } = inspectLocalDataSource(tmpFile);
      assert.equal(inventory.sourceExists, true);
      assert.ok(inventory.counts.categories >= 2);
      assert.ok(inventory.counts.products >= 4);
      assert.ok(inventory.counts.subcategories >= 16);

      const report = await runSafeMigrationToMongo({ sourceFile: tmpFile, dryRun: true });
      assert.equal(report.mode, 'dry-run');
      assert.equal(report.validationPassed, true);
      assert.equal(report.backupFile, null);
      assert.ok(report.rollbackInstructions.length >= 2);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});

describe('5. Live API v1, Legacy /api/* Adapter & RBAC Security Enforcement', () => {
  let server: http.Server;
  let baseUrl = '';
  const createdTokens: string[] = [];

  before(async () => {
    db.resetInMemoryForTests();
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral test server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    for (const tok of createdTokens) {
      revokeSession({ headers: { authorization: `Bearer ${tok}` } } as unknown as Parameters<typeof revokeSession>[0]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  it('serves canonical /api/v1/* and backward-compatible /api/* endpoints with deprecation headers', async () => {
    const v1Health = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(v1Health.status, 200);
    const v1HealthJson = (await v1Health.json()) as { apiVersion: string; status: string };
    assert.equal(v1HealthJson.apiVersion, 'v1');
    assert.equal(v1HealthJson.status, 'healthy');

    const legacyHealth = await fetch(`${baseUrl}/api/health`);
    assert.equal(legacyHealth.status, 200);
    assert.equal(legacyHealth.headers.get('x-api-version'), 'v1-compat');
    assert.equal(legacyHealth.headers.get('x-canonical-path'), '/api/v1/health');

    const [v1Prods, legacyProds, v1Boot, openApi] = await Promise.all([
      fetch(`${baseUrl}/api/v1/products`),
      fetch(`${baseUrl}/api/products`),
      fetch(`${baseUrl}/api/v1/storefront/bootstrap`),
      fetch(`${baseUrl}/api/v1/openapi.json`),
    ]);
    assert.equal(v1Prods.status, 200);
    assert.equal(legacyProds.status, 200);
    assert.equal(v1Boot.status, 200);
    assert.equal(openApi.status, 200);

    const v1ProdsJson = (await v1Prods.json()) as { products: unknown[]; pagination: { total: number } };
    const legacyProdsJson = (await legacyProds.json()) as { products: unknown[] };
    assert.equal(v1ProdsJson.products.length, legacyProdsJson.products.length);
    assert.ok(v1ProdsJson.pagination.total >= 4);
  });

  it('creates an order over /api/v1/orders and masks customer email on public tracking', async () => {
    const productsRes = await fetch(`${baseUrl}/api/v1/products`);
    const { products } = (await productsRes.json()) as {
      products: Array<{ id: string; variants: Array<{ id: string }> }>;
    };
    const p = products[0];
    const v = p.variants[0];

    const createRes = await fetch(`${baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shippingAddress: buildShippingAddress('tracked.customer@brelvano.test'),
        items: [{ productId: p.id, variantId: v.id, quantity: 1 }],
        paymentMethod: 'Cash on Delivery',
        idempotencyKey: 'http-order-test-1',
      }),
    });
    assert.equal(createRes.status, 201);
    const { order } = (await createRes.json()) as { order: { orderNumber: string; deliveryCharge: number } };
    assert.ok(order.orderNumber.startsWith('BRV-'));
    assert.equal(order.deliveryCharge, 80); // Inside Dhaka

    const trackRes = await fetch(`${baseUrl}/api/v1/orders/track/${encodeURIComponent(order.orderNumber)}`);
    assert.equal(trackRes.status, 200);
    const trackJson = (await trackRes.json()) as { order: { customerEmail: string } };
    assert.notEqual(trackJson.order.customerEmail, 'tracked.customer@brelvano.test');
    assert.ok(trackJson.order.customerEmail.includes('***'));
  });

  it('enforces RBAC: rejects unauthenticated/customer tokens on admin routes and enforces least-privilege permissions', async () => {
    // 1. Unauthenticated -> 401
    const unauth = await fetch(`${baseUrl}/api/v1/admin/analytics/overview`);
    assert.equal(unauth.status, 401);

    // 2. Customer token -> 401 on admin routes
    const customer = await userRepository.create({
      id: 'usr-rbac-cust',
      name: 'Customer One',
      email: 'cust-rbac@brelvano.test',
      phone: '+8801700000001',
      passwordHash: hashPassword('CustPass!123'),
      status: 'Active',
      group: 'Standard',
      wishlistProductIds: [],
      addresses: [],
      createdAt: new Date().toISOString(),
    });
    const custSess = createSession({
      subjectId: customer.id,
      email: customer.email,
      kind: 'customer',
    });
    createdTokens.push(custSess.token);

    const custAdminAttempt = await fetch(`${baseUrl}/api/v1/admin/analytics/overview`, {
      headers: { Authorization: `Bearer ${custSess.token}` },
    });
    assert.equal(custAdminAttempt.status, 401);

    // 3. Product Manager token -> allowed on /admin/catalog (200), denied on PATCH /admin/orders/:id/status & POST /admin/team (403)
    const pm = await adminUserRepository.create({
      id: 'adm-rbac-pm',
      name: 'Catalog Lead',
      email: 'pm@brelvano.test',
      role: 'Product Manager',
      passwordHash: hashPassword('PmPass!12345'),
      active: true,
      createdAt: new Date().toISOString(),
    });
    const pmSess = createSession({
      subjectId: pm.id,
      email: pm.email,
      kind: 'admin',
      role: pm.role,
    });
    createdTokens.push(pmSess.token);

    const pmCatalogRes = await fetch(`${baseUrl}/api/v1/admin/catalog`, {
      headers: { Authorization: `Bearer ${pmSess.token}` },
    });
    assert.equal(pmCatalogRes.status, 200);

    const pmOrderWriteRes = await fetch(`${baseUrl}/api/v1/admin/orders/ord-any/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${pmSess.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Confirmed' }),
    });
    assert.equal(pmOrderWriteRes.status, 403);

    const pmTeamRes = await fetch(`${baseUrl}/api/v1/admin/team`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pmSess.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Rogue Admin',
        email: 'rogue@brelvano.test',
        role: 'Super Admin',
        passcode: 'StrongPass!999',
      }),
    });
    assert.equal(pmTeamRes.status, 403);

    // 4. Super Admin -> allowed on /api/v1/admin/system-health (200)
    const superAdmin = await adminUserRepository.create({
      id: 'adm-rbac-super',
      name: 'Brelvano Owner',
      email: 'owner@brelvano.test',
      role: 'Super Admin',
      passwordHash: hashPassword('OwnerPass!12345'),
      active: true,
      createdAt: new Date().toISOString(),
    });
    const superSess = createSession({
      subjectId: superAdmin.id,
      email: superAdmin.email,
      kind: 'admin',
      role: superAdmin.role,
    });
    createdTokens.push(superSess.token);

    const healthRes = await fetch(`${baseUrl}/api/v1/admin/system-health`, {
      headers: { Authorization: `Bearer ${superSess.token}` },
    });
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as {
      database: { definedCollectionsCount: number };
      server: { activeStorageMode: string };
    };
    assert.ok(healthJson.database.definedCollectionsCount >= 19);
    assert.equal(healthJson.server.activeStorageMode, 'local-dev');
  });

  it('returns HTTP 503 DATABASE_UNAVAILABLE on database endpoints when NODE_ENV=production without MongoDB', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const res = await fetch(`${baseUrl}/api/v1/products`);
      assert.equal(res.status, 503);
      const body = (await res.json()) as { code: string; error: string };
      assert.equal(body.code, 'DATABASE_UNAVAILABLE');
      assert.ok(!body.error.includes('mongodb+srv://'));
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
