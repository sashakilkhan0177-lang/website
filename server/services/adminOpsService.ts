/**
 * Admin Operations, Analytics, Marketing, Customers, Settings & Reports Service
 * (`server/services/adminOpsService.ts`)
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  applyCouponDiscount,
  buildDefaultAnnouncement,
  classifyTrafficSource,
  computeCustomerBehavior,
  computeOverviewMetrics,
  computeTrafficAnalytics,
  computeVariantAnalytics,
  generateCsvReport,
  generateExcelXmlReport,
  resolveDateWindow,
  sanitizeHexColor,
  sanitizeImageUrl,
  sanitizeSafeActionUrl,
} from '../../src/shared/commerce';
import type {
  AdminUser,
  AnalyticsEventType,
  AnnouncementBanner,
  PaymentMethod,
  PopupCampaign,
  StoreContactInfo,
  TrafficPlatform,
} from '../../src/shared/types';
import { getServerConfig } from '../../config/env';
import { db } from '../db';
import {
  deleteCloudinaryImage,
  isCloudinaryConfigured,
  sendTestResendEmail,
  uploadImageToCloudinary,
} from '../integrations';
import { getEffectiveMobileConfig, sanitizeMobileAppConfigPatch } from '../mobileApi';
import {
  adminUserRepository,
  analyticsRepository,
  auditLogRepository,
  campaignRepository,
  cartRepository,
  categoryRepository,
  couponRepository,
  loginHistoryRepository,
  mediaRepository,
  newsletterRepository,
  notificationRepository,
  orderRepository,
  popupRepository,
  productRepository,
  reviewRepository,
  storeSettingsRepository,
  userRepository,
} from '../repositories';
import { revokePersistedSessionsForSubject } from '../security';
import {
  detectImageType,
  HttpError,
  parseSafeIsoDate,
  toPublicAdmin,
  toPublicCustomer,
} from '../utils';
import { ALLOWED_REPORT_TYPES } from '../validators';

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const adminOpsService = {
  // Public Tracking Ingestion
  async recordVisit(data: {
    sessionId: string;
    visitorId: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    referrer?: string;
    landingPage?: string;
  }) {
    const classified = classifyTrafficSource(data.utmSource, data.utmMedium, data.referrer);
    await analyticsRepository.recordTraffic({
      id: `trf-${crypto.randomUUID().slice(0, 10)}`,
      sessionId: data.sessionId,
      visitorId: data.visitorId,
      source: classified.source,
      channelType: classified.channelType,
      utmSource: data.utmSource || undefined,
      utmMedium: data.utmMedium || undefined,
      utmCampaign: data.utmCampaign || undefined,
      referrer: data.referrer || undefined,
      landingPage: data.landingPage || '/',
      timestamp: new Date().toISOString(),
    });
    return { recorded: true, source: classified.source, channelType: classified.channelType };
  },

  async recordBehaviorEvent(
    d: {
      sessionId: string;
      visitorId: string;
      type: AnalyticsEventType;
      productId?: string;
      categoryId?: string;
      variantId?: string;
      color?: string;
      size?: string;
      quantity?: number;
      value?: number;
      firstTouchSource?: string;
      lastTouchSource?: string;
      utmCampaign?: string;
      cartItems?: Array<{
        productId: string;
        productName: string;
        variantId: string;
        color: string;
        size: string;
        quantity: number;
        unitPrice: number;
      }>;
    },
    customerSession?: { subjectId: string; email: string } | null,
  ) {
    const firstTouch = (d.firstTouchSource || 'Direct Traffic') as TrafficPlatform;
    const lastTouch = (d.lastTouchSource || firstTouch) as TrafficPlatform;
    const now = new Date().toISOString();

    await analyticsRepository.recordEvent({
      id: `ev-${crypto.randomUUID().slice(0, 10)}`,
      sessionId: d.sessionId,
      visitorId: d.visitorId,
      userId: customerSession?.subjectId || null,
      type: d.type,
      productId: d.productId,
      categoryId: d.categoryId,
      variantId: d.variantId,
      color: d.color,
      size: d.size,
      quantity: d.quantity,
      value: d.value,
      firstTouchSource: firstTouch,
      lastTouchSource: lastTouch,
      utmCampaign: d.utmCampaign,
      timestamp: now,
    });

    if (d.cartItems) {
      const existingCart = await cartRepository.findBySessionId(d.sessionId);
      if (existingCart || d.cartItems.length > 0) {
        await cartRepository.upsert({
          sessionId: d.sessionId,
          email: customerSession?.email || existingCart?.email,
          items: d.cartItems,
          updatedAt: now,
          converted: existingCart?.converted || false,
        });
      }
    }

    return { recorded: true };
  },

  // Coupons & Newsletter (Public)
  async validateCoupon(
    code: string,
    subtotal: number,
    customer?: { email?: string; userId?: string | null },
  ) {
    const coupon = await couponRepository.findByCode(code);
    let customerUsageCount: number | undefined;
    if (coupon?.perCustomerLimit && coupon.perCustomerLimit > 0 && (customer?.email || customer?.userId)) {
      customerUsageCount = await orderRepository.countCouponUsageByCustomer(
        coupon.code,
        customer.email || '',
        customer.userId || null,
      );
    }
    const result = applyCouponDiscount(subtotal, coupon || undefined, new Date().toISOString(), customerUsageCount);
    if (!result.valid) {
      throw new HttpError(400, result.reason || 'Invalid coupon.');
    }
    return { valid: true, code: coupon!.code, discount: result.discount };
  },

  async subscribeNewsletter(rawEmail: string, source?: string) {
    const email = rawEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, 'Please enter a valid email address.');
    }
    await newsletterRepository.subscribeIfNew({
      id: `sub-${crypto.randomUUID().slice(0, 8)}`,
      email,
      subscribedAt: new Date().toISOString(),
      source: String(source || 'Homepage').slice(0, 40),
    });
    return { ok: true, message: 'Welcome to the Brelvano Private List.' };
  },

  // Admin Analytics
  async getOverviewAnalytics(
    period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom',
    from?: string,
    to?: string,
  ) {
    const win = resolveDateWindow(period, Date.now(), from, to);
    const [trafficEvents, analyticsEvents, orders, userCount] = await Promise.all([
      analyticsRepository.findTrafficEvents(),
      analyticsRepository.findAnalyticsEvents(),
      orderRepository.findAll(),
      userRepository.count(),
    ]);
    const metrics = computeOverviewMetrics(trafficEvents, analyticsEvents, orders, userCount, win);
    return {
      metrics,
      recentOrders: orders.slice(0, 8),
      integrations: db.getIntegrationStatus(),
    };
  },

  async getTrafficAnalytics(
    period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom',
    attribution: 'first_touch' | 'last_touch',
    from?: string,
    to?: string,
  ) {
    const win = resolveDateWindow(period, Date.now(), from, to);
    const [trafficEvents, analyticsEvents, orders, settings] = await Promise.all([
      analyticsRepository.findTrafficEvents(new Date(win.fromMs).toISOString(), new Date(win.toMs).toISOString()),
      analyticsRepository.findAnalyticsEvents(new Date(win.fromMs).toISOString(), new Date(win.toMs).toISOString()),
      orderRepository.findAll(),
      storeSettingsRepository.get(),
    ]);
    const inWin = (iso: string) => {
      const ms = new Date(iso).getTime();
      return ms >= win.fromMs && ms <= win.toMs;
    };
    const report = computeTrafficAnalytics(
      trafficEvents.filter((t) => inWin(t.timestamp)),
      analyticsEvents.filter((e) => inWin(e.timestamp)),
      orders.filter((o) => inWin(o.createdAt)),
      attribution,
    );
    return {
      ...report,
      attribution,
      integrations: db.getIntegrationStatus(),
      analyticsConfig: settings.analyticsConfig,
    };
  },

  async getBehaviorAnalytics(params: {
    period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
    from?: string;
    to?: string;
    categoryId: string;
    source: string;
    segment: string;
  }) {
    const win = resolveDateWindow(params.period, Date.now(), params.from, params.to);
    const inWin = (iso: string) => {
      const ms = new Date(iso).getTime();
      return ms >= win.fromMs && ms <= win.toMs;
    };

    const [allProducts, categories, rawEvents, rawOrders, users] = await Promise.all([
      productRepository.findAll(),
      categoryRepository.findAll(),
      analyticsRepository.findAnalyticsEvents(),
      orderRepository.findAll(),
      userRepository.findAll(),
    ]);

    let products = allProducts;
    if (params.categoryId !== 'all') {
      products = products.filter((p) => p.categoryId === params.categoryId);
    }
    let events = rawEvents.filter((e) => inWin(e.timestamp));
    let orders = rawOrders.filter((o) => inWin(o.createdAt));

    if (params.source !== 'all') {
      events = events.filter((e) => e.lastTouchSource === params.source || e.firstTouchSource === params.source);
      orders = orders.filter((o) => o.lastTouchSource === params.source || o.firstTouchSource === params.source);
    }
    if (params.segment !== 'all') {
      const segUserIds = new Set(users.filter((u) => u.group === params.segment).map((u) => u.id));
      events = events.filter((e) => (e.userId ? segUserIds.has(e.userId) : params.segment === 'Guest'));
      orders = orders.filter((o) => (o.userId ? segUserIds.has(o.userId) : params.segment === 'Guest'));
    }

    return { behavior: computeCustomerBehavior(products, categories, events, orders) };
  },

  async getVariantAnalytics(params: {
    productId?: string;
    period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
    from?: string;
    to?: string;
  }) {
    const win = resolveDateWindow(params.period, Date.now(), params.from, params.to);
    const [products, rawEvents, rawOrders] = await Promise.all([
      productRepository.findAll(),
      analyticsRepository.findAnalyticsEvents(),
      orderRepository.findAll(),
    ]);
    const product =
      (params.productId ? products.find((p) => p.id === params.productId) : null) || products[0];
    if (!product) {
      return { product: null, analytics: null, products: [] };
    }
    const inWin = (iso: string) => {
      const ms = new Date(iso).getTime();
      return ms >= win.fromMs && ms <= win.toMs;
    };
    const analytics = computeVariantAnalytics(
      product,
      rawEvents.filter((e) => inWin(e.timestamp)),
      rawOrders.filter((o) => inWin(o.createdAt)),
    );
    return {
      product: { id: product.id, name: product.name, sku: product.sku },
      products: products.map((p) => ({ id: p.id, name: p.name, sku: p.sku })),
      analytics,
    };
  },

  // Admin Customers
  async listAdminCustomers() {
    const [users, orders] = await Promise.all([
      userRepository.findAll(),
      orderRepository.findAll(),
    ]);
    const customers = users.map((u) => {
      const custOrders = orders.filter(
        (o) => o.userId === u.id || o.customerEmail.toLowerCase() === u.email.toLowerCase(),
      );
      const totalSpent = custOrders
        .filter((o) => o.status !== 'Cancelled' && o.status !== 'Refunded' && o.status !== 'Returned')
        .reduce((s, o) => s + o.totalAmount, 0);
      return {
        ...toPublicCustomer(u),
        orderCount: custOrders.length,
        totalSpent,
        orders: custOrders.map((o) => ({
          orderNumber: o.orderNumber,
          status: o.status,
          totalAmount: o.totalAmount,
          createdAt: o.createdAt,
        })),
      };
    });
    return { customers };
  },

  async updateAdminCustomer(
    id: string,
    body: { status?: string; group?: string },
    admin: AdminUser,
  ) {
    const user = await userRepository.findById(id);
    if (!user) throw new HttpError(404, 'Customer not found.');

    const patch: Partial<typeof user> = {};
    if (body.status === 'Active' || body.status === 'Suspended') {
      patch.status = body.status;
      if (body.status === 'Suspended') {
        await revokePersistedSessionsForSubject(user.id, 'customer');
      }
    }
    if (body.group === 'Standard' || body.group === 'VIP' || body.group === 'Wholesale') {
      patch.group = body.group;
    }

    const updated = (await userRepository.updateById(id, patch)) || user;
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'CUSTOMER_UPDATED',
      target: `${updated.email} (${updated.group}/${updated.status})`,
      timestamp: new Date().toISOString(),
    });
    return { customer: toPublicCustomer(updated) };
  },

  // Admin Marketing
  async getMarketingSummary() {
    const [coupons, campaigns, subscribers, abandonedCarts, notifications] = await Promise.all([
      couponRepository.findAll(),
      campaignRepository.findAll(),
      newsletterRepository.findAll(),
      cartRepository.findAbandoned(),
      notificationRepository.findRecent({ limit: 50 }),
    ]);
    return { coupons, campaigns, subscribers, abandonedCarts, notifications };
  },

  async createCoupon(body: Record<string, unknown>, admin: AdminUser) {
    const code = String(body.code || '').trim().toUpperCase().slice(0, 32);
    const type = body.type === 'fixed' ? 'fixed' : 'percentage';
    const value = Number(body.value || 0);
    if (
      code.length < 3 ||
      !/^[A-Z0-9_-]+$/.test(code) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      (type === 'percentage' && value > 100)
    ) {
      throw new HttpError(
        400,
        'Provide a valid alphanumeric coupon code (3-32 chars) and positive value (<=100% for percentage).',
      );
    }
    const existing = await couponRepository.findByCode(code);
    if (existing) {
      throw new HttpError(409, `Coupon code "${code}" already exists.`, 'DUPLICATE_COUPON');
    }
    const expiresAt = parseSafeIsoDate(body.expiresAt, '2027-12-31T23:59:59.000Z');
    if (!expiresAt) throw new HttpError(400, 'Invalid coupon expiration date.');

    const coupon = await couponRepository.create({
      id: `cpn-${crypto.randomUUID().slice(0, 8)}`,
      code,
      type,
      value,
      minOrderAmount: Math.max(0, Number(body.minOrderAmount || 0)),
      maxDiscount: body.maxDiscount ? Math.max(0, Number(body.maxDiscount)) : undefined,
      usageLimit: Math.max(0, Math.floor(Number(body.usageLimit ?? 100))),
      perCustomerLimit: body.perCustomerLimit ? Math.max(0, Math.floor(Number(body.perCustomerLimit))) : 0,
      usedCount: 0,
      active: typeof body.active === 'boolean' ? body.active : true,
      expiresAt,
    });
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'COUPON_CREATED',
      target: coupon.code,
      timestamp: new Date().toISOString(),
    });
    return { coupon };
  },

  async updateCoupon(id: string, body: Record<string, unknown>, admin: AdminUser) {
    const existing = await couponRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Coupon not found.');

    const code = String(body.code ?? existing.code).trim().toUpperCase().slice(0, 32);
    const type =
      body.type === 'fixed' || body.type === 'percentage' ? body.type : existing.type;
    const value = body.value !== undefined ? Number(body.value) : existing.value;

    if (
      code.length < 3 ||
      !/^[A-Z0-9_-]+$/.test(code) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      (type === 'percentage' && value > 100)
    ) {
      throw new HttpError(
        400,
        'Provide a valid alphanumeric coupon code (3-32 chars) and positive value (<=100% for percentage).',
      );
    }

    if (code !== existing.code) {
      const collision = await couponRepository.findByCode(code);
      if (collision && collision.id !== existing.id) {
        throw new HttpError(409, `Coupon code "${code}" already exists.`, 'DUPLICATE_COUPON');
      }
    }

    const expiresAt =
      body.expiresAt !== undefined
        ? parseSafeIsoDate(body.expiresAt, '')
        : existing.expiresAt;
    if (!expiresAt) throw new HttpError(400, 'Invalid coupon expiration date.');

    const minOrderAmount =
      body.minOrderAmount !== undefined
        ? Math.max(0, Number(body.minOrderAmount))
        : existing.minOrderAmount;
    if (!Number.isFinite(minOrderAmount)) {
      throw new HttpError(400, 'Minimum order amount must be non-negative.');
    }

    const usageLimit =
      body.usageLimit !== undefined
        ? Math.max(0, Math.floor(Number(body.usageLimit)))
        : existing.usageLimit;
    const perCustomerLimit =
      body.perCustomerLimit !== undefined
        ? Math.max(0, Math.floor(Number(body.perCustomerLimit)))
        : existing.perCustomerLimit || 0;
    const maxDiscount =
      body.maxDiscount === null || body.maxDiscount === ''
        ? undefined
        : body.maxDiscount !== undefined
          ? Math.max(0, Number(body.maxDiscount))
          : existing.maxDiscount;

    const updated = (await couponRepository.updateById(id, {
      code,
      type,
      value,
      minOrderAmount,
      maxDiscount,
      usageLimit,
      perCustomerLimit,
      active: typeof body.active === 'boolean' ? body.active : existing.active,
      expiresAt,
    }))!;

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'COUPON_UPDATED',
      target: updated.code,
      timestamp: new Date().toISOString(),
    });
    return { coupon: updated };
  },

  async toggleCoupon(id: string, active?: boolean, admin?: AdminUser) {
    const existing = await couponRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Coupon not found.');
    const updated =
      typeof active === 'boolean'
        ? (await couponRepository.updateById(id, { active })) || existing
        : existing;
    if (admin) {
      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'COUPON_TOGGLED',
        target: `${updated.code} -> ${updated.active ? 'Active' : 'Inactive'}`,
        timestamp: new Date().toISOString(),
      });
    }
    return { coupon: updated };
  },

  async deleteCoupon(id: string, admin?: AdminUser) {
    const existing = await couponRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Coupon not found.');
    const ok = await couponRepository.deleteById(id);
    if (!ok) throw new HttpError(404, 'Coupon not found.');
    if (admin) {
      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'COUPON_DELETED',
        target: existing.code,
        timestamp: new Date().toISOString(),
      });
    }
    return { ok: true };
  },

  async createCampaign(body: Record<string, unknown>, admin: AdminUser) {
    const name = String(body.name || '').trim().slice(0, 120);
    const headline = String(body.headline || '').trim().slice(0, 200);
    if (!name || !headline) {
      throw new HttpError(400, 'Campaign name and headline are required.');
    }
    const endsAt = parseSafeIsoDate(body.endsAt, '2027-12-31T23:59:59.000Z');
    if (!endsAt) throw new HttpError(400, 'Invalid campaign end date.');

    const allowedCampaignTypes = [
      'Flash Sale',
      'Discount Campaign',
      'Free Shipping',
      'Promo Banner',
    ] as const;
    const campType = allowedCampaignTypes.includes(body.type as (typeof allowedCampaignTypes)[number])
      ? (body.type as (typeof allowedCampaignTypes)[number])
      : 'Promo Banner';

    const campaign = await campaignRepository.create({
      id: `cmp-${crypto.randomUUID().slice(0, 8)}`,
      name,
      type: campType,
      headline,
      subtitle: String(body.subtitle || '').slice(0, 240),
      badgeText: String(body.badgeText || 'Campaign').slice(0, 40),
      utmCampaign: String(body.utmCampaign || name.toLowerCase().replace(/\s+/g, '_')).slice(0, 80),
      active: true,
      startsAt: new Date().toISOString(),
      endsAt,
    });
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'CAMPAIGN_CREATED',
      target: campaign.name,
      timestamp: new Date().toISOString(),
    });
    return { campaign };
  },

  async recoverAbandonedCart(sessionId: string) {
    const cart = await cartRepository.findBySessionId(sessionId);
    if (!cart) throw new HttpError(404, 'Cart session not found.');
    await notificationRepository.record({
      id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
      channel: 'Email',
      category: 'Abandoned Cart',
      recipient: cart.email || `session:${cart.sessionId}`,
      subject: 'Your Brelvano selections are reserved',
      message: 'Complete your Brelvano checkout with code BRELVANO10 for 10% off.',
      status: 'Logged',
      createdAt: new Date().toISOString(),
    });
    return { ok: true };
  },

  // Admin Reviews List
  async listAdminReviews() {
    const [reviews, products] = await Promise.all([
      reviewRepository.findAll(),
      productRepository.findAll(),
    ]);
    const nameMap = new Map(products.map((p) => [p.id, p.name]));
    return {
      reviews: reviews.map((r) => ({
        ...r,
        productName: nameMap.get(r.productId) || 'Unknown Product',
      })),
    };
  },

  // Admin Settings, Email Test, Upload
  async getAdminSettings() {
    const [settings, team, activityLogs, loginHistory, emailLogs] = await Promise.all([
      storeSettingsRepository.get(),
      adminUserRepository.findAll(),
      auditLogRepository.findRecent(60),
      loginHistoryRepository.findRecent(40),
      notificationRepository.findRecent({ channel: 'Email', limit: 40 }),
    ]);
    return {
      settings,
      integrations: db.getIntegrationStatus(),
      team: team.map(toPublicAdmin),
      activityLogs,
      loginHistory,
      emailLogs,
    };
  },

  async updateAdminSettings(body: Record<string, unknown>, admin: AdminUser) {
    const current = await storeSettingsRepository.get();
    const s = structuredClone(current);

    if (typeof body.storeEmail === 'string') s.storeEmail = body.storeEmail.trim();
    if (typeof body.storePhone === 'string') s.storePhone = body.storePhone.trim();
    if (typeof body.storeAddress === 'string') s.storeAddress = body.storeAddress.trim();
    if (typeof body.storeHours === 'string') s.storeHours = body.storeHours.trim();
    if (typeof body.announcementBar === 'string') s.announcementBar = body.announcementBar.trim();
    if (typeof body.insideDhakaCharge === 'number' && body.insideDhakaCharge >= 0) {
      s.insideDhakaCharge = body.insideDhakaCharge;
    }
    if (typeof body.outsideDhakaCharge === 'number' && body.outsideDhakaCharge >= 0) {
      s.outsideDhakaCharge = body.outsideDhakaCharge;
    }
    if (typeof body.freeShippingThreshold === 'number' && body.freeShippingThreshold >= 0) {
      s.freeShippingThreshold = body.freeShippingThreshold;
    }
    if (typeof body.lowStockThreshold === 'number' && body.lowStockThreshold >= 0) {
      s.lowStockThreshold = body.lowStockThreshold;
    }
    if (body.enabledPayments && typeof body.enabledPayments === 'object') {
      const ep = body.enabledPayments as Record<string, unknown>;
      for (const k of Object.keys(s.enabledPayments) as PaymentMethod[]) {
        if (typeof ep[k] === 'boolean') s.enabledPayments[k] = ep[k] as boolean;
      }
    }
    if (body.analyticsConfig && typeof body.analyticsConfig === 'object') {
      const ac = body.analyticsConfig as Record<string, unknown>;
      s.analyticsConfig = {
        ga4MeasurementId: String(ac.ga4MeasurementId || '').trim(),
        metaPixelId: String(ac.metaPixelId || '').trim(),
        tiktokPixelId: String(ac.tiktokPixelId || '').trim(),
        gscVerificationCode: String(ac.gscVerificationCode || '').trim(),
      };
    }
    if (body.seoDefaults && typeof body.seoDefaults === 'object') {
      const sd = body.seoDefaults as Record<string, unknown>;
      s.seoDefaults = {
        metaTitle: String(sd.metaTitle || s.seoDefaults.metaTitle).trim(),
        metaDescription: String(sd.metaDescription || s.seoDefaults.metaDescription).trim(),
      };
    }
    if (body.mobileApp && typeof body.mobileApp === 'object') {
      s.mobileApp = sanitizeMobileAppConfigPatch(
        body.mobileApp as Record<string, unknown>,
        getEffectiveMobileConfig(s),
      );
    }

    const saved = await storeSettingsRepository.save(s);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'SETTINGS_UPDATED',
      target: 'Store, Shipping, Mobile & Pixel Settings',
      timestamp: new Date().toISOString(),
    });
    return { settings: saved, integrations: db.getIntegrationStatus() };
  },

  async getAdminCategories() {
    const [categories, products] = await Promise.all([
      categoryRepository.findAll(),
      productRepository.findAll(),
    ]);
    const countMap = new Map<string, number>();
    for (const prod of products) {
      countMap.set(prod.categoryId, (countMap.get(prod.categoryId) || 0) + 1);
    }
    return {
      categories: categories.map((cat) => ({
        ...cat,
        productCount: countMap.get(cat.id) || 0,
      })),
    };
  },

  async getAdminContact() {
    const settings = await storeSettingsRepository.get();
    const contact: StoreContactInfo = settings.contact || {
      businessName: settings.brandName || 'Brelvano',
      phone: settings.storePhone || '',
      whatsappNumber: settings.storePhone || '',
      email: settings.storeEmail || '',
      address: settings.storeAddress || '',
      facebookUrl: '',
      instagramUrl: '',
      tiktokUrl: '',
      youtubeUrl: '',
      otherSocialLinks: [],
      customerSupportInfo: '',
      openingHours: settings.storeHours || '',
    };
    return { contact };
  },

  async updateAdminContact(payload: StoreContactInfo, admin: AdminUser) {
    const cleanSocial = (raw?: string, label = 'Social URL'): string => {
      const trimmed = String(raw || '').trim();
      if (!trimmed) return '';
      const safe = sanitizeSafeActionUrl(trimmed);
      if (!safe) {
        throw new HttpError(400, `${label} must be a valid http(s) URL.`);
      }
      return safe;
    };

    const facebookUrl = cleanSocial(payload.facebookUrl, 'Facebook URL');
    const instagramUrl = cleanSocial(payload.instagramUrl, 'Instagram URL');
    const tiktokUrl = cleanSocial(payload.tiktokUrl, 'TikTok URL');
    const youtubeUrl = cleanSocial(payload.youtubeUrl, 'YouTube URL');
    const otherSocialLinks = (payload.otherSocialLinks || []).map((link) => {
      const safeUrl = sanitizeSafeActionUrl(link.url);
      if (!safeUrl) {
        throw new HttpError(400, `Social link URL for "${link.platform}" must use http(s).`);
      }
      return {
        platform: link.platform.trim(),
        label: link.label?.trim() || undefined,
        url: safeUrl,
      };
    });

    const contact: StoreContactInfo = {
      businessName: payload.businessName.trim(),
      phone: payload.phone.trim(),
      whatsappNumber: String(payload.whatsappNumber || '').trim(),
      email: payload.email.trim().toLowerCase(),
      address: payload.address.trim(),
      facebookUrl,
      instagramUrl,
      tiktokUrl,
      youtubeUrl,
      otherSocialLinks,
      customerSupportInfo: String(payload.customerSupportInfo || '').trim(),
      openingHours: payload.openingHours.trim(),
    };

    const current = await storeSettingsRepository.get();
    const next = structuredClone(current);
    next.contact = contact;
    next.brandName = contact.businessName || next.brandName;
    next.storePhone = contact.phone;
    next.storeEmail = contact.email;
    next.storeAddress = contact.address;
    next.storeHours = contact.openingHours;

    const saved = await storeSettingsRepository.save(next);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'CONTACT_UPDATED',
      target: `${contact.businessName} (${contact.phone})`,
      timestamp: new Date().toISOString(),
    });
    return { contact, settings: saved };
  },

  async getAdminAnnouncement() {
    const settings = await storeSettingsRepository.get();
    const announcement = settings.announcementConfig || buildDefaultAnnouncement(settings);
    return {
      announcement,
      insideDhakaCharge: settings.insideDhakaCharge,
      outsideDhakaCharge: settings.outsideDhakaCharge,
      freeShippingThreshold: settings.freeShippingThreshold,
    };
  },

  async updateAdminAnnouncement(
    payload: {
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
      publishNewVersion?: boolean;
    },
    admin: AdminUser,
  ) {
    const current = await storeSettingsRepository.get();
    const next = structuredClone(current);
    const prevAnn = current.announcementConfig || buildDefaultAnnouncement(current);

    if (typeof payload.insideDhakaCharge === 'number' && payload.insideDhakaCharge >= 0) {
      next.insideDhakaCharge = payload.insideDhakaCharge;
    }
    if (typeof payload.outsideDhakaCharge === 'number' && payload.outsideDhakaCharge >= 0) {
      next.outsideDhakaCharge = payload.outsideDhakaCharge;
    }
    if (typeof payload.freeShippingThreshold === 'number' && payload.freeShippingThreshold >= 0) {
      next.freeShippingThreshold = payload.freeShippingThreshold;
    }

    const startsAt = payload.startsAt
      ? parseSafeIsoDate(payload.startsAt, '') || null
      : null;
    const endsAt = payload.endsAt
      ? parseSafeIsoDate(payload.endsAt, '') || null
      : null;
    if (payload.startsAt && !startsAt) {
      throw new HttpError(400, 'Invalid announcement start date.');
    }
    if (payload.endsAt && !endsAt) {
      throw new HttpError(400, 'Invalid announcement end date.');
    }
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, 'Announcement end date must be after start date.');
    }

    const bumpVersion = Boolean(
      payload.publishNewVersion ||
        (payload.status === 'published' && prevAnn.status === 'draft'),
    );
    const nextVersion = bumpVersion ? (prevAnn.version || 1) + 1 : prevAnn.version || 1;
    const now = new Date().toISOString();

    const announcement: AnnouncementBanner = {
      id: bumpVersion ? `ann-v${nextVersion}-${crypto.randomUUID().slice(0, 4)}` : prevAnn.id || 'ann-v1',
      version: nextVersion,
      enabled: payload.enabled,
      text: payload.text.trim(),
      promoMessage: String(payload.promoMessage || '').trim(),
      promoCode: String(payload.promoCode || '').trim().toUpperCase(),
      insideDhakaCharge: next.insideDhakaCharge,
      outsideDhakaCharge: next.outsideDhakaCharge,
      freeShippingThreshold: next.freeShippingThreshold,
      backgroundColor: sanitizeHexColor(payload.backgroundColor, '#141414'),
      textColor: sanitizeHexColor(payload.textColor, '#C5A059'),
      startsAt,
      endsAt,
      status: payload.status,
      publishedAt: payload.status === 'published' ? now : prevAnn.publishedAt,
      updatedAt: now,
    };

    next.announcementConfig = announcement;
    next.announcementBar =
      announcement.enabled && announcement.status === 'published' ? announcement.text : '';

    const saved = await storeSettingsRepository.save(next);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'ANNOUNCEMENT_UPDATED',
      target: `${announcement.status.toUpperCase()} v${announcement.version} (${announcement.enabled ? 'Enabled' : 'Disabled'})`,
      timestamp: now,
    });

    return { announcement, settings: saved };
  },

  async listAdminPopups() {
    const [popups, settings] = await Promise.all([
      popupRepository.findAll(),
      storeSettingsRepository.get(),
    ]);
    return {
      popups,
      popupGlobalEnabled: settings.popupGlobalEnabled !== false,
    };
  },

  async setPopupGlobalEnabled(enabled: boolean, admin: AdminUser) {
    const current = await storeSettingsRepository.get();
    const next = structuredClone(current);
    next.popupGlobalEnabled = enabled;
    const saved = await storeSettingsRepository.save(next);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'POPUP_GLOBAL_TOGGLED',
      target: enabled ? 'Popups Enabled Globally' : 'Popups Disabled Globally',
      timestamp: new Date().toISOString(),
    });
    return { popupGlobalEnabled: enabled, settings: saved };
  },

  async createPopup(
    payload: Omit<PopupCampaign, 'id' | 'createdAt' | 'updatedAt'>,
    admin: AdminUser,
  ) {
    const safeCtaUrl = sanitizeSafeActionUrl(payload.ctaUrl);
    if (!safeCtaUrl) {
      throw new HttpError(400, 'Popup CTA link must be an internal path (/...) or http(s) URL.');
    }
    const startsAt = payload.startsAt ? parseSafeIsoDate(payload.startsAt, '') || null : null;
    const endsAt = payload.endsAt ? parseSafeIsoDate(payload.endsAt, '') || null : null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, 'Invalid popup start date.');
    if (payload.endsAt && !endsAt) throw new HttpError(400, 'Invalid popup end date.');
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, 'Popup end date must be after start date.');
    }

    const now = new Date().toISOString();
    const popup: PopupCampaign = {
      id: `pop-${crypto.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      title: payload.title.trim(),
      description: String(payload.description || '').trim(),
      offerText: String(payload.offerText || '').trim(),
      couponCode: String(payload.couponCode || '').trim().toUpperCase(),
      bannerImage: sanitizeImageUrl(String(payload.bannerImage || '')),
      ctaText: payload.ctaText.trim(),
      ctaUrl: safeCtaUrl,
      delaySeconds: Math.max(0, Math.min(60, Math.round(payload.delaySeconds ?? 2))),
      frequency: payload.frequency,
      deviceTarget: payload.deviceTarget,
      startsAt,
      endsAt,
      status: payload.status,
      createdAt: now,
      updatedAt: now,
    };

    const created = await popupRepository.create(popup);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'POPUP_CREATED',
      target: `${created.name} (${created.status})`,
      timestamp: now,
    });
    return { popup: created };
  },

  async updatePopup(
    id: string,
    payload: Omit<PopupCampaign, 'id' | 'createdAt' | 'updatedAt'>,
    admin: AdminUser,
  ) {
    const existing = await popupRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Popup campaign not found.');

    const safeCtaUrl = sanitizeSafeActionUrl(payload.ctaUrl);
    if (!safeCtaUrl) {
      throw new HttpError(400, 'Popup CTA link must be an internal path (/...) or http(s) URL.');
    }
    const startsAt = payload.startsAt ? parseSafeIsoDate(payload.startsAt, '') || null : null;
    const endsAt = payload.endsAt ? parseSafeIsoDate(payload.endsAt, '') || null : null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, 'Invalid popup start date.');
    if (payload.endsAt && !endsAt) throw new HttpError(400, 'Invalid popup end date.');
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, 'Popup end date must be after start date.');
    }

    const now = new Date().toISOString();
    const updated = (await popupRepository.updateById(id, {
      name: payload.name.trim(),
      title: payload.title.trim(),
      description: String(payload.description || '').trim(),
      offerText: String(payload.offerText || '').trim(),
      couponCode: String(payload.couponCode || '').trim().toUpperCase(),
      bannerImage: sanitizeImageUrl(String(payload.bannerImage || '')),
      ctaText: payload.ctaText.trim(),
      ctaUrl: safeCtaUrl,
      delaySeconds: Math.max(0, Math.min(60, Math.round(payload.delaySeconds ?? 2))),
      frequency: payload.frequency,
      deviceTarget: payload.deviceTarget,
      startsAt,
      endsAt,
      status: payload.status,
      updatedAt: now,
    }))!;

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'POPUP_UPDATED',
      target: `${updated.name} (${updated.status})`,
      timestamp: now,
    });
    return { popup: updated };
  },

  async deletePopup(id: string, admin: AdminUser) {
    const existing = await popupRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Popup campaign not found.');
    const removed = await popupRepository.deleteById(id);
    if (!removed) throw new HttpError(404, 'Popup campaign not found.');
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'POPUP_DELETED',
      target: existing.name,
      timestamp: new Date().toISOString(),
    });
    return { ok: true };
  },

  async sendTestEmail(recipient: string, admin: AdminUser, baseUrl: string) {
    const settings = await storeSettingsRepository.get();
    const result = await sendTestResendEmail(recipient, settings, baseUrl);
    await Promise.all([
      notificationRepository.record({
        id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
        channel: 'Email',
        category: 'Admin Alert',
        recipient: result.recipient,
        subject: result.subject,
        message: result.textBody,
        status: result.status,
        provider: 'resend',
        messageId: result.messageId,
        error: result.error,
        createdAt: result.sentAt,
      }),
      auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'RESEND_TEST_EMAIL',
        target: `${recipient} (${result.status})`,
        timestamp: new Date().toISOString(),
      }),
    ]);
    return { result };
  },

  async saveUploadedImage(rawDataUrl: string, admin: AdminUser, folder?: string) {
    const b64Match = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      rawDataUrl.trim(),
    );
    if (!b64Match) {
      throw new HttpError(
        400,
        'Unsupported image format. Please upload a PNG, JPG, WebP, or GIF file.',
      );
    }
    const buffer = Buffer.from(b64Match[1].replace(/\s+/g, ''), 'base64');
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      throw new HttpError(400, 'Image must be smaller than 5 MB.');
    }
    const detected = detectImageType(buffer);
    if (!detected) {
      throw new HttpError(400, 'File content is not a valid PNG, JPG, WebP, or GIF image.');
    }

    const now = new Date().toISOString();
    const assetId = `med-${crypto.randomUUID().slice(0, 8)}`;
    const cfg = getServerConfig();

    if (isCloudinaryConfigured()) {
      const uploaded = await uploadImageToCloudinary({
        buffer,
        mime: detected.mime,
        folder: folder || cfg.cloudinary.uploadFolder,
      });
      await mediaRepository.create({
        id: assetId,
        publicId: uploaded.publicId,
        url: uploaded.url,
        secureUrl: uploaded.url,
        mime: detected.mime,
        bytes: uploaded.bytes,
        width: uploaded.width,
        height: uploaded.height,
        format: uploaded.format || detected.ext,
        folder: folder || cfg.cloudinary.uploadFolder,
        storageProvider: 'cloudinary',
        uploadedBy: admin.email,
        createdAt: now,
      });
      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'IMAGE_UPLOADED',
        target: `${uploaded.publicId} (Cloudinary)`,
        timestamp: now,
      });
      return {
        id: assetId,
        url: uploaded.url,
        publicId: uploaded.publicId,
        mime: detected.mime,
        bytes: uploaded.bytes,
        storageProvider: 'cloudinary' as const,
      };
    }

    if (cfg.app.isProduction || cfg.app.isVercel) {
      throw new HttpError(
        503,
        'Cloudinary media storage is not configured on the server.',
        'CLOUDINARY_UNAVAILABLE',
      );
    }

    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o755 });
    }
    const filename = `img-${crypto.randomUUID()}.${detected.ext}`;
    const dest = path.resolve(UPLOADS_DIR, filename);
    if (!dest.startsWith(UPLOADS_DIR + path.sep)) {
      throw new HttpError(400, 'Invalid upload destination.');
    }

    fs.writeFileSync(dest, buffer, { mode: 0o644 });
    const localUrl = `/uploads/${filename}`;
    await mediaRepository.create({
      id: assetId,
      url: localUrl,
      secureUrl: localUrl,
      mime: detected.mime,
      bytes: buffer.length,
      format: detected.ext,
      folder: 'local',
      storageProvider: 'local',
      uploadedBy: admin.email,
      createdAt: now,
    });
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'IMAGE_UPLOADED',
      target: filename,
      timestamp: now,
    });
    return {
      id: assetId,
      url: localUrl,
      mime: detected.mime,
      bytes: buffer.length,
      storageProvider: 'local' as const,
    };
  },

  async listMediaAssets() {
    const assets = await mediaRepository.findAll(100);
    return { assets };
  },

  async deleteUploadedImage(id: string, admin: AdminUser) {
    const asset = await mediaRepository.findById(id);
    if (!asset) {
      throw new HttpError(404, 'Media asset not found.');
    }

    if (asset.storageProvider === 'cloudinary' && asset.publicId) {
      await deleteCloudinaryImage(asset.publicId);
    } else if (asset.storageProvider === 'local' && asset.url.startsWith('/uploads/')) {
      const filename = path.basename(asset.url);
      const targetPath = path.resolve(UPLOADS_DIR, filename);
      if (targetPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // Ignore local file delete errors
        }
      }
    }

    await mediaRepository.deleteById(asset.id);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'IMAGE_DELETED',
      target: asset.publicId || asset.url,
      timestamp: new Date().toISOString(),
    });
    return { ok: true };
  },

  async exportReport(rawType: string, format: 'csv' | 'excel') {
    const type = rawType.trim().toLowerCase();
    if (!ALLOWED_REPORT_TYPES.has(type)) {
      throw new HttpError(400, 'Unsupported report export type.');
    }

    const [orders, users, products, trafficEvents, analyticsEvents] = await Promise.all([
      orderRepository.findAll(),
      userRepository.findAll(),
      productRepository.findAll(),
      analyticsRepository.findTrafficEvents(),
      analyticsRepository.findAnalyticsEvents(),
    ]);

    let rows: Array<Record<string, unknown>> = [];
    let columns: Array<{ key: string; header: string }> = [];
    let sheetName = 'Report';

    if (type === 'sales' || type === 'revenue' || type === 'orders') {
      sheetName = 'Orders';
      columns = [
        { key: 'orderNumber', header: 'Order Number' },
        { key: 'createdAt', header: 'Date' },
        { key: 'customerName', header: 'Customer' },
        { key: 'status', header: 'Status' },
        { key: 'paymentMethod', header: 'Payment Method' },
        { key: 'deliveryZone', header: 'Delivery Zone' },
        { key: 'subtotal', header: 'Subtotal (BDT)' },
        { key: 'discountAmount', header: 'Discount (BDT)' },
        { key: 'deliveryCharge', header: 'Delivery (BDT)' },
        { key: 'totalAmount', header: 'Total (BDT)' },
        { key: 'lastTouchSource', header: 'Traffic Source' },
      ];
      rows = orders.map((o) => ({
        orderNumber: o.orderNumber,
        createdAt: o.createdAt,
        customerName: o.customerName,
        status: o.status,
        paymentMethod: o.paymentMethod,
        deliveryZone: o.deliveryZone,
        subtotal: o.subtotal,
        discountAmount: o.discountAmount,
        deliveryCharge: o.deliveryCharge,
        totalAmount: o.totalAmount,
        lastTouchSource: o.lastTouchSource,
      }));
    } else if (type === 'customers') {
      sheetName = 'Customers';
      columns = [
        { key: 'name', header: 'Name' },
        { key: 'email', header: 'Email' },
        { key: 'phone', header: 'Phone' },
        { key: 'group', header: 'Group' },
        { key: 'status', header: 'Status' },
        { key: 'orders', header: 'Orders' },
        { key: 'totalSpent', header: 'Total Spent (BDT)' },
      ];
      rows = users.map((u) => {
        const uo = orders.filter((o) => o.userId === u.id && o.status !== 'Cancelled');
        return {
          name: u.name,
          email: u.email,
          phone: u.phone,
          group: u.group,
          status: u.status,
          orders: uo.length,
          totalSpent: uo.reduce((s, o) => s + o.totalAmount, 0),
        };
      });
    } else if (type === 'products') {
      sheetName = 'Products';
      columns = [
        { key: 'sku', header: 'SKU' },
        { key: 'name', header: 'Product Name' },
        { key: 'regularPrice', header: 'Regular Price' },
        { key: 'discountedPrice', header: 'Sale Price' },
        { key: 'totalStock', header: 'Total Stock' },
        { key: 'ratingAverage', header: 'Rating' },
      ];
      rows = products.map((p) => ({
        sku: p.sku,
        name: p.name,
        regularPrice: p.regularPrice,
        discountedPrice: p.discountedPrice,
        totalStock: p.variants.reduce((s, v) => s + v.stock, 0),
        ratingAverage: p.ratingAverage,
      }));
    } else if (type === 'traffic' || type === 'campaigns' || type === 'conversion') {
      const tr = computeTrafficAnalytics(trafficEvents, analyticsEvents, orders, 'last_touch');
      if (type === 'campaigns') {
        sheetName = 'Campaigns';
        columns = [
          { key: 'campaign', header: 'UTM Campaign' },
          { key: 'visitors', header: 'Visitors' },
          { key: 'orders', header: 'Orders' },
          { key: 'revenue', header: 'Revenue (BDT)' },
        ];
        rows = tr.campaigns;
      } else {
        sheetName = 'TrafficSources';
        columns = [
          { key: 'source', header: 'Platform' },
          { key: 'channelType', header: 'Channel Type' },
          { key: 'totalVisitors', header: 'Total Visitors' },
          { key: 'uniqueVisitors', header: 'Unique Visitors' },
          { key: 'productViews', header: 'Product Views' },
          { key: 'wishlistActions', header: 'Wishlist' },
          { key: 'addToCartActions', header: 'Add to Cart' },
          { key: 'completedOrders', header: 'Completed Orders' },
          { key: 'revenue', header: 'Revenue (BDT)' },
          { key: 'conversionRate', header: 'Conversion Rate (%)' },
        ];
        rows = tr.sources as unknown as Array<Record<string, unknown>>;
      }
    } else if (type === 'color-analytics' || type === 'size-analytics') {
      sheetName = type === 'color-analytics' ? 'ColorAnalytics' : 'SizeAnalytics';
      columns = [
        { key: 'productName', header: 'Product' },
        { key: 'label', header: type === 'color-analytics' ? 'Color' : 'Size' },
        { key: 'views', header: 'Views' },
        { key: 'selections', header: 'Selections' },
        { key: 'wishlists', header: 'Wishlists' },
        { key: 'cartAdditions', header: 'Cart Additions' },
        { key: 'sales', header: 'Sales' },
        { key: 'conversionRate', header: 'Conversion Rate (%)' },
        { key: 'remainingStock', header: 'Remaining Stock' },
      ];
      rows = products.flatMap((p) => {
        const va = computeVariantAnalytics(p, analyticsEvents, orders);
        const list = type === 'color-analytics' ? va.byColor : va.bySize;
        return list.map((r) => ({ productName: p.name, ...r }));
      });
    } else {
      sheetName = 'Inventory';
      columns = [
        { key: 'productName', header: 'Product' },
        { key: 'sku', header: 'Variant SKU' },
        { key: 'color', header: 'Color' },
        { key: 'size', header: 'Size' },
        { key: 'stock', header: 'Remaining Stock' },
      ];
      rows = products.flatMap((p) =>
        p.variants.map((v) => ({
          productName: p.name,
          sku: v.sku,
          color: v.color,
          size: v.size,
          stock: v.stock,
        })),
      );
    }

    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'excel') {
      return {
        contentType: 'application/vnd.ms-excel; charset=utf-8',
        filename: `brelvano-${type}-${stamp}.xls`,
        body: generateExcelXmlReport(sheetName, rows, columns),
      };
    }
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: `brelvano-${type}-${stamp}.csv`,
      body: generateCsvReport(rows, columns),
    };
  },
};
