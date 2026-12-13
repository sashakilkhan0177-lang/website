/**
 * Centralized Zod Request Validators (`server/validators/index.ts`)
 */
import { z } from 'zod';
import type { OrderStatus } from '../../src/shared/types';

export const addressSchema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().min(6).max(30),
  email: z.string().email().max(150),
  district: z.string().min(2).max(80),
  area: z.string().min(2).max(120),
  streetAddress: z.string().min(4).max(250),
  postalCode: z.string().max(20).optional(),
});

export const trackVisitSchema = z.object({
  sessionId: z.string().min(4).max(120),
  visitorId: z.string().min(4).max(120),
  utmSource: z.string().max(120).optional(),
  utmMedium: z.string().max(120).optional(),
  utmCampaign: z.string().max(120).optional(),
  referrer: z.string().max(500).optional(),
  landingPage: z.string().max(300).default('/'),
});

export const trackEventSchema = z.object({
  sessionId: z.string().min(4).max(120),
  visitorId: z.string().min(4).max(120),
  type: z.enum([
    'page_view',
    'product_view',
    'color_select',
    'size_select',
    'wishlist_add',
    'wishlist_remove',
    'add_to_cart',
    'remove_from_cart',
    'checkout_start',
    'purchase',
  ]),
  productId: z.string().max(80).optional(),
  categoryId: z.string().max(80).optional(),
  variantId: z.string().max(80).optional(),
  color: z.string().max(80).optional(),
  size: z.string().max(40).optional(),
  quantity: z.number().int().min(1).max(99).optional(),
  value: z.number().min(0).max(10_000_000).optional(),
  firstTouchSource: z.string().max(60).optional(),
  lastTouchSource: z.string().max(60).optional(),
  utmCampaign: z.string().max(120).optional(),
  cartItems: z
    .array(
      z.object({
        productId: z.string(),
        productName: z.string(),
        variantId: z.string(),
        color: z.string(),
        size: z.string(),
        quantity: z.number().int().min(1),
        unitPrice: z.number().min(0),
      }),
    )
    .optional(),
});

export const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(150),
  phone: z.string().min(6).max(30),
  password: z.string().min(6).max(120),
});

export const loginSchema = z.object({
  email: z.string().email().max(150),
  password: z.string().min(1).max(120),
});

export const resetPasswordSchema = z.object({
  email: z.string().email().max(150),
  token: z.string().min(32).max(128),
  newPassword: z.string().min(6).max(120),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(120),
  newPassword: z.string().min(6).max(120),
});

export const cartSyncSchema = z.object({
  sessionId: z.string().min(4).max(120),
  email: z.string().email().max(150).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(80),
        productName: z.string().min(1).max(160),
        variantId: z.string().min(1).max(80),
        color: z.string().min(1).max(60),
        size: z.string().min(1).max(40),
        quantity: z.number().int().min(1).max(99),
        unitPrice: z.number().min(0).max(10_000_000),
        itemType: z.enum(['product', 'combo']).optional(),
        comboId: z.string().max(80).optional(),
      }),
    )
    .max(50),
});

export const createOrderSchema = z
  .object({
    shippingAddress: addressSchema,
    billingAddress: addressSchema.optional(),
    items: z
      .array(
        z.object({
          productId: z.string(),
          variantId: z.string(),
          quantity: z.number().int().min(1).max(20),
        }),
      )
      .default([]),
    comboItems: z
      .array(
        z.object({
          comboId: z.string().min(1).max(80),
          quantity: z.number().int().min(1).max(20),
        }),
      )
      .optional()
      .default([]),
    couponCode: z.string().max(40).optional().nullable(),
    paymentMethod: z.enum(['Cash on Delivery', 'bKash', 'Nagad', 'Card']),
    paymentReference: z.string().max(120).optional(),
    customerNote: z.string().max(500).optional(),
    sessionId: z.string().max(120).optional(),
    visitorId: z.string().max(120).optional(),
    firstTouchSource: z.string().max(60).optional(),
    lastTouchSource: z.string().max(60).optional(),
    utmCampaign: z.string().max(120).optional(),
    idempotencyKey: z.string().min(8).max(80).optional(),
  })
  .refine((data) => (data.items?.length || 0) + (data.comboItems?.length || 0) >= 1, {
    message: 'At least one product or combo item is required.',
  });

export const reviewSchema = z.object({
  customerName: z.string().min(2).max(80),
  customerEmail: z.string().email().max(150).optional(),
  rating: z.number().int().min(1).max(5),
  title: z.string().min(2).max(120),
  comment: z.string().min(6).max(1000),
  orderNumber: z.string().max(40).optional(),
  confirmToken: z.string().max(160).optional(),
});

export const confirmDeliverySchema = z.object({
  confirmToken: z.string().min(16).max(200).optional(),
});

export const verifyPaymentSchema = z.object({
  action: z.enum(['verify', 'reject']),
  note: z.string().max(300).optional(),
  verifiedReference: z.string().max(120).optional(),
});

export const couponUpsertSchema = z.object({
  code: z.string().trim().min(3).max(32),
  type: z.enum(['percentage', 'fixed']),
  value: z.number().positive(),
  minOrderAmount: z.number().min(0).default(0),
  maxDiscount: z.number().min(0).optional().nullable(),
  usageLimit: z.number().int().min(0).default(100),
  perCustomerLimit: z.number().int().min(0).optional().default(0),
  active: z.boolean().optional().default(true),
  expiresAt: z.string().min(4).max(60),
});

export const claimAdminSchema = z.object({
  email: z.string().email().max(150),
  password: z.string().min(8).max(120),
  name: z.string().min(2).max(100).optional(),
});

export const variantSchema = z.object({
  id: z.string().optional(),
  color: z.string().min(1).max(60),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{3,8}$/),
  size: z.string().min(1).max(30),
  sku: z.string().min(2).max(60),
  stock: z.number().int().min(0).max(100_000),
  priceAdjustment: z.number().min(-100_000).max(100_000).default(0),
  image: z.string().optional(),
  available: z.boolean().default(true),
});

export const productUpsertSchema = z.object({
  name: z.string().min(2).max(160),
  slug: z.string().min(2).max(180).optional(),
  sku: z.string().min(2).max(60),
  brand: z.string().max(100).default('Brelvano'),
  categoryId: z.string().min(2),
  subcategory: z.string().max(80).default('General'),
  description: z.string().min(4).max(3000),
  regularPrice: z.number().min(1),
  discountedPrice: z.number().min(1),
  images: z.array(z.string()).default([]),
  variants: z.array(variantSchema).min(1),
  specifications: z.record(z.string(), z.string()).default({}),
  sizeSelectionEnabled: z.boolean().default(true),
  status: z.enum(['Active', 'Draft', 'Archived']).default('Active'),
  featured: z.boolean().default(false),
  newArrival: z.boolean().default(false),
  bestSeller: z.boolean().default(false),
  trending: z.boolean().default(false),
  specialOffer: z.boolean().default(false),
});

export const adminTeamMemberSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(150),
  role: z.enum([
    'Super Admin',
    'Admin',
    'Product Manager',
    'Order Manager',
    'Marketing Manager',
    'Customer Support',
  ]),
  password: z.string().min(8).max(120),
});

export const contactInfoSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(5).max(40),
  whatsappNumber: z.string().trim().max(40).default(''),
  email: z.string().trim().email().max(150),
  address: z.string().trim().min(4).max(300),
  facebookUrl: z.string().trim().max(300).default(''),
  instagramUrl: z.string().trim().max(300).default(''),
  tiktokUrl: z.string().trim().max(300).optional().default(''),
  youtubeUrl: z.string().trim().max(300).optional().default(''),
  otherSocialLinks: z
    .array(
      z.object({
        platform: z.string().trim().min(1).max(40),
        label: z.string().trim().max(60).optional(),
        url: z.string().trim().min(1).max(300),
      }),
    )
    .max(8)
    .optional()
    .default([]),
  customerSupportInfo: z.string().trim().max(500).default(''),
  openingHours: z.string().trim().min(2).max(160),
});

export const announcementUpdateSchema = z.object({
  enabled: z.boolean(),
  text: z.string().trim().max(300).default(''),
  promoMessage: z.string().trim().max(240).optional().default(''),
  promoCode: z.string().trim().max(40).optional().default(''),
  insideDhakaCharge: z.number().min(0).max(100_000).optional(),
  outsideDhakaCharge: z.number().min(0).max(100_000).optional(),
  freeShippingThreshold: z.number().min(0).max(1_000_000).optional(),
  backgroundColor: z.string().trim().regex(/^#[0-9A-Fa-f]{3,6}$/).default('#141414'),
  textColor: z.string().trim().regex(/^#[0-9A-Fa-f]{3,6}$/).default('#C5A059'),
  startsAt: z.string().max(60).optional().nullable(),
  endsAt: z.string().max(60).optional().nullable(),
  status: z.enum(['draft', 'published']).default('published'),
  publishNewVersion: z.boolean().optional().default(false),
});

export const popupUpsertSchema = z.object({
  name: z.string().trim().min(2).max(140),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).default(''),
  offerText: z.string().trim().max(160).optional().default(''),
  couponCode: z.string().trim().max(40).optional().default(''),
  bannerImage: z.string().trim().max(500).optional().default(''),
  ctaText: z.string().trim().min(1).max(60).default('Shop Collection'),
  ctaUrl: z.string().trim().min(1).max(500).default('/shop'),
  delaySeconds: z.number().min(0).max(60).default(2),
  frequency: z.enum(['once_per_session', 'once_per_visitor', 'every_24h', 'always']).default('once_per_session'),
  deviceTarget: z.enum(['both', 'desktop', 'mobile']).default('both'),
  startsAt: z.string().max(60).optional().nullable(),
  endsAt: z.string().max(60).optional().nullable(),
  status: z.enum(['draft', 'published']).default('draft'),
});

export const ORDER_STATUS_VALUES: OrderStatus[] = [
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
];

export const orderAdminUpdateSchema = z.object({
  status: z.enum([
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
  ]),
  courierName: z.string().max(80).optional(),
  trackingCode: z.string().max(80).optional(),
  trackingUrl: z.string().max(500).optional(),
  estimatedDeliveryDate: z.string().max(60).optional().nullable(),
  internalNote: z.string().max(1000).optional(),
  note: z.string().max(400).optional(),
});

export const comboUpsertSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(3000).default(''),
  image: z.string().trim().max(500).optional().default(''),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(80),
        variantId: z.string().min(1).max(80),
        quantity: z.number().int().min(1).max(50),
      }),
    )
    .min(1)
    .max(25),
  discountedPrice: z.number().positive('Bundle offer price must be greater than zero.').max(10_000_000),
  active: z.boolean().optional().default(true),
  featured: z.boolean().optional().default(false),
  startsAt: z.string().max(60).optional().nullable(),
  endsAt: z.string().max(60).optional().nullable(),
});

export const wholesalerUpsertSchema = z.object({
  name: z.string().trim().min(2).max(120),
  companyName: z.string().trim().max(160).optional(),
  contactPerson: z.string().trim().max(100).optional(),
  phone: z.string().trim().min(6).max(30),
  whatsappNumber: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(150).optional().default(''),
  facebookUrl: z.string().trim().max(300).optional().default(''),
  address: z.string().trim().max(300).optional().default('Dhaka, Bangladesh'),
  paymentTerms: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  active: z.boolean().optional().default(true),
});

export const purchaseUpsertSchema = z.object({
  wholesalerId: z.string().min(2).max(80),
  invoiceNumber: z.string().trim().max(80).optional(),
  purchaseDate: z.string().max(60).optional(),
  expectedDeliveryDate: z.string().max(60).optional(),
  status: z.enum(['Draft', 'Pending']).optional(),
  additionalCost: z.number().min(0).max(10_000_000).optional().default(0),
  paidAmount: z.number().min(0).max(10_000_000).optional().default(0),
  paymentMethod: z
    .enum(['Cash', 'Bank Transfer', 'bKash', 'Nagad', 'Cheque', 'Other'])
    .optional(),
  paymentReference: z.string().trim().max(120).optional(),
  invoiceAttachment: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(80),
        variantId: z.string().min(1).max(80),
        orderedQuantity: z.number().int().min(1).max(100_000),
        unitCost: z.number().min(0).max(10_000_000),
        note: z.string().trim().max(240).optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const purchasePatchSchema = z.object({
  status: z.enum(['Draft', 'Pending', 'Cancelled']).optional(),
  additionalCost: z.number().min(0).max(10_000_000).optional(),
  invoiceNumber: z.string().trim().max(80).optional(),
  invoiceAttachment: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(80),
        variantId: z.string().min(1).max(80),
        orderedQuantity: z.number().int().min(1).max(100_000),
        unitCost: z.number().min(0).max(10_000_000),
        note: z.string().trim().max(240).optional(),
      }),
    )
    .min(1)
    .max(100)
    .optional(),
});

export const receivePurchaseSchema = z.object({
  items: z
    .array(
      z.object({
        variantId: z.string().min(1).max(80),
        quantity: z.number().int().min(0).max(100_000),
      }),
    )
    .optional(),
  note: z.string().trim().max(300).optional(),
});

export const supplierPaymentSchema = z.object({
  purchaseId: z.string().max(80).optional(),
  amount: z.number().positive().max(100_000_000),
  paymentMethod: z.enum(['Cash', 'Bank Transfer', 'bKash', 'Nagad', 'Cheque', 'Other']),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(300).optional(),
  paymentDate: z.string().max(60).optional(),
});

export const inventoryMovementSchema = z.object({
  productId: z.string().min(1).max(80),
  variantId: z.string().min(1).max(80),
  transactionType: z.enum(['Stock Adjustment', 'Damaged Stock', 'Supplier Return']),
  quantity: z.number().int().min(1).max(100_000),
  direction: z.enum(['add', 'deduct']).optional(),
  wholesalerId: z.string().max(80).optional(),
  reason: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(400).optional(),
});

export const stockReduceSchema = z
  .object({
    productId: z.string().min(1).max(80),
    variantId: z.string().min(1).max(80),
    quantity: z.number().int().min(1).max(100_000).optional(),
    removeAll: z.boolean().optional().default(false),
    reason: z.enum([
      'Damaged Product',
      'Lost Inventory',
      'Internal Use',
      'Quality Control',
      'Supplier Return',
      'Stock Correction',
      'Manual Adjustment',
      'Other',
    ]),
    notes: z.string().trim().max(500).optional().default(''),
    wholesalerId: z.string().max(80).optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    acknowledgeReservedConflict: z.boolean().optional().default(false),
  })
  .refine((data) => data.removeAll || (Number.isInteger(data.quantity) && (data.quantity || 0) >= 1), {
    message: 'Specify a positive integer quantity to remove or select Remove All Stock.',
  });

export const ALLOWED_REPORT_TYPES = new Set([
  'sales',
  'revenue',
  'orders',
  'customers',
  'products',
  'traffic',
  'campaigns',
  'conversion',
  'color-analytics',
  'size-analytics',
  'inventory',
]);
