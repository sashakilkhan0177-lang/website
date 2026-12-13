/**
 * Brelvano Production Mongoose ODM Models (19 Core Collections + Operational Support Collections)
 *
 * Includes unique constraints, compound query indexes, full-text product search index,
 * TTL retention policies for sessions/notifications/audit logs, and soft-delete fields.
 */

import mongoose, { Schema, type Model } from 'mongoose';

export const BRELVANO_MONGOOSE_COLLECTIONS = [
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
  'storeSettings',
  'popups',
  'deviceTokens',
  'sessions',
  'mobileApiKeys',
] as const;

const addressSubSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 150 },
    district: { type: String, required: true, trim: true, maxlength: 80 },
    area: { type: String, required: true, trim: true, maxlength: 120 },
    streetAddress: { type: String, required: true, trim: true, maxlength: 250 },
    postalCode: { type: String, trim: true, maxlength: 20 },
  },
  { _id: false },
);

const productVariantSubSchema = new Schema(
  {
    id: { type: String, required: true },
    color: { type: String, required: true, trim: true },
    colorHex: { type: String, required: true, trim: true },
    size: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true },
    stock: { type: Number, required: true, min: 0 },
    priceAdjustment: { type: Number, default: 0 },
    image: { type: String },
    available: { type: Boolean, default: true },
  },
  { _id: false },
);

// 1. users
const userSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: [
        'Customer',
        'Super Admin',
        'Admin',
        'Product Manager',
        'Order Manager',
        'Marketing Manager',
        'Customer Support',
      ],
      default: 'Customer',
      index: true,
    },
    status: { type: String, enum: ['Active', 'Suspended'], default: 'Active', index: true },
    group: { type: String, enum: ['Standard', 'VIP', 'Wholesale'], default: 'Standard' },
    emailVerified: { type: Boolean, default: false },
    wishlistProductIds: { type: [String], default: [] },
    addresses: { type: [addressSubSchema], default: [] },
    lastLoginAt: { type: String },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: 'users' },
);

// 2. products
const productSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, trim: true, index: true },
    sku: { type: String, required: true, unique: true, trim: true, index: true },
    brand: { type: String, default: 'Brelvano', trim: true, index: true },
    categoryRef: { type: Schema.Types.ObjectId, ref: 'Category', index: true },
    categoryId: { type: String, required: true, index: true },
    subcategory: { type: String, required: true, trim: true, index: true },
    description: { type: String, required: true, maxlength: 4000 },
    regularPrice: { type: Number, required: true, min: 0 },
    discountedPrice: { type: Number, required: true, min: 0, index: true },
    images: { type: [String], default: [] },
    variants: { type: [productVariantSubSchema], default: [] },
    specifications: { type: Schema.Types.Mixed, default: {} },
    sizeSelectionEnabled: { type: Boolean, default: true },
    status: { type: String, enum: ['Active', 'Draft', 'Archived'], default: 'Active', index: true },
    featured: { type: Boolean, default: false, index: true },
    newArrival: { type: Boolean, default: false, index: true },
    bestSeller: { type: Boolean, default: false, index: true },
    trending: { type: Boolean, default: false },
    specialOffer: { type: Boolean, default: false },
    ratingAverage: { type: Number, default: 0, min: 0, max: 5, index: true },
    ratingCount: { type: Number, default: 0, min: 0 },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: 'products' },
);
productSchema.index({ categoryId: 1, subcategory: 1, status: 1, discountedPrice: 1 });
productSchema.index({ name: 'text', description: 'text', brand: 'text', subcategory: 'text', sku: 'text' });

// 3. categories
const categorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, default: '', maxlength: 500 },
    parentId: { type: String, default: null },
    subcategories: { type: [String], default: [] },
    displayOrder: { type: Number, default: 0, index: true },
    featured: { type: Boolean, default: false },
    status: { type: String, enum: ['Active', 'Inactive'], default: 'Active', index: true },
    image: { type: String },
    bannerImage: { type: String },
  },
  { timestamps: true, collection: 'categories' },
);

// 4. subcategories
const subcategorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    categoryRef: { type: Schema.Types.ObjectId, ref: 'Category', index: true },
    categoryId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' },
    displayOrder: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'subcategories' },
);
subcategorySchema.index({ categoryId: 1, slug: 1 }, { unique: true });

// 5. orders
const orderSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    orderNumber: { type: String, required: true, unique: true, uppercase: true, index: true },
    userRef: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    userId: { type: String, default: null, index: true },
    customerName: { type: String, required: true, trim: true },
    customerEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
    customerPhone: { type: String, required: true, trim: true },
    shippingAddress: { type: addressSubSchema, required: true },
    billingAddress: { type: addressSubSchema, required: true },
    items: { type: [Schema.Types.Mixed], required: true },
    comboDetails: { type: [Schema.Types.Mixed], default: [] },
    subtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    couponCode: { type: String, default: null },
    deliveryCharge: { type: Number, required: true, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ['Cash on Delivery', 'bKash', 'Nagad', 'Card'], required: true },
    paymentStatus: {
      type: String,
      enum: ['Unpaid', 'Pending Verification', 'Paid', 'Failed', 'Refunded'],
      default: 'Unpaid',
      index: true,
    },
    paymentReference: { type: String },
    paymentVerifiedBy: { type: String },
    paymentVerifiedAt: { type: String },
    paymentRejectionReason: { type: String },
    paymentHistory: { type: [Schema.Types.Mixed], default: [] },
    deliveryConfirmTokenHash: { type: String },
    deliveryConfirmTokenExpiresAt: { type: String },
    deliveryConfirmTokenUsedAt: { type: String },
    status: {
      type: String,
      enum: [
        'New',
        'Pending',
        'Confirmed',
        'Processing',
        'Packed',
        'Shipped',
        'Out for Delivery',
        'Delivered',
        'Cancelled',
        'Returned',
        'Refunded',
      ],
      default: 'New',
      index: true,
    },
    deliveryZone: { type: String, enum: ['Inside Dhaka', 'Outside Dhaka'], required: true },
    courierName: { type: String, default: 'Steadfast Express' },
    trackingCode: { type: String, required: true, index: true },
    trackingUrl: { type: String },
    shippedAt: { type: String },
    deliveredAt: { type: String },
    estimatedDeliveryDate: { type: String },
    customerNote: { type: String, maxlength: 500 },
    internalNote: { type: String, maxlength: 1000 },
    inventoryDeducted: { type: Boolean, default: true },
    inventoryRestocked: { type: Boolean, default: false },
    sessionId: { type: String, index: true },
    firstTouchSource: { type: String, default: 'Direct Traffic' },
    lastTouchSource: { type: String, default: 'Direct Traffic' },
    utmCampaign: { type: String },
    idempotencyKey: { type: String, sparse: true, unique: true },
    statusHistory: { type: [Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, collection: 'orders' },
);
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ customerEmail: 1, createdAt: -1 });
orderSchema.index({ customerPhone: 1, createdAt: -1 });

// 6. payments
const paymentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    orderId: { type: String, required: true, index: true },
    orderRef: { type: Schema.Types.ObjectId, ref: 'Order', index: true },
    orderNumber: { type: String, required: true, index: true },
    idempotencyKey: { type: String, required: true, unique: true },
    provider: { type: String, enum: ['Cash on Delivery', 'bKash', 'Nagad', 'Card'], required: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'BDT' },
    status: {
      type: String,
      enum: ['Unpaid', 'Pending Verification', 'Paid', 'Failed', 'Refunded'],
      default: 'Pending Verification',
      index: true,
    },
    providerTransactionId: { type: String, sparse: true, index: true },
    verifiedOnServer: { type: Boolean, default: false },
    verifiedAt: { type: Date },
    verifiedBy: { type: String },
    auditNote: { type: String, maxlength: 500 },
  },
  { timestamps: true, collection: 'payments' },
);

// 7. coupons
const couponSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    type: { type: String, enum: ['percentage', 'fixed'], required: true },
    value: { type: Number, required: true, min: 0 },
    minOrderAmount: { type: Number, default: 0, min: 0 },
    maxDiscount: { type: Number, min: 0 },
    usageLimit: { type: Number, default: 1000, min: 0 },
    perCustomerLimit: { type: Number, default: 0, min: 0 },
    usedCount: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true, index: true },
    expiresAt: { type: String, required: true, index: true },
  },
  { timestamps: true, collection: 'coupons' },
);

// 8. reviews
const reviewSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    productRef: { type: Schema.Types.ObjectId, ref: 'Product', index: true },
    productId: { type: String, required: true, index: true },
    userRef: { type: Schema.Types.ObjectId, ref: 'User' },
    userId: { type: String, default: null },
    orderNumber: { type: String, uppercase: true, trim: true, index: true },
    customerName: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    comment: { type: String, required: true, trim: true, maxlength: 1500 },
    verifiedPurchase: { type: Boolean, default: false },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Approved', index: true },
    adminReply: { type: String, maxlength: 1000 },
  },
  { timestamps: true, collection: 'reviews' },
);
reviewSchema.index({ productId: 1, status: 1, createdAt: -1 });
reviewSchema.index(
  { productId: 1, orderNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { orderNumber: { $type: 'string', $gt: '' } },
  },
);

// 9. wishlists
const wishlistSchema = new Schema(
  {
    userRef: { type: Schema.Types.ObjectId, ref: 'User' },
    userId: { type: String, required: true, unique: true, index: true },
    productIds: { type: [String], default: [] },
  },
  { timestamps: true, collection: 'wishlists' },
);

// 10. addresses
const addressCollectionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    userRef: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    userId: { type: String, required: true, index: true },
    label: { type: String, default: 'Primary', maxlength: 40 },
    isDefault: { type: Boolean, default: false },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    district: { type: String, required: true, trim: true },
    area: { type: String, required: true, trim: true },
    streetAddress: { type: String, required: true, trim: true },
    postalCode: { type: String, trim: true },
  },
  { timestamps: true, collection: 'addresses' },
);

// 11. notifications (90-day TTL retention)
const notificationSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    channel: { type: String, enum: ['Email', 'SMS', 'System', 'Push'], default: 'Email' },
    category: { type: String, required: true, index: true },
    recipient: { type: String, required: true, index: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, enum: ['Logged', 'Dispatched', 'Failed'], default: 'Logged' },
    provider: { type: String },
    messageId: { type: String },
    error: { type: String },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 },
  },
  { collection: 'notifications' },
);

// 12. auditLogs (365-day TTL retention)
const auditLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    adminEmail: { type: String, required: true, index: true },
    adminRole: { type: String, required: true },
    action: { type: String, required: true, index: true },
    target: { type: String, required: true },
    requestId: { type: String },
    ip: { type: String },
    timestamp: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 365 },
  },
  { collection: 'auditLogs' },
);
auditLogSchema.index({ adminEmail: 1, timestamp: -1 });

// 13. carts (30-day TTL retention)
const cartSchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, index: true },
    email: { type: String, lowercase: true, trim: true },
    items: { type: [Schema.Types.Mixed], default: [] },
    converted: { type: Boolean, default: false, index: true },
    updatedAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 },
  },
  { collection: 'carts' },
);

// 14. inventoryTransactions
const inventoryTransactionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    productId: { type: String, required: true, index: true },
    productName: { type: String, required: true },
    variantId: { type: String, required: true, index: true },
    sku: { type: String, required: true, index: true },
    color: { type: String },
    size: { type: String },
    delta: { type: Number, required: true },
    previousStock: { type: Number, required: true, min: 0 },
    newStock: { type: Number, required: true, min: 0 },
    reason: { type: String, required: true },
    adjustmentReason: { type: String, index: true },
    actor: { type: String, required: true },
    adminId: { type: String, index: true },
    transactionType: {
      type: String,
      enum: [
        'Purchase Received',
        'Customer Sale',
        'Combo Sale',
        'Customer Return',
        'Order Cancellation',
        'Stock Adjustment',
        'Damaged Stock',
        'Supplier Return',
      ],
      index: true,
    },
    quantityAdded: { type: Number, min: 0 },
    quantityDeducted: { type: Number, min: 0 },
    relatedOrderId: { type: String, index: true },
    relatedPurchaseId: { type: String, index: true },
    relatedComboId: { type: String, index: true },
    wholesalerId: { type: String, index: true },
    unitCost: { type: Number, min: 0 },
    notes: { type: String, maxlength: 500 },
    idempotencyKey: { type: String, unique: true, sparse: true },
  },
  { timestamps: true, collection: 'inventoryTransactions' },
);
inventoryTransactionSchema.index({ productId: 1, variantId: 1, createdAt: -1 });
inventoryTransactionSchema.index({ transactionType: 1, createdAt: -1 });

// 15. campaigns
const campaignSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['Flash Sale', 'Discount Campaign', 'Free Shipping', 'Promo Banner'],
      required: true,
    },
    headline: { type: String, required: true },
    subtitle: { type: String, default: '' },
    badgeText: { type: String, default: '' },
    utmCampaign: { type: String, index: true },
    active: { type: Boolean, default: true, index: true },
    startsAt: { type: String, required: true },
    endsAt: { type: String, required: true },
  },
  { timestamps: true, collection: 'campaigns' },
);

// 16. storeSettings
const storeSettingsSchema = new Schema(
  {
    _key: { type: String, required: true, unique: true, default: 'singleton' },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, collection: 'storeSettings' },
);

// 16b. popups (Promotional Popups Management)
const popupCampaignSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 1000 },
    offerText: { type: String, default: '', maxlength: 160 },
    couponCode: { type: String, default: '', trim: true, maxlength: 40 },
    bannerImage: { type: String, default: '' },
    ctaText: { type: String, required: true, trim: true, maxlength: 60 },
    ctaUrl: { type: String, required: true, trim: true, maxlength: 500 },
    delaySeconds: { type: Number, default: 2, min: 0, max: 60 },
    frequency: {
      type: String,
      enum: ['once_per_session', 'once_per_visitor', 'every_24h', 'always'],
      default: 'once_per_session',
    },
    deviceTarget: {
      type: String,
      enum: ['both', 'desktop', 'mobile'],
      default: 'both',
    },
    startsAt: { type: String, default: null },
    endsAt: { type: String, default: null },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { collection: 'popups' },
);

// 17. deviceTokens
const deviceTokenSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    pushToken: { type: String, required: true, unique: true, index: true },
    platform: {
      type: String,
      enum: ['android', 'ios', 'flutter', 'react-native', 'web-hybrid'],
      required: true,
    },
    deviceName: { type: String },
    appVersion: { type: String },
    userId: { type: String, default: null, index: true },
    email: { type: String, lowercase: true },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: 'deviceTokens' },
);

// 18. sessions (auto-purged at expiresAt via MongoDB TTL index)
const sessionSchema = new Schema(
  {
    sid: { type: String, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    subjectId: { type: String, required: true, index: true },
    email: { type: String, required: true, lowercase: true },
    kind: { type: String, enum: ['customer', 'admin'], required: true },
    role: { type: String },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true, collection: 'sessions' },
);

// 19. mobileApiKeys
const mobileApiKeySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    platform: {
      type: String,
      enum: ['android', 'ios', 'flutter', 'react-native', 'web-hybrid'],
      required: true,
    },
    keyPrefix: { type: String, required: true },
    keyHash: { type: String, required: true, unique: true, index: true },
    active: { type: Boolean, default: true, index: true },
    lastUsedAt: { type: String },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, collection: 'mobileApiKeys' },
);

// Operational support collections (for complete zero-loss persistence in MongoDB)
const adminUserSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    role: {
      type: String,
      enum: [
        'Super Admin',
        'Admin',
        'Product Manager',
        'Order Manager',
        'Marketing Manager',
        'Customer Support',
      ],
      required: true,
      index: true,
    },
    passwordHash: { type: String, default: '' },
    active: { type: Boolean, default: true, index: true },
    lastLoginAt: { type: String },
  },
  { timestamps: true, collection: 'adminUsers' },
);

const trafficEventSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    sessionId: { type: String, required: true, index: true },
    visitorId: { type: String, required: true, index: true },
    source: { type: String, required: true, index: true },
    channelType: { type: String, required: true },
    utmSource: { type: String },
    utmMedium: { type: String },
    utmCampaign: { type: String, index: true },
    referrer: { type: String },
    landingPage: { type: String, default: '/' },
    timestamp: { type: String, required: true, index: true },
  },
  { collection: 'trafficEvents' },
);

const analyticsEventSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    sessionId: { type: String, required: true, index: true },
    visitorId: { type: String, required: true, index: true },
    userId: { type: String, default: null, index: true },
    type: { type: String, required: true, index: true },
    productId: { type: String, index: true },
    categoryId: { type: String, index: true },
    variantId: { type: String },
    color: { type: String },
    size: { type: String },
    quantity: { type: Number },
    value: { type: Number },
    firstTouchSource: { type: String, required: true },
    lastTouchSource: { type: String, required: true },
    utmCampaign: { type: String },
    timestamp: { type: String, required: true, index: true },
  },
  { collection: 'analyticsEvents' },
);

const newsletterSubscriberSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    subscribedAt: { type: String, required: true },
    source: { type: String, default: 'Homepage' },
  },
  { collection: 'newsletterSubscribers' },
);

const loginHistorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    email: { type: String, required: true, lowercase: true, index: true },
    role: { type: String, required: true },
    success: { type: Boolean, required: true },
    timestamp: { type: String, required: true, index: true },
    userAgent: { type: String },
  },
  { collection: 'loginHistory' },
);

const systemMetaSchema = new Schema(
  {
    _key: { type: String, required: true, unique: true, default: 'singleton' },
    adminClaimed: { type: Boolean, default: false },
    seededAt: { type: String, default: () => new Date().toISOString() },
    migratedAt: { type: String },
  },
  { timestamps: true, collection: 'systemMeta' },
);

const passwordResetTokenSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true, collection: 'passwordResetTokens' },
);

const mediaAssetSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    publicId: { type: String, sparse: true, index: true },
    url: { type: String, required: true },
    secureUrl: { type: String, required: true },
    mime: { type: String, required: true },
    bytes: { type: Number, required: true, min: 0 },
    width: { type: Number },
    height: { type: Number },
    format: { type: String },
    folder: { type: String },
    storageProvider: { type: String, enum: ['cloudinary', 'local'], required: true },
    uploadedBy: { type: String, required: true },
    createdAt: { type: String, required: true },
  },
  { collection: 'mediaAssets' },
);

const comboItemSubSchema = new Schema(
  {
    productId: { type: String, required: true },
    variantId: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    productName: { type: String },
    variantLabel: { type: String },
    sku: { type: String },
  },
  { _id: false },
);

const comboSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, default: '', maxlength: 3000 },
    image: { type: String, default: '' },
    items: { type: [comboItemSubSchema], required: true },
    regularPrice: { type: Number, required: true, min: 0 },
    discountedPrice: { type: Number, required: true, min: 0 },
    discountPercentage: { type: Number, default: 0, min: 0, max: 100 },
    active: { type: Boolean, default: true, index: true },
    featured: { type: Boolean, default: false, index: true },
    startsAt: { type: String, default: null },
    endsAt: { type: String, default: null },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: 'combos' },
);

const wholesalerSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120, index: true },
    companyName: { type: String, required: true, trim: true, maxlength: 160, index: true },
    contactPerson: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 40, index: true },
    whatsappNumber: { type: String, trim: true, maxlength: 40 },
    facebookUrl: { type: String, trim: true, maxlength: 300 },
    email: { type: String, trim: true, lowercase: true, maxlength: 150 },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    paymentTerms: { type: String, trim: true, maxlength: 160 },
    notes: { type: String, trim: true, maxlength: 1000 },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: 'wholesalers' },
);

const purchaseItemSubSchema = new Schema(
  {
    productId: { type: String, required: true },
    variantId: { type: String, required: true },
    productName: { type: String, required: true },
    sku: { type: String, required: true },
    color: { type: String, required: true },
    size: { type: String, required: true },
    orderedQuantity: { type: Number, required: true, min: 1 },
    receivedQuantity: { type: Number, default: 0, min: 0 },
    unitCost: { type: Number, required: true, min: 0 },
    totalCost: { type: Number, required: true, min: 0 },
    note: { type: String, maxlength: 300 },
  },
  { _id: false },
);

const purchaseSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    purchaseNumber: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    invoiceNumber: { type: String, trim: true, maxlength: 80 },
    wholesalerId: { type: String, required: true, index: true },
    wholesalerName: { type: String, required: true, trim: true },
    purchaseDate: { type: String, required: true, index: true },
    expectedDeliveryDate: { type: String },
    items: { type: [purchaseItemSubSchema], required: true },
    additionalCost: { type: Number, default: 0, min: 0 },
    subtotal: { type: Number, required: true, min: 0 },
    totalCost: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['Draft', 'Pending', 'Partially Received', 'Received', 'Cancelled'],
      default: 'Draft',
      index: true,
    },
    invoiceAttachment: { type: String },
    notes: { type: String, maxlength: 1000 },
    receiveLogs: { type: [Schema.Types.Mixed], default: [] },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, collection: 'purchases' },
);
purchaseSchema.index({ wholesalerId: 1, purchaseDate: -1 });

const supplierPaymentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    wholesalerId: { type: String, required: true, index: true },
    purchaseId: { type: String, index: true },
    purchaseNumber: { type: String },
    amount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'Bank Transfer', 'bKash', 'Nagad', 'Cheque', 'Other'],
      required: true,
    },
    reference: { type: String, maxlength: 120 },
    paymentDate: { type: String, required: true, index: true },
    note: { type: String, maxlength: 400 },
    recordedBy: { type: String, required: true },
  },
  { timestamps: true, collection: 'supplierPayments' },
);

const purchaseLotSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    purchaseId: { type: String, required: true, index: true },
    purchaseNumber: { type: String, required: true },
    wholesalerId: { type: String, required: true, index: true },
    wholesalerName: { type: String, required: true },
    productId: { type: String, required: true, index: true },
    variantId: { type: String, required: true, index: true },
    sku: { type: String, required: true },
    unitCost: { type: Number, required: true, min: 0 },
    originalQuantity: { type: Number, required: true, min: 1 },
    remainingQuantity: { type: Number, required: true, min: 0 },
    soldQuantity: { type: Number, default: 0, min: 0 },
    returnedQuantity: { type: Number, default: 0, min: 0 },
    receivedAt: { type: String, required: true, index: true },
  },
  { collection: 'purchaseLots' },
);
purchaseLotSchema.index({ variantId: 1, remainingQuantity: 1, receivedAt: 1 });

const orderStatusHistorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    orderId: { type: String, required: true, index: true },
    orderNumber: { type: String, required: true, index: true },
    previousStatus: { type: String },
    status: { type: String, required: true },
    note: { type: String },
    adminEmail: { type: String },
    adminName: { type: String },
    adminRole: { type: String },
    courierName: { type: String },
    trackingCode: { type: String },
    trackingUrl: { type: String },
    timestamp: { type: String, required: true, index: true },
  },
  { collection: 'orderStatusHistory' },
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getOrCreateModel(name: string, schema: Schema): Model<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (mongoose.models[name] as Model<any> | undefined) || mongoose.model(name, schema);
}

export const UserModel = getOrCreateModel('User', userSchema);
export const ProductModel = getOrCreateModel('Product', productSchema);
export const CategoryModel = getOrCreateModel('Category', categorySchema);
export const SubcategoryModel = getOrCreateModel('Subcategory', subcategorySchema);
export const OrderModel = getOrCreateModel('Order', orderSchema);
export const PaymentModel = getOrCreateModel('Payment', paymentSchema);
export const CouponModel = getOrCreateModel('Coupon', couponSchema);
export const ReviewModel = getOrCreateModel('Review', reviewSchema);
export const WishlistModel = getOrCreateModel('Wishlist', wishlistSchema);
export const AddressModel = getOrCreateModel('Address', addressCollectionSchema);
export const NotificationModel = getOrCreateModel('Notification', notificationSchema);
export const AuditLogModel = getOrCreateModel('AuditLog', auditLogSchema);
export const CartModel = getOrCreateModel('Cart', cartSchema);
export const InventoryTransactionModel = getOrCreateModel(
  'InventoryTransaction',
  inventoryTransactionSchema,
);
export const CampaignModel = getOrCreateModel('Campaign', campaignSchema);
export const StoreSettingsModel = getOrCreateModel('StoreSettings', storeSettingsSchema);
export const PopupCampaignModel = getOrCreateModel('PopupCampaign', popupCampaignSchema);
export const DeviceTokenModel = getOrCreateModel('DeviceToken', deviceTokenSchema);
export const SessionModel = getOrCreateModel('Session', sessionSchema);
export const MobileApiKeyModel = getOrCreateModel('MobileApiKey', mobileApiKeySchema);

// Operational support & ERP models
export const AdminUserModel = getOrCreateModel('AdminUser', adminUserSchema);
export const TrafficEventModel = getOrCreateModel('TrafficEvent', trafficEventSchema);
export const AnalyticsEventModel = getOrCreateModel('AnalyticsEvent', analyticsEventSchema);
export const NewsletterSubscriberModel = getOrCreateModel(
  'NewsletterSubscriber',
  newsletterSubscriberSchema,
);
export const LoginHistoryModel = getOrCreateModel('LoginHistory', loginHistorySchema);
export const SystemMetaModel = getOrCreateModel('SystemMeta', systemMetaSchema);
export const PasswordResetTokenModel = getOrCreateModel(
  'PasswordResetToken',
  passwordResetTokenSchema,
);
export const MediaAssetModel = getOrCreateModel('MediaAsset', mediaAssetSchema);
export const ComboModel = getOrCreateModel('Combo', comboSchema);
export const WholesalerModel = getOrCreateModel('Wholesaler', wholesalerSchema);
export const PurchaseModel = getOrCreateModel('Purchase', purchaseSchema);
export const SupplierPaymentModel = getOrCreateModel('SupplierPayment', supplierPaymentSchema);
export const PurchaseLotModel = getOrCreateModel('PurchaseLot', purchaseLotSchema);
export const OrderStatusHistoryModel = getOrCreateModel('OrderStatusHistory', orderStatusHistorySchema);

export const ALL_MONGOOSE_MODELS = {
  users: UserModel,
  products: ProductModel,
  categories: CategoryModel,
  subcategories: SubcategoryModel,
  orders: OrderModel,
  payments: PaymentModel,
  coupons: CouponModel,
  reviews: ReviewModel,
  wishlists: WishlistModel,
  addresses: AddressModel,
  notifications: NotificationModel,
  auditLogs: AuditLogModel,
  carts: CartModel,
  inventoryTransactions: InventoryTransactionModel,
  campaigns: CampaignModel,
  storeSettings: StoreSettingsModel,
  popups: PopupCampaignModel,
  deviceTokens: DeviceTokenModel,
  sessions: SessionModel,
  mobileApiKeys: MobileApiKeyModel,
} as const;

export const EXTENDED_MONGOOSE_MODELS = {
  ...ALL_MONGOOSE_MODELS,
  adminUsers: AdminUserModel,
  trafficEvents: TrafficEventModel,
  analyticsEvents: AnalyticsEventModel,
  newsletterSubscribers: NewsletterSubscriberModel,
  loginHistory: LoginHistoryModel,
  systemMeta: SystemMetaModel,
  passwordResetTokens: PasswordResetTokenModel,
  mediaAssets: MediaAssetModel,
  combos: ComboModel,
  wholesalers: WholesalerModel,
  purchases: PurchaseModel,
  supplierPayments: SupplierPaymentModel,
  purchaseLots: PurchaseLotModel,
  orderStatusHistory: OrderStatusHistoryModel,
} as const;
