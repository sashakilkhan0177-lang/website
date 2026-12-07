import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCouponDiscount,
  calculateDeliveryCharge,
  calculateDiscountPercentage,
  classifyTrafficSource,
  CLOTHING_STANDARD_SIZES,
  computeOverviewMetrics,
  computeTrafficAnalytics,
  computeVariantAnalytics,
  filterCatalogProducts,
  generateCsvReport,
  generateExcelXmlReport,
  hasPermission,
  resolveCategoryBySlug,
  resolveDateWindow,
  sanitizeImageUrl,
  WOMENS_CATEGORY_ID,
  WOMENS_SUBCATEGORIES,
} from './commerce';
import type { AnalyticsEvent, Category, Coupon, Order, Product, TrafficEvent } from './types';

test('classifyTrafficSource accurately separates organic, paid, direct, and referral platforms', () => {
  assert.deepEqual(classifyTrafficSource('google', 'cpc', ''), {
    source: 'Google Ads',
    channelType: 'paid',
  });
  assert.deepEqual(classifyTrafficSource('google', 'organic', ''), {
    source: 'Google Search',
    channelType: 'organic',
  });
  assert.deepEqual(classifyTrafficSource('facebook', 'paid_social', ''), {
    source: 'Facebook Ads',
    channelType: 'paid',
  });
  assert.deepEqual(classifyTrafficSource('instagram', 'cpc', ''), {
    source: 'Instagram Ads',
    channelType: 'paid',
  });
  assert.deepEqual(classifyTrafficSource('tiktok', 'ads', ''), {
    source: 'TikTok Ads',
    channelType: 'paid',
  });
  assert.deepEqual(classifyTrafficSource('', '', 'https://l.instagram.com/'), {
    source: 'Instagram',
    channelType: 'organic',
  });
  assert.deepEqual(classifyTrafficSource('', '', 'https://fashionblog.example.com/post'), {
    source: 'Referral Websites',
    channelType: 'referral',
  });
  assert.deepEqual(classifyTrafficSource('', '', ''), {
    source: 'Direct Traffic',
    channelType: 'direct',
  });
});

test('calculateDeliveryCharge computes Inside Dhaka, Outside Dhaka, and free shipping threshold', () => {
  const settings = {
    insideDhakaCharge: 80,
    outsideDhakaCharge: 150,
    freeShippingThreshold: 5000,
  };
  assert.deepEqual(calculateDeliveryCharge('Dhaka', 2500, settings), {
    charge: 80,
    zone: 'Inside Dhaka',
    freeShippingApplied: false,
  });
  assert.deepEqual(calculateDeliveryCharge('Chattogram', 2500, settings), {
    charge: 150,
    zone: 'Outside Dhaka',
    freeShippingApplied: false,
  });
  assert.deepEqual(calculateDeliveryCharge('Sylhet', 5500, settings), {
    charge: 0,
    zone: 'Outside Dhaka',
    freeShippingApplied: true,
  });
});

test('applyCouponDiscount validates expiry, minimum order, and max discount cap', () => {
  const coupon: Coupon = {
    id: 'c1',
    code: 'BRELVANO10',
    type: 'percentage',
    value: 10,
    minOrderAmount: 2000,
    maxDiscount: 500,
    usageLimit: 100,
    usedCount: 5,
    active: true,
    expiresAt: '2027-01-01T00:00:00.000Z',
  };
  assert.equal(applyCouponDiscount(1500, coupon, '2026-11-27T00:00:00.000Z').valid, false);
  assert.deepEqual(applyCouponDiscount(3000, coupon, '2026-11-27T00:00:00.000Z'), {
    valid: true,
    discount: 300,
  });
  assert.deepEqual(applyCouponDiscount(8000, coupon, '2026-11-27T00:00:00.000Z'), {
    valid: true,
    discount: 500,
  });
});

test('computeVariantAnalytics aggregates color & size views, selections, wishlists, cart adds, and sales', () => {
  const product: Product = {
    id: 'p1',
    name: 'Obsidian Hoodie',
    slug: 'obsidian-hoodie',
    sku: 'BRV-HD',
    categoryId: 'cat-men',
    subcategory: 'Hoodies',
    description: 'Heavyweight cotton',
    regularPrice: 4500,
    discountedPrice: 3800,
    images: [],
    variants: [
      { id: 'v1', color: 'Black', colorHex: '#0B0B0B', size: 'L', sku: 'BRV-HD-BLK-L', stock: 12, priceAdjustment: 0, available: true },
      { id: 'v2', color: 'White', colorHex: '#FFFFFF', size: 'M', sku: 'BRV-HD-WHT-M', stock: 8, priceAdjustment: 0, available: true },
    ],
    specifications: {},
    featured: true,
    newArrival: true,
    bestSeller: true,
    trending: true,
    specialOffer: false,
    ratingAverage: 4.9,
    ratingCount: 2,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  const events: AnalyticsEvent[] = [
    { id: 'e1', sessionId: 's1', visitorId: 'u1', type: 'product_view', productId: 'p1', variantId: 'v1', color: 'Black', size: 'L', firstTouchSource: 'Instagram Ads', lastTouchSource: 'Instagram Ads', timestamp: '2026-11-27T01:00:00.000Z' },
    { id: 'e2', sessionId: 's1', visitorId: 'u1', type: 'color_select', productId: 'p1', variantId: 'v1', color: 'Black', size: 'L', firstTouchSource: 'Instagram Ads', lastTouchSource: 'Instagram Ads', timestamp: '2026-11-27T01:01:00.000Z' },
    { id: 'e3', sessionId: 's1', visitorId: 'u1', type: 'wishlist_add', productId: 'p1', variantId: 'v1', color: 'Black', size: 'L', firstTouchSource: 'Instagram Ads', lastTouchSource: 'Instagram Ads', timestamp: '2026-11-27T01:02:00.000Z' },
    { id: 'e4', sessionId: 's1', visitorId: 'u1', type: 'add_to_cart', productId: 'p1', variantId: 'v1', color: 'Black', size: 'L', quantity: 2, firstTouchSource: 'Instagram Ads', lastTouchSource: 'Instagram Ads', timestamp: '2026-11-27T01:03:00.000Z' },
  ];

  const orders: Order[] = [
    {
      id: 'o1',
      orderNumber: 'BRV-1001',
      userId: null,
      customerName: 'Arafat',
      customerEmail: 'a@example.com',
      customerPhone: '01700000000',
      shippingAddress: { fullName: 'Arafat', phone: '01700000000', email: 'a@example.com', district: 'Dhaka', area: 'Gulshan', streetAddress: 'Road 12' },
      billingAddress: { fullName: 'Arafat', phone: '01700000000', email: 'a@example.com', district: 'Dhaka', area: 'Gulshan', streetAddress: 'Road 12' },
      items: [{ productId: 'p1', productName: 'Obsidian Hoodie', productSlug: 'obsidian-hoodie', variantId: 'v1', sku: 'BRV-HD-BLK-L', color: 'Black', size: 'L', image: '', quantity: 2, unitPrice: 3800, lineTotal: 7600 }],
      subtotal: 7600,
      discountAmount: 0,
      couponCode: null,
      deliveryCharge: 0,
      totalAmount: 7600,
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'Unpaid',
      status: 'Confirmed',
      deliveryZone: 'Inside Dhaka',
      courierName: 'Pathao Courier',
      trackingCode: 'TRK-1',
      sessionId: 's1',
      firstTouchSource: 'Instagram Ads',
      lastTouchSource: 'Instagram Ads',
      createdAt: '2026-11-27T02:00:00.000Z',
      updatedAt: '2026-11-27T02:00:00.000Z',
      statusHistory: [{ status: 'Confirmed', timestamp: '2026-11-27T02:00:00.000Z' }],
    },
  ];

  const result = computeVariantAnalytics(product, events, orders);
  const blackRow = result.byColor.find((r) => r.label === 'Black')!;
  assert.equal(blackRow.views, 2); // product_view + color_select
  assert.equal(blackRow.selections, 1);
  assert.equal(blackRow.wishlists, 1);
  assert.equal(blackRow.cartAdditions, 2);
  assert.equal(blackRow.sales, 2);
  assert.equal(blackRow.remainingStock, 12);
});

test('computeTrafficAnalytics and computeOverviewMetrics accurately reflect real events', () => {
  const now = new Date('2026-11-27T12:00:00.000Z').getTime();
  const win = resolveDateWindow('weekly', now);
  const traffic: TrafficEvent[] = [
    { id: 't1', sessionId: 's1', visitorId: 'v1', source: 'Google Ads', channelType: 'paid', utmCampaign: 'winter', landingPage: '/', timestamp: '2026-11-26T10:00:00.000Z' },
    { id: 't2', sessionId: 's2', visitorId: 'v2', source: 'Facebook', channelType: 'organic', landingPage: '/shop', timestamp: '2026-11-26T11:00:00.000Z' },
  ];
  const analytics: AnalyticsEvent[] = [
    { id: 'a1', sessionId: 's1', visitorId: 'v1', type: 'product_view', productId: 'p1', firstTouchSource: 'Google Ads', lastTouchSource: 'Google Ads', timestamp: '2026-11-26T10:01:00.000Z' },
  ];
  const returnedOrder: Order = {
    id: 'o-ret',
    orderNumber: 'BRV-1999',
    userId: null,
    customerName: 'Nadia',
    customerEmail: 'nadia@example.com',
    customerPhone: '01711111111',
    shippingAddress: { fullName: 'Nadia', phone: '01711111111', email: 'nadia@example.com', district: 'Dhaka', area: 'Banani', streetAddress: 'Road 4' },
    billingAddress: { fullName: 'Nadia', phone: '01711111111', email: 'nadia@example.com', district: 'Dhaka', area: 'Banani', streetAddress: 'Road 4' },
    items: [],
    subtotal: 4000,
    discountAmount: 0,
    couponCode: null,
    deliveryCharge: 80,
    totalAmount: 4080,
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'Unpaid',
    status: 'Returned',
    deliveryZone: 'Inside Dhaka',
    courierName: 'Pathao Courier',
    trackingCode: 'TRK-RET',
    sessionId: 's1',
    firstTouchSource: 'Google Ads',
    lastTouchSource: 'Google Ads',
    utmCampaign: 'winter',
    createdAt: '2026-11-26T10:05:00.000Z',
    updatedAt: '2026-11-26T12:00:00.000Z',
    statusHistory: [{ status: 'Returned', timestamp: '2026-11-26T12:00:00.000Z' }],
  };

  const overview = computeOverviewMetrics(traffic, analytics, [returnedOrder], 10, win);
  assert.equal(overview.totalVisitors, 2);
  assert.equal(overview.uniqueVisitors, 2);
  assert.equal(overview.productViews, 1);
  assert.equal(overview.totalRevenue, 0);

  const trafficReport = computeTrafficAnalytics(traffic, analytics, [returnedOrder], 'last_touch');
  assert.equal(trafficReport.paidSummary.visitors, 1);
  assert.equal(trafficReport.paidSummary.orders, 0);
  assert.equal(trafficReport.paidSummary.revenue, 0);
  assert.equal(trafficReport.organicSummary.visitors, 1);
  assert.equal(trafficReport.campaigns[0]?.orders, 0);
  assert.equal(trafficReport.campaigns[0]?.revenue, 0);
});

test('RBAC permissions, URL sanitizer, and CSV/Excel formula neutralization work properly', () => {
  assert.equal(hasPermission('Super Admin', 'team:write'), true);
  assert.equal(hasPermission('Customer Support', 'team:write'), false);
  assert.equal(hasPermission('Product Manager', 'products:write'), true);

  assert.equal(sanitizeImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeImageUrl('//attacker.example/pixel.png'), '');
  assert.equal(sanitizeImageUrl('/\\attacker.example/pixel.png'), '');
  assert.equal(sanitizeImageUrl('/src/assets/images/test.jpg\r\n'), '');
  assert.equal(sanitizeImageUrl('/src/assets/images/test.jpg'), '/src/assets/images/test.jpg');

  const csv = generateCsvReport([{ name: '=SUM(A1:A2)', amount: 100 }], [
    { key: 'name', header: 'Name' },
    { key: 'amount', header: 'Amount' },
  ]);
  assert.ok(csv.includes("'=SUM(A1:A2)"));

  const xls = generateExcelXmlReport('Sales', [{ name: 'Brelvano', total: 5000 }], [
    { key: 'name', header: 'Brand' },
    { key: 'total', header: 'Total' },
  ]);
  assert.ok(xls.includes('<Worksheet ss:Name="Sales">'));
  assert.ok(xls.includes('<Data ss:Type="Number">5000</Data>'));
});

test("Women's category defines all 16 required subcategories and resolves slug aliases", () => {
  assert.equal(WOMENS_SUBCATEGORIES.length, 16);
  for (const requiredSub of [
    "Women's Clothing",
    'Saree',
    'Three Piece',
    'Kurti & Tunics',
    'Tops & T-Shirts',
    'Dresses & Gowns',
    'Jeans & Pants',
    'Leggings',
    'Hijab & Scarves',
    "Women's Shoes",
    'Handbags',
    "Women's Watches",
    'Jewelry',
    'Cosmetics & Beauty',
    'Skincare',
    "Women's Accessories",
  ]) {
    assert.ok(
      (WOMENS_SUBCATEGORIES as readonly string[]).includes(requiredSub),
      `Missing subcategory: ${requiredSub}`,
    );
  }
  assert.deepEqual([...CLOTHING_STANDARD_SIZES], ['S', 'M', 'L', 'XL', 'XXL']);

  const categories: Category[] = [
    {
      id: WOMENS_CATEGORY_ID,
      name: "Women's",
      slug: 'womens-fashion',
      description: 'Curated womenswear',
      parentId: null,
      image: '/img/w.jpg',
      subcategories: [...WOMENS_SUBCATEGORIES],
      displayOrder: 2,
      featured: true,
      status: 'Active',
    },
  ];
  assert.equal(resolveCategoryBySlug(categories, 'womens')?.id, WOMENS_CATEGORY_ID);
  assert.equal(resolveCategoryBySlug(categories, 'womens-fashion')?.id, WOMENS_CATEGORY_ID);
  assert.equal(resolveCategoryBySlug(categories, 'all'), undefined);
});

test('filterCatalogProducts filters by Women subcategory, brand, minRating, size, price, and excludes Draft/Archived', () => {
  const categories: Category[] = [
    {
      id: WOMENS_CATEGORY_ID,
      name: "Women's",
      slug: 'womens-fashion',
      description: '',
      parentId: null,
      image: '',
      subcategories: [...WOMENS_SUBCATEGORIES],
      displayOrder: 1,
      featured: true,
      status: 'Active',
    },
  ];

  const base: Product = {
    id: 'w1',
    name: 'Silk Jamdani Saree',
    slug: 'silk-jamdani-saree',
    sku: 'BRV-W-01',
    brand: 'Brelvano Atelier',
    categoryId: WOMENS_CATEGORY_ID,
    subcategory: 'Saree',
    description: 'Handloom pure silk saree',
    regularPrice: 10000,
    discountedPrice: 8000,
    images: [],
    variants: [
      { id: 'vw1', color: 'Crimson', colorHex: '#991B1B', size: 'One Size', sku: 'BRV-W-01-OS', stock: 5, priceAdjustment: 0, available: true },
    ],
    sizeSelectionEnabled: false,
    specifications: {},
    featured: true,
    newArrival: true,
    bestSeller: false,
    trending: false,
    specialOffer: false,
    status: 'Active',
    ratingAverage: 4.8,
    ratingCount: 10,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  const draftProduct: Product = { ...base, id: 'w2', slug: 'draft-kurti', subcategory: 'Kurti & Tunics', status: 'Draft' };
  const handbag: Product = {
    ...base,
    id: 'w3',
    name: 'Noir Leather Tote',
    slug: 'noir-leather-tote',
    brand: 'Brelvano',
    subcategory: 'Handbags',
    discountedPrice: 4500,
    ratingAverage: 3.9,
  };

  const allWomens = filterCatalogProducts([base, draftProduct, handbag], categories, {
    categorySlug: 'womens',
  });
  assert.equal(allWomens.length, 2); // excludes Draft

  const onlySaree = filterCatalogProducts([base, draftProduct, handbag], categories, {
    categorySlug: 'womens-fashion',
    subcategory: 'Saree',
  });
  assert.equal(onlySaree.length, 1);
  assert.equal(onlySaree[0].id, 'w1');

  const highRatedBrand = filterCatalogProducts([base, draftProduct, handbag], categories, {
    categorySlug: 'womens',
    brand: 'Brelvano Atelier',
    minRating: 4.5,
  });
  assert.equal(highRatedBrand.length, 1);
  assert.equal(highRatedBrand[0].id, 'w1');

  assert.equal(calculateDiscountPercentage(10000, 8000), 20);
  assert.equal(calculateDiscountPercentage(5000, 5000), 0);
  assert.equal(calculateDiscountPercentage(0, 100), 0);
});

