/**
 * Comprehensive Remediation, Security Hardening, RBAC, Payment Verification,
 * Coupon Management & Review Integrity Test Suite
 * (`server/tests/remediation.test.ts`)
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../app';
import { db } from '../db';
import {
  adminUserRepository,
  couponRepository,
  orderRepository,
  paymentRepository,
  productRepository,
  reviewRepository,
  userRepository,
} from '../repositories';
import { createSession, hashPassword, revokeSession } from '../security';

function shippingPayload(email = 'guest@brelvano.test') {
  return {
    fullName: 'Amina Chowdhury',
    phone: '+8801711223344',
    email,
    district: 'Dhaka',
    area: 'Banani',
    streetAddress: 'Road 11, House 24',
    postalCode: '1213',
  };
}

describe('Brelvano Remediation & Feature Verification Suite', () => {
  let server: http.Server;
  let baseUrl = '';
  const createdTokens: string[] = [];

  before(async () => {
    db.resetInMemoryForTests();
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to start ephemeral HTTP test server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    for (const token of createdTokens) {
      revokeSession({
        headers: { authorization: `Bearer ${token}` },
      } as unknown as Parameters<typeof revokeSession>[0]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  async function seedAdmin(role: import('../../src/shared/types').AdminRole, email: string) {
    const admin = await adminUserRepository.create({
      id: `adm-${Math.random().toString(36).slice(2, 9)}`,
      name: `${role} User`,
      email,
      role,
      passwordHash: hashPassword('StrongAdmin!99'),
      active: true,
      createdAt: new Date().toISOString(),
    });
    const sess = createSession({
      subjectId: admin.id,
      email: admin.email,
      kind: 'admin',
      role: admin.role,
    });
    createdTokens.push(sess.token);
    return { admin, token: sess.token };
  }

  async function seedCustomer(email: string) {
    const user = await userRepository.create({
      id: `usr-${Math.random().toString(36).slice(2, 9)}`,
      name: 'Customer Member',
      email,
      phone: '+8801811000099',
      passwordHash: hashPassword('StrongCust!99'),
      status: 'Active',
      group: 'Standard',
      wishlistProductIds: [],
      addresses: [],
      createdAt: new Date().toISOString(),
    });
    const sess = createSession({
      subjectId: user.id,
      email: user.email,
      kind: 'customer',
    });
    createdTokens.push(sess.token);
    return { user, token: sess.token };
  }

  async function createTestOrder(params?: {
    email?: string;
    paymentMethod?: 'Cash on Delivery' | 'bKash' | 'Nagad' | 'Card';
    paymentReference?: string;
    customerToken?: string;
    couponCode?: string;
  }) {
    const products = await productRepository.findAll();
    const product = products[0];
    const variant = product.variants[0];
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (params?.customerToken) headers.Authorization = `Bearer ${params.customerToken}`;

    const res = await fetch(`${baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        shippingAddress: shippingPayload(params?.email || 'guest@brelvano.test'),
        items: [{ productId: product.id, variantId: variant.id, quantity: 1 }],
        paymentMethod: params?.paymentMethod || 'Cash on Delivery',
        paymentReference: params?.paymentReference,
        couponCode: params?.couponCode,
        idempotencyKey: `idem-${Math.random().toString(36).slice(2, 10)}`,
      }),
    });
    return { res, product, variant };
  }

  it('BUG-001: secures confirm-delivery via single-use guest token or owner/admin and never auto-marks Paid', async () => {
    const { token: adminToken } = await seedAdmin('Order Manager', 'om-deliv@brelvano.test');
    const { token: intruderToken } = await seedCustomer('intruder@brelvano.test');

    // Create guest COD order (no login required)
    const { res: guestCreateRes } = await createTestOrder({
      email: 'guest.cod@brelvano.test',
      paymentMethod: 'Cash on Delivery',
    });
    assert.equal(guestCreateRes.status, 201);
    const { order, deliveryConfirmToken } = (await guestCreateRes.json()) as {
      order: { id: string; orderNumber: string; paymentStatus: string };
      deliveryConfirmToken: string;
    };
    assert.ok(deliveryConfirmToken && deliveryConfirmToken.length >= 32);
    assert.equal(order.paymentStatus, 'Unpaid');

    // Move order to Confirmed via admin
    const confirmStatusRes = await fetch(`${baseUrl}/api/v1/admin/orders/${order.id}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Confirmed' }),
    });
    assert.equal(confirmStatusRes.status, 200);

    // 1. Unauthenticated confirm-delivery without token -> 401
    const unauthConfirm = await fetch(`${baseUrl}/api/v1/orders/${order.orderNumber}/confirm-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(unauthConfirm.status, 401);

    // 2. Non-owner customer -> 403
    const intruderConfirm = await fetch(`${baseUrl}/api/v1/orders/${order.orderNumber}/confirm-delivery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${intruderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(intruderConfirm.status, 403);

    // 3. Guest with valid token -> 200 Delivered, paymentStatus MUST remain Unpaid (never auto-Paid)
    const guestConfirm = await fetch(`${baseUrl}/api/v1/orders/${order.orderNumber}/confirm-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmToken: deliveryConfirmToken }),
    });
    assert.equal(guestConfirm.status, 200);
    const confirmedPayload = (await guestConfirm.json()) as {
      order: { status: string; paymentStatus: string };
    };
    assert.equal(confirmedPayload.order.status, 'Delivered');
    assert.equal(confirmedPayload.order.paymentStatus, 'Unpaid');

    // 4. Token replay attempt -> rejected (403/400)
    const replayConfirm = await fetch(`${baseUrl}/api/v1/orders/${order.orderNumber}/confirm-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmToken: deliveryConfirmToken }),
    });
    assert.ok(replayConfirm.status === 400 || replayConfirm.status === 403);
  });

  it('BUG-002: enforces least-privilege RBAC across Support, Order Manager, Product Manager, and Marketing Manager', async () => {
    const [support, orderMgr, prodMgr, mktMgr] = await Promise.all([
      seedAdmin('Customer Support', 'support-rbac@brelvano.test'),
      seedAdmin('Order Manager', 'ordermgr-rbac@brelvano.test'),
      seedAdmin('Product Manager', 'prodmgr-rbac@brelvano.test'),
      seedAdmin('Marketing Manager', 'mktmgr-rbac@brelvano.test'),
    ]);

    // Customer Support: allowed on orders/customers/reviews GET; forbidden on analytics/marketing/settings/payment verify/team
    const [supOrders, supCust, supRev, supAnalytics, supMarketing, supSettings, supTeam, supPay] =
      await Promise.all([
        fetch(`${baseUrl}/api/v1/admin/orders`, { headers: { Authorization: `Bearer ${support.token}` } }),
        fetch(`${baseUrl}/api/v1/admin/customers`, { headers: { Authorization: `Bearer ${support.token}` } }),
        fetch(`${baseUrl}/api/v1/admin/reviews`, { headers: { Authorization: `Bearer ${support.token}` } }),
        fetch(`${baseUrl}/api/v1/admin/analytics/overview`, { headers: { Authorization: `Bearer ${support.token}` } }),
        fetch(`${baseUrl}/api/v1/admin/marketing`, { headers: { Authorization: `Bearer ${support.token}` } }),
        fetch(`${baseUrl}/api/v1/admin/settings`, { headers: { Authorization: `Bearer ${support.token}` } }),
        fetch(`${baseUrl}/api/v1/admin/team`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${support.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'X', email: 'x@b.test', role: 'Super Admin', passcode: 'Pass!12345' }),
        }),
        fetch(`${baseUrl}/api/v1/admin/orders/ord-1/payment`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${support.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verify' }),
        }),
      ]);

    assert.equal(supOrders.status, 200);
    assert.equal(supCust.status, 200);
    assert.equal(supRev.status, 200);
    assert.equal(supAnalytics.status, 403);
    assert.equal(supMarketing.status, 403);
    assert.equal(supSettings.status, 403);
    assert.equal(supTeam.status, 403);
    assert.equal(supPay.status, 403);

    // Order Manager: allowed on orders/inventory, denied on customers/team
    const [omOrders, omInventory, omCustomers] = await Promise.all([
      fetch(`${baseUrl}/api/v1/admin/orders`, { headers: { Authorization: `Bearer ${orderMgr.token}` } }),
      fetch(`${baseUrl}/api/v1/admin/inventory`, { headers: { Authorization: `Bearer ${orderMgr.token}` } }),
      fetch(`${baseUrl}/api/v1/admin/customers`, { headers: { Authorization: `Bearer ${orderMgr.token}` } }),
    ]);
    assert.equal(omOrders.status, 200);
    assert.equal(omInventory.status, 200);
    assert.equal(omCustomers.status, 403);

    // Product Manager: allowed on catalog/inventory, denied on orders
    const [pmCatalog, pmOrders] = await Promise.all([
      fetch(`${baseUrl}/api/v1/admin/catalog`, { headers: { Authorization: `Bearer ${prodMgr.token}` } }),
      fetch(`${baseUrl}/api/v1/admin/orders`, { headers: { Authorization: `Bearer ${prodMgr.token}` } }),
    ]);
    assert.equal(pmCatalog.status, 200);
    assert.equal(pmOrders.status, 403);

    // Marketing Manager: allowed on marketing/analytics, denied on orders/inventory adjust
    const [mmMkt, mmAnalytics, mmOrders] = await Promise.all([
      fetch(`${baseUrl}/api/v1/admin/marketing`, { headers: { Authorization: `Bearer ${mktMgr.token}` } }),
      fetch(`${baseUrl}/api/v1/admin/analytics/overview`, { headers: { Authorization: `Bearer ${mktMgr.token}` } }),
      fetch(`${baseUrl}/api/v1/admin/orders`, { headers: { Authorization: `Bearer ${mktMgr.token}` } }),
    ]);
    assert.equal(mmMkt.status, 200);
    assert.equal(mmAnalytics.status, 200);
    assert.equal(mmOrders.status, 403);
  });

  it('BUG-003: prevents unverified/non-delivered reviews and enforces 1 review per product per order (409 on duplicate or race)', async () => {
    const { token: adminToken } = await seedAdmin('Order Manager', 'om-rev@brelvano.test');
    const { res: createRes, product } = await createTestOrder({
      email: 'verified.buyer@brelvano.test',
      paymentMethod: 'Cash on Delivery',
    });
    assert.equal(createRes.status, 201);
    const { order, deliveryConfirmToken } = (await createRes.json()) as {
      order: { id: string; orderNumber: string };
      deliveryConfirmToken: string;
    };

    // Unconfirmed / non-delivered order -> 400
    const preDeliveryRev = await fetch(`${baseUrl}/api/v1/products/${product.id}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Amina Chowdhury',
        customerEmail: 'verified.buyer@brelvano.test',
        orderNumber: order.orderNumber,
        rating: 5,
        title: 'Early attempt',
        comment: 'Should fail before delivery.',
      }),
    });
    assert.equal(preDeliveryRev.status, 400);

    // Confirm then deliver order
    await fetch(`${baseUrl}/api/v1/admin/orders/${order.id}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Confirmed' }),
    });
    await fetch(`${baseUrl}/api/v1/orders/${order.orderNumber}/confirm-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmToken: deliveryConfirmToken }),
    });

    // Wrong email on delivered order -> 403
    const wrongOwnerRev = await fetch(`${baseUrl}/api/v1/products/${product.id}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Impostor',
        customerEmail: 'impostor@brelvano.test',
        orderNumber: order.orderNumber,
        rating: 5,
        title: 'Fake review',
        comment: 'Attempt by wrong email.',
      }),
    });
    assert.equal(wrongOwnerRev.status, 403);

    // Concurrent legitimate submissions -> strictly 1 created (201), 1 duplicate rejected (409)
    const reviewPayload = JSON.stringify({
      customerName: 'Amina Chowdhury',
      customerEmail: 'verified.buyer@brelvano.test',
      orderNumber: order.orderNumber,
      rating: 5,
      title: 'Refined luxury tailoring',
      comment: 'Exceptional fabric drape and finish.',
    });
    const [rA, rB] = await Promise.all([
      fetch(`${baseUrl}/api/v1/products/${product.id}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: reviewPayload,
      }),
      fetch(`${baseUrl}/api/v1/products/${product.id}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: reviewPayload,
      }),
    ]);

    const statuses = [rA.status, rB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const reviewsForProduct = (await reviewRepository.findAll({ productId: product.id })).filter(
      (r) => r.orderNumber === order.orderNumber,
    );
    assert.equal(reviewsForProduct.length, 1);
  });

  it('BUG-004 & Payment Verification Panel: enforces bKash/Nagad/Card reference validation, blocks raw PANs, and audits Admin verify/reject', async () => {
    const { token: omToken } = await seedAdmin('Order Manager', 'om-pay@brelvano.test');

    // Missing/short bKash reference -> 400
    const missingRef = await createTestOrder({
      paymentMethod: 'bKash',
      paymentReference: '123',
    });
    assert.equal(missingRef.res.status, 400);

    // Raw 16-digit Card PAN -> 400
    const rawPan = await createTestOrder({
      paymentMethod: 'Card',
      paymentReference: '4111111111111111',
    });
    assert.equal(rawPan.res.status, 400);

    // Valid bKash reference -> 201 Pending Verification
    const validBkash = await createTestOrder({
      email: 'bkash.buyer@brelvano.test',
      paymentMethod: 'bKash',
      paymentReference: 'BKX99887766',
    });
    assert.equal(validBkash.res.status, 201);
    const { order } = (await validBkash.res.json()) as {
      order: { id: string; orderNumber: string; paymentStatus: string };
    };
    assert.equal(order.paymentStatus, 'Pending Verification');

    // Admin Verify -> Paid + PaymentHistory + Payment record synced
    const verifyRes = await fetch(`${baseUrl}/api/v1/admin/orders/${order.id}/payment`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${omToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify',
        verifiedReference: 'BKX99887766',
        note: 'Matched in bKash merchant statement',
      }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as {
      order: { paymentStatus: string; paymentVerifiedBy: string; paymentHistory: Array<{ action: string }> };
    };
    assert.equal(verifyJson.order.paymentStatus, 'Paid');
    assert.equal(verifyJson.order.paymentVerifiedBy, 'om-pay@brelvano.test');
    assert.equal(verifyJson.order.paymentHistory.length, 1);
    assert.equal(verifyJson.order.paymentHistory[0].action, 'verified');

    const payDoc = await paymentRepository.findByOrderNumber(order.orderNumber);
    assert.equal(payDoc?.status, 'Paid');

    // Duplicate Verify -> 409
    const dupVerify = await fetch(`${baseUrl}/api/v1/admin/orders/${order.id}/payment`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${omToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify' }),
    });
    assert.equal(dupVerify.status, 409);

    // Rejection workflow on Nagad order
    const validNagad = await createTestOrder({
      email: 'nagad.buyer@brelvano.test',
      paymentMethod: 'Nagad',
      paymentReference: 'NGD11223344',
    });
    assert.equal(validNagad.res.status, 201);
    const nagadOrder = ((await validNagad.res.json()) as { order: { id: string } }).order;

    const rejectRes = await fetch(`${baseUrl}/api/v1/admin/orders/${nagadOrder.id}/payment`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${omToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'reject',
        note: 'Transaction ID not found in Nagad portal',
      }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectJson = (await rejectRes.json()) as {
      order: { paymentStatus: string; paymentRejectionReason: string };
    };
    assert.equal(rejectJson.order.paymentStatus, 'Failed');
    assert.ok(rejectJson.order.paymentRejectionReason.includes('not found'));
  });

  it('Admin Coupon Editing (PUT /api/v1/admin/coupons/:id) & perCustomerLimit enforcement', async () => {
    const { token: mktToken } = await seedAdmin('Marketing Manager', 'mkt-cpn@brelvano.test');

    // Create coupon with perCustomerLimit = 1
    const createRes = await fetch(`${baseUrl}/api/v1/admin/coupons`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mktToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'VIPTEST15',
        type: 'percentage',
        value: 15,
        minOrderAmount: 1000,
        maxDiscount: 3000,
        usageLimit: 50,
        perCustomerLimit: 1,
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      }),
    });
    assert.equal(createRes.status, 201);
    const { coupon } = (await createRes.json()) as { coupon: { id: string; code: string } };

    // Duplicate coupon code -> 409
    const dupRes = await fetch(`${baseUrl}/api/v1/admin/coupons`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mktToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'VIPTEST15',
        type: 'fixed',
        value: 500,
      }),
    });
    assert.equal(dupRes.status, 409);

    // Edit coupon via PUT
    const editRes = await fetch(`${baseUrl}/api/v1/admin/coupons/${coupon.id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${mktToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'VIPTEST20',
        type: 'percentage',
        value: 20,
        minOrderAmount: 500,
        maxDiscount: 4000,
        usageLimit: 100,
        perCustomerLimit: 1,
        active: true,
        expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
      }),
    });
    assert.equal(editRes.status, 200);
    const edited = ((await editRes.json()) as { coupon: { code: string; value: number } }).coupon;
    assert.equal(edited.code, 'VIPTEST20');
    assert.equal(edited.value, 20);

    // First order with edited coupon succeeds
    const firstOrder = await createTestOrder({
      email: 'vip-limit@brelvano.test',
      couponCode: 'VIPTEST20',
    });
    assert.equal(firstOrder.res.status, 201);

    // Second order by SAME customer with same perCustomerLimit=1 coupon is blocked (400)
    const secondOrder = await createTestOrder({
      email: 'vip-limit@brelvano.test',
      couponCode: 'VIPTEST20',
    });
    assert.equal(secondOrder.res.status, 400);

    // Validation endpoint reflects limit for same customer
    const valRes = await fetch(`${baseUrl}/api/v1/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'VIPTEST20',
        subtotal: 5000,
        email: 'vip-limit@brelvano.test',
      }),
    });
    assert.equal(valRes.status, 400);
  });

  it('BUG-005, BUG-006 & Search API: exposes all active categories/subcategories and supports live product search', async () => {
    const [bootRes, searchRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/storefront/bootstrap`),
      fetch(`${baseUrl}/api/v1/products?q=Hoodie&limit=6`),
    ]);
    assert.equal(bootRes.status, 200);
    assert.equal(searchRes.status, 200);

    const boot = (await bootRes.json()) as {
      categories: Array<{ name: string; subcategories: string[] }>;
    };
    assert.ok(boot.categories.length >= 7);
    const womensCat = boot.categories.find((c) => c.name.toLowerCase().includes('women'));
    assert.ok(womensCat && womensCat.subcategories.length >= 16);

    const searchJson = (await searchRes.json()) as { products: Array<{ name: string }> };
    assert.ok(searchJson.products.length >= 1);
  });
});
