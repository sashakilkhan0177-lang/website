import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateFifoLotsPure,
  buildWhatsappUrl,
  buildWholesalerSummaryPreview,
  computeComboAvailableQuantity,
  computeComboPricing,
  computeInventoryOverviewRows,
  computeWholesalerFinancials,
  computeWholesalerProductHistory,
  isValidOptionalEmail,
  isValidPhoneNumber,
  normalizeFacebookUrl,
} from './erp';
import type { Combo, InventoryAdjustment, Order, Product, PurchaseLot, PurchaseOrder, SupplierPayment, Wholesaler } from './types';

function makeProduct(id: string, stockA: number, stockB = 10): Product {
  return {
    id,
    name: `Product ${id}`,
    slug: `product-${id}`,
    sku: `SKU-${id}`,
    categoryId: 'cat-mens',
    subcategory: 'Shirts',
    description: 'Luxury piece',
    regularPrice: 3000,
    discountedPrice: 2500,
    images: [],
    variants: [
      { id: `${id}-va`, color: 'Black', colorHex: '#111111', size: 'M', sku: `${id}-M`, stock: stockA, priceAdjustment: 0, available: stockA > 0 },
      { id: `${id}-vb`, color: 'Gold', colorHex: '#D4AF37', size: 'L', sku: `${id}-L`, stock: stockB, priceAdjustment: 200, available: stockB > 0 },
    ],
    specifications: {},
    status: 'Active',
    featured: true,
    newArrival: false,
    bestSeller: false,
    trending: false,
    specialOffer: false,
    ratingAverage: 4.9,
    ratingCount: 3,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

test('computeComboPricing and computeComboAvailableQuantity enforce zero physical stock and lowest component cap', () => {
  assert.deepEqual(computeComboPricing(5000, 4000), { discountPercentage: 20, savings: 1000 });
  assert.deepEqual(computeComboPricing(5000, 5000), { discountPercentage: 0, savings: 0 });

  const p1 = makeProduct('p1', 9, 12);
  const p2 = makeProduct('p2', 4, 2);

  const combo: Combo = {
    id: 'cmb-1',
    name: 'Executive Duo',
    slug: 'executive-duo',
    description: 'Shirt + Watch',
    image: '',
    items: [
      { productId: 'p1', variantId: 'p1-va', quantity: 2 }, // max 4 combos (9/2=4)
      { productId: 'p2', variantId: 'p2-vb', quantity: 1 }, // max 2 combos (2/1=2)
    ],
    regularPrice: 7700,
    discountedPrice: 6500,
    discountPercentage: 16,
    active: true,
    featured: true,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2028-01-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  assert.equal(computeComboAvailableQuantity(combo, [p1, p2], { nowMs: new Date('2026-12-05T00:00:00.000Z').getTime() }), 2);
  assert.equal(computeComboAvailableQuantity({ ...combo, active: false }, [p1, p2]), 0);
  assert.equal(
    computeComboAvailableQuantity(combo, [p1, p2], { nowMs: new Date('2029-01-01T00:00:00.000Z').getTime() }),
    0,
  );
  // Variant out of stock -> 0
  assert.equal(computeComboAvailableQuantity(combo, [p1, makeProduct('p2', 4, 0)]), 0);
});

test('computeInventoryOverviewRows calculates Purchased, Sold, Returned, Damaged, Reserved, Available, and Stock Value accurately', () => {
  const p1 = makeProduct('p1', 12, 5);
  const txs: InventoryAdjustment[] = [
    {
      id: 'tx1',
      productId: 'p1',
      productName: 'Product p1',
      variantId: 'p1-va',
      sku: 'p1-M',
      color: 'Black',
      size: 'M',
      delta: 20,
      previousStock: 0,
      newStock: 20,
      reason: 'PO-1',
      actor: 'admin',
      createdAt: '2026-12-01T10:00:00.000Z',
      transactionType: 'Purchase Received',
      quantityAdded: 20,
      unitCost: 1400,
    },
    {
      id: 'tx2',
      productId: 'p1',
      productName: 'Product p1',
      variantId: 'p1-va',
      sku: 'p1-M',
      color: 'Black',
      size: 'M',
      delta: -6,
      previousStock: 20,
      newStock: 14,
      reason: 'Order BRV-101',
      actor: 'Checkout',
      createdAt: '2026-12-02T10:00:00.000Z',
      transactionType: 'Customer Sale',
      quantityDeducted: 6,
    },
    {
      id: 'tx3',
      productId: 'p1',
      productName: 'Product p1',
      variantId: 'p1-va',
      sku: 'p1-M',
      color: 'Black',
      size: 'M',
      delta: 1,
      previousStock: 14,
      newStock: 15,
      reason: 'Restocked (Cancelled)',
      actor: 'admin',
      createdAt: '2026-12-03T10:00:00.000Z',
      transactionType: 'Order Cancellation',
      quantityAdded: 1,
    },
    {
      id: 'tx4',
      productId: 'p1',
      productName: 'Product p1',
      variantId: 'p1-va',
      sku: 'p1-M',
      color: 'Black',
      size: 'M',
      delta: -3,
      previousStock: 15,
      newStock: 12,
      reason: 'Water damage',
      actor: 'admin',
      createdAt: '2026-12-04T10:00:00.000Z',
      transactionType: 'Damaged Stock',
      quantityDeducted: 3,
    },
  ];
  const activeOrders: Order[] = [
    {
      id: 'ord-1',
      orderNumber: 'BRV-200',
      userId: null,
      customerName: 'A',
      customerEmail: 'a@b.com',
      customerPhone: '01700000000',
      shippingAddress: { fullName: 'A', phone: '017', email: 'a@b.com', district: 'Dhaka', area: 'Gulshan', streetAddress: 'Rd 1' },
      billingAddress: { fullName: 'A', phone: '017', email: 'a@b.com', district: 'Dhaka', area: 'Gulshan', streetAddress: 'Rd 1' },
      items: [{ productId: 'p1', productName: 'Product p1', productSlug: 'product-p1', variantId: 'p1-va', sku: 'p1-M', color: 'Black', size: 'M', image: '', quantity: 2, unitPrice: 2500, lineTotal: 5000 }],
      subtotal: 5000,
      discountAmount: 0,
      couponCode: null,
      deliveryCharge: 80,
      totalAmount: 5080,
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'Unpaid',
      status: 'Packed',
      deliveryZone: 'Inside Dhaka',
      courierName: 'Steadfast',
      trackingCode: 'TRK-1',
      sessionId: 's1',
      firstTouchSource: 'Direct Traffic',
      lastTouchSource: 'Direct Traffic',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
      statusHistory: [],
    },
  ];

  const rows = computeInventoryOverviewRows({
    products: [p1],
    transactions: txs,
    orders: activeOrders,
    lowStockThreshold: 5,
  });
  const rowA = rows.find((r) => r.variantId === 'p1-va')!;
  assert.equal(rowA.totalPurchased, 20);
  assert.equal(rowA.totalSold, 6);
  assert.equal(rowA.returnedToStock, 1);
  assert.equal(rowA.damagedStock, 3);
  assert.equal(rowA.reservedStock, 2);
  assert.equal(rowA.currentAvailableStock, 12); // 20 - 6 + 1 - 3 = 12
  assert.equal(rowA.purchaseCost, 1400);
  assert.equal(rowA.stockValue, 12 * 1400);
});

test('allocateFifoLotsPure and computeWholesalerProductHistory accurately attribute multi-supplier FIFO sales', () => {
  const lots: PurchaseLot[] = [
    {
      id: 'lot-1',
      purchaseId: 'po-1',
      purchaseNumber: 'PO-001',
      wholesalerId: 'wh-1',
      wholesalerName: 'Dhaka Looms',
      productId: 'p1',
      variantId: 'p1-va',
      sku: 'p1-M',
      unitCost: 1200,
      originalQuantity: 5,
      remainingQuantity: 5,
      soldQuantity: 0,
      returnedQuantity: 0,
      receivedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'lot-2',
      purchaseId: 'po-2',
      purchaseNumber: 'PO-002',
      wholesalerId: 'wh-2',
      wholesalerName: 'Bengal Atelier',
      productId: 'p1',
      variantId: 'p1-va',
      sku: 'p1-M',
      unitCost: 1350,
      originalQuantity: 10,
      remainingQuantity: 10,
      soldQuantity: 0,
      returnedQuantity: 0,
      receivedAt: '2026-12-02T10:00:00.000Z',
    },
  ];

  const { updatedLots, allocations } = allocateFifoLotsPure(lots, 'p1-va', 7);
  assert.equal(allocations.length, 2);
  assert.deepEqual(allocations[0], { lotId: 'lot-1', wholesalerId: 'wh-1', quantity: 5, unitCost: 1200 });
  assert.deepEqual(allocations[1], { lotId: 'lot-2', wholesalerId: 'wh-2', quantity: 2, unitCost: 1350 });

  const purchases: PurchaseOrder[] = [
    {
      id: 'po-1',
      purchaseNumber: 'PO-001',
      wholesalerId: 'wh-1',
      wholesalerName: 'Dhaka Looms',
      purchaseDate: '2026-12-01T10:00:00.000Z',
      items: [{ productId: 'p1', variantId: 'p1-va', productName: 'Product p1', sku: 'p1-M', color: 'Black', size: 'M', orderedQuantity: 5, receivedQuantity: 5, unitCost: 1200, totalCost: 6000 }],
      additionalCost: 200,
      subtotal: 6000,
      totalCost: 6200,
      status: 'Received',
      createdBy: 'admin',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ];
  const payments: SupplierPayment[] = [
    { id: 'sp-1', wholesalerId: 'wh-1', purchaseId: 'po-1', amount: 4000, paymentMethod: 'Bank Transfer', paymentDate: '2026-12-02', recordedBy: 'admin', createdAt: '2026-12-02T00:00:00.000Z' },
  ];

  const fin = computeWholesalerFinancials(purchases, payments);
  assert.equal(fin.totalPurchaseAmount, 6200);
  assert.equal(fin.totalPaid, 4000);
  assert.equal(fin.outstandingDue, 2200);

  const prodHistory = computeWholesalerProductHistory({
    wholesalerId: 'wh-1',
    purchases,
    lots: updatedLots,
    products: [makeProduct('p1', 8, 10)],
  });
  assert.equal(prodHistory[0].totalPurchased, 5);
  assert.equal(prodHistory[0].totalSoldAttributed, 5);
});

test('Wholesaler phone, email, WhatsApp, and Facebook validation helpers handle valid and malformed inputs', () => {
  assert.equal(isValidPhoneNumber('+880 1711-234567'), true);
  assert.equal(isValidPhoneNumber('abc'), false);
  assert.equal(isValidOptionalEmail(''), true);
  assert.equal(isValidOptionalEmail('bad-email'), false);
  assert.equal(buildWhatsappUrl('+880 1711-234567'), 'https://wa.me/8801711234567');
  assert.equal(normalizeFacebookUrl('facebook.com/dhakalooms'), 'https://facebook.com/dhakalooms');
  assert.equal(normalizeFacebookUrl('javascript:alert(1)'), '');

  const wholesaler: Wholesaler = {
    id: 'wh-1',
    name: 'Rahim Uddin',
    companyName: 'Dhaka Textile Mills',
    phone: '+880 1711-000111',
    whatsappNumber: '+880 1711-000111',
    facebookUrl: 'https://facebook.com/dhakatextile',
    email: 'sales@dhakatextile.com',
    address: 'Islampur, Dhaka',
    active: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const preview = buildWholesalerSummaryPreview(wholesaler);
  assert.equal(preview.telUrl, 'tel:+8801711000111');
  assert.equal(preview.whatsappUrl, 'https://wa.me/8801711000111');
  assert.equal(preview.mailtoUrl, 'mailto:sales@dhakatextile.com');
  assert.equal(preview.facebookUrl, 'https://facebook.com/dhakatextile');
});
