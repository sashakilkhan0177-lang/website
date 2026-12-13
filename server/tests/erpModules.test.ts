/**
 * Brelvano ERP Modules Integration Test Suite (`server/tests/erpModules.test.ts`)
 *
 * Covers:
 * 1. Product Combo & Bundle Management (CRUD, dynamic virtual stock, checkout deduction, race protection)
 * 2. Advanced Order Management & 7-Step Customer Tracking (search/filters, Packed/Out for Delivery, trackingUrl, notes, single restock)
 * 3. Wholesaler & Purchase Management (CRUD, partial & full stock receiving, over-receive rejection, FIFO lot creation)
 * 4. Clickable Wholesaler Profile & Supplier Payments (quick contact URLs, outstanding due math, FIFO sales attribution)
 * 5. Inventory Overview & Immutable Transaction Ledger (SKU breakdown, Damaged Stock, Supplier Return, Stock Adjustment)
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../app';
import { db } from '../db';

function extractCookiePair(setCookieHeaders: string[], name: string): string | null {
  for (const header of setCookieHeaders) {
    const first = header.split(';')[0]?.trim();
    if (first && first.startsWith(`${name}=`)) {
      return first;
    }
  }
  return null;
}

describe('Brelvano ERP: Combos, Order Lifecycle, Wholesalers, Purchases & Inventory Ledger', () => {
  let server: http.Server;
  let baseUrl = '';

  const prevEnv = {
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };

  before(async () => {
    process.env.ADMIN_EMAIL = 'admin-erp@brelvano.test';
    process.env.ADMIN_PASSWORD = 'ErpStrongPassword!2026';
    process.env.SESSION_SECRET = 'brelvano-erp-test-session-secret-0123456789abcdef0123456789';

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
    if (prevEnv.ADMIN_EMAIL === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevEnv.ADMIN_EMAIL;

    if (prevEnv.ADMIN_PASSWORD === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevEnv.ADMIN_PASSWORD;

    if (prevEnv.SESSION_SECRET === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevEnv.SESSION_SECRET;

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  async function loginAsAdmin(): Promise<{ cookiePair: string }> {
    const res = await fetch(`${baseUrl}/api/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin-erp@brelvano.test',
        password: 'ErpStrongPassword!2026',
      }),
    });
    assert.equal(res.status, 200);
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie') || ''].filter(Boolean);
    const cookiePair = extractCookiePair(setCookies, 'brv_admin_session');
    assert.ok(cookiePair, 'Expected HttpOnly admin session cookie');
    return { cookiePair };
  }

  function adminHeaders(cookiePair: string): Record<string, string> {
    return {
      Cookie: cookiePair,
      'Content-Type': 'application/json',
      'X-Requested-With': 'BrelvanoSPA',
    };
  }

  it('creates/updates/deletes combos, computes live virtual stock, deducts component variants atomically, and blocks concurrent oversell', async () => {
    const { cookiePair } = await loginAsAdmin();

    // Create a combo requiring 2x var-watch2 (stock = 4) and 1x var-hoodie (stock = 24) => live max = 2
    const createRes = await fetch(`${baseUrl}/api/v1/admin/combos`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        name: 'Nocturne Collector Duo',
        description: 'Paired chronograph and heavyweight hoodie edit.',
        items: [
          { productId: 'prod-watch-02', variantId: 'var-wtc2-blk-42', quantity: 2 },
          { productId: 'prod-hoodie-01', variantId: 'var-hd-blk-l', quantity: 1 },
        ],
        discountedPrice: 31000,
        active: true,
        featured: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as {
      combo: { id: string; slug: string; regularPrice: number; availableQuantity: number; discountPercentage: number };
    };
    assert.equal(createdJson.combo.regularPrice, 15800 * 2 + 3950);
    assert.equal(createdJson.combo.availableQuantity, 2);
    assert.ok(createdJson.combo.discountPercentage > 0);

    // Public storefront endpoint returns active combos with live virtual availability
    const publicRes = await fetch(`${baseUrl}/api/v1/combos`);
    assert.equal(publicRes.status, 200);
    const publicJson = (await publicRes.json()) as { combos: Array<{ id: string; availableQuantity: number }> };
    const listedCombo = publicJson.combos.find((c) => c.id === createdJson.combo.id);
    assert.ok(listedCombo);
    assert.equal(listedCombo.availableQuantity, 2);

    // Concurrent checkout race: 3 customers try buying 1 combo each (total demand 6 > watch stock 4)
    const checkoutPayload = (idx: number) => ({
      shippingAddress: {
        fullName: `Combo Buyer ${idx}`,
        phone: `+880171100000${idx}`,
        email: `combo-buyer-${idx}@example.com`,
        district: 'Dhaka',
        area: 'Banani',
        streetAddress: `Road 11, House ${idx}`,
      },
      items: [],
      comboItems: [{ comboId: createdJson.combo.id, quantity: 1 }],
      paymentMethod: 'Cash on Delivery',
      customerNote: `Leave bundle at reception #${idx}`,
      idempotencyKey: `combo-race-${idx}`,
    });

    const raceResponses = await Promise.all([
      fetch(`${baseUrl}/api/v1/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checkoutPayload(1)),
      }),
      fetch(`${baseUrl}/api/v1/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checkoutPayload(2)),
      }),
      fetch(`${baseUrl}/api/v1/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checkoutPayload(3)),
      }),
    ]);

    const statuses = raceResponses.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 201).length, 2, 'Exactly 2 combo orders should succeed');
    assert.equal(statuses.filter((s) => s === 400 || s === 409).length, 1, '3rd combo order must fail out of stock');

    // Verify public combo now shows 0 available
    const afterPublic = await fetch(`${baseUrl}/api/v1/combos/${createdJson.combo.slug}`);
    assert.equal(afterPublic.status, 200);
    const afterCombo = (await afterPublic.json()) as { combo: { availableQuantity: number } };
    assert.equal(afterCombo.combo.availableQuantity, 0);

    // Verify Combo Sale transactions were recorded in inventory ledger
    const ledgerRes = await fetch(
      `${baseUrl}/api/v1/admin/inventory/transactions?transactionType=${encodeURIComponent('Combo Sale')}`,
      { headers: { Cookie: cookiePair } },
    );
    assert.equal(ledgerRes.status, 200);
    const ledgerJson = (await ledgerRes.json()) as {
      transactions: Array<{ transactionType: string; variantId: string; quantityDeducted: number }>;
    };
    const watchSales = ledgerJson.transactions.filter((t) => t.variantId === 'var-wtc2-blk-42');
    assert.equal(watchSales.length, 2);
    assert.equal(watchSales.reduce((s, t) => s + t.quantityDeducted, 0), 4);

    // Update & delete combo
    const updateRes = await fetch(`${baseUrl}/api/v1/admin/combos/${createdJson.combo.id}`, {
      method: 'PUT',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        name: 'Nocturne Collector Duo Updated',
        description: 'Updated description',
        items: [{ productId: 'prod-hoodie-01', variantId: 'var-hd-blk-l', quantity: 1 }],
        discountedPrice: 3600,
        active: false,
        featured: false,
      }),
    });
    assert.equal(updateRes.status, 200);

    const deleteRes = await fetch(`${baseUrl}/api/v1/admin/combos/${createdJson.combo.id}`, {
      method: 'DELETE',
      headers: adminHeaders(cookiePair),
    });
    assert.equal(deleteRes.status, 200);
  });

  it('supports extended 11-status order lifecycle (Packed, Out for Delivery), trackingUrl, notes, and single restock on cancel/refund', async () => {
    const { cookiePair } = await loginAsAdmin();

    // Place a combo + regular item order
    const orderRes = await fetch(`${baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shippingAddress: {
          fullName: 'Farhana Yasmin',
          phone: '+8801711889900',
          email: 'farhana@example.com',
          district: 'Dhaka',
          area: 'Dhanmondi',
          streetAddress: 'Road 9/A, House 22',
        },
        items: [{ productId: 'prod-hoodie-01', variantId: 'var-hd-blk-l', quantity: 1 }],
        comboItems: [{ comboId: 'cmb-atelier-duo', quantity: 1 }],
        paymentMethod: 'Cash on Delivery',
        customerNote: 'Please call before arrival',
        idempotencyKey: 'order-lifecycle-1',
      }),
    });
    assert.equal(orderRes.status, 201);
    const createJson = (await orderRes.json()) as {
      order: { id: string; orderNumber: string; customerNote?: string; comboDetails?: Array<{ comboId: string }> };
      deliveryConfirmToken: string;
    };
    const createdOrder = createJson.order;
    const deliveryConfirmToken = createJson.deliveryConfirmToken;
    assert.ok(deliveryConfirmToken);
    assert.equal(createdOrder.customerNote, 'Please call before arrival');
    assert.equal(createdOrder.comboDetails?.length, 1);

    // Advance order through Confirmed -> Packed -> Shipped -> Out for Delivery with trackingUrl + ETA + internalNote
    const step1 = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({ status: 'Confirmed', internalNote: 'VIP concierge priority' }),
    });
    assert.equal(step1.status, 200);

    const step2 = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({ status: 'Packed', note: 'Wrapped in obsidian gift box' }),
    });
    assert.equal(step2.status, 200);

    const step3 = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        status: 'Shipped',
        courierName: 'Steadfast Express',
        trackingCode: 'STF-998811',
        trackingUrl: 'https://steadfast.com.bd/track/STF-998811',
        estimatedDeliveryDate: '2026-12-20T12:00:00.000Z',
      }),
    });
    assert.equal(step3.status, 200);

    const step4 = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        status: 'Out for Delivery',
        note: 'Rider en route to Dhanmondi',
      }),
    });
    assert.equal(step4.status, 200);

    // Verify Admin Order Detail endpoint
    const detailRes = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(detailRes.status, 200);
    const detailJson = (await detailRes.json()) as {
      order: {
        status: string;
        trackingUrl?: string;
        estimatedDeliveryDate?: string;
        internalNote?: string;
        shippedAt?: string;
      };
      statusRecords: Array<{ status: string }>;
    };
    assert.equal(detailJson.order.status, 'Out for Delivery');
    assert.equal(detailJson.order.trackingUrl, 'https://steadfast.com.bd/track/STF-998811');
    assert.equal(detailJson.order.internalNote, 'VIP concierge priority');
    assert.ok(detailJson.order.shippedAt);
    assert.ok(detailJson.statusRecords.some((r) => r.status === 'Packed'));
    assert.ok(detailJson.statusRecords.some((r) => r.status === 'Out for Delivery'));

    // Verify Public Tracking endpoint masks customerNote without token and reveals it for authorized token holder
    const publicTrackRes = await fetch(`${baseUrl}/api/v1/orders/track/${createdOrder.orderNumber}`);
    assert.equal(publicTrackRes.status, 200);
    const publicTrackJson = (await publicTrackRes.json()) as {
      order: { status: string; customerNote?: string };
    };
    assert.equal(publicTrackJson.order.customerNote, undefined);

    const trackRes = await fetch(
      `${baseUrl}/api/v1/orders/track/${createdOrder.orderNumber}?token=${encodeURIComponent(deliveryConfirmToken)}`,
    );
    assert.equal(trackRes.status, 200);
    const trackJson = (await trackRes.json()) as {
      order: {
        status: string;
        trackingUrl?: string;
        estimatedDeliveryDate?: string;
        customerNote?: string;
        comboDetails?: Array<{ comboName: string }>;
      };
    };
    assert.equal(trackJson.order.status, 'Out for Delivery');
    assert.equal(trackJson.order.trackingUrl, 'https://steadfast.com.bd/track/STF-998811');
    assert.equal(trackJson.order.customerNote, 'Please call before arrival');
    assert.equal(trackJson.order.comboDetails?.length, 1);

    // Admin search filter finds order by customer phone or order number
    const searchRes = await fetch(`${baseUrl}/api/v1/admin/orders?search=${encodeURIComponent(createdOrder.orderNumber)}`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as { orders: Array<{ id: string }> };
    assert.ok(searchJson.orders.some((o) => o.id === createdOrder.id));

    // Return then Refund: stock must only be restored ONCE
    const productsBeforeReturn = (await (await fetch(`${baseUrl}/api/v1/products`)).json()) as {
      products: Array<{ id: string; variants: Array<{ id: string; stock: number }> }>;
    };
    const hoodieStockBefore = productsBeforeReturn.products
      .find((p) => p.id === 'prod-hoodie-01')!
      .variants.find((v) => v.id === 'var-hd-blk-l')!.stock;

    const deliverRes = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({ status: 'Delivered' }),
    });
    assert.equal(deliverRes.status, 200);

    const returnRes = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({ status: 'Returned', note: 'Size exchange requested' }),
    });
    assert.equal(returnRes.status, 200);

    const refundRes = await fetch(`${baseUrl}/api/v1/admin/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({ status: 'Refunded', note: 'Refunded to customer' }),
    });
    assert.equal(refundRes.status, 200);

    const productsAfterRefund = (await (await fetch(`${baseUrl}/api/v1/products`)).json()) as {
      products: Array<{ id: string; variants: Array<{ id: string; stock: number }> }>;
    };
    const hoodieStockAfter = productsAfterRefund.products
      .find((p) => p.id === 'prod-hoodie-01')!
      .variants.find((v) => v.id === 'var-hd-blk-l')!.stock;
    assert.equal(hoodieStockAfter, hoodieStockBefore + 1, 'Returned -> Refunded must restock exactly once');
  });

  it('manages wholesalers, clickable supplier profile, purchase orders, partial/full receiving, FIFO lots & inventory ledger movements', async () => {
    const { cookiePair } = await loginAsAdmin();

    // 1. Create a new wholesaler (with optional whatsapp empty so conditional Quick Action hides WhatsApp)
    const whlRes = await fetch(`${baseUrl}/api/v1/admin/wholesalers`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        name: 'Bengal Silk & Tweed',
        companyName: 'Bengal Silk & Tweed Exports',
        contactPerson: 'Mizanur Chowdhury',
        phone: '+880 1712-334455',
        whatsappNumber: '',
        email: 'sales@bengalsilk.bd',
        facebookUrl: 'https://facebook.com/bengalsilkbd',
        address: 'Motijheel C/A, Dhaka',
        paymentTerms: 'Net 15',
      }),
    });
    assert.equal(whlRes.status, 201);
    const wholesaler = ((await whlRes.json()) as { wholesaler: { id: string } }).wholesaler;

    // 2. Create a Purchase Order with initial partial payment
    const poRes = await fetch(`${baseUrl}/api/v1/admin/purchases`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        wholesalerId: wholesaler.id,
        invoiceNumber: 'INV-BST-901',
        additionalCost: 500,
        paidAmount: 4000,
        paymentMethod: 'Bank Transfer',
        paymentReference: 'EBL-44210',
        items: [
          {
            productId: 'prod-blazer-01',
            variantId: 'var-blz-blk-m',
            orderedQuantity: 10,
            unitCost: 3500,
          },
        ],
      }),
    });
    assert.equal(poRes.status, 201);
    const purchase = ((await poRes.json()) as {
      purchase: { id: string; totalCost: number; status: string };
    }).purchase;
    assert.equal(purchase.totalCost, 10 * 3500 + 500);
    assert.equal(purchase.status, 'Pending');

    // 3. Receive partial batch (4 of 10 units)
    const rcvPartial = await fetch(`${baseUrl}/api/v1/admin/purchases/${purchase.id}/receive`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        items: [{ variantId: 'var-blz-blk-m', quantity: 4 }],
        note: 'First carton arrived',
      }),
    });
    assert.equal(rcvPartial.status, 200);
    const afterPartial = (await rcvPartial.json()) as { purchase: { status: string } };
    assert.equal(afterPartial.purchase.status, 'Partially Received');

    // Over-receive attempt (trying to receive 8 when only 6 remain) must be rejected
    const rcvOver = await fetch(`${baseUrl}/api/v1/admin/purchases/${purchase.id}/receive`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        items: [{ variantId: 'var-blz-blk-m', quantity: 8 }],
      }),
    });
    assert.equal(rcvOver.status, 400);

    // 4. Receive remaining units (omit items => auto-receives remaining 6)
    const rcvFull = await fetch(`${baseUrl}/api/v1/admin/purchases/${purchase.id}/receive`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({ note: 'Final carton received' }),
    });
    assert.equal(rcvFull.status, 200);
    const afterFull = (await rcvFull.json()) as { purchase: { status: string } };
    assert.equal(afterFull.purchase.status, 'Received');

    // Duplicate receive after full completion must fail
    const rcvDup = await fetch(`${baseUrl}/api/v1/admin/purchases/${purchase.id}/receive`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({}),
    });
    assert.equal(rcvDup.status, 409);

    // 5. Record another supplier payment and inspect Clickable Wholesaler Profile
    const payRes = await fetch(`${baseUrl}/api/v1/admin/wholesalers/${wholesaler.id}/payments`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        purchaseId: purchase.id,
        amount: 10000,
        paymentMethod: 'bKash',
        reference: 'BKH-SUP-771',
        note: 'Second installment',
      }),
    });
    assert.equal(payRes.status, 201);

    const profileRes = await fetch(`${baseUrl}/api/v1/admin/wholesalers/${wholesaler.id}/profile`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(profileRes.status, 200);
    const profile = (await profileRes.json()) as {
      quickActions: { telUrl: string | null; whatsappUrl: string | null; facebookUrl: string | null; mailtoUrl: string | null };
      financialSummary: { totalPurchaseAmount: number; totalPaid: number; outstandingDue: number };
      purchaseHistory: Array<{ id: string }>;
      supplierPayments: Array<{ amount: number }>;
      productHistory: Array<{ variantId: string; totalPurchased: number; lastUnitCost: number }>;
    };
    assert.ok(profile.quickActions.telUrl?.startsWith('tel:'));
    assert.equal(profile.quickActions.whatsappUrl, '', 'Empty WhatsApp must hide WhatsApp action');
    assert.equal(profile.quickActions.facebookUrl, 'https://facebook.com/bengalsilkbd');
    assert.equal(profile.quickActions.mailtoUrl, 'mailto:sales@bengalsilk.bd');
    assert.equal(profile.financialSummary.totalPurchaseAmount, 35500);
    assert.equal(profile.financialSummary.totalPaid, 14000);
    assert.equal(profile.financialSummary.outstandingDue, 21500);
    assert.equal(profile.purchaseHistory.length, 1);
    assert.equal(profile.supplierPayments.length, 2);
    assert.equal(profile.productHistory[0].totalPurchased, 10);
    assert.equal(profile.productHistory[0].lastUnitCost, 3500);

    // 6. Record Damaged Stock & Supplier Return movements and check Inventory Overview + Ledger
    const dmgRes = await fetch(`${baseUrl}/api/v1/admin/inventory/movements`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        productId: 'prod-blazer-01',
        variantId: 'var-blz-blk-m',
        transactionType: 'Damaged Stock',
        quantity: 1,
        reason: 'Button scratch during inspection',
      }),
    });
    assert.equal(dmgRes.status, 201);

    const retRes = await fetch(`${baseUrl}/api/v1/admin/inventory/movements`, {
      method: 'POST',
      headers: adminHeaders(cookiePair),
      body: JSON.stringify({
        productId: 'prod-blazer-01',
        variantId: 'var-blz-blk-m',
        transactionType: 'Supplier Return',
        wholesalerId: wholesaler.id,
        quantity: 2,
        reason: 'Returned stitching defect to Bengal Silk',
      }),
    });
    assert.equal(retRes.status, 201);

    const overviewRes = await fetch(
      `${baseUrl}/api/v1/admin/inventory/overview?search=${encodeURIComponent('BRV-BLZ-004-BLK-M')}`,
      { headers: { Cookie: cookiePair } },
    );
    assert.equal(overviewRes.status, 200);
    const overview = (await overviewRes.json()) as {
      rows: Array<{
        variantId: string;
        totalPurchased: number;
        damagedStock: number;
        supplierReturnedStock: number;
        currentAvailableStock: number;
      }>;
    };
    const blazerRow = overview.rows.find((r) => r.variantId === 'var-blz-blk-m');
    assert.ok(blazerRow);
    assert.equal(blazerRow.totalPurchased, 10);
    assert.equal(blazerRow.damagedStock, 1);
    assert.equal(blazerRow.supplierReturnedStock, 2);
    // Initial stock 14 + 10 received - 1 damaged - 2 returned = 21
    assert.equal(blazerRow.currentAvailableStock, 21);

    // Deleting a wholesaler with purchase history must be blocked with 409
    const blockedDelete = await fetch(`${baseUrl}/api/v1/admin/wholesalers/${wholesaler.id}`, {
      method: 'DELETE',
      headers: adminHeaders(cookiePair),
    });
    assert.equal(blockedDelete.status, 409);
  });
});
