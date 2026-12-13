export type AdminRole =
  | 'Super Admin'
  | 'Admin'
  | 'Product Manager'
  | 'Order Manager'
  | 'Marketing Manager'
  | 'Customer Support';

export type AdminPermission =
  | 'analytics:read'
  | 'products:write'
  | 'combos:write'
  | 'categories:write'
  | 'orders:read'
  | 'orders:write'
  | 'payments:verify'
  | 'inventory:write'
  | 'wholesalers:read'
  | 'wholesalers:write'
  | 'customers:read'
  | 'customers:write'
  | 'marketing:write'
  | 'reviews:read'
  | 'reviews:write'
  | 'reports:export'
  | 'settings:write'
  | 'team:write';

export type OrderStatus =
  | 'New'
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Packed'
  | 'Shipped'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled'
  | 'Returned'
  | 'Refunded';

export type PaymentMethod =
  | 'Cash on Delivery'
  | 'bKash'
  | 'Nagad'
  | 'Card';

export type PaymentStatus = 'Unpaid' | 'Pending Verification' | 'Paid' | 'Failed' | 'Refunded';

export interface PaymentHistoryEntry {
  status: PaymentStatus;
  action: 'verified' | 'rejected' | 'refunded';
  verifiedBy: string;
  role: AdminRole;
  note?: string;
  reference?: string;
  timestamp: string;
}

export type TrafficPlatform =
  | 'Google Search'
  | 'Google Ads'
  | 'Facebook'
  | 'Facebook Ads'
  | 'Instagram'
  | 'Instagram Ads'
  | 'TikTok'
  | 'TikTok Ads'
  | 'Direct Traffic'
  | 'Referral Websites'
  | 'Other Sources';

export type TrafficChannelType = 'organic' | 'paid' | 'direct' | 'referral' | 'other';

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  parentId: string | null;
  subcategories: string[];
  displayOrder: number;
  featured: boolean;
  status?: 'Active' | 'Inactive';
  image?: string;
  bannerImage?: string;
}

export interface ProductVariant {
  id: string;
  color: string;
  colorHex: string;
  size: string;
  sku: string;
  stock: number;
  priceAdjustment: number;
  image?: string;
  available: boolean;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  sku: string;
  brand?: string;
  categoryId: string;
  subcategory: string;
  description: string;
  regularPrice: number;
  discountedPrice: number;
  images: string[];
  variants: ProductVariant[];
  specifications: Record<string, string>;
  sizeSelectionEnabled?: boolean;
  status?: 'Active' | 'Draft' | 'Archived';
  featured: boolean;
  newArrival: boolean;
  bestSeller: boolean;
  trending: boolean;
  specialOffer: boolean;
  ratingAverage: number;
  ratingCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ComboItem {
  productId: string;
  variantId: string;
  quantity: number;
  productName?: string;
  variantLabel?: string;
  sku?: string;
}

export interface Combo {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  items: ComboItem[];
  regularPrice: number;
  discountedPrice: number;
  discountPercentage: number;
  active: boolean;
  featured: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  availableQuantity?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  status: 'Active' | 'Suspended';
  group: 'Standard' | 'VIP' | 'Wholesale';
  wishlistProductIds: string[];
  addresses: ShippingAddress[];
  createdAt: string;
  lastLoginAt?: string;
}

export interface PublicCustomer {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: 'Active' | 'Suspended';
  group: 'Standard' | 'VIP' | 'Wholesale';
  wishlistProductIds: string[];
  addresses: ShippingAddress[];
  createdAt: string;
  lastLoginAt?: string;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  passwordHash: string;
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface PublicAdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  email: string;
  district: string;
  area: string;
  streetAddress: string;
  postalCode?: string;
}

export interface OrderItem {
  productId: string;
  productName: string;
  productSlug: string;
  variantId: string;
  sku: string;
  color: string;
  size: string;
  image: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  itemType?: 'product' | 'combo';
  comboId?: string;
  comboName?: string;
}

export interface OrderComboSummary {
  comboId: string;
  comboName: string;
  comboSlug: string;
  image?: string;
  quantity: number;
  regularPrice: number;
  discountedPrice: number;
  lineTotal: number;
  components: Array<{
    productId: string;
    productName: string;
    variantId: string;
    sku: string;
    color: string;
    size: string;
    unitQuantity: number;
    totalQuantity: number;
  }>;
}

export interface OrderStatusHistoryEntry {
  status: OrderStatus;
  timestamp: string;
  note?: string;
  adminEmail?: string;
  adminName?: string;
  adminRole?: AdminRole;
  courierName?: string;
  trackingCode?: string;
  trackingUrl?: string;
}

export interface OrderStatusHistoryRecord extends OrderStatusHistoryEntry {
  id: string;
  orderId: string;
  orderNumber: string;
  previousStatus?: OrderStatus;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: ShippingAddress;
  billingAddress: ShippingAddress;
  items: OrderItem[];
  comboDetails?: OrderComboSummary[];
  subtotal: number;
  discountAmount: number;
  couponCode: string | null;
  deliveryCharge: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference?: string;
  paymentVerifiedBy?: string;
  paymentVerifiedAt?: string;
  paymentRejectionReason?: string;
  paymentHistory?: PaymentHistoryEntry[];
  deliveryConfirmTokenHash?: string;
  deliveryConfirmTokenExpiresAt?: string;
  deliveryConfirmTokenUsedAt?: string;
  status: OrderStatus;
  deliveryZone: 'Inside Dhaka' | 'Outside Dhaka';
  courierName: string;
  trackingCode: string;
  trackingUrl?: string;
  shippedAt?: string;
  deliveredAt?: string;
  estimatedDeliveryDate?: string;
  customerNote?: string;
  internalNote?: string;
  inventoryDeducted?: boolean;
  inventoryRestocked?: boolean;
  sessionId: string;
  firstTouchSource: TrafficPlatform;
  lastTouchSource: TrafficPlatform;
  utmCampaign?: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
  statusHistory: OrderStatusHistoryEntry[];
}

export interface Review {
  id: string;
  productId: string;
  userId: string | null;
  orderNumber?: string;
  customerName: string;
  rating: number;
  title: string;
  comment: string;
  verifiedPurchase: boolean;
  status: 'Pending' | 'Approved' | 'Rejected';
  adminReply?: string;
  createdAt: string;
}

export const STOCK_REMOVAL_REASONS = [
  'Damaged Product',
  'Lost Inventory',
  'Internal Use',
  'Quality Control',
  'Supplier Return',
  'Stock Correction',
  'Manual Adjustment',
  'Other',
] as const;

export type StockRemovalReason = (typeof STOCK_REMOVAL_REASONS)[number];

export type InventoryTransactionType =
  | 'Purchase Received'
  | 'Customer Sale'
  | 'Combo Sale'
  | 'Customer Return'
  | 'Order Cancellation'
  | 'Stock Adjustment'
  | 'Damaged Stock'
  | 'Supplier Return';

export interface InventoryAdjustment {
  id: string;
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  color: string;
  size: string;
  delta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  adjustmentReason?: StockRemovalReason | string;
  actor: string;
  adminId?: string;
  createdAt: string;
  transactionType?: InventoryTransactionType;
  quantityAdded?: number;
  quantityDeducted?: number;
  relatedOrderId?: string;
  relatedPurchaseId?: string;
  relatedComboId?: string;
  wholesalerId?: string;
  unitCost?: number;
  notes?: string;
  idempotencyKey?: string;
}

export type InventoryTransaction = InventoryAdjustment;

export interface InventoryOverviewRow {
  productId: string;
  productName: string;
  productSlug?: string;
  variantId: string;
  sku: string;
  color: string;
  colorHex: string;
  size: string;
  totalPurchased: number;
  totalSold: number;
  returnedToStock: number;
  reservedStock: number;
  damagedStock: number;
  supplierReturnedStock: number;
  currentAvailableStock: number;
  purchaseCost: number;
  sellingPrice: number;
  stockValue: number;
  potentialRevenue: number;
  status: 'In Stock' | 'Low Stock' | 'Out of Stock';
}

export interface Wholesaler {
  id: string;
  name: string;
  companyName: string;
  contactPerson?: string;
  phone: string;
  whatsappNumber?: string;
  facebookUrl?: string;
  email?: string;
  address: string;
  paymentTerms?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PurchaseStatus =
  | 'Draft'
  | 'Pending'
  | 'Partially Received'
  | 'Received'
  | 'Cancelled';

export interface PurchaseItem {
  productId: string;
  variantId: string;
  productName: string;
  sku: string;
  color: string;
  size: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unitCost: number;
  totalCost: number;
  note?: string;
}

export interface PurchaseReceiveLog {
  id: string;
  receivedAt: string;
  receivedBy: string;
  note?: string;
  items: Array<{
    productId: string;
    variantId: string;
    sku: string;
    quantity: number;
    unitCost: number;
  }>;
}

export interface PurchaseOrder {
  id: string;
  purchaseNumber: string;
  invoiceNumber?: string;
  wholesalerId: string;
  wholesalerName: string;
  purchaseDate: string;
  expectedDeliveryDate?: string;
  items: PurchaseItem[];
  additionalCost: number;
  subtotal: number;
  totalCost: number;
  status: PurchaseStatus;
  invoiceAttachment?: string;
  notes?: string;
  receiveLogs?: PurchaseReceiveLog[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type SupplierPaymentMethod =
  | 'Cash'
  | 'Bank Transfer'
  | 'bKash'
  | 'Nagad'
  | 'Cheque'
  | 'Other';

export interface SupplierPayment {
  id: string;
  wholesalerId: string;
  purchaseId?: string;
  purchaseNumber?: string;
  amount: number;
  paymentMethod: SupplierPaymentMethod;
  reference?: string;
  paymentDate: string;
  note?: string;
  recordedBy: string;
  createdAt: string;
}

export interface PurchaseLot {
  id: string;
  purchaseId: string;
  purchaseNumber: string;
  wholesalerId: string;
  wholesalerName: string;
  productId: string;
  variantId: string;
  sku: string;
  unitCost: number;
  originalQuantity: number;
  remainingQuantity: number;
  soldQuantity: number;
  returnedQuantity: number;
  receivedAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  type: 'percentage' | 'fixed';
  value: number;
  minOrderAmount: number;
  maxDiscount?: number;
  usageLimit: number;
  perCustomerLimit?: number;
  usedCount: number;
  active: boolean;
  expiresAt: string;
}

export interface TrafficEvent {
  id: string;
  sessionId: string;
  visitorId: string;
  source: TrafficPlatform;
  channelType: TrafficChannelType;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  referrer?: string;
  landingPage: string;
  timestamp: string;
}

export type AnalyticsEventType =
  | 'page_view'
  | 'product_view'
  | 'color_select'
  | 'size_select'
  | 'wishlist_add'
  | 'wishlist_remove'
  | 'add_to_cart'
  | 'remove_from_cart'
  | 'checkout_start'
  | 'purchase';

export interface AnalyticsEvent {
  id: string;
  sessionId: string;
  visitorId: string;
  userId?: string | null;
  type: AnalyticsEventType;
  productId?: string;
  categoryId?: string;
  variantId?: string;
  color?: string;
  size?: string;
  quantity?: number;
  value?: number;
  firstTouchSource: TrafficPlatform;
  lastTouchSource: TrafficPlatform;
  utmCampaign?: string;
  timestamp: string;
}

export interface Campaign {
  id: string;
  name: string;
  type: 'Flash Sale' | 'Discount Campaign' | 'Free Shipping' | 'Promo Banner';
  headline: string;
  subtitle: string;
  badgeText: string;
  utmCampaign: string;
  active: boolean;
  startsAt: string;
  endsAt: string;
}

export interface NotificationRecord {
  id: string;
  channel: 'Email' | 'SMS' | 'System';
  category:
    | 'Order Confirmation'
    | 'Payment'
    | 'Shipping'
    | 'Delivery'
    | 'Low Stock'
    | 'Abandoned Cart'
    | 'Account'
    | 'Password Reset'
    | 'Admin Alert'
    | 'Promotional';
  recipient: string;
  subject: string;
  message: string;
  status: 'Logged' | 'Dispatched' | 'Failed';
  provider?: 'resend' | 'system';
  messageId?: string;
  error?: string;
  createdAt: string;
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  subscribedAt: string;
  source: string;
}

export interface AdminActivityLog {
  id: string;
  adminEmail: string;
  adminRole: AdminRole;
  action: string;
  target: string;
  ip?: string;
  timestamp: string;
}

export interface LoginHistoryEntry {
  id: string;
  email: string;
  role: string;
  success: boolean;
  timestamp: string;
  userAgent?: string;
}

export interface CartSnapshot {
  sessionId: string;
  email?: string;
  items: Array<{
    productId: string;
    productName: string;
    variantId: string;
    color: string;
    size: string;
    quantity: number;
    unitPrice: number;
    itemType?: 'product' | 'combo';
    comboId?: string;
  }>;
  updatedAt: string;
  converted: boolean;
}

export type MobileAppPlatform = 'android' | 'ios' | 'flutter' | 'react-native' | 'web-hybrid';

export interface MobileAppConfig {
  enabled: boolean;
  requireApiKey: boolean;
  androidPackageName: string;
  androidSha256Fingerprint: string;
  iosBundleId: string;
  iosTeamId: string;
  deepLinkScheme: string;
  androidStoreUrl: string;
  iosStoreUrl: string;
  minSupportedVersion: string;
  latestVersion: string;
  forceUpdate: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

export interface MobileAppClientKey {
  id: string;
  name: string;
  platform: MobileAppPlatform;
  keyPrefix: string;
  keyHash: string;
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
  createdBy: string;
}

export interface PublicMobileAppClientKey {
  id: string;
  name: string;
  platform: MobileAppPlatform;
  keyPrefix: string;
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
  createdBy: string;
}

export interface MobileDeviceRegistration {
  id: string;
  pushToken: string;
  platform: MobileAppPlatform;
  deviceName?: string;
  appVersion?: string;
  userId: string | null;
  email?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContactSocialLink {
  platform: string;
  label?: string;
  url: string;
}

export interface StoreContactInfo {
  businessName: string;
  phone: string;
  whatsappNumber: string;
  email: string;
  address: string;
  facebookUrl: string;
  instagramUrl: string;
  tiktokUrl?: string;
  youtubeUrl?: string;
  otherSocialLinks?: ContactSocialLink[];
  customerSupportInfo: string;
  openingHours: string;
}

export interface AnnouncementBanner {
  id: string;
  version: number;
  enabled: boolean;
  text: string;
  promoMessage?: string;
  promoCode?: string;
  insideDhakaCharge?: number;
  outsideDhakaCharge?: number;
  freeShippingThreshold?: number;
  backgroundColor: string;
  textColor: string;
  startsAt?: string | null;
  endsAt?: string | null;
  status: 'draft' | 'published';
  publishedAt?: string;
  updatedAt: string;
}

export type PopupFrequency = 'once_per_session' | 'once_per_visitor' | 'every_24h' | 'always';
export type PopupDeviceTarget = 'both' | 'desktop' | 'mobile';

export interface PopupCampaign {
  id: string;
  name: string;
  title: string;
  description: string;
  offerText?: string;
  couponCode?: string;
  bannerImage?: string;
  ctaText: string;
  ctaUrl: string;
  delaySeconds: number;
  frequency: PopupFrequency;
  deviceTarget: PopupDeviceTarget;
  startsAt?: string | null;
  endsAt?: string | null;
  status: 'draft' | 'published';
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettings {
  brandName: string;
  tagline: string;
  storeEmail: string;
  storePhone: string;
  storeAddress: string;
  storeHours: string;
  currencySymbol: string;
  currencyCode: string;
  insideDhakaCharge: number;
  outsideDhakaCharge: number;
  freeShippingThreshold: number;
  lowStockThreshold: number;
  announcementBar: string;
  announcementConfig?: AnnouncementBanner;
  contact?: StoreContactInfo;
  popupGlobalEnabled?: boolean;
  enabledPayments: Record<PaymentMethod, boolean>;
  analyticsConfig: {
    ga4MeasurementId: string;
    metaPixelId: string;
    tiktokPixelId: string;
    gscVerificationCode: string;
  };
  seoDefaults: {
    metaTitle: string;
    metaDescription: string;
  };
  courierPartners: string[];
  mobileApp?: MobileAppConfig;
}

export interface IntegrationStatus {
  databaseEngine: 'mongodb' | 'local-file';
  authProvider: 'mongodb';
  cloudinaryConfigured: boolean;
  cloudinaryCloudName: string;
  sessionSecretConfigured: boolean;
  mongodbConfigured: boolean;
  mongodbConnected: boolean;
  bkashConfigured: boolean;
  nagadConfigured: boolean;
  resendConfigured: boolean;
  resendFromEmail: string;
  smsConfigured: boolean;
  ga4Configured: boolean;
  metaPixelConfigured: boolean;
  tiktokPixelConfigured: boolean;
  adminEnvPasscodeSet: boolean;
  adminEnvCredentialsSet?: boolean;
  mobileApiEnabled?: boolean;
  mobileApiKeysCount?: number;
  mobileDevicesCount?: number;
  mobileAllowedOriginsConfigured?: boolean;
}

export interface DatabaseDocument {
  categories: Category[];
  products: Product[];
  combos?: Combo[];
  users: CustomerUser[];
  adminUsers: AdminUser[];
  orders: Order[];
  orderStatusHistory?: OrderStatusHistoryRecord[];
  reviews: Review[];
  inventoryAdjustments: InventoryAdjustment[];
  wholesalers?: Wholesaler[];
  purchases?: PurchaseOrder[];
  supplierPayments?: SupplierPayment[];
  purchaseLots?: PurchaseLot[];
  coupons: Coupon[];
  trafficEvents: TrafficEvent[];
  analyticsEvents: AnalyticsEvent[];
  campaigns: Campaign[];
  popups?: PopupCampaign[];
  notifications: NotificationRecord[];
  newsletterSubscribers: NewsletterSubscriber[];
  adminActivityLogs: AdminActivityLog[];
  loginHistory: LoginHistoryEntry[];
  carts: CartSnapshot[];
  mobileApiKeys: MobileAppClientKey[];
  mobileDevices: MobileDeviceRegistration[];
  settings: StoreSettings;
  meta: {
    adminClaimed: boolean;
    seededAt: string;
  };
}
