// config/env.ts
import { z } from "zod";
var optionalUrl = z.string().trim().refine((v) => !v || /^https?:\/\//i.test(v), "Must be a valid http(s) URL");
var envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3e3),
  APP_URL: optionalUrl.default(""),
  API_BASE_URL: optionalUrl.default(""),
  FRONTEND_URL: optionalUrl.default(""),
  ALLOWED_ORIGINS: z.string().default(""),
  MOBILE_ALLOWED_ORIGINS: z.string().default(""),
  MONGODB_URI: z.string().trim().refine(
    (v) => !v || /^mongodb(\+srv)?:\/\//i.test(v),
    "MONGODB_URI must start with mongodb:// or mongodb+srv://"
  ).default(""),
  MONGODB_DB_NAME: z.string().trim().min(1).max(64).default("brelvano"),
  ALLOW_LOCAL_DEV_STORAGE: z.string().trim().default(""),
  CLOUDINARY_CLOUD_NAME: z.string().trim().default(""),
  CLOUDINARY_API_KEY: z.string().trim().default(""),
  CLOUDINARY_API_SECRET: z.string().trim().default(""),
  CLOUDINARY_UPLOAD_FOLDER: z.string().trim().default("brelvano/products"),
  RESEND_API_KEY: z.string().trim().default(""),
  EMAIL_FROM: z.string().trim().default(""),
  RESEND_FROM_EMAIL: z.string().trim().default(""),
  ADMIN_NOTIFICATION_EMAIL: z.string().trim().default(""),
  ADMIN_EMAIL: z.string().trim().refine((v) => !v || z.string().email().safeParse(v).success, "ADMIN_EMAIL must be a valid email").default(""),
  ADMIN_PASSWORD: z.string().default(""),
  ADMIN_PASSCODE: z.string().trim().default(""),
  SESSION_SECRET: z.string().trim().default(""),
  JWT_SECRET: z.string().trim().default(""),
  ENCRYPTION_KEY: z.string().trim().refine((v) => !v || v.length >= 32, "ENCRYPTION_KEY must be at least 32 characters long when provided").default(""),
  REDIS_URL: z.string().trim().refine((v) => !v || /^rediss?:\/\//i.test(v), "REDIS_URL must start with redis:// or rediss://").default(""),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1e3).max(36e5).default(6e4),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(10).max(1e4).default(120),
  MOBILE_API_KEY_SECRET: z.string().trim().default(""),
  MOBILE_APP_API_KEY: z.string().trim().default(""),
  MOBILE_SESSION_TTL: z.coerce.number().int().min(6e4).max(1e3 * 60 * 60 * 24 * 90).default(1e3 * 60 * 60 * 24 * 30),
  PAYMENT_BKASH_ENABLED: z.string().trim().default("true"),
  PAYMENT_NAGAD_ENABLED: z.string().trim().default("true"),
  PAYMENT_CARD_ENABLED: z.string().trim().default("true"),
  PAYMENT_COD_ENABLED: z.string().trim().default("true"),
  BKASH_APP_KEY: z.string().trim().default(""),
  BKASH_APP_SECRET: z.string().trim().default(""),
  BKASH_USERNAME: z.string().trim().default(""),
  BKASH_PASSWORD: z.string().trim().default(""),
  NAGAD_MERCHANT_ID: z.string().trim().default(""),
  NAGAD_PUBLIC_KEY: z.string().trim().default(""),
  NAGAD_PRIVATE_KEY: z.string().trim().default(""),
  SMS_PROVIDER_API_KEY: z.string().trim().default(""),
  SMS_SENDER_ID: z.string().trim().default(""),
  GOOGLE_ANALYTICS_ID: z.string().trim().default(""),
  GA4_MEASUREMENT_ID: z.string().trim().default(""),
  META_PIXEL_ID: z.string().trim().default(""),
  TIKTOK_PIXEL_ID: z.string().trim().default(""),
  GSC_VERIFICATION_CODE: z.string().trim().default("")
});
var DEV_ONLY_SIGNING_SECRET = "brelvano-local-dev-session-secret-not-for-production";
function parseBoolFlag(raw, fallback = true) {
  const clean = raw.trim().toLowerCase();
  if (!clean) return fallback;
  if (["false", "0", "no", "off"].includes(clean)) return false;
  if (["true", "1", "yes", "on"].includes(clean)) return true;
  return fallback;
}
function validateServerEnv(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);
  const warnings = [];
  const errors = [];
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "ENV";
      errors.push(`${key}: ${issue.message}`);
    }
    return { ok: false, warnings, errors };
  }
  const data = parsed.data;
  const isProduction = data.NODE_ENV === "production";
  if (!data.MONGODB_URI) {
    if (isProduction) {
      warnings.push(
        "MONGODB_URI is required in production \u2014 local file storage fallback is disabled and API write/read operations will fail safely with HTTP 503 until MongoDB Atlas is connected."
      );
    } else {
      warnings.push(
        "MONGODB_URI is not configured \u2014 development local storage adapter is active (ALLOW_LOCAL_DEV_STORAGE)."
      );
    }
  }
  if (isProduction && parseBoolFlag(data.ALLOW_LOCAL_DEV_STORAGE, false)) {
    warnings.push(
      "ALLOW_LOCAL_DEV_STORAGE is ignored in production mode; MongoDB Atlas is strictly required."
    );
  }
  if (isProduction && !data.ALLOWED_ORIGINS && !data.FRONTEND_URL) {
    warnings.push("ALLOWED_ORIGINS / FRONTEND_URL is not configured for production CORS allowlist.");
  }
  if (!data.RESEND_API_KEY) {
    warnings.push("RESEND_API_KEY is not configured \u2014 transactional emails will be logged locally.");
  }
  if (!data.CLOUDINARY_CLOUD_NAME || !data.CLOUDINARY_API_KEY || !data.CLOUDINARY_API_SECRET) {
    warnings.push(
      "Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are not configured \u2014 production image uploads will return HTTP 503."
    );
  }
  if (isProduction && !data.JWT_SECRET && !data.SESSION_SECRET) {
    warnings.push(
      "JWT_SECRET / SESSION_SECRET is required in production for authentication session signing."
    );
  }
  if (data.ENCRYPTION_KEY && data.ENCRYPTION_KEY.length < 32) {
    errors.push("ENCRYPTION_KEY must be at least 32 characters long when provided.");
  }
  return { ok: errors.length === 0, warnings, errors };
}
function getServerConfig(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);
  const e = parsed.success ? parsed.data : envSchema.parse({});
  const isProduction = e.NODE_ENV === "production";
  const allowLocalDevStorage = !isProduction && parseBoolFlag(e.ALLOW_LOCAL_DEV_STORAGE, true);
  const combinedOrigins = [e.ALLOWED_ORIGINS, e.MOBILE_ALLOWED_ORIGINS, e.FRONTEND_URL].filter(Boolean).join(",");
  const configuredSessionSecret = e.SESSION_SECRET || e.JWT_SECRET || "";
  const configuredJwtSecret = e.JWT_SECRET || e.SESSION_SECRET || "";
  return {
    app: {
      url: e.API_BASE_URL || e.APP_URL || `http://localhost:${e.PORT}`,
      apiBaseUrl: e.API_BASE_URL || e.APP_URL || `http://localhost:${e.PORT}`,
      frontendUrl: e.FRONTEND_URL || e.APP_URL || `http://localhost:${e.PORT}`,
      port: e.PORT,
      nodeEnv: e.NODE_ENV,
      isProduction,
      isVercel: rawEnv.VERCEL === "1" || rawEnv.VERCEL === "true"
    },
    database: {
      mongodbUri: e.MONGODB_URI,
      dbName: e.MONGODB_DB_NAME || "brelvano",
      allowLocalDevStorage
    },
    cloudinary: {
      cloudName: e.CLOUDINARY_CLOUD_NAME,
      apiKey: e.CLOUDINARY_API_KEY,
      apiSecret: e.CLOUDINARY_API_SECRET,
      uploadFolder: e.CLOUDINARY_UPLOAD_FOLDER || "brelvano/products",
      configured: Boolean(e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET)
    },
    security: {
      adminEmail: e.ADMIN_EMAIL.toLowerCase(),
      adminPassword: e.ADMIN_PASSWORD,
      adminPasscode: e.ADMIN_PASSCODE,
      jwtSecret: isProduction ? configuredJwtSecret : configuredJwtSecret || DEV_ONLY_SIGNING_SECRET,
      sessionSecret: isProduction ? configuredSessionSecret : configuredSessionSecret || DEV_ONLY_SIGNING_SECRET,
      sessionSecretConfigured: Boolean(configuredSessionSecret),
      encryptionKey: e.ENCRYPTION_KEY,
      rateLimitWindowMs: e.RATE_LIMIT_WINDOW_MS,
      rateLimitMaxRequests: e.RATE_LIMIT_MAX_REQUESTS
    },
    redis: {
      url: e.REDIS_URL,
      configured: Boolean(e.REDIS_URL)
    },
    payments: {
      flags: {
        "Cash on Delivery": parseBoolFlag(e.PAYMENT_COD_ENABLED, true),
        bKash: parseBoolFlag(e.PAYMENT_BKASH_ENABLED, true),
        Nagad: parseBoolFlag(e.PAYMENT_NAGAD_ENABLED, true),
        Card: parseBoolFlag(e.PAYMENT_CARD_ENABLED, true)
      },
      bkash: {
        appKey: e.BKASH_APP_KEY,
        appSecret: e.BKASH_APP_SECRET,
        username: e.BKASH_USERNAME,
        password: e.BKASH_PASSWORD
      },
      nagad: {
        merchantId: e.NAGAD_MERCHANT_ID,
        publicKey: e.NAGAD_PUBLIC_KEY,
        privateKey: e.NAGAD_PRIVATE_KEY
      }
    },
    email: {
      resendApiKey: e.RESEND_API_KEY,
      resendFromEmail: e.EMAIL_FROM || e.RESEND_FROM_EMAIL,
      adminNotificationEmail: e.ADMIN_NOTIFICATION_EMAIL
    },
    sms: {
      providerApiKey: e.SMS_PROVIDER_API_KEY,
      senderId: e.SMS_SENDER_ID
    },
    analytics: {
      ga4MeasurementId: e.GOOGLE_ANALYTICS_ID || e.GA4_MEASUREMENT_ID,
      metaPixelId: e.META_PIXEL_ID,
      tiktokPixelId: e.TIKTOK_PIXEL_ID,
      gscVerificationCode: e.GSC_VERIFICATION_CODE
    },
    mobile: {
      allowedOrigins: combinedOrigins,
      apiKey: e.MOBILE_API_KEY_SECRET || e.MOBILE_APP_API_KEY,
      sessionTtlMs: e.MOBILE_SESSION_TTL
    }
  };
}
function getConfigStatusSummary(rawEnv = process.env) {
  const cfg = getServerConfig(rawEnv);
  return {
    mongodbConfigured: Boolean(cfg.database.mongodbUri),
    mongodbDbName: cfg.database.dbName,
    allowLocalDevStorage: cfg.database.allowLocalDevStorage,
    cloudinaryConfigured: cfg.cloudinary.configured,
    cloudinaryCloudName: cfg.cloudinary.cloudName,
    sessionSecretConfigured: cfg.security.sessionSecretConfigured,
    redisConfigured: cfg.redis.configured,
    adminEnvPasscodeSet: Boolean(cfg.security.adminPasscode),
    adminEnvCredentialsSet: Boolean(cfg.security.adminEmail && cfg.security.adminPassword),
    bkashConfigured: Boolean(cfg.payments.bkash.appKey && cfg.payments.bkash.appSecret),
    nagadConfigured: Boolean(cfg.payments.nagad.merchantId && cfg.payments.nagad.privateKey),
    resendConfigured: Boolean(cfg.email.resendApiKey),
    resendFromEmail: cfg.email.resendFromEmail,
    smsConfigured: Boolean(cfg.sms.providerApiKey),
    ga4Configured: Boolean(cfg.analytics.ga4MeasurementId),
    metaPixelConfigured: Boolean(cfg.analytics.metaPixelId),
    tiktokPixelConfigured: Boolean(cfg.analytics.tiktokPixelId),
    mobileAllowedOriginsConfigured: Boolean(cfg.mobile.allowedOrigins),
    mobileEnvApiKeyConfigured: Boolean(cfg.mobile.apiKey)
  };
}

// server/app.ts
import crypto15 from "crypto";
import express2 from "express";

// server/db.ts
import crypto2 from "crypto";
import fs from "fs";
import path from "path";

// src/shared/commerce.ts
var ALL_TRAFFIC_PLATFORMS = [
  "Google Search",
  "Google Ads",
  "Facebook",
  "Facebook Ads",
  "Instagram",
  "Instagram Ads",
  "TikTok",
  "TikTok Ads",
  "Direct Traffic",
  "Referral Websites",
  "Other Sources"
];
var PAID_MEDIUMS = /* @__PURE__ */ new Set(["cpc", "ppc", "paid", "paid_social", "paidsocial", "ads", "display", "cpm", "sponsored"]);
function classifyTrafficSource(utmSource, utmMedium, referrer) {
  const src = (utmSource || "").trim().toLowerCase();
  const med = (utmMedium || "").trim().toLowerCase();
  const ref = (referrer || "").trim().toLowerCase();
  const isPaid = PAID_MEDIUMS.has(med) || src.includes("ads") || src.includes("adwords");
  if (src) {
    if (src.includes("google") || src === "gclid" || src === "adwords") {
      return isPaid ? { source: "Google Ads", channelType: "paid" } : { source: "Google Search", channelType: "organic" };
    }
    if (src.includes("facebook") || src === "fb" || src === "meta") {
      return isPaid ? { source: "Facebook Ads", channelType: "paid" } : { source: "Facebook", channelType: "organic" };
    }
    if (src.includes("instagram") || src === "ig") {
      return isPaid ? { source: "Instagram Ads", channelType: "paid" } : { source: "Instagram", channelType: "organic" };
    }
    if (src.includes("tiktok") || src === "tt") {
      return isPaid ? { source: "TikTok Ads", channelType: "paid" } : { source: "TikTok", channelType: "organic" };
    }
    if (src === "direct") {
      return { source: "Direct Traffic", channelType: "direct" };
    }
    if (med === "referral") {
      return { source: "Referral Websites", channelType: "referral" };
    }
    return { source: "Other Sources", channelType: isPaid ? "paid" : "other" };
  }
  if (ref) {
    if (ref.includes("google.")) {
      return { source: "Google Search", channelType: "organic" };
    }
    if (ref.includes("facebook.com") || ref.includes("fb.com") || ref.includes("m.facebook.com")) {
      return { source: "Facebook", channelType: "organic" };
    }
    if (ref.includes("instagram.com") || ref.includes("l.instagram.com")) {
      return { source: "Instagram", channelType: "organic" };
    }
    if (ref.includes("tiktok.com")) {
      return { source: "TikTok", channelType: "organic" };
    }
    if (ref.includes("localhost") || ref.includes("127.0.0.1") || ref.includes("brelvano")) {
      return { source: "Direct Traffic", channelType: "direct" };
    }
    return { source: "Referral Websites", channelType: "referral" };
  }
  return { source: "Direct Traffic", channelType: "direct" };
}
function calculateDeliveryCharge(district, subtotal, settings) {
  const isDhaka = district.trim().toLowerCase() === "dhaka";
  const zone = isDhaka ? "Inside Dhaka" : "Outside Dhaka";
  if (settings.freeShippingThreshold > 0 && subtotal >= settings.freeShippingThreshold) {
    return { charge: 0, zone, freeShippingApplied: true };
  }
  return {
    charge: isDhaka ? settings.insideDhakaCharge : settings.outsideDhakaCharge,
    zone,
    freeShippingApplied: false
  };
}
function applyCouponDiscount(subtotal, coupon, nowIso = (/* @__PURE__ */ new Date()).toISOString(), customerUsageCount) {
  if (!coupon) {
    return { valid: false, discount: 0, reason: "Coupon code not found." };
  }
  if (!coupon.active) {
    return { valid: false, discount: 0, reason: "This coupon is no longer active." };
  }
  if (new Date(coupon.expiresAt).getTime() < new Date(nowIso).getTime()) {
    return { valid: false, discount: 0, reason: "This coupon has expired." };
  }
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discount: 0, reason: "Coupon usage limit has been reached." };
  }
  if (coupon.perCustomerLimit && coupon.perCustomerLimit > 0 && typeof customerUsageCount === "number" && customerUsageCount >= coupon.perCustomerLimit) {
    return {
      valid: false,
      discount: 0,
      reason: `Coupon limit of ${coupon.perCustomerLimit} use(s) per customer has been reached.`
    };
  }
  if (subtotal < coupon.minOrderAmount) {
    return {
      valid: false,
      discount: 0,
      reason: `Minimum order of \u09F3${coupon.minOrderAmount.toLocaleString()} required.`
    };
  }
  let discount = coupon.type === "percentage" ? Math.round(subtotal * coupon.value / 100) : Math.round(coupon.value);
  if (coupon.maxDiscount && coupon.maxDiscount > 0) {
    discount = Math.min(discount, coupon.maxDiscount);
  }
  discount = Math.min(discount, subtotal);
  return { valid: true, discount };
}
function resolveDateWindow(period, nowMs = Date.now(), customFrom, customTo) {
  const dayMs = 864e5;
  if (period === "custom" && customFrom && customTo) {
    const f = new Date(customFrom).getTime();
    const t = new Date(customTo).getTime() + dayMs - 1;
    if (Number.isFinite(f) && Number.isFinite(t) && t >= f) {
      const span = Math.max(dayMs, t - f);
      return { fromMs: f, toMs: t, prevFromMs: f - span, prevToMs: f - 1 };
    }
  }
  const spanDays = period === "daily" ? 1 : period === "weekly" ? 7 : period === "monthly" ? 30 : 365;
  const spanMs = spanDays * dayMs;
  const toMs = nowMs;
  const fromMs = toMs - spanMs;
  return {
    fromMs,
    toMs,
    prevFromMs: fromMs - spanMs,
    prevToMs: fromMs - 1
  };
}
function pctDelta(current, previous) {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round((current - previous) / previous * 1e3) / 10;
}
function computeOverviewMetrics(trafficEvents, analyticsEvents, orders, totalCustomersCount, window2) {
  const inWindow = (iso) => {
    const ms = new Date(iso).getTime();
    return ms >= window2.fromMs && ms <= window2.toMs;
  };
  const inPrev = (iso) => {
    const ms = new Date(iso).getTime();
    return ms >= window2.prevFromMs && ms <= window2.prevToMs;
  };
  const currTraffic = trafficEvents.filter((e) => inWindow(e.timestamp));
  const prevTraffic = trafficEvents.filter((e) => inPrev(e.timestamp));
  const currEvents = analyticsEvents.filter((e) => inWindow(e.timestamp));
  const currOrders = orders.filter((o) => inWindow(o.createdAt));
  const prevOrders = orders.filter((o) => inPrev(o.createdAt));
  const validCurrOrders = currOrders.filter(
    (o) => o.status !== "Cancelled" && o.status !== "Refunded" && o.status !== "Returned"
  );
  const validPrevOrders = prevOrders.filter(
    (o) => o.status !== "Cancelled" && o.status !== "Refunded" && o.status !== "Returned"
  );
  const totalRevenue = validCurrOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const prevRevenue = validPrevOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const totalVisitors = currTraffic.length;
  const uniqueVisitors = new Set(currTraffic.map((t) => t.visitorId)).size;
  const prevUniqueVisitors = new Set(prevTraffic.map((t) => t.visitorId)).size;
  const productViews = currEvents.filter((e) => e.type === "product_view").length;
  const wishlistActivities = currEvents.filter((e) => e.type === "wishlist_add").length;
  const addToCartEvents = currEvents.filter((e) => e.type === "add_to_cart").length;
  const checkoutInitiations = currEvents.filter((e) => e.type === "checkout_start").length;
  const completedPurchases = validCurrOrders.length;
  const cancelledOrders = currOrders.filter((o) => o.status === "Cancelled").length;
  const pendingOrders = currOrders.filter(
    (o) => o.status === "New" || o.status === "Pending"
  ).length;
  const conversionRate = uniqueVisitors > 0 ? Math.round(completedPurchases / uniqueVisitors * 1e4) / 100 : 0;
  const prevConversionRate = prevUniqueVisitors > 0 ? Math.round(validPrevOrders.length / prevUniqueVisitors * 1e4) / 100 : 0;
  const averageOrderValue = completedPurchases > 0 ? Math.round(totalRevenue / completedPurchases) : 0;
  const prevAov = validPrevOrders.length > 0 ? Math.round(prevRevenue / validPrevOrders.length) : 0;
  const bucketCount = 7;
  const span = Math.max(1, window2.toMs - window2.fromMs);
  const bucketSpan = span / bucketCount;
  const timeline = Array.from({ length: bucketCount }, (_, i) => {
    const bStart = window2.fromMs + i * bucketSpan;
    const bEnd = i === bucketCount - 1 ? window2.toMs + 1 : window2.fromMs + (i + 1) * bucketSpan;
    const bDate = new Date(bStart);
    const label = `${bDate.toLocaleString("en-US", { month: "short" })} ${bDate.getDate()}`;
    const bOrders = validCurrOrders.filter((o) => {
      const ms = new Date(o.createdAt).getTime();
      return ms >= bStart && ms < bEnd;
    });
    const bVisits = currTraffic.filter((t) => {
      const ms = new Date(t.timestamp).getTime();
      return ms >= bStart && ms < bEnd;
    });
    return {
      label,
      revenue: bOrders.reduce((s, o) => s + o.totalAmount, 0),
      orders: bOrders.length,
      visitors: bVisits.length
    };
  });
  const statusMap = /* @__PURE__ */ new Map();
  for (const o of currOrders) {
    statusMap.set(o.status, (statusMap.get(o.status) || 0) + 1);
  }
  const statusBreakdown = Array.from(statusMap.entries()).map(([status, count]) => ({
    status,
    count
  }));
  return {
    totalRevenue,
    totalOrders: currOrders.length,
    totalCustomers: totalCustomersCount,
    totalVisitors,
    uniqueVisitors,
    productViews,
    wishlistActivities,
    addToCartEvents,
    checkoutInitiations,
    completedPurchases,
    cancelledOrders,
    pendingOrders,
    conversionRate,
    averageOrderValue,
    deltas: {
      revenue: pctDelta(totalRevenue, prevRevenue),
      orders: pctDelta(currOrders.length, prevOrders.length),
      visitors: pctDelta(totalVisitors, prevTraffic.length),
      conversionRate: pctDelta(conversionRate, prevConversionRate),
      aov: pctDelta(averageOrderValue, prevAov)
    },
    timeline,
    statusBreakdown
  };
}
function computeTrafficAnalytics(trafficEvents, analyticsEvents, orders, attributionMode = "last_touch") {
  const channelTypeForPlatform = (platform) => {
    if (platform.includes("Ads")) return "paid";
    if (platform === "Direct Traffic") return "direct";
    if (platform === "Referral Websites") return "referral";
    if (platform === "Other Sources") return "other";
    return "organic";
  };
  const rows = ALL_TRAFFIC_PLATFORMS.map((platform) => {
    const platTraffic = trafficEvents.filter((t) => t.source === platform);
    const uniqueSet = new Set(platTraffic.map((t) => t.visitorId));
    const platEvents = analyticsEvents.filter(
      (e) => attributionMode === "first_touch" ? e.firstTouchSource === platform : e.lastTouchSource === platform
    );
    const platOrders = orders.filter(
      (o) => o.status !== "Cancelled" && o.status !== "Refunded" && o.status !== "Returned" && (attributionMode === "first_touch" ? o.firstTouchSource === platform : o.lastTouchSource === platform)
    );
    const revenue = platOrders.reduce((s, o) => s + o.totalAmount, 0);
    const uniqueCount = uniqueSet.size;
    return {
      source: platform,
      channelType: channelTypeForPlatform(platform),
      totalVisitors: platTraffic.length,
      uniqueVisitors: uniqueCount,
      productViews: platEvents.filter((e) => e.type === "product_view").length,
      wishlistActions: platEvents.filter((e) => e.type === "wishlist_add").length,
      addToCartActions: platEvents.filter((e) => e.type === "add_to_cart").length,
      checkoutInitiations: platEvents.filter((e) => e.type === "checkout_start").length,
      completedOrders: platOrders.length,
      revenue,
      conversionRate: uniqueCount > 0 ? Math.round(platOrders.length / uniqueCount * 1e4) / 100 : 0
    };
  });
  const organicRows = rows.filter(
    (r) => r.channelType === "organic" || r.channelType === "direct" || r.channelType === "referral"
  );
  const paidRows = rows.filter((r) => r.channelType === "paid");
  const organicSummary = {
    visitors: organicRows.reduce((s, r) => s + r.totalVisitors, 0),
    orders: organicRows.reduce((s, r) => s + r.completedOrders, 0),
    revenue: organicRows.reduce((s, r) => s + r.revenue, 0)
  };
  const paidSummary = {
    visitors: paidRows.reduce((s, r) => s + r.totalVisitors, 0),
    orders: paidRows.reduce((s, r) => s + r.completedOrders, 0),
    revenue: paidRows.reduce((s, r) => s + r.revenue, 0)
  };
  const campMap = /* @__PURE__ */ new Map();
  for (const t of trafficEvents) {
    if (t.utmCampaign) {
      const prev = campMap.get(t.utmCampaign) || { visitors: 0, orders: 0, revenue: 0 };
      prev.visitors += 1;
      campMap.set(t.utmCampaign, prev);
    }
  }
  for (const o of orders) {
    if (o.utmCampaign && o.status !== "Cancelled" && o.status !== "Refunded" && o.status !== "Returned") {
      const prev = campMap.get(o.utmCampaign) || { visitors: 0, orders: 0, revenue: 0 };
      prev.orders += 1;
      prev.revenue += o.totalAmount;
      campMap.set(o.utmCampaign, prev);
    }
  }
  const campaigns = Array.from(campMap.entries()).map(([campaign, v]) => ({ campaign, ...v })).sort((a, b) => b.revenue - a.revenue || b.visitors - a.visitors);
  const pageMap = /* @__PURE__ */ new Map();
  const pageCount = /* @__PURE__ */ new Map();
  for (const t of trafficEvents) {
    const p = t.landingPage || "/";
    pageCount.set(p, (pageCount.get(p) || 0) + 1);
    const set = pageMap.get(p) || /* @__PURE__ */ new Set();
    set.add(t.visitorId);
    pageMap.set(p, set);
  }
  const landingPages = Array.from(pageCount.entries()).map(([page, visitors]) => ({
    page,
    visitors,
    uniqueVisitors: pageMap.get(page)?.size || 0
  })).sort((a, b) => b.visitors - a.visitors).slice(0, 10);
  return { sources: rows, organicSummary, paidSummary, campaigns, landingPages };
}
function computeVariantAnalytics(product, analyticsEvents, orders) {
  const prodEvents = analyticsEvents.filter((e) => e.productId === product.id);
  const validOrders = orders.filter(
    (o) => o.status !== "Cancelled" && o.status !== "Refunded" && o.status !== "Returned"
  );
  const colorMap = /* @__PURE__ */ new Map();
  const sizeMap = /* @__PURE__ */ new Map();
  const variantMap = /* @__PURE__ */ new Map();
  for (const v of product.variants) {
    if (!colorMap.has(v.color)) {
      colorMap.set(v.color, {
        label: v.color,
        colorHex: v.colorHex,
        views: 0,
        selections: 0,
        wishlists: 0,
        cartAdditions: 0,
        sales: 0,
        revenue: 0,
        conversionRate: 0,
        remainingStock: 0
      });
    }
    colorMap.get(v.color).remainingStock += v.stock;
    if (!sizeMap.has(v.size)) {
      sizeMap.set(v.size, {
        label: v.size,
        views: 0,
        selections: 0,
        wishlists: 0,
        cartAdditions: 0,
        sales: 0,
        revenue: 0,
        conversionRate: 0,
        remainingStock: 0
      });
    }
    sizeMap.get(v.size).remainingStock += v.stock;
    variantMap.set(v.id, {
      variantId: v.id,
      sku: v.sku,
      color: v.color,
      colorHex: v.colorHex,
      size: v.size,
      views: 0,
      selections: 0,
      wishlists: 0,
      cartAdditions: 0,
      sales: 0,
      revenue: 0,
      conversionRate: 0,
      remainingStock: v.stock
    });
  }
  for (const e of prodEvents) {
    const colorRow = e.color ? colorMap.get(e.color) : void 0;
    const sizeRow = e.size ? sizeMap.get(e.size) : void 0;
    const varRow = e.variantId ? variantMap.get(e.variantId) : void 0;
    if (e.type === "product_view") {
      if (colorRow) colorRow.views += 1;
      if (sizeRow) sizeRow.views += 1;
      if (varRow) varRow.views += 1;
    } else if (e.type === "color_select") {
      if (colorRow) {
        colorRow.selections += 1;
        colorRow.views += 1;
      }
      if (varRow) varRow.selections += 1;
    } else if (e.type === "size_select") {
      if (sizeRow) {
        sizeRow.selections += 1;
        sizeRow.views += 1;
      }
      if (varRow) varRow.selections += 1;
    } else if (e.type === "wishlist_add") {
      if (colorRow) colorRow.wishlists += 1;
      if (sizeRow) sizeRow.wishlists += 1;
      if (varRow) varRow.wishlists += 1;
    } else if (e.type === "add_to_cart") {
      const qty = e.quantity || 1;
      if (colorRow) colorRow.cartAdditions += qty;
      if (sizeRow) sizeRow.cartAdditions += qty;
      if (varRow) varRow.cartAdditions += qty;
    }
  }
  for (const order of validOrders) {
    for (const item of order.items) {
      if (item.productId !== product.id) continue;
      const colorRow = colorMap.get(item.color);
      const sizeRow = sizeMap.get(item.size);
      const varRow = variantMap.get(item.variantId);
      if (colorRow) {
        colorRow.sales += item.quantity;
        colorRow.revenue += item.lineTotal;
      }
      if (sizeRow) {
        sizeRow.sales += item.quantity;
        sizeRow.revenue += item.lineTotal;
      }
      if (varRow) {
        varRow.sales += item.quantity;
        varRow.revenue += item.lineTotal;
      }
    }
  }
  const finalize = (list) => list.map((r) => {
    const denom = Math.max(r.views, r.selections, r.sales);
    return {
      ...r,
      conversionRate: denom > 0 ? Math.round(r.sales / denom * 1e4) / 100 : 0
    };
  });
  const byColor = finalize(Array.from(colorMap.values())).sort((a, b) => b.sales - a.sales || b.views - a.views);
  const bySize = finalize(Array.from(sizeMap.values())).sort((a, b) => b.sales - a.sales || b.selections - a.selections);
  const byVariant = finalize(Array.from(variantMap.values())).sort((a, b) => b.sales - a.sales || b.cartAdditions - a.cartAdditions);
  const pickTop = (arr, score, format) => {
    if (arr.length === 0) return "\u2014";
    const sorted = [...arr].sort((a, b) => score(b) - score(a));
    return score(sorted[0]) > 0 ? format(sorted[0]) : "No events yet";
  };
  return {
    byColor,
    bySize,
    byVariant,
    leaders: {
      mostViewedColor: pickTop(byColor, (r) => r.views, (r) => `${r.label} (${r.views})`),
      mostSelectedColor: pickTop(byColor, (r) => r.selections, (r) => `${r.label} (${r.selections})`),
      mostWishlistedColor: pickTop(byColor, (r) => r.wishlists, (r) => `${r.label} (${r.wishlists})`),
      mostViewedSize: pickTop(bySize, (r) => r.views, (r) => `${r.label} (${r.views})`),
      mostSelectedSize: pickTop(bySize, (r) => r.selections, (r) => `${r.label} (${r.selections})`),
      mostWishlistedSize: pickTop(bySize, (r) => r.wishlists, (r) => `${r.label} (${r.wishlists})`),
      mostAddedVariant: pickTop(byVariant, (r) => r.cartAdditions, (r) => `${r.color} / ${r.size} (${r.cartAdditions})`),
      mostPurchasedVariant: pickTop(byVariant, (r) => r.sales, (r) => `${r.color} / ${r.size} (${r.sales})`),
      topConversionVariant: pickTop(byVariant, (r) => r.conversionRate, (r) => `${r.color} / ${r.size} (${r.conversionRate}%)`)
    }
  };
}
function computeCustomerBehavior(products, categories, analyticsEvents, orders) {
  const validOrders = orders.filter(
    (o) => o.status !== "Cancelled" && o.status !== "Refunded" && o.status !== "Returned"
  );
  const rows = products.map((p) => {
    const evs = analyticsEvents.filter((e) => e.productId === p.id);
    const viewEvs = evs.filter((e) => e.type === "product_view");
    const uniqueViewers = new Set(viewEvs.map((e) => e.visitorId)).size;
    const views = viewEvs.length;
    const repeatViews = Math.max(0, views - uniqueViewers);
    const wishlists = evs.filter((e) => e.type === "wishlist_add").length;
    const addToCart = evs.filter((e) => e.type === "add_to_cart").reduce((s, e) => s + (e.quantity || 1), 0);
    const removeFromCart = evs.filter((e) => e.type === "remove_from_cart").reduce((s, e) => s + (e.quantity || 1), 0);
    let purchases = 0;
    let revenue = 0;
    for (const o of validOrders) {
      for (const item of o.items) {
        if (item.productId === p.id) {
          purchases += item.quantity;
          revenue += item.lineTotal;
        }
      }
    }
    const abandonmentRate = addToCart > 0 ? Math.max(0, Math.round((addToCart - purchases) / addToCart * 1e3) / 10) : 0;
    const conversionRate = views > 0 ? Math.round(purchases / views * 1e4) / 100 : 0;
    return {
      productId: p.id,
      productName: p.name,
      categoryId: p.categoryId,
      views,
      repeatViews,
      wishlists,
      addToCart,
      removeFromCart,
      purchases,
      revenue,
      abandonmentRate,
      conversionRate
    };
  });
  const catMap = /* @__PURE__ */ new Map();
  for (const c of categories) {
    catMap.set(c.id, { categoryId: c.id, categoryName: c.name, views: 0, wishlists: 0, orders: 0, revenue: 0 });
  }
  for (const r of rows) {
    const c = catMap.get(r.categoryId);
    if (c) {
      c.views += r.views;
      c.wishlists += r.wishlists;
      c.orders += r.purchases;
      c.revenue += r.revenue;
    }
  }
  return {
    products: rows,
    mostViewed: [...rows].sort((a, b) => b.views - a.views).slice(0, 6),
    mostWishlisted: [...rows].sort((a, b) => b.wishlists - a.wishlists).slice(0, 6),
    mostAddedToCart: [...rows].sort((a, b) => b.addToCart - a.addToCart).slice(0, 6),
    mostPurchased: [...rows].sort((a, b) => b.purchases - a.purchases).slice(0, 6),
    mostAbandoned: [...rows].filter((r) => r.addToCart > 0).sort((a, b) => b.abandonmentRate - a.abandonmentRate).slice(0, 6),
    highViewsLowSales: [...rows].filter((r) => r.views >= 3).sort((a, b) => a.conversionRate - b.conversionRate || b.views - a.views).slice(0, 6),
    categoryAttention: Array.from(catMap.values()).sort((a, b) => b.views - a.views)
  };
}
var ROLE_PERMISSIONS = {
  "Super Admin": [
    "analytics:read",
    "products:write",
    "combos:write",
    "categories:write",
    "orders:read",
    "orders:write",
    "payments:verify",
    "inventory:write",
    "wholesalers:read",
    "wholesalers:write",
    "customers:read",
    "customers:write",
    "marketing:write",
    "reviews:read",
    "reviews:write",
    "reports:export",
    "settings:write",
    "team:write"
  ],
  Admin: [
    "analytics:read",
    "products:write",
    "combos:write",
    "categories:write",
    "orders:read",
    "orders:write",
    "payments:verify",
    "inventory:write",
    "wholesalers:read",
    "wholesalers:write",
    "customers:read",
    "customers:write",
    "marketing:write",
    "reviews:read",
    "reviews:write",
    "reports:export",
    "settings:write"
  ],
  "Product Manager": [
    "analytics:read",
    "products:write",
    "combos:write",
    "categories:write",
    "inventory:write",
    "wholesalers:read",
    "wholesalers:write"
  ],
  "Order Manager": [
    "analytics:read",
    "orders:read",
    "orders:write",
    "payments:verify",
    "inventory:write",
    "wholesalers:read",
    "reports:export"
  ],
  "Marketing Manager": ["analytics:read", "combos:write", "marketing:write", "reports:export"],
  "Customer Support": [
    "orders:read",
    "orders:write",
    "customers:read",
    "customers:write",
    "reviews:read",
    "reviews:write"
  ]
};
function hasPermission(role, permission) {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}
function escapeCsvCell(value) {
  let str = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
function generateCsvReport(rows, columns) {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(",");
  const dataLines = rows.map(
    (row) => columns.map((c) => escapeCsvCell(row[c.key])).join(",")
  );
  return [headerLine, ...dataLines].join("\r\n");
}
function escapeXml(value) {
  let str = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function generateExcelXmlReport(sheetName, rows, columns) {
  const safeSheet = escapeXml(sheetName.slice(0, 31));
  const headerXml = columns.map((c) => `<Cell><Data ss:Type="String">${escapeXml(c.header)}</Data></Cell>`).join("");
  const rowsXml = rows.map((row) => {
    const cells = columns.map((c) => {
      const val = row[c.key];
      if (typeof val === "number" && Number.isFinite(val)) {
        return `<Cell><Data ss:Type="Number">${val}</Data></Cell>`;
      }
      return `<Cell><Data ss:Type="String">${escapeXml(val)}</Data></Cell>`;
    }).join("");
    return `<Row>${cells}</Row>`;
  }).join("");
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${safeSheet}">
    <Table>
      <Row>${headerXml}</Row>
      ${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`;
}
function sanitizeImageUrl(url) {
  const raw = url || "";
  if (/[\u0000-\u001F\u007F]/.test(raw)) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.startsWith("/\\")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}
var WOMENS_CATEGORY_ID = "cat-womens";
var WOMENS_SUBCATEGORIES = [
  "Women's Clothing",
  "Saree",
  "Three Piece",
  "Kurti & Tunics",
  "Tops & T-Shirts",
  "Dresses & Gowns",
  "Jeans & Pants",
  "Leggings",
  "Hijab & Scarves",
  "Women's Shoes",
  "Handbags",
  "Women's Watches",
  "Jewelry",
  "Cosmetics & Beauty",
  "Skincare",
  "Women's Accessories"
];
function formatBDT(amount) {
  return `\u09F3${Math.round(amount).toLocaleString("en-US")}`;
}
function sanitizeSafeActionUrl(rawUrl) {
  const raw = rawUrl || "";
  if (/[\u0000-\u001F\u007F]/.test(raw)) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.startsWith("/\\")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}
function sanitizeHexColor(raw, fallback) {
  const clean = String(raw || "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(clean) || /^#[0-9A-Fa-f]{3}$/.test(clean) ? clean : fallback;
}
function isWithinScheduleWindow(startsAt, endsAt, nowMs = Date.now()) {
  if (startsAt) {
    const s = new Date(startsAt).getTime();
    if (Number.isFinite(s) && nowMs < s) return false;
  }
  if (endsAt) {
    const e = new Date(endsAt).getTime();
    if (Number.isFinite(e) && nowMs > e) return false;
  }
  return true;
}
function buildDefaultAnnouncement(settings) {
  return {
    id: "ann-v1",
    version: 1,
    enabled: Boolean(settings.announcementBar?.trim()),
    text: settings.announcementBar || `Nationwide courier delivery across Bangladesh \xB7 Inside Dhaka \u09F3${settings.insideDhakaCharge} \xB7 Outside Dhaka \u09F3${settings.outsideDhakaCharge}`,
    promoMessage: "",
    promoCode: "BRELVANO10",
    insideDhakaCharge: settings.insideDhakaCharge,
    outsideDhakaCharge: settings.outsideDhakaCharge,
    freeShippingThreshold: settings.freeShippingThreshold,
    backgroundColor: "#141414",
    textColor: "#C5A059",
    startsAt: null,
    endsAt: null,
    status: "published",
    publishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function resolveActiveAnnouncement(settings, nowMs = Date.now()) {
  const cfg = settings.announcementConfig || buildDefaultAnnouncement(settings);
  if (!cfg.enabled || cfg.status !== "published") return null;
  if (!cfg.text?.trim()) return null;
  if (!isWithinScheduleWindow(cfg.startsAt, cfg.endsAt, nowMs)) return null;
  return cfg;
}
function resolveActivePopup(popups, globalEnabled = true, nowMs = Date.now()) {
  if (!globalEnabled) return null;
  const eligible = popups.filter(
    (p) => p.status === "published" && Boolean(p.title?.trim()) && isWithinScheduleWindow(p.startsAt, p.endsAt, nowMs)
  ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return eligible[0] || null;
}

// server/models/index.ts
import mongoose, { Schema } from "mongoose";
var BRELVANO_MONGOOSE_COLLECTIONS = [
  "users",
  "products",
  "categories",
  "subcategories",
  "orders",
  "payments",
  "coupons",
  "reviews",
  "wishlists",
  "addresses",
  "notifications",
  "auditLogs",
  "carts",
  "inventoryTransactions",
  "campaigns",
  "storeSettings",
  "popups",
  "deviceTokens",
  "sessions",
  "mobileApiKeys"
];
var addressSubSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 150 },
    district: { type: String, required: true, trim: true, maxlength: 80 },
    area: { type: String, required: true, trim: true, maxlength: 120 },
    streetAddress: { type: String, required: true, trim: true, maxlength: 250 },
    postalCode: { type: String, trim: true, maxlength: 20 }
  },
  { _id: false }
);
var productVariantSubSchema = new Schema(
  {
    id: { type: String, required: true },
    color: { type: String, required: true, trim: true },
    colorHex: { type: String, required: true, trim: true },
    size: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true },
    stock: { type: Number, required: true, min: 0 },
    priceAdjustment: { type: Number, default: 0 },
    image: { type: String },
    available: { type: Boolean, default: true }
  },
  { _id: false }
);
var userSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: [
        "Customer",
        "Super Admin",
        "Admin",
        "Product Manager",
        "Order Manager",
        "Marketing Manager",
        "Customer Support"
      ],
      default: "Customer",
      index: true
    },
    status: { type: String, enum: ["Active", "Suspended"], default: "Active", index: true },
    group: { type: String, enum: ["Standard", "VIP", "Wholesale"], default: "Standard" },
    emailVerified: { type: Boolean, default: false },
    wishlistProductIds: { type: [String], default: [] },
    addresses: { type: [addressSubSchema], default: [] },
    lastLoginAt: { type: String },
    deletedAt: { type: Date, default: null, index: true }
  },
  { timestamps: true, collection: "users" }
);
var productSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, trim: true, index: true },
    sku: { type: String, required: true, unique: true, trim: true, index: true },
    brand: { type: String, default: "Brelvano", trim: true, index: true },
    categoryRef: { type: Schema.Types.ObjectId, ref: "Category", index: true },
    categoryId: { type: String, required: true, index: true },
    subcategory: { type: String, required: true, trim: true, index: true },
    description: { type: String, required: true, maxlength: 4e3 },
    regularPrice: { type: Number, required: true, min: 0 },
    discountedPrice: { type: Number, required: true, min: 0, index: true },
    images: { type: [String], default: [] },
    variants: { type: [productVariantSubSchema], default: [] },
    specifications: { type: Schema.Types.Mixed, default: {} },
    sizeSelectionEnabled: { type: Boolean, default: true },
    status: { type: String, enum: ["Active", "Draft", "Archived"], default: "Active", index: true },
    featured: { type: Boolean, default: false, index: true },
    newArrival: { type: Boolean, default: false, index: true },
    bestSeller: { type: Boolean, default: false, index: true },
    trending: { type: Boolean, default: false },
    specialOffer: { type: Boolean, default: false },
    ratingAverage: { type: Number, default: 0, min: 0, max: 5, index: true },
    ratingCount: { type: Number, default: 0, min: 0 },
    deletedAt: { type: Date, default: null, index: true }
  },
  { timestamps: true, collection: "products" }
);
productSchema.index({ categoryId: 1, subcategory: 1, status: 1, discountedPrice: 1 });
productSchema.index({ name: "text", description: "text", brand: "text", subcategory: "text", sku: "text" });
var categorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, default: "", maxlength: 500 },
    parentId: { type: String, default: null },
    subcategories: { type: [String], default: [] },
    displayOrder: { type: Number, default: 0, index: true },
    featured: { type: Boolean, default: false },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active", index: true },
    image: { type: String },
    bannerImage: { type: String }
  },
  { timestamps: true, collection: "categories" }
);
var subcategorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    categoryRef: { type: Schema.Types.ObjectId, ref: "Category", index: true },
    categoryId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
    displayOrder: { type: Number, default: 0 }
  },
  { timestamps: true, collection: "subcategories" }
);
subcategorySchema.index({ categoryId: 1, slug: 1 }, { unique: true });
var orderSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    orderNumber: { type: String, required: true, unique: true, uppercase: true, index: true },
    userRef: { type: Schema.Types.ObjectId, ref: "User", index: true },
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
    paymentMethod: { type: String, enum: ["Cash on Delivery", "bKash", "Nagad", "Card"], required: true },
    paymentStatus: {
      type: String,
      enum: ["Unpaid", "Pending Verification", "Paid", "Failed", "Refunded"],
      default: "Unpaid",
      index: true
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
        "New",
        "Pending",
        "Confirmed",
        "Processing",
        "Packed",
        "Shipped",
        "Out for Delivery",
        "Delivered",
        "Cancelled",
        "Returned",
        "Refunded"
      ],
      default: "New",
      index: true
    },
    deliveryZone: { type: String, enum: ["Inside Dhaka", "Outside Dhaka"], required: true },
    courierName: { type: String, default: "Steadfast Express" },
    trackingCode: { type: String, required: true, index: true },
    trackingUrl: { type: String },
    shippedAt: { type: String },
    deliveredAt: { type: String },
    estimatedDeliveryDate: { type: String },
    customerNote: { type: String, maxlength: 500 },
    internalNote: { type: String, maxlength: 1e3 },
    inventoryDeducted: { type: Boolean, default: true },
    inventoryRestocked: { type: Boolean, default: false },
    sessionId: { type: String, index: true },
    firstTouchSource: { type: String, default: "Direct Traffic" },
    lastTouchSource: { type: String, default: "Direct Traffic" },
    utmCampaign: { type: String },
    idempotencyKey: { type: String, sparse: true, unique: true },
    statusHistory: { type: [Schema.Types.Mixed], default: [] }
  },
  { timestamps: true, collection: "orders" }
);
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ customerEmail: 1, createdAt: -1 });
orderSchema.index({ customerPhone: 1, createdAt: -1 });
var paymentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    orderId: { type: String, required: true, index: true },
    orderRef: { type: Schema.Types.ObjectId, ref: "Order", index: true },
    orderNumber: { type: String, required: true, index: true },
    idempotencyKey: { type: String, required: true, unique: true },
    provider: { type: String, enum: ["Cash on Delivery", "bKash", "Nagad", "Card"], required: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "BDT" },
    status: {
      type: String,
      enum: ["Unpaid", "Pending Verification", "Paid", "Failed", "Refunded"],
      default: "Pending Verification",
      index: true
    },
    providerTransactionId: { type: String, sparse: true, index: true },
    verifiedOnServer: { type: Boolean, default: false },
    verifiedAt: { type: Date },
    verifiedBy: { type: String },
    auditNote: { type: String, maxlength: 500 }
  },
  { timestamps: true, collection: "payments" }
);
var couponSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    type: { type: String, enum: ["percentage", "fixed"], required: true },
    value: { type: Number, required: true, min: 0 },
    minOrderAmount: { type: Number, default: 0, min: 0 },
    maxDiscount: { type: Number, min: 0 },
    usageLimit: { type: Number, default: 1e3, min: 0 },
    perCustomerLimit: { type: Number, default: 0, min: 0 },
    usedCount: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true, index: true },
    expiresAt: { type: String, required: true, index: true }
  },
  { timestamps: true, collection: "coupons" }
);
var reviewSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    productRef: { type: Schema.Types.ObjectId, ref: "Product", index: true },
    productId: { type: String, required: true, index: true },
    userRef: { type: Schema.Types.ObjectId, ref: "User" },
    userId: { type: String, default: null },
    orderNumber: { type: String, uppercase: true, trim: true, index: true },
    customerName: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    comment: { type: String, required: true, trim: true, maxlength: 1500 },
    verifiedPurchase: { type: Boolean, default: false },
    status: { type: String, enum: ["Pending", "Approved", "Rejected"], default: "Approved", index: true },
    adminReply: { type: String, maxlength: 1e3 }
  },
  { timestamps: true, collection: "reviews" }
);
reviewSchema.index({ productId: 1, status: 1, createdAt: -1 });
reviewSchema.index(
  { productId: 1, orderNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { orderNumber: { $type: "string", $gt: "" } }
  }
);
var wishlistSchema = new Schema(
  {
    userRef: { type: Schema.Types.ObjectId, ref: "User" },
    userId: { type: String, required: true, unique: true, index: true },
    productIds: { type: [String], default: [] }
  },
  { timestamps: true, collection: "wishlists" }
);
var addressCollectionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    userRef: { type: Schema.Types.ObjectId, ref: "User", index: true },
    userId: { type: String, required: true, index: true },
    label: { type: String, default: "Primary", maxlength: 40 },
    isDefault: { type: Boolean, default: false },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    district: { type: String, required: true, trim: true },
    area: { type: String, required: true, trim: true },
    streetAddress: { type: String, required: true, trim: true },
    postalCode: { type: String, trim: true }
  },
  { timestamps: true, collection: "addresses" }
);
var notificationSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    channel: { type: String, enum: ["Email", "SMS", "System", "Push"], default: "Email" },
    category: { type: String, required: true, index: true },
    recipient: { type: String, required: true, index: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, enum: ["Logged", "Dispatched", "Failed"], default: "Logged" },
    provider: { type: String },
    messageId: { type: String },
    error: { type: String },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 }
  },
  { collection: "notifications" }
);
var auditLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    adminEmail: { type: String, required: true, index: true },
    adminRole: { type: String, required: true },
    action: { type: String, required: true, index: true },
    target: { type: String, required: true },
    requestId: { type: String },
    ip: { type: String },
    timestamp: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 365 }
  },
  { collection: "auditLogs" }
);
auditLogSchema.index({ adminEmail: 1, timestamp: -1 });
var cartSchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, index: true },
    email: { type: String, lowercase: true, trim: true },
    items: { type: [Schema.Types.Mixed], default: [] },
    converted: { type: Boolean, default: false, index: true },
    updatedAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 }
  },
  { collection: "carts" }
);
var inventoryTransactionSchema = new Schema(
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
    actor: { type: String, required: true },
    transactionType: {
      type: String,
      enum: [
        "Purchase Received",
        "Customer Sale",
        "Combo Sale",
        "Customer Return",
        "Order Cancellation",
        "Stock Adjustment",
        "Damaged Stock",
        "Supplier Return"
      ],
      index: true
    },
    quantityAdded: { type: Number, min: 0 },
    quantityDeducted: { type: Number, min: 0 },
    relatedOrderId: { type: String, index: true },
    relatedPurchaseId: { type: String, index: true },
    relatedComboId: { type: String, index: true },
    wholesalerId: { type: String, index: true },
    unitCost: { type: Number, min: 0 },
    notes: { type: String, maxlength: 500 }
  },
  { timestamps: true, collection: "inventoryTransactions" }
);
inventoryTransactionSchema.index({ productId: 1, variantId: 1, createdAt: -1 });
inventoryTransactionSchema.index({ transactionType: 1, createdAt: -1 });
var campaignSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ["Flash Sale", "Discount Campaign", "Free Shipping", "Promo Banner"],
      required: true
    },
    headline: { type: String, required: true },
    subtitle: { type: String, default: "" },
    badgeText: { type: String, default: "" },
    utmCampaign: { type: String, index: true },
    active: { type: Boolean, default: true, index: true },
    startsAt: { type: String, required: true },
    endsAt: { type: String, required: true }
  },
  { timestamps: true, collection: "campaigns" }
);
var storeSettingsSchema = new Schema(
  {
    _key: { type: String, required: true, unique: true, default: "singleton" },
    data: { type: Schema.Types.Mixed, required: true }
  },
  { timestamps: true, collection: "storeSettings" }
);
var popupCampaignSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: "", maxlength: 1e3 },
    offerText: { type: String, default: "", maxlength: 160 },
    couponCode: { type: String, default: "", trim: true, maxlength: 40 },
    bannerImage: { type: String, default: "" },
    ctaText: { type: String, required: true, trim: true, maxlength: 60 },
    ctaUrl: { type: String, required: true, trim: true, maxlength: 500 },
    delaySeconds: { type: Number, default: 2, min: 0, max: 60 },
    frequency: {
      type: String,
      enum: ["once_per_session", "once_per_visitor", "every_24h", "always"],
      default: "once_per_session"
    },
    deviceTarget: {
      type: String,
      enum: ["both", "desktop", "mobile"],
      default: "both"
    },
    startsAt: { type: String, default: null },
    endsAt: { type: String, default: null },
    status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true }
  },
  { collection: "popups" }
);
var deviceTokenSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    pushToken: { type: String, required: true, unique: true, index: true },
    platform: {
      type: String,
      enum: ["android", "ios", "flutter", "react-native", "web-hybrid"],
      required: true
    },
    deviceName: { type: String },
    appVersion: { type: String },
    userId: { type: String, default: null, index: true },
    email: { type: String, lowercase: true },
    active: { type: Boolean, default: true, index: true }
  },
  { timestamps: true, collection: "deviceTokens" }
);
var sessionSchema = new Schema(
  {
    sid: { type: String, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    subjectId: { type: String, required: true, index: true },
    email: { type: String, required: true, lowercase: true },
    kind: { type: String, enum: ["customer", "admin"], required: true },
    role: { type: String },
    expiresAt: { type: Date, required: true, expires: 0 }
  },
  { timestamps: true, collection: "sessions" }
);
var mobileApiKeySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    platform: {
      type: String,
      enum: ["android", "ios", "flutter", "react-native", "web-hybrid"],
      required: true
    },
    keyPrefix: { type: String, required: true },
    keyHash: { type: String, required: true, unique: true, index: true },
    active: { type: Boolean, default: true, index: true },
    lastUsedAt: { type: String },
    createdBy: { type: String, required: true }
  },
  { timestamps: true, collection: "mobileApiKeys" }
);
var adminUserSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    role: {
      type: String,
      enum: [
        "Super Admin",
        "Admin",
        "Product Manager",
        "Order Manager",
        "Marketing Manager",
        "Customer Support"
      ],
      required: true,
      index: true
    },
    passwordHash: { type: String, default: "" },
    active: { type: Boolean, default: true, index: true },
    lastLoginAt: { type: String }
  },
  { timestamps: true, collection: "adminUsers" }
);
var trafficEventSchema = new Schema(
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
    landingPage: { type: String, default: "/" },
    timestamp: { type: String, required: true, index: true }
  },
  { collection: "trafficEvents" }
);
var analyticsEventSchema = new Schema(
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
    timestamp: { type: String, required: true, index: true }
  },
  { collection: "analyticsEvents" }
);
var newsletterSubscriberSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    subscribedAt: { type: String, required: true },
    source: { type: String, default: "Homepage" }
  },
  { collection: "newsletterSubscribers" }
);
var loginHistorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    email: { type: String, required: true, lowercase: true, index: true },
    role: { type: String, required: true },
    success: { type: Boolean, required: true },
    timestamp: { type: String, required: true, index: true },
    userAgent: { type: String }
  },
  { collection: "loginHistory" }
);
var systemMetaSchema = new Schema(
  {
    _key: { type: String, required: true, unique: true, default: "singleton" },
    adminClaimed: { type: Boolean, default: false },
    seededAt: { type: String, default: () => (/* @__PURE__ */ new Date()).toISOString() },
    migratedAt: { type: String }
  },
  { timestamps: true, collection: "systemMeta" }
);
var passwordResetTokenSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    expiresAt: { type: Date, required: true, expires: 0 }
  },
  { timestamps: true, collection: "passwordResetTokens" }
);
var mediaAssetSchema = new Schema(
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
    storageProvider: { type: String, enum: ["cloudinary", "local"], required: true },
    uploadedBy: { type: String, required: true },
    createdAt: { type: String, required: true }
  },
  { collection: "mediaAssets" }
);
var comboItemSubSchema = new Schema(
  {
    productId: { type: String, required: true },
    variantId: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    productName: { type: String },
    variantLabel: { type: String },
    sku: { type: String }
  },
  { _id: false }
);
var comboSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, default: "", maxlength: 3e3 },
    image: { type: String, default: "" },
    items: { type: [comboItemSubSchema], required: true },
    regularPrice: { type: Number, required: true, min: 0 },
    discountedPrice: { type: Number, required: true, min: 0 },
    discountPercentage: { type: Number, default: 0, min: 0, max: 100 },
    active: { type: Boolean, default: true, index: true },
    featured: { type: Boolean, default: false, index: true },
    startsAt: { type: String, default: null },
    endsAt: { type: String, default: null },
    deletedAt: { type: Date, default: null, index: true }
  },
  { timestamps: true, collection: "combos" }
);
var wholesalerSchema = new Schema(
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
    notes: { type: String, trim: true, maxlength: 1e3 },
    active: { type: Boolean, default: true, index: true }
  },
  { timestamps: true, collection: "wholesalers" }
);
var purchaseItemSubSchema = new Schema(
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
    note: { type: String, maxlength: 300 }
  },
  { _id: false }
);
var purchaseSchema = new Schema(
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
      enum: ["Draft", "Pending", "Partially Received", "Received", "Cancelled"],
      default: "Draft",
      index: true
    },
    invoiceAttachment: { type: String },
    notes: { type: String, maxlength: 1e3 },
    receiveLogs: { type: [Schema.Types.Mixed], default: [] },
    createdBy: { type: String, required: true }
  },
  { timestamps: true, collection: "purchases" }
);
purchaseSchema.index({ wholesalerId: 1, purchaseDate: -1 });
var supplierPaymentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    wholesalerId: { type: String, required: true, index: true },
    purchaseId: { type: String, index: true },
    purchaseNumber: { type: String },
    amount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ["Cash", "Bank Transfer", "bKash", "Nagad", "Cheque", "Other"],
      required: true
    },
    reference: { type: String, maxlength: 120 },
    paymentDate: { type: String, required: true, index: true },
    note: { type: String, maxlength: 400 },
    recordedBy: { type: String, required: true }
  },
  { timestamps: true, collection: "supplierPayments" }
);
var purchaseLotSchema = new Schema(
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
    receivedAt: { type: String, required: true, index: true }
  },
  { collection: "purchaseLots" }
);
purchaseLotSchema.index({ variantId: 1, remainingQuantity: 1, receivedAt: 1 });
var orderStatusHistorySchema = new Schema(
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
    timestamp: { type: String, required: true, index: true }
  },
  { collection: "orderStatusHistory" }
);
function getOrCreateModel(name, schema) {
  return mongoose.models[name] || mongoose.model(name, schema);
}
var UserModel = getOrCreateModel("User", userSchema);
var ProductModel = getOrCreateModel("Product", productSchema);
var CategoryModel = getOrCreateModel("Category", categorySchema);
var SubcategoryModel = getOrCreateModel("Subcategory", subcategorySchema);
var OrderModel = getOrCreateModel("Order", orderSchema);
var PaymentModel = getOrCreateModel("Payment", paymentSchema);
var CouponModel = getOrCreateModel("Coupon", couponSchema);
var ReviewModel = getOrCreateModel("Review", reviewSchema);
var WishlistModel = getOrCreateModel("Wishlist", wishlistSchema);
var AddressModel = getOrCreateModel("Address", addressCollectionSchema);
var NotificationModel = getOrCreateModel("Notification", notificationSchema);
var AuditLogModel = getOrCreateModel("AuditLog", auditLogSchema);
var CartModel = getOrCreateModel("Cart", cartSchema);
var InventoryTransactionModel = getOrCreateModel(
  "InventoryTransaction",
  inventoryTransactionSchema
);
var CampaignModel = getOrCreateModel("Campaign", campaignSchema);
var StoreSettingsModel = getOrCreateModel("StoreSettings", storeSettingsSchema);
var PopupCampaignModel = getOrCreateModel("PopupCampaign", popupCampaignSchema);
var DeviceTokenModel = getOrCreateModel("DeviceToken", deviceTokenSchema);
var SessionModel = getOrCreateModel("Session", sessionSchema);
var MobileApiKeyModel = getOrCreateModel("MobileApiKey", mobileApiKeySchema);
var AdminUserModel = getOrCreateModel("AdminUser", adminUserSchema);
var TrafficEventModel = getOrCreateModel("TrafficEvent", trafficEventSchema);
var AnalyticsEventModel = getOrCreateModel("AnalyticsEvent", analyticsEventSchema);
var NewsletterSubscriberModel = getOrCreateModel(
  "NewsletterSubscriber",
  newsletterSubscriberSchema
);
var LoginHistoryModel = getOrCreateModel("LoginHistory", loginHistorySchema);
var SystemMetaModel = getOrCreateModel("SystemMeta", systemMetaSchema);
var PasswordResetTokenModel = getOrCreateModel(
  "PasswordResetToken",
  passwordResetTokenSchema
);
var MediaAssetModel = getOrCreateModel("MediaAsset", mediaAssetSchema);
var ComboModel = getOrCreateModel("Combo", comboSchema);
var WholesalerModel = getOrCreateModel("Wholesaler", wholesalerSchema);
var PurchaseModel = getOrCreateModel("Purchase", purchaseSchema);
var SupplierPaymentModel = getOrCreateModel("SupplierPayment", supplierPaymentSchema);
var PurchaseLotModel = getOrCreateModel("PurchaseLot", purchaseLotSchema);
var OrderStatusHistoryModel = getOrCreateModel("OrderStatusHistory", orderStatusHistorySchema);
var ALL_MONGOOSE_MODELS = {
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
  mobileApiKeys: MobileApiKeyModel
};
var EXTENDED_MONGOOSE_MODELS = {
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
  orderStatusHistory: OrderStatusHistoryModel
};

// server/services/mongoLifecycle.ts
import mongoose2 from "mongoose";
var globalForMongo = globalThis;
function getGlobalMongoCache() {
  if (!globalForMongo.__brelvanoMongo) {
    globalForMongo.__brelvanoMongo = {
      connectPromise: null,
      indexesEnsured: false
    };
  }
  return globalForMongo.__brelvanoMongo;
}
function sanitizeDatabaseError(err) {
  const raw = err instanceof Error ? err.message : String(err || "Database unavailable");
  return raw.replace(/mongodb(\+srv)?:\/\/[^\s)]+/gi, "[mongodb-uri-redacted]").replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "[ip-redacted]").slice(0, 220);
}
function isTransientMongoError(err) {
  if (!err || typeof err !== "object") return false;
  const labels = err.errorLabels;
  if (Array.isArray(labels) && (labels.includes("TransientTransactionError") || labels.includes("UnknownTransactionCommitResult"))) {
    return true;
  }
  const msg = err instanceof Error ? err.message : "";
  return msg.includes("WriteConflict") || msg.includes("TransientTransactionError");
}
var MongoLifecycleManager = class {
  constructor() {
    this.state = "disconnected";
    this.lastSuccessfulConnectionAt = null;
    this.lastHealthCheckAt = (/* @__PURE__ */ new Date()).toISOString();
    this.lastError = null;
    this.listenersAttached = false;
    this.transactionsSupportedFlag = false;
    this.replicaSetChecked = false;
    this.reconnectAttempts = 0;
  }
  attachListeners() {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    mongoose2.connection.on("connected", () => {
      this.state = "connected";
      this.lastSuccessfulConnectionAt = (/* @__PURE__ */ new Date()).toISOString();
      this.lastError = null;
    });
    mongoose2.connection.on("connecting", () => {
      this.state = "connecting";
    });
    mongoose2.connection.on("disconnected", () => {
      this.transactionsSupportedFlag = false;
      getGlobalMongoCache().indexesEnsured = false;
      if (this.state !== "error") {
        this.state = "disconnected";
      }
    });
    mongoose2.connection.on("error", (err) => {
      this.state = "error";
      this.transactionsSupportedFlag = false;
      this.lastError = sanitizeDatabaseError(err);
    });
  }
  async detectReplicaSetSupport() {
    if (mongoose2.connection.readyState !== 1 || !mongoose2.connection.db) {
      this.transactionsSupportedFlag = false;
      this.replicaSetChecked = false;
      return false;
    }
    try {
      const hello = await mongoose2.connection.db.admin().command({ hello: 1 });
      this.transactionsSupportedFlag = Boolean(hello?.setName || hello?.msg === "isdbgrid");
    } catch {
      this.transactionsSupportedFlag = false;
    }
    this.replicaSetChecked = true;
    return this.transactionsSupportedFlag;
  }
  async connect(overrideUri, overrideDbName) {
    const cfg = getServerConfig();
    const uri = (overrideUri ?? cfg.database.mongodbUri).trim();
    const dbName = (overrideDbName ?? cfg.database.dbName) || "brelvano";
    const cache = getGlobalMongoCache();
    if (!uri) {
      this.state = "disconnected";
      this.lastError = null;
      this.transactionsSupportedFlag = false;
      return false;
    }
    if (mongoose2.connection.readyState === 1) {
      this.state = "connected";
      return true;
    }
    if (cache.connectPromise) {
      return cache.connectPromise;
    }
    this.attachListeners();
    this.state = "connecting";
    this.lastError = null;
    cache.connectPromise = (async () => {
      try {
        await mongoose2.connect(uri, {
          dbName,
          maxPoolSize: 10,
          minPoolSize: 0,
          serverSelectionTimeoutMS: 4500,
          connectTimeoutMS: 4500,
          socketTimeoutMS: 2e4,
          retryWrites: true
        });
        this.state = "connected";
        this.lastSuccessfulConnectionAt = (/* @__PURE__ */ new Date()).toISOString();
        this.lastHealthCheckAt = this.lastSuccessfulConnectionAt;
        this.lastError = null;
        this.reconnectAttempts = 0;
        return true;
      } catch (err) {
        this.state = "error";
        this.transactionsSupportedFlag = false;
        this.replicaSetChecked = false;
        this.lastError = sanitizeDatabaseError(err);
        this.lastHealthCheckAt = (/* @__PURE__ */ new Date()).toISOString();
        return false;
      } finally {
        cache.connectPromise = null;
      }
    })();
    return cache.connectPromise;
  }
  async reconnect(overrideUri, overrideDbName) {
    this.reconnectAttempts += 1;
    if (mongoose2.connection.readyState === 1) {
      try {
        await mongoose2.connection.db?.admin().command({ ping: 1 });
        return true;
      } catch {
        await this.disconnect().catch(() => {
        });
      }
    }
    return this.connect(overrideUri, overrideDbName);
  }
  async ensureModelIndexes() {
    const cache = getGlobalMongoCache();
    if (cache.indexesEnsured) return;
    const models = Object.values(EXTENDED_MONGOOSE_MODELS);
    await Promise.all(
      models.map(
        (m) => m.createIndexes().catch(() => {
        })
      )
    );
    cache.indexesEnsured = true;
  }
  get isConnected() {
    return mongoose2.connection.readyState === 1;
  }
  get transactionsSupported() {
    return this.isConnected && this.transactionsSupportedFlag;
  }
  get nativeDb() {
    return mongoose2.connection.readyState === 1 ? mongoose2.connection.db || null : null;
  }
  get lastErrorMessage() {
    return this.lastError;
  }
  get currentState() {
    return this.state;
  }
  async checkHealth() {
    const cfg = getServerConfig();
    const configured = Boolean(cfg.database.mongodbUri);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.lastHealthCheckAt = nowIso;
    if (!configured) {
      this.state = "disconnected";
      this.transactionsSupportedFlag = false;
      return {
        provider: "MongoDB Atlas",
        configured: false,
        status: "disconnected",
        statusBanner: "Database Not Configured (Set MONGODB_URI)",
        databaseName: cfg.database.dbName || "brelvano",
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: "MONGODB_URI is not configured in server environment variables.",
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts
      };
    }
    if (mongoose2.connection.readyState === 0) {
      await this.reconnect();
    }
    if (mongoose2.connection.readyState === 2) {
      return {
        provider: "MongoDB Atlas",
        configured: true,
        status: "connecting",
        statusBanner: "Connecting to MongoDB Atlas...",
        databaseName: cfg.database.dbName || "brelvano",
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: this.lastError,
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts
      };
    }
    if (mongoose2.connection.readyState !== 1 || !mongoose2.connection.db) {
      this.state = "error";
      this.transactionsSupportedFlag = false;
      return {
        provider: "MongoDB Atlas",
        configured: true,
        status: "error",
        statusBanner: "Database Connection Error",
        databaseName: cfg.database.dbName || "brelvano",
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: this.lastError || "Unable to establish live MongoDB Atlas connection.",
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts
      };
    }
    const start = Date.now();
    try {
      await mongoose2.connection.db.admin().command({ ping: 1 });
      const latency = Date.now() - start;
      const cols = await mongoose2.connection.db.listCollections({}, { nameOnly: true }).toArray();
      await this.detectReplicaSetSupport();
      this.state = "connected";
      this.lastSuccessfulConnectionAt = nowIso;
      this.lastError = null;
      return {
        provider: "MongoDB Atlas",
        configured: true,
        status: "connected",
        statusBanner: "Database Perfectly Connected",
        databaseName: mongoose2.connection.name || cfg.database.dbName || "brelvano",
        pingOk: true,
        pingLatencyMs: latency,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: null,
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: cols.length,
        transactionsSupported: this.transactionsSupportedFlag,
        reconnectAttempts: this.reconnectAttempts
      };
    } catch (err) {
      this.state = "error";
      this.transactionsSupportedFlag = false;
      this.lastError = sanitizeDatabaseError(err);
      return {
        provider: "MongoDB Atlas",
        configured: true,
        status: "error",
        statusBanner: "Database Ping Failed",
        databaseName: mongoose2.connection.name || cfg.database.dbName || "brelvano",
        pingOk: false,
        pingLatencyMs: null,
        lastSuccessfulConnectionAt: this.lastSuccessfulConnectionAt,
        lastHealthCheckAt: nowIso,
        lastError: this.lastError,
        definedCollectionsCount: BRELVANO_MONGOOSE_COLLECTIONS.length,
        liveCollectionsCount: null,
        transactionsSupported: false,
        reconnectAttempts: this.reconnectAttempts
      };
    }
  }
  /**
   * Atomic variant stock deduction in MongoDB — prevents race conditions & negative stock.
   */
  async atomicDeductVariantStock(productId, variantId, quantity, session) {
    if (!this.isConnected || quantity <= 0) return false;
    const updated = await ProductModel.findOneAndUpdate(
      {
        id: productId,
        variants: {
          $elemMatch: {
            id: variantId,
            available: true,
            stock: { $gte: quantity }
          }
        }
      },
      {
        $inc: { "variants.$.stock": -quantity }
      },
      { new: true, session }
    );
    return Boolean(updated);
  }
  async runTransaction(work, options = {}) {
    const maxRetries = Math.max(0, options.maxRetries ?? 2);
    if (this.isConnected && !this.replicaSetChecked) {
      await this.detectReplicaSetSupport();
    }
    if (this.transactionsSupported) {
      let attempt = 0;
      while (true) {
        const session = await mongoose2.startSession();
        try {
          let result;
          await session.withTransaction(async () => {
            const ctx2 = {
              session,
              usedNativeTransaction: true,
              registerRollback: () => {
              }
            };
            result = await work(ctx2);
          });
          return result;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          if (msg.includes("Transaction numbers are only allowed on a replica set")) {
            this.transactionsSupportedFlag = false;
            break;
          }
          if (attempt < maxRetries && isTransientMongoError(err)) {
            attempt += 1;
            continue;
          }
          throw err;
        } finally {
          await session.endSession();
        }
      }
    }
    const rollbackSteps = [];
    const ctx = {
      session: void 0,
      usedNativeTransaction: false,
      registerRollback: (undo) => {
        rollbackSteps.push(undo);
      }
    };
    try {
      return await work(ctx);
    } catch (err) {
      for (let i = rollbackSteps.length - 1; i >= 0; i -= 1) {
        try {
          await rollbackSteps[i]();
        } catch {
        }
      }
      throw err;
    }
  }
  async withTransactionIfSupported(work) {
    return this.runTransaction((ctx) => work(ctx.session));
  }
  async disconnect() {
    const cache = getGlobalMongoCache();
    cache.connectPromise = null;
    cache.indexesEnsured = false;
    if (mongoose2.connection.readyState !== 0) {
      await mongoose2.disconnect();
    }
    this.state = "disconnected";
    this.transactionsSupportedFlag = false;
    this.replicaSetChecked = false;
  }
};
var mongoLifecycle = new MongoLifecycleManager();

// server/utils/passwords.ts
import bcrypt from "bcryptjs";
import crypto from "crypto";
var BCRYPT_ROUNDS = 12;
function hashPassword(password) {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}
function verifyPassword(password, storedHash) {
  if (!storedHash || !password) return false;
  if (/^\$2[aby]\$/.test(storedHash)) {
    try {
      return bcrypt.compareSync(password, storedHash);
    } catch {
      return false;
    }
  }
  if (storedHash.startsWith("scrypt:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 3) return false;
    const [, salt, hashHex] = parts;
    if (!salt || !hashHex) return false;
    try {
      const derived = crypto.scryptSync(password, salt, 64);
      const expected = Buffer.from(hashHex, "hex");
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  return false;
}

// server/seed.ts
var IMG_HERO = "/src/assets/images/brelvano_hero_banner_1795794714201.jpg";
var IMG_HOODIE = "/src/assets/images/product_obsidian_hoodie_1795794714415.jpg";
var IMG_SNEAKER = "/src/assets/images/product_monochrome_sneaker_1795794715717.jpg";
var IMG_WATCH = "/src/assets/images/product_sovereign_watch_1795794716542.jpg";
var IMG_BLAZER = "/src/assets/images/product_tailored_womens_blazer_1795794715823.jpg";
var IMG_LEATHER = "/src/assets/images/product_leather_accessories_1795794718477.jpg";
function daysAgo(days, hoursOffset = 0) {
  const d = new Date(Date.now() - days * 864e5 - hoursOffset * 36e5);
  return d.toISOString();
}
function buildInitialSeed() {
  const categories = [
    {
      id: "cat-mens",
      name: "Men's Fashion",
      slug: "mens-fashion",
      description: "Heavyweight cotton hoodies, structured overshirts, and tailored monochrome essentials.",
      parentId: null,
      subcategories: ["Hoodies & Sweatshirts", "Signature Tees", "Outerwear", "Tailored Trousers"],
      displayOrder: 1,
      featured: true,
      status: "Active",
      image: IMG_HOODIE
    },
    {
      id: "cat-womens",
      name: "Women's",
      slug: "womens-fashion",
      description: "Architectural tailoring, sarees, three-piece ensembles, handbags, jewelry, footwear, and beauty curated for refined modern elegance.",
      parentId: null,
      subcategories: [...WOMENS_SUBCATEGORIES],
      displayOrder: 2,
      featured: true,
      status: "Active",
      image: IMG_BLAZER,
      bannerImage: IMG_BLAZER
    },
    {
      id: "cat-footwear",
      name: "Footwear",
      slug: "footwear",
      description: "Handcrafted full-grain calfskin sneakers and formal derby silhouettes.",
      parentId: null,
      subcategories: ["Monochrome Sneakers", "Loafers", "Boots"],
      displayOrder: 3,
      featured: true,
      image: IMG_SNEAKER
    },
    {
      id: "cat-watches",
      name: "Watches & Timepieces",
      slug: "watches-timepieces",
      description: "Precision sapphire-crystal dress watches finished in matte obsidian steel and 18k gold accents.",
      parentId: null,
      subcategories: ["Dress Watches", "Chronographs", "Limited Editions"],
      displayOrder: 4,
      featured: true,
      image: IMG_WATCH
    },
    {
      id: "cat-accessories",
      name: "Accessories",
      slug: "accessories",
      description: "Pebble-grain leather weekender bags, minimalist wallets, and brushed brass hardware.",
      parentId: null,
      subcategories: ["Travel Bags", "Wallets & Cardholders", "Belts", "Eyewear"],
      displayOrder: 5,
      featured: true,
      image: IMG_LEATHER
    },
    {
      id: "cat-beauty",
      name: "Beauty & Personal Care",
      slug: "beauty-personal-care",
      description: "Small-batch Eau de Parfum and grooming formulations crafted for enduring presence.",
      parentId: null,
      subcategories: ["Eau de Parfum", "Grooming Sets", "Skincare"],
      displayOrder: 6,
      featured: true,
      image: IMG_LEATHER
    },
    {
      id: "cat-home",
      name: "Home & Lifestyle",
      slug: "home-lifestyle",
      description: "Architectural desk trays, smoked-glass candles, and sculptural lifestyle objects.",
      parentId: null,
      subcategories: ["Fragrance Candles", "Desk Objects", "Gift Boxes"],
      displayOrder: 7,
      featured: false,
      image: IMG_HERO
    }
  ];
  const products = [
    {
      id: "prod-hoodie-01",
      name: "Brelvano Obsidian Heavyweight Hoodie",
      slug: "brelvano-obsidian-heavyweight-hoodie",
      sku: "BRV-HD-001",
      categoryId: "cat-mens",
      subcategory: "Hoodies & Sweatshirts",
      description: "Cut from 460 GSM combed organic French terry cotton with a structured double-lined hood, dropped shoulders, and tonal gold-stitched hem bar-tacks. Engineered for crisp drape and multi-season warmth.",
      regularPrice: 4800,
      discountedPrice: 3950,
      images: [IMG_HOODIE, IMG_HERO],
      variants: [
        { id: "var-hd-blk-m", color: "Midnight Black", colorHex: "#111111", size: "M", sku: "BRV-HD-001-BLK-M", stock: 18, priceAdjustment: 0, image: IMG_HOODIE, available: true },
        { id: "var-hd-blk-l", color: "Midnight Black", colorHex: "#111111", size: "L", sku: "BRV-HD-001-BLK-L", stock: 24, priceAdjustment: 0, image: IMG_HOODIE, available: true },
        { id: "var-hd-blk-xl", color: "Midnight Black", colorHex: "#111111", size: "XL", sku: "BRV-HD-001-BLK-XL", stock: 9, priceAdjustment: 150, image: IMG_HOODIE, available: true },
        { id: "var-hd-wht-m", color: "Ivory White", colorHex: "#F3EFE6", size: "M", sku: "BRV-HD-001-WHT-M", stock: 14, priceAdjustment: 0, image: IMG_HERO, available: true },
        { id: "var-hd-wht-l", color: "Ivory White", colorHex: "#F3EFE6", size: "L", sku: "BRV-HD-001-WHT-L", stock: 11, priceAdjustment: 0, image: IMG_HERO, available: true },
        { id: "var-hd-nvy-l", color: "Deep Navy", colorHex: "#17233A", size: "L", sku: "BRV-HD-001-NVY-L", stock: 4, priceAdjustment: 0, image: IMG_HOODIE, available: true },
        { id: "var-hd-nvy-xl", color: "Deep Navy", colorHex: "#17233A", size: "XL", sku: "BRV-HD-001-NVY-XL", stock: 7, priceAdjustment: 150, image: IMG_HOODIE, available: true }
      ],
      specifications: {
        Fabric: "100% Organic Combed Cotton (460 GSM)",
        Fit: "Relaxed Structured Tailoring",
        Hardware: "Brushed Champagne Gold Aglets",
        Care: "Cold gentle wash, lay flat to dry",
        Origin: "Designed in Dhaka by Brelvano Atelier"
      },
      featured: true,
      newArrival: true,
      bestSeller: true,
      trending: true,
      specialOffer: true,
      ratingAverage: 4.9,
      ratingCount: 3,
      createdAt: daysAgo(25),
      updatedAt: daysAgo(1)
    },
    {
      id: "prod-sneaker-01",
      name: "Brelvano Apex Monochrome Leather Sneaker",
      slug: "brelvano-apex-monochrome-leather-sneaker",
      sku: "BRV-SNK-002",
      categoryId: "cat-footwear",
      subcategory: "Monochrome Sneakers",
      description: "Low-top architectural court sneaker crafted from supple Italian full-grain calfskin leather with contrasting midnight black eyestay, calfskin lining, and stitched Margom-grade rubber cupsole.",
      regularPrice: 7200,
      discountedPrice: 6450,
      images: [IMG_SNEAKER, IMG_HERO],
      variants: [
        { id: "var-snk-bw-41", color: "White / Obsidian", colorHex: "#F5F5F5", size: "41", sku: "BRV-SNK-002-BW-41", stock: 12, priceAdjustment: 0, image: IMG_SNEAKER, available: true },
        { id: "var-snk-bw-42", color: "White / Obsidian", colorHex: "#F5F5F5", size: "42", sku: "BRV-SNK-002-BW-42", stock: 15, priceAdjustment: 0, image: IMG_SNEAKER, available: true },
        { id: "var-snk-bw-43", color: "White / Obsidian", colorHex: "#F5F5F5", size: "43", sku: "BRV-SNK-002-BW-43", stock: 9, priceAdjustment: 0, image: IMG_SNEAKER, available: true },
        { id: "var-snk-blk-42", color: "Triple Obsidian", colorHex: "#121212", size: "42", sku: "BRV-SNK-002-BLK-42", stock: 6, priceAdjustment: 250, image: IMG_HERO, available: true },
        { id: "var-snk-blk-43", color: "Triple Obsidian", colorHex: "#121212", size: "43", sku: "BRV-SNK-002-BLK-43", stock: 3, priceAdjustment: 250, image: IMG_HERO, available: true }
      ],
      specifications: {
        Upper: "Full-Grain Calfskin Leather",
        Lining: "Breathable Calfskin & Memory Footbed",
        Sole: "Sidewall-Stitched Natural Rubber Cupsole",
        Packaging: "Matte Black Rigid Box + Dust Bags"
      },
      featured: true,
      newArrival: true,
      bestSeller: true,
      trending: true,
      specialOffer: false,
      ratingAverage: 4.8,
      ratingCount: 2,
      createdAt: daysAgo(22),
      updatedAt: daysAgo(1)
    },
    {
      id: "prod-watch-01",
      name: "Brelvano Sovereign Gold-Bezel Timepiece",
      slug: "brelvano-sovereign-gold-bezel-timepiece",
      sku: "BRV-WTC-003",
      categoryId: "cat-watches",
      subcategory: "Dress Watches",
      description: "A signature statement of horological restraint: midnight sunray dial framed by a brushed 18k gold-tone PVD bezel, anti-reflective sapphire crystal, Japanese Miyota movement, and matte black 316L steel bracelet.",
      regularPrice: 14500,
      discountedPrice: 12900,
      images: [IMG_WATCH, IMG_HERO],
      variants: [
        { id: "var-wtc-og-40", color: "Obsidian / Gold", colorHex: "#D4AF37", size: "40mm", sku: "BRV-WTC-003-OG-40", stock: 10, priceAdjustment: 0, image: IMG_WATCH, available: true },
        { id: "var-wtc-og-42", color: "Obsidian / Gold", colorHex: "#D4AF37", size: "42mm", sku: "BRV-WTC-003-OG-42", stock: 7, priceAdjustment: 600, image: IMG_WATCH, available: true },
        { id: "var-wtc-cg-40", color: "Champagne / Slate", colorHex: "#C5A059", size: "40mm", sku: "BRV-WTC-003-CG-40", stock: 5, priceAdjustment: 0, image: IMG_WATCH, available: true }
      ],
      specifications: {
        Case: "316L Brushed Stainless Steel with Gold PVD Bezel",
        Crystal: "Scratch-Resistant Sapphire Glass",
        Movement: "High-Precision Japanese Quartz + Date Aperture",
        WaterResistance: "5 ATM (50 Meters)",
        Warranty: "2-Year Official Brelvano Warranty"
      },
      featured: true,
      newArrival: false,
      bestSeller: true,
      trending: true,
      specialOffer: true,
      ratingAverage: 5,
      ratingCount: 2,
      createdAt: daysAgo(28),
      updatedAt: daysAgo(2)
    },
    {
      id: "prod-blazer-01",
      name: "Brelvano Aurelia Double-Breasted Blazer",
      slug: "brelvano-aurelia-double-breasted-blazer",
      sku: "BRV-BLZ-004",
      brand: "Brelvano",
      categoryId: "cat-womens",
      subcategory: "Women's Clothing",
      sizeSelectionEnabled: true,
      status: "Active",
      description: "Sculpted wool-crepe tailored blazer featuring crisp peak lapels, six custom-cast brushed champagne gold crest buttons, and breathable cupro satin lining.",
      regularPrice: 8900,
      discountedPrice: 7800,
      images: [IMG_BLAZER],
      variants: [
        { id: "var-blz-blk-s", color: "Midnight Black", colorHex: "#111111", size: "S", sku: "BRV-BLZ-004-BLK-S", stock: 11, priceAdjustment: 0, image: IMG_BLAZER, available: true },
        { id: "var-blz-blk-m", color: "Midnight Black", colorHex: "#111111", size: "M", sku: "BRV-BLZ-004-BLK-M", stock: 14, priceAdjustment: 0, image: IMG_BLAZER, available: true },
        { id: "var-blz-blk-l", color: "Midnight Black", colorHex: "#111111", size: "L", sku: "BRV-BLZ-004-BLK-L", stock: 6, priceAdjustment: 0, image: IMG_BLAZER, available: true },
        { id: "var-blz-chr-m", color: "Charcoal Smoke", colorHex: "#2B2B2B", size: "M", sku: "BRV-BLZ-004-CHR-M", stock: 5, priceAdjustment: 0, image: IMG_BLAZER, available: true }
      ],
      specifications: {
        Shell: "78% Virgin Wool Blend, 22% Silk Crepe",
        Buttons: "Custom Brushed Champagne Gold",
        Lining: "100% Bemberg Cupro",
        Care: "Dry Clean Only"
      },
      featured: true,
      newArrival: true,
      bestSeller: false,
      trending: true,
      specialOffer: false,
      ratingAverage: 4.9,
      ratingCount: 1,
      createdAt: daysAgo(15),
      updatedAt: daysAgo(1)
    },
    {
      id: "prod-duffel-01",
      name: "Brelvano Grand Pebble Leather Weekender",
      slug: "brelvano-grand-pebble-leather-weekender",
      sku: "BRV-BAG-005",
      categoryId: "cat-accessories",
      subcategory: "Travel Bags",
      description: "Carry-on luxury weekender crafted in matte pebble-grain cowhide leather with solid brushed brass zippers, padded laptop compartment, and detachable shoulder strap.",
      regularPrice: 12500,
      discountedPrice: 10800,
      images: [IMG_LEATHER],
      variants: [
        { id: "var-bag-blk-std", color: "Obsidian Black", colorHex: "#141414", size: "45L Standard", sku: "BRV-BAG-005-BLK-45", stock: 8, priceAdjustment: 0, image: IMG_LEATHER, available: true },
        { id: "var-bag-esp-std", color: "Dark Espresso", colorHex: "#33241C", size: "45L Standard", sku: "BRV-BAG-005-ESP-45", stock: 3, priceAdjustment: 400, image: IMG_LEATHER, available: true }
      ],
      specifications: {
        Material: "Full-Grain Pebble Leather",
        Hardware: "Solid Brushed Gold Brass",
        Capacity: "45 Liters (Cabin Compliant)",
        Interior: "Suede Microfiber with 16-inch Laptop Sleeve"
      },
      featured: true,
      newArrival: false,
      bestSeller: true,
      trending: false,
      specialOffer: true,
      ratingAverage: 4.9,
      ratingCount: 1,
      createdAt: daysAgo(20),
      updatedAt: daysAgo(3)
    },
    {
      id: "prod-tee-01",
      name: "Brelvano Signature 280 GSM Heavyweight Tee",
      slug: "brelvano-signature-280gsm-heavyweight-tee",
      sku: "BRV-TEE-006",
      categoryId: "cat-mens",
      subcategory: "Signature Tees",
      description: "Everyday elevated luxury tee in mercerized 280 GSM Pima cotton with a clean high-density collar rib and subtle embroidered metallic gold Brelvano crest on the chest.",
      regularPrice: 2100,
      discountedPrice: 1690,
      images: [IMG_HERO, IMG_HOODIE],
      variants: [
        { id: "var-tee-blk-m", color: "Midnight Black", colorHex: "#0F0F0F", size: "M", sku: "BRV-TEE-006-BLK-M", stock: 25, priceAdjustment: 0, image: IMG_HERO, available: true },
        { id: "var-tee-blk-l", color: "Midnight Black", colorHex: "#0F0F0F", size: "L", sku: "BRV-TEE-006-BLK-L", stock: 30, priceAdjustment: 0, image: IMG_HERO, available: true },
        { id: "var-tee-crm-m", color: "Champagne Cream", colorHex: "#EAE0CE", size: "M", sku: "BRV-TEE-006-CRM-M", stock: 19, priceAdjustment: 0, image: IMG_HERO, available: true },
        { id: "var-tee-crm-l", color: "Champagne Cream", colorHex: "#EAE0CE", size: "L", sku: "BRV-TEE-006-CRM-L", stock: 22, priceAdjustment: 0, image: IMG_HERO, available: true },
        { id: "var-tee-chr-xl", color: "Charcoal Slate", colorHex: "#333333", size: "XL", sku: "BRV-TEE-006-CHR-XL", stock: 2, priceAdjustment: 100, image: IMG_HOODIE, available: true }
      ],
      specifications: {
        Fabric: "100% Mercerized Pima Cotton (280 GSM)",
        Fit: "Modern Boxy Luxury Fit",
        Detail: "Metallic Gold Thread Crest"
      },
      featured: true,
      newArrival: true,
      bestSeller: true,
      trending: true,
      specialOffer: true,
      ratingAverage: 4.8,
      ratingCount: 2,
      createdAt: daysAgo(12),
      updatedAt: daysAgo(1)
    },
    {
      id: "prod-parfum-01",
      name: "Brelvano Noir Oud & Amber Eau de Parfum",
      slug: "brelvano-noir-oud-amber-eau-de-parfum",
      sku: "BRV-PRF-007",
      categoryId: "cat-beauty",
      subcategory: "Eau de Parfum",
      description: "An intoxicating woody-amber extrait opening with Calabrian bergamot and saffron, evolving into smoked Assam oud, velvet labdanum, and warm golden sandalwood.",
      regularPrice: 5400,
      discountedPrice: 4650,
      images: [IMG_LEATHER],
      variants: [
        { id: "var-prf-smk-50", color: "Smoked Obsidian", colorHex: "#25201B", size: "50ml", sku: "BRV-PRF-007-50", stock: 16, priceAdjustment: 0, image: IMG_LEATHER, available: true },
        { id: "var-prf-smk-100", color: "Smoked Obsidian", colorHex: "#25201B", size: "100ml", sku: "BRV-PRF-007-100", stock: 9, priceAdjustment: 2200, image: IMG_LEATHER, available: true }
      ],
      specifications: {
        Concentration: "Eau de Parfum (24% Oil Concentration)",
        TopNotes: "Bergamot, Kashmiri Saffron, Black Cardamom",
        BaseNotes: "Smoked Oud, Golden Amber, Mysore Sandalwood",
        Longevity: "10\u201312 Hours on Skin"
      },
      featured: false,
      newArrival: true,
      bestSeller: false,
      trending: true,
      specialOffer: false,
      ratingAverage: 4.9,
      ratingCount: 1,
      createdAt: daysAgo(9),
      updatedAt: daysAgo(1)
    },
    {
      id: "prod-watch-02",
      name: "Brelvano Nocturne Chronograph Edition",
      slug: "brelvano-nocturne-chronograph-edition",
      sku: "BRV-WTC-008",
      categoryId: "cat-watches",
      subcategory: "Chronographs",
      description: "Precision-engineered obsidian steel chronograph with recessed gold-ring subdials, tachymeter bezel, and quick-release brushed steel clasp.",
      regularPrice: 17500,
      discountedPrice: 15800,
      images: [IMG_WATCH],
      variants: [
        { id: "var-wtc2-blk-42", color: "Matte Black / Gold", colorHex: "#C5A059", size: "42mm", sku: "BRV-WTC-008-BG-42", stock: 4, priceAdjustment: 0, image: IMG_WATCH, available: true },
        { id: "var-wtc2-slv-42", color: "Gunmetal / Silver", colorHex: "#6E7175", size: "42mm", sku: "BRV-WTC-008-GS-42", stock: 0, priceAdjustment: -500, image: IMG_WATCH, available: false }
      ],
      specifications: {
        Case: "42mm 316L DLC Coated Steel",
        Crystal: "Domed Sapphire with AR Coating",
        WaterResistance: "10 ATM"
      },
      featured: false,
      newArrival: false,
      bestSeller: false,
      trending: false,
      specialOffer: true,
      ratingAverage: 4.7,
      ratingCount: 1,
      createdAt: daysAgo(18),
      updatedAt: daysAgo(2)
    }
  ];
  const users = [
    {
      id: "usr-01",
      name: "Tanvir Ahmed",
      email: "tanvir.ahmed@example.com",
      phone: "+880 1711-234567",
      passwordHash: hashPassword("BrelvanoUser!2026"),
      status: "Active",
      group: "VIP",
      wishlistProductIds: ["prod-hoodie-01", "prod-watch-01"],
      addresses: [
        {
          fullName: "Tanvir Ahmed",
          phone: "+880 1711-234567",
          email: "tanvir.ahmed@example.com",
          district: "Dhaka",
          area: "Gulshan",
          streetAddress: "House 14, Road 71, Gulshan-2",
          postalCode: "1212"
        }
      ],
      createdAt: daysAgo(24),
      lastLoginAt: daysAgo(1)
    },
    {
      id: "usr-02",
      name: "Nusrat Jahan",
      email: "nusrat.jahan@example.com",
      phone: "+880 1819-654321",
      passwordHash: hashPassword("BrelvanoUser!2026"),
      status: "Active",
      group: "VIP",
      wishlistProductIds: ["prod-blazer-01", "prod-duffel-01"],
      addresses: [
        {
          fullName: "Nusrat Jahan",
          phone: "+880 1819-654321",
          email: "nusrat.jahan@example.com",
          district: "Dhaka",
          area: "Banani",
          streetAddress: "Apt 5B, Road 11, Banani",
          postalCode: "1213"
        }
      ],
      createdAt: daysAgo(19),
      lastLoginAt: daysAgo(2)
    },
    {
      id: "usr-03",
      name: "Rafiqul Islam",
      email: "rafiq.ctg@example.com",
      phone: "+880 1912-887766",
      passwordHash: hashPassword("BrelvanoUser!2026"),
      status: "Active",
      group: "Standard",
      wishlistProductIds: ["prod-sneaker-01"],
      addresses: [
        {
          fullName: "Rafiqul Islam",
          phone: "+880 1912-887766",
          email: "rafiq.ctg@example.com",
          district: "Chattogram",
          area: "GEC Circle",
          streetAddress: "24 CDA Avenue, GEC Circle",
          postalCode: "4000"
        }
      ],
      createdAt: daysAgo(14),
      lastLoginAt: daysAgo(3)
    }
  ];
  const orders = [
    {
      id: "ord-01",
      orderNumber: "BRV-261101",
      userId: "usr-01",
      customerName: "Tanvir Ahmed",
      customerEmail: "tanvir.ahmed@example.com",
      customerPhone: "+880 1711-234567",
      shippingAddress: users[0].addresses[0],
      billingAddress: users[0].addresses[0],
      items: [
        {
          productId: "prod-hoodie-01",
          productName: "Brelvano Obsidian Heavyweight Hoodie",
          productSlug: "brelvano-obsidian-heavyweight-hoodie",
          variantId: "var-hd-blk-l",
          sku: "BRV-HD-001-BLK-L",
          color: "Midnight Black",
          size: "L",
          image: IMG_HOODIE,
          quantity: 2,
          unitPrice: 3950,
          lineTotal: 7900
        },
        {
          productId: "prod-watch-01",
          productName: "Brelvano Sovereign Gold-Bezel Timepiece",
          productSlug: "brelvano-sovereign-gold-bezel-timepiece",
          variantId: "var-wtc-og-40",
          sku: "BRV-WTC-003-OG-40",
          color: "Obsidian / Gold",
          size: "40mm",
          image: IMG_WATCH,
          quantity: 1,
          unitPrice: 12900,
          lineTotal: 12900
        }
      ],
      subtotal: 20800,
      discountAmount: 1e3,
      couponCode: "GOLDVIP",
      deliveryCharge: 0,
      totalAmount: 19800,
      paymentMethod: "bKash",
      paymentStatus: "Paid",
      paymentReference: "BKH902184",
      status: "Delivered",
      deliveryZone: "Inside Dhaka",
      courierName: "Steadfast Express",
      trackingCode: "STF-884120",
      sessionId: "sess-seed-1",
      firstTouchSource: "Instagram Ads",
      lastTouchSource: "Instagram Ads",
      utmCampaign: "gold_drop_q4",
      createdAt: daysAgo(6, 2),
      updatedAt: daysAgo(4, 1),
      statusHistory: [
        { status: "New", timestamp: daysAgo(6, 2), note: "Order placed via storefront" },
        { status: "Confirmed", timestamp: daysAgo(6, 1), note: "bKash verified" },
        { status: "Shipped", timestamp: daysAgo(5, 3), note: "Dispatched with Steadfast Express" },
        { status: "Delivered", timestamp: daysAgo(4, 1), note: "Delivered to Gulshan-2" }
      ]
    },
    {
      id: "ord-02",
      orderNumber: "BRV-261102",
      userId: "usr-02",
      customerName: "Nusrat Jahan",
      customerEmail: "nusrat.jahan@example.com",
      customerPhone: "+880 1819-654321",
      shippingAddress: users[1].addresses[0],
      billingAddress: users[1].addresses[0],
      items: [
        {
          productId: "prod-blazer-01",
          productName: "Brelvano Aurelia Double-Breasted Blazer",
          productSlug: "brelvano-aurelia-double-breasted-blazer",
          variantId: "var-blz-blk-m",
          sku: "BRV-BLZ-004-BLK-M",
          color: "Midnight Black",
          size: "M",
          image: IMG_BLAZER,
          quantity: 1,
          unitPrice: 7800,
          lineTotal: 7800
        }
      ],
      subtotal: 7800,
      discountAmount: 780,
      couponCode: "BRELVANO10",
      deliveryCharge: 0,
      totalAmount: 7020,
      paymentMethod: "Card",
      paymentStatus: "Paid",
      paymentReference: "CRD773201",
      status: "Shipped",
      deliveryZone: "Inside Dhaka",
      courierName: "Pathao Courier",
      trackingCode: "PTH-449102",
      sessionId: "sess-seed-2",
      firstTouchSource: "Facebook Ads",
      lastTouchSource: "Facebook Ads",
      utmCampaign: "winter_tailoring",
      createdAt: daysAgo(3, 5),
      updatedAt: daysAgo(2, 2),
      statusHistory: [
        { status: "New", timestamp: daysAgo(3, 5) },
        { status: "Confirmed", timestamp: daysAgo(3, 3) },
        { status: "Processing", timestamp: daysAgo(2, 8) },
        { status: "Shipped", timestamp: daysAgo(2, 2) }
      ]
    },
    {
      id: "ord-03",
      orderNumber: "BRV-261103",
      userId: "usr-03",
      customerName: "Rafiqul Islam",
      customerEmail: "rafiq.ctg@example.com",
      customerPhone: "+880 1912-887766",
      shippingAddress: users[2].addresses[0],
      billingAddress: users[2].addresses[0],
      items: [
        {
          productId: "prod-sneaker-01",
          productName: "Brelvano Apex Monochrome Leather Sneaker",
          productSlug: "brelvano-apex-monochrome-leather-sneaker",
          variantId: "var-snk-bw-42",
          sku: "BRV-SNK-002-BW-42",
          color: "White / Obsidian",
          size: "42",
          image: IMG_SNEAKER,
          quantity: 1,
          unitPrice: 6450,
          lineTotal: 6450
        },
        {
          productId: "prod-tee-01",
          productName: "Brelvano Signature 280 GSM Heavyweight Tee",
          productSlug: "brelvano-signature-280gsm-heavyweight-tee",
          variantId: "var-tee-blk-l",
          sku: "BRV-TEE-006-BLK-L",
          color: "Midnight Black",
          size: "L",
          image: IMG_HERO,
          quantity: 2,
          unitPrice: 1690,
          lineTotal: 3380
        }
      ],
      subtotal: 9830,
      discountAmount: 0,
      couponCode: null,
      deliveryCharge: 0,
      totalAmount: 9830,
      paymentMethod: "Cash on Delivery",
      paymentStatus: "Unpaid",
      status: "Processing",
      deliveryZone: "Outside Dhaka",
      courierName: "REDX Logistics",
      trackingCode: "RDX-219033",
      sessionId: "sess-seed-3",
      firstTouchSource: "Google Search",
      lastTouchSource: "Google Search",
      createdAt: daysAgo(2, 4),
      updatedAt: daysAgo(1, 6),
      statusHistory: [
        { status: "New", timestamp: daysAgo(2, 4) },
        { status: "Confirmed", timestamp: daysAgo(2, 1) },
        { status: "Processing", timestamp: daysAgo(1, 6) }
      ]
    },
    {
      id: "ord-04",
      orderNumber: "BRV-261104",
      userId: null,
      customerName: "Farhan Kabir",
      customerEmail: "farhan.k@example.com",
      customerPhone: "+880 1614-909011",
      shippingAddress: {
        fullName: "Farhan Kabir",
        phone: "+880 1614-909011",
        email: "farhan.k@example.com",
        district: "Dhaka",
        area: "Uttara",
        streetAddress: "Sector 7, Road 18, House 9",
        postalCode: "1230"
      },
      billingAddress: {
        fullName: "Farhan Kabir",
        phone: "+880 1614-909011",
        email: "farhan.k@example.com",
        district: "Dhaka",
        area: "Uttara",
        streetAddress: "Sector 7, Road 18, House 9",
        postalCode: "1230"
      },
      items: [
        {
          productId: "prod-hoodie-01",
          productName: "Brelvano Obsidian Heavyweight Hoodie",
          productSlug: "brelvano-obsidian-heavyweight-hoodie",
          variantId: "var-hd-wht-m",
          sku: "BRV-HD-001-WHT-M",
          color: "Ivory White",
          size: "M",
          image: IMG_HERO,
          quantity: 1,
          unitPrice: 3950,
          lineTotal: 3950
        }
      ],
      subtotal: 3950,
      discountAmount: 0,
      couponCode: null,
      deliveryCharge: 80,
      totalAmount: 4030,
      paymentMethod: "Nagad",
      paymentStatus: "Pending Verification",
      status: "Pending",
      deliveryZone: "Inside Dhaka",
      courierName: "Steadfast Express",
      trackingCode: "STF-885401",
      sessionId: "sess-seed-4",
      firstTouchSource: "TikTok Ads",
      lastTouchSource: "TikTok Ads",
      utmCampaign: "tiktok_streetwear",
      createdAt: daysAgo(1, 2),
      updatedAt: daysAgo(1, 2),
      statusHistory: [{ status: "Pending", timestamp: daysAgo(1, 2), note: "Awaiting Nagad confirmation" }]
    },
    {
      id: "ord-05",
      orderNumber: "BRV-261105",
      userId: "usr-01",
      customerName: "Tanvir Ahmed",
      customerEmail: "tanvir.ahmed@example.com",
      customerPhone: "+880 1711-234567",
      shippingAddress: users[0].addresses[0],
      billingAddress: users[0].addresses[0],
      items: [
        {
          productId: "prod-duffel-01",
          productName: "Brelvano Grand Pebble Leather Weekender",
          productSlug: "brelvano-grand-pebble-leather-weekender",
          variantId: "var-bag-blk-std",
          sku: "BRV-BAG-005-BLK-45",
          color: "Obsidian Black",
          size: "45L Standard",
          image: IMG_LEATHER,
          quantity: 1,
          unitPrice: 10800,
          lineTotal: 10800
        }
      ],
      subtotal: 10800,
      discountAmount: 0,
      couponCode: null,
      deliveryCharge: 0,
      totalAmount: 10800,
      paymentMethod: "Cash on Delivery",
      paymentStatus: "Unpaid",
      status: "Confirmed",
      deliveryZone: "Inside Dhaka",
      courierName: "Pathao Courier",
      trackingCode: "PTH-451090",
      sessionId: "sess-seed-5",
      firstTouchSource: "Direct Traffic",
      lastTouchSource: "Direct Traffic",
      createdAt: daysAgo(0, 6),
      updatedAt: daysAgo(0, 4),
      statusHistory: [
        { status: "New", timestamp: daysAgo(0, 6) },
        { status: "Confirmed", timestamp: daysAgo(0, 4) }
      ]
    },
    {
      id: "ord-06",
      orderNumber: "BRV-261096",
      userId: "usr-02",
      customerName: "Nusrat Jahan",
      customerEmail: "nusrat.jahan@example.com",
      customerPhone: "+880 1819-654321",
      shippingAddress: users[1].addresses[0],
      billingAddress: users[1].addresses[0],
      items: [
        {
          productId: "prod-parfum-01",
          productName: "Brelvano Noir Oud & Amber Eau de Parfum",
          productSlug: "brelvano-noir-oud-amber-eau-de-parfum",
          variantId: "var-prf-smk-100",
          sku: "BRV-PRF-007-100",
          color: "Smoked Obsidian",
          size: "100ml",
          image: IMG_LEATHER,
          quantity: 1,
          unitPrice: 6850,
          lineTotal: 6850
        },
        {
          productId: "prod-tee-01",
          productName: "Brelvano Signature 280 GSM Heavyweight Tee",
          productSlug: "brelvano-signature-280gsm-heavyweight-tee",
          variantId: "var-tee-crm-m",
          sku: "BRV-TEE-006-CRM-M",
          color: "Champagne Cream",
          size: "M",
          image: IMG_HERO,
          quantity: 2,
          unitPrice: 1690,
          lineTotal: 3380
        }
      ],
      subtotal: 10230,
      discountAmount: 0,
      couponCode: null,
      deliveryCharge: 0,
      totalAmount: 10230,
      paymentMethod: "bKash",
      paymentStatus: "Paid",
      paymentReference: "BKH881014",
      status: "Delivered",
      deliveryZone: "Inside Dhaka",
      courierName: "Pathao Courier",
      trackingCode: "PTH-439921",
      sessionId: "sess-seed-6",
      firstTouchSource: "Facebook",
      lastTouchSource: "Facebook",
      createdAt: daysAgo(9, 3),
      updatedAt: daysAgo(7, 2),
      statusHistory: [
        { status: "New", timestamp: daysAgo(9, 3) },
        { status: "Confirmed", timestamp: daysAgo(9, 1) },
        { status: "Delivered", timestamp: daysAgo(7, 2) }
      ]
    },
    {
      id: "ord-07",
      orderNumber: "BRV-261091",
      userId: "usr-03",
      customerName: "Rafiqul Islam",
      customerEmail: "rafiq.ctg@example.com",
      customerPhone: "+880 1912-887766",
      shippingAddress: users[2].addresses[0],
      billingAddress: users[2].addresses[0],
      items: [
        {
          productId: "prod-watch-02",
          productName: "Brelvano Nocturne Chronograph Edition",
          productSlug: "brelvano-nocturne-chronograph-edition",
          variantId: "var-wtc2-blk-42",
          sku: "BRV-WTC-008-BG-42",
          color: "Matte Black / Gold",
          size: "42mm",
          image: IMG_WATCH,
          quantity: 1,
          unitPrice: 15800,
          lineTotal: 15800
        }
      ],
      subtotal: 15800,
      discountAmount: 1e3,
      couponCode: "GOLDVIP",
      deliveryCharge: 0,
      totalAmount: 14800,
      paymentMethod: "Card",
      paymentStatus: "Paid",
      paymentReference: "CRD751908",
      status: "Delivered",
      deliveryZone: "Outside Dhaka",
      courierName: "REDX Logistics",
      trackingCode: "RDX-208844",
      sessionId: "sess-seed-7",
      firstTouchSource: "Google Ads",
      lastTouchSource: "Google Ads",
      utmCampaign: "brand_search",
      createdAt: daysAgo(12, 4),
      updatedAt: daysAgo(10, 1),
      statusHistory: [
        { status: "New", timestamp: daysAgo(12, 4) },
        { status: "Confirmed", timestamp: daysAgo(12, 2) },
        { status: "Delivered", timestamp: daysAgo(10, 1) }
      ]
    },
    {
      id: "ord-08",
      orderNumber: "BRV-261085",
      userId: "usr-01",
      customerName: "Tanvir Ahmed",
      customerEmail: "tanvir.ahmed@example.com",
      customerPhone: "+880 1711-234567",
      shippingAddress: users[0].addresses[0],
      billingAddress: users[0].addresses[0],
      items: [
        {
          productId: "prod-hoodie-01",
          productName: "Brelvano Obsidian Heavyweight Hoodie",
          productSlug: "brelvano-obsidian-heavyweight-hoodie",
          variantId: "var-hd-blk-m",
          sku: "BRV-HD-001-BLK-M",
          color: "Midnight Black",
          size: "M",
          image: IMG_HOODIE,
          quantity: 1,
          unitPrice: 3950,
          lineTotal: 3950
        },
        {
          productId: "prod-sneaker-01",
          productName: "Brelvano Apex Monochrome Leather Sneaker",
          productSlug: "brelvano-apex-monochrome-leather-sneaker",
          variantId: "var-snk-blk-42",
          sku: "BRV-SNK-002-BLK-42",
          color: "Triple Obsidian",
          size: "42",
          image: IMG_HERO,
          quantity: 1,
          unitPrice: 6700,
          lineTotal: 6700
        }
      ],
      subtotal: 10650,
      discountAmount: 0,
      couponCode: null,
      deliveryCharge: 0,
      totalAmount: 10650,
      paymentMethod: "Card",
      paymentStatus: "Paid",
      paymentReference: "CRD441209",
      status: "Delivered",
      deliveryZone: "Inside Dhaka",
      courierName: "Steadfast Express",
      trackingCode: "STF-871002",
      sessionId: "sess-seed-8",
      firstTouchSource: "Instagram",
      lastTouchSource: "Instagram",
      createdAt: daysAgo(18, 2),
      updatedAt: daysAgo(16, 4),
      statusHistory: [
        { status: "New", timestamp: daysAgo(18, 2) },
        { status: "Confirmed", timestamp: daysAgo(18, 1) },
        { status: "Delivered", timestamp: daysAgo(16, 4) }
      ]
    }
  ];
  const seedSources = [
    { source: "Instagram Ads", channelType: "paid", campaign: "gold_drop_q4", count: 14, landing: "/product/brelvano-obsidian-heavyweight-hoodie" },
    { source: "Facebook Ads", channelType: "paid", campaign: "winter_tailoring", count: 12, landing: "/" },
    { source: "Google Search", channelType: "organic", count: 11, landing: "/shop" },
    { source: "Facebook", channelType: "organic", count: 9, landing: "/" },
    { source: "Instagram", channelType: "organic", count: 8, landing: "/product/brelvano-sovereign-gold-bezel-timepiece" },
    { source: "TikTok Ads", channelType: "paid", campaign: "tiktok_streetwear", count: 7, landing: "/product/brelvano-apex-monochrome-leather-sneaker" },
    { source: "Google Ads", channelType: "paid", campaign: "brand_search", count: 6, landing: "/" },
    { source: "Direct Traffic", channelType: "direct", count: 6, landing: "/" },
    { source: "TikTok", channelType: "organic", count: 4, landing: "/shop" },
    { source: "Referral Websites", channelType: "referral", count: 3, landing: "/" }
  ];
  const trafficEvents = [];
  let tIdx = 1;
  for (const cfg of seedSources) {
    for (let i = 0; i < cfg.count; i++) {
      const daySpread = i % 3 === 2 ? 7 + i * 3 % 13 : i % 7;
      trafficEvents.push({
        id: `trf-seed-${tIdx++}`,
        sessionId: `sess-trf-${tIdx}`,
        visitorId: `vis-${cfg.source.replace(/\s+/g, "").toLowerCase()}-${i % Math.max(1, cfg.count - 1) + 1}`,
        source: cfg.source,
        channelType: cfg.channelType,
        utmCampaign: cfg.campaign,
        landingPage: cfg.landing,
        timestamp: daysAgo(daySpread, i % 12)
      });
    }
  }
  const analyticsEvents = [
    // Hoodie Midnight Black views/selections/wishlists/carts
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `an-hd-blk-v-${i}`,
      sessionId: `s-hd-${i}`,
      visitorId: `v-hd-${i % 9}`,
      type: "product_view",
      productId: "prod-hoodie-01",
      categoryId: "cat-mens",
      variantId: i % 2 === 0 ? "var-hd-blk-l" : "var-hd-blk-m",
      color: "Midnight Black",
      size: i % 2 === 0 ? "L" : "M",
      firstTouchSource: "Instagram Ads",
      lastTouchSource: "Instagram Ads",
      utmCampaign: "gold_drop_q4",
      timestamp: daysAgo(i % 6, i)
    })),
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `an-hd-blk-cs-${i}`,
      sessionId: `s-hd-${i}`,
      visitorId: `v-hd-${i}`,
      type: "color_select",
      productId: "prod-hoodie-01",
      categoryId: "cat-mens",
      variantId: "var-hd-blk-l",
      color: "Midnight Black",
      size: "L",
      firstTouchSource: "Instagram Ads",
      lastTouchSource: "Instagram Ads",
      timestamp: daysAgo(i % 5, i)
    })),
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `an-hd-wht-cs-${i}`,
      sessionId: `s-hd-w-${i}`,
      visitorId: `v-hd-w-${i}`,
      type: "color_select",
      productId: "prod-hoodie-01",
      categoryId: "cat-mens",
      variantId: "var-hd-wht-m",
      color: "Ivory White",
      size: "M",
      firstTouchSource: "TikTok Ads",
      lastTouchSource: "TikTok Ads",
      timestamp: daysAgo(i % 4, i)
    })),
    ...Array.from({ length: 3 }, (_, i) => ({
      id: `an-hd-nvy-cs-${i}`,
      sessionId: `s-hd-n-${i}`,
      visitorId: `v-hd-n-${i}`,
      type: "color_select",
      productId: "prod-hoodie-01",
      categoryId: "cat-mens",
      variantId: "var-hd-nvy-l",
      color: "Deep Navy",
      size: "L",
      firstTouchSource: "Facebook",
      lastTouchSource: "Facebook",
      timestamp: daysAgo(i % 3, i)
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `an-hd-wl-${i}`,
      sessionId: `s-hd-wl-${i}`,
      visitorId: `v-hd-${i}`,
      type: "wishlist_add",
      productId: "prod-hoodie-01",
      categoryId: "cat-mens",
      variantId: i < 4 ? "var-hd-blk-l" : "var-hd-wht-m",
      color: i < 4 ? "Midnight Black" : "Ivory White",
      size: i < 4 ? "L" : "M",
      firstTouchSource: "Instagram Ads",
      lastTouchSource: "Instagram Ads",
      timestamp: daysAgo(i % 5, i)
    })),
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `an-hd-atc-${i}`,
      sessionId: `s-hd-atc-${i}`,
      visitorId: `v-hd-${i}`,
      type: "add_to_cart",
      productId: "prod-hoodie-01",
      categoryId: "cat-mens",
      variantId: i < 3 ? "var-hd-blk-l" : "var-hd-wht-m",
      color: i < 3 ? "Midnight Black" : "Ivory White",
      size: i < 3 ? "L" : "M",
      quantity: 1,
      value: 3950,
      firstTouchSource: "Instagram Ads",
      lastTouchSource: "Instagram Ads",
      timestamp: daysAgo(i % 5, i)
    })),
    // Sneaker, Watch, Blazer, Tee views/wishlists/carts
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `an-snk-v-${i}`,
      sessionId: `s-snk-${i}`,
      visitorId: `v-snk-${i % 7}`,
      type: "product_view",
      productId: "prod-sneaker-01",
      categoryId: "cat-footwear",
      variantId: i % 3 === 0 ? "var-snk-blk-42" : "var-snk-bw-42",
      color: i % 3 === 0 ? "Triple Obsidian" : "White / Obsidian",
      size: "42",
      firstTouchSource: "Google Search",
      lastTouchSource: "Google Search",
      timestamp: daysAgo(i % 6, i)
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `an-wtc-v-${i}`,
      sessionId: `s-wtc-${i}`,
      visitorId: `v-wtc-${i % 6}`,
      type: "product_view",
      productId: "prod-watch-01",
      categoryId: "cat-watches",
      variantId: "var-wtc-og-40",
      color: "Obsidian / Gold",
      size: "40mm",
      firstTouchSource: "Instagram",
      lastTouchSource: "Instagram",
      timestamp: daysAgo(i % 5, i)
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `an-blz-v-${i}`,
      sessionId: `s-blz-${i}`,
      visitorId: `v-blz-${i % 5}`,
      type: "product_view",
      productId: "prod-blazer-01",
      categoryId: "cat-womens",
      variantId: "var-blz-blk-m",
      color: "Midnight Black",
      size: "M",
      firstTouchSource: "Facebook Ads",
      lastTouchSource: "Facebook Ads",
      timestamp: daysAgo(i % 4, i)
    })),
    {
      id: "an-chk-1",
      sessionId: "sess-seed-1",
      visitorId: "v-hd-1",
      type: "checkout_start",
      productId: "prod-hoodie-01",
      value: 19800,
      firstTouchSource: "Instagram Ads",
      lastTouchSource: "Instagram Ads",
      timestamp: daysAgo(6, 2)
    },
    {
      id: "an-chk-2",
      sessionId: "sess-seed-2",
      visitorId: "v-blz-1",
      type: "checkout_start",
      productId: "prod-blazer-01",
      value: 7020,
      firstTouchSource: "Facebook Ads",
      lastTouchSource: "Facebook Ads",
      timestamp: daysAgo(3, 5)
    },
    {
      id: "an-chk-3",
      sessionId: "sess-seed-3",
      visitorId: "v-snk-1",
      type: "checkout_start",
      productId: "prod-sneaker-01",
      value: 9830,
      firstTouchSource: "Google Search",
      lastTouchSource: "Google Search",
      timestamp: daysAgo(2, 4)
    },
    {
      id: "an-rem-1",
      sessionId: "s-ab-1",
      visitorId: "v-ab-1",
      type: "add_to_cart",
      productId: "prod-watch-02",
      categoryId: "cat-watches",
      variantId: "var-wtc2-blk-42",
      color: "Matte Black / Gold",
      size: "42mm",
      quantity: 1,
      value: 15800,
      firstTouchSource: "Google Ads",
      lastTouchSource: "Google Ads",
      timestamp: daysAgo(1, 5)
    },
    {
      id: "an-rem-2",
      sessionId: "s-ab-1",
      visitorId: "v-ab-1",
      type: "remove_from_cart",
      productId: "prod-watch-02",
      categoryId: "cat-watches",
      variantId: "var-wtc2-blk-42",
      color: "Matte Black / Gold",
      size: "42mm",
      quantity: 1,
      firstTouchSource: "Google Ads",
      lastTouchSource: "Google Ads",
      timestamp: daysAgo(1, 4)
    }
  ];
  return {
    categories,
    products,
    users,
    adminUsers: [
      {
        id: "adm-super",
        name: "Brelvano Super Admin",
        email: "brelvanofashion@gmail.com",
        role: "Super Admin",
        passwordHash: "",
        // Claimed via first-run setup or overridden by process.env.ADMIN_PASSCODE
        active: true,
        createdAt: daysAgo(30)
      }
    ],
    orders,
    reviews: [
      {
        id: "rev-01",
        productId: "prod-hoodie-01",
        userId: "usr-01",
        customerName: "Tanvir Ahmed",
        rating: 5,
        title: "Unmatched fabric weight and clean tailoring",
        comment: "The 460 GSM cotton feels substantial without being stiff. Midnight Black holds its deep matte finish after washing and the gold aglets are subtle.",
        verifiedPurchase: true,
        status: "Approved",
        adminReply: "Thank you Tanvir \u2014 delighted the Obsidian Hoodie met your expectations.",
        createdAt: daysAgo(3)
      },
      {
        id: "rev-02",
        productId: "prod-watch-01",
        userId: "usr-01",
        customerName: "Tanvir Ahmed",
        rating: 5,
        title: "Looks three times its price in person",
        comment: "The brushed gold bezel against the matte black bracelet catches light without ever looking flashy. Packaging arrived immaculate in Dhaka.",
        verifiedPurchase: true,
        status: "Approved",
        createdAt: daysAgo(2)
      },
      {
        id: "rev-03",
        productId: "prod-sneaker-01",
        userId: "usr-03",
        customerName: "Rafiqul Islam",
        rating: 5,
        title: "Sharp silhouette, zero break-in discomfort",
        comment: "Wore the White/Obsidian pair all day around Chattogram right out of the box. Leather grain and stitching are genuinely boutique quality.",
        verifiedPurchase: true,
        status: "Approved",
        createdAt: daysAgo(1)
      },
      {
        id: "rev-04",
        productId: "prod-blazer-01",
        userId: "usr-02",
        customerName: "Nusrat Jahan",
        rating: 5,
        title: "Tailored perfection on the shoulders",
        comment: "Finally a structured black blazer with brushed gold buttons that drapes cleanly over both eveningwear and denim.",
        verifiedPurchase: true,
        status: "Approved",
        createdAt: daysAgo(1)
      }
    ],
    inventoryAdjustments: [
      {
        id: "inv-01",
        productId: "prod-hoodie-01",
        productName: "Brelvano Obsidian Heavyweight Hoodie",
        variantId: "var-hd-blk-l",
        sku: "BRV-HD-001-BLK-L",
        color: "Midnight Black",
        size: "L",
        delta: -2,
        previousStock: 26,
        newStock: 24,
        reason: "Order BRV-261101 fulfillment",
        actor: "System",
        createdAt: daysAgo(6)
      }
    ],
    coupons: [
      {
        id: "cpn-01",
        code: "BRELVANO10",
        type: "percentage",
        value: 10,
        minOrderAmount: 2e3,
        maxDiscount: 1500,
        usageLimit: 500,
        usedCount: 14,
        active: true,
        expiresAt: "2027-12-31T23:59:59.000Z"
      },
      {
        id: "cpn-02",
        code: "GOLDVIP",
        type: "fixed",
        value: 1e3,
        minOrderAmount: 1e4,
        usageLimit: 100,
        usedCount: 5,
        active: true,
        expiresAt: "2027-12-31T23:59:59.000Z"
      }
    ],
    trafficEvents,
    analyticsEvents,
    campaigns: [
      {
        id: "cmp-01",
        name: "Winter Obsidian Drop",
        type: "Promo Banner",
        headline: "Express Nationwide Delivery Across Bangladesh (Inside Dhaka \u09F380 \xB7 Outside Dhaka \u09F3150)",
        subtitle: "Optional promo code BRELVANO10 for 10% off your luxury edit.",
        badgeText: "Limited Edit",
        utmCampaign: "gold_drop_q4",
        active: true,
        startsAt: daysAgo(15),
        endsAt: "2027-03-01T00:00:00.000Z"
      },
      {
        id: "cmp-02",
        name: "Signature Timepiece Flash Event",
        type: "Flash Sale",
        headline: "Save up to 15% on Sovereign Timepieces",
        subtitle: "Sapphire glass & brushed gold PVD bezels crafted in limited batches.",
        badgeText: "Atelier Offer",
        utmCampaign: "winter_tailoring",
        active: true,
        startsAt: daysAgo(7),
        endsAt: "2027-02-01T00:00:00.000Z"
      }
    ],
    popups: [],
    notifications: [
      {
        id: "ntf-01",
        channel: "Email",
        category: "Order Confirmation",
        recipient: "tanvir.ahmed@example.com",
        subject: "Order BRV-261101 Confirmed \u2014 Brelvano",
        message: "Your Brelvano order BRV-261101 (\u09F319,800) has been confirmed and dispatched.",
        status: "Logged",
        createdAt: daysAgo(6)
      },
      {
        id: "ntf-02",
        channel: "System",
        category: "Low Stock",
        recipient: "brelvanofashion@gmail.com",
        subject: "Low Stock Alert: BRV-TEE-006-CHR-XL",
        message: "Only 2 units remaining for Charcoal Slate / XL.",
        status: "Logged",
        createdAt: daysAgo(1)
      }
    ],
    newsletterSubscribers: [
      { id: "sub-01", email: "tanvir.ahmed@example.com", subscribedAt: daysAgo(10), source: "Footer" },
      { id: "sub-02", email: "nusrat.jahan@example.com", subscribedAt: daysAgo(5), source: "Checkout" }
    ],
    adminActivityLogs: [
      {
        id: "log-01",
        adminEmail: "brelvanofashion@gmail.com",
        adminRole: "Super Admin",
        action: "STORE_INITIALIZED",
        target: "Brelvano Production Catalog",
        timestamp: daysAgo(7)
      }
    ],
    loginHistory: [],
    carts: [
      {
        sessionId: "s-ab-1",
        email: "mahmud.dhaka@example.com",
        items: [
          {
            productId: "prod-watch-01",
            productName: "Brelvano Sovereign Gold-Bezel Timepiece",
            variantId: "var-wtc-og-40",
            color: "Obsidian / Gold",
            size: "40mm",
            quantity: 1,
            unitPrice: 12900
          }
        ],
        updatedAt: daysAgo(0, 8),
        converted: false
      }
    ],
    mobileApiKeys: [],
    mobileDevices: [],
    combos: [
      {
        id: "cmb-obsidian-edit",
        name: "The Obsidian Signature Trio",
        slug: "the-obsidian-signature-trio",
        description: "Curated three-piece capsule pairing our 460 GSM Obsidian Heavyweight Hoodie, 280 GSM Pima Tee, and Sovereign Gold-Bezel Timepiece with an exclusive bundle privilege.",
        image: IMG_HERO,
        items: [
          {
            productId: "prod-hoodie-01",
            productName: "Brelvano Obsidian Heavyweight Hoodie",
            variantId: "var-hd-blk-l",
            variantLabel: "Midnight Black / L",
            sku: "BRV-HD-001-BLK-L",
            quantity: 1
          },
          {
            productId: "prod-tee-01",
            productName: "Brelvano Signature 280 GSM Heavyweight Tee",
            variantId: "var-tee-blk-l",
            variantLabel: "Midnight Black / L",
            sku: "BRV-TEE-006-BLK-L",
            quantity: 1
          },
          {
            productId: "prod-watch-01",
            productName: "Brelvano Sovereign Gold-Bezel Timepiece",
            variantId: "var-wtc-og-40",
            variantLabel: "Obsidian / Gold / 40mm",
            sku: "BRV-WTC-003-OG-40",
            quantity: 1
          }
        ],
        regularPrice: 18540,
        discountedPrice: 15900,
        discountPercentage: 14,
        active: true,
        featured: true,
        startsAt: null,
        endsAt: "2027-12-31T23:59:59.000Z",
        createdAt: daysAgo(10),
        updatedAt: daysAgo(1)
      },
      {
        id: "cmb-atelier-duo",
        name: "Atelier Weekend Ensemble",
        slug: "atelier-weekend-ensemble",
        description: "Handcrafted Apex Monochrome Leather Sneakers paired with the Grand Pebble Leather Weekender for seamless business travel.",
        image: IMG_SNEAKER,
        items: [
          {
            productId: "prod-sneaker-01",
            productName: "Brelvano Apex Monochrome Leather Sneaker",
            variantId: "var-snk-bw-42",
            variantLabel: "White / Obsidian / 42",
            sku: "BRV-SNK-002-BW-42",
            quantity: 1
          },
          {
            productId: "prod-duffel-01",
            productName: "Brelvano Grand Pebble Leather Weekender",
            variantId: "var-bag-blk-std",
            variantLabel: "Obsidian Black / 45L Standard",
            sku: "BRV-BAG-005-BLK-45",
            quantity: 1
          }
        ],
        regularPrice: 17250,
        discountedPrice: 14950,
        discountPercentage: 13,
        active: true,
        featured: true,
        startsAt: null,
        endsAt: "2027-12-31T23:59:59.000Z",
        createdAt: daysAgo(7),
        updatedAt: daysAgo(1)
      }
    ],
    wholesalers: [
      {
        id: "whl-dhaka-textile",
        name: "Aarong Loom & Atelier Mills",
        companyName: "Aarong Loom & Atelier Mills Ltd.",
        contactPerson: "Kamrul Hasan",
        phone: "+880 1711-550099",
        whatsappNumber: "+880 1711-550099",
        email: "supply@ateliermills.bd",
        facebookUrl: "https://facebook.com/ateliermillsbd",
        address: "Plot 42, Tejgaon Industrial Area, Dhaka 1208",
        paymentTerms: "Net 30",
        notes: "Primary supplier for 460 GSM combed French terry and 280 GSM Pima cotton.",
        active: true,
        createdAt: daysAgo(45),
        updatedAt: daysAgo(5)
      },
      {
        id: "whl-italian-craft",
        name: "Verona Leather & Horology Co.",
        companyName: "Verona Craft Import House",
        contactPerson: "Sajid Rahman",
        phone: "+880 1819-443322",
        whatsappNumber: "+880 1819-443322",
        email: "orders@veronacraft.bd",
        address: "Suite 904, Banani Commercial Tower, Dhaka 1213",
        paymentTerms: "50% Advance / 50% On Delivery",
        notes: "Footwear, pebble leather travel bags, and timepiece casings.",
        active: true,
        createdAt: daysAgo(40),
        updatedAt: daysAgo(3)
      }
    ],
    purchases: [
      {
        id: "pur-26101",
        purchaseNumber: "PO-26101",
        invoiceNumber: "INV-MILL-26101",
        wholesalerId: "whl-dhaka-textile",
        wholesalerName: "Aarong Loom & Atelier Mills",
        status: "Received",
        purchaseDate: daysAgo(26),
        items: [
          {
            productId: "prod-hoodie-01",
            productName: "Brelvano Obsidian Heavyweight Hoodie",
            variantId: "var-hd-blk-l",
            sku: "BRV-HD-001-BLK-L",
            color: "Midnight Black",
            size: "L",
            orderedQuantity: 26,
            receivedQuantity: 26,
            unitCost: 1950,
            totalCost: 50700
          },
          {
            productId: "prod-tee-01",
            productName: "Brelvano Signature 280 GSM Heavyweight Tee",
            variantId: "var-tee-blk-l",
            sku: "BRV-TEE-006-BLK-L",
            color: "Midnight Black",
            size: "L",
            orderedQuantity: 32,
            receivedQuantity: 32,
            unitCost: 820,
            totalCost: 26240
          }
        ],
        subtotal: 76940,
        additionalCost: 1200,
        totalCost: 78140,
        notes: "Winter initial batch received in full at Dhaka warehouse.",
        receiveLogs: [
          {
            id: "rcv-26101-1",
            receivedAt: daysAgo(25),
            receivedBy: "brelvanofashion@gmail.com",
            note: "Full shipment inspected and stocked.",
            items: [
              { productId: "prod-hoodie-01", variantId: "var-hd-blk-l", sku: "BRV-HD-001-BLK-L", quantity: 26, unitCost: 1950 },
              { productId: "prod-tee-01", variantId: "var-tee-blk-l", sku: "BRV-TEE-006-BLK-L", quantity: 32, unitCost: 820 }
            ]
          }
        ],
        createdBy: "brelvanofashion@gmail.com",
        createdAt: daysAgo(26),
        updatedAt: daysAgo(25)
      }
    ],
    supplierPayments: [
      {
        id: "spay-01",
        wholesalerId: "whl-dhaka-textile",
        purchaseId: "pur-26101",
        purchaseNumber: "PO-26101",
        amount: 6e4,
        paymentMethod: "Bank Transfer",
        reference: "DBBL-TXN-88210",
        paymentDate: daysAgo(24),
        note: "First tranche settlement against PO-26101",
        recordedBy: "brelvanofashion@gmail.com",
        createdAt: daysAgo(24)
      }
    ],
    purchaseLots: [
      {
        id: "lot-01",
        purchaseId: "pur-26101",
        purchaseNumber: "PO-26101",
        wholesalerId: "whl-dhaka-textile",
        wholesalerName: "Aarong Loom & Atelier Mills",
        productId: "prod-hoodie-01",
        variantId: "var-hd-blk-l",
        sku: "BRV-HD-001-BLK-L",
        unitCost: 1950,
        originalQuantity: 26,
        remainingQuantity: 24,
        soldQuantity: 2,
        returnedQuantity: 0,
        receivedAt: daysAgo(25)
      },
      {
        id: "lot-02",
        purchaseId: "pur-26101",
        purchaseNumber: "PO-26101",
        wholesalerId: "whl-dhaka-textile",
        wholesalerName: "Aarong Loom & Atelier Mills",
        productId: "prod-tee-01",
        variantId: "var-tee-blk-l",
        sku: "BRV-TEE-006-BLK-L",
        unitCost: 820,
        originalQuantity: 32,
        remainingQuantity: 30,
        soldQuantity: 2,
        returnedQuantity: 0,
        receivedAt: daysAgo(25)
      }
    ],
    orderStatusHistory: [],
    settings: {
      brandName: "Brelvano",
      tagline: "Wear Better. Live Bolder.",
      storeEmail: "brelvanofashion@gmail.com",
      storePhone: "+880 1812-102233",
      storeAddress: "Purbo Rampura, Dhaka, Bangladesh, 1219",
      storeHours: "Always open",
      currencySymbol: "\u09F3",
      currencyCode: "BDT",
      insideDhakaCharge: 80,
      outsideDhakaCharge: 150,
      freeShippingThreshold: 0,
      lowStockThreshold: 5,
      announcementBar: "Nationwide courier delivery across Bangladesh \xB7 Inside Dhaka \u09F380 \xB7 Outside Dhaka \u09F3150 \xB7 Optional promo code: BRELVANO10",
      announcementConfig: {
        id: "ann-v1",
        version: 1,
        enabled: true,
        text: "Nationwide courier delivery across Bangladesh \xB7 Inside Dhaka \u09F380 \xB7 Outside Dhaka \u09F3150 \xB7 Optional promo code: BRELVANO10",
        promoMessage: "Complimentary Atelier Gift Box on signature timepieces",
        promoCode: "BRELVANO10",
        insideDhakaCharge: 80,
        outsideDhakaCharge: 150,
        freeShippingThreshold: 0,
        backgroundColor: "#141414",
        textColor: "#C5A059",
        startsAt: null,
        endsAt: null,
        status: "published",
        publishedAt: (/* @__PURE__ */ new Date()).toISOString(),
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      },
      contact: {
        businessName: "Brelvano",
        phone: "+880 1812-102233",
        whatsappNumber: "+880 1812-102233",
        email: "brelvanofashion@gmail.com",
        address: "Purbo Rampura, Dhaka, Bangladesh, 1219",
        facebookUrl: "https://facebook.com/brelvano",
        instagramUrl: "https://instagram.com/brelvano",
        tiktokUrl: "",
        youtubeUrl: "",
        otherSocialLinks: [],
        customerSupportInfo: "Dedicated client concierge for sizing, courier dispatch updates, and priority gift packaging.",
        openingHours: "Always open \xB7 Online Concierge 10:00 AM \u2013 10:00 PM BST"
      },
      popupGlobalEnabled: true,
      enabledPayments: {
        "Cash on Delivery": true,
        bKash: true,
        Nagad: true,
        Card: true
      },
      analyticsConfig: {
        ga4MeasurementId: process.env.GA4_MEASUREMENT_ID || "",
        metaPixelId: process.env.META_PIXEL_ID || "",
        tiktokPixelId: process.env.TIKTOK_PIXEL_ID || "",
        gscVerificationCode: process.env.GSC_VERIFICATION_CODE || ""
      },
      seoDefaults: {
        metaTitle: "Brelvano \u2014 Wear Better. Live Bolder. | Luxury Fashion, Footwear & Watches",
        metaDescription: "Shop Brelvano luxury apparel, handcrafted monochrome sneakers, gold-bezel timepieces, and signature accessories from Dhaka, Bangladesh."
      },
      courierPartners: ["Steadfast Express", "Pathao Courier", "REDX Logistics", "Paperfly"],
      mobileApp: {
        enabled: true,
        requireApiKey: false,
        androidPackageName: "com.brelvano.app",
        androidSha256Fingerprint: "",
        iosBundleId: "com.brelvano.app",
        iosTeamId: "",
        deepLinkScheme: "brelvano",
        androidStoreUrl: "",
        iosStoreUrl: "",
        minSupportedVersion: "1.0.0",
        latestVersion: "1.0.0",
        forceUpdate: false,
        maintenanceMode: false,
        maintenanceMessage: ""
      }
    },
    meta: {
      adminClaimed: false,
      seededAt: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
}

// server/utils/index.ts
var HttpError = class extends Error {
  constructor(statusCode, message, code = "HTTP_ERROR", details) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
};
var DatabaseUnavailableError = class extends HttpError {
  constructor(message = "Primary database (MongoDB Atlas) is currently unavailable. Please try again shortly.") {
    super(503, message, "DATABASE_UNAVAILABLE");
    this.name = "DatabaseUnavailableError";
  }
};
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
function getSafeBaseUrl(req) {
  const candidate = (process.env.API_BASE_URL || process.env.APP_URL || "").trim();
  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
    }
  }
  const rawHost = String(req.get("host") || "localhost:3000").replace(/[\r\n\s]/g, "");
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : "localhost:3000";
  const proto = req.protocol === "https" ? "https" : "http";
  return `${proto}://${safeHost}`;
}
function escapeXmlText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function parseSafeIsoDate(raw, fallbackIso) {
  if (!raw) return fallbackIso;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
function detectImageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71 && buf[4] === 13 && buf[5] === 10 && buf[6] === 26 && buf[7] === 10) {
    return { ext: "png", mime: "image/png" };
  }
  if (buf[0] === 255 && buf[1] === 216 && buf[2] === 255) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return { ext: "webp", mime: "image/webp" };
  }
  const hdr6 = buf.subarray(0, 6).toString("ascii");
  if (hdr6 === "GIF87a" || hdr6 === "GIF89a") {
    return { ext: "gif", mime: "image/gif" };
  }
  return null;
}
var UPLOAD_MIME_BY_EXT = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif"
};
function toPublicCustomer(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    status: u.status,
    group: u.group,
    wishlistProductIds: u.wishlistProductIds || [],
    addresses: u.addresses || [],
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt
  };
}
function toPublicAdmin(a) {
  return {
    id: a.id,
    name: a.name,
    email: a.email,
    role: a.role,
    active: a.active,
    createdAt: a.createdAt,
    lastLoginAt: a.lastLoginAt
  };
}
function slugifyText(input) {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

// server/db.ts
function buildSubcategoriesFromCategories(categories) {
  const records = [];
  for (const cat of categories) {
    (cat.subcategories || []).forEach((name, idx) => {
      const slug = slugifyText(name) || `sub-${idx + 1}`;
      records.push({
        id: `subcat-${cat.id}-${slug}`,
        categoryId: cat.id,
        name,
        slug,
        status: "Active",
        displayOrder: idx + 1
      });
    });
  }
  return records;
}
function createExtendedSeed() {
  const base = buildInitialSeed();
  return {
    ...base,
    combos: base.combos || [],
    orderStatusHistory: base.orderStatusHistory || [],
    wholesalers: base.wholesalers || [],
    purchases: base.purchases || [],
    supplierPayments: base.supplierPayments || [],
    purchaseLots: base.purchaseLots || [],
    payments: [],
    passwordResetTokens: [],
    mediaAssets: [],
    subcategories: buildSubcategoriesFromCategories(base.categories),
    wishlists: base.users.map((u) => ({
      userId: u.id,
      productIds: [...u.wishlistProductIds || []],
      updatedAt: u.createdAt
    })),
    addresses: base.users.flatMap(
      (u) => (u.addresses || []).map((addr, idx) => ({
        id: `addr-${u.id}-${idx + 1}`,
        userId: u.id,
        label: idx === 0 ? "Primary" : `Address ${idx + 1}`,
        isDefault: idx === 0,
        ...addr,
        createdAt: u.createdAt,
        updatedAt: u.createdAt
      }))
    )
  };
}
var BrelvanoStore = class {
  constructor() {
    this.saveTimer = null;
    this.initPromise = null;
    this.devStorageLoaded = false;
    this.disableFileWritesForTests = false;
    this.doc = createExtendedSeed();
  }
  getDataPaths() {
    const isVercel = getServerConfig().app.isVercel;
    const dataDir = isVercel ? path.resolve("/tmp", "brelvano-data") : path.resolve(process.cwd(), "data");
    return {
      dataDir,
      storeFile: path.join(dataDir, "brelvano-store.json")
    };
  }
  ensureInitialized() {
    if (!this.initPromise) {
      this.initPromise = this.init().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }
  async init() {
    const cfg = getServerConfig();
    const uri = cfg.database.mongodbUri;
    if (uri) {
      const connected = await mongoLifecycle.connect();
      if (connected) {
        await this.seedMongoIfEmpty();
        return;
      }
      return;
    }
    if (cfg.app.isProduction || !cfg.database.allowLocalDevStorage) {
      return;
    }
    this.loadFromLocalFile();
  }
  /**
   * One-time safe initial seed for a brand-new empty MongoDB Atlas database.
   * Never drops collections and never overwrites existing production records.
   */
  async seedMongoIfEmpty() {
    const g = globalThis;
    if (g.__brelvanoSeedVerified) return;
    const existingSettings = await StoreSettingsModel.findOne({ _key: "singleton" }).select("_id").lean();
    if (existingSettings) {
      g.__brelvanoSeedVerified = true;
      return;
    }
    const [existingCat, existingProd] = await Promise.all([
      CategoryModel.findOne({}, { _id: 1 }).lean(),
      ProductModel.findOne({}, { _id: 1 }).lean()
    ]);
    if (existingCat || existingProd) {
      g.__brelvanoSeedVerified = true;
      return;
    }
    await mongoLifecycle.ensureModelIndexes();
    const seed = createExtendedSeed();
    const safeInsert = async (model, docs) => {
      if (!docs.length) return;
      await model.insertMany(docs, { ordered: false }).catch(() => {
      });
    };
    await Promise.all([
      safeInsert(CategoryModel, seed.categories),
      safeInsert(SubcategoryModel, seed.subcategories),
      safeInsert(ProductModel, seed.products),
      safeInsert(ComboModel, seed.combos || []),
      safeInsert(UserModel, seed.users),
      safeInsert(AdminUserModel, seed.adminUsers),
      safeInsert(OrderModel, seed.orders),
      safeInsert(OrderStatusHistoryModel, seed.orderStatusHistory || []),
      safeInsert(ReviewModel, seed.reviews),
      safeInsert(InventoryTransactionModel, seed.inventoryAdjustments),
      safeInsert(WholesalerModel, seed.wholesalers || []),
      safeInsert(PurchaseModel, seed.purchases || []),
      safeInsert(SupplierPaymentModel, seed.supplierPayments || []),
      safeInsert(PurchaseLotModel, seed.purchaseLots || []),
      safeInsert(CouponModel, seed.coupons),
      safeInsert(TrafficEventModel, seed.trafficEvents),
      safeInsert(AnalyticsEventModel, seed.analyticsEvents),
      safeInsert(CampaignModel, seed.campaigns),
      safeInsert(PopupCampaignModel, seed.popups || []),
      safeInsert(NotificationModel, seed.notifications),
      safeInsert(NewsletterSubscriberModel, seed.newsletterSubscribers),
      safeInsert(AuditLogModel, seed.adminActivityLogs),
      safeInsert(LoginHistoryModel, seed.loginHistory),
      safeInsert(CartModel, seed.carts),
      safeInsert(MobileApiKeyModel, seed.mobileApiKeys),
      safeInsert(DeviceTokenModel, seed.mobileDevices),
      StoreSettingsModel.updateOne(
        { _key: "singleton" },
        { $setOnInsert: { _key: "singleton", data: seed.settings } },
        { upsert: true }
      ),
      SystemMetaModel.updateOne(
        { _key: "singleton" },
        { $setOnInsert: { _key: "singleton", ...seed.meta } },
        { upsert: true }
      )
    ]);
  }
  async disconnect() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      if (this.devStorageLoaded && !getServerConfig().app.isProduction) {
        try {
          this.writeLocalFileSync();
        } catch {
        }
      }
    }
    await mongoLifecycle.disconnect();
  }
  migrateStoreSchema() {
    let changed = false;
    for (const cat of this.doc.categories) {
      if (!cat.status) {
        cat.status = "Active";
        changed = true;
      }
      if (cat.id === WOMENS_CATEGORY_ID) {
        if (cat.name === "Women's Fashion") {
          cat.name = "Women's";
          changed = true;
        }
        if (!cat.bannerImage && cat.image) {
          cat.bannerImage = cat.image;
          changed = true;
        }
        const existingLower = new Set(cat.subcategories.map((s) => s.toLowerCase()));
        const missing = WOMENS_SUBCATEGORIES.filter((sub) => !existingLower.has(sub.toLowerCase()));
        if (missing.length > 0) {
          const customExtras = cat.subcategories.filter(
            (s) => !["Blazers & Coats", "Knitwear", "Evening Edit", "Essentials"].includes(s) && !WOMENS_SUBCATEGORIES.some((w) => w.toLowerCase() === s.toLowerCase())
          );
          cat.subcategories = [...WOMENS_SUBCATEGORIES, ...customExtras];
          changed = true;
        }
      }
    }
    for (const prod of this.doc.products) {
      if (!prod.brand) {
        prod.brand = "Brelvano";
        changed = true;
      }
      if (!prod.status) {
        prod.status = "Active";
        changed = true;
      }
      if (prod.sizeSelectionEnabled === void 0) {
        prod.sizeSelectionEnabled = true;
        changed = true;
      }
      if (prod.id === "prod-blazer-01" && prod.subcategory === "Blazers & Coats") {
        prod.subcategory = "Women's Clothing";
        changed = true;
      }
    }
    if (!Array.isArray(this.doc.combos)) {
      this.doc.combos = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.orderStatusHistory)) {
      this.doc.orderStatusHistory = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.wholesalers)) {
      this.doc.wholesalers = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.purchases)) {
      this.doc.purchases = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.supplierPayments)) {
      this.doc.supplierPayments = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.purchaseLots)) {
      this.doc.purchaseLots = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.mobileApiKeys)) {
      this.doc.mobileApiKeys = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.mobileDevices)) {
      this.doc.mobileDevices = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.payments)) {
      this.doc.payments = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.passwordResetTokens)) {
      this.doc.passwordResetTokens = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.mediaAssets)) {
      this.doc.mediaAssets = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.subcategories) || this.doc.subcategories.length === 0) {
      this.doc.subcategories = buildSubcategoriesFromCategories(this.doc.categories);
      changed = true;
    }
    if (!Array.isArray(this.doc.wishlists)) {
      this.doc.wishlists = this.doc.users.map((u) => ({
        userId: u.id,
        productIds: [...u.wishlistProductIds || []],
        updatedAt: u.createdAt
      }));
      changed = true;
    }
    if (!Array.isArray(this.doc.addresses)) {
      this.doc.addresses = this.doc.users.flatMap(
        (u) => (u.addresses || []).map((addr, idx) => ({
          id: `addr-${crypto2.randomUUID().slice(0, 8)}`,
          userId: u.id,
          label: idx === 0 ? "Primary" : `Address ${idx + 1}`,
          isDefault: idx === 0,
          ...addr,
          createdAt: u.createdAt,
          updatedAt: u.createdAt
        }))
      );
      changed = true;
    }
    if (!this.doc.settings.mobileApp) {
      this.doc.settings.mobileApp = {
        enabled: true,
        requireApiKey: false,
        androidPackageName: "com.brelvano.app",
        androidSha256Fingerprint: "",
        iosBundleId: "com.brelvano.app",
        iosTeamId: "",
        deepLinkScheme: "brelvano",
        androidStoreUrl: "",
        iosStoreUrl: "",
        minSupportedVersion: "1.0.0",
        latestVersion: "1.0.0",
        forceUpdate: false,
        maintenanceMode: false,
        maintenanceMessage: ""
      };
      changed = true;
    }
    if (!Array.isArray(this.doc.popups)) {
      this.doc.popups = [];
      changed = true;
    }
    if (this.doc.settings.popupGlobalEnabled === void 0) {
      this.doc.settings.popupGlobalEnabled = true;
      changed = true;
    }
    if (!this.doc.settings.announcementConfig) {
      this.doc.settings.announcementConfig = buildDefaultAnnouncement(this.doc.settings);
      changed = true;
    }
    if (!this.doc.settings.contact) {
      this.doc.settings.contact = {
        businessName: this.doc.settings.brandName || "Brelvano",
        phone: this.doc.settings.storePhone || "",
        whatsappNumber: this.doc.settings.storePhone || "",
        email: this.doc.settings.storeEmail || "",
        address: this.doc.settings.storeAddress || "",
        facebookUrl: "https://facebook.com/brelvano",
        instagramUrl: "https://instagram.com/brelvano",
        tiktokUrl: "",
        youtubeUrl: "",
        otherSocialLinks: [],
        customerSupportInfo: "Dedicated client concierge for sizing, courier dispatch updates, and priority gift packaging.",
        openingHours: this.doc.settings.storeHours || "Always open"
      };
      changed = true;
    }
    if (changed) {
      this.persistDevStore();
    }
  }
  loadFromLocalFile() {
    const { storeFile } = this.getDataPaths();
    try {
      if (fs.existsSync(storeFile)) {
        const raw = fs.readFileSync(storeFile, "utf-8");
        const parsed = JSON.parse(raw);
        const seed = createExtendedSeed();
        this.doc = {
          ...seed,
          ...parsed,
          settings: { ...seed.settings, ...parsed.settings || {} },
          meta: { ...seed.meta, ...parsed.meta || {} }
        };
        this.devStorageLoaded = true;
        this.migrateStoreSchema();
        return;
      }
    } catch (err) {
      console.warn("[Brelvano Dev Store] Re-initializing local dev store:", err.message);
    }
    this.doc = createExtendedSeed();
    this.devStorageLoaded = true;
    this.migrateStoreSchema();
    this.writeLocalFileSync();
  }
  writeLocalFileSync() {
    const cfg = getServerConfig();
    if (this.disableFileWritesForTests || cfg.app.isProduction || !cfg.database.allowLocalDevStorage) {
      return;
    }
    const { dataDir, storeFile } = this.getDataPaths();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 448 });
    }
    const tmp = `${storeFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.doc, null, 2), { encoding: "utf-8", mode: 384 });
    fs.renameSync(tmp, storeFile);
  }
  /**
   * Accessor for development/testing local store ONLY (used exclusively by repository dev-adapters).
   */
  get devState() {
    if (!this.devStorageLoaded && !mongoLifecycle.isConnected) {
      const cfg = getServerConfig();
      if (!cfg.app.isProduction && cfg.database.allowLocalDevStorage && !cfg.database.mongodbUri) {
        this.loadFromLocalFile();
      }
    }
    return this.doc;
  }
  /**
   * Backward-compatible alias for dev-mode state access.
   */
  get state() {
    return this.devState;
  }
  /**
   * Persists changes to the development-only local file store.
   * NEVER writes to MongoDB (MongoDB writes are strictly per-document in `server/repositories/`).
   */
  persistDevStore() {
    const cfg = getServerConfig();
    if (this.disableFileWritesForTests || cfg.app.isProduction || !cfg.database.allowLocalDevStorage || mongoLifecycle.isConnected) {
      return;
    }
    if (cfg.app.isVercel) {
      try {
        this.writeLocalFileSync();
      } catch (err) {
        console.error("[Brelvano Dev Store] Save error:", err.message);
      }
      return;
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        this.writeLocalFileSync();
      } catch (err) {
        console.error("[Brelvano Dev Store] Save error:", err.message);
      }
    }, 50);
  }
  /**
   * Backward-compatible alias that delegates strictly to dev-store persistence (never MongoDB snapshots).
   */
  persist() {
    this.persistDevStore();
  }
  /**
   * Resets in-memory dev store for isolated unit tests without writing over real data on disk.
   */
  resetInMemoryForTests(customSeed) {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.disableFileWritesForTests = true;
    this.doc = customSeed ? structuredClone(customSeed) : createExtendedSeed();
    this.devStorageLoaded = true;
    this.initPromise = Promise.resolve();
  }
  getIntegrationStatus() {
    const s = this.doc.settings.analyticsConfig;
    const envStatus = getConfigStatusSummary();
    return {
      databaseEngine: mongoLifecycle.isConnected ? "mongodb" : "local-file",
      authProvider: "mongodb",
      cloudinaryConfigured: envStatus.cloudinaryConfigured,
      cloudinaryCloudName: envStatus.cloudinaryCloudName,
      sessionSecretConfigured: envStatus.sessionSecretConfigured,
      mongodbConfigured: envStatus.mongodbConfigured,
      mongodbConnected: mongoLifecycle.isConnected,
      bkashConfigured: envStatus.bkashConfigured,
      nagadConfigured: envStatus.nagadConfigured,
      resendConfigured: envStatus.resendConfigured,
      resendFromEmail: envStatus.resendFromEmail || `${this.doc.settings.brandName} <onboarding@resend.dev>`,
      smsConfigured: envStatus.smsConfigured,
      ga4Configured: Boolean(s.ga4MeasurementId || envStatus.ga4Configured),
      metaPixelConfigured: Boolean(s.metaPixelId || envStatus.metaPixelConfigured),
      tiktokPixelConfigured: Boolean(s.tiktokPixelId || envStatus.tiktokPixelConfigured),
      adminEnvPasscodeSet: envStatus.adminEnvPasscodeSet,
      adminEnvCredentialsSet: envStatus.adminEnvCredentialsSet,
      mobileApiEnabled: this.doc.settings.mobileApp?.enabled !== false,
      mobileApiKeysCount: (this.doc.mobileApiKeys || []).filter((k) => k.active).length,
      mobileDevicesCount: (this.doc.mobileDevices || []).length,
      mobileAllowedOriginsConfigured: envStatus.mobileAllowedOriginsConfigured
    };
  }
};
var db = new BrelvanoStore();

// server/integrations/cloudinary.ts
import crypto3 from "crypto";
function isCloudinaryConfigured() {
  const { cloudinary } = getServerConfig();
  return Boolean(cloudinary.cloudName && cloudinary.apiKey && cloudinary.apiSecret);
}
function getCloudinaryStatus() {
  const { cloudinary } = getServerConfig();
  const configured = Boolean(cloudinary.cloudName && cloudinary.apiKey && cloudinary.apiSecret);
  return {
    configured,
    cloudName: cloudinary.cloudName || null,
    uploadFolder: cloudinary.uploadFolder || "brelvano/products"
  };
}
function createCloudinarySignature(params, apiSecret) {
  const sorted = Object.keys(params).filter((k) => params[k] !== void 0 && params[k] !== "").sort().map((k) => `${k}=${params[k]}`).join("&");
  return crypto3.createHash("sha1").update(`${sorted}${apiSecret}`).digest("hex");
}
async function uploadImageToCloudinary(options) {
  const { cloudinary } = getServerConfig();
  if (!cloudinary.cloudName || !cloudinary.apiKey || !cloudinary.apiSecret) {
    throw new HttpError(
      503,
      "Cloudinary media storage is not configured on the server.",
      "CLOUDINARY_UNAVAILABLE"
    );
  }
  const folder = (options.folder || cloudinary.uploadFolder || "brelvano/products").replace(/[^a-zA-Z0-9/_-]/g, "").replace(/^\/+|\/+$/g, "") || "brelvano/products";
  const timestamp = Math.floor(Date.now() / 1e3);
  const signature = createCloudinarySignature({ folder, timestamp }, cloudinary.apiSecret);
  const form = new FormData();
  form.append("file", `data:${options.mime};base64,${options.buffer.toString("base64")}`);
  form.append("api_key", cloudinary.apiKey);
  form.append("timestamp", String(timestamp));
  form.append("folder", folder);
  form.append("signature", signature);
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/image/upload`;
  const resp = await fetch(endpoint, { method: "POST", body: form });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.secure_url && !json.url || !json.public_id) {
    throw new HttpError(
      502,
      json.error?.message || "Cloudinary image upload failed.",
      "CLOUDINARY_UPLOAD_FAILED"
    );
  }
  return {
    url: String(json.secure_url || json.url),
    publicId: String(json.public_id),
    width: Number(json.width || 0),
    height: Number(json.height || 0),
    bytes: Number(json.bytes || options.buffer.length),
    format: String(json.format || "")
  };
}
async function deleteCloudinaryImage(publicId) {
  const cleanId = String(publicId || "").trim();
  const { cloudinary } = getServerConfig();
  if (!cleanId || !cloudinary.cloudName || !cloudinary.apiKey || !cloudinary.apiSecret) {
    return { ok: false };
  }
  const timestamp = Math.floor(Date.now() / 1e3);
  const signature = createCloudinarySignature({ public_id: cleanId, timestamp }, cloudinary.apiSecret);
  const body = new URLSearchParams({
    public_id: cleanId,
    api_key: cloudinary.apiKey,
    timestamp: String(timestamp),
    signature
  });
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/image/destroy`;
  try {
    const resp = await fetch(endpoint, { method: "POST", body });
    const json = await resp.json().catch(() => ({}));
    return { ok: resp.ok && (json.result === "ok" || json.result === "not found") };
  } catch {
    return { ok: false };
  }
}

// server/mailer.ts
import { Resend } from "resend";
function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function resolveResendSender(settings, overrideFrom) {
  const raw = (overrideFrom ?? getServerConfig().email.resendFromEmail).trim();
  const safeBrand = settings.brandName.replace(/[\r\n<>"]/g, "").trim() || "Brelvano";
  if (!raw) {
    return `${safeBrand} <onboarding@resend.dev>`;
  }
  if (raw.includes("<") && raw.includes(">")) {
    return raw.replace(/[\r\n]/g, "");
  }
  return `${safeBrand} <${raw.replace(/[\r\n]/g, "")}>`;
}
function resolveAdminRecipient(settings, overrideAdmin) {
  const raw = (overrideAdmin ?? getServerConfig().email.adminNotificationEmail).trim();
  return raw || settings.storeEmail;
}
function wrapBrandedHtml(settings, heading, eyebrow, bodyHtml, cta) {
  const brand = escapeHtml(settings.brandName);
  const tagline = escapeHtml(settings.tagline);
  const address = escapeHtml(settings.storeAddress);
  const phone = escapeHtml(settings.storePhone);
  const email = escapeHtml(settings.storeEmail);
  const ctaBlock = cta ? `<div style="margin:24px 0;">
        <a href="${escapeHtml(cta.url)}" style="display:inline-block;background-color:#D4AF37;color:#0B0B0B;text-decoration:none;font-weight:600;font-size:13px;padding:12px 20px;border-radius:2px;">
          ${escapeHtml(cta.label)}
        </a>
      </div>` : "";
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#0B0B0B;color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:580px;margin:0 auto;background-color:#141414;border:1px solid rgba(212,175,55,0.4);padding:28px;border-radius:4px;">
    <div style="border-bottom:1px solid #262626;padding-bottom:16px;margin-bottom:20px;">
      <div style="color:#D4AF37;font-size:11px;letter-spacing:2px;text-transform:uppercase;">${brand} \xB7 ${escapeHtml(eyebrow)}</div>
      <h1 style="margin:8px 0 0;font-size:22px;color:#FFFFFF;font-weight:600;">${escapeHtml(heading)}</h1>
    </div>
    ${bodyHtml}
    ${ctaBlock}
    <p style="color:#737373;font-size:12px;margin-top:24px;border-top:1px solid #262626;padding-top:14px;line-height:1.5;">
      ${brand} \u2014 ${tagline}<br/>
      ${address}<br/>
      Phone / WhatsApp: ${phone} \xB7 Email: ${email}
    </p>
  </div>
</body>
</html>`;
}
function buildOrderItemsHtml(order) {
  const rows = order.items.map(
    (i) => `<tr>
          <td style="padding:8px 0;border-bottom:1px solid #262626;color:#f5f5f5;">
            ${escapeHtml(i.productName)} <span style="color:#a3a3a3;">(${escapeHtml(i.color)} / ${escapeHtml(i.size)}) \xD7 ${i.quantity}</span>
          </td>
          <td style="padding:8px 0;border-bottom:1px solid #262626;color:#D4AF37;text-align:right;font-family:monospace;">
            \u09F3${i.lineTotal.toLocaleString()}
          </td>
        </tr>`
  ).join("");
  const discountRow = order.discountAmount > 0 ? `<tr>
          <td style="padding:8px 0;color:#34d399;">Discount${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ""}</td>
          <td style="padding:8px 0;color:#34d399;text-align:right;font-family:monospace;">-\u09F3${order.discountAmount.toLocaleString()}</td>
        </tr>` : "";
  return `<table style="width:100%;border-collapse:collapse;margin:18px 0;font-size:13px;">
    ${rows}
    ${discountRow}
    <tr>
      <td style="padding:8px 0;color:#a3a3a3;">Delivery (${escapeHtml(order.deliveryZone)})</td>
      <td style="padding:8px 0;color:#f5f5f5;text-align:right;font-family:monospace;">\u09F3${order.deliveryCharge.toLocaleString()}</td>
    </tr>
    <tr>
      <td style="padding:10px 0;color:#FFFFFF;font-weight:bold;">Total (${escapeHtml(order.paymentMethod)})</td>
      <td style="padding:10px 0;color:#D4AF37;font-weight:bold;text-align:right;font-family:monospace;">\u09F3${order.totalAmount.toLocaleString()}</td>
    </tr>
  </table>`;
}
function buildOrderItemsText(order) {
  return order.items.map(
    (i) => `\u2022 ${i.productName} (${i.color} / ${i.size}) \xD7 ${i.quantity} \u2014 \u09F3${i.lineTotal.toLocaleString()}`
  ).join("\n");
}
async function dispatchResendEmail(params, options) {
  const sentAt = (/* @__PURE__ */ new Date()).toISOString();
  const from = resolveResendSender(params.settings, options?.fromEmail);
  const apiKey = (options?.apiKey ?? getServerConfig().email.resendApiKey).trim();
  const recipient = params.recipient.trim();
  if (!recipient || !recipient.includes("@")) {
    const errMsg = "Invalid recipient email address.";
    console.warn(`[Brelvano Resend] Skipped "${params.tag}" email: ${errMsg}`);
    return {
      provider: "resend",
      sent: false,
      status: "Failed",
      error: errMsg,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt
    };
  }
  if (!options?.client && !apiKey) {
    const notice = "RESEND_API_KEY is not configured in server environment; email logged locally.";
    console.info(`[Brelvano Resend] [${params.tag}] ${notice} (to: ${recipient})`);
    return {
      provider: "resend",
      sent: false,
      status: "Logged",
      error: notice,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt
    };
  }
  try {
    const client = options?.client ?? new Resend(apiKey);
    const { data, error } = await client.emails.send({
      from,
      to: recipient,
      replyTo: params.settings.storeEmail,
      subject: params.subject,
      text: params.textBody,
      html: params.htmlBody,
      tags: [{ name: "category", value: params.tag.replace(/[^a-zA-Z0-9_-]/g, "_") }]
    });
    if (error || !data?.id) {
      const errMsg = error?.message || "Resend API did not return a delivery message ID.";
      console.error(`[Brelvano Resend] Delivery failed [${params.tag}] to ${recipient}: ${errMsg}`);
      return {
        provider: "resend",
        sent: false,
        status: "Failed",
        error: errMsg,
        from,
        recipient,
        subject: params.subject,
        textBody: params.textBody,
        htmlBody: params.htmlBody,
        sentAt
      };
    }
    console.info(`[Brelvano Resend] Dispatched [${params.tag}] to ${recipient} (id: ${data.id})`);
    return {
      provider: "resend",
      sent: true,
      status: "Dispatched",
      messageId: data.id,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt
    };
  } catch (err) {
    const errMsg = err.message || "Unexpected Resend transport error.";
    console.error(`[Brelvano Resend] Exception [${params.tag}] to ${recipient}: ${errMsg}`);
    return {
      provider: "resend",
      sent: false,
      status: "Failed",
      error: errMsg,
      from,
      recipient,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      sentAt
    };
  }
}
async function sendWelcomeEmail(user, settings, baseUrl, options) {
  const accountUrl = `${baseUrl}/account`;
  const shopUrl = `${baseUrl}/shop`;
  const subject = `Welcome to ${settings.brandName} \u2014 Your Atelier Account Is Active`;
  const textBody = [
    `Dear ${user.name},`,
    "",
    `Welcome to ${settings.brandName}. Your customer account is now active.`,
    "",
    `With your ${settings.brandName} account you can:`,
    `\u2022 Track orders live from acceptance through delivery`,
    `\u2022 Save your favourite luxury pieces to your personal wishlist`,
    `\u2022 Unlock verified 1\u20135 star ratings and reviews once your deliveries arrive`,
    "",
    `Explore the latest collection: ${shopUrl}`,
    `Visit your account: ${accountUrl}`,
    "",
    `Warm regards,`,
    `${settings.brandName} \u2014 ${settings.tagline}`
  ].join("\n");
  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(user.name)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      Welcome to <strong style="color:#D4AF37;">${escapeHtml(settings.brandName)}</strong>. Your personal client account is now active and ready for seamless checkout, saved wishlists, and live order tracking.
    </p>
    <ul style="color:#d4d4d4;font-size:13px;line-height:1.8;padding-left:18px;margin:16px 0;">
      <li>Track every dispatch in real time from our Dhaka atelier</li>
      <li>Sync your saved wishlist across sessions</li>
      <li>Rate &amp; review your delivered purchases directly from your account</li>
    </ul>`;
  const htmlBody = wrapBrandedHtml(settings, `Welcome to ${settings.brandName}`, "Client Account", bodyHtml, {
    label: "Explore the Collection",
    url: shopUrl
  });
  return dispatchResendEmail(
    {
      recipient: user.email,
      subject,
      textBody,
      htmlBody,
      tag: "customer_registration",
      settings
    },
    options
  );
}
async function sendOrderConfirmationEmail(order, settings, baseUrl, options) {
  const tokenQuery = options?.deliveryConfirmToken ? `&token=${encodeURIComponent(options.deliveryConfirmToken)}` : "";
  const trackUrl = `${baseUrl}/track-order?order=${encodeURIComponent(order.orderNumber)}${tokenQuery}`;
  const subject = `Order ${order.orderNumber} Confirmed \u2014 ${settings.brandName}`;
  const textBody = [
    `Dear ${order.customerName},`,
    "",
    `Thank you for your order with ${settings.brandName}! We have received order ${order.orderNumber}.`,
    "",
    `Order Summary:`,
    buildOrderItemsText(order),
    order.discountAmount > 0 ? `Discount: -\u09F3${order.discountAmount.toLocaleString()}` : null,
    `Delivery Charge (${order.deliveryZone}): \u09F3${order.deliveryCharge.toLocaleString()}`,
    `Total Payable (${order.paymentMethod}): \u09F3${order.totalAmount.toLocaleString()}`,
    `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
    `Shipping Address: ${order.shippingAddress.streetAddress}, ${order.shippingAddress.area}, ${order.shippingAddress.district}`,
    "",
    `Track your order live:`,
    trackUrl,
    "",
    `Warm regards,`,
    `${settings.brandName} \u2014 ${settings.tagline}`
  ].filter((line) => line !== null).join("\n");
  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(order.customerName)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      Thank you for choosing <strong style="color:#D4AF37;">${escapeHtml(settings.brandName)}</strong>. We have received your order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> and our atelier team is preparing it for review.
    </p>
    ${buildOrderItemsHtml(order)}
    <p style="color:#a3a3a3;font-size:12px;line-height:1.6;">
      <strong>Shipping To:</strong> ${escapeHtml(order.shippingAddress.streetAddress)}, ${escapeHtml(order.shippingAddress.area)}, ${escapeHtml(order.shippingAddress.district)}<br/>
      <strong>Courier:</strong> ${escapeHtml(order.courierName)} \xB7 <strong>Tracking:</strong> <code>${escapeHtml(order.trackingCode)}</code>
    </p>`;
  const htmlBody = wrapBrandedHtml(
    settings,
    `Order ${order.orderNumber} Received`,
    "Order Confirmation",
    bodyHtml,
    { label: "Track Your Order Live", url: trackUrl }
  );
  return dispatchResendEmail(
    {
      recipient: order.customerEmail,
      subject,
      textBody,
      htmlBody,
      tag: "order_confirmation",
      settings
    },
    options
  );
}
async function sendPasswordResetEmail(user, resetUrl, expiresMinutes, settings, options) {
  const subject = `Reset Your ${settings.brandName} Password`;
  const textBody = [
    `Dear ${user.name},`,
    "",
    `We received a request to reset the password for your ${settings.brandName} account (${user.email}).`,
    "",
    `Use the secure one-time link below within ${expiresMinutes} minutes to set a new password:`,
    resetUrl,
    "",
    `If you did not request a password reset, you can safely ignore this email\u2014your password will remain unchanged.`,
    "",
    `${settings.brandName} Security Team`
  ].join("\n");
  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(user.name)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      We received a request to reset the password for your ${escapeHtml(settings.brandName)} account. Click the button below to choose a new password. This secure link expires in <strong>${expiresMinutes} minutes</strong> and can only be used once.
    </p>
    <p style="color:#a3a3a3;font-size:12px;line-height:1.6;">
      If you did not request this change, please ignore this message\u2014your account remains secure.
    </p>`;
  const htmlBody = wrapBrandedHtml(settings, "Password Reset Request", "Account Security", bodyHtml, {
    label: "Set a New Password",
    url: resetUrl
  });
  return dispatchResendEmail(
    {
      recipient: user.email,
      subject,
      textBody,
      htmlBody,
      tag: "password_reset",
      settings
    },
    options
  );
}
async function sendOrderStatusEmail(order, status, settings, baseUrl, note, options) {
  const tokenQuery = options?.deliveryConfirmToken && ["Confirmed", "Processing", "Packed", "Shipped", "Out for Delivery"].includes(status) ? `&token=${encodeURIComponent(options.deliveryConfirmToken)}` : "";
  const trackUrl = `${baseUrl}/track-order?order=${encodeURIComponent(order.orderNumber)}${tokenQuery}`;
  const itemsLines = buildOrderItemsText(order);
  let subject = `Order ${order.orderNumber} Status Updated: ${status} \u2014 ${settings.brandName}`;
  let heading = `Order ${order.orderNumber} \xB7 ${status}`;
  let leadHtml = `Your ${escapeHtml(settings.brandName)} order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been updated to <strong>${escapeHtml(status)}</strong>.`;
  let ctaLabel = "Track Your Order Live";
  let textLines = [];
  if (status === "Delivered") {
    subject = `Order ${order.orderNumber} Delivered \u2014 Thank You & Rate Your ${settings.brandName} Purchase`;
    heading = `Order ${order.orderNumber} Delivered`;
    leadHtml = `Your ${escapeHtml(settings.brandName)} order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been successfully delivered. Your <strong>1\u20135 Star Rating &amp; Customer Comment</strong> option is now unlocked!`;
    ctaLabel = "\u2605 Rate & Comment on Your Delivered Order";
    textLines = [
      `Dear ${order.customerName},`,
      "",
      `Great news! Your ${settings.brandName} order ${order.orderNumber} has been marked as DELIVERED.`,
      "",
      `Order Summary:`,
      itemsLines,
      `Delivery Charge (${order.deliveryZone}): \u09F3${order.deliveryCharge.toLocaleString()}`,
      `Total Paid (${order.paymentMethod}): \u09F3${order.totalAmount.toLocaleString()}`,
      `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
      `Delivered To: ${order.shippingAddress.streetAddress}, ${order.shippingAddress.area}, ${order.shippingAddress.district}`,
      "",
      `\u2605 Rate & Review Your Delivered Items:`,
      `Your star rating and comment option is now unlocked! Share your 1\u20135 star rating and feedback here:`,
      `${trackUrl}#rate-order`,
      "",
      `Warm regards,`,
      `${settings.brandName} \u2014 ${settings.tagline}`
    ];
  } else if (status === "Confirmed") {
    subject = `Order ${order.orderNumber} Accepted & Confirmed \u2014 ${settings.brandName}`;
    heading = `Order ${order.orderNumber} Accepted`;
    leadHtml = `Your order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been accepted by our atelier. Once your delivery arrives, you will be able to rate your items with stars and leave a verified review.`;
    textLines = [
      `Dear ${order.customerName},`,
      "",
      `Your ${settings.brandName} order ${order.orderNumber} has been accepted and confirmed.`,
      "",
      `Items:`,
      itemsLines,
      `Delivery Charge (${order.deliveryZone}): \u09F3${order.deliveryCharge.toLocaleString()}`,
      `Total Payable (${order.paymentMethod}): \u09F3${order.totalAmount.toLocaleString()}`,
      "",
      `Note: Once your order is delivered, the 1\u20135 star rating and review option will automatically unlock on your order tracking page:`,
      trackUrl,
      "",
      `${settings.brandName} \u2014 ${settings.tagline}`
    ];
  } else if (status === "Shipped") {
    subject = `Order ${order.orderNumber} Dispatched via ${order.courierName} \u2014 ${settings.brandName}`;
    heading = `Order ${order.orderNumber} Shipped`;
    leadHtml = `Your order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> is on the way via <strong>${escapeHtml(order.courierName)}</strong> (Tracking: <code>${escapeHtml(order.trackingCode)}</code>).`;
    textLines = [
      `Dear ${order.customerName},`,
      "",
      `Your ${settings.brandName} order ${order.orderNumber} has been dispatched via ${order.courierName} (Tracking: ${order.trackingCode}).`,
      "",
      `Track your delivery and confirm receipt here:`,
      trackUrl,
      "",
      `${settings.brandName} \u2014 ${settings.tagline}`
    ];
  } else {
    textLines = [
      `Dear ${order.customerName},`,
      "",
      `Your ${settings.brandName} order ${order.orderNumber} status is now: ${status}.`,
      note ? `Note: ${note}` : null,
      "",
      `Order Total: \u09F3${order.totalAmount.toLocaleString()} (${order.paymentMethod})`,
      `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
      "",
      `View live status: ${trackUrl}`,
      "",
      `${settings.brandName} \u2014 ${settings.tagline}`
    ].filter((line) => line !== null);
  }
  const noteHtml = note ? `<p style="color:#C5A059;font-size:13px;background:#0B0B0B;border:1px solid #262626;padding:10px 12px;border-radius:2px;">Note: ${escapeHtml(note)}</p>` : "";
  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">Dear <strong>${escapeHtml(order.customerName)}</strong>,</p>
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">${leadHtml}</p>
    ${noteHtml}
    ${buildOrderItemsHtml(order)}`;
  const htmlBody = wrapBrandedHtml(settings, heading, "Order Update", bodyHtml, {
    label: ctaLabel,
    url: status === "Delivered" ? `${trackUrl}#rate-order` : trackUrl
  });
  return dispatchResendEmail(
    {
      recipient: order.customerEmail,
      subject,
      textBody: textLines.join("\n"),
      htmlBody,
      tag: `order_status_${status.toLowerCase().replace(/\s+/g, "_")}`,
      settings
    },
    options
  );
}
async function sendAdminNotificationEmail(event, settings, baseUrl, options) {
  const adminRecipient = resolveAdminRecipient(settings, options?.adminEmail);
  const adminUrl = `${baseUrl}/admin`;
  let subject = "";
  let heading = "";
  let textBody = "";
  let bodyHtml = "";
  let tag = "admin_notification";
  if (event.type === "new_order") {
    const { order } = event;
    tag = "admin_new_order";
    subject = `[New Order] ${order.orderNumber} \u2014 \u09F3${order.totalAmount.toLocaleString()} (${order.customerName})`;
    heading = `New Order Received: ${order.orderNumber}`;
    textBody = [
      `New order placed on ${settings.brandName}.`,
      "",
      `Order #: ${order.orderNumber}`,
      `Customer: ${order.customerName} (${order.customerEmail} \xB7 ${order.customerPhone})`,
      `Payment: ${order.paymentMethod} (${order.paymentStatus})`,
      `Zone: ${order.deliveryZone}`,
      "",
      `Items:`,
      buildOrderItemsText(order),
      `Delivery Charge: \u09F3${order.deliveryCharge.toLocaleString()}`,
      `Order Total: \u09F3${order.totalAmount.toLocaleString()}`,
      "",
      `Manage in Admin Console: ${adminUrl}`
    ].join("\n");
    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        A new order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> has been placed by <strong>${escapeHtml(order.customerName)}</strong> (${escapeHtml(order.customerEmail)} \xB7 ${escapeHtml(order.customerPhone)}).
      </p>
      ${buildOrderItemsHtml(order)}
      <p style="color:#a3a3a3;font-size:12px;">
        Payment: <strong>${escapeHtml(order.paymentMethod)}</strong> (${escapeHtml(order.paymentStatus)}) \xB7 Zone: <strong>${escapeHtml(order.deliveryZone)}</strong>
      </p>`;
  } else if (event.type === "low_stock") {
    tag = "admin_low_stock";
    subject = `[Low Stock Alert] ${event.sku} \u2014 ${event.remainingStock} unit(s) remaining`;
    heading = `Low Stock Alert: ${event.sku}`;
    textBody = [
      `Inventory threshold reached on ${settings.brandName}.`,
      "",
      `Product: ${event.productName}`,
      `Variant: ${event.color} / ${event.size}`,
      `SKU: ${event.sku}`,
      `Remaining Stock: ${event.remainingStock} unit(s)`,
      "",
      `Restock via Admin Inventory: ${adminUrl}`
    ].join("\n");
    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        <strong>${escapeHtml(event.productName)}</strong> (${escapeHtml(event.color)} / ${escapeHtml(event.size)}, SKU: <code>${escapeHtml(event.sku)}</code>) is down to <strong style="color:#f59e0b;">${event.remainingStock} unit(s)</strong>.
      </p>`;
  } else if (event.type === "delivery_confirmed") {
    const { order } = event;
    tag = "admin_delivery_confirmed";
    subject = `[Delivery Confirmed] Order ${order.orderNumber} by ${order.customerName}`;
    heading = `Customer Confirmed Delivery: ${order.orderNumber}`;
    textBody = [
      `Customer ${order.customerName} (${order.customerEmail}) confirmed delivery receipt for order ${order.orderNumber}.`,
      `Order Total: \u09F3${order.totalAmount.toLocaleString()} (${order.paymentMethod})`,
      `Status is now Delivered and customer star rating & review access is unlocked.`,
      "",
      `View in Admin Console: ${adminUrl}`
    ].join("\n");
    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        <strong>${escapeHtml(order.customerName)}</strong> (${escapeHtml(order.customerEmail)}) confirmed receipt of order <strong style="color:#D4AF37;">${escapeHtml(order.orderNumber)}</strong> (\u09F3${order.totalAmount.toLocaleString()}).
      </p>`;
  } else {
    tag = "admin_new_customer";
    subject = `[New Customer] ${event.customerName} registered on ${settings.brandName}`;
    heading = `New Customer Registration`;
    textBody = [
      `A new customer account was created on ${settings.brandName}:`,
      `Name: ${event.customerName}`,
      `Email: ${event.customerEmail}`,
      `Phone: ${event.customerPhone}`,
      "",
      `View Customers in Admin Console: ${adminUrl}`
    ].join("\n");
    bodyHtml = `
      <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
        New client registered: <strong>${escapeHtml(event.customerName)}</strong> (${escapeHtml(event.customerEmail)} \xB7 ${escapeHtml(event.customerPhone)}).
      </p>`;
  }
  const htmlBody = wrapBrandedHtml(settings, heading, "Admin Alert", bodyHtml, {
    label: "Open Brelvano Admin Console",
    url: adminUrl
  });
  return dispatchResendEmail(
    {
      recipient: adminRecipient,
      subject,
      textBody,
      htmlBody,
      tag,
      settings
    },
    options
  );
}
async function sendTestResendEmail(recipient, settings, baseUrl, options) {
  const subject = `${settings.brandName} \u2014 Resend Email API Integration Test`;
  const textBody = [
    `This is a transactional email verification test from ${settings.brandName}.`,
    `Provider: Resend Official Node.js SDK`,
    `Sender: ${resolveResendSender(settings, options?.fromEmail)}`,
    `Timestamp: ${(/* @__PURE__ */ new Date()).toISOString()}`,
    `Storefront URL: ${baseUrl}`
  ].join("\n");
  const bodyHtml = `
    <p style="color:#d4d4d4;font-size:14px;line-height:1.6;">
      Your <strong style="color:#D4AF37;">Resend Email API</strong> integration for <strong>${escapeHtml(settings.brandName)}</strong> is active and sending transactional emails cleanly.
    </p>
    <p style="color:#a3a3a3;font-size:12px;">
      Configured flows: Customer Registration \xB7 Order Confirmation \xB7 Password Reset \xB7 Order Status Updates \xB7 Admin Alerts
    </p>`;
  const htmlBody = wrapBrandedHtml(settings, "Resend Integration Verified", "System Test", bodyHtml, {
    label: "Open Storefront",
    url: baseUrl
  });
  return dispatchResendEmail(
    {
      recipient,
      subject,
      textBody,
      htmlBody,
      tag: "admin_test_email",
      settings
    },
    options
  );
}

// server/repositories/storageMode.ts
function resolveActiveStorageMode(rawEnv = process.env) {
  const cfg = getServerConfig(rawEnv);
  if (mongoLifecycle.isConnected) {
    return "mongodb";
  }
  if (cfg.app.isProduction) {
    return "unavailable";
  }
  if (cfg.database.mongodbUri) {
    return "unavailable";
  }
  if (!cfg.database.allowLocalDevStorage) {
    return "unavailable";
  }
  return "local-dev";
}
function assertDatabaseAvailable(rawEnv = process.env) {
  const mode = resolveActiveStorageMode(rawEnv);
  if (mode === "unavailable") {
    const cfg = getServerConfig(rawEnv);
    if (cfg.app.isProduction) {
      throw new DatabaseUnavailableError(
        "Primary MongoDB Atlas database is unavailable in production mode. Service requests are paused safely."
      );
    }
    if (cfg.database.mongodbUri) {
      throw new DatabaseUnavailableError(
        "Configured MongoDB Atlas database is currently disconnected. Refusing silent fallback."
      );
    }
    throw new DatabaseUnavailableError(
      "Database is not configured and local development storage is disabled (ALLOW_LOCAL_DEV_STORAGE=false)."
    );
  }
  return mode;
}
var keyLocks = /* @__PURE__ */ new Map();
async function withConcurrencyLock(key, work) {
  const previous = keyLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  keyLocks.set(key, chained);
  await previous;
  try {
    return await work();
  } finally {
    release();
    if (keyLocks.get(key) === chained) {
      keyLocks.delete(key);
    }
  }
}

// server/repositories/coreRepositories.ts
import crypto4 from "crypto";
function stripMongoInternal(doc) {
  if (!doc || typeof doc !== "object") return doc;
  const obj = { ...doc };
  delete obj._id;
  delete obj.__v;
  if (obj.createdAt instanceof Date) obj.createdAt = obj.createdAt.toISOString();
  if (obj.updatedAt instanceof Date) obj.updatedAt = obj.updatedAt.toISOString();
  return obj;
}
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
var userRepository = {
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await UserModel.find({ deletedAt: null }).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    return [...db.devState.users];
  },
  async count() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      return UserModel.countDocuments({ deletedAt: null });
    }
    return db.devState.users.length;
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await UserModel.findOne({ id, deletedAt: null }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.users.find((u) => u.id === id) || null;
  },
  async findByEmail(email) {
    const clean = email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await UserModel.findOne({ email: clean, deletedAt: null }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.users.find((u) => u.email.toLowerCase() === clean) || null;
  },
  async create(user, session) {
    const mode = assertDatabaseAvailable();
    const normalized = {
      ...user,
      email: user.email.trim().toLowerCase()
    };
    if (mode === "mongodb") {
      const [created] = await UserModel.create([normalized], session ? { session } : void 0);
      return stripMongoInternal(created.toObject());
    }
    db.devState.users.push(normalized);
    db.persistDevStore();
    return normalized;
  },
  async updateById(id, patch, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await UserModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: patch },
        { new: true, session }
      ).lean();
      return updated ? stripMongoInternal(updated) : null;
    }
    const existing = db.devState.users.find((u) => u.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await UserModel.updateOne(
        { id, deletedAt: null },
        { $set: { deletedAt: /* @__PURE__ */ new Date(), status: "Suspended" } }
      );
      return res.modifiedCount > 0;
    }
    const idx = db.devState.users.findIndex((u) => u.id === id);
    if (idx === -1) return false;
    db.devState.users.splice(idx, 1);
    db.persistDevStore();
    return true;
  }
};
var adminUserRepository = {
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await AdminUserModel.find({}).sort({ createdAt: 1 }).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    return [...db.devState.adminUsers];
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await AdminUserModel.findOne({ id }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.adminUsers.find((a) => a.id === id) || null;
  },
  async findByEmail(email) {
    const clean = email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await AdminUserModel.findOne({ email: clean }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.adminUsers.find((a) => a.email.toLowerCase() === clean) || null;
  },
  async findSuperAdmin() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await AdminUserModel.findOne({ role: "Super Admin" }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.adminUsers.find((a) => a.role === "Super Admin") || null;
  },
  async create(admin) {
    const mode = assertDatabaseAvailable();
    const normalized = { ...admin, email: admin.email.trim().toLowerCase() };
    if (mode === "mongodb") {
      const created = await AdminUserModel.create(normalized);
      return stripMongoInternal(created.toObject());
    }
    db.devState.adminUsers.push(normalized);
    db.persistDevStore();
    return normalized;
  },
  async updateById(id, patch) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await AdminUserModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean();
      return updated ? stripMongoInternal(updated) : null;
    }
    const existing = db.devState.adminUsers.find((a) => a.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  }
};
var categoryRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = options.activeOnly ? { status: { $ne: "Inactive" } } : {};
      const docs = await CategoryModel.find(filter).sort({ displayOrder: 1 }).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    let list = [...db.devState.categories];
    if (options.activeOnly) {
      list = list.filter((c) => (c.status || "Active") === "Active");
    }
    return list.sort((a, b) => a.displayOrder - b.displayOrder);
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await CategoryModel.findOne({ id }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.categories.find((c) => c.id === id) || null;
  },
  async findBySlugOrAlias(slugOrId) {
    const clean = slugOrId.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const orClauses = [{ slug: clean }, { id: slugOrId.trim() }];
      if (clean === "womens" || clean === "women's") {
        orClauses.push({ id: "cat-womens" });
      }
      const doc = await CategoryModel.findOne({ $or: orClauses }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.categories.find(
      (c) => c.slug.toLowerCase() === clean || c.id.toLowerCase() === clean || (clean === "womens" || clean === "women's") && c.id === "cat-womens"
    ) || null;
  },
  async existsBySlug(slug, excludeId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const query = { slug: slug.toLowerCase() };
      if (excludeId) query.id = { $ne: excludeId };
      return Boolean(await CategoryModel.exists(query));
    }
    return db.devState.categories.some(
      (c) => c.slug.toLowerCase() === slug.toLowerCase() && c.id !== excludeId
    );
  },
  async count() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") return CategoryModel.countDocuments();
    return db.devState.categories.length;
  },
  async create(category) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await CategoryModel.create(category);
      const out = stripMongoInternal(created.toObject());
      await subcategoryRepository.syncForCategory(out.id, out.subcategories);
      return out;
    }
    db.devState.categories.push(category);
    await subcategoryRepository.syncForCategory(category.id, category.subcategories);
    db.persistDevStore();
    return category;
  },
  async updateById(id, patch) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await CategoryModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean();
      if (!updated) return null;
      const out = stripMongoInternal(updated);
      if (patch.subcategories) {
        await subcategoryRepository.syncForCategory(out.id, out.subcategories);
      }
      return out;
    }
    const existing = db.devState.categories.find((c) => c.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    if (patch.subcategories) {
      await subcategoryRepository.syncForCategory(existing.id, existing.subcategories);
    }
    db.persistDevStore();
    return existing;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const removed2 = await CategoryModel.findOneAndDelete({ id }).lean();
      if (removed2) {
        await SubcategoryModel.deleteMany({ categoryId: id });
      }
      return removed2 ? stripMongoInternal(removed2) : null;
    }
    const idx = db.devState.categories.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const [removed] = db.devState.categories.splice(idx, 1);
    db.devState.subcategories = db.devState.subcategories.filter((s) => s.categoryId !== id);
    db.persistDevStore();
    return removed;
  }
};
var subcategoryRepository = {
  async findByCategoryId(categoryId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await SubcategoryModel.find({ categoryId }).sort({ displayOrder: 1 }).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    return db.devState.subcategories.filter((s) => s.categoryId === categoryId).sort((a, b) => a.displayOrder - b.displayOrder);
  },
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await SubcategoryModel.find({}).sort({ categoryId: 1, displayOrder: 1 }).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    return [...db.devState.subcategories];
  },
  async syncForCategory(categoryId, names) {
    const mode = assertDatabaseAvailable();
    const records = names.map((name, idx) => {
      const slug = slugifyText(name) || `sub-${idx + 1}`;
      return {
        id: `subcat-${categoryId}-${slug}`,
        categoryId,
        name,
        slug,
        status: "Active",
        displayOrder: idx + 1
      };
    });
    if (mode === "mongodb") {
      const keepSlugs = records.map((r) => r.slug);
      await SubcategoryModel.deleteMany({ categoryId, slug: { $nin: keepSlugs } });
      if (records.length > 0) {
        await SubcategoryModel.bulkWrite(
          records.map((r) => ({
            updateOne: {
              filter: { categoryId: r.categoryId, slug: r.slug },
              update: {
                $set: {
                  id: r.id,
                  name: r.name,
                  status: r.status,
                  displayOrder: r.displayOrder
                }
              },
              upsert: true
            }
          }))
        );
      }
      return records;
    }
    db.devState.subcategories = [
      ...db.devState.subcategories.filter((s) => s.categoryId !== categoryId),
      ...records
    ];
    db.persistDevStore();
    return records;
  }
};
var productRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = { deletedAt: null };
      if (options.activeOnly) filter.status = { $nin: ["Draft", "Archived"] };
      const docs = await ProductModel.find(filter).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    let list = [...db.devState.products];
    if (options.activeOnly) {
      list = list.filter((p) => (p.status || "Active") === "Active");
    }
    return list;
  },
  async query(filters) {
    const mode = assertDatabaseAvailable();
    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 20));
    const skip = (page - 1) * limit;
    let resolvedCategoryId = null;
    if (filters.category && filters.category.toLowerCase() !== "all") {
      const cat = await categoryRepository.findBySlugOrAlias(filters.category);
      resolvedCategoryId = cat ? cat.id : "__none__";
    }
    if (mode === "mongodb") {
      const mongoFilter = { deletedAt: null };
      if (filters.status !== "all") {
        mongoFilter.status = filters.status || "Active";
      }
      if (resolvedCategoryId) {
        mongoFilter.categoryId = resolvedCategoryId;
      }
      if (filters.subcategory && filters.subcategory.toLowerCase() !== "all") {
        mongoFilter.subcategory = new RegExp(`^${escapeRegex(filters.subcategory.trim())}$`, "i");
      }
      if (filters.brand && filters.brand.toLowerCase() !== "all") {
        mongoFilter.brand = new RegExp(`^${escapeRegex(filters.brand.trim())}$`, "i");
      }
      if (filters.size && filters.size.toLowerCase() !== "all") {
        mongoFilter.variants = {
          $elemMatch: {
            size: new RegExp(`^${escapeRegex(filters.size.trim())}$`, "i"),
            available: true
          }
        };
      }
      if (filters.color && filters.color.toLowerCase() !== "all") {
        mongoFilter.$and = [
          ...Array.isArray(mongoFilter.$and) ? mongoFilter.$and : [],
          {
            variants: {
              $elemMatch: {
                color: new RegExp(`^${escapeRegex(filters.color.trim())}$`, "i"),
                available: true
              }
            }
          }
        ];
      }
      if (Number.isFinite(filters.minPrice) && (filters.minPrice || 0) > 0) {
        mongoFilter.discountedPrice = {
          ...mongoFilter.discountedPrice || {},
          $gte: filters.minPrice
        };
      }
      if (Number.isFinite(filters.maxPrice) && (filters.maxPrice || 0) > 0) {
        mongoFilter.discountedPrice = {
          ...mongoFilter.discountedPrice || {},
          $lte: filters.maxPrice
        };
      }
      if (Number.isFinite(filters.minRating) && (filters.minRating || 0) > 0) {
        mongoFilter.ratingAverage = { $gte: filters.minRating };
      }
      if (filters.q && filters.q.trim()) {
        const rx = new RegExp(escapeRegex(filters.q.trim()), "i");
        mongoFilter.$or = [
          { name: rx },
          { description: rx },
          { sku: rx },
          { brand: rx },
          { subcategory: rx }
        ];
      }
      const sortSpec = filters.sort === "price_asc" ? { discountedPrice: 1 } : filters.sort === "price_desc" ? { discountedPrice: -1 } : filters.sort === "rating" ? { ratingAverage: -1, ratingCount: -1 } : filters.sort === "newest" ? { createdAt: -1 } : { featured: -1, createdAt: -1 };
      const [docs, total2] = await Promise.all([
        ProductModel.find(mongoFilter).sort(sortSpec).skip(skip).limit(limit).lean(),
        ProductModel.countDocuments(mongoFilter)
      ]);
      const totalPages2 = Math.max(1, Math.ceil(total2 / limit));
      return {
        items: docs.map((d) => stripMongoInternal(d)),
        pagination: { page, limit, total: total2, totalPages: totalPages2, hasNext: page < totalPages2 }
      };
    }
    let list = [...db.devState.products];
    if (filters.status !== "all") {
      const targetStatus = filters.status || "Active";
      list = list.filter((p) => (p.status || "Active") === targetStatus);
    }
    if (resolvedCategoryId) {
      list = list.filter((p) => p.categoryId === resolvedCategoryId);
    }
    if (filters.subcategory && filters.subcategory.toLowerCase() !== "all") {
      const sub = filters.subcategory.trim().toLowerCase();
      list = list.filter((p) => p.subcategory.trim().toLowerCase() === sub);
    }
    if (filters.brand && filters.brand.toLowerCase() !== "all") {
      const brand = filters.brand.trim().toLowerCase();
      list = list.filter((p) => (p.brand || "Brelvano").trim().toLowerCase() === brand);
    }
    if (filters.size && filters.size.toLowerCase() !== "all") {
      const size = filters.size.trim().toLowerCase();
      list = list.filter((p) => p.variants.some((v) => v.size.toLowerCase() === size && v.available));
    }
    if (filters.color && filters.color.toLowerCase() !== "all") {
      const color = filters.color.trim().toLowerCase();
      list = list.filter((p) => p.variants.some((v) => v.color.toLowerCase() === color && v.available));
    }
    if (Number.isFinite(filters.minPrice) && (filters.minPrice || 0) > 0) {
      list = list.filter((p) => p.discountedPrice >= (filters.minPrice || 0));
    }
    if (Number.isFinite(filters.maxPrice) && (filters.maxPrice || 0) > 0) {
      list = list.filter((p) => p.discountedPrice <= (filters.maxPrice || 0));
    }
    if (Number.isFinite(filters.minRating) && (filters.minRating || 0) > 0) {
      list = list.filter((p) => p.ratingAverage >= (filters.minRating || 0));
    }
    if (filters.q && filters.q.trim()) {
      const q = filters.q.trim().toLowerCase();
      list = list.filter(
        (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.brand || "").toLowerCase().includes(q) || p.subcategory.toLowerCase().includes(q)
      );
    }
    if (filters.sort === "price_asc") list.sort((a, b) => a.discountedPrice - b.discountedPrice);
    else if (filters.sort === "price_desc") list.sort((a, b) => b.discountedPrice - a.discountedPrice);
    else if (filters.sort === "rating") list.sort((a, b) => b.ratingAverage - a.ratingAverage);
    else if (filters.sort === "newest") list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      items: list.slice(skip, skip + limit),
      pagination: { page, limit, total, totalPages, hasNext: page < totalPages }
    };
  },
  async findById(id, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await ProductModel.findOne({ id, deletedAt: null }, null, { session }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.products.find((p) => p.id === id) || null;
  },
  async findBySlugOrId(slugOrId, activeOnly = false) {
    const key = slugOrId.trim();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {
        deletedAt: null,
        $or: [{ slug: key }, { id: key }]
      };
      if (activeOnly) filter.status = { $nin: ["Draft", "Archived"] };
      const doc = await ProductModel.findOne(filter).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.products.find(
      (p) => (p.slug === key || p.id === key) && (!activeOnly || (p.status || "Active") === "Active")
    ) || null;
  },
  async findRelated(productId, categoryId, limit = 4) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await ProductModel.find({
        deletedAt: null,
        status: { $nin: ["Draft", "Archived"] },
        id: { $ne: productId },
        categoryId
      }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    return db.devState.products.filter(
      (p) => (p.status || "Active") === "Active" && p.id !== productId && p.categoryId === categoryId
    ).slice(0, limit);
  },
  async existsBySlug(slug, excludeId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const query = { slug, deletedAt: null };
      if (excludeId) query.id = { $ne: excludeId };
      return Boolean(await ProductModel.exists(query));
    }
    return db.devState.products.some((p) => p.slug === slug && p.id !== excludeId);
  },
  async create(product) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await ProductModel.create(product);
      return stripMongoInternal(created.toObject());
    }
    db.devState.products.unshift(product);
    db.persistDevStore();
    return product;
  },
  async updateById(id, patch, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await ProductModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: patch },
        { new: true, session }
      ).lean();
      return updated ? stripMongoInternal(updated) : null;
    }
    const idx = db.devState.products.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    db.devState.products[idx] = { ...db.devState.products[idx], ...patch };
    db.persistDevStore();
    return db.devState.products[idx];
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const removed2 = await ProductModel.findOneAndDelete({ id }).lean();
      return removed2 ? stripMongoInternal(removed2) : null;
    }
    const idx = db.devState.products.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const [removed] = db.devState.products.splice(idx, 1);
    db.persistDevStore();
    return removed;
  },
  /**
   * ATOMIC variant stock deduction — prevents negative inventory & overselling under concurrency.
   * Returns previousStock & newStock if deduction succeeded, or null if insufficient stock.
   */
  async atomicDeductVariantStock(productId, variantId, quantity, session) {
    if (!Number.isInteger(quantity) || quantity <= 0) return null;
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updatedDoc = await ProductModel.findOneAndUpdate(
        {
          id: productId,
          deletedAt: null,
          status: { $nin: ["Draft", "Archived"] },
          variants: {
            $elemMatch: {
              id: variantId,
              available: true,
              stock: { $gte: quantity }
            }
          }
        },
        {
          $inc: { "variants.$.stock": -quantity }
        },
        { new: true, session }
      ).lean();
      if (!updatedDoc) return null;
      const prod = stripMongoInternal(updatedDoc);
      const variant = prod.variants.find((v) => v.id === variantId);
      if (!variant) return null;
      const newStock = variant.stock;
      const previousStock = newStock + quantity;
      if (newStock === 0 && variant.available) {
        await ProductModel.updateOne(
          { id: productId, "variants.id": variantId },
          { $set: { "variants.$.available": false } },
          { session }
        );
        variant.available = false;
      }
      return { product: prod, variant, previousStock, newStock };
    }
    return withConcurrencyLock(`stock:${productId}:${variantId}`, async () => {
      const product = db.devState.products.find(
        (p) => p.id === productId && (p.status || "Active") === "Active"
      );
      if (!product) return null;
      const variant = product.variants.find((v) => v.id === variantId);
      if (!variant || !variant.available || variant.stock < quantity) {
        return null;
      }
      const previousStock = variant.stock;
      variant.stock = previousStock - quantity;
      variant.available = variant.stock > 0;
      product.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      db.persistDevStore();
      return { product, variant: { ...variant }, previousStock, newStock: variant.stock };
    });
  },
  /**
   * ATOMIC variant stock adjustment (positive restock or negative deduction, strictly clamped >= 0).
   */
  async atomicAdjustVariantStock(productId, variantId, delta, options = {}) {
    if (!Number.isInteger(delta) || delta === 0) return null;
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      if (delta < 0 && !options.allowClampToZero) {
        const qty = Math.abs(delta);
        const updatedDoc2 = await ProductModel.findOneAndUpdate(
          {
            id: productId,
            deletedAt: null,
            variants: { $elemMatch: { id: variantId, stock: { $gte: qty } } }
          },
          { $inc: { "variants.$.stock": delta } },
          { new: true, session: options.session }
        ).lean();
        if (!updatedDoc2) return null;
        const prod2 = stripMongoInternal(updatedDoc2);
        const variant2 = prod2.variants.find((v) => v.id === variantId);
        const nextAvail = variant2.stock > 0;
        if (variant2.available !== nextAvail) {
          await ProductModel.updateOne(
            { id: productId, "variants.id": variantId },
            { $set: { "variants.$.available": nextAvail } },
            { session: options.session }
          );
          variant2.available = nextAvail;
        }
        return { product: prod2, variant: variant2, previousStock: variant2.stock - delta, newStock: variant2.stock };
      }
      if (delta > 0) {
        const updatedDoc2 = await ProductModel.findOneAndUpdate(
          { id: productId, deletedAt: null, "variants.id": variantId },
          {
            $inc: { "variants.$.stock": delta },
            $set: { "variants.$.available": true }
          },
          { new: true, session: options.session }
        ).lean();
        if (!updatedDoc2) return null;
        const prod2 = stripMongoInternal(updatedDoc2);
        const variant2 = prod2.variants.find((v) => v.id === variantId);
        return { product: prod2, variant: variant2, previousStock: variant2.stock - delta, newStock: variant2.stock };
      }
      const existing = await this.findById(productId, options.session);
      const existingVar = existing?.variants.find((v) => v.id === variantId);
      if (!existing || !existingVar) return null;
      const previousStock = existingVar.stock;
      const newStock = Math.max(0, previousStock + delta);
      const updatedDoc = await ProductModel.findOneAndUpdate(
        { id: productId, deletedAt: null, "variants.id": variantId },
        {
          $set: {
            "variants.$.stock": newStock,
            "variants.$.available": newStock > 0
          }
        },
        { new: true, session: options.session }
      ).lean();
      if (!updatedDoc) return null;
      const prod = stripMongoInternal(updatedDoc);
      const variant = prod.variants.find((v) => v.id === variantId);
      return { product: prod, variant, previousStock, newStock };
    }
    return withConcurrencyLock(`stock:${productId}:${variantId}`, async () => {
      const product = db.devState.products.find((p) => p.id === productId);
      const variant = product?.variants.find((v) => v.id === variantId);
      if (!product || !variant) return null;
      if (delta < 0 && !options.allowClampToZero && variant.stock < Math.abs(delta)) {
        return null;
      }
      const previousStock = variant.stock;
      variant.stock = Math.max(0, previousStock + delta);
      variant.available = variant.stock > 0;
      product.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      db.persistDevStore();
      return { product, variant: { ...variant }, previousStock, newStock: variant.stock };
    });
  }
};
var wishlistRepository = {
  async findByUserId(userId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await WishlistModel.findOne({ userId }).lean();
      return doc ? stripMongoInternal(doc) : null;
    }
    return db.devState.wishlists.find((w) => w.userId === userId) || null;
  },
  async setForUser(userId, productIds) {
    const uniqueIds = Array.from(new Set(productIds));
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await Promise.all([
        WishlistModel.findOneAndUpdate(
          { userId },
          { $set: { userId, productIds: uniqueIds } },
          { upsert: true, new: true }
        ),
        UserModel.updateOne({ id: userId }, { $set: { wishlistProductIds: uniqueIds } })
      ]);
      return { userId, productIds: uniqueIds, updatedAt: now };
    }
    const existing = db.devState.wishlists.find((w) => w.userId === userId);
    if (existing) {
      existing.productIds = uniqueIds;
      existing.updatedAt = now;
    } else {
      db.devState.wishlists.push({ userId, productIds: uniqueIds, updatedAt: now });
    }
    const user = db.devState.users.find((u) => u.id === userId);
    if (user) user.wishlistProductIds = uniqueIds;
    db.persistDevStore();
    return { userId, productIds: uniqueIds, updatedAt: now };
  }
};
var addressRepository = {
  async findByUserId(userId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await AddressModel.find({ userId }).sort({ isDefault: -1, createdAt: 1 }).lean();
      return docs.map((d) => stripMongoInternal(d));
    }
    return db.devState.addresses.filter((a) => a.userId === userId);
  },
  async replaceForUser(userId, addresses) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const docs = addresses.map((addr, idx) => ({
      id: `addr-${crypto4.randomUUID().slice(0, 8)}`,
      userId,
      label: idx === 0 ? "Primary" : `Address ${idx + 1}`,
      isDefault: idx === 0,
      ...addr,
      createdAt: now,
      updatedAt: now
    }));
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await AddressModel.deleteMany({ userId });
      if (docs.length > 0) {
        await AddressModel.insertMany(docs);
      }
      await UserModel.updateOne({ id: userId }, { $set: { addresses } });
      return docs;
    }
    db.devState.addresses = [
      ...db.devState.addresses.filter((a) => a.userId !== userId),
      ...docs
    ];
    const user = db.devState.users.find((u) => u.id === userId);
    if (user) user.addresses = addresses;
    db.persistDevStore();
    return docs;
  }
};

// server/repositories/commerceRepositories.ts
function stripMongoInternal2(doc) {
  if (!doc || typeof doc !== "object") return doc;
  const obj = { ...doc };
  delete obj._id;
  delete obj.__v;
  if (obj.createdAt instanceof Date) obj.createdAt = obj.createdAt.toISOString();
  if (obj.updatedAt instanceof Date) obj.updatedAt = obj.updatedAt.toISOString();
  return obj;
}
var orderRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {};
      if (options.status && options.status !== "all") filter.status = options.status;
      let query = OrderModel.find(filter).sort({ createdAt: -1 });
      if (options.page && options.limit) {
        query = query.skip((options.page - 1) * options.limit).limit(options.limit);
      } else if (options.limit) {
        query = query.limit(options.limit);
      }
      const docs = await query.lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    let list = [...db.devState.orders];
    if (options.status && options.status !== "all") {
      list = list.filter((o) => o.status === options.status);
    }
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (options.page && options.limit) {
      const start = (options.page - 1) * options.limit;
      return list.slice(start, start + options.limit);
    }
    if (options.limit) return list.slice(0, options.limit);
    return list;
  },
  async paginate(page = 1, limit = 25, status) {
    const mode = assertDatabaseAvailable();
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    if (mode === "mongodb") {
      const filter = {};
      if (status && status !== "all") filter.status = status;
      const [docs, total2] = await Promise.all([
        OrderModel.find(filter).sort({ createdAt: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean(),
        OrderModel.countDocuments(filter)
      ]);
      const totalPages2 = Math.max(1, Math.ceil(total2 / safeLimit));
      return {
        items: docs.map((d) => stripMongoInternal2(d)),
        pagination: { page: safePage, limit: safeLimit, total: total2, totalPages: totalPages2, hasNext: safePage < totalPages2 }
      };
    }
    let list = [...db.devState.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (status && status !== "all") list = list.filter((o) => o.status === status);
    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));
    return {
      items: list.slice((safePage - 1) * safeLimit, safePage * safeLimit),
      pagination: { page: safePage, limit: safeLimit, total, totalPages, hasNext: safePage < totalPages }
    };
  },
  async findById(id, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await OrderModel.findOne({ id }, null, { session }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.orders.find((o) => o.id === id) || null;
  },
  async findByOrderNumber(orderNumber) {
    const clean = orderNumber.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await OrderModel.findOne({ orderNumber: clean }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.orders.find((o) => o.orderNumber.toUpperCase() === clean) || null;
  },
  async findByIdempotencyKey(idempotencyKey, customerEmail, session) {
    const cleanEmail = customerEmail.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await OrderModel.findOne(
        { idempotencyKey, customerEmail: cleanEmail },
        null,
        { session }
      ).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.orders.find(
      (o) => o.idempotencyKey === idempotencyKey && o.customerEmail.toLowerCase() === cleanEmail
    ) || null;
  },
  async findForCustomer(userId, email) {
    const cleanEmail = email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await OrderModel.find({
        $or: [{ userId }, { customerEmail: cleanEmail }]
      }).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    return db.devState.orders.filter((o) => o.userId === userId || o.customerEmail.toLowerCase() === cleanEmail).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async create(order, session) {
    const mode = assertDatabaseAvailable();
    const normalized = {
      ...order,
      orderNumber: order.orderNumber.toUpperCase(),
      customerEmail: order.customerEmail.trim().toLowerCase()
    };
    if (mode === "mongodb") {
      const [created] = await OrderModel.create([normalized], session ? { session } : void 0);
      return stripMongoInternal2(created.toObject());
    }
    db.devState.orders.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },
  async updateById(id, patch, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await OrderModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true, session }
      ).lean();
      return updated ? stripMongoInternal2(updated) : null;
    }
    const existing = db.devState.orders.find((o) => o.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },
  async deleteById(id, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await OrderModel.deleteOne({ id }, session ? { session } : void 0);
      return res.deletedCount > 0;
    }
    const idx = db.devState.orders.findIndex((o) => o.id === id);
    if (idx === -1) return false;
    db.devState.orders.splice(idx, 1);
    db.persistDevStore();
    return true;
  },
  async countCouponUsageByCustomer(couponCode, customerEmail, userId) {
    const cleanCode = couponCode.trim().toUpperCase();
    const cleanEmail = customerEmail.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    const activeStatuses = { $nin: ["Cancelled", "Refunded", "Returned"] };
    if (mode === "mongodb") {
      const customerMatch = userId ? { $or: [{ userId }, { customerEmail: cleanEmail }] } : { customerEmail: cleanEmail };
      return OrderModel.countDocuments({
        couponCode: cleanCode,
        status: activeStatuses,
        ...customerMatch
      });
    }
    return db.devState.orders.filter(
      (o) => (o.couponCode || "").toUpperCase() === cleanCode && !["Cancelled", "Refunded", "Returned"].includes(o.status) && (userId && o.userId === userId || o.customerEmail.toLowerCase() === cleanEmail)
    ).length;
  },
  async consumeDeliveryConfirmToken(orderId, tokenHash, nowIso) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await OrderModel.findOneAndUpdate(
        {
          id: orderId,
          deliveryConfirmTokenHash: tokenHash,
          deliveryConfirmTokenExpiresAt: { $gt: nowIso },
          $or: [
            { deliveryConfirmTokenUsedAt: { $exists: false } },
            { deliveryConfirmTokenUsedAt: null },
            { deliveryConfirmTokenUsedAt: "" }
          ]
        },
        { $set: { deliveryConfirmTokenUsedAt: nowIso } },
        { new: true }
      ).lean();
      return updated ? stripMongoInternal2(updated) : null;
    }
    return withConcurrencyLock(`delivery-token:${orderId}`, async () => {
      const existing = db.devState.orders.find((o) => o.id === orderId);
      if (!existing) return null;
      if (!existing.deliveryConfirmTokenHash || existing.deliveryConfirmTokenHash !== tokenHash || existing.deliveryConfirmTokenUsedAt || !existing.deliveryConfirmTokenExpiresAt || existing.deliveryConfirmTokenExpiresAt <= nowIso) {
        return null;
      }
      existing.deliveryConfirmTokenUsedAt = nowIso;
      db.persistDevStore();
      return { ...existing };
    });
  }
};
var paymentRepository = {
  async create(payment, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const [created] = await PaymentModel.create([payment], session ? { session } : void 0);
      return stripMongoInternal2(created.toObject());
    }
    db.devState.payments.unshift(payment);
    db.persistDevStore();
    return payment;
  },
  async findByOrderNumber(orderNumber) {
    const clean = orderNumber.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await PaymentModel.findOne({ orderNumber: clean }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.payments.find((p) => p.orderNumber.toUpperCase() === clean) || null;
  },
  async updateStatusByOrderNumber(orderNumber, status, meta, session) {
    const clean = orderNumber.trim().toUpperCase();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await PaymentModel.findOneAndUpdate(
        { orderNumber: clean },
        {
          $set: {
            status,
            verifiedOnServer: status === "Paid",
            ...status === "Paid" ? { verifiedAt: /* @__PURE__ */ new Date() } : {},
            ...meta?.verifiedBy ? { verifiedBy: meta.verifiedBy } : {},
            ...meta?.auditNote ? { auditNote: meta.auditNote } : {}
          }
        },
        { new: true, session }
      ).lean();
      return updated ? stripMongoInternal2(updated) : null;
    }
    const existing = db.devState.payments.find((p) => p.orderNumber.toUpperCase() === clean);
    if (!existing) return null;
    existing.status = status;
    existing.verifiedOnServer = status === "Paid";
    if (status === "Paid") existing.verifiedAt = now;
    if (meta?.verifiedBy) existing.verifiedBy = meta.verifiedBy;
    if (meta?.auditNote) existing.auditNote = meta.auditNote;
    existing.updatedAt = now;
    db.persistDevStore();
    return existing;
  },
  async deleteByOrderId(orderId, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await PaymentModel.deleteOne({ orderId }, session ? { session } : void 0);
      return res.deletedCount > 0;
    }
    const idx = db.devState.payments.findIndex((p) => p.orderId === orderId);
    if (idx === -1) return false;
    db.devState.payments.splice(idx, 1);
    db.persistDevStore();
    return true;
  }
};
var couponRepository = {
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await CouponModel.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    return [...db.devState.coupons];
  },
  async findByCode(code, session) {
    const clean = code.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await CouponModel.findOne({ code: clean }, null, { session }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.coupons.find((c) => c.code.toUpperCase() === clean) || null;
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await CouponModel.findOne({ id }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.coupons.find((c) => c.id === id) || null;
  },
  async create(coupon) {
    const mode = assertDatabaseAvailable();
    const normalized = { ...coupon, code: coupon.code.trim().toUpperCase() };
    if (mode === "mongodb") {
      const created = await CouponModel.create(normalized);
      return stripMongoInternal2(created.toObject());
    }
    db.devState.coupons.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },
  async updateById(id, patch) {
    const normalizedPatch = {
      ...patch,
      ...typeof patch.code === "string" ? { code: patch.code.trim().toUpperCase() } : {}
    };
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      try {
        const updated = await CouponModel.findOneAndUpdate(
          { id },
          { $set: normalizedPatch },
          { new: true }
        ).lean();
        return updated ? stripMongoInternal2(updated) : null;
      } catch (err) {
        if (err?.code === 11e3) {
          throw new HttpError(409, "A coupon with this code already exists.", "DUPLICATE_COUPON");
        }
        throw err;
      }
    }
    const existing = db.devState.coupons.find((c) => c.id === id);
    if (!existing) return null;
    Object.assign(existing, normalizedPatch);
    db.persistDevStore();
    return existing;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await CouponModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const idx = db.devState.coupons.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    db.devState.coupons.splice(idx, 1);
    db.persistDevStore();
    return true;
  },
  /**
   * Atomically increments coupon `usedCount` only when within `usageLimit` (or unlimited if usageLimit === 0).
   */
  async atomicIncrementUsage(code, session) {
    const clean = code.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await CouponModel.findOneAndUpdate(
        {
          code: clean,
          active: true,
          $or: [{ usageLimit: 0 }, { $expr: { $lt: ["$usedCount", "$usageLimit"] } }]
        },
        { $inc: { usedCount: 1 } },
        { new: true, session }
      ).lean();
      return updated ? stripMongoInternal2(updated) : null;
    }
    return withConcurrencyLock(`coupon:${clean}`, async () => {
      const coupon = db.devState.coupons.find((c) => c.code.toUpperCase() === clean);
      if (!coupon || !coupon.active) return null;
      if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) return null;
      coupon.usedCount += 1;
      db.persistDevStore();
      return { ...coupon };
    });
  },
  async atomicDecrementUsage(code, session) {
    const clean = code.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await CouponModel.updateOne(
        { code: clean, usedCount: { $gt: 0 } },
        { $inc: { usedCount: -1 } },
        { session }
      );
      return;
    }
    await withConcurrencyLock(`coupon:${clean}`, async () => {
      const coupon = db.devState.coupons.find((c) => c.code.toUpperCase() === clean);
      if (coupon) {
        coupon.usedCount = Math.max(0, coupon.usedCount - 1);
        db.persistDevStore();
      }
    });
  }
};
var reviewRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {};
      if (options.status) filter.status = options.status;
      if (options.productId) filter.productId = options.productId;
      const docs = await ReviewModel.find(filter).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    return db.devState.reviews.filter(
      (r) => (!options.status || r.status === options.status) && (!options.productId || r.productId === options.productId)
    );
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await ReviewModel.findOne({ id }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.reviews.find((r) => r.id === id) || null;
  },
  async findByProductAndOrder(productId, orderNumber) {
    const cleanOrder = orderNumber.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await ReviewModel.findOne({ productId, orderNumber: cleanOrder }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.reviews.find(
      (r) => r.productId === productId && (r.orderNumber || "").toUpperCase() === cleanOrder
    ) || null;
  },
  async create(review) {
    const normalized = {
      ...review,
      ...review.orderNumber ? { orderNumber: review.orderNumber.trim().toUpperCase() } : {}
    };
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      try {
        const created = await ReviewModel.create(normalized);
        return stripMongoInternal2(created.toObject());
      } catch (err) {
        if (err?.code === 11e3) {
          throw new HttpError(
            409,
            "You have already submitted a review for this product on this order.",
            "DUPLICATE_REVIEW"
          );
        }
        throw err;
      }
    }
    db.devState.reviews.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },
  async updateById(id, patch) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await ReviewModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean();
      return updated ? stripMongoInternal2(updated) : null;
    }
    const existing = db.devState.reviews.find((r) => r.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },
  /**
   * Aggregates approved rating average & count for a product via native MongoDB aggregation pipeline.
   */
  async aggregateRatingStats(productId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const [agg] = await ReviewModel.aggregate([
        { $match: { productId, status: "Approved" } },
        { $group: { _id: "$productId", avgRating: { $avg: "$rating" }, count: { $sum: 1 } } }
      ]);
      if (!agg) return { ratingAverage: 0, ratingCount: 0 };
      return {
        ratingAverage: Math.round(agg.avgRating * 10) / 10,
        ratingCount: agg.count
      };
    }
    const approved = db.devState.reviews.filter((r) => r.productId === productId && r.status === "Approved");
    return {
      ratingCount: approved.length,
      ratingAverage: approved.length > 0 ? Math.round(approved.reduce((s, r) => s + r.rating, 0) / approved.length * 10) / 10 : 0
    };
  }
};
var cartRepository = {
  async findAbandoned() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await CartModel.find({
        converted: false,
        "items.0": { $exists: true }
      }).sort({ updatedAt: -1 }).limit(100).lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    return db.devState.carts.filter((c) => !c.converted && c.items.length > 0);
  },
  async findBySessionId(sessionId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await CartModel.findOne({ sessionId }).lean();
      return doc ? stripMongoInternal2(doc) : null;
    }
    return db.devState.carts.find((c) => c.sessionId === sessionId) || null;
  },
  async upsert(cart) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await CartModel.findOneAndUpdate(
        { sessionId: cart.sessionId },
        { $set: { ...cart, updatedAt: /* @__PURE__ */ new Date() } },
        { upsert: true, new: true }
      ).lean();
      return stripMongoInternal2(updated);
    }
    const existing = db.devState.carts.find((c) => c.sessionId === cart.sessionId);
    if (existing) {
      Object.assign(existing, cart);
    } else {
      db.devState.carts.unshift(cart);
      if (db.devState.carts.length > 500) db.devState.carts.length = 500;
    }
    db.persistDevStore();
    return cart;
  },
  async markConverted(sessionId, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await CartModel.updateOne(
        { sessionId },
        { $set: { converted: true, updatedAt: /* @__PURE__ */ new Date() } },
        { session }
      );
      return;
    }
    const existing = db.devState.carts.find((c) => c.sessionId === sessionId);
    if (existing) {
      existing.converted = true;
      db.persistDevStore();
    }
  }
};
var inventoryTransactionRepository = {
  async findRecent(limit = 100) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await InventoryTransactionModel.find({}).sort({ createdAt: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    return db.devState.inventoryAdjustments.slice(0, limit);
  },
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {};
      if (options.productId) filter.productId = options.productId;
      if (options.variantId) filter.variantId = options.variantId;
      if (options.transactionType && options.transactionType !== "all") {
        filter.transactionType = options.transactionType;
      }
      if (options.from || options.to) {
        const range = {};
        if (options.from) range.$gte = new Date(options.from);
        if (options.to) range.$lte = new Date(options.to);
        filter.createdAt = range;
      }
      let q = InventoryTransactionModel.find(filter).sort({ createdAt: -1 });
      if (options.limit) q = q.limit(options.limit);
      const docs = await q.lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    let list = [...db.devState.inventoryAdjustments];
    if (options.productId) list = list.filter((t) => t.productId === options.productId);
    if (options.variantId) list = list.filter((t) => t.variantId === options.variantId);
    if (options.transactionType && options.transactionType !== "all") {
      list = list.filter((t) => t.transactionType === options.transactionType);
    }
    if (options.from) {
      const fromMs = new Date(options.from).getTime();
      if (Number.isFinite(fromMs)) list = list.filter((t) => new Date(t.createdAt).getTime() >= fromMs);
    }
    if (options.to) {
      const toMs = new Date(options.to).getTime();
      if (Number.isFinite(toMs)) list = list.filter((t) => new Date(t.createdAt).getTime() <= toMs);
    }
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return options.limit ? list.slice(0, options.limit) : list;
  },
  async record(adj, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const [created] = await InventoryTransactionModel.create(
        [adj],
        session ? { session } : void 0
      );
      return stripMongoInternal2(created.toObject());
    }
    db.devState.inventoryAdjustments.unshift(adj);
    db.persistDevStore();
    return adj;
  },
  async deleteById(id, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await InventoryTransactionModel.deleteOne({ id }, session ? { session } : void 0);
      return;
    }
    const idx = db.devState.inventoryAdjustments.findIndex((a) => a.id === id);
    if (idx !== -1) {
      db.devState.inventoryAdjustments.splice(idx, 1);
      db.persistDevStore();
    }
  }
};
var campaignRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = options.activeOnly ? { active: true } : {};
      const docs = await CampaignModel.find(filter).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal2(d));
    }
    return options.activeOnly ? db.devState.campaigns.filter((c) => c.active) : [...db.devState.campaigns];
  },
  async create(campaign) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await CampaignModel.create(campaign);
      return stripMongoInternal2(created.toObject());
    }
    db.devState.campaigns.unshift(campaign);
    db.persistDevStore();
    return campaign;
  }
};

// server/repositories/opsRepositories.ts
function stripMongoInternal3(doc) {
  if (!doc || typeof doc !== "object") return doc;
  const obj = { ...doc };
  delete obj._id;
  delete obj.__v;
  if (obj.createdAt instanceof Date) obj.createdAt = obj.createdAt.toISOString();
  if (obj.updatedAt instanceof Date) obj.updatedAt = obj.updatedAt.toISOString();
  if (obj.timestamp instanceof Date) obj.timestamp = obj.timestamp.toISOString();
  return obj;
}
var notificationRepository = {
  async findRecent(options = {}) {
    const mode = assertDatabaseAvailable();
    const limit = options.limit || 50;
    if (mode === "mongodb") {
      const filter = options.channel ? { channel: options.channel } : {};
      const docs = await NotificationModel.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    let list = [...db.devState.notifications];
    if (options.channel) list = list.filter((n) => n.channel === options.channel);
    return list.slice(0, limit);
  },
  async findDeliveryEmailForOrder(customerEmail, orderNumber) {
    const cleanEmail = customerEmail.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await NotificationModel.findOne({
        channel: "Email",
        category: "Delivery",
        recipient: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
        subject: { $regex: orderNumber, $options: "i" }
      }).sort({ createdAt: -1 }).lean();
      return doc ? stripMongoInternal3(doc) : null;
    }
    return db.devState.notifications.find(
      (n) => n.channel === "Email" && n.category === "Delivery" && n.recipient.toLowerCase() === cleanEmail && n.subject.includes(orderNumber)
    ) || null;
  },
  async record(notification) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await NotificationModel.create({
        ...notification,
        createdAt: new Date(notification.createdAt)
      });
      return stripMongoInternal3(created.toObject());
    }
    db.devState.notifications.unshift(notification);
    if (db.devState.notifications.length > 200) db.devState.notifications.length = 200;
    db.persistDevStore();
    return notification;
  }
};
var auditLogRepository = {
  async findRecent(limit = 60) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await AuditLogModel.find({}).sort({ timestamp: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return db.devState.adminActivityLogs.slice(0, limit);
  },
  async record(entry) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await AuditLogModel.create({
        ...entry,
        timestamp: new Date(entry.timestamp)
      });
      return stripMongoInternal3(created.toObject());
    }
    db.devState.adminActivityLogs.unshift(entry);
    if (db.devState.adminActivityLogs.length > 500) db.devState.adminActivityLogs.length = 500;
    db.persistDevStore();
    return entry;
  }
};
var storeSettingsRepository = {
  async get() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await StoreSettingsModel.findOne({ _key: "singleton" }).lean();
      if (doc && doc.data) {
        return doc.data;
      }
      return db.devState.settings;
    }
    return db.devState.settings;
  },
  async save(settings) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await StoreSettingsModel.findOneAndUpdate(
        { _key: "singleton" },
        { $set: { _key: "singleton", data: settings } },
        { upsert: true, new: true }
      );
      return settings;
    }
    db.devState.settings = settings;
    db.persistDevStore();
    return settings;
  }
};
var deviceTokenRepository = {
  async findRecent(limit = 40) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await DeviceTokenModel.find({ active: { $ne: false } }).sort({ updatedAt: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return (db.devState.mobileDevices || []).slice(0, limit);
  },
  async count() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      return DeviceTokenModel.countDocuments({ active: { $ne: false } });
    }
    return (db.devState.mobileDevices || []).length;
  },
  async upsert(device) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await DeviceTokenModel.findOneAndUpdate(
        { pushToken: device.pushToken },
        {
          $set: {
            platform: device.platform,
            deviceName: device.deviceName,
            appVersion: device.appVersion,
            userId: device.userId,
            email: device.email,
            active: true
          },
          $setOnInsert: { id: device.id, pushToken: device.pushToken }
        },
        { upsert: true, new: true }
      ).lean();
      return stripMongoInternal3(updated);
    }
    const list = db.devState.mobileDevices || (db.devState.mobileDevices = []);
    const existing = list.find((d) => d.pushToken === device.pushToken);
    if (existing) {
      Object.assign(existing, device, { id: existing.id, createdAt: existing.createdAt });
    } else {
      list.unshift(device);
      if (list.length > 2e3) list.length = 2e3;
    }
    db.persistDevStore();
    return device;
  },
  async deleteByPushToken(pushToken) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await DeviceTokenModel.deleteOne({ pushToken });
      return res.deletedCount > 0;
    }
    const list = db.devState.mobileDevices || [];
    const before = list.length;
    db.devState.mobileDevices = list.filter((d) => d.pushToken !== pushToken);
    const removed = before !== db.devState.mobileDevices.length;
    if (removed) db.persistDevStore();
    return removed;
  }
};
var sessionRepository = {
  async upsert(doc) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await SessionModel.updateOne(
        { tokenHash: doc.tokenHash },
        { $set: doc },
        { upsert: true }
      );
    }
  },
  async findByTokenHash(tokenHash) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await SessionModel.findOne({
        tokenHash,
        expiresAt: { $gt: /* @__PURE__ */ new Date() }
      }).lean();
      return doc ? stripMongoInternal3(doc) : null;
    }
    return null;
  },
  async deleteByTokenHash(tokenHash) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await SessionModel.deleteOne({ tokenHash });
    }
  },
  async deleteForSubject(subjectId, kind) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = { subjectId };
      if (kind) filter.kind = kind;
      await SessionModel.deleteMany(filter);
    }
  }
};
var mobileApiKeyRepository = {
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await MobileApiKeyModel.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return [...db.devState.mobileApiKeys || []];
  },
  async countActive() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      return MobileApiKeyModel.countDocuments({ active: true });
    }
    return (db.devState.mobileApiKeys || []).filter((k) => k.active).length;
  },
  async create(record) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await MobileApiKeyModel.create(record);
      return stripMongoInternal3(created.toObject());
    }
    const keys = db.devState.mobileApiKeys || (db.devState.mobileApiKeys = []);
    keys.unshift(record);
    db.persistDevStore();
    return record;
  },
  async touchLastUsed(id) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await MobileApiKeyModel.updateOne({ id }, { $set: { lastUsedAt: now } });
      return;
    }
    const rec = (db.devState.mobileApiKeys || []).find((k) => k.id === id);
    if (rec) {
      rec.lastUsedAt = now;
      db.persistDevStore();
    }
  },
  async revokeById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await MobileApiKeyModel.findOneAndUpdate(
        { id },
        { $set: { active: false } },
        { new: true }
      ).lean();
      return updated ? stripMongoInternal3(updated) : null;
    }
    const key = (db.devState.mobileApiKeys || []).find((k) => k.id === id);
    if (!key) return null;
    key.active = false;
    db.persistDevStore();
    return key;
  }
};
var analyticsRepository = {
  async recordTraffic(event) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await TrafficEventModel.create(event);
      return;
    }
    db.devState.trafficEvents.push(event);
    if (db.devState.trafficEvents.length > 1e4) {
      db.devState.trafficEvents.splice(0, db.devState.trafficEvents.length - 1e4);
    }
    db.persistDevStore();
  },
  async recordEvent(event) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await AnalyticsEventModel.create(event);
      return;
    }
    db.devState.analyticsEvents.push(event);
    if (db.devState.analyticsEvents.length > 2e4) {
      db.devState.analyticsEvents.splice(0, db.devState.analyticsEvents.length - 2e4);
    }
    db.persistDevStore();
  },
  async recordManyEvents(events) {
    if (!events.length) return;
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await AnalyticsEventModel.insertMany(events, { ordered: false });
      return;
    }
    db.devState.analyticsEvents.push(...events);
    if (db.devState.analyticsEvents.length > 2e4) {
      db.devState.analyticsEvents.splice(0, db.devState.analyticsEvents.length - 2e4);
    }
    db.persistDevStore();
  },
  async findTrafficEvents(fromIso, toIso) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {};
      if (fromIso || toIso) {
        filter.timestamp = {
          ...fromIso ? { $gte: fromIso } : {},
          ...toIso ? { $lte: toIso } : {}
        };
      }
      const docs = await TrafficEventModel.find(filter).sort({ timestamp: -1 }).limit(1e4).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return db.devState.trafficEvents.filter((t) => {
      if (fromIso && t.timestamp < fromIso) return false;
      if (toIso && t.timestamp > toIso) return false;
      return true;
    });
  },
  async findAnalyticsEvents(fromIso, toIso) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {};
      if (fromIso || toIso) {
        filter.timestamp = {
          ...fromIso ? { $gte: fromIso } : {},
          ...toIso ? { $lte: toIso } : {}
        };
      }
      const docs = await AnalyticsEventModel.find(filter).sort({ timestamp: -1 }).limit(2e4).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return db.devState.analyticsEvents.filter((e) => {
      if (fromIso && e.timestamp < fromIso) return false;
      if (toIso && e.timestamp > toIso) return false;
      return true;
    });
  }
};
var newsletterRepository = {
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await NewsletterSubscriberModel.find({}).sort({ subscribedAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return [...db.devState.newsletterSubscribers];
  },
  async subscribeIfNew(sub) {
    const email = sub.email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await NewsletterSubscriberModel.updateOne(
        { email },
        { $setOnInsert: { ...sub, email } },
        { upsert: true }
      );
      return res.upsertedCount > 0;
    }
    if (db.devState.newsletterSubscribers.some((s) => s.email.toLowerCase() === email)) {
      return false;
    }
    db.devState.newsletterSubscribers.unshift({ ...sub, email });
    db.persistDevStore();
    return true;
  }
};
var loginHistoryRepository = {
  async findRecent(limit = 40) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await LoginHistoryModel.find({}).sort({ timestamp: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return db.devState.loginHistory.slice(0, limit);
  },
  async record(entry) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await LoginHistoryModel.create(entry);
      return;
    }
    db.devState.loginHistory.unshift(entry);
    if (db.devState.loginHistory.length > 500) db.devState.loginHistory.length = 500;
    db.persistDevStore();
  }
};
var systemMetaRepository = {
  async get() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await SystemMetaModel.findOne({ _key: "singleton" }).lean();
      if (doc) {
        const d = doc;
        return {
          adminClaimed: Boolean(d.adminClaimed),
          seededAt: d.seededAt || (/* @__PURE__ */ new Date()).toISOString()
        };
      }
      return { adminClaimed: false, seededAt: (/* @__PURE__ */ new Date()).toISOString() };
    }
    return db.devState.meta;
  },
  async setAdminClaimed(claimed) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await SystemMetaModel.updateOne(
        { _key: "singleton" },
        { $set: { _key: "singleton", adminClaimed: claimed } },
        { upsert: true }
      );
      return;
    }
    db.devState.meta.adminClaimed = claimed;
    db.persistDevStore();
  }
};
var popupRepository = {
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await PopupCampaignModel.find({}).sort({ updatedAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return [...db.devState.popups || []].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await PopupCampaignModel.findOne({ id }).lean();
      return doc ? stripMongoInternal3(doc) : null;
    }
    return (db.devState.popups || []).find((p) => p.id === id) || null;
  },
  async create(popup) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await PopupCampaignModel.create(popup);
      return stripMongoInternal3(created.toObject());
    }
    const list = db.devState.popups || (db.devState.popups = []);
    list.unshift(popup);
    db.persistDevStore();
    return popup;
  },
  async updateById(id, patch) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await PopupCampaignModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean();
      return updated ? stripMongoInternal3(updated) : null;
    }
    const list = db.devState.popups || (db.devState.popups = []);
    const target = list.find((p) => p.id === id);
    if (!target) return null;
    Object.assign(target, patch);
    db.persistDevStore();
    return target;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await PopupCampaignModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const list = db.devState.popups || [];
    const before = list.length;
    db.devState.popups = list.filter((p) => p.id !== id);
    const removed = before !== db.devState.popups.length;
    if (removed) db.persistDevStore();
    return removed;
  }
};
var passwordResetRepository = {
  async create(record) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await PasswordResetTokenModel.deleteMany({ userId: record.userId });
      await PasswordResetTokenModel.create({
        id: record.id,
        userId: record.userId,
        email: record.email.toLowerCase(),
        tokenHash: record.tokenHash,
        expiresAt: new Date(record.expiresAt)
      });
      return record;
    }
    const list = db.devState.passwordResetTokens || (db.devState.passwordResetTokens = []);
    db.devState.passwordResetTokens = list.filter((t) => t.userId !== record.userId);
    db.devState.passwordResetTokens.unshift(record);
    db.persistDevStore();
    return record;
  },
  async findByTokenHash(tokenHash) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await PasswordResetTokenModel.findOne({
        tokenHash,
        expiresAt: { $gt: /* @__PURE__ */ new Date() }
      }).lean();
      if (!doc) return null;
      const d = doc;
      return {
        id: d.id,
        userId: d.userId,
        email: d.email,
        tokenHash: d.tokenHash,
        expiresAt: d.expiresAt instanceof Date ? d.expiresAt.toISOString() : String(d.expiresAt),
        createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : String(d.createdAt || "")
      };
    }
    const now = Date.now();
    const list = db.devState.passwordResetTokens || [];
    const found = list.find((t) => t.tokenHash === tokenHash && new Date(t.expiresAt).getTime() > now);
    return found || null;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await PasswordResetTokenModel.deleteOne({ id });
      return;
    }
    db.devState.passwordResetTokens = (db.devState.passwordResetTokens || []).filter((t) => t.id !== id);
    db.persistDevStore();
  }
};
var mediaRepository = {
  async findAll(limit = 100) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await MediaAssetModel.find({}).sort({ createdAt: -1 }).limit(limit).lean();
      return docs.map((d) => stripMongoInternal3(d));
    }
    return (db.devState.mediaAssets || []).slice(0, limit);
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await MediaAssetModel.findOne({ id }).lean();
      return doc ? stripMongoInternal3(doc) : null;
    }
    return (db.devState.mediaAssets || []).find((m) => m.id === id) || null;
  },
  async create(asset) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await MediaAssetModel.create(asset);
      return stripMongoInternal3(created.toObject());
    }
    const list = db.devState.mediaAssets || (db.devState.mediaAssets = []);
    list.unshift(asset);
    if (list.length > 500) list.length = 500;
    db.persistDevStore();
    return asset;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const deleted = await MediaAssetModel.findOneAndDelete({ id }).lean();
      return deleted ? stripMongoInternal3(deleted) : null;
    }
    const list = db.devState.mediaAssets || [];
    const target = list.find((m) => m.id === id) || null;
    if (target) {
      db.devState.mediaAssets = list.filter((m) => m.id !== id);
      db.persistDevStore();
    }
    return target;
  }
};

// server/repositories/erpRepositories.ts
function stripMongoInternal4(doc) {
  if (!doc || typeof doc !== "object") return doc;
  const obj = { ...doc };
  delete obj._id;
  delete obj.__v;
  if (obj.createdAt instanceof Date) obj.createdAt = obj.createdAt.toISOString();
  if (obj.updatedAt instanceof Date) obj.updatedAt = obj.updatedAt.toISOString();
  return obj;
}
var comboRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = { deletedAt: null };
      if (options.activeOnly) filter.active = true;
      const docs = await ComboModel.find(filter).sort({ featured: -1, createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal4(d));
    }
    const list = db.devState.combos || [];
    const filtered = options.activeOnly ? list.filter((c) => c.active) : [...list];
    return filtered.sort((a, b) => Number(b.featured) - Number(a.featured) || b.createdAt.localeCompare(a.createdAt));
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await ComboModel.findOne({ id, deletedAt: null }).lean();
      return doc ? stripMongoInternal4(doc) : null;
    }
    return (db.devState.combos || []).find((c) => c.id === id) || null;
  },
  async findBySlugOrId(slugOrId) {
    const clean = slugOrId.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await ComboModel.findOne({
        $or: [{ id: slugOrId }, { slug: clean }],
        deletedAt: null
      }).lean();
      return doc ? stripMongoInternal4(doc) : null;
    }
    return (db.devState.combos || []).find((c) => c.id === slugOrId || c.slug.toLowerCase() === clean) || null;
  },
  async existsBySlug(slug, excludeId) {
    const clean = slug.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = { slug: clean, deletedAt: null };
      if (excludeId) filter.id = { $ne: excludeId };
      return await ComboModel.countDocuments(filter) > 0;
    }
    return (db.devState.combos || []).some(
      (c) => c.slug.toLowerCase() === clean && c.id !== excludeId
    );
  },
  async create(combo) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await ComboModel.create(combo);
      return stripMongoInternal4(created.toObject());
    }
    if (!Array.isArray(db.devState.combos)) db.devState.combos = [];
    db.devState.combos.unshift(combo);
    db.persistDevStore();
    return combo;
  },
  async updateById(id, patch) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await ComboModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: patch },
        { new: true }
      ).lean();
      return updated ? stripMongoInternal4(updated) : null;
    }
    const existing = (db.devState.combos || []).find((c) => c.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const removed2 = await ComboModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: { deletedAt: /* @__PURE__ */ new Date(), active: false } },
        { new: true }
      ).lean();
      return removed2 ? stripMongoInternal4(removed2) : null;
    }
    const list = db.devState.combos || [];
    const idx = list.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    db.persistDevStore();
    return removed;
  }
};
var wholesalerRepository = {
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await WholesalerModel.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal4(d));
    }
    return [...db.devState.wholesalers || []].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async findById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await WholesalerModel.findOne({ id }).lean();
      return doc ? stripMongoInternal4(doc) : null;
    }
    return (db.devState.wholesalers || []).find((w) => w.id === id) || null;
  },
  async create(wholesaler) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const created = await WholesalerModel.create(wholesaler);
      return stripMongoInternal4(created.toObject());
    }
    if (!Array.isArray(db.devState.wholesalers)) db.devState.wholesalers = [];
    db.devState.wholesalers.unshift(wholesaler);
    db.persistDevStore();
    return wholesaler;
  },
  async updateById(id, patch) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await WholesalerModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean();
      return updated ? stripMongoInternal4(updated) : null;
    }
    const existing = (db.devState.wholesalers || []).find((w) => w.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await WholesalerModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const list = db.devState.wholesalers || [];
    const idx = list.findIndex((w) => w.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    db.persistDevStore();
    return true;
  }
};
var purchaseRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {};
      if (options.wholesalerId) filter.wholesalerId = options.wholesalerId;
      if (options.status && options.status !== "all") filter.status = options.status;
      const docs = await PurchaseModel.find(filter).sort({ purchaseDate: -1, createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal4(d));
    }
    let list = [...db.devState.purchases || []];
    if (options.wholesalerId) list = list.filter((p) => p.wholesalerId === options.wholesalerId);
    if (options.status && options.status !== "all") list = list.filter((p) => p.status === options.status);
    return list.sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate) || b.createdAt.localeCompare(a.createdAt));
  },
  async findById(id, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const doc = await PurchaseModel.findOne({ id }, null, { session }).lean();
      return doc ? stripMongoInternal4(doc) : null;
    }
    return (db.devState.purchases || []).find((p) => p.id === id) || null;
  },
  async create(purchase, session) {
    const mode = assertDatabaseAvailable();
    const normalized = {
      ...purchase,
      purchaseNumber: purchase.purchaseNumber.trim().toUpperCase()
    };
    if (mode === "mongodb") {
      try {
        const [created] = await PurchaseModel.create([normalized], session ? { session } : void 0);
        return stripMongoInternal4(created.toObject());
      } catch (err) {
        if (err?.code === 11e3) {
          throw new HttpError(409, "Purchase number already exists.", "DUPLICATE_PURCHASE");
        }
        throw err;
      }
    }
    if (!Array.isArray(db.devState.purchases)) db.devState.purchases = [];
    if (db.devState.purchases.some((p) => p.purchaseNumber.toUpperCase() === normalized.purchaseNumber)) {
      throw new HttpError(409, "Purchase number already exists.", "DUPLICATE_PURCHASE");
    }
    db.devState.purchases.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await PurchaseModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const list = db.devState.purchases || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    db.persistDevStore();
    return true;
  },
  async updateById(id, patch, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const updated = await PurchaseModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true, session }
      ).lean();
      return updated ? stripMongoInternal4(updated) : null;
    }
    const existing = (db.devState.purchases || []).find((p) => p.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  }
};
var supplierPaymentRepository = {
  async findByWholesaler(wholesalerId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await SupplierPaymentModel.find({ wholesalerId }).sort({ paymentDate: -1, createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal4(d));
    }
    return (db.devState.supplierPayments || []).filter((p) => p.wholesalerId === wholesalerId).sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt));
  },
  async findAll() {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await SupplierPaymentModel.find({}).sort({ paymentDate: -1, createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal4(d));
    }
    return [...db.devState.supplierPayments || []];
  },
  async create(payment, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const [created] = await SupplierPaymentModel.create(
        [payment],
        session ? { session } : void 0
      );
      return stripMongoInternal4(created.toObject());
    }
    if (!Array.isArray(db.devState.supplierPayments)) db.devState.supplierPayments = [];
    db.devState.supplierPayments.unshift(payment);
    db.persistDevStore();
    return payment;
  },
  async deleteById(id) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const res = await SupplierPaymentModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const list = db.devState.supplierPayments || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    db.persistDevStore();
    return true;
  }
};
var purchaseLotRepository = {
  async findAll(options = {}) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = {};
      if (options.wholesalerId) filter.wholesalerId = options.wholesalerId;
      if (options.variantId) filter.variantId = options.variantId;
      const docs = await PurchaseLotModel.find(filter).sort({ receivedAt: 1 }).lean();
      return docs.map((d) => stripMongoInternal4(d));
    }
    return (db.devState.purchaseLots || []).filter(
      (l) => (!options.wholesalerId || l.wholesalerId === options.wholesalerId) && (!options.variantId || l.variantId === options.variantId)
    ).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  },
  async createMany(lots, session) {
    if (!lots.length) return [];
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await PurchaseLotModel.create(lots, session ? { session } : void 0);
      return docs.map((d) => stripMongoInternal4(d.toObject()));
    }
    if (!Array.isArray(db.devState.purchaseLots)) db.devState.purchaseLots = [];
    db.devState.purchaseLots.push(...lots);
    db.persistDevStore();
    return lots;
  },
  async allocateFifoForSale(variantId, quantity, session) {
    if (quantity <= 0) return [];
    const mode = assertDatabaseAvailable();
    return withConcurrencyLock(`fifo-lot:${variantId}`, async () => {
      if (mode === "mongodb") {
        const openLots2 = await PurchaseLotModel.find(
          { variantId, remainingQuantity: { $gt: 0 } },
          null,
          { session }
        ).sort({ receivedAt: 1 }).lean();
        let left2 = quantity;
        const allocations2 = [];
        for (const lot of openLots2) {
          if (left2 <= 0) break;
          const avail = Number(lot.remainingQuantity || 0);
          if (avail <= 0) continue;
          const take = Math.min(avail, left2);
          await PurchaseLotModel.updateOne(
            { id: lot.id },
            { $inc: { remainingQuantity: -take, soldQuantity: take } },
            { session }
          );
          allocations2.push({ lotId: String(lot.id), quantity: take });
          left2 -= take;
        }
        return allocations2;
      }
      if (!Array.isArray(db.devState.purchaseLots)) db.devState.purchaseLots = [];
      const openLots = db.devState.purchaseLots.filter((l) => l.variantId === variantId && l.remainingQuantity > 0).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
      let left = quantity;
      const allocations = [];
      for (const lot of openLots) {
        if (left <= 0) break;
        const take = Math.min(lot.remainingQuantity, left);
        lot.remainingQuantity -= take;
        lot.soldQuantity += take;
        allocations.push({ lotId: lot.id, quantity: take });
        left -= take;
      }
      if (allocations.length > 0) db.persistDevStore();
      return allocations;
    });
  },
  async releaseFifoAllocations(allocations, session) {
    if (!allocations.length) return;
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      for (const alloc of allocations) {
        await PurchaseLotModel.updateOne(
          { id: alloc.lotId },
          { $inc: { remainingQuantity: alloc.quantity, soldQuantity: -alloc.quantity } },
          { session }
        );
      }
      return;
    }
    const list = db.devState.purchaseLots || [];
    for (const alloc of allocations) {
      const lot = list.find((l) => l.id === alloc.lotId);
      if (lot) {
        lot.remainingQuantity += alloc.quantity;
        lot.soldQuantity = Math.max(0, lot.soldQuantity - alloc.quantity);
      }
    }
    db.persistDevStore();
  },
  async restockLatestForVariant(variantId, quantity, session) {
    if (quantity <= 0) return;
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const soldLots2 = await PurchaseLotModel.find(
        { variantId, soldQuantity: { $gt: 0 } },
        null,
        { session }
      ).sort({ receivedAt: -1 }).lean();
      let left2 = quantity;
      for (const lot of soldLots2) {
        if (left2 <= 0) break;
        const canRestore = Math.min(Number(lot.soldQuantity || 0), left2);
        if (canRestore <= 0) continue;
        await PurchaseLotModel.updateOne(
          { id: lot.id },
          { $inc: { remainingQuantity: canRestore, soldQuantity: -canRestore } },
          { session }
        );
        left2 -= canRestore;
      }
      return;
    }
    const soldLots = (db.devState.purchaseLots || []).filter((l) => l.variantId === variantId && l.soldQuantity > 0).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    let left = quantity;
    for (const lot of soldLots) {
      if (left <= 0) break;
      const canRestore = Math.min(lot.soldQuantity, left);
      lot.remainingQuantity += canRestore;
      lot.soldQuantity -= canRestore;
      left -= canRestore;
    }
    db.persistDevStore();
  },
  async deleteByIds(ids) {
    if (!ids.length) return;
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      await PurchaseLotModel.deleteMany({ id: { $in: ids } });
      return;
    }
    const idSet = new Set(ids);
    db.devState.purchaseLots = (db.devState.purchaseLots || []).filter((l) => !idSet.has(l.id));
    db.persistDevStore();
  },
  async recordSupplierReturnForVariant(variantId, quantity, wholesalerId, session) {
    if (quantity <= 0) return;
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const filter = { variantId, remainingQuantity: { $gt: 0 } };
      if (wholesalerId) filter.wholesalerId = wholesalerId;
      const openLots2 = await PurchaseLotModel.find(filter, null, { session }).sort({ receivedAt: -1 }).lean();
      let left2 = quantity;
      for (const lot of openLots2) {
        if (left2 <= 0) break;
        const take = Math.min(Number(lot.remainingQuantity || 0), left2);
        if (take <= 0) continue;
        await PurchaseLotModel.updateOne(
          { id: lot.id },
          { $inc: { remainingQuantity: -take, returnedQuantity: take } },
          { session }
        );
        left2 -= take;
      }
      return;
    }
    const openLots = (db.devState.purchaseLots || []).filter(
      (l) => l.variantId === variantId && l.remainingQuantity > 0 && (!wholesalerId || l.wholesalerId === wholesalerId)
    ).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    let left = quantity;
    for (const lot of openLots) {
      if (left <= 0) break;
      const take = Math.min(lot.remainingQuantity, left);
      lot.remainingQuantity -= take;
      lot.returnedQuantity += take;
      left -= take;
    }
    db.persistDevStore();
  }
};
var orderStatusHistoryRepository = {
  async record(entry, session) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const [created] = await OrderStatusHistoryModel.create(
        [entry],
        session ? { session } : void 0
      );
      return stripMongoInternal4(created.toObject());
    }
    if (!Array.isArray(db.devState.orderStatusHistory)) db.devState.orderStatusHistory = [];
    db.devState.orderStatusHistory.unshift(entry);
    db.persistDevStore();
    return entry;
  },
  async findByOrderId(orderId) {
    const mode = assertDatabaseAvailable();
    if (mode === "mongodb") {
      const docs = await OrderStatusHistoryModel.find({ orderId }).sort({ timestamp: -1 }).lean();
      return docs.map((d) => stripMongoInternal4(d));
    }
    return (db.devState.orderStatusHistory || []).filter((h) => h.orderId === orderId).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }
};

// server/security.ts
import crypto5 from "crypto";
import fs2 from "fs";
import path2 from "path";
function safeEqualString(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto5.timingSafeEqual(bufA, bufB);
}
function hashSessionToken(rawToken) {
  return crypto5.createHash("sha256").update(rawToken).digest("hex");
}
function maskEmailAddress(email) {
  const clean = String(email || "").trim();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return "***";
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}
function maskPersonName(name) {
  const clean = String(name || "").trim();
  if (!clean) return "Client";
  return clean.split(/\s+/).map((part) => {
    if (part.length <= 1) return "*";
    if (part.length === 2) return `${part[0]}*`;
    return `${part[0]}***${part[part.length - 1]}`;
  }).join(" ");
}
var SESSION_TTL_MS = 1e3 * 60 * 60 * 12;
var MOBILE_SESSION_TTL_MS = 1e3 * 60 * 60 * 24 * 30;
var MAX_ACTIVE_SESSIONS = 2e3;
var SESSIONS_DIR = path2.resolve(process.cwd(), "data");
var SESSIONS_FILE = path2.join(SESSIONS_DIR, ".sessions.json");
var sessions = /* @__PURE__ */ new Map();
var ADMIN_SESSION_COOKIE_NAME = "brv_admin_session";
var CUSTOMER_SESSION_COOKIE_NAME = "brv_customer_session";
function getSigningSecret() {
  const cfg = getServerConfig();
  const secret = cfg.security.sessionSecret || cfg.security.jwtSecret;
  if (!secret) {
    throw new HttpError(
      503,
      "Authentication signing secret is not configured on the server.",
      "SESSION_SECRET_MISSING"
    );
  }
  return secret;
}
function signSessionClaims(claims) {
  const payloadB64 = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sigHex = crypto5.createHmac("sha256", getSigningSecret()).update(payloadB64).digest("base64url");
  return `${payloadB64}.${sigHex}`;
}
function verifySignedSessionClaims(token) {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payloadB64 || !sig) return null;
  let secret = "";
  try {
    secret = getSigningSecret();
  } catch {
    return null;
  }
  const expectedSig = crypto5.createHmac("sha256", secret).update(payloadB64).digest("base64url");
  if (!safeEqualString(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.sub !== "string" || typeof parsed.email !== "string" || parsed.kind !== "customer" && parsed.kind !== "admin" || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function signCookieToken(rawToken) {
  const sig = crypto5.createHmac("sha256", getSigningSecret()).update(rawToken).digest("hex");
  return `${rawToken}.${sig}`;
}
function verifySignedCookieToken(cookieValue) {
  const lastDot = cookieValue.lastIndexOf(".");
  if (lastDot <= 0) return null;
  const rawToken = cookieValue.slice(0, lastDot);
  const sig = cookieValue.slice(lastDot + 1);
  if (!rawToken || !sig) return null;
  let secret = "";
  try {
    secret = getSigningSecret();
  } catch {
    return null;
  }
  const expected = crypto5.createHmac("sha256", secret).update(rawToken).digest("hex");
  return safeEqualString(sig, expected) ? rawToken : null;
}
function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}
function isHttpsRequest(req) {
  const xfProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  const origin = String(req.headers.origin || "").toLowerCase();
  return req.secure || xfProto.includes("https") || origin.startsWith("https://");
}
function appendSessionCookie(req, res, cookieName, rawToken, ttlMs = SESSION_TTL_MS) {
  const signedValue = signCookieToken(rawToken);
  const httpsReq = isHttpsRequest(req);
  const maxAgeSeconds = Math.floor(ttlMs / 1e3);
  const parts = [
    `${cookieName}=${encodeURIComponent(signedValue)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAgeSeconds}`,
    httpsReq ? "SameSite=None" : "SameSite=Lax"
  ];
  if (httpsReq) {
    parts.push("Secure", "Partitioned");
  }
  res.append("Set-Cookie", parts.join("; "));
}
function expireSessionCookie(req, res, cookieName) {
  const httpsReq = isHttpsRequest(req);
  const parts = [
    `${cookieName}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    httpsReq ? "SameSite=None" : "SameSite=Lax"
  ];
  if (httpsReq) {
    parts.push("Secure", "Partitioned");
  }
  res.append("Set-Cookie", parts.join("; "));
}
function setAdminSessionCookie(req, res, rawToken) {
  appendSessionCookie(req, res, ADMIN_SESSION_COOKIE_NAME, rawToken, SESSION_TTL_MS);
}
function clearAdminSessionCookie(req, res) {
  expireSessionCookie(req, res, ADMIN_SESSION_COOKIE_NAME);
}
function setCustomerSessionCookie(req, res, rawToken, ttlMs = MOBILE_SESSION_TTL_MS) {
  appendSessionCookie(req, res, CUSTOMER_SESSION_COOKIE_NAME, rawToken, ttlMs);
}
function clearCustomerSessionCookie(req, res) {
  expireSessionCookie(req, res, CUSTOMER_SESSION_COOKIE_NAME);
}
function shouldUseLocalSessionFile() {
  const cfg = getServerConfig();
  return !cfg.app.isProduction && !cfg.app.isVercel && cfg.database.allowLocalDevStorage && !cfg.database.mongodbUri;
}
function loadPersistedSessions() {
  if (!shouldUseLocalSessionFile()) return;
  try {
    if (!fs2.existsSync(SESSIONS_FILE)) return;
    const raw = JSON.parse(fs2.readFileSync(SESSIONS_FILE, "utf8"));
    if (!Array.isArray(raw)) return;
    const now = Date.now();
    for (const rec of raw) {
      if (rec && typeof rec.subjectId === "string" && typeof rec.expiresAt === "number" && rec.expiresAt > now) {
        const tokenHash = typeof rec.tokenHash === "string" && rec.tokenHash.length === 64 ? rec.tokenHash : typeof rec.token === "string" && rec.token.length > 0 ? hashSessionToken(rec.token) : "";
        if (!tokenHash) continue;
        sessions.set(tokenHash, {
          sid: typeof rec.sid === "string" ? rec.sid : void 0,
          tokenHash,
          subjectId: rec.subjectId,
          email: String(rec.email || ""),
          kind: rec.kind === "admin" ? "admin" : "customer",
          role: rec.role,
          createdAt: typeof rec.createdAt === "number" ? rec.createdAt : now,
          expiresAt: rec.expiresAt
        });
      }
    }
  } catch {
  }
}
function persistSessions() {
  if (!shouldUseLocalSessionFile()) return;
  try {
    if (!fs2.existsSync(SESSIONS_DIR)) {
      fs2.mkdirSync(SESSIONS_DIR, { recursive: true, mode: 448 });
    }
    const tmp = `${SESSIONS_FILE}.tmp`;
    fs2.writeFileSync(tmp, JSON.stringify(Array.from(sessions.values())), { encoding: "utf8", mode: 384 });
    fs2.renameSync(tmp, SESSIONS_FILE);
    fs2.chmodSync(SESSIONS_FILE, 384);
  } catch {
  }
}
loadPersistedSessions();
function pruneExpiredSessions(now) {
  for (const [tokHash, rec] of sessions.entries()) {
    if (rec.expiresAt < now) {
      sessions.delete(tokHash);
    }
  }
  while (sessions.size >= MAX_ACTIVE_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}
function buildSessionRecord(params) {
  const now = Date.now();
  pruneExpiredSessions(now);
  const ttl = typeof params.ttlMs === "number" && params.ttlMs > 0 ? Math.min(params.ttlMs, MOBILE_SESSION_TTL_MS) : SESSION_TTL_MS;
  const sid = `sid-${crypto5.randomUUID()}`;
  const expiresAt = now + ttl;
  const token = signSessionClaims({
    sid,
    sub: params.subjectId,
    email: params.email,
    kind: params.kind,
    role: params.role,
    iat: now,
    exp: expiresAt
  });
  const tokenHash = hashSessionToken(token);
  const stored = {
    sid,
    tokenHash,
    subjectId: params.subjectId,
    email: params.email,
    kind: params.kind,
    role: params.role,
    createdAt: now,
    expiresAt
  };
  sessions.set(tokenHash, stored);
  persistSessions();
  return {
    stored,
    session: {
      sid,
      token,
      subjectId: stored.subjectId,
      email: stored.email,
      kind: stored.kind,
      role: stored.role,
      createdAt: stored.createdAt,
      expiresAt: stored.expiresAt
    }
  };
}
async function createPersistedSession(params) {
  const { session, stored } = buildSessionRecord(params);
  if (resolveActiveStorageMode() === "mongodb") {
    await sessionRepository.upsert({
      sid: stored.sid,
      tokenHash: stored.tokenHash,
      subjectId: stored.subjectId,
      email: stored.email,
      kind: stored.kind,
      role: stored.role,
      expiresAt: new Date(stored.expiresAt)
    });
  }
  return session;
}
function extractSessionToken(req, expectedKind) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: "bearer" };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (expectedKind === "customer") {
    const rawCustCookie = cookies[CUSTOMER_SESSION_COOKIE_NAME];
    if (rawCustCookie) {
      const verifiedToken = verifySignedCookieToken(rawCustCookie);
      if (verifiedToken) return { token: verifiedToken, source: "cookie" };
    }
    return null;
  }
  if (!expectedKind || expectedKind === "admin") {
    const rawAdminCookie = cookies[ADMIN_SESSION_COOKIE_NAME];
    if (rawAdminCookie) {
      const verifiedToken = verifySignedCookieToken(rawAdminCookie);
      if (verifiedToken) return { token: verifiedToken, source: "cookie" };
    }
    if (!expectedKind) {
      const rawCustCookie = cookies[CUSTOMER_SESSION_COOKIE_NAME];
      if (rawCustCookie) {
        const verifiedToken = verifySignedCookieToken(rawCustCookie);
        if (verifiedToken) return { token: verifiedToken, source: "cookie" };
      }
    }
  }
  return null;
}
function verifyCookieCsrf(req) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const xrw = String(req.headers["x-requested-with"] || "").trim();
  if (xrw) return true;
  const origin = String(req.headers.origin || "").trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === host.toLowerCase()) return true;
    } catch {
      return false;
    }
  }
  return false;
}
function getSessionFromRequest(req, expectedKind) {
  const extracted = extractSessionToken(req, expectedKind);
  if (!extracted) return null;
  const claims = verifySignedSessionClaims(extracted.token);
  if (claims && expectedKind && claims.kind !== expectedKind) {
    return null;
  }
  const tokenHash = hashSessionToken(extracted.token);
  const session = sessions.get(tokenHash);
  if (session) {
    if (session.expiresAt < Date.now()) {
      sessions.delete(tokenHash);
      persistSessions();
      return null;
    }
    if (expectedKind && session.kind !== expectedKind) return null;
    return {
      sid: session.sid,
      token: extracted.token,
      subjectId: session.subjectId,
      email: session.email,
      kind: session.kind,
      role: session.role,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      authSource: extracted.source
    };
  }
  return null;
}
async function resolveSessionFromRequest(req, expectedKind) {
  const extracted = extractSessionToken(req, expectedKind);
  if (!extracted) return null;
  const claims = verifySignedSessionClaims(extracted.token);
  if (!claims) return null;
  if (expectedKind && claims.kind !== expectedKind) return null;
  const tokenHash = hashSessionToken(extracted.token);
  const storageMode = resolveActiveStorageMode();
  if (storageMode === "mongodb") {
    const dbSession = await sessionRepository.findByTokenHash(tokenHash);
    if (!dbSession) {
      sessions.delete(tokenHash);
      return null;
    }
    if (expectedKind && dbSession.kind !== expectedKind) return null;
    const expMs = dbSession.expiresAt instanceof Date ? dbSession.expiresAt.getTime() : new Date(dbSession.expiresAt).getTime();
    if (expMs <= Date.now()) {
      sessions.delete(tokenHash);
      return null;
    }
    return {
      sid: dbSession.sid || claims.sid,
      token: extracted.token,
      subjectId: dbSession.subjectId,
      email: dbSession.email,
      kind: dbSession.kind,
      role: dbSession.role || claims.role,
      createdAt: claims.iat,
      expiresAt: expMs,
      authSource: extracted.source
    };
  }
  return getSessionFromRequest(req, expectedKind);
}
function collectRequestTokenHashes(req) {
  const hashes = [];
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) hashes.push(hashSessionToken(token));
  }
  const cookies = parseCookies(req.headers.cookie);
  for (const name of [ADMIN_SESSION_COOKIE_NAME, CUSTOMER_SESSION_COOKIE_NAME]) {
    const rawCookie = cookies[name];
    if (rawCookie) {
      const verified = verifySignedCookieToken(rawCookie);
      if (verified) hashes.push(hashSessionToken(verified));
    }
  }
  return hashes;
}
async function revokePersistedSession(req) {
  const hashes = collectRequestTokenHashes(req);
  let changed = false;
  for (const h of hashes) {
    if (sessions.delete(h)) changed = true;
    if (resolveActiveStorageMode() === "mongodb") {
      await sessionRepository.deleteByTokenHash(h);
    }
  }
  if (changed) persistSessions();
}
async function revokePersistedSessionsForSubject(subjectId, kind) {
  let changed = false;
  for (const [tokenHash, rec] of sessions.entries()) {
    if (rec.subjectId === subjectId && (!kind || rec.kind === kind)) {
      sessions.delete(tokenHash);
      changed = true;
    }
  }
  if (changed) persistSessions();
  if (resolveActiveStorageMode() === "mongodb") {
    await sessionRepository.deleteForSubject(subjectId, kind);
  }
}
function createRateLimiter(maxRequests, windowMs) {
  const hits = /* @__PURE__ */ new Map();
  const MAX_KEYS = 5e3;
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    if (hits.size > MAX_KEYS) {
      for (const [k, timestamps] of hits.entries()) {
        const recent = timestamps.filter((ts) => now - ts < windowMs);
        if (recent.length === 0) hits.delete(k);
        else hits.set(k, recent);
      }
    }
    const list = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
      return;
    }
    list.push(now);
    hits.set(key, list);
    next();
  };
}
function stripDollarKeys(input) {
  if (Array.isArray(input)) {
    return input.map((item) => stripDollarKeys(item));
  }
  if (input && typeof input === "object") {
    const cleaned = {};
    for (const [key, value] of Object.entries(input)) {
      if (key.startsWith("$") || key.includes(".") || key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }
      cleaned[key] = stripDollarKeys(value);
    }
    return cleaned;
  }
  return input;
}

// server/middleware/observability.ts
import crypto6 from "crypto";
import compression from "compression";
import helmet from "helmet";
var SENSITIVE_KEY_PATTERN = /pass(word|code)?|token|secret|authorization|cookie|api[-_]?key|private[-_]?key|credit|card|cvv|mongodb|uri/i;
function redactSensitiveData(value, depth = 0) {
  if (depth > 5 || value === null || value === void 0) return value;
  if (typeof value === "string") {
    return value.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]").replace(/mongodb(\+srv)?:\/\/[^\s)]+/gi, "[MONGODB_URI_REDACTED]");
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}
function logStructured(level, event, meta = {}) {
  const payload = {
    ts: (/* @__PURE__ */ new Date()).toISOString(),
    level,
    service: "brelvano-api",
    event,
    ...redactSensitiveData(meta)
  };
  const line = JSON.stringify(payload);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
function requestIdMiddleware(req, res, next) {
  const incoming = String(req.headers["x-request-id"] || "").trim();
  const safeId = incoming && /^[a-zA-Z0-9._-]{8,64}$/.test(incoming) ? incoming : `req_${crypto6.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  req.requestId = safeId;
  res.setHeader("X-Request-Id", safeId);
  next();
}
function apiRequestLoggerMiddleware(req, res, next) {
  if (!req.path.startsWith("/api")) {
    next();
    return;
  }
  const start = Date.now();
  res.on("finish", () => {
    const durationMs = Date.now() - start;
    const reqId = req.requestId || "unknown";
    if (res.statusCode >= 500) {
      logStructured("error", "http_request_error", {
        requestId: reqId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs
      });
    } else if (res.statusCode === 401 || res.statusCode === 403 || res.statusCode === 429) {
      logStructured("warn", "http_security_event", {
        requestId: reqId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs
      });
    }
  });
  next();
}
var helmetMiddleware = helmet({
  // Keep preview iframe & Vite dev client working cleanly
  frameguard: false,
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
  referrerPolicy: { policy: "strict-origin-when-cross-origin" }
});
var compressionMiddleware = compression({
  threshold: 1024
});

// server/middleware/auth.ts
function requireDatabaseReady(req, _res, next) {
  if (req.path === "/health" || req.path === "/health/db" || req.path === "/v1/health" || req.path === "/v1/health/db" || req.path === "/v1/admin/system-health" || req.path === "/admin/system-health") {
    next();
    return;
  }
  try {
    assertDatabaseAvailable();
    next();
  } catch (err) {
    next(err);
  }
}
function requireAdmin(permission) {
  return async (req, res, next) => {
    try {
      const session = await resolveSessionFromRequest(req, "admin");
      if (!session || !session.role) {
        res.status(401).json({ error: "Admin authentication required." });
        return;
      }
      if (session.authSource === "cookie" && !verifyCookieCsrf(req)) {
        res.status(403).json({ error: "Cross-site request validation failed." });
        return;
      }
      const admin = await adminUserRepository.findById(session.subjectId);
      if (!admin || !admin.active) {
        res.status(401).json({ error: "Admin account is no longer active." });
        return;
      }
      if (permission && !hasPermission(admin.role, permission)) {
        res.status(403).json({
          error: `Insufficient permission (${permission}) for role ${admin.role}.`
        });
        return;
      }
      req.adminUser = admin;
      next();
    } catch (err) {
      next(err);
    }
  };
}
async function requireCustomer(req, res, next) {
  try {
    const session = await resolveSessionFromRequest(req, "customer");
    if (!session) {
      res.status(401).json({ error: "Please sign in to access your account." });
      return;
    }
    if (session.authSource === "cookie" && !verifyCookieCsrf(req)) {
      res.status(403).json({ error: "Cross-site request validation failed." });
      return;
    }
    const user = await userRepository.findById(session.subjectId);
    if (!user || user.status !== "Active") {
      res.status(401).json({ error: "Account unavailable." });
      return;
    }
    req.customerUser = user;
    next();
  } catch (err) {
    next(err);
  }
}
function apiErrorHandler(err, req, res, next) {
  if (!req.path.startsWith("/api")) {
    next(err);
    return;
  }
  const requestId = req.requestId;
  if (err instanceof DatabaseUnavailableError) {
    res.status(503).json({
      error: err.message,
      code: err.code,
      requestId
    });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...err.details ? { details: err.details } : {},
      requestId
    });
    return;
  }
  const errObj = err;
  if (errObj?.type === "entity.parse.failed" || errObj?.status === 400) {
    res.status(400).json({ error: "Invalid JSON request payload.", requestId });
    return;
  }
  if (errObj?.type === "entity.too.large" || errObj?.status === 413) {
    res.status(413).json({ error: "Request payload is too large.", requestId });
    return;
  }
  if (errObj?.code === 11e3) {
    res.status(409).json({ error: "A record with this unique identifier already exists.", requestId });
    return;
  }
  logStructured("error", "Unhandled API error", {
    requestId,
    path: req.path,
    method: req.method,
    error: err instanceof Error ? err.message : String(err)
  });
  res.status(500).json({
    error: "An unexpected server error occurred. Please try again.",
    requestId
  });
}

// server/mobileApi.ts
import crypto7 from "crypto";
import { z as z2 } from "zod";

// src/shared/receipt.ts
function escapeReceiptHtml(input) {
  return String(input ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function getReceiptFilename(orderNumber) {
  const safe = orderNumber.replace(/[^a-zA-Z0-9_-]/g, "") || "ORDER";
  return `Brelvano-Receipt-${safe}.html`;
}
function formatReceiptDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}
function renderVirtualReceiptHtml(receipt, settings) {
  const safeOrder = escapeReceiptHtml(receipt.orderNumber);
  const safeTracking = escapeReceiptHtml(receipt.trackingCode);
  const safeDate = escapeReceiptHtml(formatReceiptDate(receipt.createdAt));
  const safeStatus = escapeReceiptHtml(receipt.status);
  const safeCustomer = escapeReceiptHtml(receipt.customerName || "Brelvano Client");
  const safeEmail = escapeReceiptHtml(receipt.customerEmail || "");
  const safePhone = escapeReceiptHtml(receipt.customerPhone || "");
  const safeDest = escapeReceiptHtml(receipt.destination);
  const safeZone = escapeReceiptHtml(receipt.deliveryZone);
  const safeCourier = escapeReceiptHtml(receipt.courierName);
  const safePayMethod = escapeReceiptHtml(receipt.paymentMethod);
  const safePayStatus = escapeReceiptHtml(receipt.paymentStatus);
  const safePayRef = escapeReceiptHtml(receipt.paymentReference || "");
  const safeStoreEmail = escapeReceiptHtml(settings.storeEmail);
  const safeStorePhone = escapeReceiptHtml(settings.storePhone);
  const safeStoreAddress = escapeReceiptHtml(settings.storeAddress);
  const regularItems = receipt.items.filter((i) => i.itemType !== "combo");
  const comboRows = (receipt.comboDetails || []).map(
    (combo) => `
      <tr>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;color:#f5f5f5;">
          <div style="font-weight:600;font-size:13px;">[Bundle] ${escapeReceiptHtml(combo.comboName)}</div>
          <div style="font-size:11px;color:#a3a3a3;margin-top:2px;">${combo.components.map((c) => `${escapeReceiptHtml(c.productName)} (${escapeReceiptHtml(c.color)}/${escapeReceiptHtml(c.size)}) \xD7${c.totalQuantity}`).join(" \xB7 ")}</div>
        </td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:center;font-family:monospace;color:#e5e5e5;">${Number(combo.quantity) || 1}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;color:#d4d4d4;">${escapeReceiptHtml(formatBDT(combo.discountedPrice))}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;font-weight:600;color:#ffffff;">${escapeReceiptHtml(formatBDT(combo.lineTotal))}</td>
      </tr>`
  ).join("");
  const itemRows = regularItems.map(
    (item) => `
      <tr>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;color:#f5f5f5;">
          <div style="font-weight:600;font-size:13px;">${escapeReceiptHtml(item.productName)}</div>
          <div style="font-size:11px;color:#a3a3a3;margin-top:2px;">${escapeReceiptHtml(item.color)} / ${escapeReceiptHtml(item.size)} \xB7 SKU: ${escapeReceiptHtml(item.sku)}</div>
        </td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:center;font-family:monospace;color:#e5e5e5;">${Number(item.quantity) || 1}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;color:#d4d4d4;">${escapeReceiptHtml(formatBDT(item.unitPrice))}</td>
        <td style="padding:12px 10px;border-bottom:1px solid #262626;text-align:right;font-family:monospace;font-weight:600;color:#ffffff;">${escapeReceiptHtml(formatBDT(item.lineTotal))}</td>
      </tr>`
  ).join("") + comboRows;
  const discountRow = receipt.discountAmount > 0 ? `<tr>
          <td style="padding:6px 0;color:#34d399;font-size:13px;">Promo Discount${receipt.couponCode ? ` (${escapeReceiptHtml(receipt.couponCode)})` : ""}</td>
          <td style="padding:6px 0;text-align:right;font-family:monospace;color:#34d399;font-size:13px;">-${escapeReceiptHtml(formatBDT(receipt.discountAmount))}</td>
        </tr>` : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Brelvano Virtual Payment Receipt \u2014 ${safeOrder}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 32px 16px; background: #0B0B0B; color: #F5F5F5; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .sheet { max-width: 740px; margin: 0 auto; background: #141414; border: 1px solid rgba(212,175,55,0.45); border-radius: 4px; overflow: hidden; }
    .header { padding: 28px 32px; background: #0B0B0B; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .brand { font-size: 24px; letter-spacing: 0.14em; font-weight: 700; color: #FFFFFF; margin: 0; }
    .tagline { font-size: 11px; letter-spacing: 0.22em; color: #D4AF37; text-transform: uppercase; margin: 4px 0 0; }
    .badge { display: inline-block; padding: 5px 10px; border: 1px solid rgba(212,175,55,0.6); color: #D4AF37; font-size: 11px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; border-radius: 2px; }
    .section { padding: 24px 32px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: #9ca3af; margin: 0 0 4px; }
    .val { font-size: 13px; color: #ffffff; margin: 0; line-height: 1.5; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #C5A059; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.15); }
    .totals { max-width: 320px; margin-left: auto; margin-top: 20px; }
    .footer { padding: 20px 32px; background: #0B0B0B; border-top: 1px solid rgba(255,255,255,0.1); font-size: 11px; color: #9ca3af; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
    .print-bar { max-width: 740px; margin: 0 auto 14px; display: flex; justify-content: flex-end; gap: 8px; }
    .print-btn { background: #D4AF37; color: #0B0B0B; border: none; padding: 9px 16px; font-size: 12px; font-weight: 600; border-radius: 2px; cursor: pointer; }
    @media print {
      body { background: #FFFFFF; color: #111111; padding: 0; }
      .print-bar { display: none; }
      .sheet { border: 1px solid #d4d4d4; background: #FFFFFF; color: #111111; max-width: 100%; }
      .header, .footer { background: #F9FAFB; color: #111111; border-color: #e5e7eb; }
      .brand, .val, td { color: #111111 !important; }
      .tagline, th { color: #8a6d1c !important; }
    }
    @media (max-width: 600px) {
      .grid { grid-template-columns: 1fr; }
      .header, .section, .footer { padding: 20px; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="sheet">
    <div class="header">
      <div>
        <h1 class="brand">BRELVANO</h1>
        <p class="tagline">Wear Better. Live Bolder.</p>
      </div>
      <div style="text-align:right;">
        <span class="badge">Virtual Payment Receipt</span>
        <p class="val mono" style="margin-top:8px;color:#D4AF37;font-weight:700;">${safeOrder}</p>
        <p style="font-size:11px;color:#9ca3af;margin:2px 0 0;">Issued: ${safeDate}</p>
      </div>
    </div>

    <div class="section" style="border-bottom:1px solid rgba(255,255,255,0.08);">
      <div class="grid">
        <div>
          <p class="label">Billed &amp; Shipped To</p>
          <p class="val" style="font-weight:600;">${safeCustomer}</p>
          ${safeEmail ? `<p class="val" style="color:#d4d4d4;">${safeEmail}</p>` : ""}
          ${safePhone ? `<p class="val mono" style="color:#d4d4d4;">${safePhone}</p>` : ""}
          <p class="val" style="color:#a3a3a3;margin-top:4px;">${safeDest}</p>
        </div>
        <div>
          <p class="label">Payment &amp; Dispatch Details</p>
          <p class="val">Payment Method: <strong>${safePayMethod}</strong> (${safePayStatus})</p>
          ${safePayRef ? `<p class="val mono" style="color:#D4AF37;">Ref: ${safePayRef}</p>` : ""}
          <p class="val">Order Status: <strong>${safeStatus}</strong></p>
          <p class="val">Courier: ${safeCourier} \xB7 ${safeZone}</p>
          <p class="val mono" style="color:#a3a3a3;">Tracking: ${safeTracking}</p>
        </div>
      </div>
    </div>

    <div class="section">
      <p class="label">Order Summary</p>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th style="text-align:center;">Qty</th>
            <th style="text-align:right;">Unit Price</th>
            <th style="text-align:right;">Line Total</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
        </tbody>
      </table>

      <table class="totals">
        <tbody>
          <tr>
            <td style="padding:6px 0;color:#d4d4d4;font-size:13px;">Subtotal</td>
            <td style="padding:6px 0;text-align:right;font-family:monospace;color:#ffffff;font-size:13px;">${escapeReceiptHtml(formatBDT(receipt.subtotal))}</td>
          </tr>
          ${discountRow}
          <tr>
            <td style="padding:6px 0;color:#d4d4d4;font-size:13px;">Delivery (${safeZone})</td>
            <td style="padding:6px 0;text-align:right;font-family:monospace;color:#ffffff;font-size:13px;">${receipt.deliveryCharge > 0 ? escapeReceiptHtml(formatBDT(receipt.deliveryCharge)) : "Free (\u09F30)"}</td>
          </tr>
          <tr>
            <td style="padding:12px 0 0;border-top:1px solid rgba(255,255,255,0.15);font-weight:700;font-size:15px;color:#ffffff;">Total Payable</td>
            <td style="padding:12px 0 0;border-top:1px solid rgba(255,255,255,0.15);text-align:right;font-family:monospace;font-weight:700;font-size:16px;color:#D4AF37;">${escapeReceiptHtml(formatBDT(receipt.totalAmount))}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="footer">
      <div>
        <strong>Brelvano Official</strong> \xB7 ${safeStoreAddress}
      </div>
      <div>
        ${safeStorePhone} \xB7 ${safeStoreEmail}
      </div>
    </div>
  </div>
</body>
</html>`;
}

// server/services/orderLifecycle.ts
var ALLOWED_ORDER_TRANSITIONS = {
  New: ["New", "Pending", "Confirmed", "Processing", "Packed", "Cancelled"],
  Pending: ["Pending", "Confirmed", "Processing", "Packed", "Cancelled"],
  Confirmed: ["Confirmed", "Processing", "Packed", "Shipped", "Out for Delivery", "Cancelled"],
  Processing: ["Processing", "Packed", "Shipped", "Out for Delivery", "Delivered", "Cancelled"],
  Packed: ["Packed", "Shipped", "Out for Delivery", "Delivered", "Cancelled"],
  Shipped: ["Shipped", "Out for Delivery", "Delivered", "Returned"],
  "Out for Delivery": ["Out for Delivery", "Delivered", "Returned"],
  Delivered: ["Delivered", "Returned", "Refunded"],
  Cancelled: ["Cancelled", "Refunded"],
  Returned: ["Returned", "Refunded"],
  Refunded: ["Refunded"]
};
function isValidOrderTransition(from, to) {
  const allowed = ALLOWED_ORDER_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}
function getAllowedNextStatuses(from) {
  return [...ALLOWED_ORDER_TRANSITIONS[from] || [from]];
}
function resolveInitialPaymentStatus(method) {
  return method === "Cash on Delivery" ? "Unpaid" : "Pending Verification";
}
function validatePaymentReferenceForMethod(method, reference) {
  if (method === "Cash on Delivery") return { valid: true };
  const clean = String(reference || "").trim();
  if (!clean) {
    return {
      valid: false,
      reason: `Please provide a valid ${method} transaction or authorization reference.`
    };
  }
  const compactDigits = clean.replace(/[\s-]/g, "");
  if (/^\d{13,19}$/.test(compactDigits)) {
    return {
      valid: false,
      reason: "Do not enter raw card numbers. Provide your payment gateway authorization reference instead."
    };
  }
  if (clean.length < 6 || clean.length > 120) {
    return { valid: false, reason: "Payment reference must be between 6 and 120 characters." };
  }
  if (!/^[a-zA-Z0-9._:/ -]+$/.test(clean)) {
    return { valid: false, reason: "Payment reference contains unsupported characters." };
  }
  return { valid: true };
}
var LoginAttemptGuard = class {
  constructor(maxFailures = 5, lockoutMs = 10 * 60 * 1e3) {
    this.records = /* @__PURE__ */ new Map();
    this.maxKeys = 5e3;
    this.maxFailures = maxFailures;
    this.lockoutMs = lockoutMs;
  }
  normalizeKey(identifier, ip) {
    return `${identifier.trim().toLowerCase()}::${ip.trim()}`;
  }
  check(identifier, ip, now = Date.now()) {
    const key = this.normalizeKey(identifier, ip);
    const rec = this.records.get(key);
    if (!rec) return { blocked: false, retryAfterSeconds: 0 };
    if (rec.lockedUntil > now) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1e3))
      };
    }
    if (rec.lockedUntil > 0 && rec.lockedUntil <= now) {
      this.records.delete(key);
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }
  recordFailure(identifier, ip, now = Date.now()) {
    if (this.records.size >= this.maxKeys) {
      for (const [k, v] of this.records.entries()) {
        if (now - v.lastAttemptAt > this.lockoutMs * 2) {
          this.records.delete(k);
        }
      }
    }
    const key = this.normalizeKey(identifier, ip);
    const prev = this.records.get(key);
    const failures = (prev ? prev.failures : 0) + 1;
    const lockedUntil = failures >= this.maxFailures ? now + this.lockoutMs : 0;
    this.records.set(key, { failures, lockedUntil, lastAttemptAt: now });
  }
  recordSuccess(identifier, ip) {
    this.records.delete(this.normalizeKey(identifier, ip));
  }
};
var loginAttemptGuard = new LoginAttemptGuard(5, 10 * 60 * 1e3);

// server/mobileApi.ts
var MAX_MOBILE_KEYS = 25;
var DEFAULT_MOBILE_APP_CONFIG = {
  enabled: true,
  requireApiKey: false,
  androidPackageName: "com.brelvano.app",
  androidSha256Fingerprint: "",
  iosBundleId: "com.brelvano.app",
  iosTeamId: "",
  deepLinkScheme: "brelvano",
  androidStoreUrl: "",
  iosStoreUrl: "",
  minSupportedVersion: "1.0.0",
  latestVersion: "1.0.0",
  forceUpdate: false,
  maintenanceMode: false,
  maintenanceMessage: ""
};
function getEffectiveMobileConfig(settings) {
  return {
    ...DEFAULT_MOBILE_APP_CONFIG,
    ...settings.mobileApp || {}
  };
}
function normalizeAssetUrl(rawUrl, baseUrl) {
  const value = String(rawUrl || "").trim();
  if (!value) return "";
  if (/^(javascript|data|vbscript):/i.test(value)) return "";
  if (/^https?:\/\//i.test(value)) return value;
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = value.startsWith("/") ? value : `/${value}`;
  return `${cleanBase}${cleanPath}`;
}
function normalizeCategoryForMobile(category, baseUrl) {
  return {
    ...category,
    image: category.image ? normalizeAssetUrl(category.image, baseUrl) : void 0,
    bannerImage: category.bannerImage ? normalizeAssetUrl(category.bannerImage, baseUrl) : void 0
  };
}
function normalizeProductForMobile(product, baseUrl) {
  const totalStock = product.variants.reduce((sum, v) => sum + (v.available ? v.stock : 0), 0);
  const discountPercent = product.regularPrice > 0 && product.discountedPrice < product.regularPrice ? Math.round((product.regularPrice - product.discountedPrice) / product.regularPrice * 100) : 0;
  return {
    ...product,
    images: product.images.map((img) => normalizeAssetUrl(img, baseUrl)).filter(Boolean),
    variants: product.variants.map((v) => ({
      ...v,
      image: v.image ? normalizeAssetUrl(v.image, baseUrl) : void 0
    })),
    totalStock,
    inStock: totalStock > 0,
    discountPercent
  };
}
function normalizeOrderForMobile(order, baseUrl) {
  return {
    ...order,
    items: order.items.map((item) => ({
      ...item,
      image: normalizeAssetUrl(item.image, baseUrl)
    })),
    receiptUrl: `${baseUrl.replace(/\/+$/, "")}/api/v1/mobile/orders/${encodeURIComponent(order.orderNumber)}/receipt`
  };
}
function parseAllowedOrigins(envOrigins, requestBaseUrl) {
  const allowed = /* @__PURE__ */ new Set();
  const addSafeOrigin = (candidate) => {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === "*") return;
    try {
      const parsed = new URL(trimmed);
      if (["https:", "http:", "capacitor:", "ionic:", "app:"].includes(parsed.protocol)) {
        allowed.add(`${parsed.protocol}//${parsed.host}`);
      }
    } catch {
    }
  };
  addSafeOrigin(requestBaseUrl);
  for (const entry of envOrigins.split(",")) {
    addSafeOrigin(entry);
  }
  return allowed;
}
function isOriginAllowed(origin, allowlist) {
  if (!origin) return false;
  const trimmed = origin.trim();
  if (!trimmed || trimmed === "*" || trimmed === "null") return false;
  return allowlist.has(trimmed);
}
function compareSemver(a, b) {
  const parse = (v) => v.replace(/^v/i, "").split(".").slice(0, 3).map((part) => {
    const n = Number.parseInt(part.replace(/[^0-9].*$/, ""), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] || 0;
    const dbVal = pb[i] || 0;
    if (da > dbVal) return 1;
    if (da < dbVal) return -1;
  }
  return 0;
}
function evaluateAppVersion(clientVersion, config) {
  const cleanClient = String(clientVersion || "").trim();
  if (!cleanClient) {
    return {
      clientVersion: null,
      updateAvailable: false,
      forceUpdateRequired: false
    };
  }
  const belowMin = compareSemver(cleanClient, config.minSupportedVersion || "1.0.0") < 0;
  const belowLatest = compareSemver(cleanClient, config.latestVersion || "1.0.0") < 0;
  return {
    clientVersion: cleanClient,
    updateAvailable: belowLatest,
    forceUpdateRequired: belowMin || config.forceUpdate && belowLatest
  };
}
function hashMobileApiKey(rawKey) {
  return crypto7.createHash("sha256").update(rawKey).digest("hex");
}
function generateMobileApiKey() {
  const rawKey = `brv_mob_${crypto7.randomBytes(24).toString("hex")}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 14),
    keyHash: hashMobileApiKey(rawKey)
  };
}
function verifyMobileApiKey(rawKey, storedKeys, envApiKey = "") {
  const candidate = String(rawKey || "").trim();
  if (!candidate) return { valid: false };
  const cleanEnv = envApiKey.trim();
  if (cleanEnv && safeEqualString(candidate, cleanEnv)) {
    return { valid: true, matchedKeyId: "env" };
  }
  const candidateHash = hashMobileApiKey(candidate);
  for (const key of storedKeys) {
    if (!key.active) continue;
    if (safeEqualString(candidateHash, key.keyHash)) {
      return { valid: true, matchedKeyId: key.id };
    }
  }
  return { valid: false };
}
function toPublicMobileKey(key) {
  return {
    id: key.id,
    name: key.name,
    platform: key.platform,
    keyPrefix: key.keyPrefix,
    active: key.active,
    createdAt: key.createdAt,
    lastUsedAt: key.lastUsedAt,
    createdBy: key.createdBy
  };
}
function sanitizeMobileAppConfigPatch(raw, current) {
  const next = { ...current };
  if (typeof raw.enabled === "boolean") next.enabled = raw.enabled;
  if (typeof raw.requireApiKey === "boolean") next.requireApiKey = raw.requireApiKey;
  if (typeof raw.forceUpdate === "boolean") next.forceUpdate = raw.forceUpdate;
  if (typeof raw.maintenanceMode === "boolean") next.maintenanceMode = raw.maintenanceMode;
  if (typeof raw.androidPackageName === "string") {
    const val = raw.androidPackageName.trim().slice(0, 120);
    if (!val || /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(val)) {
      next.androidPackageName = val;
    }
  }
  if (typeof raw.androidSha256Fingerprint === "string") {
    const val = raw.androidSha256Fingerprint.trim().toUpperCase().slice(0, 120);
    if (!val || /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(val)) {
      next.androidSha256Fingerprint = val;
    }
  }
  if (typeof raw.iosBundleId === "string") {
    const val = raw.iosBundleId.trim().slice(0, 120);
    if (!val || /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(val)) {
      next.iosBundleId = val;
    }
  }
  if (typeof raw.iosTeamId === "string") {
    const val = raw.iosTeamId.trim().toUpperCase().slice(0, 20);
    if (!val || /^[A-Z0-9]{6,15}$/.test(val)) {
      next.iosTeamId = val;
    }
  }
  if (typeof raw.deepLinkScheme === "string") {
    const val = raw.deepLinkScheme.trim().toLowerCase().slice(0, 40);
    if (/^[a-z][a-z0-9+.-]{1,30}$/.test(val)) {
      next.deepLinkScheme = val;
    }
  }
  if (typeof raw.minSupportedVersion === "string") {
    const val = raw.minSupportedVersion.trim().slice(0, 20);
    if (/^\d+\.\d+\.\d+$/.test(val)) next.minSupportedVersion = val;
  }
  if (typeof raw.latestVersion === "string") {
    const val = raw.latestVersion.trim().slice(0, 20);
    if (/^\d+\.\d+\.\d+$/.test(val)) next.latestVersion = val;
  }
  if (typeof raw.androidStoreUrl === "string") {
    const val = raw.androidStoreUrl.trim().slice(0, 300);
    if (!val || /^https:\/\//i.test(val)) next.androidStoreUrl = val;
  }
  if (typeof raw.iosStoreUrl === "string") {
    const val = raw.iosStoreUrl.trim().slice(0, 300);
    if (!val || /^https:\/\//i.test(val)) next.iosStoreUrl = val;
  }
  if (typeof raw.maintenanceMessage === "string") {
    next.maintenanceMessage = raw.maintenanceMessage.trim().slice(0, 240);
  }
  return next;
}
function buildAndroidAssetLinks(config) {
  if (!config.androidPackageName || !config.androidSha256Fingerprint) {
    return [];
  }
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: config.androidPackageName,
        sha256_cert_fingerprints: [config.androidSha256Fingerprint]
      }
    }
  ];
}
function buildAppleAppSiteAssociation(config) {
  const appId = config.iosTeamId && config.iosBundleId ? `${config.iosTeamId}.${config.iosBundleId}` : null;
  return {
    applinks: {
      apps: [],
      details: appId ? [
        {
          appID: appId,
          paths: ["/product/*", "/category/*", "/shop", "/track-order", "/account"]
        }
      ] : []
    }
  };
}
function buildMobileOpenApiSpec(baseUrl, brandName) {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return {
    openapi: "3.0.3",
    info: {
      title: `${brandName} Unified Storefront, Admin & Mobile App API (v1)`,
      version: "1.1.0",
      description: "Versioned REST API (`/api/v1/*`) backed by direct per-document MongoDB Atlas Mongoose repositories powering both the Brelvano Web Storefront, Admin Dashboard, and Mobile Apps (Flutter, Android, iOS, React Native). Legacy `/api/*` paths remain available via backward-compatible adapters."
    },
    servers: [{ url: cleanBase, description: "Brelvano Live Backend" }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "Customer or Admin Bearer token returned by /api/v1/auth/login or /api/v1/mobile/auth/login"
        },
        mobileApiKey: {
          type: "apiKey",
          in: "header",
          name: "X-Mobile-Api-Key",
          description: "Optional mobile client API key generated from Admin Settings"
        }
      }
    },
    paths: {
      "/api/v1/health": {
        get: { summary: "Public minimal backend & MongoDB Atlas connectivity health check" }
      },
      "/api/v1/storefront/bootstrap": {
        get: { summary: "Fetch active categories, products, approved reviews, active campaigns, and store settings" }
      },
      "/api/v1/products": {
        get: { summary: "Paginated & filtered product catalog query (category, subcategory, brand, price, rating, sort)" }
      },
      "/api/v1/products/{slug}": {
        get: { summary: "Product detail by slug or id with approved reviews and related items" }
      },
      "/api/v1/products/{id}/reviews": {
        post: { summary: "Submit product review and recalculate aggregated rating stats" }
      },
      "/api/v1/auth/register": {
        post: { summary: "Register customer account" }
      },
      "/api/v1/auth/login": {
        post: { summary: "Sign in customer account with brute-force lockout protection" }
      },
      "/api/v1/auth/change-password": {
        put: { summary: "Update signed-in customer password and rotate active session", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/categories": {
        get: { summary: "List active storefront categories and subcategories" }
      },
      "/api/v1/cart": {
        get: { summary: "Fetch active persisted shopping cart snapshot by sessionId" },
        put: { summary: "Persist shopping cart snapshot to MongoDB" }
      },
      "/api/v1/wishlist": {
        get: { summary: "Fetch customer saved wishlist product IDs", security: [{ bearerAuth: [] }] },
        put: { summary: "Update customer saved wishlist product IDs", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/coupons/validate": {
        post: { summary: "Validate promo coupon server-side (e.g. BRELVANO10)" }
      },
      "/api/v1/orders": {
        post: { summary: "Create order transactionally with atomic variant stock deduction, idempotency, and server-side pricing" }
      },
      "/api/v1/orders/track/{orderNumber}": {
        get: { summary: "Track live order status, courier tracking code, and timeline (email masked for unauthenticated callers)" }
      },
      "/api/v1/orders/{orderNumber}/confirm-delivery": {
        post: { summary: "Customer delivery confirmation unlocking verified review eligibility" }
      },
      "/api/v1/admin/system-health": {
        get: { summary: "Restricted admin diagnostics with live MongoDB Atlas ping, transaction capability, Cloudinary, and Resend status", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/admin/products": {
        post: { summary: "Create catalog product (RBAC: products:write)", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/admin/orders": {
        get: { summary: "List or paginate orders (RBAC: analytics:read)", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/admin/orders/{id}/status": {
        patch: { summary: "Transition order status with state-machine enforcement & automatic restock (RBAC: orders:write)", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/admin/inventory/adjust": {
        post: { summary: "Atomic variant stock adjustment & inventory transaction log (RBAC: inventory:write)", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/mobile/config": {
        get: { summary: "Fetch mobile app handshake config, version check, payments, and endpoint manifest" }
      },
      "/api/v1/mobile/bootstrap": {
        get: { summary: "Fetch categories (including Women's 16 subcategories), active products, campaigns, and settings with absolute image URLs" }
      },
      "/api/v1/mobile/products": {
        get: { summary: "Paginated mobile product catalog search & filtering" }
      },
      "/api/v1/mobile/products/{slugOrId}": {
        get: { summary: "Single product details, variants, approved reviews, and related pieces" }
      },
      "/api/v1/mobile/auth/register": {
        post: { summary: "Register customer account and receive a 30-day mobile Bearer token" }
      },
      "/api/v1/mobile/auth/login": {
        post: { summary: "Sign in customer and receive a 30-day mobile Bearer token" }
      },
      "/api/v1/mobile/auth/refresh": {
        post: { summary: "Rotate customer Bearer token for another 30 days", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/mobile/auth/me": {
        get: { summary: "Fetch signed-in customer profile, addresses, wishlist, and order history", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/mobile/auth/logout": {
        post: { summary: "Revoke active mobile session token", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/mobile/orders": {
        get: { summary: "Fetch signed-in customer orders with receipt URLs", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/mobile/orders/{orderNumber}/receipt": {
        get: { summary: "Fetch JSON or downloadable HTML Virtual Payment Receipt (?format=html)", security: [{ bearerAuth: [] }] }
      },
      "/api/v1/mobile/devices/register": {
        post: { summary: "Register FCM / APNs push notification token for order & promo alerts" }
      },
      "/api/v1/mobile/devices/{token}": {
        delete: { summary: "Unregister mobile push notification token on logout" }
      }
    }
  };
}
var registerMobileUserSchema = z2.object({
  name: z2.string().min(2).max(100),
  email: z2.string().email().max(150),
  phone: z2.string().min(6).max(30),
  password: z2.string().min(6).max(120)
});
var loginMobileUserSchema = z2.object({
  email: z2.string().email().max(150),
  password: z2.string().min(1).max(120)
});
var deviceRegisterSchema = z2.object({
  pushToken: z2.string().min(12).max(512),
  platform: z2.enum(["android", "ios", "flutter", "react-native", "web-hybrid"]),
  deviceName: z2.string().max(120).optional(),
  appVersion: z2.string().max(32).optional()
});
var createKeySchema = z2.object({
  name: z2.string().min(2).max(80),
  platform: z2.enum(["android", "ios", "flutter", "react-native", "web-hybrid"])
});
function createMobileCorsMiddleware(getSafeBaseUrl2) {
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const envOrigins = getServerConfig().mobile.allowedOrigins;
      const allowlist = parseAllowedOrigins(envOrigins, getSafeBaseUrl2(req));
      const reqHost = String(req.get("x-forwarded-host") || req.get("host") || "").replace(/[\r\n\s]/g, "").trim();
      if (reqHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(reqHost)) {
        const proto = req.protocol === "https" ? "https" : "http";
        allowlist.add(`${proto}://${reqHost}`);
      }
      if (process.env.VERCEL_URL) {
        allowlist.add(`https://${process.env.VERCEL_URL.trim()}`);
      }
      const allowed = isOriginAllowed(origin, allowlist);
      if (allowed) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type, X-Requested-With, X-Mobile-Api-Key, X-Brelvano-Client, X-App-Version, X-Platform"
        );
        res.setHeader("Access-Control-Max-Age", "600");
      }
      if (req.method === "OPTIONS") {
        res.status(allowed ? 204 : 403).end();
        return;
      }
    }
    next();
  };
}
function registerMobileApi(deps) {
  const {
    app,
    getSafeBaseUrl: getSafeBaseUrl2,
    authLimiter,
    writeLimiter,
    requireCustomer: requireCustomer2,
    requireAdmin: requireAdmin2,
    toPublicCustomer: toPublicCustomer2,
    logAdminAction,
    onCustomerRegistered
  } = deps;
  const requireMobileApiAccess = async (req, res, next) => {
    try {
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      if (!mobileCfg.enabled) {
        res.status(503).json({ error: "Mobile API access is currently paused by store administrator." });
        return;
      }
      const isHandshake = req.path === "/config" || req.path === "/openapi.json";
      if (mobileCfg.maintenanceMode && !isHandshake) {
        res.status(503).json({
          error: mobileCfg.maintenanceMessage || "Brelvano is undergoing brief scheduled maintenance. Please try again shortly.",
          maintenanceMode: true
        });
        return;
      }
      const envKey = getServerConfig().mobile.apiKey;
      const rawHeaderKey = String(req.headers["x-mobile-api-key"] || "").trim();
      const shouldEnforceKey = mobileCfg.requireApiKey || Boolean(envKey);
      if (shouldEnforceKey && !isHandshake) {
        const storedKeys = await mobileApiKeyRepository.findAll();
        const verified = verifyMobileApiKey(rawHeaderKey, storedKeys, envKey);
        if (!verified.valid) {
          res.status(401).json({
            error: "Valid X-Mobile-Api-Key header is required to access this mobile API endpoint."
          });
          return;
        }
        if (verified.matchedKeyId && verified.matchedKeyId !== "env") {
          await mobileApiKeyRepository.touchLastUsed(verified.matchedKeyId);
        }
      } else if (rawHeaderKey) {
        const storedKeys = await mobileApiKeyRepository.findAll();
        const verified = verifyMobileApiKey(rawHeaderKey, storedKeys, envKey);
        if (verified.valid && verified.matchedKeyId && verified.matchedKeyId !== "env") {
          await mobileApiKeyRepository.touchLastUsed(verified.matchedKeyId);
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  };
  app.get("/.well-known/assetlinks.json", async (_req, res, next) => {
    try {
      await db.ensureInitialized();
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      res.setHeader("Cache-Control", "public, max-age=300");
      res.json(buildAndroidAssetLinks(mobileCfg));
    } catch (err) {
      next(err);
    }
  });
  app.get("/.well-known/apple-app-site-association", async (_req, res, next) => {
    try {
      await db.ensureInitialized();
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      res.type("application/json");
      res.setHeader("Cache-Control", "public, max-age=300");
      res.json(buildAppleAppSiteAssociation(mobileCfg));
    } catch (err) {
      next(err);
    }
  });
  app.use("/api/v1/mobile", requireMobileApiAccess);
  app.get("/api/v1/mobile/openapi.json", async (req, res, next) => {
    try {
      const settings = await storeSettingsRepository.get();
      res.json(buildMobileOpenApiSpec(getSafeBaseUrl2(req), settings.brandName));
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/v1/mobile/config", async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl2(req);
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      const clientVersion = String(req.headers["x-app-version"] || req.query.appVersion || "").trim();
      const versionStatus = evaluateAppVersion(clientVersion, mobileCfg);
      const integrations = db.getIntegrationStatus();
      res.json({
        apiVersion: "v1",
        baseUrl,
        brand: {
          name: settings.brandName,
          tagline: settings.tagline,
          email: settings.storeEmail,
          phone: settings.storePhone,
          address: settings.storeAddress,
          currencySymbol: settings.currencySymbol,
          currencyCode: settings.currencyCode,
          announcementBar: settings.announcementBar
        },
        shipping: {
          insideDhakaCharge: settings.insideDhakaCharge,
          outsideDhakaCharge: settings.outsideDhakaCharge,
          freeShippingThreshold: settings.freeShippingThreshold,
          courierPartners: settings.courierPartners
        },
        enabledPayments: settings.enabledPayments,
        authProvider: integrations.authProvider,
        mediaStorage: {
          provider: integrations.cloudinaryConfigured ? "cloudinary" : "local",
          configured: integrations.cloudinaryConfigured
        },
        app: {
          androidPackageName: mobileCfg.androidPackageName,
          iosBundleId: mobileCfg.iosBundleId,
          deepLinkScheme: mobileCfg.deepLinkScheme,
          androidStoreUrl: mobileCfg.androidStoreUrl,
          iosStoreUrl: mobileCfg.iosStoreUrl,
          minSupportedVersion: mobileCfg.minSupportedVersion,
          latestVersion: mobileCfg.latestVersion,
          maintenanceMode: mobileCfg.maintenanceMode,
          maintenanceMessage: mobileCfg.maintenanceMessage,
          requireApiKey: mobileCfg.requireApiKey || Boolean(getServerConfig().mobile.apiKey),
          ...versionStatus
        },
        endpoints: {
          bootstrap: `${baseUrl}/api/v1/mobile/bootstrap`,
          products: `${baseUrl}/api/v1/mobile/products`,
          productDetail: `${baseUrl}/api/v1/mobile/products/{slugOrId}`,
          login: `${baseUrl}/api/v1/mobile/auth/login`,
          register: `${baseUrl}/api/v1/mobile/auth/register`,
          refresh: `${baseUrl}/api/v1/mobile/auth/refresh`,
          me: `${baseUrl}/api/v1/mobile/auth/me`,
          logout: `${baseUrl}/api/v1/mobile/auth/logout`,
          couponsValidate: `${baseUrl}/api/v1/coupons/validate`,
          createOrder: `${baseUrl}/api/v1/orders`,
          myOrders: `${baseUrl}/api/v1/mobile/orders`,
          trackOrder: `${baseUrl}/api/v1/orders/track/{orderNumber}`,
          orderReceipt: `${baseUrl}/api/v1/mobile/orders/{orderNumber}/receipt`,
          registerDevice: `${baseUrl}/api/v1/mobile/devices/register`,
          openApiSpec: `${baseUrl}/api/v1/mobile/openapi.json`
        }
      });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/v1/mobile/bootstrap", async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl2(req);
      const [categories, products, campaigns, settings] = await Promise.all([
        categoryRepository.findAll({ activeOnly: true }),
        productRepository.findAll({ activeOnly: true }),
        campaignRepository.findAll({ activeOnly: true }),
        storeSettingsRepository.get()
      ]);
      const mobileCfg = getEffectiveMobileConfig(settings);
      res.json({
        apiVersion: "v1",
        serverTime: (/* @__PURE__ */ new Date()).toISOString(),
        categories: categories.map((c) => normalizeCategoryForMobile(c, baseUrl)),
        products: products.map((p) => normalizeProductForMobile(p, baseUrl)),
        campaigns,
        settings,
        mobileApp: {
          deepLinkScheme: mobileCfg.deepLinkScheme,
          minSupportedVersion: mobileCfg.minSupportedVersion,
          latestVersion: mobileCfg.latestVersion
        }
      });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/v1/mobile/products", async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl2(req);
      const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || "20"), 10) || 20));
      const paged = await productRepository.query({
        q: String(req.query.q || "").trim() || void 0,
        category: String(req.query.category || "").trim() || void 0,
        subcategory: String(req.query.subcategory || "").trim() || void 0,
        brand: String(req.query.brand || "").trim() || void 0,
        size: String(req.query.size || "").trim() || void 0,
        color: String(req.query.color || "").trim() || void 0,
        minPrice: req.query.minPrice ? Number(req.query.minPrice) : void 0,
        maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : void 0,
        minRating: req.query.minRating ? Number(req.query.minRating) : void 0,
        sort: String(req.query.sort || "featured").trim().toLowerCase(),
        page,
        limit
      });
      res.json({
        items: paged.items.map((p) => normalizeProductForMobile(p, baseUrl)),
        pagination: paged.pagination
      });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/v1/mobile/products/:slugOrId", async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl2(req);
      const key = String(req.params.slugOrId || "").trim();
      const product = await productRepository.findBySlugOrId(key, true);
      if (!product) {
        res.status(404).json({ error: "Product not found." });
        return;
      }
      const [reviews, related] = await Promise.all([
        reviewRepository.findAll({ productId: product.id, status: "Approved" }),
        productRepository.findRelated(product.id, product.categoryId, 4)
      ]);
      res.json({
        product: normalizeProductForMobile(product, baseUrl),
        reviews,
        related: related.map((p) => normalizeProductForMobile(p, baseUrl))
      });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/v1/mobile/auth/register", authLimiter, async (req, res, next) => {
    try {
      const parsed = registerMobileUserSchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res.status(400).json({ error: "Please fill all registration fields validly (password min 6 chars)." });
        return;
      }
      const email = parsed.data.email.trim().toLowerCase();
      if (await userRepository.findByEmail(email)) {
        res.status(409).json({ error: "An account with this email already exists." });
        return;
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const user = await userRepository.create({
        id: `usr-${crypto7.randomUUID().slice(0, 8)}`,
        name: parsed.data.name.trim(),
        email,
        phone: parsed.data.phone.trim(),
        passwordHash: hashPassword(parsed.data.password),
        status: "Active",
        group: "Standard",
        wishlistProductIds: [],
        addresses: [],
        createdAt: now,
        lastLoginAt: now
      });
      const baseUrl = getSafeBaseUrl2(req);
      const welcomeRes = await onCustomerRegistered(user, baseUrl);
      const sessionTtl = getServerConfig().mobile.sessionTtlMs || MOBILE_SESSION_TTL_MS;
      const session = await createPersistedSession({
        subjectId: user.id,
        email: user.email,
        kind: "customer",
        ttlMs: sessionTtl
      });
      res.status(201).json({
        token: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        user: toPublicCustomer2(user),
        emailStatus: welcomeRes.status
      });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/v1/mobile/auth/login", authLimiter, async (req, res, next) => {
    try {
      const parsed = loginMobileUserSchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res.status(400).json({ error: "Please enter a valid email and password." });
        return;
      }
      const email = parsed.data.email.trim().toLowerCase();
      const clientIp = req.ip || "unknown";
      const lockout = loginAttemptGuard.check(`mobile:${email}`, clientIp);
      if (lockout.blocked) {
        res.setHeader("Retry-After", String(lockout.retryAfterSeconds));
        res.status(429).json({
          error: `Too many failed login attempts. Please try again in ${lockout.retryAfterSeconds} seconds.`
        });
        return;
      }
      const user = await userRepository.findByEmail(email);
      if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
        loginAttemptGuard.recordFailure(`mobile:${email}`, clientIp);
        res.status(401).json({ error: "Invalid email or password." });
        return;
      }
      if (user.status === "Suspended") {
        res.status(403).json({ error: "This customer account is suspended. Please contact support." });
        return;
      }
      loginAttemptGuard.recordSuccess(`mobile:${email}`, clientIp);
      const updated = await userRepository.updateById(user.id, { lastLoginAt: (/* @__PURE__ */ new Date()).toISOString() }) || user;
      const sessionTtl = getServerConfig().mobile.sessionTtlMs || MOBILE_SESSION_TTL_MS;
      const session = await createPersistedSession({
        subjectId: updated.id,
        email: updated.email,
        kind: "customer",
        ttlMs: sessionTtl
      });
      res.json({
        token: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        user: toPublicCustomer2(updated)
      });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/v1/mobile/auth/refresh", authLimiter, requireCustomer2, async (req, res, next) => {
    try {
      const user = req.customerUser;
      await revokePersistedSession(req);
      const sessionTtl = getServerConfig().mobile.sessionTtlMs || MOBILE_SESSION_TTL_MS;
      const session = await createPersistedSession({
        subjectId: user.id,
        email: user.email,
        kind: "customer",
        ttlMs: sessionTtl
      });
      res.json({
        token: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        user: toPublicCustomer2(user)
      });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/v1/mobile/auth/me", requireCustomer2, async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl2(req);
      const user = req.customerUser;
      const orders = (await orderRepository.findForCustomer(user.id, user.email)).map(
        (o) => normalizeOrderForMobile(o, baseUrl)
      );
      res.json({ user: toPublicCustomer2(user), orders });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/v1/mobile/auth/logout", async (req, res, next) => {
    try {
      await revokePersistedSession(req);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/v1/mobile/orders", requireCustomer2, async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl2(req);
      const user = req.customerUser;
      const orders = (await orderRepository.findForCustomer(user.id, user.email)).map(
        (o) => normalizeOrderForMobile(o, baseUrl)
      );
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });
  app.get("/api/v1/mobile/orders/:orderNumber/receipt", authLimiter, async (req, res, next) => {
    try {
      const orderNum = String(req.params.orderNumber || "").trim().toUpperCase();
      const order = await orderRepository.findByOrderNumber(orderNum);
      if (!order) {
        res.status(404).json({ error: "Order not found." });
        return;
      }
      const session = await resolveSessionFromRequest(req, "customer");
      const isOwner = Boolean(session) && (order.userId === session.subjectId || order.customerEmail.toLowerCase() === session.email.toLowerCase());
      const providedEmail = String(req.query.email || req.headers["x-order-email"] || "").trim().toLowerCase();
      const emailMatches = Boolean(providedEmail) && safeEqualString(providedEmail, order.customerEmail.trim().toLowerCase());
      if (!isOwner && !emailMatches) {
        res.status(403).json({
          error: "Sign in as the order owner or provide matching customer email to access this receipt."
        });
        return;
      }
      const settings = await storeSettingsRepository.get();
      const format = String(req.query.format || "json").toLowerCase();
      if (format === "html") {
        const html = renderVirtualReceiptHtml(
          {
            ...order,
            destination: `${order.shippingAddress.area}, ${order.shippingAddress.district}`
          },
          settings
        );
        const filename = getReceiptFilename(order.orderNumber);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline';");
        if (req.query.download !== "0") {
          res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        }
        res.send(html);
        return;
      }
      const baseUrl = getSafeBaseUrl2(req);
      res.json({
        receipt: {
          receiptId: `RCP-${order.orderNumber}`,
          orderNumber: order.orderNumber,
          trackingCode: order.trackingCode,
          issuedAt: order.createdAt,
          brandName: settings.brandName,
          storeEmail: settings.storeEmail,
          storePhone: settings.storePhone,
          storeAddress: settings.storeAddress,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          customerPhone: order.customerPhone,
          shippingAddress: order.shippingAddress,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          paymentReference: order.paymentReference || null,
          status: order.status,
          deliveryZone: order.deliveryZone,
          courierName: order.courierName,
          items: order.items.map((item) => ({
            ...item,
            image: normalizeAssetUrl(item.image, baseUrl)
          })),
          subtotal: order.subtotal,
          discountAmount: order.discountAmount,
          couponCode: order.couponCode,
          deliveryCharge: order.deliveryCharge,
          totalAmount: order.totalAmount,
          htmlDownloadUrl: `${baseUrl}/api/v1/mobile/orders/${encodeURIComponent(order.orderNumber)}/receipt?format=html`
        }
      });
    } catch (err) {
      next(err);
    }
  });
  app.post("/api/v1/mobile/devices/register", writeLimiter, async (req, res, next) => {
    try {
      const parsed = deviceRegisterSchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res.status(400).json({ error: "Provide a valid pushToken (min 12 chars) and platform." });
        return;
      }
      const session = await resolveSessionFromRequest(req, "customer");
      const now = (/* @__PURE__ */ new Date()).toISOString();
      await deviceTokenRepository.upsert({
        id: `dev-${crypto7.randomUUID().slice(0, 8)}`,
        pushToken: parsed.data.pushToken.trim(),
        platform: parsed.data.platform,
        deviceName: parsed.data.deviceName?.trim(),
        appVersion: parsed.data.appVersion?.trim(),
        userId: session?.subjectId || null,
        email: session?.email,
        createdAt: now,
        updatedAt: now
      });
      res.status(201).json({
        registered: true,
        platform: parsed.data.platform,
        linkedToCustomer: Boolean(session)
      });
    } catch (err) {
      next(err);
    }
  });
  app.delete("/api/v1/mobile/devices/:token", writeLimiter, async (req, res, next) => {
    try {
      const token = String(req.params.token || "").trim();
      const removed = await deviceTokenRepository.deleteByPushToken(token);
      res.json({ removed });
    } catch (err) {
      next(err);
    }
  });
  const handleAdminMobileSummary = async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl2(req);
      const [settings, apiKeys, devices, totalDevices] = await Promise.all([
        storeSettingsRepository.get(),
        mobileApiKeyRepository.findAll(),
        deviceTokenRepository.findRecent(40),
        deviceTokenRepository.count()
      ]);
      const mobileCfg = getEffectiveMobileConfig(settings);
      const integrations = db.getIntegrationStatus();
      res.json({
        apiBaseUrl: baseUrl,
        openApiUrl: `${baseUrl}/api/v1/mobile/openapi.json`,
        configEndpointUrl: `${baseUrl}/api/v1/mobile/config`,
        authProvider: integrations.authProvider,
        cloudinaryConfigured: integrations.cloudinaryConfigured,
        envApiKeyConfigured: Boolean(getServerConfig().mobile.apiKey),
        allowedOriginsConfigured: Boolean(getServerConfig().mobile.allowedOrigins),
        mobileConfig: mobileCfg,
        apiKeys: apiKeys.map(toPublicMobileKey),
        devices: devices.map((d) => ({
          id: d.id,
          platform: d.platform,
          deviceName: d.deviceName || "Mobile Device",
          appVersion: d.appVersion || "\u2014",
          email: d.email || "Guest",
          tokenPreview: `${d.pushToken.slice(0, 8)}...${d.pushToken.slice(-4)}`,
          updatedAt: d.updatedAt
        })),
        totalDevices
      });
    } catch (err) {
      next(err);
    }
  };
  const handleCreateMobileKey = async (req, res, next) => {
    try {
      const admin = req.adminUser;
      const parsed = createKeySchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res.status(400).json({ error: "Provide a client name (2-80 chars) and target platform." });
        return;
      }
      const activeCount = await mobileApiKeyRepository.countActive();
      if (activeCount >= MAX_MOBILE_KEYS) {
        res.status(400).json({ error: "Maximum active mobile API keys reached. Revoke unused keys first." });
        return;
      }
      const generated = generateMobileApiKey();
      const record = {
        id: `mkey-${crypto7.randomUUID().slice(0, 8)}`,
        name: parsed.data.name.trim(),
        platform: parsed.data.platform,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        active: true,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        createdBy: admin.email
      };
      await mobileApiKeyRepository.create(record);
      await logAdminAction(admin.email, admin.role, "MOBILE_API_KEY_CREATED", `${record.name} (${record.platform})`);
      res.status(201).json({
        apiKey: generated.rawKey,
        key: toPublicMobileKey(record)
      });
    } catch (err) {
      next(err);
    }
  };
  const handleRevokeMobileKey = async (req, res, next) => {
    try {
      const admin = req.adminUser;
      const key = await mobileApiKeyRepository.revokeById(String(req.params.id || ""));
      if (!key) {
        res.status(404).json({ error: "Mobile API key not found." });
        return;
      }
      await logAdminAction(
        admin.email,
        admin.role,
        "MOBILE_API_KEY_REVOKED",
        `${key.name} (${key.keyPrefix}...)`
      );
      res.json({ ok: true, key: toPublicMobileKey(key) });
    } catch (err) {
      next(err);
    }
  };
  app.get("/api/v1/admin/mobile/summary", requireAdmin2("analytics:read"), handleAdminMobileSummary);
  app.post("/api/v1/admin/mobile/keys", requireAdmin2("settings:write"), handleCreateMobileKey);
  app.delete("/api/v1/admin/mobile/keys/:id", requireAdmin2("settings:write"), handleRevokeMobileKey);
  app.get("/api/admin/mobile/summary", requireAdmin2("analytics:read"), handleAdminMobileSummary);
  app.post("/api/admin/mobile/keys", requireAdmin2("settings:write"), handleCreateMobileKey);
  app.delete("/api/admin/mobile/keys/:id", requireAdmin2("settings:write"), handleRevokeMobileKey);
  app.get("/api/v1/openapi.json", async (req, res, next) => {
    try {
      const settings = await storeSettingsRepository.get();
      res.json(buildMobileOpenApiSpec(getSafeBaseUrl2(req), settings.brandName));
    } catch (err) {
      next(err);
    }
  });
  void auditLogRepository;
}

// server/routes/seoRoutes.ts
import fs3 from "fs";
import path3 from "path";
var UPLOADS_DIR = path3.resolve(process.cwd(), "data", "uploads");
function registerSeoAndStaticRoutes(app) {
  app.get("/favicon.ico", (_req, res) => {
    const crestPath = path3.resolve(process.cwd(), "public", "assets", "aistudio", "brelvano-crest.png");
    if (fs3.existsSync(crestPath)) {
      res.type("image/png").sendFile(crestPath);
      return;
    }
    res.status(204).end();
  });
  app.get("/robots.txt", (req, res) => {
    const baseUrl = getSafeBaseUrl(req);
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.type("text/plain").send(
      [
        "User-agent: *",
        "Allow: /",
        "Disallow: /admin",
        "Disallow: /account",
        "Disallow: /checkout",
        "Disallow: /api/",
        `Sitemap: ${baseUrl}/sitemap.xml`,
        ""
      ].join("\n")
    );
  });
  app.get("/sitemap.xml", async (req, res) => {
    const baseUrl = getSafeBaseUrl(req);
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    let activeCategories = [];
    let activeProducts = [];
    try {
      await db.ensureInitialized();
      if (resolveActiveStorageMode() !== "unavailable") {
        const [cats, prods] = await Promise.all([
          categoryRepository.findAll({ activeOnly: true }),
          productRepository.findAll({ activeOnly: true })
        ]);
        activeCategories = cats;
        activeProducts = prods;
      }
    } catch {
    }
    const urls = [
      { loc: `${baseUrl}/`, lastmod: today, changefreq: "daily", priority: "1.0" },
      { loc: `${baseUrl}/shop`, lastmod: today, changefreq: "daily", priority: "0.9" },
      { loc: `${baseUrl}/track-order`, lastmod: today, changefreq: "monthly", priority: "0.5" },
      ...activeCategories.map((c) => ({
        loc: `${baseUrl}/category/${encodeURIComponent(c.slug)}`,
        lastmod: today,
        changefreq: "weekly",
        priority: "0.85"
      })),
      ...activeProducts.map((p) => ({
        loc: `${baseUrl}/product/${encodeURIComponent(p.slug)}`,
        lastmod: (p.updatedAt || p.createdAt || today).slice(0, 10),
        changefreq: "weekly",
        priority: "0.8"
      }))
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(
      (u) => `  <url><loc>${escapeXmlText(u.loc)}</loc><lastmod>${escapeXmlText(u.lastmod)}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
    ).join("\n")}
</urlset>`;
    res.setHeader("Cache-Control", "public, max-age=1800");
    res.type("application/xml").send(xml);
  });
  app.get("/uploads/:filename", (req, res) => {
    const filename = String(req.params.filename || "");
    const match = /^img-[a-f0-9-]+\.(png|jpg|webp|gif)$/.exec(filename);
    if (!match) {
      res.status(404).json({ error: "Image not found." });
      return;
    }
    const resolved = path3.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path3.sep) || !fs3.existsSync(resolved)) {
      res.status(404).json({ error: "Image not found." });
      return;
    }
    const ext = match[1];
    res.setHeader("Content-Type", UPLOAD_MIME_BY_EXT[ext] || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.sendFile(resolved);
  });
}

// server/routes/v1Router.ts
import express, { Router } from "express";

// server/controllers/adminController.ts
import { z as z4 } from "zod";

// server/services/adminOpsService.ts
import crypto8 from "crypto";
import fs4 from "fs";
import path4 from "path";

// server/validators/index.ts
import { z as z3 } from "zod";
var addressSchema = z3.object({
  fullName: z3.string().min(2).max(120),
  phone: z3.string().min(6).max(30),
  email: z3.string().email().max(150),
  district: z3.string().min(2).max(80),
  area: z3.string().min(2).max(120),
  streetAddress: z3.string().min(4).max(250),
  postalCode: z3.string().max(20).optional()
});
var trackVisitSchema = z3.object({
  sessionId: z3.string().min(4).max(120),
  visitorId: z3.string().min(4).max(120),
  utmSource: z3.string().max(120).optional(),
  utmMedium: z3.string().max(120).optional(),
  utmCampaign: z3.string().max(120).optional(),
  referrer: z3.string().max(500).optional(),
  landingPage: z3.string().max(300).default("/")
});
var trackEventSchema = z3.object({
  sessionId: z3.string().min(4).max(120),
  visitorId: z3.string().min(4).max(120),
  type: z3.enum([
    "page_view",
    "product_view",
    "color_select",
    "size_select",
    "wishlist_add",
    "wishlist_remove",
    "add_to_cart",
    "remove_from_cart",
    "checkout_start",
    "purchase"
  ]),
  productId: z3.string().max(80).optional(),
  categoryId: z3.string().max(80).optional(),
  variantId: z3.string().max(80).optional(),
  color: z3.string().max(80).optional(),
  size: z3.string().max(40).optional(),
  quantity: z3.number().int().min(1).max(99).optional(),
  value: z3.number().min(0).max(1e7).optional(),
  firstTouchSource: z3.string().max(60).optional(),
  lastTouchSource: z3.string().max(60).optional(),
  utmCampaign: z3.string().max(120).optional(),
  cartItems: z3.array(
    z3.object({
      productId: z3.string(),
      productName: z3.string(),
      variantId: z3.string(),
      color: z3.string(),
      size: z3.string(),
      quantity: z3.number().int().min(1),
      unitPrice: z3.number().min(0)
    })
  ).optional()
});
var registerSchema = z3.object({
  name: z3.string().min(2).max(100),
  email: z3.string().email().max(150),
  phone: z3.string().min(6).max(30),
  password: z3.string().min(6).max(120)
});
var loginSchema = z3.object({
  email: z3.string().email().max(150),
  password: z3.string().min(1).max(120)
});
var resetPasswordSchema = z3.object({
  email: z3.string().email().max(150),
  token: z3.string().min(32).max(128),
  newPassword: z3.string().min(6).max(120)
});
var changePasswordSchema = z3.object({
  currentPassword: z3.string().min(1).max(120),
  newPassword: z3.string().min(6).max(120)
});
var cartSyncSchema = z3.object({
  sessionId: z3.string().min(4).max(120),
  email: z3.string().email().max(150).optional(),
  items: z3.array(
    z3.object({
      productId: z3.string().min(1).max(80),
      productName: z3.string().min(1).max(160),
      variantId: z3.string().min(1).max(80),
      color: z3.string().min(1).max(60),
      size: z3.string().min(1).max(40),
      quantity: z3.number().int().min(1).max(99),
      unitPrice: z3.number().min(0).max(1e7),
      itemType: z3.enum(["product", "combo"]).optional(),
      comboId: z3.string().max(80).optional()
    })
  ).max(50)
});
var createOrderSchema = z3.object({
  shippingAddress: addressSchema,
  billingAddress: addressSchema.optional(),
  items: z3.array(
    z3.object({
      productId: z3.string(),
      variantId: z3.string(),
      quantity: z3.number().int().min(1).max(20)
    })
  ).default([]),
  comboItems: z3.array(
    z3.object({
      comboId: z3.string().min(1).max(80),
      quantity: z3.number().int().min(1).max(20)
    })
  ).optional().default([]),
  couponCode: z3.string().max(40).optional().nullable(),
  paymentMethod: z3.enum(["Cash on Delivery", "bKash", "Nagad", "Card"]),
  paymentReference: z3.string().max(120).optional(),
  customerNote: z3.string().max(500).optional(),
  sessionId: z3.string().max(120).optional(),
  visitorId: z3.string().max(120).optional(),
  firstTouchSource: z3.string().max(60).optional(),
  lastTouchSource: z3.string().max(60).optional(),
  utmCampaign: z3.string().max(120).optional(),
  idempotencyKey: z3.string().min(8).max(80).optional()
}).refine((data) => (data.items?.length || 0) + (data.comboItems?.length || 0) >= 1, {
  message: "At least one product or combo item is required."
});
var reviewSchema2 = z3.object({
  customerName: z3.string().min(2).max(80),
  customerEmail: z3.string().email().max(150).optional(),
  rating: z3.number().int().min(1).max(5),
  title: z3.string().min(2).max(120),
  comment: z3.string().min(6).max(1e3),
  orderNumber: z3.string().max(40).optional(),
  confirmToken: z3.string().max(160).optional()
});
var confirmDeliverySchema = z3.object({
  confirmToken: z3.string().min(16).max(200).optional()
});
var verifyPaymentSchema = z3.object({
  action: z3.enum(["verify", "reject"]),
  note: z3.string().max(300).optional(),
  verifiedReference: z3.string().max(120).optional()
});
var couponUpsertSchema = z3.object({
  code: z3.string().trim().min(3).max(32),
  type: z3.enum(["percentage", "fixed"]),
  value: z3.number().positive(),
  minOrderAmount: z3.number().min(0).default(0),
  maxDiscount: z3.number().min(0).optional().nullable(),
  usageLimit: z3.number().int().min(0).default(100),
  perCustomerLimit: z3.number().int().min(0).optional().default(0),
  active: z3.boolean().optional().default(true),
  expiresAt: z3.string().min(4).max(60)
});
var claimAdminSchema = z3.object({
  email: z3.string().email().max(150),
  password: z3.string().min(8).max(120),
  name: z3.string().min(2).max(100).optional()
});
var variantSchema = z3.object({
  id: z3.string().optional(),
  color: z3.string().min(1).max(60),
  colorHex: z3.string().regex(/^#[0-9A-Fa-f]{3,8}$/),
  size: z3.string().min(1).max(30),
  sku: z3.string().min(2).max(60),
  stock: z3.number().int().min(0).max(1e5),
  priceAdjustment: z3.number().min(-1e5).max(1e5).default(0),
  image: z3.string().optional(),
  available: z3.boolean().default(true)
});
var productUpsertSchema = z3.object({
  name: z3.string().min(2).max(160),
  slug: z3.string().min(2).max(180).optional(),
  sku: z3.string().min(2).max(60),
  brand: z3.string().max(100).default("Brelvano"),
  categoryId: z3.string().min(2),
  subcategory: z3.string().max(80).default("General"),
  description: z3.string().min(4).max(3e3),
  regularPrice: z3.number().min(1),
  discountedPrice: z3.number().min(1),
  images: z3.array(z3.string()).default([]),
  variants: z3.array(variantSchema).min(1),
  specifications: z3.record(z3.string(), z3.string()).default({}),
  sizeSelectionEnabled: z3.boolean().default(true),
  status: z3.enum(["Active", "Draft", "Archived"]).default("Active"),
  featured: z3.boolean().default(false),
  newArrival: z3.boolean().default(false),
  bestSeller: z3.boolean().default(false),
  trending: z3.boolean().default(false),
  specialOffer: z3.boolean().default(false)
});
var adminTeamMemberSchema = z3.object({
  name: z3.string().min(2).max(100),
  email: z3.string().email().max(150),
  role: z3.enum([
    "Super Admin",
    "Admin",
    "Product Manager",
    "Order Manager",
    "Marketing Manager",
    "Customer Support"
  ]),
  password: z3.string().min(8).max(120)
});
var contactInfoSchema = z3.object({
  businessName: z3.string().trim().min(2).max(100),
  phone: z3.string().trim().min(5).max(40),
  whatsappNumber: z3.string().trim().max(40).default(""),
  email: z3.string().trim().email().max(150),
  address: z3.string().trim().min(4).max(300),
  facebookUrl: z3.string().trim().max(300).default(""),
  instagramUrl: z3.string().trim().max(300).default(""),
  tiktokUrl: z3.string().trim().max(300).optional().default(""),
  youtubeUrl: z3.string().trim().max(300).optional().default(""),
  otherSocialLinks: z3.array(
    z3.object({
      platform: z3.string().trim().min(1).max(40),
      label: z3.string().trim().max(60).optional(),
      url: z3.string().trim().min(1).max(300)
    })
  ).max(8).optional().default([]),
  customerSupportInfo: z3.string().trim().max(500).default(""),
  openingHours: z3.string().trim().min(2).max(160)
});
var announcementUpdateSchema = z3.object({
  enabled: z3.boolean(),
  text: z3.string().trim().max(300).default(""),
  promoMessage: z3.string().trim().max(240).optional().default(""),
  promoCode: z3.string().trim().max(40).optional().default(""),
  insideDhakaCharge: z3.number().min(0).max(1e5).optional(),
  outsideDhakaCharge: z3.number().min(0).max(1e5).optional(),
  freeShippingThreshold: z3.number().min(0).max(1e6).optional(),
  backgroundColor: z3.string().trim().regex(/^#[0-9A-Fa-f]{3,6}$/).default("#141414"),
  textColor: z3.string().trim().regex(/^#[0-9A-Fa-f]{3,6}$/).default("#C5A059"),
  startsAt: z3.string().max(60).optional().nullable(),
  endsAt: z3.string().max(60).optional().nullable(),
  status: z3.enum(["draft", "published"]).default("published"),
  publishNewVersion: z3.boolean().optional().default(false)
});
var popupUpsertSchema = z3.object({
  name: z3.string().trim().min(2).max(140),
  title: z3.string().trim().min(2).max(160),
  description: z3.string().trim().max(1e3).default(""),
  offerText: z3.string().trim().max(160).optional().default(""),
  couponCode: z3.string().trim().max(40).optional().default(""),
  bannerImage: z3.string().trim().max(500).optional().default(""),
  ctaText: z3.string().trim().min(1).max(60).default("Shop Collection"),
  ctaUrl: z3.string().trim().min(1).max(500).default("/shop"),
  delaySeconds: z3.number().min(0).max(60).default(2),
  frequency: z3.enum(["once_per_session", "once_per_visitor", "every_24h", "always"]).default("once_per_session"),
  deviceTarget: z3.enum(["both", "desktop", "mobile"]).default("both"),
  startsAt: z3.string().max(60).optional().nullable(),
  endsAt: z3.string().max(60).optional().nullable(),
  status: z3.enum(["draft", "published"]).default("draft")
});
var ORDER_STATUS_VALUES = [
  "New",
  "Pending",
  "Confirmed",
  "Processing",
  "Packed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
  "Returned",
  "Refunded"
];
var orderAdminUpdateSchema = z3.object({
  status: z3.enum([
    "New",
    "Pending",
    "Confirmed",
    "Processing",
    "Packed",
    "Shipped",
    "Out for Delivery",
    "Delivered",
    "Cancelled",
    "Returned",
    "Refunded"
  ]),
  courierName: z3.string().max(80).optional(),
  trackingCode: z3.string().max(80).optional(),
  trackingUrl: z3.string().max(500).optional(),
  estimatedDeliveryDate: z3.string().max(60).optional().nullable(),
  internalNote: z3.string().max(1e3).optional(),
  note: z3.string().max(400).optional()
});
var comboUpsertSchema = z3.object({
  name: z3.string().trim().min(2).max(160),
  slug: z3.string().trim().min(2).max(180).optional(),
  description: z3.string().trim().max(3e3).default(""),
  image: z3.string().trim().max(500).optional().default(""),
  items: z3.array(
    z3.object({
      productId: z3.string().min(1).max(80),
      variantId: z3.string().min(1).max(80),
      quantity: z3.number().int().min(1).max(50)
    })
  ).min(1).max(25),
  discountedPrice: z3.number().min(0).max(1e7),
  active: z3.boolean().optional().default(true),
  featured: z3.boolean().optional().default(false),
  startsAt: z3.string().max(60).optional().nullable(),
  endsAt: z3.string().max(60).optional().nullable()
});
var wholesalerUpsertSchema = z3.object({
  name: z3.string().trim().min(2).max(120),
  companyName: z3.string().trim().max(160).optional(),
  contactPerson: z3.string().trim().max(100).optional(),
  phone: z3.string().trim().min(6).max(30),
  whatsappNumber: z3.string().trim().max(30).optional().default(""),
  email: z3.string().trim().max(150).optional().default(""),
  facebookUrl: z3.string().trim().max(300).optional().default(""),
  address: z3.string().trim().max(300).optional().default("Dhaka, Bangladesh"),
  paymentTerms: z3.string().trim().max(120).optional(),
  notes: z3.string().trim().max(1e3).optional(),
  active: z3.boolean().optional().default(true)
});
var purchaseUpsertSchema = z3.object({
  wholesalerId: z3.string().min(2).max(80),
  invoiceNumber: z3.string().trim().max(80).optional(),
  purchaseDate: z3.string().max(60).optional(),
  expectedDeliveryDate: z3.string().max(60).optional(),
  status: z3.enum(["Draft", "Pending"]).optional(),
  additionalCost: z3.number().min(0).max(1e7).optional().default(0),
  paidAmount: z3.number().min(0).max(1e7).optional().default(0),
  paymentMethod: z3.enum(["Cash", "Bank Transfer", "bKash", "Nagad", "Cheque", "Other"]).optional(),
  paymentReference: z3.string().trim().max(120).optional(),
  invoiceAttachment: z3.string().trim().max(500).optional(),
  notes: z3.string().trim().max(1e3).optional(),
  items: z3.array(
    z3.object({
      productId: z3.string().min(1).max(80),
      variantId: z3.string().min(1).max(80),
      orderedQuantity: z3.number().int().min(1).max(1e5),
      unitCost: z3.number().min(0).max(1e7),
      note: z3.string().trim().max(240).optional()
    })
  ).min(1).max(100)
});
var purchasePatchSchema = z3.object({
  status: z3.enum(["Draft", "Pending", "Cancelled"]).optional(),
  additionalCost: z3.number().min(0).max(1e7).optional(),
  invoiceNumber: z3.string().trim().max(80).optional(),
  invoiceAttachment: z3.string().trim().max(500).optional(),
  notes: z3.string().trim().max(1e3).optional(),
  items: z3.array(
    z3.object({
      productId: z3.string().min(1).max(80),
      variantId: z3.string().min(1).max(80),
      orderedQuantity: z3.number().int().min(1).max(1e5),
      unitCost: z3.number().min(0).max(1e7),
      note: z3.string().trim().max(240).optional()
    })
  ).min(1).max(100).optional()
});
var receivePurchaseSchema = z3.object({
  items: z3.array(
    z3.object({
      variantId: z3.string().min(1).max(80),
      quantity: z3.number().int().min(0).max(1e5)
    })
  ).optional(),
  note: z3.string().trim().max(300).optional()
});
var supplierPaymentSchema2 = z3.object({
  purchaseId: z3.string().max(80).optional(),
  amount: z3.number().positive().max(1e8),
  paymentMethod: z3.enum(["Cash", "Bank Transfer", "bKash", "Nagad", "Cheque", "Other"]),
  reference: z3.string().trim().max(120).optional(),
  note: z3.string().trim().max(300).optional(),
  paymentDate: z3.string().max(60).optional()
});
var inventoryMovementSchema = z3.object({
  productId: z3.string().min(1).max(80),
  variantId: z3.string().min(1).max(80),
  transactionType: z3.enum(["Stock Adjustment", "Damaged Stock", "Supplier Return"]),
  quantity: z3.number().int().min(1).max(1e5),
  direction: z3.enum(["add", "deduct"]).optional(),
  wholesalerId: z3.string().max(80).optional(),
  reason: z3.string().trim().max(200).optional(),
  notes: z3.string().trim().max(400).optional()
});
var ALLOWED_REPORT_TYPES = /* @__PURE__ */ new Set([
  "sales",
  "revenue",
  "orders",
  "customers",
  "products",
  "traffic",
  "campaigns",
  "conversion",
  "color-analytics",
  "size-analytics",
  "inventory"
]);

// server/services/adminOpsService.ts
var UPLOADS_DIR2 = path4.resolve(process.cwd(), "data", "uploads");
var MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
var adminOpsService = {
  // Public Tracking Ingestion
  async recordVisit(data) {
    const classified = classifyTrafficSource(data.utmSource, data.utmMedium, data.referrer);
    await analyticsRepository.recordTraffic({
      id: `trf-${crypto8.randomUUID().slice(0, 10)}`,
      sessionId: data.sessionId,
      visitorId: data.visitorId,
      source: classified.source,
      channelType: classified.channelType,
      utmSource: data.utmSource || void 0,
      utmMedium: data.utmMedium || void 0,
      utmCampaign: data.utmCampaign || void 0,
      referrer: data.referrer || void 0,
      landingPage: data.landingPage || "/",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { recorded: true, source: classified.source, channelType: classified.channelType };
  },
  async recordBehaviorEvent(d, customerSession) {
    const firstTouch = d.firstTouchSource || "Direct Traffic";
    const lastTouch = d.lastTouchSource || firstTouch;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    await analyticsRepository.recordEvent({
      id: `ev-${crypto8.randomUUID().slice(0, 10)}`,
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
      timestamp: now
    });
    if (d.cartItems) {
      const existingCart = await cartRepository.findBySessionId(d.sessionId);
      if (existingCart || d.cartItems.length > 0) {
        await cartRepository.upsert({
          sessionId: d.sessionId,
          email: customerSession?.email || existingCart?.email,
          items: d.cartItems,
          updatedAt: now,
          converted: existingCart?.converted || false
        });
      }
    }
    return { recorded: true };
  },
  // Coupons & Newsletter (Public)
  async validateCoupon(code, subtotal, customer) {
    const coupon = await couponRepository.findByCode(code);
    let customerUsageCount;
    if (coupon?.perCustomerLimit && coupon.perCustomerLimit > 0 && (customer?.email || customer?.userId)) {
      customerUsageCount = await orderRepository.countCouponUsageByCustomer(
        coupon.code,
        customer.email || "",
        customer.userId || null
      );
    }
    const result = applyCouponDiscount(subtotal, coupon || void 0, (/* @__PURE__ */ new Date()).toISOString(), customerUsageCount);
    if (!result.valid) {
      throw new HttpError(400, result.reason || "Invalid coupon.");
    }
    return { valid: true, code: coupon.code, discount: result.discount };
  },
  async subscribeNewsletter(rawEmail, source) {
    const email = rawEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, "Please enter a valid email address.");
    }
    await newsletterRepository.subscribeIfNew({
      id: `sub-${crypto8.randomUUID().slice(0, 8)}`,
      email,
      subscribedAt: (/* @__PURE__ */ new Date()).toISOString(),
      source: String(source || "Homepage").slice(0, 40)
    });
    return { ok: true, message: "Welcome to the Brelvano Private List." };
  },
  // Admin Analytics
  async getOverviewAnalytics(period, from, to) {
    const win = resolveDateWindow(period, Date.now(), from, to);
    const [trafficEvents, analyticsEvents, orders, userCount] = await Promise.all([
      analyticsRepository.findTrafficEvents(),
      analyticsRepository.findAnalyticsEvents(),
      orderRepository.findAll(),
      userRepository.count()
    ]);
    const metrics = computeOverviewMetrics(trafficEvents, analyticsEvents, orders, userCount, win);
    return {
      metrics,
      recentOrders: orders.slice(0, 8),
      integrations: db.getIntegrationStatus()
    };
  },
  async getTrafficAnalytics(period, attribution, from, to) {
    const win = resolveDateWindow(period, Date.now(), from, to);
    const [trafficEvents, analyticsEvents, orders, settings] = await Promise.all([
      analyticsRepository.findTrafficEvents(new Date(win.fromMs).toISOString(), new Date(win.toMs).toISOString()),
      analyticsRepository.findAnalyticsEvents(new Date(win.fromMs).toISOString(), new Date(win.toMs).toISOString()),
      orderRepository.findAll(),
      storeSettingsRepository.get()
    ]);
    const inWin = (iso) => {
      const ms = new Date(iso).getTime();
      return ms >= win.fromMs && ms <= win.toMs;
    };
    const report = computeTrafficAnalytics(
      trafficEvents.filter((t) => inWin(t.timestamp)),
      analyticsEvents.filter((e) => inWin(e.timestamp)),
      orders.filter((o) => inWin(o.createdAt)),
      attribution
    );
    return {
      ...report,
      attribution,
      integrations: db.getIntegrationStatus(),
      analyticsConfig: settings.analyticsConfig
    };
  },
  async getBehaviorAnalytics(params) {
    const win = resolveDateWindow(params.period, Date.now(), params.from, params.to);
    const inWin = (iso) => {
      const ms = new Date(iso).getTime();
      return ms >= win.fromMs && ms <= win.toMs;
    };
    const [allProducts, categories, rawEvents, rawOrders, users] = await Promise.all([
      productRepository.findAll(),
      categoryRepository.findAll(),
      analyticsRepository.findAnalyticsEvents(),
      orderRepository.findAll(),
      userRepository.findAll()
    ]);
    let products = allProducts;
    if (params.categoryId !== "all") {
      products = products.filter((p) => p.categoryId === params.categoryId);
    }
    let events = rawEvents.filter((e) => inWin(e.timestamp));
    let orders = rawOrders.filter((o) => inWin(o.createdAt));
    if (params.source !== "all") {
      events = events.filter((e) => e.lastTouchSource === params.source || e.firstTouchSource === params.source);
      orders = orders.filter((o) => o.lastTouchSource === params.source || o.firstTouchSource === params.source);
    }
    if (params.segment !== "all") {
      const segUserIds = new Set(users.filter((u) => u.group === params.segment).map((u) => u.id));
      events = events.filter((e) => e.userId ? segUserIds.has(e.userId) : params.segment === "Guest");
      orders = orders.filter((o) => o.userId ? segUserIds.has(o.userId) : params.segment === "Guest");
    }
    return { behavior: computeCustomerBehavior(products, categories, events, orders) };
  },
  async getVariantAnalytics(params) {
    const win = resolveDateWindow(params.period, Date.now(), params.from, params.to);
    const [products, rawEvents, rawOrders] = await Promise.all([
      productRepository.findAll(),
      analyticsRepository.findAnalyticsEvents(),
      orderRepository.findAll()
    ]);
    const product = (params.productId ? products.find((p) => p.id === params.productId) : null) || products[0];
    if (!product) {
      return { product: null, analytics: null, products: [] };
    }
    const inWin = (iso) => {
      const ms = new Date(iso).getTime();
      return ms >= win.fromMs && ms <= win.toMs;
    };
    const analytics = computeVariantAnalytics(
      product,
      rawEvents.filter((e) => inWin(e.timestamp)),
      rawOrders.filter((o) => inWin(o.createdAt))
    );
    return {
      product: { id: product.id, name: product.name, sku: product.sku },
      products: products.map((p) => ({ id: p.id, name: p.name, sku: p.sku })),
      analytics
    };
  },
  // Admin Customers
  async listAdminCustomers() {
    const [users, orders] = await Promise.all([
      userRepository.findAll(),
      orderRepository.findAll()
    ]);
    const customers = users.map((u) => {
      const custOrders = orders.filter(
        (o) => o.userId === u.id || o.customerEmail.toLowerCase() === u.email.toLowerCase()
      );
      const totalSpent = custOrders.filter((o) => o.status !== "Cancelled" && o.status !== "Refunded" && o.status !== "Returned").reduce((s, o) => s + o.totalAmount, 0);
      return {
        ...toPublicCustomer(u),
        orderCount: custOrders.length,
        totalSpent,
        orders: custOrders.map((o) => ({
          orderNumber: o.orderNumber,
          status: o.status,
          totalAmount: o.totalAmount,
          createdAt: o.createdAt
        }))
      };
    });
    return { customers };
  },
  async updateAdminCustomer(id, body, admin) {
    const user = await userRepository.findById(id);
    if (!user) throw new HttpError(404, "Customer not found.");
    const patch = {};
    if (body.status === "Active" || body.status === "Suspended") {
      patch.status = body.status;
      if (body.status === "Suspended") {
        await revokePersistedSessionsForSubject(user.id, "customer");
      }
    }
    if (body.group === "Standard" || body.group === "VIP" || body.group === "Wholesale") {
      patch.group = body.group;
    }
    const updated = await userRepository.updateById(id, patch) || user;
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "CUSTOMER_UPDATED",
      target: `${updated.email} (${updated.group}/${updated.status})`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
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
      notificationRepository.findRecent({ limit: 50 })
    ]);
    return { coupons, campaigns, subscribers, abandonedCarts, notifications };
  },
  async createCoupon(body, admin) {
    const code = String(body.code || "").trim().toUpperCase().slice(0, 32);
    const type = body.type === "fixed" ? "fixed" : "percentage";
    const value = Number(body.value || 0);
    if (code.length < 3 || !/^[A-Z0-9_-]+$/.test(code) || !Number.isFinite(value) || value <= 0 || type === "percentage" && value > 100) {
      throw new HttpError(
        400,
        "Provide a valid alphanumeric coupon code (3-32 chars) and positive value (<=100% for percentage)."
      );
    }
    const existing = await couponRepository.findByCode(code);
    if (existing) {
      throw new HttpError(409, `Coupon code "${code}" already exists.`, "DUPLICATE_COUPON");
    }
    const expiresAt = parseSafeIsoDate(body.expiresAt, "2027-12-31T23:59:59.000Z");
    if (!expiresAt) throw new HttpError(400, "Invalid coupon expiration date.");
    const coupon = await couponRepository.create({
      id: `cpn-${crypto8.randomUUID().slice(0, 8)}`,
      code,
      type,
      value,
      minOrderAmount: Math.max(0, Number(body.minOrderAmount || 0)),
      maxDiscount: body.maxDiscount ? Math.max(0, Number(body.maxDiscount)) : void 0,
      usageLimit: Math.max(0, Math.floor(Number(body.usageLimit ?? 100))),
      perCustomerLimit: body.perCustomerLimit ? Math.max(0, Math.floor(Number(body.perCustomerLimit))) : 0,
      usedCount: 0,
      active: typeof body.active === "boolean" ? body.active : true,
      expiresAt
    });
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "COUPON_CREATED",
      target: coupon.code,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { coupon };
  },
  async updateCoupon(id, body, admin) {
    const existing = await couponRepository.findById(id);
    if (!existing) throw new HttpError(404, "Coupon not found.");
    const code = String(body.code ?? existing.code).trim().toUpperCase().slice(0, 32);
    const type = body.type === "fixed" || body.type === "percentage" ? body.type : existing.type;
    const value = body.value !== void 0 ? Number(body.value) : existing.value;
    if (code.length < 3 || !/^[A-Z0-9_-]+$/.test(code) || !Number.isFinite(value) || value <= 0 || type === "percentage" && value > 100) {
      throw new HttpError(
        400,
        "Provide a valid alphanumeric coupon code (3-32 chars) and positive value (<=100% for percentage)."
      );
    }
    if (code !== existing.code) {
      const collision = await couponRepository.findByCode(code);
      if (collision && collision.id !== existing.id) {
        throw new HttpError(409, `Coupon code "${code}" already exists.`, "DUPLICATE_COUPON");
      }
    }
    const expiresAt = body.expiresAt !== void 0 ? parseSafeIsoDate(body.expiresAt, "") : existing.expiresAt;
    if (!expiresAt) throw new HttpError(400, "Invalid coupon expiration date.");
    const minOrderAmount = body.minOrderAmount !== void 0 ? Math.max(0, Number(body.minOrderAmount)) : existing.minOrderAmount;
    if (!Number.isFinite(minOrderAmount)) {
      throw new HttpError(400, "Minimum order amount must be non-negative.");
    }
    const usageLimit = body.usageLimit !== void 0 ? Math.max(0, Math.floor(Number(body.usageLimit))) : existing.usageLimit;
    const perCustomerLimit = body.perCustomerLimit !== void 0 ? Math.max(0, Math.floor(Number(body.perCustomerLimit))) : existing.perCustomerLimit || 0;
    const maxDiscount = body.maxDiscount === null || body.maxDiscount === "" ? void 0 : body.maxDiscount !== void 0 ? Math.max(0, Number(body.maxDiscount)) : existing.maxDiscount;
    const updated = await couponRepository.updateById(id, {
      code,
      type,
      value,
      minOrderAmount,
      maxDiscount,
      usageLimit,
      perCustomerLimit,
      active: typeof body.active === "boolean" ? body.active : existing.active,
      expiresAt
    });
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "COUPON_UPDATED",
      target: updated.code,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { coupon: updated };
  },
  async toggleCoupon(id, active, admin) {
    const existing = await couponRepository.findById(id);
    if (!existing) throw new HttpError(404, "Coupon not found.");
    const updated = typeof active === "boolean" ? await couponRepository.updateById(id, { active }) || existing : existing;
    if (admin) {
      await auditLogRepository.record({
        id: `log-${crypto8.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "COUPON_TOGGLED",
        target: `${updated.code} -> ${updated.active ? "Active" : "Inactive"}`,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    return { coupon: updated };
  },
  async deleteCoupon(id, admin) {
    const existing = await couponRepository.findById(id);
    if (!existing) throw new HttpError(404, "Coupon not found.");
    const ok = await couponRepository.deleteById(id);
    if (!ok) throw new HttpError(404, "Coupon not found.");
    if (admin) {
      await auditLogRepository.record({
        id: `log-${crypto8.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "COUPON_DELETED",
        target: existing.code,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    return { ok: true };
  },
  async createCampaign(body, admin) {
    const name = String(body.name || "").trim().slice(0, 120);
    const headline = String(body.headline || "").trim().slice(0, 200);
    if (!name || !headline) {
      throw new HttpError(400, "Campaign name and headline are required.");
    }
    const endsAt = parseSafeIsoDate(body.endsAt, "2027-12-31T23:59:59.000Z");
    if (!endsAt) throw new HttpError(400, "Invalid campaign end date.");
    const allowedCampaignTypes = [
      "Flash Sale",
      "Discount Campaign",
      "Free Shipping",
      "Promo Banner"
    ];
    const campType = allowedCampaignTypes.includes(body.type) ? body.type : "Promo Banner";
    const campaign = await campaignRepository.create({
      id: `cmp-${crypto8.randomUUID().slice(0, 8)}`,
      name,
      type: campType,
      headline,
      subtitle: String(body.subtitle || "").slice(0, 240),
      badgeText: String(body.badgeText || "Campaign").slice(0, 40),
      utmCampaign: String(body.utmCampaign || name.toLowerCase().replace(/\s+/g, "_")).slice(0, 80),
      active: true,
      startsAt: (/* @__PURE__ */ new Date()).toISOString(),
      endsAt
    });
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "CAMPAIGN_CREATED",
      target: campaign.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { campaign };
  },
  async recoverAbandonedCart(sessionId) {
    const cart = await cartRepository.findBySessionId(sessionId);
    if (!cart) throw new HttpError(404, "Cart session not found.");
    await notificationRepository.record({
      id: `ntf-${crypto8.randomUUID().slice(0, 8)}`,
      channel: "Email",
      category: "Abandoned Cart",
      recipient: cart.email || `session:${cart.sessionId}`,
      subject: "Your Brelvano selections are reserved",
      message: "Complete your Brelvano checkout with code BRELVANO10 for 10% off.",
      status: "Logged",
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { ok: true };
  },
  // Admin Reviews List
  async listAdminReviews() {
    const [reviews, products] = await Promise.all([
      reviewRepository.findAll(),
      productRepository.findAll()
    ]);
    const nameMap = new Map(products.map((p) => [p.id, p.name]));
    return {
      reviews: reviews.map((r) => ({
        ...r,
        productName: nameMap.get(r.productId) || "Unknown Product"
      }))
    };
  },
  // Admin Settings, Email Test, Upload
  async getAdminSettings() {
    const [settings, team, activityLogs, loginHistory, emailLogs] = await Promise.all([
      storeSettingsRepository.get(),
      adminUserRepository.findAll(),
      auditLogRepository.findRecent(60),
      loginHistoryRepository.findRecent(40),
      notificationRepository.findRecent({ channel: "Email", limit: 40 })
    ]);
    return {
      settings,
      integrations: db.getIntegrationStatus(),
      team: team.map(toPublicAdmin),
      activityLogs,
      loginHistory,
      emailLogs
    };
  },
  async updateAdminSettings(body, admin) {
    const current = await storeSettingsRepository.get();
    const s = structuredClone(current);
    if (typeof body.storeEmail === "string") s.storeEmail = body.storeEmail.trim();
    if (typeof body.storePhone === "string") s.storePhone = body.storePhone.trim();
    if (typeof body.storeAddress === "string") s.storeAddress = body.storeAddress.trim();
    if (typeof body.storeHours === "string") s.storeHours = body.storeHours.trim();
    if (typeof body.announcementBar === "string") s.announcementBar = body.announcementBar.trim();
    if (typeof body.insideDhakaCharge === "number" && body.insideDhakaCharge >= 0) {
      s.insideDhakaCharge = body.insideDhakaCharge;
    }
    if (typeof body.outsideDhakaCharge === "number" && body.outsideDhakaCharge >= 0) {
      s.outsideDhakaCharge = body.outsideDhakaCharge;
    }
    if (typeof body.freeShippingThreshold === "number" && body.freeShippingThreshold >= 0) {
      s.freeShippingThreshold = body.freeShippingThreshold;
    }
    if (typeof body.lowStockThreshold === "number" && body.lowStockThreshold >= 0) {
      s.lowStockThreshold = body.lowStockThreshold;
    }
    if (body.enabledPayments && typeof body.enabledPayments === "object") {
      const ep = body.enabledPayments;
      for (const k of Object.keys(s.enabledPayments)) {
        if (typeof ep[k] === "boolean") s.enabledPayments[k] = ep[k];
      }
    }
    if (body.analyticsConfig && typeof body.analyticsConfig === "object") {
      const ac = body.analyticsConfig;
      s.analyticsConfig = {
        ga4MeasurementId: String(ac.ga4MeasurementId || "").trim(),
        metaPixelId: String(ac.metaPixelId || "").trim(),
        tiktokPixelId: String(ac.tiktokPixelId || "").trim(),
        gscVerificationCode: String(ac.gscVerificationCode || "").trim()
      };
    }
    if (body.seoDefaults && typeof body.seoDefaults === "object") {
      const sd = body.seoDefaults;
      s.seoDefaults = {
        metaTitle: String(sd.metaTitle || s.seoDefaults.metaTitle).trim(),
        metaDescription: String(sd.metaDescription || s.seoDefaults.metaDescription).trim()
      };
    }
    if (body.mobileApp && typeof body.mobileApp === "object") {
      s.mobileApp = sanitizeMobileAppConfigPatch(
        body.mobileApp,
        getEffectiveMobileConfig(s)
      );
    }
    const saved = await storeSettingsRepository.save(s);
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "SETTINGS_UPDATED",
      target: "Store, Shipping, Mobile & Pixel Settings",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { settings: saved, integrations: db.getIntegrationStatus() };
  },
  async getAdminCategories() {
    const [categories, products] = await Promise.all([
      categoryRepository.findAll(),
      productRepository.findAll()
    ]);
    const countMap = /* @__PURE__ */ new Map();
    for (const prod of products) {
      countMap.set(prod.categoryId, (countMap.get(prod.categoryId) || 0) + 1);
    }
    return {
      categories: categories.map((cat) => ({
        ...cat,
        productCount: countMap.get(cat.id) || 0
      }))
    };
  },
  async getAdminContact() {
    const settings = await storeSettingsRepository.get();
    const contact = settings.contact || {
      businessName: settings.brandName || "Brelvano",
      phone: settings.storePhone || "",
      whatsappNumber: settings.storePhone || "",
      email: settings.storeEmail || "",
      address: settings.storeAddress || "",
      facebookUrl: "",
      instagramUrl: "",
      tiktokUrl: "",
      youtubeUrl: "",
      otherSocialLinks: [],
      customerSupportInfo: "",
      openingHours: settings.storeHours || ""
    };
    return { contact };
  },
  async updateAdminContact(payload, admin) {
    const cleanSocial = (raw, label = "Social URL") => {
      const trimmed = String(raw || "").trim();
      if (!trimmed) return "";
      const safe = sanitizeSafeActionUrl(trimmed);
      if (!safe) {
        throw new HttpError(400, `${label} must be a valid http(s) URL.`);
      }
      return safe;
    };
    const facebookUrl = cleanSocial(payload.facebookUrl, "Facebook URL");
    const instagramUrl = cleanSocial(payload.instagramUrl, "Instagram URL");
    const tiktokUrl = cleanSocial(payload.tiktokUrl, "TikTok URL");
    const youtubeUrl = cleanSocial(payload.youtubeUrl, "YouTube URL");
    const otherSocialLinks = (payload.otherSocialLinks || []).map((link) => {
      const safeUrl = sanitizeSafeActionUrl(link.url);
      if (!safeUrl) {
        throw new HttpError(400, `Social link URL for "${link.platform}" must use http(s).`);
      }
      return {
        platform: link.platform.trim(),
        label: link.label?.trim() || void 0,
        url: safeUrl
      };
    });
    const contact = {
      businessName: payload.businessName.trim(),
      phone: payload.phone.trim(),
      whatsappNumber: String(payload.whatsappNumber || "").trim(),
      email: payload.email.trim().toLowerCase(),
      address: payload.address.trim(),
      facebookUrl,
      instagramUrl,
      tiktokUrl,
      youtubeUrl,
      otherSocialLinks,
      customerSupportInfo: String(payload.customerSupportInfo || "").trim(),
      openingHours: payload.openingHours.trim()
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
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "CONTACT_UPDATED",
      target: `${contact.businessName} (${contact.phone})`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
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
      freeShippingThreshold: settings.freeShippingThreshold
    };
  },
  async updateAdminAnnouncement(payload, admin) {
    const current = await storeSettingsRepository.get();
    const next = structuredClone(current);
    const prevAnn = current.announcementConfig || buildDefaultAnnouncement(current);
    if (typeof payload.insideDhakaCharge === "number" && payload.insideDhakaCharge >= 0) {
      next.insideDhakaCharge = payload.insideDhakaCharge;
    }
    if (typeof payload.outsideDhakaCharge === "number" && payload.outsideDhakaCharge >= 0) {
      next.outsideDhakaCharge = payload.outsideDhakaCharge;
    }
    if (typeof payload.freeShippingThreshold === "number" && payload.freeShippingThreshold >= 0) {
      next.freeShippingThreshold = payload.freeShippingThreshold;
    }
    const startsAt = payload.startsAt ? parseSafeIsoDate(payload.startsAt, "") || null : null;
    const endsAt = payload.endsAt ? parseSafeIsoDate(payload.endsAt, "") || null : null;
    if (payload.startsAt && !startsAt) {
      throw new HttpError(400, "Invalid announcement start date.");
    }
    if (payload.endsAt && !endsAt) {
      throw new HttpError(400, "Invalid announcement end date.");
    }
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, "Announcement end date must be after start date.");
    }
    const bumpVersion = Boolean(
      payload.publishNewVersion || payload.status === "published" && prevAnn.status === "draft"
    );
    const nextVersion = bumpVersion ? (prevAnn.version || 1) + 1 : prevAnn.version || 1;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const announcement = {
      id: bumpVersion ? `ann-v${nextVersion}-${crypto8.randomUUID().slice(0, 4)}` : prevAnn.id || "ann-v1",
      version: nextVersion,
      enabled: payload.enabled,
      text: payload.text.trim(),
      promoMessage: String(payload.promoMessage || "").trim(),
      promoCode: String(payload.promoCode || "").trim().toUpperCase(),
      insideDhakaCharge: next.insideDhakaCharge,
      outsideDhakaCharge: next.outsideDhakaCharge,
      freeShippingThreshold: next.freeShippingThreshold,
      backgroundColor: sanitizeHexColor(payload.backgroundColor, "#141414"),
      textColor: sanitizeHexColor(payload.textColor, "#C5A059"),
      startsAt,
      endsAt,
      status: payload.status,
      publishedAt: payload.status === "published" ? now : prevAnn.publishedAt,
      updatedAt: now
    };
    next.announcementConfig = announcement;
    next.announcementBar = announcement.enabled && announcement.status === "published" ? announcement.text : "";
    const saved = await storeSettingsRepository.save(next);
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "ANNOUNCEMENT_UPDATED",
      target: `${announcement.status.toUpperCase()} v${announcement.version} (${announcement.enabled ? "Enabled" : "Disabled"})`,
      timestamp: now
    });
    return { announcement, settings: saved };
  },
  async listAdminPopups() {
    const [popups, settings] = await Promise.all([
      popupRepository.findAll(),
      storeSettingsRepository.get()
    ]);
    return {
      popups,
      popupGlobalEnabled: settings.popupGlobalEnabled !== false
    };
  },
  async setPopupGlobalEnabled(enabled, admin) {
    const current = await storeSettingsRepository.get();
    const next = structuredClone(current);
    next.popupGlobalEnabled = enabled;
    const saved = await storeSettingsRepository.save(next);
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "POPUP_GLOBAL_TOGGLED",
      target: enabled ? "Popups Enabled Globally" : "Popups Disabled Globally",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { popupGlobalEnabled: enabled, settings: saved };
  },
  async createPopup(payload, admin) {
    const safeCtaUrl = sanitizeSafeActionUrl(payload.ctaUrl);
    if (!safeCtaUrl) {
      throw new HttpError(400, "Popup CTA link must be an internal path (/...) or http(s) URL.");
    }
    const startsAt = payload.startsAt ? parseSafeIsoDate(payload.startsAt, "") || null : null;
    const endsAt = payload.endsAt ? parseSafeIsoDate(payload.endsAt, "") || null : null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, "Invalid popup start date.");
    if (payload.endsAt && !endsAt) throw new HttpError(400, "Invalid popup end date.");
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, "Popup end date must be after start date.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const popup = {
      id: `pop-${crypto8.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      title: payload.title.trim(),
      description: String(payload.description || "").trim(),
      offerText: String(payload.offerText || "").trim(),
      couponCode: String(payload.couponCode || "").trim().toUpperCase(),
      bannerImage: sanitizeImageUrl(String(payload.bannerImage || "")),
      ctaText: payload.ctaText.trim(),
      ctaUrl: safeCtaUrl,
      delaySeconds: Math.max(0, Math.min(60, Math.round(payload.delaySeconds ?? 2))),
      frequency: payload.frequency,
      deviceTarget: payload.deviceTarget,
      startsAt,
      endsAt,
      status: payload.status,
      createdAt: now,
      updatedAt: now
    };
    const created = await popupRepository.create(popup);
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "POPUP_CREATED",
      target: `${created.name} (${created.status})`,
      timestamp: now
    });
    return { popup: created };
  },
  async updatePopup(id, payload, admin) {
    const existing = await popupRepository.findById(id);
    if (!existing) throw new HttpError(404, "Popup campaign not found.");
    const safeCtaUrl = sanitizeSafeActionUrl(payload.ctaUrl);
    if (!safeCtaUrl) {
      throw new HttpError(400, "Popup CTA link must be an internal path (/...) or http(s) URL.");
    }
    const startsAt = payload.startsAt ? parseSafeIsoDate(payload.startsAt, "") || null : null;
    const endsAt = payload.endsAt ? parseSafeIsoDate(payload.endsAt, "") || null : null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, "Invalid popup start date.");
    if (payload.endsAt && !endsAt) throw new HttpError(400, "Invalid popup end date.");
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, "Popup end date must be after start date.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updated = await popupRepository.updateById(id, {
      name: payload.name.trim(),
      title: payload.title.trim(),
      description: String(payload.description || "").trim(),
      offerText: String(payload.offerText || "").trim(),
      couponCode: String(payload.couponCode || "").trim().toUpperCase(),
      bannerImage: sanitizeImageUrl(String(payload.bannerImage || "")),
      ctaText: payload.ctaText.trim(),
      ctaUrl: safeCtaUrl,
      delaySeconds: Math.max(0, Math.min(60, Math.round(payload.delaySeconds ?? 2))),
      frequency: payload.frequency,
      deviceTarget: payload.deviceTarget,
      startsAt,
      endsAt,
      status: payload.status,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "POPUP_UPDATED",
      target: `${updated.name} (${updated.status})`,
      timestamp: now
    });
    return { popup: updated };
  },
  async deletePopup(id, admin) {
    const existing = await popupRepository.findById(id);
    if (!existing) throw new HttpError(404, "Popup campaign not found.");
    const removed = await popupRepository.deleteById(id);
    if (!removed) throw new HttpError(404, "Popup campaign not found.");
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "POPUP_DELETED",
      target: existing.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { ok: true };
  },
  async sendTestEmail(recipient, admin, baseUrl) {
    const settings = await storeSettingsRepository.get();
    const result = await sendTestResendEmail(recipient, settings, baseUrl);
    await Promise.all([
      notificationRepository.record({
        id: `ntf-${crypto8.randomUUID().slice(0, 8)}`,
        channel: "Email",
        category: "Admin Alert",
        recipient: result.recipient,
        subject: result.subject,
        message: result.textBody,
        status: result.status,
        provider: "resend",
        messageId: result.messageId,
        error: result.error,
        createdAt: result.sentAt
      }),
      auditLogRepository.record({
        id: `log-${crypto8.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "RESEND_TEST_EMAIL",
        target: `${recipient} (${result.status})`,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      })
    ]);
    return { result };
  },
  async saveUploadedImage(rawDataUrl, admin, folder) {
    const b64Match = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      rawDataUrl.trim()
    );
    if (!b64Match) {
      throw new HttpError(
        400,
        "Unsupported image format. Please upload a PNG, JPG, WebP, or GIF file."
      );
    }
    const buffer = Buffer.from(b64Match[1].replace(/\s+/g, ""), "base64");
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      throw new HttpError(400, "Image must be smaller than 5 MB.");
    }
    const detected = detectImageType(buffer);
    if (!detected) {
      throw new HttpError(400, "File content is not a valid PNG, JPG, WebP, or GIF image.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const assetId = `med-${crypto8.randomUUID().slice(0, 8)}`;
    const cfg = getServerConfig();
    if (isCloudinaryConfigured()) {
      const uploaded = await uploadImageToCloudinary({
        buffer,
        mime: detected.mime,
        folder: folder || cfg.cloudinary.uploadFolder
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
        storageProvider: "cloudinary",
        uploadedBy: admin.email,
        createdAt: now
      });
      await auditLogRepository.record({
        id: `log-${crypto8.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "IMAGE_UPLOADED",
        target: `${uploaded.publicId} (Cloudinary)`,
        timestamp: now
      });
      return {
        id: assetId,
        url: uploaded.url,
        publicId: uploaded.publicId,
        mime: detected.mime,
        bytes: uploaded.bytes,
        storageProvider: "cloudinary"
      };
    }
    if (cfg.app.isProduction || cfg.app.isVercel) {
      throw new HttpError(
        503,
        "Cloudinary media storage is not configured on the server.",
        "CLOUDINARY_UNAVAILABLE"
      );
    }
    if (!fs4.existsSync(UPLOADS_DIR2)) {
      fs4.mkdirSync(UPLOADS_DIR2, { recursive: true, mode: 493 });
    }
    const filename = `img-${crypto8.randomUUID()}.${detected.ext}`;
    const dest = path4.resolve(UPLOADS_DIR2, filename);
    if (!dest.startsWith(UPLOADS_DIR2 + path4.sep)) {
      throw new HttpError(400, "Invalid upload destination.");
    }
    fs4.writeFileSync(dest, buffer, { mode: 420 });
    const localUrl = `/uploads/${filename}`;
    await mediaRepository.create({
      id: assetId,
      url: localUrl,
      secureUrl: localUrl,
      mime: detected.mime,
      bytes: buffer.length,
      format: detected.ext,
      folder: "local",
      storageProvider: "local",
      uploadedBy: admin.email,
      createdAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "IMAGE_UPLOADED",
      target: filename,
      timestamp: now
    });
    return {
      id: assetId,
      url: localUrl,
      mime: detected.mime,
      bytes: buffer.length,
      storageProvider: "local"
    };
  },
  async listMediaAssets() {
    const assets = await mediaRepository.findAll(100);
    return { assets };
  },
  async deleteUploadedImage(id, admin) {
    const asset = await mediaRepository.findById(id);
    if (!asset) {
      throw new HttpError(404, "Media asset not found.");
    }
    if (asset.storageProvider === "cloudinary" && asset.publicId) {
      await deleteCloudinaryImage(asset.publicId);
    } else if (asset.storageProvider === "local" && asset.url.startsWith("/uploads/")) {
      const filename = path4.basename(asset.url);
      const targetPath = path4.resolve(UPLOADS_DIR2, filename);
      if (targetPath.startsWith(UPLOADS_DIR2 + path4.sep) && fs4.existsSync(targetPath)) {
        try {
          fs4.unlinkSync(targetPath);
        } catch {
        }
      }
    }
    await mediaRepository.deleteById(asset.id);
    await auditLogRepository.record({
      id: `log-${crypto8.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "IMAGE_DELETED",
      target: asset.publicId || asset.url,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { ok: true };
  },
  async exportReport(rawType, format) {
    const type = rawType.trim().toLowerCase();
    if (!ALLOWED_REPORT_TYPES.has(type)) {
      throw new HttpError(400, "Unsupported report export type.");
    }
    const [orders, users, products, trafficEvents, analyticsEvents] = await Promise.all([
      orderRepository.findAll(),
      userRepository.findAll(),
      productRepository.findAll(),
      analyticsRepository.findTrafficEvents(),
      analyticsRepository.findAnalyticsEvents()
    ]);
    let rows = [];
    let columns = [];
    let sheetName = "Report";
    if (type === "sales" || type === "revenue" || type === "orders") {
      sheetName = "Orders";
      columns = [
        { key: "orderNumber", header: "Order Number" },
        { key: "createdAt", header: "Date" },
        { key: "customerName", header: "Customer" },
        { key: "status", header: "Status" },
        { key: "paymentMethod", header: "Payment Method" },
        { key: "deliveryZone", header: "Delivery Zone" },
        { key: "subtotal", header: "Subtotal (BDT)" },
        { key: "discountAmount", header: "Discount (BDT)" },
        { key: "deliveryCharge", header: "Delivery (BDT)" },
        { key: "totalAmount", header: "Total (BDT)" },
        { key: "lastTouchSource", header: "Traffic Source" }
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
        lastTouchSource: o.lastTouchSource
      }));
    } else if (type === "customers") {
      sheetName = "Customers";
      columns = [
        { key: "name", header: "Name" },
        { key: "email", header: "Email" },
        { key: "phone", header: "Phone" },
        { key: "group", header: "Group" },
        { key: "status", header: "Status" },
        { key: "orders", header: "Orders" },
        { key: "totalSpent", header: "Total Spent (BDT)" }
      ];
      rows = users.map((u) => {
        const uo = orders.filter((o) => o.userId === u.id && o.status !== "Cancelled");
        return {
          name: u.name,
          email: u.email,
          phone: u.phone,
          group: u.group,
          status: u.status,
          orders: uo.length,
          totalSpent: uo.reduce((s, o) => s + o.totalAmount, 0)
        };
      });
    } else if (type === "products") {
      sheetName = "Products";
      columns = [
        { key: "sku", header: "SKU" },
        { key: "name", header: "Product Name" },
        { key: "regularPrice", header: "Regular Price" },
        { key: "discountedPrice", header: "Sale Price" },
        { key: "totalStock", header: "Total Stock" },
        { key: "ratingAverage", header: "Rating" }
      ];
      rows = products.map((p) => ({
        sku: p.sku,
        name: p.name,
        regularPrice: p.regularPrice,
        discountedPrice: p.discountedPrice,
        totalStock: p.variants.reduce((s, v) => s + v.stock, 0),
        ratingAverage: p.ratingAverage
      }));
    } else if (type === "traffic" || type === "campaigns" || type === "conversion") {
      const tr = computeTrafficAnalytics(trafficEvents, analyticsEvents, orders, "last_touch");
      if (type === "campaigns") {
        sheetName = "Campaigns";
        columns = [
          { key: "campaign", header: "UTM Campaign" },
          { key: "visitors", header: "Visitors" },
          { key: "orders", header: "Orders" },
          { key: "revenue", header: "Revenue (BDT)" }
        ];
        rows = tr.campaigns;
      } else {
        sheetName = "TrafficSources";
        columns = [
          { key: "source", header: "Platform" },
          { key: "channelType", header: "Channel Type" },
          { key: "totalVisitors", header: "Total Visitors" },
          { key: "uniqueVisitors", header: "Unique Visitors" },
          { key: "productViews", header: "Product Views" },
          { key: "wishlistActions", header: "Wishlist" },
          { key: "addToCartActions", header: "Add to Cart" },
          { key: "completedOrders", header: "Completed Orders" },
          { key: "revenue", header: "Revenue (BDT)" },
          { key: "conversionRate", header: "Conversion Rate (%)" }
        ];
        rows = tr.sources;
      }
    } else if (type === "color-analytics" || type === "size-analytics") {
      sheetName = type === "color-analytics" ? "ColorAnalytics" : "SizeAnalytics";
      columns = [
        { key: "productName", header: "Product" },
        { key: "label", header: type === "color-analytics" ? "Color" : "Size" },
        { key: "views", header: "Views" },
        { key: "selections", header: "Selections" },
        { key: "wishlists", header: "Wishlists" },
        { key: "cartAdditions", header: "Cart Additions" },
        { key: "sales", header: "Sales" },
        { key: "conversionRate", header: "Conversion Rate (%)" },
        { key: "remainingStock", header: "Remaining Stock" }
      ];
      rows = products.flatMap((p) => {
        const va = computeVariantAnalytics(p, analyticsEvents, orders);
        const list = type === "color-analytics" ? va.byColor : va.bySize;
        return list.map((r) => ({ productName: p.name, ...r }));
      });
    } else {
      sheetName = "Inventory";
      columns = [
        { key: "productName", header: "Product" },
        { key: "sku", header: "Variant SKU" },
        { key: "color", header: "Color" },
        { key: "size", header: "Size" },
        { key: "stock", header: "Remaining Stock" }
      ];
      rows = products.flatMap(
        (p) => p.variants.map((v) => ({
          productName: p.name,
          sku: v.sku,
          color: v.color,
          size: v.size,
          stock: v.stock
        }))
      );
    }
    const stamp = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    if (format === "excel") {
      return {
        contentType: "application/vnd.ms-excel; charset=utf-8",
        filename: `brelvano-${type}-${stamp}.xls`,
        body: generateExcelXmlReport(sheetName, rows, columns)
      };
    }
    return {
      contentType: "text/csv; charset=utf-8",
      filename: `brelvano-${type}-${stamp}.csv`,
      body: generateCsvReport(rows, columns)
    };
  }
};

// server/services/authService.ts
import crypto9 from "crypto";
var PASSWORD_RESET_TTL_MS = 30 * 60 * 1e3;
function hashResetToken(rawToken) {
  return crypto9.createHash("sha256").update(rawToken).digest("hex");
}
var authService = {
  async registerCustomer(payload, baseUrl) {
    const email = payload.email.trim().toLowerCase();
    const existing = await userRepository.findByEmail(email);
    if (existing) {
      throw new HttpError(409, "An account with this email already exists.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const user = {
      id: `usr-${crypto9.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      email,
      phone: payload.phone.trim(),
      passwordHash: hashPassword(payload.password),
      status: "Active",
      group: "Standard",
      wishlistProductIds: [],
      addresses: [],
      createdAt: now,
      lastLoginAt: now
    };
    const created = await userRepository.create(user);
    const settings = await storeSettingsRepository.get();
    const [welcomeRes, adminAlertRes] = await Promise.all([
      sendWelcomeEmail({ name: created.name, email: created.email }, settings, baseUrl),
      sendAdminNotificationEmail(
        {
          type: "new_customer",
          customerName: created.name,
          customerEmail: created.email,
          customerPhone: created.phone
        },
        settings,
        baseUrl
      )
    ]);
    await Promise.all([
      notificationRepository.record({
        id: `ntf-${crypto9.randomUUID().slice(0, 8)}`,
        channel: "Email",
        category: "Account",
        recipient: welcomeRes.recipient,
        subject: welcomeRes.subject,
        message: welcomeRes.textBody,
        status: welcomeRes.status,
        provider: "resend",
        messageId: welcomeRes.messageId,
        error: welcomeRes.error,
        createdAt: welcomeRes.sentAt
      }),
      notificationRepository.record({
        id: `ntf-${crypto9.randomUUID().slice(0, 8)}`,
        channel: "Email",
        category: "Admin Alert",
        recipient: adminAlertRes.recipient,
        subject: adminAlertRes.subject,
        message: adminAlertRes.textBody,
        status: adminAlertRes.status,
        provider: "resend",
        messageId: adminAlertRes.messageId,
        error: adminAlertRes.error,
        createdAt: adminAlertRes.sentAt
      })
    ]);
    const session = await createPersistedSession({
      subjectId: created.id,
      email: created.email,
      kind: "customer"
    });
    return {
      token: session.token,
      user: toPublicCustomer(created),
      emailStatus: welcomeRes.status
    };
  },
  async loginCustomer(payload, clientIp) {
    const email = payload.email.trim().toLowerCase();
    const lockout = loginAttemptGuard.check(`customer:${email}`, clientIp);
    if (lockout.blocked) {
      throw new HttpError(
        429,
        `Too many failed login attempts. Please try again in ${lockout.retryAfterSeconds} seconds.`,
        "RATE_LOCKED",
        { retryAfterSeconds: lockout.retryAfterSeconds }
      );
    }
    const user = await userRepository.findByEmail(email);
    if (!user || !verifyPassword(payload.password, user.passwordHash)) {
      loginAttemptGuard.recordFailure(`customer:${email}`, clientIp);
      throw new HttpError(401, "Invalid email or password.");
    }
    if (user.status === "Suspended") {
      throw new HttpError(403, "This customer account is suspended. Please contact support.");
    }
    loginAttemptGuard.recordSuccess(`customer:${email}`, clientIp);
    const updated = await userRepository.updateById(user.id, { lastLoginAt: (/* @__PURE__ */ new Date()).toISOString() }) || user;
    const session = await createPersistedSession({
      subjectId: updated.id,
      email: updated.email,
      kind: "customer"
    });
    return { token: session.token, user: toPublicCustomer(updated) };
  },
  async forgotPassword(rawEmail, baseUrl) {
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new HttpError(400, "Enter a valid email address.");
    }
    const user = await userRepository.findByEmail(email);
    if (user) {
      const rawToken = crypto9.randomBytes(32).toString("hex");
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const expiresAtIso = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();
      await passwordResetRepository.create({
        id: `prt-${crypto9.randomUUID().slice(0, 8)}`,
        userId: user.id,
        email: user.email.toLowerCase(),
        tokenHash: hashResetToken(rawToken),
        expiresAt: expiresAtIso,
        createdAt: nowIso
      });
      const settings = await storeSettingsRepository.get();
      const resetUrl = `${baseUrl}/account?resetToken=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(user.email)}`;
      const resetRes = await sendPasswordResetEmail(
        { name: user.name, email: user.email },
        resetUrl,
        30,
        settings
      );
      await notificationRepository.record({
        id: `ntf-${crypto9.randomUUID().slice(0, 8)}`,
        channel: "Email",
        category: "Password Reset",
        recipient: resetRes.recipient,
        subject: resetRes.subject,
        message: resetRes.textBody,
        status: resetRes.status,
        provider: "resend",
        messageId: resetRes.messageId,
        error: resetRes.error,
        createdAt: resetRes.sentAt
      });
    }
    return {
      ok: true,
      message: "If an account matches that email, password recovery instructions have been sent."
    };
  },
  async resetPassword(payload) {
    const email = payload.email.trim().toLowerCase();
    const candidateHash = hashResetToken(payload.token.trim());
    const entry = await passwordResetRepository.findByTokenHash(candidateHash);
    if (!entry || !safeEqualString(entry.email.toLowerCase(), email) || !safeEqualString(candidateHash, entry.tokenHash) || new Date(entry.expiresAt).getTime() <= Date.now()) {
      if (entry) {
        await passwordResetRepository.deleteById(entry.id);
      }
      throw new HttpError(400, "This password reset link is invalid or has expired.");
    }
    const user = await userRepository.findByEmail(email);
    if (!user) {
      await passwordResetRepository.deleteById(entry.id);
      throw new HttpError(400, "This password reset link is invalid or has expired.");
    }
    await userRepository.updateById(user.id, { passwordHash: hashPassword(payload.newPassword) });
    await passwordResetRepository.deleteById(entry.id);
    await revokePersistedSessionsForSubject(user.id);
    return {
      ok: true,
      message: "Your password has been updated. Please sign in with your new password."
    };
  },
  async changeCustomerPassword(user, payload) {
    if (!verifyPassword(payload.currentPassword, user.passwordHash)) {
      throw new HttpError(400, "Current password is incorrect.");
    }
    if (payload.currentPassword === payload.newPassword) {
      throw new HttpError(400, "New password must be different from your current password.");
    }
    const updated = await userRepository.updateById(user.id, {
      passwordHash: hashPassword(payload.newPassword)
    }) || user;
    await revokePersistedSessionsForSubject(user.id, "customer");
    const session = await createPersistedSession({
      subjectId: updated.id,
      email: updated.email,
      kind: "customer"
    });
    return {
      ok: true,
      token: session.token,
      user: toPublicCustomer(updated),
      message: "Your password has been updated."
    };
  },
  async getCustomerMe(user) {
    const orders = await orderRepository.findForCustomer(user.id, user.email);
    return { user: toPublicCustomer(user), orders };
  },
  async updateCustomerWishlist(user, productIds) {
    const rec = await wishlistRepository.setForUser(user.id, productIds);
    return { wishlistProductIds: rec.productIds };
  },
  async updateCustomerAddresses(user, addresses) {
    await addressRepository.replaceForUser(user.id, addresses);
    const refreshed = await userRepository.findById(user.id) || { ...user, addresses };
    return { user: toPublicCustomer(refreshed), addresses: refreshed.addresses };
  },
  async updateCustomerProfile(user, payload) {
    const patch = {};
    if (typeof payload.name === "string" && payload.name.trim().length >= 2) {
      patch.name = payload.name.trim().slice(0, 100);
    }
    if (typeof payload.phone === "string" && payload.phone.trim().length >= 6) {
      patch.phone = payload.phone.trim().slice(0, 30);
    }
    const updated = await userRepository.updateById(user.id, patch) || user;
    return { user: toPublicCustomer(updated) };
  },
  // Admin Auth
  async getAdminAuthStatus() {
    const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD || "";
    const envCredentialsSet = Boolean(envEmail && envPassword);
    const envPasscodeSet = Boolean((process.env.ADMIN_PASSCODE || "").trim());
    const [superAdmin, meta] = await Promise.all([
      adminUserRepository.findSuperAdmin(),
      systemMetaRepository.get()
    ]);
    const claimed = envCredentialsSet || envPasscodeSet || Boolean(meta.adminClaimed && superAdmin?.passwordHash);
    return {
      needsSetup: !claimed,
      envPasscodeSet: envPasscodeSet || envCredentialsSet,
      envCredentialsSet,
      // Never expose ADMIN_EMAIL from .env before authentication
      defaultEmail: envCredentialsSet ? "" : superAdmin?.email || "brelvanofashion@gmail.com"
    };
  },
  async claimSuperAdmin(payload, userAgent) {
    const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD || "";
    const envPasscode = (process.env.ADMIN_PASSCODE || "").trim();
    const [superAdmin, meta] = await Promise.all([
      adminUserRepository.findSuperAdmin(),
      systemMetaRepository.get()
    ]);
    if (envEmail && envPassword || envPasscode || meta.adminClaimed && superAdmin?.passwordHash) {
      throw new HttpError(403, "Admin access has already been configured. Please sign in.");
    }
    const email = payload.email.trim().toLowerCase();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let target = superAdmin;
    if (!target) {
      target = await adminUserRepository.create({
        id: `adm-${crypto9.randomUUID().slice(0, 8)}`,
        name: payload.name?.trim() || "Brelvano Super Admin",
        email,
        role: "Super Admin",
        passwordHash: hashPassword(payload.password),
        active: true,
        createdAt: now,
        lastLoginAt: now
      });
    } else {
      target = await adminUserRepository.updateById(target.id, {
        email,
        ...payload.name ? { name: payload.name.trim() } : {},
        passwordHash: hashPassword(payload.password),
        lastLoginAt: now
      });
    }
    await Promise.all([
      systemMetaRepository.setAdminClaimed(true),
      loginHistoryRepository.record({
        id: `lh-${crypto9.randomUUID().slice(0, 8)}`,
        email,
        role: target.role,
        success: true,
        timestamp: now,
        userAgent: userAgent.slice(0, 120)
      }),
      auditLogRepository.record({
        id: `log-${crypto9.randomUUID().slice(0, 8)}`,
        adminEmail: email,
        adminRole: target.role,
        action: "ADMIN_CLAIMED",
        target: "Super Admin Credentials Initialized",
        timestamp: now
      })
    ]);
    const session = await createPersistedSession({
      subjectId: target.id,
      email: target.email,
      kind: "admin",
      role: target.role
    });
    return { token: session.token, admin: toPublicAdmin(target) };
  },
  async loginAdmin(payload, clientIp, userAgent) {
    const email = payload.email.trim().toLowerCase();
    const lockout = loginAttemptGuard.check(`admin:${email}`, clientIp);
    if (lockout.blocked) {
      throw new HttpError(
        429,
        `Too many failed admin login attempts. Please wait ${lockout.retryAfterSeconds} seconds.`,
        "RATE_LOCKED",
        { retryAfterSeconds: lockout.retryAfterSeconds }
      );
    }
    const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD || "";
    const envPasscode = (process.env.ADMIN_PASSCODE || "").trim();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let admin = await adminUserRepository.findByEmail(email);
    if (admin && !admin.active) admin = null;
    let valid = false;
    if (envEmail && envPassword) {
      const emailOk = safeEqualString(email, envEmail);
      const passOk = safeEqualString(payload.password, envPassword);
      if (emailOk && passOk) {
        if (!admin) {
          const existingSuper = await adminUserRepository.findSuperAdmin();
          if (existingSuper && existingSuper.email.toLowerCase() === envEmail) {
            admin = existingSuper;
          } else {
            admin = await adminUserRepository.create({
              id: `adm-env-${crypto9.randomUUID().slice(0, 8)}`,
              name: "Brelvano Super Admin",
              email: envEmail,
              role: "Super Admin",
              passwordHash: "",
              active: true,
              createdAt: now,
              lastLoginAt: now
            });
          }
        }
        valid = Boolean(admin && admin.active);
      }
    }
    if (!valid) {
      if (envPasscode && safeEqualString(payload.password, envPasscode)) {
        if (!admin) {
          const superAdmin = await adminUserRepository.findSuperAdmin();
          if (superAdmin && superAdmin.active) admin = superAdmin;
        }
        valid = Boolean(admin);
      } else if (admin && admin.passwordHash) {
        valid = verifyPassword(payload.password, admin.passwordHash);
      }
    }
    await loginHistoryRepository.record({
      id: `lh-${crypto9.randomUUID().slice(0, 8)}`,
      email,
      role: admin?.role || "Unknown",
      success: valid,
      timestamp: now,
      userAgent: userAgent.slice(0, 120)
    });
    if (!valid || !admin) {
      loginAttemptGuard.recordFailure(`admin:${email}`, clientIp);
      throw new HttpError(401, "Invalid admin credentials.");
    }
    loginAttemptGuard.recordSuccess(`admin:${email}`, clientIp);
    const updatedAdmin = await adminUserRepository.updateById(admin.id, { lastLoginAt: now }) || admin;
    const session = await createPersistedSession({
      subjectId: updatedAdmin.id,
      email: updatedAdmin.email,
      kind: "admin",
      role: updatedAdmin.role
    });
    return { token: session.token, admin: toPublicAdmin(updatedAdmin) };
  },
  async createAdminTeamMember(payload, actor) {
    const email = payload.email.trim().toLowerCase();
    const existing = await adminUserRepository.findByEmail(email);
    if (existing) {
      throw new HttpError(409, "An admin user with this email already exists.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const member = await adminUserRepository.create({
      id: `adm-${crypto9.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      email,
      role: payload.role,
      passwordHash: hashPassword(payload.password),
      active: true,
      createdAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto9.randomUUID().slice(0, 8)}`,
      adminEmail: actor.email,
      adminRole: actor.role,
      action: "ADMIN_USER_CREATED",
      target: `${email} (${member.role})`,
      timestamp: now
    });
    return { member: toPublicAdmin(member) };
  }
};

// server/services/catalogService.ts
import crypto11 from "crypto";

// server/services/comboService.ts
import crypto10 from "crypto";

// src/shared/erp.ts
function computeComboPricing(regularPrice, discountedPrice) {
  if (!Number.isFinite(regularPrice) || regularPrice <= 0) {
    return { discountPercentage: 0, savings: 0 };
  }
  const safeRegular = Math.max(0, Math.round(regularPrice));
  const safeDiscounted = Math.max(0, Math.min(safeRegular, Math.round(discountedPrice)));
  const savings = Math.max(0, safeRegular - safeDiscounted);
  const discountPercentage = safeRegular > 0 && savings > 0 ? Math.round(savings / safeRegular * 100) : 0;
  return { discountPercentage, savings };
}
function computeComboRegularValue(combo, products) {
  const productMap = new Map(products.map((p) => [p.id, p]));
  let total = 0;
  for (const item of combo.items) {
    const product = productMap.get(item.productId);
    const variant = product?.variants.find((v) => v.id === item.variantId);
    if (!product || !variant) continue;
    const unit = Math.max(0, product.discountedPrice + variant.priceAdjustment);
    total += unit * Math.max(1, item.quantity);
  }
  return total;
}
function computeComboAvailableQuantity(combo, products, options = {}) {
  if (!combo.active) return 0;
  if (!options.ignoreSchedule && !isWithinScheduleWindow(combo.startsAt, combo.endsAt, options.nowMs)) {
    return 0;
  }
  if (!combo.items || combo.items.length === 0) return 0;
  const productMap = new Map(products.map((p) => [p.id, p]));
  const requiredPerVariant = /* @__PURE__ */ new Map();
  for (const item of combo.items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) return 0;
    const key = `${item.productId}::${item.variantId}`;
    const prev = requiredPerVariant.get(key);
    if (prev) prev.quantity += item.quantity;
    else requiredPerVariant.set(key, { productId: item.productId, variantId: item.variantId, quantity: item.quantity });
  }
  let minCombos = Number.POSITIVE_INFINITY;
  for (const req of requiredPerVariant.values()) {
    const product = productMap.get(req.productId);
    if (!product || (product.status || "Active") !== "Active") return 0;
    const variant = product.variants.find((v) => v.id === req.variantId);
    if (!variant || !variant.available || variant.stock <= 0) return 0;
    const possible = Math.floor(variant.stock / req.quantity);
    if (possible <= 0) return 0;
    if (possible < minCombos) minCombos = possible;
  }
  return Number.isFinite(minCombos) ? Math.max(0, minCombos) : 0;
}
function enrichComboWithLiveStock(combo, products, nowMs = Date.now()) {
  const pricing = computeComboPricing(combo.regularPrice, combo.discountedPrice);
  const productMap = new Map(products.map((p) => [p.id, p]));
  return {
    ...combo,
    discountPercentage: pricing.discountPercentage,
    availableQuantity: computeComboAvailableQuantity(combo, products, { nowMs }),
    items: combo.items.map((item) => {
      const prod = productMap.get(item.productId);
      const variant = prod?.variants.find((v) => v.id === item.variantId);
      return {
        ...item,
        productName: prod?.name || item.productName || "Product",
        variantLabel: variant ? `${variant.color} / ${variant.size}` : item.variantLabel || "",
        sku: variant?.sku || item.sku || ""
      };
    })
  };
}
function computeInventoryOverviewRows(params) {
  const threshold = params.lowStockThreshold ?? 5;
  const txByVariant = /* @__PURE__ */ new Map();
  for (const tx of params.transactions) {
    const list = txByVariant.get(tx.variantId) || [];
    list.push(tx);
    txByVariant.set(tx.variantId, list);
  }
  const reservedStatuses = /* @__PURE__ */ new Set([
    "New",
    "Pending",
    "Confirmed",
    "Processing",
    "Packed"
  ]);
  const reservedByVariant = /* @__PURE__ */ new Map();
  for (const ord of params.orders || []) {
    if (!reservedStatuses.has(ord.status)) continue;
    for (const item of ord.items) {
      reservedByVariant.set(
        item.variantId,
        (reservedByVariant.get(item.variantId) || 0) + item.quantity
      );
    }
  }
  const lotsByVariant = /* @__PURE__ */ new Map();
  for (const lot of params.purchaseLots || []) {
    const list = lotsByVariant.get(lot.variantId) || [];
    list.push(lot);
    lotsByVariant.set(lot.variantId, list);
  }
  const rows = [];
  for (const product of params.products) {
    for (const variant of product.variants) {
      const txs = txByVariant.get(variant.id) || [];
      let totalPurchased = 0;
      let totalSold = 0;
      let returnedToStock = 0;
      let damagedStock = 0;
      let supplierReturnedStock = 0;
      let latestCost = 0;
      let latestCostAt = "";
      for (const tx of txs) {
        const txType = tx.transactionType;
        if (txType === "Purchase Received") {
          totalPurchased += tx.quantityAdded ?? Math.max(0, tx.delta);
          if (typeof tx.unitCost === "number" && tx.unitCost >= 0 && tx.createdAt >= latestCostAt) {
            latestCost = tx.unitCost;
            latestCostAt = tx.createdAt;
          }
        } else if (txType === "Customer Sale" || txType === "Combo Sale") {
          totalSold += tx.quantityDeducted ?? Math.max(0, -tx.delta);
        } else if (txType === "Customer Return" || txType === "Order Cancellation") {
          returnedToStock += tx.quantityAdded ?? Math.max(0, tx.delta);
        } else if (txType === "Damaged Stock") {
          damagedStock += tx.quantityDeducted ?? Math.max(0, -tx.delta);
        } else if (txType === "Supplier Return") {
          supplierReturnedStock += tx.quantityDeducted ?? Math.max(0, -tx.delta);
        } else {
          const reasonLower = (tx.reason || "").toLowerCase();
          if (reasonLower.startsWith("order brv-") && tx.delta < 0) {
            totalSold += Math.abs(tx.delta);
          } else if (reasonLower.startsWith("restocked") && tx.delta > 0) {
            returnedToStock += tx.delta;
          } else if (reasonLower.startsWith("reopened") && tx.delta < 0) {
            totalSold += Math.abs(tx.delta);
          } else if (reasonLower.includes("purchase") && tx.delta > 0) {
            totalPurchased += tx.delta;
          }
        }
      }
      const lots = lotsByVariant.get(variant.id) || [];
      const activeLots = lots.filter((l) => l.remainingQuantity > 0);
      let purchaseCost = latestCost;
      let stockValue = variant.stock * purchaseCost;
      if (activeLots.length > 0) {
        const totalLotQty = activeLots.reduce((s, l) => s + l.remainingQuantity, 0);
        const totalLotVal = activeLots.reduce((s, l) => s + l.remainingQuantity * l.unitCost, 0);
        if (totalLotQty > 0) {
          purchaseCost = Math.round(totalLotVal / totalLotQty * 100) / 100;
          const unlottedQty = Math.max(0, variant.stock - totalLotQty);
          stockValue = Math.round(totalLotVal + unlottedQty * purchaseCost);
        }
      }
      const sellingPrice = Math.max(0, product.discountedPrice + variant.priceAdjustment);
      const currentAvailableStock = variant.stock;
      rows.push({
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        variantId: variant.id,
        sku: variant.sku,
        color: variant.color,
        colorHex: variant.colorHex,
        size: variant.size,
        totalPurchased,
        totalSold,
        returnedToStock,
        reservedStock: reservedByVariant.get(variant.id) || 0,
        damagedStock,
        supplierReturnedStock,
        currentAvailableStock,
        purchaseCost,
        sellingPrice,
        stockValue,
        potentialRevenue: currentAvailableStock * sellingPrice,
        status: currentAvailableStock === 0 ? "Out of Stock" : currentAvailableStock <= threshold ? "Low Stock" : "In Stock"
      });
    }
  }
  return rows;
}
function computeWholesalerFinancials(purchases, payments) {
  const nonCancelled = purchases.filter((p) => p.status !== "Cancelled");
  const receivedOrActive = nonCancelled.filter((p) => p.status !== "Draft");
  const totalPurchaseAmount = receivedOrActive.reduce((s, p) => s + p.totalCost, 0);
  const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
  const outstandingDue = Math.max(0, totalPurchaseAmount - totalPaid);
  const totalUnitsPurchased = receivedOrActive.reduce(
    (s, p) => s + p.items.reduce((is, item) => is + item.orderedQuantity, 0),
    0
  );
  const totalUnitsReceived = receivedOrActive.reduce(
    (s, p) => s + p.items.reduce((is, item) => is + item.receivedQuantity, 0),
    0
  );
  return {
    totalPurchaseAmount,
    totalPaid,
    outstandingDue,
    totalTransactions: receivedOrActive.length,
    totalUnitsPurchased,
    totalUnitsReceived
  };
}
function computeWholesalerProductHistory(params) {
  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const map = /* @__PURE__ */ new Map();
  const supplierPurchases = params.purchases.filter((p) => p.wholesalerId === params.wholesalerId && p.status !== "Cancelled").sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  for (const po of supplierPurchases) {
    for (const item of po.items) {
      const key = `${item.productId}::${item.variantId}`;
      const prod = productMap.get(item.productId);
      const variant = prod?.variants.find((v) => v.id === item.variantId);
      const existing = map.get(key) || {
        productId: item.productId,
        productName: prod?.name || item.productName,
        variantId: item.variantId,
        sku: variant?.sku || item.sku,
        color: variant?.color || item.color,
        size: variant?.size || item.size,
        totalPurchased: 0,
        totalReceived: 0,
        totalSoldAttributed: 0,
        currentStock: variant?.stock ?? 0,
        lastPurchaseDate: po.purchaseDate,
        lastUnitCost: item.unitCost,
        priceHistory: []
      };
      existing.totalPurchased += item.orderedQuantity;
      existing.totalReceived += item.receivedQuantity;
      if (po.purchaseDate > existing.lastPurchaseDate) {
        existing.lastPurchaseDate = po.purchaseDate;
        existing.lastUnitCost = item.unitCost;
      }
      existing.priceHistory.push({
        purchaseId: po.id,
        purchaseNumber: po.purchaseNumber,
        purchaseDate: po.purchaseDate,
        unitCost: item.unitCost,
        quantity: item.orderedQuantity
      });
      map.set(key, existing);
    }
  }
  for (const lot of params.lots) {
    if (lot.wholesalerId !== params.wholesalerId) continue;
    const key = `${lot.productId}::${lot.variantId}`;
    const row = map.get(key);
    if (row) {
      row.totalSoldAttributed += lot.soldQuantity;
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => b.lastPurchaseDate.localeCompare(a.lastPurchaseDate)
  );
}
function normalizeDialDigits(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 6) return "";
  return hasPlus ? `+${digits}` : digits;
}
function buildWhatsappUrl(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 6) return "";
  return `https://wa.me/${digits}`;
}
function isValidPhoneNumber(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return false;
  const digits = clean.replace(/\D/g, "");
  return digits.length >= 6 && digits.length <= 16 && /^[+\d\s\-()]+$/.test(clean);
}
function isValidOptionalEmail(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}
function normalizeFacebookUrl(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  try {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}
function buildWholesalerSummaryPreview(w) {
  return {
    telUrl: normalizeDialDigits(w.phone) ? `tel:${normalizeDialDigits(w.phone)}` : "",
    whatsappUrl: buildWhatsappUrl(w.whatsappNumber),
    facebookUrl: normalizeFacebookUrl(w.facebookUrl),
    mailtoUrl: w.email?.trim() ? `mailto:${w.email.trim()}` : ""
  };
}

// server/services/comboService.ts
async function resolveComboItems(rawItems, productsById) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "A combo must contain at least one product item.");
  }
  const merged = /* @__PURE__ */ new Map();
  for (const item of rawItems) {
    const qty = Math.floor(Number(item.quantity || 0));
    if (!item.productId || !item.variantId || !Number.isFinite(qty) || qty < 1) {
      throw new HttpError(400, "Every combo item requires a valid product, variant, and positive quantity.");
    }
    const key = `${item.productId}::${item.variantId}`;
    const prev = merged.get(key);
    if (prev) prev.quantity += qty;
    else merged.set(key, { productId: item.productId, variantId: item.variantId, quantity: qty });
  }
  const resolved = [];
  let firstImage = "";
  for (const entry of merged.values()) {
    const prod = productsById.get(entry.productId);
    if (!prod) {
      throw new HttpError(400, `Product "${entry.productId}" does not exist.`);
    }
    const variant = prod.variants.find((v) => v.id === entry.variantId);
    if (!variant) {
      throw new HttpError(400, `Variant "${entry.variantId}" was not found on ${prod.name}.`);
    }
    if (!firstImage) firstImage = variant.image || prod.images[0] || "";
    resolved.push({
      productId: prod.id,
      variantId: variant.id,
      quantity: entry.quantity,
      productName: prod.name,
      variantLabel: `${variant.color} / ${variant.size}`,
      sku: variant.sku
    });
  }
  return { items: resolved, firstImage };
}
var comboService = {
  async listAdminCombos() {
    const [combos, products] = await Promise.all([
      comboRepository.findAll(),
      productRepository.findAll()
    ]);
    return {
      combos: combos.map((combo) => enrichComboWithLiveStock(combo, products))
    };
  },
  async listStorefrontCombos(featuredOnly = false, preloadedProducts) {
    const [combos, products] = await Promise.all([
      comboRepository.findAll({ activeOnly: true }),
      preloadedProducts ? Promise.resolve(preloadedProducts) : productRepository.findAll({ activeOnly: true })
    ]);
    const nowMs = Date.now();
    const enriched = combos.filter(
      (c) => isWithinScheduleWindow(c.startsAt, c.endsAt, nowMs) && (!featuredOnly || c.featured)
    ).map((combo) => enrichComboWithLiveStock(combo, products));
    return { combos: enriched };
  },
  async getComboBySlugOrId(slugOrId) {
    const [combo, products] = await Promise.all([
      comboRepository.findBySlugOrId(slugOrId),
      productRepository.findAll({ activeOnly: true })
    ]);
    if (!combo) throw new HttpError(404, "Combo offer not found.");
    return { combo: enrichComboWithLiveStock(combo, products) };
  },
  async createCombo(payload, admin) {
    const products = await productRepository.findAll();
    const byId = new Map(products.map((p) => [p.id, p]));
    const { items, firstImage } = await resolveComboItems(payload.items, byId);
    const regularPrice = computeComboRegularValue({ items }, products);
    const pricing = computeComboPricing(regularPrice, payload.discountedPrice);
    const safeDiscounted = Math.max(0, Math.min(regularPrice, Math.round(payload.discountedPrice)));
    const startsAt = payload.startsAt ? parseSafeIsoDate(payload.startsAt, "") || null : null;
    const endsAt = payload.endsAt ? parseSafeIsoDate(payload.endsAt, "") || null : null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, "Invalid combo start date.");
    if (payload.endsAt && !endsAt) throw new HttpError(400, "Invalid combo end date.");
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, "Combo end date must be after start date.");
    }
    const baseSlug = (payload.slug ? slugifyText(payload.slug) : slugifyText(payload.name)) || `combo-${crypto10.randomBytes(2).toString("hex")}`;
    const slugTaken = await comboRepository.existsBySlug(baseSlug);
    const slug = slugTaken ? `${baseSlug}-${crypto10.randomBytes(2).toString("hex")}` : baseSlug;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const created = await comboRepository.create({
      id: `cmb-${crypto10.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      slug,
      description: String(payload.description || "").trim(),
      image: sanitizeImageUrl(String(payload.image || firstImage || "")),
      items,
      regularPrice,
      discountedPrice: safeDiscounted,
      discountPercentage: pricing.discountPercentage,
      active: payload.active !== false,
      featured: Boolean(payload.featured),
      startsAt,
      endsAt,
      createdAt: now,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto10.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "COMBO_CREATED",
      target: `${created.name} (\u09F3${created.discountedPrice})`,
      timestamp: now
    });
    return {
      combo: enrichComboWithLiveStock(created, products),
      availableQuantity: computeComboAvailableQuantity(created, products)
    };
  },
  async updateCombo(id, payload, admin) {
    const existing = await comboRepository.findById(id);
    if (!existing) throw new HttpError(404, "Combo offer not found.");
    const products = await productRepository.findAll();
    const byId = new Map(products.map((p) => [p.id, p]));
    const { items, firstImage } = await resolveComboItems(payload.items, byId);
    const regularPrice = computeComboRegularValue({ items }, products);
    const pricing = computeComboPricing(regularPrice, payload.discountedPrice);
    const safeDiscounted = Math.max(0, Math.min(regularPrice, Math.round(payload.discountedPrice)));
    const startsAt = payload.startsAt !== void 0 ? payload.startsAt ? parseSafeIsoDate(payload.startsAt, "") || null : null : existing.startsAt || null;
    const endsAt = payload.endsAt !== void 0 ? payload.endsAt ? parseSafeIsoDate(payload.endsAt, "") || null : null : existing.endsAt || null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, "Invalid combo start date.");
    if (payload.endsAt && !endsAt) throw new HttpError(400, "Invalid combo end date.");
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, "Combo end date must be after start date.");
    }
    const requestedSlug = payload.slug ? slugifyText(payload.slug) : existing.slug;
    const slugTaken = await comboRepository.existsBySlug(requestedSlug, existing.id);
    const slug = slugTaken ? `${requestedSlug}-${crypto10.randomBytes(2).toString("hex")}` : requestedSlug;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updated = await comboRepository.updateById(id, {
      name: payload.name.trim(),
      slug,
      description: String(payload.description ?? existing.description).trim(),
      image: payload.image !== void 0 ? sanitizeImageUrl(payload.image) || firstImage || "" : existing.image,
      items,
      regularPrice,
      discountedPrice: safeDiscounted,
      discountPercentage: pricing.discountPercentage,
      active: typeof payload.active === "boolean" ? payload.active : existing.active,
      featured: typeof payload.featured === "boolean" ? payload.featured : existing.featured,
      startsAt,
      endsAt,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto10.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "COMBO_UPDATED",
      target: `${updated.name} (\u09F3${updated.discountedPrice})`,
      timestamp: now
    });
    return {
      combo: enrichComboWithLiveStock(updated, products)
    };
  },
  async deleteCombo(id, admin) {
    const removed = await comboRepository.deleteById(id);
    if (!removed) throw new HttpError(404, "Combo offer not found.");
    await auditLogRepository.record({
      id: `log-${crypto10.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "COMBO_DELETED",
      target: removed.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { ok: true };
  }
};

// server/services/catalogService.ts
var catalogService = {
  async getStorefrontBootstrap() {
    const [categories, products, reviews, campaigns, settings, popups] = await Promise.all([
      categoryRepository.findAll({ activeOnly: true }),
      productRepository.findAll({ activeOnly: true }),
      reviewRepository.findAll({ status: "Approved" }),
      campaignRepository.findAll({ activeOnly: true }),
      storeSettingsRepository.get(),
      popupRepository.findAll()
    ]);
    const comboRes = await comboService.listStorefrontCombos(false, products);
    const popupGlobalEnabled = settings.popupGlobalEnabled !== false;
    return {
      categories,
      products,
      combos: comboRes.combos,
      reviews,
      campaigns,
      settings,
      activeAnnouncement: resolveActiveAnnouncement(settings),
      activePopup: resolveActivePopup(popups, popupGlobalEnabled),
      popupGlobalEnabled,
      integrations: db.getIntegrationStatus()
    };
  },
  async queryProducts(filters) {
    return productRepository.query(filters);
  },
  async getProductDetail(slugOrId) {
    const product = await productRepository.findBySlugOrId(slugOrId, false);
    if (!product) throw new HttpError(404, "Product not found.");
    const [reviews, related] = await Promise.all([
      reviewRepository.findAll({ productId: product.id, status: "Approved" }),
      productRepository.findRelated(product.id, product.categoryId, 4)
    ]);
    return { product, reviews, related };
  },
  async submitReview(productId, payload, customerSession) {
    const product = await productRepository.findById(productId);
    if (!product) throw new HttpError(404, "Product not found.");
    const rawOrderNum = (payload.orderNumber || "").trim().toUpperCase();
    let matchedDeliveredOrder;
    if (rawOrderNum) {
      const ord = await orderRepository.findByOrderNumber(rawOrderNum);
      if (!ord || !ord.items.some((i) => i.productId === product.id)) {
        throw new HttpError(400, `Order ${rawOrderNum} was not found for ${product.name}.`);
      }
      if (customerSession) {
        const ownsById = Boolean(ord.userId && ord.userId === customerSession.subjectId);
        const ownsByEmail = Boolean(
          customerSession.email && ord.customerEmail.toLowerCase() === customerSession.email.toLowerCase()
        );
        if (!ownsById && !ownsByEmail) {
          throw new HttpError(
            403,
            "You can only review products from orders placed under your account.",
            "REVIEW_ORDER_FORBIDDEN"
          );
        }
      } else {
        const emailMatches = Boolean(
          payload.customerEmail && ord.customerEmail.toLowerCase() === payload.customerEmail.trim().toLowerCase()
        );
        const cleanTok = String(payload.confirmToken || "").trim();
        const tokenMatches = Boolean(
          cleanTok && ord.deliveryConfirmTokenHash && safeEqualString(hashSessionToken(cleanTok), ord.deliveryConfirmTokenHash)
        );
        if (!emailMatches && !tokenMatches) {
          throw new HttpError(
            403,
            "Please verify your order using your checkout email or tracking link to submit a review.",
            "REVIEW_ORDER_VERIFICATION_REQUIRED"
          );
        }
      }
      if (ord.status !== "Delivered") {
        throw new HttpError(
          400,
          `Order ${ord.orderNumber} is currently ${ord.status}. Star rating and comments unlock once delivery is completed.`
        );
      }
      matchedDeliveredOrder = ord;
    } else if (customerSession) {
      const customerOrders = await orderRepository.findForCustomer(
        customerSession.subjectId,
        customerSession.email || ""
      );
      const ordersForProduct = customerOrders.filter(
        (o) => o.items.some((i) => i.productId === product.id)
      );
      const deliveredOrders = ordersForProduct.filter((o) => o.status === "Delivered");
      if (deliveredOrders.length === 0) {
        if (ordersForProduct.length > 0) {
          const pendingOrd = ordersForProduct[0];
          throw new HttpError(
            400,
            `Order ${pendingOrd.orderNumber} is currently ${pendingOrd.status}. Star rating and comments unlock once delivery is completed.`
          );
        }
        throw new HttpError(
          403,
          "Only customers with a delivered order containing this product can submit a verified review.",
          "DELIVERED_ORDER_REQUIRED"
        );
      }
      for (const deliv of deliveredOrders) {
        const existingRev = await reviewRepository.findByProductAndOrder(
          product.id,
          deliv.orderNumber
        );
        if (!existingRev) {
          matchedDeliveredOrder = deliv;
          break;
        }
      }
      if (!matchedDeliveredOrder) {
        throw new HttpError(
          409,
          "You have already submitted a review for this product on your delivered order.",
          "DUPLICATE_REVIEW"
        );
      }
    } else {
      throw new HttpError(
        401,
        "Please sign in or verify your delivered order number and email before submitting a review.",
        "REVIEW_AUTH_REQUIRED"
      );
    }
    const orderKey = matchedDeliveredOrder.orderNumber.toUpperCase();
    return withConcurrencyLock(`review:${product.id}:${orderKey}`, async () => {
      const duplicate = await reviewRepository.findByProductAndOrder(product.id, orderKey);
      if (duplicate) {
        throw new HttpError(
          409,
          "You have already submitted a review for this product on this order.",
          "DUPLICATE_REVIEW"
        );
      }
      const review = await reviewRepository.create({
        id: `rev-${crypto11.randomUUID().slice(0, 8)}`,
        productId: product.id,
        userId: customerSession?.subjectId || matchedDeliveredOrder.userId || null,
        orderNumber: orderKey,
        customerName: payload.customerName.trim(),
        rating: payload.rating,
        title: payload.title.trim(),
        comment: payload.comment.trim(),
        verifiedPurchase: true,
        status: "Approved",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      const stats = await reviewRepository.aggregateRatingStats(product.id);
      await productRepository.updateById(product.id, {
        ratingCount: stats.ratingCount,
        ratingAverage: stats.ratingAverage
      });
      return { review };
    });
  },
  async moderateReview(reviewId, payload, admin) {
    const rev = await reviewRepository.findById(reviewId);
    if (!rev) throw new HttpError(404, "Review not found.");
    const patch = {};
    if (payload.status === "Approved" || payload.status === "Rejected" || payload.status === "Pending") {
      patch.status = payload.status;
    }
    if (typeof payload.adminReply === "string") {
      patch.adminReply = payload.adminReply.trim();
    }
    const updated = await reviewRepository.updateById(rev.id, patch) || rev;
    const stats = await reviewRepository.aggregateRatingStats(rev.productId);
    await productRepository.updateById(rev.productId, {
      ratingCount: stats.ratingCount,
      ratingAverage: stats.ratingAverage
    });
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "REVIEW_MODERATED",
      target: `${updated.id} -> ${updated.status}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { review: updated };
  },
  async getAdminCatalog() {
    const [categories, products] = await Promise.all([
      categoryRepository.findAll(),
      productRepository.findAll()
    ]);
    const countMap = /* @__PURE__ */ new Map();
    for (const prod of products) {
      countMap.set(prod.categoryId, (countMap.get(prod.categoryId) || 0) + 1);
    }
    const categoriesWithCounts = categories.map((cat) => ({
      ...cat,
      productCount: countMap.get(cat.id) || 0
    }));
    return { categories: categoriesWithCounts, products };
  },
  async createProduct(d, admin) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const baseSlug = d.slug || slugifyText(d.name) || `product-${crypto11.randomBytes(2).toString("hex")}`;
    const slugExists = await productRepository.existsBySlug(baseSlug);
    const slug = slugExists ? `${baseSlug}-${crypto11.randomBytes(2).toString("hex")}` : baseSlug;
    const product = await productRepository.create({
      id: `prod-${crypto11.randomUUID().slice(0, 8)}`,
      name: d.name.trim(),
      slug,
      sku: d.sku.trim(),
      brand: (d.brand || "Brelvano").trim(),
      categoryId: d.categoryId,
      subcategory: d.subcategory,
      description: d.description,
      regularPrice: d.regularPrice,
      discountedPrice: Math.min(d.discountedPrice, d.regularPrice),
      images: d.images.map(sanitizeImageUrl).filter(Boolean),
      variants: d.variants.map((v) => ({
        ...v,
        id: v.id || `var-${crypto11.randomUUID().slice(0, 8)}`,
        image: v.image ? sanitizeImageUrl(v.image) : void 0,
        available: v.stock > 0 && v.available
      })),
      specifications: d.specifications,
      sizeSelectionEnabled: d.sizeSelectionEnabled,
      status: d.status,
      featured: d.featured,
      newArrival: d.newArrival,
      bestSeller: d.bestSeller,
      trending: d.trending,
      specialOffer: d.specialOffer,
      ratingAverage: 0,
      ratingCount: 0,
      createdAt: now,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "PRODUCT_CREATED",
      target: product.name,
      timestamp: now
    });
    return { product };
  },
  async updateProduct(id, d, admin) {
    const existing = await productRepository.findById(id);
    if (!existing) throw new HttpError(404, "Product not found.");
    const requestedSlug = (d.slug || existing.slug).trim();
    const slugTaken = await productRepository.existsBySlug(requestedSlug, existing.id);
    const nextSlug = slugTaken ? `${requestedSlug}-${crypto11.randomBytes(2).toString("hex")}` : requestedSlug;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updated = await productRepository.updateById(id, {
      name: d.name.trim(),
      slug: nextSlug,
      sku: d.sku.trim(),
      brand: (d.brand || "Brelvano").trim(),
      categoryId: d.categoryId,
      subcategory: d.subcategory,
      description: d.description,
      regularPrice: d.regularPrice,
      discountedPrice: Math.min(d.discountedPrice, d.regularPrice),
      images: d.images.map(sanitizeImageUrl).filter(Boolean),
      variants: d.variants.map((v) => ({
        ...v,
        id: v.id || `var-${crypto11.randomUUID().slice(0, 8)}`,
        image: v.image ? sanitizeImageUrl(v.image) : void 0,
        available: v.stock > 0 && v.available
      })),
      specifications: d.specifications,
      sizeSelectionEnabled: d.sizeSelectionEnabled,
      status: d.status,
      featured: d.featured,
      newArrival: d.newArrival,
      bestSeller: d.bestSeller,
      trending: d.trending,
      specialOffer: d.specialOffer,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "PRODUCT_UPDATED",
      target: updated.name,
      timestamp: now
    });
    return { product: updated };
  },
  async deleteProduct(id, admin) {
    const removed = await productRepository.deleteById(id);
    if (!removed) throw new HttpError(404, "Product not found.");
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "PRODUCT_DELETED",
      target: removed.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { ok: true };
  },
  async createCategory(body, admin) {
    const name = String(body.name || "").trim().slice(0, 80);
    if (name.length < 2) throw new HttpError(400, "Category name required.");
    const rawSlug = slugifyText(String(body.slug || name)).slice(0, 80) || `category-${crypto11.randomBytes(2).toString("hex")}`;
    const exists = await categoryRepository.existsBySlug(rawSlug);
    const slug = exists ? `${rawSlug}-${crypto11.randomBytes(2).toString("hex")}` : rawSlug;
    const count = await categoryRepository.count();
    const cat = {
      id: `cat-${crypto11.randomUUID().slice(0, 8)}`,
      name,
      slug,
      description: String(body.description || "").trim().slice(0, 400),
      parentId: null,
      subcategories: Array.isArray(body.subcategories) ? Array.from(
        new Set(
          body.subcategories.map((s) => String(s).trim().slice(0, 60)).filter(Boolean)
        )
      ).slice(0, 40) : [],
      displayOrder: count + 1,
      featured: Boolean(body.featured),
      status: body.status === "Inactive" ? "Inactive" : "Active",
      image: sanitizeImageUrl(String(body.image || "")),
      bannerImage: sanitizeImageUrl(String(body.bannerImage || body.image || ""))
    };
    const created = await categoryRepository.create(cat);
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "CATEGORY_CREATED",
      target: created.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { category: created };
  },
  async updateCategory(id, body, admin) {
    const existing = await categoryRepository.findById(id);
    if (!existing) throw new HttpError(404, "Category not found.");
    const patch = {};
    if (body.name) patch.name = String(body.name).trim().slice(0, 80);
    if (body.description !== void 0) patch.description = String(body.description).trim().slice(0, 400);
    if (Array.isArray(body.subcategories)) {
      patch.subcategories = Array.from(
        new Set(
          body.subcategories.map((s) => String(s).trim().slice(0, 60)).filter(Boolean)
        )
      ).slice(0, 40);
    }
    if (typeof body.displayOrder === "number" && Number.isFinite(body.displayOrder) && body.displayOrder >= 1) {
      patch.displayOrder = Math.floor(body.displayOrder);
    }
    if (typeof body.featured === "boolean") patch.featured = body.featured;
    if (body.status === "Active" || body.status === "Inactive") patch.status = body.status;
    if (typeof body.image === "string") patch.image = sanitizeImageUrl(body.image);
    if (typeof body.bannerImage === "string") patch.bannerImage = sanitizeImageUrl(body.bannerImage);
    const updated = await categoryRepository.updateById(id, patch);
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "CATEGORY_UPDATED",
      target: updated.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { category: updated };
  },
  async deleteCategory(id, admin) {
    const existing = await categoryRepository.findById(id);
    if (!existing) throw new HttpError(404, "Category not found.");
    const allProducts = await productRepository.findAll();
    const assignedCount = allProducts.filter((p) => p.categoryId === id).length;
    if (assignedCount > 0) {
      throw new HttpError(
        409,
        `Cannot delete "${existing.name}" because ${assignedCount} product${assignedCount === 1 ? " is" : "s are"} assigned to it. Reassign or remove those products first.`,
        "CATEGORY_HAS_PRODUCTS"
      );
    }
    const removed = await categoryRepository.deleteById(id);
    if (!removed) throw new HttpError(404, "Category not found.");
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "CATEGORY_DELETED",
      target: removed.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { ok: true };
  },
  async getInventoryOverview() {
    const [settings, products, adjustments] = await Promise.all([
      storeSettingsRepository.get(),
      productRepository.findAll(),
      inventoryTransactionRepository.findRecent(100)
    ]);
    const threshold = settings.lowStockThreshold;
    const items = products.flatMap(
      (p) => p.variants.map((v) => ({
        productId: p.id,
        productName: p.name,
        variantId: v.id,
        sku: v.sku,
        color: v.color,
        colorHex: v.colorHex,
        size: v.size,
        stock: v.stock,
        status: v.stock === 0 ? "Out of Stock" : v.stock <= threshold ? "Low Stock" : "In Stock"
      }))
    );
    return { items, adjustments, lowStockThreshold: threshold };
  },
  async adjustInventory(payload, admin) {
    if (!Number.isInteger(payload.delta) || payload.delta === 0) {
      throw new HttpError(400, "Provide a valid product variant and non-zero stock delta.");
    }
    const result = await productRepository.atomicAdjustVariantStock(
      payload.productId,
      payload.variantId,
      payload.delta,
      { allowClampToZero: true }
    );
    if (!result) {
      throw new HttpError(400, "Provide a valid product variant and non-zero stock delta.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const adjustment = await inventoryTransactionRepository.record({
      id: `inv-${crypto11.randomUUID().slice(0, 8)}`,
      productId: result.product.id,
      productName: result.product.name,
      variantId: result.variant.id,
      sku: result.variant.sku,
      color: result.variant.color,
      size: result.variant.size,
      delta: payload.delta,
      previousStock: result.previousStock,
      newStock: result.newStock,
      reason: String(payload.reason || "Manual stock adjustment").slice(0, 140),
      actor: admin.email,
      createdAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto11.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "INVENTORY_ADJUSTED",
      target: `${result.variant.sku} (${payload.delta > 0 ? "+" : ""}${payload.delta})`,
      timestamp: now
    });
    return { adjustment, stock: result.newStock };
  },
  async listActiveCategories() {
    const categories = await categoryRepository.findAll({ activeOnly: true });
    return { categories };
  },
  async listApprovedReviews(productId) {
    const reviews = await reviewRepository.findAll({
      status: "Approved",
      ...productId ? { productId } : {}
    });
    return { reviews };
  },
  async getPublicInventory(productId) {
    const product = await productRepository.findBySlugOrId(productId, true);
    if (!product) throw new HttpError(404, "Product not found.");
    const totalStock = product.variants.reduce((sum, v) => sum + (v.available ? v.stock : 0), 0);
    return {
      productId: product.id,
      slug: product.slug,
      inStock: totalStock > 0,
      totalStock,
      variants: product.variants.map((v) => ({
        variantId: v.id,
        sku: v.sku,
        color: v.color,
        colorHex: v.colorHex,
        size: v.size,
        stock: v.stock,
        available: v.available && v.stock > 0
      }))
    };
  },
  async getPublicCms() {
    const [settings, campaigns, popups] = await Promise.all([
      storeSettingsRepository.get(),
      campaignRepository.findAll({ activeOnly: true }),
      popupRepository.findAll()
    ]);
    const popupGlobalEnabled = settings.popupGlobalEnabled !== false;
    return {
      brandName: settings.brandName,
      tagline: settings.tagline,
      announcementBar: settings.announcementBar,
      activeAnnouncement: resolveActiveAnnouncement(settings),
      activePopup: resolveActivePopup(popups, popupGlobalEnabled),
      popupGlobalEnabled,
      campaigns,
      seoDefaults: settings.seoDefaults,
      contact: settings.contact || null
    };
  },
  async getPublicContact() {
    const settings = await storeSettingsRepository.get();
    return {
      contact: settings.contact || {
        businessName: settings.brandName || "Brelvano",
        phone: settings.storePhone || "",
        whatsappNumber: settings.storePhone || "",
        email: settings.storeEmail || "",
        address: settings.storeAddress || "",
        facebookUrl: "",
        instagramUrl: "",
        tiktokUrl: "",
        youtubeUrl: "",
        otherSocialLinks: [],
        customerSupportInfo: "",
        openingHours: settings.storeHours || ""
      }
    };
  },
  async getPublicAnnouncements() {
    const settings = await storeSettingsRepository.get();
    return {
      activeAnnouncement: resolveActiveAnnouncement(settings),
      insideDhakaCharge: settings.insideDhakaCharge,
      outsideDhakaCharge: settings.outsideDhakaCharge,
      freeShippingThreshold: settings.freeShippingThreshold
    };
  },
  async getPublicPopups() {
    const [settings, popups] = await Promise.all([
      storeSettingsRepository.get(),
      popupRepository.findAll()
    ]);
    const popupGlobalEnabled = settings.popupGlobalEnabled !== false;
    return {
      popupGlobalEnabled,
      activePopup: resolveActivePopup(popups, popupGlobalEnabled)
    };
  }
};

// server/services/orderService.ts
import crypto12 from "crypto";
async function recordEmailNotification(category, result) {
  await notificationRepository.record({
    id: `ntf-${crypto12.randomUUID().slice(0, 8)}`,
    channel: "Email",
    category,
    recipient: result.recipient,
    subject: result.subject,
    message: result.textBody,
    status: result.status,
    provider: "resend",
    messageId: result.messageId,
    error: result.error,
    createdAt: result.sentAt
  });
}
function stripOrderSecrets(order) {
  const clone = { ...order };
  delete clone.deliveryConfirmTokenHash;
  delete clone.deliveryConfirmTokenExpiresAt;
  delete clone.deliveryConfirmTokenUsedAt;
  return clone;
}
function isTokenValidForOrder(order, rawToken) {
  const clean = String(rawToken || "").trim();
  if (!clean || !order.deliveryConfirmTokenHash || order.deliveryConfirmTokenUsedAt) return false;
  if (!order.deliveryConfirmTokenExpiresAt || order.deliveryConfirmTokenExpiresAt <= (/* @__PURE__ */ new Date()).toISOString()) {
    return false;
  }
  return safeEqualString(hashSessionToken(clean), order.deliveryConfirmTokenHash);
}
var orderService = {
  /**
   * Creates an order (supporting individual variants and/or Combo bundles) with full
   * transactional consistency, FIFO supplier lot attribution, duplicate prevention via
   * idempotencyKey, and compensating rollback on failure.
   */
  async createOrder(input, options) {
    const emailKey = input.shippingAddress.email.trim().toLowerCase();
    const lockKey = input.idempotencyKey ? `order-idem:${emailKey}:${input.idempotencyKey}` : `order-create:${crypto12.randomUUID()}`;
    return withConcurrencyLock(lockKey, async () => {
      const settings = await storeSettingsRepository.get();
      if (!settings.enabledPayments[input.paymentMethod]) {
        throw new HttpError(400, `${input.paymentMethod} is currently disabled.`);
      }
      const paymentRefCheck = validatePaymentReferenceForMethod(
        input.paymentMethod,
        input.paymentReference
      );
      if (!paymentRefCheck.valid) {
        throw new HttpError(400, paymentRefCheck.reason || "Invalid payment reference.");
      }
      if (input.idempotencyKey) {
        const existing = await orderRepository.findByIdempotencyKey(
          input.idempotencyKey,
          emailKey
        );
        if (existing) {
          return { order: stripOrderSecrets(existing), duplicate: true };
        }
      }
      const mergedItems = /* @__PURE__ */ new Map();
      for (const reqItem of input.items || []) {
        const key = `${reqItem.productId}::${reqItem.variantId}`;
        const prev = mergedItems.get(key);
        if (prev) prev.quantity += reqItem.quantity;
        else mergedItems.set(key, { ...reqItem });
      }
      const lineItems = Array.from(mergedItems.values());
      const mergedCombos = /* @__PURE__ */ new Map();
      for (const reqCombo of input.comboItems || []) {
        const prev = mergedCombos.get(reqCombo.comboId);
        if (prev) prev.quantity += reqCombo.quantity;
        else mergedCombos.set(reqCombo.comboId, { ...reqCombo });
      }
      const comboLines = Array.from(mergedCombos.values());
      if (lineItems.length === 0 && comboLines.length === 0) {
        throw new HttpError(400, "At least one product or combo item is required to place an order.");
      }
      let previewSubtotal = 0;
      const productCategoryMap = /* @__PURE__ */ new Map();
      const allProducts = await productRepository.findAll({ activeOnly: true });
      const productsById = new Map(allProducts.map((p) => [p.id, p]));
      const demandByVariant = /* @__PURE__ */ new Map();
      for (const line of lineItems) {
        const product = productsById.get(line.productId) || await productRepository.findById(line.productId);
        if (!product || (product.status || "Active") !== "Active") {
          throw new HttpError(400, "One of the selected products is no longer available.");
        }
        const variant = product.variants.find((v) => v.id === line.variantId);
        if (!variant || !variant.available || variant.stock < line.quantity) {
          throw new HttpError(
            400,
            `Insufficient stock for ${product.name} (${variant ? `${variant.color} / ${variant.size}` : "variant"}).`
          );
        }
        demandByVariant.set(variant.id, (demandByVariant.get(variant.id) || 0) + line.quantity);
        const unitPrice = Math.max(0, product.discountedPrice + variant.priceAdjustment);
        previewSubtotal += unitPrice * line.quantity;
        productCategoryMap.set(product.id, product.categoryId);
      }
      const preloadedCombos = [];
      const nowMs = Date.now();
      for (const cLine of comboLines) {
        const combo = await comboRepository.findById(cLine.comboId);
        if (!combo || !combo.active || !isWithinScheduleWindow(combo.startsAt, combo.endsAt, nowMs)) {
          throw new HttpError(400, "One of the selected combo bundles is currently unavailable.");
        }
        const maxComboQty = computeComboAvailableQuantity(combo, allProducts, { nowMs });
        if (maxComboQty < cLine.quantity) {
          throw new HttpError(
            400,
            maxComboQty === 0 ? `Combo bundle "${combo.name}" is currently out of stock.` : `Only ${maxComboQty} unit(s) available for combo "${combo.name}".`
          );
        }
        for (const comp of combo.items) {
          const need = comp.quantity * cLine.quantity;
          const totalVariantNeed = (demandByVariant.get(comp.variantId) || 0) + need;
          const prod = productsById.get(comp.productId);
          const variant = prod?.variants.find((v) => v.id === comp.variantId);
          if (!prod || !variant || !variant.available || variant.stock < totalVariantNeed) {
            throw new HttpError(
              400,
              `Combined cart quantity exceeds available stock for ${prod?.name || "combo component"}.`
            );
          }
          demandByVariant.set(comp.variantId, totalVariantNeed);
          productCategoryMap.set(prod.id, prod.categoryId);
        }
        previewSubtotal += combo.discountedPrice * cLine.quantity;
        preloadedCombos.push({ combo, quantity: cLine.quantity });
      }
      let discountAmount = 0;
      let appliedCode = null;
      if (input.couponCode) {
        const coupon = await couponRepository.findByCode(input.couponCode);
        let customerCouponUsage;
        if (coupon?.perCustomerLimit && coupon.perCustomerLimit > 0) {
          customerCouponUsage = await orderRepository.countCouponUsageByCustomer(
            coupon.code,
            emailKey,
            options.customerUserId
          );
        }
        const couponRes = applyCouponDiscount(
          previewSubtotal,
          coupon || void 0,
          (/* @__PURE__ */ new Date()).toISOString(),
          customerCouponUsage
        );
        if (!couponRes.valid) {
          throw new HttpError(400, couponRes.reason || "Invalid coupon code.");
        }
        discountAmount = couponRes.discount;
        appliedCode = coupon.code;
      }
      const rawDeliveryConfirmToken = crypto12.randomBytes(32).toString("hex");
      const deliveryConfirmTokenHash = hashSessionToken(rawDeliveryConfirmToken);
      const deliveryConfirmTokenExpiresAt = new Date(
        Date.now() + 30 * 24 * 60 * 60 * 1e3
      ).toISOString();
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const orderId = `ord-${crypto12.randomUUID().slice(0, 8)}`;
      const orderNumber = `BRV-${Date.now().toString().slice(-4)}${crypto12.randomBytes(2).toString("hex").toUpperCase()}`;
      const lowStockAlerts = [];
      let usedNativeTransaction = false;
      const createdOrder = await mongoLifecycle.runTransaction(async (tx) => {
        usedNativeTransaction = tx.usedNativeTransaction;
        const resolvedItems = [];
        const comboDetails = [];
        let authoritativeSubtotal = 0;
        for (const line of lineItems) {
          const deducted = await productRepository.atomicDeductVariantStock(
            line.productId,
            line.variantId,
            line.quantity,
            tx.session
          );
          if (!deducted) {
            throw new HttpError(
              409,
              "Insufficient stock for one of your selected items (concurrent checkout detected). Please review your bag.",
              "INSUFFICIENT_STOCK"
            );
          }
          tx.registerRollback(async () => {
            await productRepository.atomicAdjustVariantStock(
              line.productId,
              line.variantId,
              line.quantity
            );
          });
          const fifoAllocs = await purchaseLotRepository.allocateFifoForSale(
            deducted.variant.id,
            line.quantity,
            tx.session
          );
          if (fifoAllocs.length > 0) {
            tx.registerRollback(async () => {
              await purchaseLotRepository.releaseFifoAllocations(fifoAllocs);
            });
          }
          const unitPrice = Math.max(
            0,
            deducted.product.discountedPrice + deducted.variant.priceAdjustment
          );
          const lineTotal = unitPrice * line.quantity;
          authoritativeSubtotal += lineTotal;
          resolvedItems.push({
            productId: deducted.product.id,
            productName: deducted.product.name,
            productSlug: deducted.product.slug,
            variantId: deducted.variant.id,
            sku: deducted.variant.sku,
            color: deducted.variant.color,
            size: deducted.variant.size,
            image: deducted.variant.image || deducted.product.images[0] || "",
            quantity: line.quantity,
            unitPrice,
            lineTotal,
            itemType: "product"
          });
          const invTxId = `inv-${crypto12.randomUUID().slice(0, 8)}`;
          await inventoryTransactionRepository.record(
            {
              id: invTxId,
              productId: deducted.product.id,
              productName: deducted.product.name,
              variantId: deducted.variant.id,
              sku: deducted.variant.sku,
              color: deducted.variant.color,
              size: deducted.variant.size,
              transactionType: "Customer Sale",
              quantityAdded: 0,
              quantityDeducted: line.quantity,
              delta: -line.quantity,
              previousStock: deducted.previousStock,
              newStock: deducted.newStock,
              relatedOrderId: orderId,
              reason: `Order ${orderNumber}`,
              actor: "Checkout",
              createdAt: now
            },
            tx.session
          );
          tx.registerRollback(async () => {
            await inventoryTransactionRepository.deleteById(invTxId);
          });
          if (deducted.newStock <= settings.lowStockThreshold) {
            lowStockAlerts.push({
              productName: deducted.product.name,
              sku: deducted.variant.sku,
              color: deducted.variant.color,
              size: deducted.variant.size,
              remainingStock: deducted.newStock
            });
          }
        }
        for (const { combo, quantity: comboQty } of preloadedCombos) {
          const comboLineTotal = combo.discountedPrice * comboQty;
          authoritativeSubtotal += comboLineTotal;
          const componentsSummary = [];
          const deductedComponents = [];
          for (const comp of combo.items) {
            const totalQty = comp.quantity * comboQty;
            const deducted = await productRepository.atomicDeductVariantStock(
              comp.productId,
              comp.variantId,
              totalQty,
              tx.session
            );
            if (!deducted) {
              throw new HttpError(
                409,
                `Combo "${combo.name}" is out of stock (concurrent checkout detected).`,
                "INSUFFICIENT_STOCK"
              );
            }
            tx.registerRollback(async () => {
              await productRepository.atomicAdjustVariantStock(
                comp.productId,
                comp.variantId,
                totalQty
              );
            });
            const fifoAllocs = await purchaseLotRepository.allocateFifoForSale(
              deducted.variant.id,
              totalQty,
              tx.session
            );
            if (fifoAllocs.length > 0) {
              tx.registerRollback(async () => {
                await purchaseLotRepository.releaseFifoAllocations(fifoAllocs);
              });
            }
            const invTxId = `inv-${crypto12.randomUUID().slice(0, 8)}`;
            await inventoryTransactionRepository.record(
              {
                id: invTxId,
                productId: deducted.product.id,
                productName: deducted.product.name,
                variantId: deducted.variant.id,
                sku: deducted.variant.sku,
                color: deducted.variant.color,
                size: deducted.variant.size,
                transactionType: "Combo Sale",
                quantityAdded: 0,
                quantityDeducted: totalQty,
                delta: -totalQty,
                previousStock: deducted.previousStock,
                newStock: deducted.newStock,
                relatedOrderId: orderId,
                relatedComboId: combo.id,
                reason: `Combo Sale: ${combo.name} \xD7 ${comboQty} (${orderNumber})`,
                actor: "Checkout",
                createdAt: now
              },
              tx.session
            );
            tx.registerRollback(async () => {
              await inventoryTransactionRepository.deleteById(invTxId);
            });
            const compUnitReg = Math.max(
              0,
              deducted.product.discountedPrice + deducted.variant.priceAdjustment
            );
            deductedComponents.push({
              deducted,
              totalQty,
              unitQty: comp.quantity,
              regularValue: compUnitReg * totalQty
            });
            componentsSummary.push({
              productId: deducted.product.id,
              productName: deducted.product.name,
              variantId: deducted.variant.id,
              sku: deducted.variant.sku,
              color: deducted.variant.color,
              size: deducted.variant.size,
              unitQuantity: comp.quantity,
              totalQuantity: totalQty
            });
            if (deducted.newStock <= settings.lowStockThreshold) {
              lowStockAlerts.push({
                productName: deducted.product.name,
                sku: deducted.variant.sku,
                color: deducted.variant.color,
                size: deducted.variant.size,
                remainingStock: deducted.newStock
              });
            }
          }
          const totalComponentRegular = deductedComponents.reduce((s, c) => s + c.regularValue, 0);
          let allocatedCents = 0;
          deductedComponents.forEach((entry, idx) => {
            const isLast = idx === deductedComponents.length - 1;
            const share = isLast ? Math.max(0, comboLineTotal - allocatedCents) : totalComponentRegular > 0 ? Math.round(entry.regularValue / totalComponentRegular * comboLineTotal) : Math.round(comboLineTotal / deductedComponents.length);
            allocatedCents += share;
            const unitPrice = entry.totalQty > 0 ? Math.round(share / entry.totalQty * 100) / 100 : 0;
            resolvedItems.push({
              productId: entry.deducted.product.id,
              productName: entry.deducted.product.name,
              productSlug: entry.deducted.product.slug,
              variantId: entry.deducted.variant.id,
              sku: entry.deducted.variant.sku,
              color: entry.deducted.variant.color,
              size: entry.deducted.variant.size,
              image: entry.deducted.variant.image || entry.deducted.product.images[0] || combo.image,
              quantity: entry.totalQty,
              unitPrice,
              lineTotal: share,
              itemType: "combo",
              comboId: combo.id,
              comboName: combo.name
            });
          });
          comboDetails.push({
            comboId: combo.id,
            comboName: combo.name,
            comboSlug: combo.slug,
            image: combo.image,
            quantity: comboQty,
            regularPrice: combo.regularPrice,
            discountedPrice: combo.discountedPrice,
            lineTotal: comboLineTotal,
            components: componentsSummary
          });
        }
        if (appliedCode) {
          const incremented = await couponRepository.atomicIncrementUsage(appliedCode, tx.session);
          if (!incremented) {
            throw new HttpError(400, "Coupon usage limit has been reached or coupon is inactive.");
          }
          const codeToRollback = appliedCode;
          tx.registerRollback(async () => {
            await couponRepository.atomicDecrementUsage(codeToRollback);
          });
        }
        const shippingCalc = calculateDeliveryCharge(
          input.shippingAddress.district,
          authoritativeSubtotal - discountAmount,
          settings
        );
        const totalAmount = Math.max(0, authoritativeSubtotal - discountAmount + shippingCalc.charge);
        const firstTouch = input.firstTouchSource || "Direct Traffic";
        const lastTouch = input.lastTouchSource || firstTouch;
        const paymentStatus = resolveInitialPaymentStatus(input.paymentMethod);
        const order = {
          id: orderId,
          orderNumber,
          userId: options.customerUserId || null,
          customerName: input.shippingAddress.fullName,
          customerEmail: emailKey,
          customerPhone: input.shippingAddress.phone,
          shippingAddress: input.shippingAddress,
          billingAddress: input.billingAddress || input.shippingAddress,
          items: resolvedItems,
          comboDetails: comboDetails.length > 0 ? comboDetails : void 0,
          subtotal: authoritativeSubtotal,
          discountAmount,
          couponCode: appliedCode,
          deliveryCharge: shippingCalc.charge,
          totalAmount,
          paymentMethod: input.paymentMethod,
          paymentStatus,
          paymentReference: input.paymentReference || void 0,
          paymentHistory: [],
          deliveryConfirmTokenHash,
          deliveryConfirmTokenExpiresAt,
          status: "New",
          deliveryZone: shippingCalc.zone,
          courierName: settings.courierPartners[0] || "Steadfast Express",
          trackingCode: `TRK-${crypto12.randomBytes(3).toString("hex").toUpperCase()}`,
          customerNote: input.customerNote?.trim() || void 0,
          inventoryDeducted: true,
          inventoryRestocked: false,
          sessionId: input.sessionId || `sess-${crypto12.randomUUID().slice(0, 8)}`,
          firstTouchSource: firstTouch,
          lastTouchSource: lastTouch,
          utmCampaign: input.utmCampaign || void 0,
          idempotencyKey: input.idempotencyKey || void 0,
          createdAt: now,
          updatedAt: now,
          statusHistory: [{ status: "New", timestamp: now, note: `Placed via ${input.paymentMethod}` }]
        };
        if (options.hooks?.beforeOrderPersist) {
          await options.hooks.beforeOrderPersist();
        }
        const savedOrder = await orderRepository.create(order, tx.session);
        tx.registerRollback(async () => {
          await orderRepository.deleteById(savedOrder.id);
        });
        await orderStatusHistoryRepository.record(
          {
            id: `osh-${crypto12.randomUUID().slice(0, 8)}`,
            orderId: savedOrder.id,
            orderNumber: savedOrder.orderNumber,
            status: "New",
            timestamp: now,
            note: `Placed via ${input.paymentMethod}`
          },
          tx.session
        );
        await paymentRepository.create(
          {
            id: `pay-${crypto12.randomUUID().slice(0, 8)}`,
            orderId: savedOrder.id,
            orderNumber: savedOrder.orderNumber,
            idempotencyKey: input.idempotencyKey || `pay-idem-${savedOrder.id}`,
            provider: savedOrder.paymentMethod,
            amount: savedOrder.totalAmount,
            currency: settings.currencyCode || "BDT",
            status: savedOrder.paymentStatus,
            providerTransactionId: savedOrder.paymentReference,
            verifiedOnServer: false,
            auditNote: `Initial checkout record (${savedOrder.paymentMethod})`,
            createdAt: now,
            updatedAt: now
          },
          tx.session
        );
        tx.registerRollback(async () => {
          await paymentRepository.deleteByOrderId(savedOrder.id);
        });
        if (input.sessionId) {
          await cartRepository.markConverted(input.sessionId, tx.session);
        }
        return savedOrder;
      });
      await analyticsRepository.recordManyEvents(
        createdOrder.items.map((item) => ({
          id: `ev-${crypto12.randomUUID().slice(0, 10)}`,
          sessionId: createdOrder.sessionId,
          visitorId: input.visitorId || createdOrder.sessionId,
          userId: createdOrder.userId,
          type: "purchase",
          productId: item.productId,
          categoryId: productCategoryMap.get(item.productId),
          variantId: item.variantId,
          color: item.color,
          size: item.size,
          quantity: item.quantity,
          value: item.lineTotal,
          firstTouchSource: createdOrder.firstTouchSource,
          lastTouchSource: createdOrder.lastTouchSource,
          utmCampaign: createdOrder.utmCampaign,
          timestamp: now
        }))
      );
      let emailStatus = "Logged";
      if (!options.skipEmails) {
        const [customerEmailRes, adminOrderRes, ...lowStockEmailRes] = await Promise.all([
          sendOrderConfirmationEmail(createdOrder, settings, options.baseUrl, {
            deliveryConfirmToken: rawDeliveryConfirmToken
          }),
          sendAdminNotificationEmail({ type: "new_order", order: createdOrder }, settings, options.baseUrl),
          ...lowStockAlerts.map(
            (alert) => sendAdminNotificationEmail({ type: "low_stock", ...alert }, settings, options.baseUrl)
          )
        ]);
        emailStatus = customerEmailRes.status;
        await Promise.all([
          recordEmailNotification("Order Confirmation", customerEmailRes),
          recordEmailNotification("Admin Alert", adminOrderRes),
          ...lowStockEmailRes.map((lsRes) => recordEmailNotification("Low Stock", lsRes))
        ]);
      }
      return {
        order: stripOrderSecrets(createdOrder),
        deliveryConfirmToken: rawDeliveryConfirmToken,
        emailStatus,
        usedNativeTransaction
      };
    });
  },
  async buildTrackedOrderPayload(order, baseUrl, latestEmail, isAuthorizedOwner = false, confirmToken) {
    const [settings, productReviews, loggedDeliveryNotification] = await Promise.all([
      storeSettingsRepository.get(),
      reviewRepository.findAll(),
      notificationRepository.findDeliveryEmailForOrder(order.customerEmail, order.orderNumber)
    ]);
    const hasValidToken = isTokenValidForOrder(order, confirmToken);
    const isAuthorizedViewer = isAuthorizedOwner || hasValidToken;
    const reviewedProductIds = order.items.filter(
      (item) => productReviews.some(
        (r) => r.productId === item.productId && (r.orderNumber && r.orderNumber.toUpperCase() === order.orderNumber.toUpperCase() || !r.orderNumber && (order.userId && r.userId === order.userId || r.customerName.trim().toLowerCase() === order.customerName.trim().toLowerCase()))
      )
    ).map((i) => i.productId);
    const displayEmail = isAuthorizedViewer ? order.customerEmail : maskEmailAddress(order.customerEmail);
    const displayName = isAuthorizedViewer ? order.customerName : maskPersonName(order.customerName);
    const trackUrl = `${baseUrl}/track-order?order=${encodeURIComponent(order.orderNumber)}`;
    const itemsLines = order.items.map((i) => `\u2022 ${i.productName} (${i.color} / ${i.size}) \xD7 ${i.quantity} \u2014 \u09F3${i.lineTotal.toLocaleString()}`).join("\n");
    const deliveredSubject = `Order ${order.orderNumber} Delivered \u2014 Thank You & Rate Your ${settings.brandName} Purchase`;
    const deliveredBody = [
      `Dear ${displayName},`,
      "",
      `Great news! Your ${settings.brandName} order ${order.orderNumber} has been marked as DELIVERED.`,
      "",
      `Order Summary:`,
      itemsLines,
      `Delivery Charge (${order.deliveryZone}): \u09F3${order.deliveryCharge.toLocaleString()}`,
      `Total (${order.paymentMethod} \xB7 ${order.paymentStatus}): \u09F3${order.totalAmount.toLocaleString()}`,
      `Courier: ${order.courierName} (Tracking: ${order.trackingCode})`,
      "",
      `\u2605 Rate & Review Your Delivered Items:`,
      `${trackUrl}#rate-order`,
      "",
      `${settings.brandName} \u2014 ${settings.tagline}`
    ].join("\n");
    const deliveryEmail = latestEmail ? { ...latestEmail, recipient: displayEmail } : order.status === "Delivered" ? {
      provider: "resend",
      sent: loggedDeliveryNotification?.status === "Dispatched",
      status: loggedDeliveryNotification?.status || "Logged",
      messageId: loggedDeliveryNotification?.messageId,
      error: loggedDeliveryNotification?.error,
      from: resolveResendSender(settings),
      recipient: displayEmail,
      subject: loggedDeliveryNotification?.subject || deliveredSubject,
      textBody: loggedDeliveryNotification?.message || deliveredBody,
      htmlBody: "",
      sentAt: loggedDeliveryNotification?.createdAt || order.updatedAt
    } : null;
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      customerName: displayName,
      customerEmail: displayEmail,
      deliveryZone: order.deliveryZone,
      courierName: order.courierName,
      trackingCode: order.trackingCode,
      trackingUrl: order.trackingUrl,
      shippedAt: order.shippedAt,
      deliveredAt: order.deliveredAt,
      estimatedDeliveryDate: order.estimatedDeliveryDate,
      customerNote: isAuthorizedViewer ? order.customerNote : void 0,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      subtotal: order.subtotal,
      discountAmount: order.discountAmount,
      deliveryCharge: order.deliveryCharge,
      totalAmount: order.totalAmount,
      items: order.items,
      comboDetails: order.comboDetails,
      statusHistory: order.statusHistory,
      destination: `${order.shippingAddress.area}, ${order.shippingAddress.district}`,
      authorizedViewer: isAuthorizedViewer,
      canConfirmDelivery: isAuthorizedViewer && ["Confirmed", "Processing", "Packed", "Shipped", "Out for Delivery"].includes(order.status),
      canRateAndReview: order.status === "Delivered",
      reviewedProductIds,
      deliveryEmail
    };
  },
  async confirmDeliveryByCustomer(params) {
    const order = await orderRepository.findByOrderNumber(params.orderNumber);
    if (!order) {
      throw new HttpError(404, "Order not found.");
    }
    const isAdminActor = Boolean(params.adminUser);
    const isOrderOwner = Boolean(
      params.customerSession && (order.userId && params.customerSession.subjectId === order.userId || params.customerSession.email.toLowerCase() === order.customerEmail.toLowerCase())
    );
    const cleanToken = String(params.confirmToken || "").trim();
    const hasTokenAuth = isTokenValidForOrder(order, cleanToken);
    if (!isAdminActor && !isOrderOwner && !hasTokenAuth) {
      if (!params.customerSession && !cleanToken) {
        throw new HttpError(
          401,
          "Authentication or a valid delivery confirmation token is required to confirm delivery.",
          "DELIVERY_CONFIRM_AUTH_REQUIRED"
        );
      }
      throw new HttpError(
        403,
        "You are not authorized to confirm delivery for this order, or the confirmation token is invalid or expired.",
        "DELIVERY_CONFIRM_FORBIDDEN"
      );
    }
    if (order.status === "Delivered") {
      throw new HttpError(400, "Delivery for this order has already been confirmed.");
    }
    if (["Cancelled", "Returned", "Refunded"].includes(order.status)) {
      throw new HttpError(400, `Cannot confirm delivery on a ${order.status} order.`);
    }
    if (!["Confirmed", "Processing", "Packed", "Shipped", "Out for Delivery"].includes(order.status)) {
      throw new HttpError(
        400,
        "This order is awaiting acceptance by Brelvano. Once accepted, you can confirm delivery and rate your purchase."
      );
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (!isAdminActor && !isOrderOwner && hasTokenAuth) {
      const consumed = await orderRepository.consumeDeliveryConfirmToken(
        order.id,
        hashSessionToken(cleanToken),
        now
      );
      if (!consumed) {
        throw new HttpError(
          403,
          "This delivery confirmation link has already been used or has expired.",
          "DELIVERY_TOKEN_INVALID"
        );
      }
    }
    const actorNote = isAdminActor ? `Delivery confirmed by ${params.adminUser.email}` : isOrderOwner ? "Delivery accepted & confirmed by verified customer" : "Delivery accepted & confirmed via verified confirmation token";
    const updatedHistory = [
      ...order.statusHistory,
      {
        status: "Delivered",
        timestamp: now,
        note: actorNote,
        adminEmail: params.adminUser?.email,
        adminName: params.adminUser?.name,
        adminRole: params.adminUser?.role
      }
    ];
    const updatedOrder = await orderRepository.updateById(order.id, {
      status: "Delivered",
      deliveredAt: order.deliveredAt || now,
      updatedAt: now,
      statusHistory: updatedHistory
    });
    await orderStatusHistoryRepository.record({
      id: `osh-${crypto12.randomUUID().slice(0, 8)}`,
      orderId: order.id,
      orderNumber: order.orderNumber,
      previousStatus: order.status,
      status: "Delivered",
      timestamp: now,
      note: actorNote,
      adminEmail: params.adminUser?.email,
      adminName: params.adminUser?.name,
      adminRole: params.adminUser?.role
    });
    const settings = await storeSettingsRepository.get();
    const [emailResult, adminDeliveryRes] = await Promise.all([
      sendOrderStatusEmail(updatedOrder, "Delivered", settings, params.baseUrl),
      sendAdminNotificationEmail(
        { type: "delivery_confirmed", order: updatedOrder },
        settings,
        params.baseUrl
      )
    ]);
    await Promise.all([
      recordEmailNotification("Delivery", emailResult),
      recordEmailNotification("Admin Alert", adminDeliveryRes)
    ]);
    return {
      order: await this.buildTrackedOrderPayload(
        updatedOrder,
        params.baseUrl,
        emailResult,
        isAdminActor || isOrderOwner || hasTokenAuth
      ),
      emailDispatched: emailResult
    };
  },
  async getAdminOrderDetail(orderId) {
    const order = await orderRepository.findById(orderId);
    if (!order) throw new HttpError(404, "Order not found.");
    const [statusRecords, paymentAudit] = await Promise.all([
      orderStatusHistoryRepository.findByOrderId(order.id),
      paymentRepository.findByOrderNumber(order.orderNumber)
    ]);
    return {
      order: stripOrderSecrets(order),
      statusRecords,
      paymentAudit
    };
  },
  async updateOrderStatusByAdmin(orderId, payload, admin, baseUrl) {
    const order = await orderRepository.findById(orderId);
    if (!order) throw new HttpError(404, "Order not found.");
    if (!ORDER_STATUS_VALUES.includes(payload.status)) {
      throw new HttpError(400, "Invalid order status.");
    }
    if (!isValidOrderTransition(order.status, payload.status)) {
      throw new HttpError(
        400,
        `Cannot transition order from ${order.status} to ${payload.status}. Allowed next statuses: ${getAllowedNextStatuses(order.status).join(", ")}.`
      );
    }
    let safeTrackingUrl = order.trackingUrl;
    if (payload.trackingUrl !== void 0) {
      const trimmed = payload.trackingUrl.trim();
      if (!trimmed) {
        safeTrackingUrl = void 0;
      } else {
        const cleaned = sanitizeSafeActionUrl(trimmed);
        if (!cleaned) {
          throw new HttpError(400, "Tracking URL must be a valid http(s) URL.");
        }
        safeTrackingUrl = cleaned;
      }
    }
    let safeEta = order.estimatedDeliveryDate;
    if (payload.estimatedDeliveryDate !== void 0) {
      safeEta = payload.estimatedDeliveryDate ? parseSafeIsoDate(payload.estimatedDeliveryDate, "") || void 0 : void 0;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const restockStatuses = ["Cancelled", "Returned", "Refunded"];
    const wasRestocked = Boolean(order.inventoryRestocked) || restockStatuses.includes(order.status);
    const willRestock = restockStatuses.includes(payload.status);
    const updatedOrder = await mongoLifecycle.runTransaction(async (tx) => {
      let nextRestockedFlag = Boolean(order.inventoryRestocked);
      if (!wasRestocked && willRestock) {
        const restockType = payload.status === "Returned" ? "Customer Return" : "Order Cancellation";
        for (const item of order.items) {
          const adj = await productRepository.atomicAdjustVariantStock(
            item.productId,
            item.variantId,
            item.quantity,
            { session: tx.session }
          );
          if (adj) {
            await inventoryTransactionRepository.record(
              {
                id: `inv-${crypto12.randomUUID().slice(0, 8)}`,
                productId: adj.product.id,
                productName: adj.product.name,
                variantId: adj.variant.id,
                sku: adj.variant.sku,
                color: adj.variant.color,
                size: adj.variant.size,
                transactionType: restockType,
                quantityAdded: item.quantity,
                quantityDeducted: 0,
                delta: item.quantity,
                previousStock: adj.previousStock,
                newStock: adj.newStock,
                relatedOrderId: order.id,
                relatedComboId: item.comboId,
                reason: `Restocked (${payload.status}) ${order.orderNumber}`,
                actor: admin.email,
                createdAt: now
              },
              tx.session
            );
            await purchaseLotRepository.restockLatestForVariant(
              item.variantId,
              item.quantity,
              tx.session
            );
          }
        }
        if (order.couponCode) {
          await couponRepository.atomicDecrementUsage(order.couponCode, tx.session);
        }
        nextRestockedFlag = true;
      } else if (wasRestocked && !willRestock) {
        for (const item of order.items) {
          const adj = await productRepository.atomicAdjustVariantStock(
            item.productId,
            item.variantId,
            -item.quantity,
            { allowClampToZero: true, session: tx.session }
          );
          if (adj) {
            await inventoryTransactionRepository.record(
              {
                id: `inv-${crypto12.randomUUID().slice(0, 8)}`,
                productId: adj.product.id,
                productName: adj.product.name,
                variantId: adj.variant.id,
                sku: adj.variant.sku,
                color: adj.variant.color,
                size: adj.variant.size,
                transactionType: item.itemType === "combo" ? "Combo Sale" : "Customer Sale",
                quantityAdded: 0,
                quantityDeducted: item.quantity,
                delta: -item.quantity,
                previousStock: adj.previousStock,
                newStock: adj.newStock,
                relatedOrderId: order.id,
                relatedComboId: item.comboId,
                reason: `Reopened (${payload.status}) ${order.orderNumber}`,
                actor: admin.email,
                createdAt: now
              },
              tx.session
            );
            await purchaseLotRepository.allocateFifoForSale(
              item.variantId,
              item.quantity,
              tx.session
            );
          }
        }
        if (order.couponCode) {
          await couponRepository.atomicIncrementUsage(order.couponCode, tx.session);
        }
        nextRestockedFlag = false;
      }
      const nextPaymentStatus = payload.status === "Refunded" ? "Refunded" : order.paymentStatus;
      const nextCourier = payload.courierName ? payload.courierName.trim().slice(0, 80) : order.courierName;
      const nextTracking = payload.trackingCode ? payload.trackingCode.trim().slice(0, 80) : order.trackingCode;
      const noteText = payload.note ? payload.note.trim().slice(0, 240) : `Updated by ${admin.name}`;
      const historyEntry = {
        status: payload.status,
        timestamp: now,
        note: noteText,
        adminEmail: admin.email,
        adminName: admin.name,
        adminRole: admin.role,
        courierName: nextCourier,
        trackingCode: nextTracking,
        trackingUrl: safeTrackingUrl
      };
      const updatedHistory = [...order.statusHistory, historyEntry];
      let generatedDeliveryToken;
      let tokenPatch = {};
      if (["Confirmed", "Processing", "Packed", "Shipped", "Out for Delivery"].includes(
        payload.status
      ) && !order.deliveryConfirmTokenHash) {
        generatedDeliveryToken = crypto12.randomBytes(32).toString("hex");
        tokenPatch = {
          deliveryConfirmTokenHash: hashSessionToken(generatedDeliveryToken),
          deliveryConfirmTokenExpiresAt: new Date(
            Date.now() + 30 * 24 * 60 * 60 * 1e3
          ).toISOString()
        };
      }
      const shippedAt = ["Shipped", "Out for Delivery"].includes(payload.status) && !order.shippedAt ? now : order.shippedAt;
      const deliveredAt = payload.status === "Delivered" && !order.deliveredAt ? now : order.deliveredAt;
      const saved = await orderRepository.updateById(
        order.id,
        {
          status: payload.status,
          paymentStatus: nextPaymentStatus,
          courierName: nextCourier,
          trackingCode: nextTracking,
          trackingUrl: safeTrackingUrl,
          estimatedDeliveryDate: safeEta,
          internalNote: payload.internalNote !== void 0 ? payload.internalNote.trim().slice(0, 1e3) : order.internalNote,
          shippedAt,
          deliveredAt,
          inventoryRestocked: nextRestockedFlag,
          updatedAt: now,
          statusHistory: updatedHistory,
          ...tokenPatch
        },
        tx.session
      );
      await orderStatusHistoryRepository.record(
        {
          id: `osh-${crypto12.randomUUID().slice(0, 8)}`,
          orderId: order.id,
          orderNumber: order.orderNumber,
          previousStatus: order.status,
          ...historyEntry
        },
        tx.session
      );
      if (nextPaymentStatus !== order.paymentStatus) {
        await paymentRepository.updateStatusByOrderNumber(
          order.orderNumber,
          nextPaymentStatus,
          { verifiedBy: admin.email, auditNote: `Order moved to ${payload.status}` },
          tx.session
        );
      }
      return { saved, generatedDeliveryToken };
    });
    const settings = await storeSettingsRepository.get();
    let emailDispatched = null;
    if ([
      "Confirmed",
      "Processing",
      "Packed",
      "Shipped",
      "Out for Delivery",
      "Delivered",
      "Cancelled",
      "Returned",
      "Refunded"
    ].includes(payload.status)) {
      emailDispatched = await sendOrderStatusEmail(
        updatedOrder.saved,
        payload.status,
        settings,
        baseUrl,
        payload.note ? payload.note.slice(0, 200) : void 0,
        { deliveryConfirmToken: updatedOrder.generatedDeliveryToken }
      );
      const category = payload.status === "Confirmed" ? "Order Confirmation" : payload.status === "Delivered" ? "Delivery" : payload.status === "Refunded" ? "Payment" : "Shipping";
      await recordEmailNotification(category, emailDispatched);
    }
    await auditLogRepository.record({
      id: `log-${crypto12.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "ORDER_STATUS_UPDATED",
      target: `${updatedOrder.saved.orderNumber} -> ${payload.status}`,
      timestamp: now
    });
    return { order: stripOrderSecrets(updatedOrder.saved), emailDispatched };
  },
  async verifyOrderPaymentByAdmin(orderId, payload, admin) {
    return withConcurrencyLock(`payment-verify:${orderId}`, async () => {
      const order = await orderRepository.findById(orderId);
      if (!order) throw new HttpError(404, "Order not found.");
      if (["Cancelled", "Refunded"].includes(order.status)) {
        throw new HttpError(400, `Cannot modify payment status on a ${order.status} order.`);
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const note = payload.note ? payload.note.trim().slice(0, 300) : void 0;
      const nextReference = payload.verifiedReference ? payload.verifiedReference.trim().slice(0, 120) : order.paymentReference;
      if (payload.action === "verify") {
        if (order.paymentStatus === "Paid") {
          throw new HttpError(
            409,
            "Payment for this order has already been verified as Paid.",
            "PAYMENT_ALREADY_VERIFIED"
          );
        }
        if (order.paymentMethod !== "Cash on Delivery") {
          const refCheck = validatePaymentReferenceForMethod(order.paymentMethod, nextReference);
          if (!refCheck.valid) {
            throw new HttpError(
              400,
              refCheck.reason || "A valid non-card transaction reference is required to verify digital payment."
            );
          }
        }
        const entry2 = {
          status: "Paid",
          action: "verified",
          verifiedBy: admin.email,
          role: admin.role,
          note: note || `Verified ${order.paymentMethod} payment`,
          reference: nextReference,
          timestamp: now
        };
        const updatedOrder2 = await orderRepository.updateById(order.id, {
          paymentStatus: "Paid",
          paymentReference: nextReference,
          paymentVerifiedBy: admin.email,
          paymentVerifiedAt: now,
          paymentRejectionReason: void 0,
          paymentHistory: [...order.paymentHistory || [], entry2],
          updatedAt: now
        });
        const payment2 = await paymentRepository.updateStatusByOrderNumber(order.orderNumber, "Paid", {
          verifiedBy: admin.email,
          auditNote: entry2.note
        });
        await auditLogRepository.record({
          id: `log-${crypto12.randomUUID().slice(0, 8)}`,
          adminEmail: admin.email,
          adminRole: admin.role,
          action: "PAYMENT_VERIFIED",
          target: `${order.orderNumber} (${order.paymentMethod})`,
          timestamp: now
        });
        return { order: stripOrderSecrets(updatedOrder2), payment: payment2 };
      }
      if (order.paymentStatus === "Paid") {
        throw new HttpError(
          409,
          "Cannot reject an order whose payment is already verified as Paid. Issue a refund instead.",
          "PAYMENT_ALREADY_PAID"
        );
      }
      const nextStatus = order.paymentMethod === "Cash on Delivery" ? "Unpaid" : "Failed";
      const rejectionNote = note || "Payment verification rejected by administrator";
      const entry = {
        status: nextStatus,
        action: "rejected",
        verifiedBy: admin.email,
        role: admin.role,
        note: rejectionNote,
        reference: nextReference,
        timestamp: now
      };
      const updatedOrder = await orderRepository.updateById(order.id, {
        paymentStatus: nextStatus,
        paymentVerifiedBy: admin.email,
        paymentVerifiedAt: now,
        paymentRejectionReason: rejectionNote,
        paymentHistory: [...order.paymentHistory || [], entry],
        updatedAt: now
      });
      const payment = await paymentRepository.updateStatusByOrderNumber(
        order.orderNumber,
        nextStatus,
        {
          verifiedBy: admin.email,
          auditNote: rejectionNote
        }
      );
      await auditLogRepository.record({
        id: `log-${crypto12.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "PAYMENT_REJECTED",
        target: `${order.orderNumber} (${rejectionNote})`,
        timestamp: now
      });
      return { order: stripOrderSecrets(updatedOrder), payment };
    });
  }
};

// server/services/systemHealth.ts
function buildBasicApiHealth() {
  const cfg = getServerConfig();
  return {
    success: true,
    ok: true,
    service: "Brelvano API",
    status: "running",
    environment: cfg.app.nodeEnv,
    apiVersion: "v1",
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function buildDatabaseHealth(req) {
  const dbHealth = await mongoLifecycle.checkHealth();
  const storageMode = resolveActiveStorageMode();
  const requestId = req.requestId || "unknown";
  const healthy = storageMode === "mongodb" || storageMode === "local-dev";
  return {
    ok: healthy,
    success: healthy,
    service: "Brelvano Database",
    provider: "MongoDB Atlas",
    configured: dbHealth.configured,
    connected: dbHealth.status === "connected",
    status: dbHealth.status,
    statusBanner: dbHealth.statusBanner,
    storageMode,
    pingOk: dbHealth.pingOk,
    pingLatencyMs: dbHealth.pingLatencyMs,
    timestamp: dbHealth.lastHealthCheckAt,
    requestId
  };
}
async function buildPublicHealth(req) {
  const dbHealth = await mongoLifecycle.checkHealth();
  const storageMode = resolveActiveStorageMode();
  const requestId = req.requestId || "unknown";
  const healthy = storageMode === "mongodb" || storageMode === "local-dev";
  return {
    ok: healthy,
    status: healthy ? "healthy" : "degraded",
    apiVersion: "v1",
    storageMode,
    database: {
      status: dbHealth.status,
      statusBanner: dbHealth.statusBanner
    },
    timestamp: dbHealth.lastHealthCheckAt,
    requestId
  };
}
async function buildAdminSystemHealth(req) {
  const dbHealth = await mongoLifecycle.checkHealth();
  const cfg = getServerConfig();
  const envSummary = getConfigStatusSummary();
  const cloudinaryStatus = getCloudinaryStatus();
  const integrations = db.getIntegrationStatus();
  const storageMode = resolveActiveStorageMode();
  const requestId = req.requestId || "unknown";
  let activeKeysCount = integrations.mobileApiKeysCount || 0;
  let registeredDevicesCount = integrations.mobileDevicesCount || 0;
  let codEnabled = Boolean(db.state.settings.enabledPayments["Cash on Delivery"]);
  let mobileEnabled = integrations.mobileApiEnabled !== false;
  if (storageMode !== "unavailable") {
    try {
      const [keysCount, devicesCount, settings] = await Promise.all([
        mobileApiKeyRepository.countActive(),
        deviceTokenRepository.count(),
        storeSettingsRepository.get()
      ]);
      activeKeysCount = keysCount;
      registeredDevicesCount = devicesCount;
      codEnabled = Boolean(settings.enabledPayments["Cash on Delivery"]);
      mobileEnabled = settings.mobileApp?.enabled !== false;
    } catch {
    }
  }
  return {
    checkedAt: dbHealth.lastHealthCheckAt,
    requestId,
    database: dbHealth,
    server: {
      status: storageMode === "unavailable" || dbHealth.status === "error" ? "Degraded" : "Healthy",
      apiStatus: "Operational",
      apiVersion: "v1",
      nodeEnv: cfg.app.nodeEnv,
      uptimeSeconds: Math.floor(process.uptime()),
      activeStorageMode: storageMode === "mongodb" ? "mongodb-atlas" : storageMode === "local-dev" ? "local-dev" : "unavailable",
      transactionsSupported: dbHealth.transactionsSupported
    },
    auth: {
      provider: "MongoDB + HTTP-only Sessions",
      status: "Active",
      sessionSecretConfigured: envSummary.sessionSecretConfigured
    },
    mediaStorage: {
      provider: cloudinaryStatus.configured ? "Cloudinary" : "Local Disk (Dev)",
      configured: cloudinaryStatus.configured,
      status: cloudinaryStatus.configured ? "Connected" : cfg.app.isProduction || cfg.app.isVercel ? "Not Configured" : "Local Fallback (Dev)",
      cloudName: cloudinaryStatus.cloudName
    },
    email: {
      provider: "Resend",
      configured: envSummary.resendConfigured,
      status: envSummary.resendConfigured ? "Connected" : "Not Configured",
      fromAddress: integrations.resendFromEmail
    },
    cache: {
      provider: "Redis",
      configured: envSummary.redisConfigured,
      status: envSummary.redisConfigured ? "Configured" : "Optional (Not Configured)"
    },
    mobileApi: {
      enabled: mobileEnabled,
      activeKeysCount,
      registeredDevicesCount
    },
    payments: {
      codEnabled,
      bkashConfigured: envSummary.bkashConfigured,
      nagadConfigured: envSummary.nagadConfigured
    }
  };
}

// server/controllers/adminController.ts
var adminController = {
  getSystemHealth: asyncHandler(async (req, res) => {
    const payload = await buildAdminSystemHealth(req);
    res.json(payload);
  }),
  getOverviewAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || "monthly");
    const result = await adminOpsService.getOverviewAnalytics(
      period,
      req.query.from ? String(req.query.from) : void 0,
      req.query.to ? String(req.query.to) : void 0
    );
    res.json(result);
  }),
  getTrafficAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || "monthly");
    const attribution = req.query.attribution === "first_touch" ? "first_touch" : "last_touch";
    const result = await adminOpsService.getTrafficAnalytics(
      period,
      attribution,
      req.query.from ? String(req.query.from) : void 0,
      req.query.to ? String(req.query.to) : void 0
    );
    res.json(result);
  }),
  getBehaviorAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || "monthly");
    const result = await adminOpsService.getBehaviorAnalytics({
      period,
      from: req.query.from ? String(req.query.from) : void 0,
      to: req.query.to ? String(req.query.to) : void 0,
      categoryId: String(req.query.categoryId || "all"),
      source: String(req.query.source || "all"),
      segment: String(req.query.segment || "all")
    });
    res.json(result);
  }),
  getVariantAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || "yearly");
    const result = await adminOpsService.getVariantAnalytics({
      productId: req.query.productId ? String(req.query.productId) : void 0,
      period,
      from: req.query.from ? String(req.query.from) : void 0,
      to: req.query.to ? String(req.query.to) : void 0
    });
    res.json(result);
  }),
  getCatalog: asyncHandler(async (_req, res) => {
    const result = await catalogService.getAdminCatalog();
    res.json(result);
  }),
  uploadImage: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const rawDataUrl = typeof req.body?.dataUrl === "string" ? req.body.dataUrl : "";
    const folder = typeof req.body?.folder === "string" ? req.body.folder.trim() : void 0;
    const result = await adminOpsService.saveUploadedImage(rawDataUrl, admin, folder);
    res.status(201).json(result);
  }),
  listUploads: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.listMediaAssets();
    res.json(result);
  }),
  deleteUpload: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.deleteUploadedImage(String(req.params.id || ""), admin);
    res.json(result);
  }),
  createProduct: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = productUpsertSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid product payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await catalogService.createProduct(parsed.data, admin);
    res.status(201).json(result);
  }),
  updateProduct: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = productUpsertSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid product data." });
      return;
    }
    const result = await catalogService.updateProduct(String(req.params.id || ""), parsed.data, admin);
    res.json(result);
  }),
  deleteProduct: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await catalogService.deleteProduct(String(req.params.id || ""), admin);
    res.json(result);
  }),
  createCategory: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await catalogService.createCategory(
      stripDollarKeys(req.body || {}),
      admin
    );
    res.status(201).json(result);
  }),
  updateCategory: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await catalogService.updateCategory(
      String(req.params.id || ""),
      stripDollarKeys(req.body || {}),
      admin
    );
    res.json(result);
  }),
  deleteCategory: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await catalogService.deleteCategory(String(req.params.id || ""), admin);
    res.json(result);
  }),
  listCategories: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.getAdminCategories();
    res.json(result);
  }),
  getContact: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.getAdminContact();
    res.json(result);
  }),
  updateContact: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = contactInfoSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid contact information payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await adminOpsService.updateAdminContact(parsed.data, admin);
    res.json(result);
  }),
  getAnnouncement: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.getAdminAnnouncement();
    res.json(result);
  }),
  updateAnnouncement: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = announcementUpdateSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid announcement configuration.", details: parsed.error.flatten() });
      return;
    }
    const result = await adminOpsService.updateAdminAnnouncement(parsed.data, admin);
    res.json(result);
  }),
  listPopups: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.listAdminPopups();
    res.json(result);
  }),
  setPopupGlobal: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const enabled = Boolean(req.body?.enabled);
    const result = await adminOpsService.setPopupGlobalEnabled(enabled, admin);
    res.json(result);
  }),
  createPopup: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = popupUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid popup campaign payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await adminOpsService.createPopup(parsed.data, admin);
    res.status(201).json(result);
  }),
  updatePopup: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = popupUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid popup campaign payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await adminOpsService.updatePopup(String(req.params.id || ""), parsed.data, admin);
    res.json(result);
  }),
  deletePopup: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.deletePopup(String(req.params.id || ""), admin);
    res.json(result);
  }),
  listOrders: asyncHandler(async (req, res) => {
    const page = req.query.page ? Number.parseInt(String(req.query.page), 10) : void 0;
    const limit = req.query.limit ? Number.parseInt(String(req.query.limit), 10) : void 0;
    const status = req.query.status ? String(req.query.status) : void 0;
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : "";
    const paymentStatus = req.query.paymentStatus ? String(req.query.paymentStatus) : "";
    const paymentMethod = req.query.paymentMethod ? String(req.query.paymentMethod) : "";
    const from = req.query.from ? String(req.query.from) : "";
    const to = req.query.to ? String(req.query.to) : "";
    const sort = req.query.sort ? String(req.query.sort) : "newest";
    const stripOrder = (ord) => {
      const clone = { ...ord };
      delete clone.deliveryConfirmTokenHash;
      delete clone.deliveryConfirmTokenExpiresAt;
      delete clone.deliveryConfirmTokenUsedAt;
      return clone;
    };
    const hasAdvancedFilters = Boolean(
      search || paymentStatus && paymentStatus !== "all" || paymentMethod && paymentMethod !== "all" || from || to || sort !== "newest"
    );
    if (page && limit && !hasAdvancedFilters) {
      const paged = await orderRepository.paginate(page, limit, status);
      res.json({
        orders: paged.items.map((o) => stripOrder(o)),
        pagination: paged.pagination
      });
      return;
    }
    let orders = await orderRepository.findAll({ status });
    if (search) {
      orders = orders.filter(
        (o) => o.orderNumber.toLowerCase().includes(search) || o.customerName.toLowerCase().includes(search) || o.customerPhone.toLowerCase().includes(search) || o.customerEmail.toLowerCase().includes(search)
      );
    }
    if (paymentStatus && paymentStatus !== "all") {
      orders = orders.filter((o) => o.paymentStatus === paymentStatus);
    }
    if (paymentMethod && paymentMethod !== "all") {
      orders = orders.filter((o) => o.paymentMethod === paymentMethod);
    }
    if (from) {
      const fromMs = new Date(from).getTime();
      if (Number.isFinite(fromMs)) {
        orders = orders.filter((o) => new Date(o.createdAt).getTime() >= fromMs);
      }
    }
    if (to) {
      const toMs = new Date(to.length <= 10 ? `${to}T23:59:59.999Z` : to).getTime();
      if (Number.isFinite(toMs)) {
        orders = orders.filter((o) => new Date(o.createdAt).getTime() <= toMs);
      }
    }
    if (sort === "oldest") {
      orders = [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } else if (sort === "amount_desc") {
      orders = [...orders].sort((a, b) => b.totalAmount - a.totalAmount);
    } else if (sort === "amount_asc") {
      orders = [...orders].sort((a, b) => a.totalAmount - b.totalAmount);
    }
    if (page && limit) {
      const safePage = Math.max(1, page);
      const safeLimit = Math.min(100, Math.max(1, limit));
      const total = orders.length;
      const start = (safePage - 1) * safeLimit;
      res.json({
        orders: orders.slice(start, start + safeLimit).map((o) => stripOrder(o)),
        pagination: {
          page: safePage,
          limit: safeLimit,
          total,
          totalPages: Math.max(1, Math.ceil(total / safeLimit))
        }
      });
      return;
    }
    res.json({ orders: orders.map((o) => stripOrder(o)) });
  }),
  updateOrderStatus: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const raw = stripDollarKeys(req.body || {});
    const parsed = orderAdminUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid order update payload." });
      return;
    }
    const result = await orderService.updateOrderStatusByAdmin(
      String(req.params.id || ""),
      parsed.data,
      admin,
      getSafeBaseUrl(req)
    );
    res.json(result);
  }),
  verifyOrderPayment: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = verifyPaymentSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payment verification payload." });
      return;
    }
    const result = await orderService.verifyOrderPaymentByAdmin(
      String(req.params.id || ""),
      parsed.data,
      admin
    );
    res.json(result);
  }),
  getInventory: asyncHandler(async (_req, res) => {
    const result = await catalogService.getInventoryOverview();
    res.json(result);
  }),
  adjustInventory: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const body = stripDollarKeys(req.body || {});
    const result = await catalogService.adjustInventory(
      {
        productId: String(body.productId || ""),
        variantId: String(body.variantId || ""),
        delta: Number(body.delta),
        reason: body.reason
      },
      admin
    );
    res.json(result);
  }),
  listCustomers: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.listAdminCustomers();
    res.json(result);
  }),
  updateCustomer: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const body = stripDollarKeys(req.body || {});
    const result = await adminOpsService.updateAdminCustomer(
      String(req.params.id || ""),
      body,
      admin
    );
    res.json(result);
  }),
  getMarketing: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.getMarketingSummary();
    res.json(result);
  }),
  createCoupon: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.createCoupon(
      stripDollarKeys(req.body || {}),
      admin
    );
    res.status(201).json(result);
  }),
  updateCoupon: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.updateCoupon(
      String(req.params.id || ""),
      stripDollarKeys(req.body || {}),
      admin
    );
    res.json(result);
  }),
  toggleCoupon: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.toggleCoupon(
      String(req.params.id || ""),
      typeof req.body?.active === "boolean" ? req.body.active : void 0,
      admin
    );
    res.json(result);
  }),
  deleteCoupon: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.deleteCoupon(String(req.params.id || ""), admin);
    res.json(result);
  }),
  createCampaign: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.createCampaign(
      stripDollarKeys(req.body || {}),
      admin
    );
    res.status(201).json(result);
  }),
  recoverAbandonedCart: asyncHandler(async (req, res) => {
    const result = await adminOpsService.recoverAbandonedCart(String(req.params.sessionId || ""));
    res.json(result);
  }),
  listReviews: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.listAdminReviews();
    res.json(result);
  }),
  moderateReview: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const body = stripDollarKeys(req.body || {});
    const result = await catalogService.moderateReview(String(req.params.id || ""), body, admin);
    res.json(result);
  }),
  getSettings: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.getAdminSettings();
    res.json(result);
  }),
  updateSettings: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await adminOpsService.updateAdminSettings(
      stripDollarKeys(req.body || {}),
      admin
    );
    res.json(result);
  }),
  sendTestEmail: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const settings = await storeSettingsRepository.get();
    const rawRecipient = String(req.body?.recipient || admin.email || settings.storeEmail).trim();
    const parsedEmail = z4.string().email().max(150).safeParse(rawRecipient);
    if (!parsedEmail.success) {
      res.status(400).json({ error: "Please provide a valid recipient email address." });
      return;
    }
    const result = await adminOpsService.sendTestEmail(
      parsedEmail.data,
      admin,
      getSafeBaseUrl(req)
    );
    res.json(result);
  }),
  createTeamMember: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = adminTeamMemberSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Provide name, valid email, role, and password (min 8 chars)." });
      return;
    }
    const result = await authService.createAdminTeamMember(parsed.data, {
      email: admin.email,
      role: admin.role
    });
    res.status(201).json(result);
  }),
  exportReport: asyncHandler(async (req, res) => {
    const rawType = String(req.query.type || "sales");
    const format = req.query.format === "excel" ? "excel" : "csv";
    const report = await adminOpsService.exportReport(rawType, format);
    res.setHeader("Content-Type", report.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${report.filename}"`);
    res.send(report.body);
  })
};

// server/controllers/authController.ts
import { z as z5 } from "zod";
var authController = {
  registerCustomer: asyncHandler(async (req, res) => {
    const parsed = registerSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Please fill all registration fields validly (password min 6 chars)." });
      return;
    }
    const result = await authService.registerCustomer(parsed.data, getSafeBaseUrl(req));
    setCustomerSessionCookie(req, res, result.token);
    res.status(201).json(result);
  }),
  loginCustomer: asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid email and password." });
      return;
    }
    try {
      const result = await authService.loginCustomer(parsed.data, req.ip || "unknown");
      setCustomerSessionCookie(req, res, result.token);
      res.json(result);
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 429) {
        const retry = err.details?.retryAfterSeconds;
        if (retry) res.setHeader("Retry-After", String(retry));
      }
      throw err;
    }
  }),
  logout: asyncHandler(async (req, res) => {
    await revokePersistedSession(req);
    clearAdminSessionCookie(req, res);
    clearCustomerSessionCookie(req, res);
    res.json({ ok: true });
  }),
  forgotPassword: asyncHandler(async (req, res) => {
    const result = await authService.forgotPassword(
      String(req.body?.email || ""),
      getSafeBaseUrl(req)
    );
    res.json(result);
  }),
  resetPassword: asyncHandler(async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Provide a valid email, reset token, and new password (min 6 chars)." });
      return;
    }
    const result = await authService.resetPassword(parsed.data);
    res.json(result);
  }),
  changePassword: asyncHandler(async (req, res) => {
    const user = req.customerUser;
    const parsed = changePasswordSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Provide your current password and a new password (min 6 chars)." });
      return;
    }
    const result = await authService.changeCustomerPassword(user, parsed.data);
    setCustomerSessionCookie(req, res, result.token);
    res.json(result);
  }),
  getCustomerMe: asyncHandler(async (req, res) => {
    const user = req.customerUser;
    const result = await authService.getCustomerMe(user);
    res.json(result);
  }),
  getCustomerWishlist: asyncHandler(async (req, res) => {
    const user = req.customerUser;
    res.json({ wishlistProductIds: user.wishlistProductIds || [] });
  }),
  updateCustomerWishlist: asyncHandler(async (req, res) => {
    const user = req.customerUser;
    const ids = Array.isArray(req.body?.productIds) ? req.body.productIds.filter((x) => typeof x === "string") : [];
    const result = await authService.updateCustomerWishlist(user, ids);
    res.json(result);
  }),
  updateCustomerAddresses: asyncHandler(async (req, res) => {
    const user = req.customerUser;
    const parsed = z5.array(addressSchema).max(10).safeParse(stripDollarKeys(req.body?.addresses));
    if (!parsed.success) {
      res.status(400).json({ error: "Please provide valid shipping address details." });
      return;
    }
    const result = await authService.updateCustomerAddresses(user, parsed.data);
    res.json(result);
  }),
  updateCustomerProfile: asyncHandler(async (req, res) => {
    const user = req.customerUser;
    const body = stripDollarKeys(req.body || {});
    const result = await authService.updateCustomerProfile(user, body);
    res.json(result);
  }),
  // Admin Auth
  getAdminAuthStatus: asyncHandler(async (_req, res) => {
    const result = await authService.getAdminAuthStatus();
    res.json(result);
  }),
  claimSuperAdmin: asyncHandler(async (req, res) => {
    const parsed = claimAdminSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Provide a valid admin email and a password of at least 8 characters." });
      return;
    }
    const result = await authService.claimSuperAdmin(
      parsed.data,
      String(req.headers["user-agent"] || "")
    );
    setAdminSessionCookie(req, res, result.token);
    res.json(result);
  }),
  loginAdmin: asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a valid email and password." });
      return;
    }
    try {
      const result = await authService.loginAdmin(
        parsed.data,
        req.ip || "unknown",
        String(req.headers["user-agent"] || "")
      );
      setAdminSessionCookie(req, res, result.token);
      res.json(result);
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 429) {
        const retry = err.details?.retryAfterSeconds;
        if (retry) res.setHeader("Retry-After", String(retry));
      }
      throw err;
    }
  }),
  getAdminMe: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    res.json({ admin: toPublicAdmin(admin) });
  })
};

// server/services/inventoryLedgerService.ts
import crypto13 from "crypto";
var inventoryLedgerService = {
  async getInventoryOverview(filters) {
    const [settings, products, transactions, orders, lots] = await Promise.all([
      storeSettingsRepository.get(),
      productRepository.findAll(),
      inventoryTransactionRepository.findAll({ limit: 5e3 }),
      orderRepository.findAll(),
      purchaseLotRepository.findAll()
    ]);
    let rows = computeInventoryOverviewRows({
      products,
      transactions,
      orders,
      purchaseLots: lots,
      lowStockThreshold: settings.lowStockThreshold || 5
    });
    if (filters?.search) {
      const q = filters.search.trim().toLowerCase();
      rows = rows.filter(
        (r) => r.productName.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q) || r.color.toLowerCase().includes(q) || r.size.toLowerCase().includes(q)
      );
    }
    if (filters?.status && filters.status !== "All") {
      rows = rows.filter((r) => r.status === filters.status);
    }
    const totalStockValue = rows.reduce((s, r) => s + r.stockValue, 0);
    const totalAvailableUnits = rows.reduce((s, r) => s + r.currentAvailableStock, 0);
    const totalDamagedUnits = rows.reduce((s, r) => s + r.damagedStock, 0);
    const lowStockCount = rows.filter((r) => r.status === "Low Stock" || r.status === "Out of Stock").length;
    return {
      rows,
      summary: {
        totalSkus: rows.length,
        totalAvailableUnits,
        totalStockValue: Math.round(totalStockValue * 100) / 100,
        totalDamagedUnits,
        lowStockCount
      },
      lowStockThreshold: settings.lowStockThreshold
    };
  },
  async listTransactions(filters) {
    const transactions = await inventoryTransactionRepository.findAll({
      productId: filters?.productId,
      variantId: filters?.variantId,
      transactionType: filters?.transactionType,
      from: filters?.from,
      to: filters?.to,
      limit: filters?.limit || 300
    });
    return { transactions };
  },
  async recordMovement(payload, admin) {
    const qty = Math.floor(Number(payload.quantity || 0));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new HttpError(400, "Movement quantity must be a positive integer.");
    }
    return withConcurrencyLock(`inv-move:${payload.productId}:${payload.variantId}`, async () => {
      let delta = -qty;
      if (payload.transactionType === "Stock Adjustment" && payload.direction !== "deduct") {
        delta = qty;
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const recorded = await mongoLifecycle.runTransaction(async (tx) => {
        const adj = await productRepository.atomicAdjustVariantStock(
          payload.productId,
          payload.variantId,
          delta,
          { allowClampToZero: false, session: tx.session }
        );
        if (!adj) {
          throw new HttpError(
            400,
            "Could not apply movement. Verify the SKU exists and has sufficient stock for deduction."
          );
        }
        tx.registerRollback(async () => {
          await productRepository.atomicAdjustVariantStock(
            payload.productId,
            payload.variantId,
            -delta,
            { allowClampToZero: true }
          );
        });
        if (payload.transactionType === "Supplier Return") {
          await purchaseLotRepository.recordSupplierReturnForVariant(
            payload.variantId,
            qty,
            payload.wholesalerId,
            tx.session
          );
        }
        const txRecord = await inventoryTransactionRepository.record(
          {
            id: `inv-${crypto13.randomUUID().slice(0, 8)}`,
            productId: adj.product.id,
            productName: adj.product.name,
            variantId: adj.variant.id,
            sku: adj.variant.sku,
            color: adj.variant.color,
            size: adj.variant.size,
            transactionType: payload.transactionType,
            quantityAdded: delta > 0 ? delta : 0,
            quantityDeducted: delta < 0 ? Math.abs(delta) : 0,
            delta,
            previousStock: adj.previousStock,
            newStock: adj.newStock,
            wholesalerId: payload.wholesalerId,
            reason: payload.reason?.trim() || `${payload.transactionType} (${delta > 0 ? `+${delta}` : delta})`,
            notes: payload.notes?.trim() || void 0,
            actor: admin.email,
            createdAt: now
          },
          tx.session
        );
        tx.registerRollback(async () => {
          await inventoryTransactionRepository.deleteById(txRecord.id);
        });
        return txRecord;
      });
      await auditLogRepository.record({
        id: `log-${crypto13.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "INVENTORY_MOVEMENT_RECORDED",
        target: `${recorded.sku} \xB7 ${payload.transactionType} (${recorded.delta > 0 ? "+" : ""}${recorded.delta})`,
        timestamp: now
      });
      return { transaction: recorded, stock: recorded.newStock };
    });
  }
};

// server/services/wholesaleService.ts
import crypto14 from "crypto";
function sanitizeWholesalerInput(payload) {
  const name = String(payload.name || "").trim();
  if (name.length < 2) {
    throw new HttpError(400, "Wholesaler name must be at least 2 characters.");
  }
  const phone = String(payload.phone || "").trim();
  if (!isValidPhoneNumber(phone)) {
    throw new HttpError(400, "Provide a valid primary phone number for the wholesaler.");
  }
  const whatsappNumber = String(payload.whatsappNumber || "").trim();
  if (whatsappNumber && !isValidPhoneNumber(whatsappNumber)) {
    throw new HttpError(400, "WhatsApp number format is invalid.");
  }
  const email = String(payload.email || "").trim().toLowerCase();
  if (email && !isValidOptionalEmail(email)) {
    throw new HttpError(400, "Wholesaler email address is invalid.");
  }
  const facebookUrl = normalizeFacebookUrl(payload.facebookUrl);
  if (payload.facebookUrl && payload.facebookUrl.trim() && !facebookUrl) {
    throw new HttpError(400, "Facebook URL must be a valid http(s) URL.");
  }
  return {
    name,
    companyName: String(payload.companyName || name).trim(),
    contactPerson: String(payload.contactPerson || "").trim() || void 0,
    phone,
    whatsappNumber: whatsappNumber || void 0,
    email: email || void 0,
    facebookUrl: facebookUrl || void 0,
    address: String(payload.address || "").trim() || "Dhaka, Bangladesh",
    paymentTerms: String(payload.paymentTerms || "").trim() || void 0,
    notes: String(payload.notes || "").trim() || void 0,
    active: payload.active !== false
  };
}
async function resolvePurchaseItems(rawItems, productsById) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "At least one purchase item is required.");
  }
  const resolved = [];
  const seen = /* @__PURE__ */ new Set();
  for (const row of rawItems) {
    const qty = Math.floor(Number(row.orderedQuantity || 0));
    const unitCost = Number(row.unitCost);
    if (!row.productId || !row.variantId || qty < 1 || !Number.isFinite(unitCost) || unitCost < 0) {
      throw new HttpError(
        400,
        "Every purchase item needs a valid variant, positive quantity, and non-negative unit cost."
      );
    }
    const key = `${row.productId}::${row.variantId}`;
    if (seen.has(key)) {
      throw new HttpError(
        400,
        "Duplicate variant line detected in purchase order. Combine quantities on one row."
      );
    }
    seen.add(key);
    const prod = productsById.get(row.productId);
    if (!prod) throw new HttpError(400, `Product "${row.productId}" not found.`);
    const variant = prod.variants.find((v) => v.id === row.variantId);
    if (!variant) throw new HttpError(400, `Variant "${row.variantId}" not found on ${prod.name}.`);
    const roundedCost = Math.round(unitCost * 100) / 100;
    resolved.push({
      productId: prod.id,
      productName: prod.name,
      variantId: variant.id,
      sku: variant.sku,
      color: variant.color,
      size: variant.size,
      orderedQuantity: qty,
      receivedQuantity: 0,
      unitCost: roundedCost,
      totalCost: Math.round(roundedCost * qty * 100) / 100,
      note: row.note?.trim() || void 0
    });
  }
  return resolved;
}
var wholesaleService = {
  async listWholesalers(search) {
    const [allWholesalers, purchases, payments] = await Promise.all([
      wholesalerRepository.findAll(),
      purchaseRepository.findAll(),
      supplierPaymentRepository.findAll()
    ]);
    const cleanQ = (search || "").trim().toLowerCase();
    const wholesalers = cleanQ ? allWholesalers.filter(
      (w) => w.name.toLowerCase().includes(cleanQ) || w.companyName.toLowerCase().includes(cleanQ) || w.phone.toLowerCase().includes(cleanQ) || (w.email || "").toLowerCase().includes(cleanQ)
    ) : allWholesalers;
    return {
      wholesalers: wholesalers.map((w) => {
        const wPurchases = purchases.filter((p) => p.wholesalerId === w.id);
        const wPayments = payments.filter((pay) => pay.wholesalerId === w.id);
        const financials = computeWholesalerFinancials(wPurchases, wPayments);
        return {
          ...w,
          summaryPreview: buildWholesalerSummaryPreview(w),
          financialSummary: financials
        };
      })
    };
  },
  async createWholesaler(payload, admin) {
    const clean = sanitizeWholesalerInput(payload);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const created = await wholesalerRepository.create({
      id: `whl-${crypto14.randomUUID().slice(0, 8)}`,
      ...clean,
      createdAt: now,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto14.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "WHOLESALER_CREATED",
      target: `${created.name} (${created.phone})`,
      timestamp: now
    });
    return { wholesaler: created };
  },
  async updateWholesaler(id, payload, admin) {
    const existing = await wholesalerRepository.findById(id);
    if (!existing) throw new HttpError(404, "Wholesaler not found.");
    const clean = sanitizeWholesalerInput(payload);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updated = await wholesalerRepository.updateById(id, {
      ...clean,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto14.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "WHOLESALER_UPDATED",
      target: `${updated.name} (${updated.phone})`,
      timestamp: now
    });
    return { wholesaler: updated };
  },
  async deleteWholesaler(id, admin) {
    const existing = await wholesalerRepository.findById(id);
    if (!existing) throw new HttpError(404, "Wholesaler not found.");
    const linkedPurchases = await purchaseRepository.findAll({ wholesalerId: id });
    if (linkedPurchases.length > 0) {
      throw new HttpError(
        409,
        `Cannot delete "${existing.name}" because ${linkedPurchases.length} purchase order(s) reference this supplier. Mark inactive instead.`,
        "WHOLESALER_HAS_PURCHASES"
      );
    }
    await wholesalerRepository.deleteById(id);
    await auditLogRepository.record({
      id: `log-${crypto14.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "WHOLESALER_DELETED",
      target: existing.name,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
    return { ok: true };
  },
  async getWholesalerProfile(wholesalerId) {
    const wholesaler = await wholesalerRepository.findById(wholesalerId);
    if (!wholesaler) throw new HttpError(404, "Wholesaler not found.");
    const [purchases, payments, lots, products] = await Promise.all([
      purchaseRepository.findAll({ wholesalerId }),
      supplierPaymentRepository.findByWholesaler(wholesalerId),
      purchaseLotRepository.findAll({ wholesalerId }),
      productRepository.findAll()
    ]);
    const paidByPurchase = /* @__PURE__ */ new Map();
    for (const pay of payments) {
      if (pay.purchaseId) {
        paidByPurchase.set(pay.purchaseId, (paidByPurchase.get(pay.purchaseId) || 0) + pay.amount);
      }
    }
    const enrichedPurchases = purchases.map((po) => {
      const paidAmount = Math.round((paidByPurchase.get(po.id) || 0) * 100) / 100;
      const dueAmount = Math.max(0, Math.round((po.totalCost - paidAmount) * 100) / 100);
      return { ...po, paidAmount, dueAmount };
    });
    const financialSummary = computeWholesalerFinancials(purchases, payments);
    const productHistory = computeWholesalerProductHistory({
      wholesalerId,
      purchases,
      lots,
      products
    });
    return {
      wholesaler,
      quickActions: buildWholesalerSummaryPreview(wholesaler),
      financialSummary,
      purchaseHistory: enrichedPurchases,
      supplierPayments: payments,
      productHistory
    };
  },
  async recordSupplierPayment(wholesalerId, payload, admin) {
    return withConcurrencyLock(`supplier-pay:${wholesalerId}`, async () => {
      const wholesaler = await wholesalerRepository.findById(wholesalerId);
      if (!wholesaler) throw new HttpError(404, "Wholesaler not found.");
      const amount = Math.round(Number(payload.amount || 0) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new HttpError(400, "Payment amount must be greater than zero.");
      }
      let linkedPurchase = null;
      if (payload.purchaseId) {
        linkedPurchase = await purchaseRepository.findById(payload.purchaseId);
        if (!linkedPurchase || linkedPurchase.wholesalerId !== wholesalerId) {
          throw new HttpError(404, "Linked purchase invoice not found for this wholesaler.");
        }
        if (linkedPurchase.status === "Cancelled") {
          throw new HttpError(400, "Cannot record payment against a cancelled purchase order.");
        }
      }
      const paymentDate = payload.paymentDate ? parseSafeIsoDate(payload.paymentDate, (/* @__PURE__ */ new Date()).toISOString()) : (/* @__PURE__ */ new Date()).toISOString();
      if (!paymentDate) throw new HttpError(400, "Invalid payment date.");
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const createdPayment = await supplierPaymentRepository.create({
        id: `spay-${crypto14.randomUUID().slice(0, 8)}`,
        wholesalerId,
        purchaseId: linkedPurchase?.id,
        purchaseNumber: linkedPurchase?.purchaseNumber,
        amount,
        paymentMethod: payload.paymentMethod,
        reference: payload.reference?.trim() || void 0,
        paymentDate,
        note: payload.note?.trim() || void 0,
        recordedBy: admin.email,
        createdAt: now
      });
      await auditLogRepository.record({
        id: `log-${crypto14.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "SUPPLIER_PAYMENT_RECORDED",
        target: `${wholesaler.name} \xB7 \u09F3${amount.toLocaleString()} (${payload.paymentMethod})`,
        timestamp: now
      });
      const profile = await this.getWholesalerProfile(wholesalerId);
      return { payment: createdPayment, profile };
    });
  },
  async listPurchases(filters) {
    const [purchases, payments] = await Promise.all([
      purchaseRepository.findAll({ wholesalerId: filters?.wholesalerId, status: filters?.status }),
      supplierPaymentRepository.findAll()
    ]);
    const cleanQ = (filters?.search || "").trim().toLowerCase();
    const filtered = cleanQ ? purchases.filter(
      (p) => p.purchaseNumber.toLowerCase().includes(cleanQ) || (p.invoiceNumber || "").toLowerCase().includes(cleanQ) || p.wholesalerName.toLowerCase().includes(cleanQ)
    ) : purchases;
    const paidByPurchase = /* @__PURE__ */ new Map();
    for (const pay of payments) {
      if (pay.purchaseId) {
        paidByPurchase.set(pay.purchaseId, (paidByPurchase.get(pay.purchaseId) || 0) + pay.amount);
      }
    }
    return {
      purchases: filtered.map((p) => {
        const paidAmount = Math.round((paidByPurchase.get(p.id) || 0) * 100) / 100;
        return {
          ...p,
          paidAmount,
          dueAmount: Math.max(0, Math.round((p.totalCost - paidAmount) * 100) / 100)
        };
      })
    };
  },
  async getPurchaseDetail(id) {
    const purchase = await purchaseRepository.findById(id);
    if (!purchase) throw new HttpError(404, "Purchase order not found.");
    const [wholesaler, payments] = await Promise.all([
      wholesalerRepository.findById(purchase.wholesalerId),
      supplierPaymentRepository.findByWholesaler(purchase.wholesalerId)
    ]);
    const poPayments = payments.filter((p) => p.purchaseId === purchase.id);
    const paidAmount = Math.round(poPayments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
    return {
      purchase: {
        ...purchase,
        paidAmount,
        dueAmount: Math.max(0, Math.round((purchase.totalCost - paidAmount) * 100) / 100)
      },
      wholesaler,
      payments: poPayments
    };
  },
  async createPurchase(payload, admin) {
    const wholesaler = await wholesalerRepository.findById(payload.wholesalerId);
    if (!wholesaler) throw new HttpError(404, "Selected wholesaler does not exist.");
    const products = await productRepository.findAll();
    const byId = new Map(products.map((p) => [p.id, p]));
    const items = await resolvePurchaseItems(payload.items, byId);
    const subtotal = Math.round(items.reduce((sum, i) => sum + i.totalCost, 0) * 100) / 100;
    const additionalCost = Math.max(0, Math.round(Number(payload.additionalCost || 0) * 100) / 100);
    const totalCost = Math.round((subtotal + additionalCost) * 100) / 100;
    const paidAmount = Math.max(0, Math.round(Number(payload.paidAmount || 0) * 100) / 100);
    const purchaseDate = payload.purchaseDate ? parseSafeIsoDate(payload.purchaseDate, (/* @__PURE__ */ new Date()).toISOString()) : (/* @__PURE__ */ new Date()).toISOString();
    if (!purchaseDate) throw new HttpError(400, "Invalid purchase date.");
    const expectedDeliveryDate = payload.expectedDeliveryDate ? parseSafeIsoDate(payload.expectedDeliveryDate, "") || void 0 : void 0;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const purchaseNumber = `PO-${Date.now().toString().slice(-4)}${crypto14.randomBytes(1).toString("hex").toUpperCase()}`;
    const initialStatus = payload.status === "Draft" ? "Draft" : "Pending";
    const created = await mongoLifecycle.runTransaction(async (tx) => {
      const po = await purchaseRepository.create(
        {
          id: `pur-${crypto14.randomUUID().slice(0, 8)}`,
          purchaseNumber,
          invoiceNumber: payload.invoiceNumber?.trim() || void 0,
          wholesalerId: wholesaler.id,
          wholesalerName: wholesaler.name,
          purchaseDate,
          expectedDeliveryDate,
          items,
          additionalCost,
          subtotal,
          totalCost,
          status: initialStatus,
          invoiceAttachment: payload.invoiceAttachment ? sanitizeImageUrl(payload.invoiceAttachment) : void 0,
          notes: String(payload.notes || "").trim() || void 0,
          receiveLogs: [],
          createdBy: admin.email,
          createdAt: now,
          updatedAt: now
        },
        tx.session
      );
      tx.registerRollback(async () => {
        await purchaseRepository.deleteById(po.id);
      });
      if (paidAmount > 0) {
        const pay = await supplierPaymentRepository.create(
          {
            id: `spay-${crypto14.randomUUID().slice(0, 8)}`,
            wholesalerId: wholesaler.id,
            purchaseId: po.id,
            purchaseNumber: po.purchaseNumber,
            amount: paidAmount,
            paymentMethod: payload.paymentMethod || "Bank Transfer",
            reference: payload.paymentReference?.trim() || void 0,
            paymentDate: now,
            note: `Initial payment recorded on ${po.purchaseNumber}`,
            recordedBy: admin.email,
            createdAt: now
          },
          tx.session
        );
        tx.registerRollback(async () => {
          await supplierPaymentRepository.deleteById(pay.id);
        });
      }
      return po;
    });
    await auditLogRepository.record({
      id: `log-${crypto14.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "PURCHASE_CREATED",
      target: `${created.purchaseNumber} \xB7 ${wholesaler.name} (\u09F3${created.totalCost.toLocaleString()})`,
      timestamp: now
    });
    return { purchase: created };
  },
  async updatePurchase(id, payload, admin) {
    const existing = await purchaseRepository.findById(id);
    if (!existing) throw new HttpError(404, "Purchase order not found.");
    if (existing.status === "Received" && payload.items) {
      throw new HttpError(400, "Cannot alter line items on an already received purchase order.");
    }
    if (payload.status === "Cancelled") {
      const anyReceived = existing.items.some((i) => i.receivedQuantity > 0);
      if (anyReceived) {
        throw new HttpError(400, "Cannot cancel a purchase order that already has received inventory.");
      }
    }
    let nextItems = existing.items;
    if (payload.items && ["Draft", "Pending"].includes(existing.status)) {
      const products = await productRepository.findAll();
      const byId = new Map(products.map((p) => [p.id, p]));
      nextItems = await resolvePurchaseItems(payload.items, byId);
    }
    const subtotal = Math.round(nextItems.reduce((sum, i) => sum + i.totalCost, 0) * 100) / 100;
    const additionalCost = payload.additionalCost !== void 0 ? Math.max(0, Math.round(Number(payload.additionalCost) * 100) / 100) : existing.additionalCost;
    const totalCost = Math.round((subtotal + additionalCost) * 100) / 100;
    let nextStatus = existing.status;
    if (payload.status === "Pending" && existing.status === "Draft") nextStatus = "Pending";
    else if (payload.status === "Draft" && existing.status === "Pending") nextStatus = "Draft";
    else if (payload.status === "Cancelled") nextStatus = "Cancelled";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updated = await purchaseRepository.updateById(id, {
      status: nextStatus,
      items: nextItems,
      subtotal,
      additionalCost,
      totalCost,
      invoiceNumber: payload.invoiceNumber !== void 0 ? payload.invoiceNumber.trim() || void 0 : existing.invoiceNumber,
      invoiceAttachment: payload.invoiceAttachment !== void 0 ? sanitizeImageUrl(payload.invoiceAttachment) || void 0 : existing.invoiceAttachment,
      notes: payload.notes !== void 0 ? payload.notes.trim() || void 0 : existing.notes,
      updatedAt: now
    });
    await auditLogRepository.record({
      id: `log-${crypto14.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: "PURCHASE_UPDATED",
      target: `${updated.purchaseNumber} -> ${updated.status}`,
      timestamp: now
    });
    return { purchase: updated };
  },
  /**
   * Atomically receives full or partial quantities from a Purchase Order into sellable inventory.
   * Guarded by concurrency lock so simultaneous submissions cannot double-receive the same units.
   */
  async receivePurchaseItems(purchaseId, payload, admin) {
    return withConcurrencyLock(`purchase-receive:${purchaseId}`, async () => {
      const purchase = await purchaseRepository.findById(purchaseId);
      if (!purchase) throw new HttpError(404, "Purchase order not found.");
      if (purchase.status === "Cancelled") {
        throw new HttpError(400, "Cannot receive stock for a cancelled purchase order.");
      }
      if (purchase.status === "Received") {
        throw new HttpError(409, `Purchase order ${purchase.purchaseNumber} has already been fully received.`);
      }
      const receiveMap = /* @__PURE__ */ new Map();
      if (payload.items && payload.items.length > 0) {
        for (const row of payload.items) {
          const qty = Math.floor(Number(row.quantity || 0));
          if (qty < 0) throw new HttpError(400, "Receive quantity cannot be negative.");
          if (qty > 0) {
            receiveMap.set(row.variantId, (receiveMap.get(row.variantId) || 0) + qty);
          }
        }
      } else {
        for (const item of purchase.items) {
          const rem = Math.max(0, item.orderedQuantity - item.receivedQuantity);
          if (rem > 0) receiveMap.set(item.variantId, rem);
        }
      }
      if (receiveMap.size === 0) {
        throw new HttpError(400, "Specify at least one positive quantity to receive.");
      }
      const receiveList = [];
      for (const [variantId, qty] of receiveMap.entries()) {
        const line = purchase.items.find((i) => i.variantId === variantId);
        if (!line) {
          throw new HttpError(
            400,
            `Variant "${variantId}" is not part of purchase ${purchase.purchaseNumber}.`
          );
        }
        const remainingToReceive = Math.max(0, line.orderedQuantity - line.receivedQuantity);
        if (qty > remainingToReceive) {
          throw new HttpError(
            400,
            `Cannot receive ${qty} units of ${line.sku}; only ${remainingToReceive} unit(s) remain unreceived.`
          );
        }
        receiveList.push({ item: line, qty });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const updatedPurchase = await mongoLifecycle.runTransaction(async (tx) => {
        const receivedSummary = [];
        const createdLots = [];
        for (const { item, qty } of receiveList) {
          const adj = await productRepository.atomicAdjustVariantStock(
            item.productId,
            item.variantId,
            qty,
            { session: tx.session }
          );
          if (!adj) {
            throw new HttpError(404, `Product variant ${item.sku} no longer exists.`);
          }
          tx.registerRollback(async () => {
            await productRepository.atomicAdjustVariantStock(
              item.productId,
              item.variantId,
              -qty,
              { allowClampToZero: true }
            );
          });
          const txId = `inv-${crypto14.randomUUID().slice(0, 8)}`;
          await inventoryTransactionRepository.record(
            {
              id: txId,
              productId: item.productId,
              productName: item.productName,
              variantId: item.variantId,
              sku: item.sku,
              color: item.color,
              size: item.size,
              transactionType: "Purchase Received",
              quantityAdded: qty,
              quantityDeducted: 0,
              delta: qty,
              previousStock: adj.previousStock,
              newStock: adj.newStock,
              relatedPurchaseId: purchase.id,
              wholesalerId: purchase.wholesalerId,
              unitCost: item.unitCost,
              reason: `Purchase Received (${purchase.purchaseNumber}) from ${purchase.wholesalerName}`,
              notes: payload.note?.trim() || void 0,
              actor: admin.email,
              createdAt: now
            },
            tx.session
          );
          tx.registerRollback(async () => {
            await inventoryTransactionRepository.deleteById(txId);
          });
          createdLots.push({
            id: `lot-${crypto14.randomUUID().slice(0, 8)}`,
            purchaseId: purchase.id,
            purchaseNumber: purchase.purchaseNumber,
            wholesalerId: purchase.wholesalerId,
            wholesalerName: purchase.wholesalerName,
            productId: item.productId,
            variantId: item.variantId,
            sku: item.sku,
            unitCost: item.unitCost,
            originalQuantity: qty,
            remainingQuantity: qty,
            soldQuantity: 0,
            returnedQuantity: 0,
            receivedAt: now
          });
          receivedSummary.push({
            productId: item.productId,
            variantId: item.variantId,
            sku: item.sku,
            quantity: qty,
            unitCost: item.unitCost
          });
        }
        await purchaseLotRepository.createMany(createdLots, tx.session);
        tx.registerRollback(async () => {
          await purchaseLotRepository.deleteByIds(createdLots.map((l) => l.id));
        });
        const nextItems = purchase.items.map((item) => {
          const add = receiveMap.get(item.variantId) || 0;
          return {
            ...item,
            receivedQuantity: item.receivedQuantity + add
          };
        });
        const allReceived = nextItems.every((i) => i.receivedQuantity >= i.orderedQuantity);
        const nextStatus = allReceived ? "Received" : "Partially Received";
        const nextLogs = [
          ...purchase.receiveLogs || [],
          {
            id: `rcv-${crypto14.randomUUID().slice(0, 8)}`,
            receivedAt: now,
            receivedBy: admin.email,
            note: payload.note?.trim() || void 0,
            items: receivedSummary
          }
        ];
        const saved = await purchaseRepository.updateById(
          purchase.id,
          {
            status: nextStatus,
            items: nextItems,
            receiveLogs: nextLogs,
            updatedAt: now
          },
          tx.session
        );
        tx.registerRollback(async () => {
          await purchaseRepository.updateById(purchase.id, {
            status: purchase.status,
            items: purchase.items,
            receiveLogs: purchase.receiveLogs,
            updatedAt: purchase.updatedAt
          });
        });
        return saved;
      });
      await auditLogRepository.record({
        id: `log-${crypto14.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: "PURCHASE_STOCK_RECEIVED",
        target: `${updatedPurchase.purchaseNumber} -> ${updatedPurchase.status}`,
        timestamp: now
      });
      return { purchase: updatedPurchase };
    });
  }
};

// server/controllers/erpController.ts
var erpController = {
  // Public Storefront Combos
  listPublicCombos: asyncHandler(async (req, res) => {
    const featuredOnly = req.query.featured === "true";
    const result = await comboService.listStorefrontCombos(featuredOnly);
    res.json(result);
  }),
  getPublicComboDetail: asyncHandler(async (req, res) => {
    const result = await comboService.getComboBySlugOrId(String(req.params.slug || ""));
    res.json(result);
  }),
  // Admin Combos CRUD
  listAdminCombos: asyncHandler(async (_req, res) => {
    const result = await comboService.listAdminCombos();
    res.json(result);
  }),
  createCombo: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = comboUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid combo configuration.", details: parsed.error.flatten() });
      return;
    }
    const result = await comboService.createCombo(parsed.data, admin);
    res.status(201).json(result);
  }),
  updateCombo: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = comboUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid combo configuration.", details: parsed.error.flatten() });
      return;
    }
    const result = await comboService.updateCombo(String(req.params.id || ""), parsed.data, admin);
    res.json(result);
  }),
  deleteCombo: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await comboService.deleteCombo(String(req.params.id || ""), admin);
    res.json(result);
  }),
  // Admin Order Detail (Customer + Shipping/Billing + Combo Breakdown + Status Audit History)
  getAdminOrderDetail: asyncHandler(async (req, res) => {
    const result = await orderService.getAdminOrderDetail(String(req.params.id || ""));
    res.json(result);
  }),
  // Wholesalers & Clickable Wholesaler Profile + Payment Ledger
  listWholesalers: asyncHandler(async (req, res) => {
    const search = req.query.search ? String(req.query.search) : void 0;
    const result = await wholesaleService.listWholesalers(search);
    res.json(result);
  }),
  createWholesaler: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = wholesalerUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid wholesaler details.", details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.createWholesaler(parsed.data, admin);
    res.status(201).json(result);
  }),
  updateWholesaler: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = wholesalerUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid wholesaler details.", details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.updateWholesaler(
      String(req.params.id || ""),
      parsed.data,
      admin
    );
    res.json(result);
  }),
  deleteWholesaler: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const result = await wholesaleService.deleteWholesaler(String(req.params.id || ""), admin);
    res.json(result);
  }),
  getWholesalerProfile: asyncHandler(async (req, res) => {
    const result = await wholesaleService.getWholesalerProfile(String(req.params.id || ""));
    res.json(result);
  }),
  recordSupplierPayment: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = supplierPaymentSchema2.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid supplier payment payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.recordSupplierPayment(
      String(req.params.id || ""),
      parsed.data,
      admin
    );
    res.status(201).json(result);
  }),
  // Purchase Orders & Atomic Receiving
  listPurchases: asyncHandler(async (req, res) => {
    const result = await wholesaleService.listPurchases({
      wholesalerId: req.query.wholesalerId ? String(req.query.wholesalerId) : void 0,
      status: req.query.status ? String(req.query.status) : void 0,
      search: req.query.search ? String(req.query.search) : void 0
    });
    res.json(result);
  }),
  getPurchaseDetail: asyncHandler(async (req, res) => {
    const result = await wholesaleService.getPurchaseDetail(String(req.params.id || ""));
    res.json(result);
  }),
  createPurchase: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = purchaseUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid purchase order payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.createPurchase(parsed.data, admin);
    res.status(201).json(result);
  }),
  updatePurchase: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = purchasePatchSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid purchase update payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.updatePurchase(
      String(req.params.id || ""),
      parsed.data,
      admin
    );
    res.json(result);
  }),
  receivePurchase: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = receivePurchaseSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid stock receiving payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.receivePurchaseItems(
      String(req.params.id || ""),
      parsed.data,
      admin
    );
    res.json(result);
  }),
  // Inventory Overview & Immutable Transaction Ledger
  getInventoryOverview: asyncHandler(async (req, res) => {
    const result = await inventoryLedgerService.getInventoryOverview({
      search: req.query.search ? String(req.query.search) : void 0,
      status: req.query.status ? String(req.query.status) : void 0
    });
    res.json(result);
  }),
  listInventoryTransactions: asyncHandler(async (req, res) => {
    const limit = req.query.limit ? Number.parseInt(String(req.query.limit), 10) : 300;
    const result = await inventoryLedgerService.listTransactions({
      productId: req.query.productId ? String(req.query.productId) : void 0,
      variantId: req.query.variantId ? String(req.query.variantId) : void 0,
      transactionType: req.query.transactionType ? String(req.query.transactionType) : void 0,
      from: req.query.from ? String(req.query.from) : void 0,
      to: req.query.to ? String(req.query.to) : void 0,
      limit: Number.isFinite(limit) && limit > 0 ? Math.min(2e3, limit) : 300
    });
    res.json(result);
  }),
  recordInventoryMovement: asyncHandler(async (req, res) => {
    const admin = req.adminUser;
    const parsed = inventoryMovementSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid inventory movement payload.", details: parsed.error.flatten() });
      return;
    }
    const result = await inventoryLedgerService.recordMovement(parsed.data, admin);
    res.status(201).json(result);
  })
};

// server/controllers/orderController.ts
var orderController = {
  createOrder: asyncHandler(async (req, res) => {
    const parsed = createOrderSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Please complete all required shipping and item details." });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, "customer");
    const result = await orderService.createOrder(parsed.data, {
      customerUserId: customerSession?.subjectId || null,
      baseUrl: getSafeBaseUrl(req)
    });
    if (result.duplicate) {
      res.status(200).json({ order: result.order, duplicate: true });
      return;
    }
    res.status(201).json({
      order: result.order,
      deliveryConfirmToken: result.deliveryConfirmToken,
      emailStatus: result.emailStatus
    });
  }),
  trackOrder: asyncHandler(async (req, res) => {
    const num = String(req.params.orderNumber || "").trim().toUpperCase();
    const order = await orderRepository.findByOrderNumber(num);
    if (!order) {
      res.status(404).json({ error: "No order found with that order number." });
      return;
    }
    const [customerSession, adminSession] = await Promise.all([
      resolveSessionFromRequest(req, "customer"),
      resolveSessionFromRequest(req, "admin")
    ]);
    const confirmToken = (typeof req.query.token === "string" ? req.query.token : "") || (typeof req.headers["x-delivery-token"] === "string" ? req.headers["x-delivery-token"] : "");
    const isAuthorizedOwner = Boolean(
      adminSession || customerSession && (order.userId && customerSession.subjectId === order.userId || customerSession.email.toLowerCase() === order.customerEmail.toLowerCase())
    );
    const tracked = await orderService.buildTrackedOrderPayload(
      order,
      getSafeBaseUrl(req),
      void 0,
      isAuthorizedOwner,
      confirmToken
    );
    res.json({ order: tracked });
  }),
  confirmDelivery: asyncHandler(async (req, res) => {
    const num = String(req.params.orderNumber || "").trim().toUpperCase();
    const parsedBody = confirmDeliverySchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsedBody.success) {
      res.status(400).json({ error: "Invalid delivery confirmation payload." });
      return;
    }
    const confirmToken = parsedBody.data.confirmToken || (typeof req.query.token === "string" ? req.query.token : void 0) || (typeof req.headers["x-delivery-token"] === "string" ? req.headers["x-delivery-token"] : void 0);
    const [customerSession, adminSession] = await Promise.all([
      resolveSessionFromRequest(req, "customer"),
      resolveSessionFromRequest(req, "admin")
    ]);
    let authorizedAdmin = null;
    if (adminSession) {
      const admin = await adminUserRepository.findById(adminSession.subjectId);
      if (admin && admin.active && hasPermission(admin.role, "orders:write")) {
        authorizedAdmin = admin;
      }
    }
    const result = await orderService.confirmDeliveryByCustomer({
      orderNumber: num,
      baseUrl: getSafeBaseUrl(req),
      confirmToken,
      customerSession,
      adminUser: authorizedAdmin
    });
    res.json(result);
  })
};

// server/controllers/storefrontController.ts
var storefrontController = {
  getV1Health: asyncHandler(async (req, res) => {
    const payload = await buildPublicHealth(req);
    res.status(payload.ok ? 200 : 503).json(payload);
  }),
  getLegacyHealth: asyncHandler(async (_req, res) => {
    res.status(200).json(buildBasicApiHealth());
  }),
  getDatabaseHealth: asyncHandler(async (req, res) => {
    const payload = await buildDatabaseHealth(req);
    res.status(payload.ok ? 200 : 503).json(payload);
  }),
  getBootstrap: asyncHandler(async (req, res) => {
    const payload = await catalogService.getStorefrontBootstrap();
    let currentCustomer = null;
    try {
      const session = await resolveSessionFromRequest(req, "customer");
      if (session) {
        const user = await userRepository.findById(session.subjectId);
        if (user && user.status !== "Suspended") {
          currentCustomer = toPublicCustomer(user);
        }
      }
    } catch {
      currentCustomer = null;
    }
    res.json({ ...payload, currentCustomer });
  }),
  listCategories: asyncHandler(async (_req, res) => {
    const payload = await catalogService.listActiveCategories();
    res.json(payload);
  }),
  listProducts: asyncHandler(async (req, res) => {
    const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || "100"), 10) || 100));
    const result = await catalogService.queryProducts({
      q: String(req.query.q || "").trim() || void 0,
      category: String(req.query.category || "").trim() || void 0,
      subcategory: String(req.query.subcategory || "").trim() || void 0,
      brand: String(req.query.brand || "").trim() || void 0,
      size: String(req.query.size || "").trim() || void 0,
      color: String(req.query.color || "").trim() || void 0,
      minPrice: req.query.minPrice ? Number(req.query.minPrice) : void 0,
      maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : void 0,
      minRating: req.query.minRating ? Number(req.query.minRating) : void 0,
      sort: String(req.query.sort || "featured").trim().toLowerCase(),
      page,
      limit
    });
    res.json({ products: result.items, pagination: result.pagination });
  }),
  getProductDetail: asyncHandler(async (req, res) => {
    const payload = await catalogService.getProductDetail(String(req.params.slug || ""));
    res.json(payload);
  }),
  listReviews: asyncHandler(async (req, res) => {
    const productId = req.query.productId ? String(req.query.productId).trim() : void 0;
    const payload = await catalogService.listApprovedReviews(productId);
    res.json(payload);
  }),
  getInventoryByProduct: asyncHandler(async (req, res) => {
    const payload = await catalogService.getPublicInventory(String(req.params.productId || ""));
    res.json(payload);
  }),
  getCms: asyncHandler(async (_req, res) => {
    const payload = await catalogService.getPublicCms();
    res.json(payload);
  }),
  getContact: asyncHandler(async (_req, res) => {
    const payload = await catalogService.getPublicContact();
    res.json(payload);
  }),
  getAnnouncements: asyncHandler(async (_req, res) => {
    const payload = await catalogService.getPublicAnnouncements();
    res.json(payload);
  }),
  getPopups: asyncHandler(async (_req, res) => {
    const payload = await catalogService.getPublicPopups();
    res.json(payload);
  }),
  getCart: asyncHandler(async (req, res) => {
    const sessionId = String(req.query.sessionId || req.headers["x-cart-session"] || "").trim();
    if (!sessionId) {
      res.json({ cart: null });
      return;
    }
    const cart = await cartRepository.findBySessionId(sessionId);
    res.json({ cart });
  }),
  syncCart: asyncHandler(async (req, res) => {
    const parsed = cartSyncSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid cart synchronization payload." });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, "customer");
    const existing = await cartRepository.findBySessionId(parsed.data.sessionId);
    const saved = await cartRepository.upsert({
      sessionId: parsed.data.sessionId,
      email: customerSession?.email || parsed.data.email?.toLowerCase() || existing?.email,
      items: parsed.data.items,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      converted: false
    });
    res.json({ cart: saved });
  }),
  submitReview: asyncHandler(async (req, res) => {
    const parsed = reviewSchema2.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Please complete your name, rating, title, and review comment." });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, "customer");
    const result = await catalogService.submitReview(
      String(req.params.id || ""),
      parsed.data,
      customerSession
    );
    res.status(201).json(result);
  }),
  recordVisit: asyncHandler(async (req, res) => {
    const parsed = trackVisitSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid tracking payload." });
      return;
    }
    const result = await adminOpsService.recordVisit(parsed.data);
    res.json(result);
  }),
  recordEvent: asyncHandler(async (req, res) => {
    const parsed = trackEventSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid event payload." });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, "customer");
    const result = await adminOpsService.recordBehaviorEvent(parsed.data, customerSession);
    res.json(result);
  }),
  validateCoupon: asyncHandler(async (req, res) => {
    const code = String(req.body?.code || "").trim().toUpperCase();
    const subtotal = Number(req.body?.subtotal || 0);
    const customerSession = await resolveSessionFromRequest(req, "customer");
    const bodyEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : void 0;
    try {
      const result = await adminOpsService.validateCoupon(code, subtotal, {
        email: customerSession?.email || bodyEmail,
        userId: customerSession?.subjectId || null
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        valid: false,
        error: err instanceof Error ? err.message : "Invalid coupon code."
      });
    }
  }),
  subscribeNewsletter: asyncHandler(async (req, res) => {
    const result = await adminOpsService.subscribeNewsletter(
      String(req.body?.email || ""),
      req.body?.source ? String(req.body.source) : void 0
    );
    res.json(result);
  })
};

// server/routes/v1Router.ts
function createBusinessApiRouter(limiters, options = {}) {
  const router = Router();
  const { authLimiter, writeLimiter, trackLimiter } = limiters;
  if (options.legacyMode) {
    router.use((req, res, next) => {
      res.setHeader("X-API-Version", "v1-compat");
      res.setHeader("X-Canonical-Path", `/api/v1${req.path}`);
      next();
    });
  } else {
    router.use((_req, res, next) => {
      res.setHeader("X-API-Version", "v1");
      next();
    });
  }
  if (options.legacyMode) {
    router.get("/health", storefrontController.getLegacyHealth);
  } else {
    router.get("/health", storefrontController.getV1Health);
  }
  router.get("/health/db", storefrontController.getDatabaseHealth);
  router.get("/admin/system-health", requireAdmin("analytics:read"), adminController.getSystemHealth);
  router.get("/storefront/bootstrap", storefrontController.getBootstrap);
  router.get("/categories", storefrontController.listCategories);
  router.get("/products", storefrontController.listProducts);
  router.get("/products/:slug", storefrontController.getProductDetail);
  router.get("/combos", erpController.listPublicCombos);
  router.get("/combos/:slug", erpController.getPublicComboDetail);
  router.get("/reviews", storefrontController.listReviews);
  router.post("/products/:id/reviews", writeLimiter, storefrontController.submitReview);
  router.get("/inventory/:productId", storefrontController.getInventoryByProduct);
  router.get("/cms", storefrontController.getCms);
  router.get("/contact", storefrontController.getContact);
  router.get("/announcements", storefrontController.getAnnouncements);
  router.get("/popups", storefrontController.getPopups);
  router.get("/cart", storefrontController.getCart);
  router.put("/cart", writeLimiter, storefrontController.syncCart);
  router.post("/track/visit", trackLimiter, storefrontController.recordVisit);
  router.post("/track/event", trackLimiter, storefrontController.recordEvent);
  router.post("/auth/register", authLimiter, authController.registerCustomer);
  router.post("/auth/login", authLimiter, authController.loginCustomer);
  router.post("/auth/logout", authController.logout);
  router.post("/auth/forgot-password", authLimiter, authController.forgotPassword);
  router.post("/auth/reset-password", authLimiter, authController.resetPassword);
  router.put("/auth/change-password", authLimiter, requireCustomer, authController.changePassword);
  router.get("/auth/me", requireCustomer, authController.getCustomerMe);
  router.get("/auth/wishlist", requireCustomer, authController.getCustomerWishlist);
  router.put("/auth/wishlist", requireCustomer, authController.updateCustomerWishlist);
  router.get("/wishlist", requireCustomer, authController.getCustomerWishlist);
  router.put("/wishlist", requireCustomer, authController.updateCustomerWishlist);
  router.put("/auth/addresses", requireCustomer, authController.updateCustomerAddresses);
  router.put("/auth/profile", requireCustomer, authController.updateCustomerProfile);
  router.post("/coupons/validate", writeLimiter, storefrontController.validateCoupon);
  router.post("/orders", writeLimiter, orderController.createOrder);
  router.get("/orders/track/:orderNumber", authLimiter, orderController.trackOrder);
  router.post("/orders/:orderNumber/confirm-delivery", writeLimiter, orderController.confirmDelivery);
  router.post("/newsletter", writeLimiter, storefrontController.subscribeNewsletter);
  router.get("/admin/auth/status", authController.getAdminAuthStatus);
  router.post("/admin/auth/claim", authLimiter, authController.claimSuperAdmin);
  router.post("/admin/auth/login", authLimiter, authController.loginAdmin);
  router.post("/admin/auth/logout", authController.logout);
  router.get("/admin/auth/me", requireAdmin(), authController.getAdminMe);
  router.get("/admin/analytics/overview", requireAdmin("analytics:read"), adminController.getOverviewAnalytics);
  router.get("/admin/analytics/traffic", requireAdmin("analytics:read"), adminController.getTrafficAnalytics);
  router.get("/admin/analytics/behavior", requireAdmin("analytics:read"), adminController.getBehaviorAnalytics);
  router.get("/admin/analytics/variants", requireAdmin("analytics:read"), adminController.getVariantAnalytics);
  router.get("/admin/catalog", requireAdmin("analytics:read"), adminController.getCatalog);
  router.get("/admin/uploads", requireAdmin("products:write"), adminController.listUploads);
  router.post(
    "/admin/uploads",
    writeLimiter,
    requireAdmin("products:write"),
    express.json({ limit: "8mb" }),
    adminController.uploadImage
  );
  router.delete("/admin/uploads/:id", requireAdmin("products:write"), adminController.deleteUpload);
  router.post("/admin/products", requireAdmin("products:write"), adminController.createProduct);
  router.put("/admin/products/:id", requireAdmin("products:write"), adminController.updateProduct);
  router.delete("/admin/products/:id", requireAdmin("products:write"), adminController.deleteProduct);
  router.get("/admin/categories", requireAdmin("analytics:read"), adminController.listCategories);
  router.post("/admin/categories", requireAdmin("categories:write"), adminController.createCategory);
  router.put("/admin/categories/:id", requireAdmin("categories:write"), adminController.updateCategory);
  router.delete("/admin/categories/:id", requireAdmin("categories:write"), adminController.deleteCategory);
  router.get("/admin/combos", requireAdmin("analytics:read"), erpController.listAdminCombos);
  router.post("/admin/combos", requireAdmin("combos:write"), erpController.createCombo);
  router.put("/admin/combos/:id", requireAdmin("combos:write"), erpController.updateCombo);
  router.delete("/admin/combos/:id", requireAdmin("combos:write"), erpController.deleteCombo);
  router.get("/admin/orders", requireAdmin("orders:read"), adminController.listOrders);
  router.get("/admin/orders/:id", requireAdmin("orders:read"), erpController.getAdminOrderDetail);
  router.patch("/admin/orders/:id/status", requireAdmin("orders:write"), adminController.updateOrderStatus);
  router.patch("/admin/orders/:id/payment", requireAdmin("payments:verify"), adminController.verifyOrderPayment);
  router.get("/admin/inventory", requireAdmin("analytics:read"), adminController.getInventory);
  router.post("/admin/inventory/adjust", requireAdmin("inventory:write"), adminController.adjustInventory);
  router.get("/admin/inventory/overview", requireAdmin("analytics:read"), erpController.getInventoryOverview);
  router.get("/admin/inventory/transactions", requireAdmin("analytics:read"), erpController.listInventoryTransactions);
  router.post("/admin/inventory/movements", requireAdmin("inventory:write"), erpController.recordInventoryMovement);
  router.get("/admin/wholesalers", requireAdmin("wholesalers:read"), erpController.listWholesalers);
  router.post("/admin/wholesalers", requireAdmin("wholesalers:write"), erpController.createWholesaler);
  router.put("/admin/wholesalers/:id", requireAdmin("wholesalers:write"), erpController.updateWholesaler);
  router.delete("/admin/wholesalers/:id", requireAdmin("wholesalers:write"), erpController.deleteWholesaler);
  router.get("/admin/wholesalers/:id/profile", requireAdmin("wholesalers:read"), erpController.getWholesalerProfile);
  router.post("/admin/wholesalers/:id/payments", requireAdmin("wholesalers:write"), erpController.recordSupplierPayment);
  router.get("/admin/purchases", requireAdmin("wholesalers:read"), erpController.listPurchases);
  router.get("/admin/purchases/:id", requireAdmin("wholesalers:read"), erpController.getPurchaseDetail);
  router.post("/admin/purchases", requireAdmin("wholesalers:write"), erpController.createPurchase);
  router.put("/admin/purchases/:id", requireAdmin("wholesalers:write"), erpController.updatePurchase);
  router.post("/admin/purchases/:id/receive", requireAdmin("wholesalers:write"), erpController.receivePurchase);
  router.get("/admin/customers", requireAdmin("customers:read"), adminController.listCustomers);
  router.patch("/admin/customers/:id", requireAdmin("customers:write"), adminController.updateCustomer);
  router.get("/admin/marketing", requireAdmin("analytics:read"), adminController.getMarketing);
  router.post("/admin/coupons", requireAdmin("marketing:write"), adminController.createCoupon);
  router.put("/admin/coupons/:id", requireAdmin("marketing:write"), adminController.updateCoupon);
  router.patch("/admin/coupons/:id", requireAdmin("marketing:write"), adminController.toggleCoupon);
  router.delete("/admin/coupons/:id", requireAdmin("marketing:write"), adminController.deleteCoupon);
  router.post("/admin/campaigns", requireAdmin("marketing:write"), adminController.createCampaign);
  router.post(
    "/admin/abandoned-carts/:sessionId/recover",
    requireAdmin("marketing:write"),
    adminController.recoverAbandonedCart
  );
  router.get("/admin/reviews", requireAdmin("reviews:read"), adminController.listReviews);
  router.patch("/admin/reviews/:id", requireAdmin("reviews:write"), adminController.moderateReview);
  router.get("/admin/contact", requireAdmin("analytics:read"), adminController.getContact);
  router.put("/admin/contact", requireAdmin("settings:write"), adminController.updateContact);
  router.get("/admin/announcements", requireAdmin("analytics:read"), adminController.getAnnouncement);
  router.put("/admin/announcements", requireAdmin("marketing:write"), adminController.updateAnnouncement);
  router.get("/admin/popups", requireAdmin("analytics:read"), adminController.listPopups);
  router.patch("/admin/popups/global", requireAdmin("marketing:write"), adminController.setPopupGlobal);
  router.post("/admin/popups", requireAdmin("marketing:write"), adminController.createPopup);
  router.put("/admin/popups/:id", requireAdmin("marketing:write"), adminController.updatePopup);
  router.delete("/admin/popups/:id", requireAdmin("marketing:write"), adminController.deletePopup);
  router.get("/admin/settings", requireAdmin("analytics:read"), adminController.getSettings);
  router.put("/admin/settings", requireAdmin("settings:write"), adminController.updateSettings);
  router.post("/admin/email/test", requireAdmin("settings:write"), adminController.sendTestEmail);
  router.post("/admin/team", requireAdmin("team:write"), adminController.createTeamMember);
  router.get("/admin/reports/export", requireAdmin("reports:export"), adminController.exportReport);
  return router;
}

// server/app.ts
function createApp() {
  const serverConfig = getServerConfig();
  const app = express2();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(requestIdMiddleware);
  app.use(helmetMiddleware);
  app.use(compressionMiddleware);
  app.use(apiRequestLoggerMiddleware);
  const defaultJsonParser = express2.json({ limit: "2mb" });
  app.use((req, res, next) => {
    if (req.path === "/api/admin/uploads" || req.path === "/api/v1/admin/uploads") {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });
  app.use((req, res, next) => {
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (req.path.startsWith("/api/admin") || req.path.startsWith("/api/v1/admin") || req.path.startsWith("/api/auth") || req.path.startsWith("/api/v1/auth") || req.path.startsWith("/api/v1/mobile/auth")) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
      res.setHeader("Pragma", "no-cache");
    }
    next();
  });
  app.use("/api", createMobileCorsMiddleware(getSafeBaseUrl));
  app.use(
    "/api",
    createRateLimiter(
      serverConfig.security.rateLimitMaxRequests,
      serverConfig.security.rateLimitWindowMs
    )
  );
  app.use("/api", async (req, _res, next) => {
    if (req.path === "/health") {
      next();
      return;
    }
    try {
      await db.ensureInitialized();
      next();
    } catch (err) {
      next(err);
    }
  });
  app.use("/api", requireDatabaseReady);
  const limiters = {
    authLimiter: createRateLimiter(30, 6e4),
    writeLimiter: createRateLimiter(60, 6e4),
    trackLimiter: createRateLimiter(240, 6e4)
  };
  registerSeoAndStaticRoutes(app);
  registerMobileApi({
    app,
    getSafeBaseUrl,
    authLimiter: limiters.authLimiter,
    writeLimiter: limiters.writeLimiter,
    requireCustomer,
    requireAdmin,
    toPublicCustomer,
    logAdminAction: async (email, role, action, target) => {
      await auditLogRepository.record({
        id: `log-${crypto15.randomUUID().slice(0, 8)}`,
        adminEmail: email,
        adminRole: role,
        action,
        target,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
    },
    onCustomerRegistered: async (user, baseUrl) => {
      const settings = await storeSettingsRepository.get();
      const [welcomeRes, adminAlertRes] = await Promise.all([
        sendWelcomeEmail({ name: user.name, email: user.email }, settings, baseUrl),
        sendAdminNotificationEmail(
          {
            type: "new_customer",
            customerName: user.name,
            customerEmail: user.email,
            customerPhone: user.phone
          },
          settings,
          baseUrl
        )
      ]);
      await Promise.all([
        notificationRepository.record({
          id: `ntf-${crypto15.randomUUID().slice(0, 8)}`,
          channel: "Email",
          category: "Account",
          recipient: welcomeRes.recipient,
          subject: welcomeRes.subject,
          message: welcomeRes.textBody,
          status: welcomeRes.status,
          provider: "resend",
          messageId: welcomeRes.messageId,
          error: welcomeRes.error,
          createdAt: welcomeRes.sentAt
        }),
        notificationRepository.record({
          id: `ntf-${crypto15.randomUUID().slice(0, 8)}`,
          channel: "Email",
          category: "Admin Alert",
          recipient: adminAlertRes.recipient,
          subject: adminAlertRes.subject,
          message: adminAlertRes.textBody,
          status: adminAlertRes.status,
          provider: "resend",
          messageId: adminAlertRes.messageId,
          error: adminAlertRes.error,
          createdAt: adminAlertRes.sentAt
        })
      ]);
      return { status: welcomeRes.status };
    }
  });
  app.use("/api/v1", createBusinessApiRouter(limiters, { legacyMode: false }));
  app.use("/api", createBusinessApiRouter(limiters, { legacyMode: true }));
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  app.use(apiErrorHandler);
  return app;
}

// server/vercelEntry.ts
var cachedApp = null;
function getApp() {
  if (!cachedApp) {
    const envValidation = validateServerEnv();
    if (!envValidation.ok) {
      throw new Error(`Invalid server configuration: ${envValidation.errors.join("; ")}`);
    }
    for (const warning of envValidation.warnings) {
      logStructured("warn", warning);
    }
    cachedApp = createApp();
  }
  return cachedApp;
}
async function handler(req, res) {
  try {
    const app = getApp();
    await new Promise((resolve, reject) => {
      res.once("finish", resolve);
      res.once("close", resolve);
      app(
        req,
        res,
        (err) => {
          if (err) reject(err);
          else resolve();
        }
      );
    });
  } catch (err) {
    logStructured("error", "Vercel serverless request failed", {
      error: err instanceof Error ? err.message : String(err)
    });
    if (!res.headersSent) {
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          error: "Unable to initialize Brelvano store server."
        })
      );
    }
  }
}
export {
  handler as default
};
