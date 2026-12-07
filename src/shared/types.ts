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
  | 'categories:write'
  | 'orders:read'
  | 'orders:write'
  | 'payments:verify'
  | 'inventory:write'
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
  | 'Shipped'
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
  sessionId: string;
  firstTouchSource: TrafficPlatform;
  lastTouchSource: TrafficPlatform;
  utmCampaign?: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
  statusHistory: Array<{ status: OrderStatus; timestamp: string; note?: string }>;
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
  actor: string;
  createdAt: string;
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
  firebaseConfigured: boolean;
  firebaseProjectId: string;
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
  users: CustomerUser[];
  adminUsers: AdminUser[];
  orders: Order[];
  reviews: Review[];
  inventoryAdjustments: InventoryAdjustment[];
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
