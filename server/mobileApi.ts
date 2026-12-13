import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { getServerConfig } from '../config/env';
import { renderVirtualReceiptHtml, getReceiptFilename } from '../src/shared/receipt';
import type {
  AdminRole,
  Category,
  CustomerUser,
  MobileAppClientKey,
  MobileAppConfig,
  MobileAppPlatform,
  Order,
  Product,
  PublicCustomer,
  PublicMobileAppClientKey,
  StoreSettings,
} from '../src/shared/types';
import { db } from './db';
import {
  auditLogRepository,
  campaignRepository,
  categoryRepository,
  deviceTokenRepository,
  mobileApiKeyRepository,
  orderRepository,
  productRepository,
  reviewRepository,
  storeSettingsRepository,
  userRepository,
} from './repositories';
import { loginAttemptGuard } from './services/orderLifecycle';
import {
  MOBILE_SESSION_TTL_MS,
  createPersistedSession,
  hashPassword,
  resolveSessionFromRequest,
  revokePersistedSession,
  safeEqualString,
  stripDollarKeys,
  verifyPassword,
} from './security';
import type { AuthenticatedAdminRequest, AuthenticatedCustomerRequest } from './types';

const MAX_MOBILE_KEYS = 25;

export const DEFAULT_MOBILE_APP_CONFIG: MobileAppConfig = {
  enabled: true,
  requireApiKey: false,
  androidPackageName: 'com.brelvano.app',
  androidSha256Fingerprint: '',
  iosBundleId: 'com.brelvano.app',
  iosTeamId: '',
  deepLinkScheme: 'brelvano',
  androidStoreUrl: '',
  iosStoreUrl: '',
  minSupportedVersion: '1.0.0',
  latestVersion: '1.0.0',
  forceUpdate: false,
  maintenanceMode: false,
  maintenanceMessage: '',
};

export function getEffectiveMobileConfig(settings: StoreSettings): MobileAppConfig {
  return {
    ...DEFAULT_MOBILE_APP_CONFIG,
    ...(settings.mobileApp || {}),
  };
}

export function normalizeAssetUrl(rawUrl: string | undefined | null, baseUrl: string): string {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  if (/^(javascript|data|vbscript):/i.test(value)) return '';
  if (/^https?:\/\//i.test(value)) return value;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = value.startsWith('/') ? value : `/${value}`;
  return `${cleanBase}${cleanPath}`;
}

export function normalizeCategoryForMobile(category: Category, baseUrl: string): Category {
  return {
    ...category,
    image: category.image ? normalizeAssetUrl(category.image, baseUrl) : undefined,
    bannerImage: category.bannerImage ? normalizeAssetUrl(category.bannerImage, baseUrl) : undefined,
  };
}

export function normalizeProductForMobile(product: Product, baseUrl: string) {
  const totalStock = product.variants.reduce((sum, v) => sum + (v.available ? v.stock : 0), 0);
  const discountPercent =
    product.regularPrice > 0 && product.discountedPrice < product.regularPrice
      ? Math.round(((product.regularPrice - product.discountedPrice) / product.regularPrice) * 100)
      : 0;

  return {
    ...product,
    images: product.images.map((img) => normalizeAssetUrl(img, baseUrl)).filter(Boolean),
    variants: product.variants.map((v) => ({
      ...v,
      image: v.image ? normalizeAssetUrl(v.image, baseUrl) : undefined,
    })),
    totalStock,
    inStock: totalStock > 0,
    discountPercent,
  };
}

export function normalizeOrderForMobile(order: Order, baseUrl: string) {
  return {
    ...order,
    items: order.items.map((item) => ({
      ...item,
      image: normalizeAssetUrl(item.image, baseUrl),
    })),
    receiptUrl: `${baseUrl.replace(/\/+$/, '')}/api/v1/mobile/orders/${encodeURIComponent(order.orderNumber)}/receipt`,
  };
}

export function parseAllowedOrigins(envOrigins: string, requestBaseUrl: string): Set<string> {
  const allowed = new Set<string>();
  const addSafeOrigin = (candidate: string) => {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === '*') return;
    try {
      const parsed = new URL(trimmed);
      if (['https:', 'http:', 'capacitor:', 'ionic:', 'app:'].includes(parsed.protocol)) {
        allowed.add(`${parsed.protocol}//${parsed.host}`);
      }
    } catch {
      // Ignore malformed origin entries
    }
  };

  addSafeOrigin(requestBaseUrl);
  for (const entry of envOrigins.split(',')) {
    addSafeOrigin(entry);
  }
  return allowed;
}

export function isOriginAllowed(origin: string | undefined, allowlist: Set<string>): boolean {
  if (!origin) return false;
  const trimmed = origin.trim();
  if (!trimmed || trimmed === '*' || trimmed === 'null') return false;
  return allowlist.has(trimmed);
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('.')
      .slice(0, 3)
      .map((part) => {
        const n = Number.parseInt(part.replace(/[^0-9].*$/, ''), 10);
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

export function evaluateAppVersion(clientVersion: string | undefined, config: MobileAppConfig) {
  const cleanClient = String(clientVersion || '').trim();
  if (!cleanClient) {
    return {
      clientVersion: null,
      updateAvailable: false,
      forceUpdateRequired: false,
    };
  }
  const belowMin = compareSemver(cleanClient, config.minSupportedVersion || '1.0.0') < 0;
  const belowLatest = compareSemver(cleanClient, config.latestVersion || '1.0.0') < 0;
  return {
    clientVersion: cleanClient,
    updateAvailable: belowLatest,
    forceUpdateRequired: belowMin || (config.forceUpdate && belowLatest),
  };
}

export function hashMobileApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function generateMobileApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const rawKey = `brv_mob_${crypto.randomBytes(24).toString('hex')}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 14),
    keyHash: hashMobileApiKey(rawKey),
  };
}

export function verifyMobileApiKey(
  rawKey: string | undefined,
  storedKeys: MobileAppClientKey[],
  envApiKey = '',
): { valid: boolean; matchedKeyId?: string } {
  const candidate = String(rawKey || '').trim();
  if (!candidate) return { valid: false };

  const cleanEnv = envApiKey.trim();
  if (cleanEnv && safeEqualString(candidate, cleanEnv)) {
    return { valid: true, matchedKeyId: 'env' };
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

export function toPublicMobileKey(key: MobileAppClientKey): PublicMobileAppClientKey {
  return {
    id: key.id,
    name: key.name,
    platform: key.platform,
    keyPrefix: key.keyPrefix,
    active: key.active,
    createdAt: key.createdAt,
    lastUsedAt: key.lastUsedAt,
    createdBy: key.createdBy,
  };
}

export function sanitizeMobileAppConfigPatch(
  raw: Record<string, unknown>,
  current: MobileAppConfig,
): MobileAppConfig {
  const next: MobileAppConfig = { ...current };
  if (typeof raw.enabled === 'boolean') next.enabled = raw.enabled;
  if (typeof raw.requireApiKey === 'boolean') next.requireApiKey = raw.requireApiKey;
  if (typeof raw.forceUpdate === 'boolean') next.forceUpdate = raw.forceUpdate;
  if (typeof raw.maintenanceMode === 'boolean') next.maintenanceMode = raw.maintenanceMode;

  if (typeof raw.androidPackageName === 'string') {
    const val = raw.androidPackageName.trim().slice(0, 120);
    if (!val || /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(val)) {
      next.androidPackageName = val;
    }
  }
  if (typeof raw.androidSha256Fingerprint === 'string') {
    const val = raw.androidSha256Fingerprint.trim().toUpperCase().slice(0, 120);
    if (!val || /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(val)) {
      next.androidSha256Fingerprint = val;
    }
  }
  if (typeof raw.iosBundleId === 'string') {
    const val = raw.iosBundleId.trim().slice(0, 120);
    if (!val || /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(val)) {
      next.iosBundleId = val;
    }
  }
  if (typeof raw.iosTeamId === 'string') {
    const val = raw.iosTeamId.trim().toUpperCase().slice(0, 20);
    if (!val || /^[A-Z0-9]{6,15}$/.test(val)) {
      next.iosTeamId = val;
    }
  }
  if (typeof raw.deepLinkScheme === 'string') {
    const val = raw.deepLinkScheme.trim().toLowerCase().slice(0, 40);
    if (/^[a-z][a-z0-9+.-]{1,30}$/.test(val)) {
      next.deepLinkScheme = val;
    }
  }
  if (typeof raw.minSupportedVersion === 'string') {
    const val = raw.minSupportedVersion.trim().slice(0, 20);
    if (/^\d+\.\d+\.\d+$/.test(val)) next.minSupportedVersion = val;
  }
  if (typeof raw.latestVersion === 'string') {
    const val = raw.latestVersion.trim().slice(0, 20);
    if (/^\d+\.\d+\.\d+$/.test(val)) next.latestVersion = val;
  }
  if (typeof raw.androidStoreUrl === 'string') {
    const val = raw.androidStoreUrl.trim().slice(0, 300);
    if (!val || /^https:\/\//i.test(val)) next.androidStoreUrl = val;
  }
  if (typeof raw.iosStoreUrl === 'string') {
    const val = raw.iosStoreUrl.trim().slice(0, 300);
    if (!val || /^https:\/\//i.test(val)) next.iosStoreUrl = val;
  }
  if (typeof raw.maintenanceMessage === 'string') {
    next.maintenanceMessage = raw.maintenanceMessage.trim().slice(0, 240);
  }
  return next;
}

export function buildAndroidAssetLinks(config: MobileAppConfig) {
  if (!config.androidPackageName || !config.androidSha256Fingerprint) {
    return [];
  }
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: config.androidPackageName,
        sha256_cert_fingerprints: [config.androidSha256Fingerprint],
      },
    },
  ];
}

export function buildAppleAppSiteAssociation(config: MobileAppConfig) {
  const appId =
    config.iosTeamId && config.iosBundleId
      ? `${config.iosTeamId}.${config.iosBundleId}`
      : null;
  return {
    applinks: {
      apps: [],
      details: appId
        ? [
            {
              appID: appId,
              paths: ['/product/*', '/category/*', '/shop', '/track-order', '/account'],
            },
          ]
        : [],
    },
  };
}

export function buildMobileOpenApiSpec(baseUrl: string, brandName: string) {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return {
    openapi: '3.0.3',
    info: {
      title: `${brandName} Unified Storefront, Admin & Mobile App API (v1)`,
      version: '1.1.0',
      description:
        "Versioned REST API (`/api/v1/*`) backed by direct per-document MongoDB Atlas Mongoose repositories powering both the Brelvano Web Storefront, Admin Dashboard, and Mobile Apps (Flutter, Android, iOS, React Native). Legacy `/api/*` paths remain available via backward-compatible adapters.",
    },
    servers: [{ url: cleanBase, description: 'Brelvano Live Backend' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Customer or Admin Bearer token returned by /api/v1/auth/login or /api/v1/mobile/auth/login',
        },
        mobileApiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Mobile-Api-Key',
          description: 'Optional mobile client API key generated from Admin Settings',
        },
      },
    },
    paths: {
      '/api/v1/health': {
        get: { summary: 'Public minimal backend & MongoDB Atlas connectivity health check' },
      },
      '/api/v1/storefront/bootstrap': {
        get: { summary: 'Fetch active categories, products, approved reviews, active campaigns, and store settings' },
      },
      '/api/v1/products': {
        get: { summary: 'Paginated & filtered product catalog query (category, subcategory, brand, price, rating, sort)' },
      },
      '/api/v1/products/{slug}': {
        get: { summary: 'Product detail by slug or id with approved reviews and related items' },
      },
      '/api/v1/products/{id}/reviews': {
        post: { summary: 'Submit product review and recalculate aggregated rating stats' },
      },
      '/api/v1/auth/register': {
        post: { summary: 'Register customer account' },
      },
      '/api/v1/auth/login': {
        post: { summary: 'Sign in customer account with brute-force lockout protection' },
      },
      '/api/v1/auth/change-password': {
        put: { summary: 'Update signed-in customer password and rotate active session', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/categories': {
        get: { summary: 'List active storefront categories and subcategories' },
      },
      '/api/v1/cart': {
        get: { summary: 'Fetch active persisted shopping cart snapshot by sessionId' },
        put: { summary: 'Persist shopping cart snapshot to MongoDB' },
      },
      '/api/v1/wishlist': {
        get: { summary: 'Fetch customer saved wishlist product IDs', security: [{ bearerAuth: [] }] },
        put: { summary: 'Update customer saved wishlist product IDs', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/coupons/validate': {
        post: { summary: 'Validate promo coupon server-side (e.g. BRELVANO10)' },
      },
      '/api/v1/orders': {
        post: { summary: 'Create order transactionally with atomic variant stock deduction, idempotency, and server-side pricing' },
      },
      '/api/v1/orders/track/{orderNumber}': {
        get: { summary: 'Track live order status, courier tracking code, and timeline (email masked for unauthenticated callers)' },
      },
      '/api/v1/orders/{orderNumber}/confirm-delivery': {
        post: { summary: 'Customer delivery confirmation unlocking verified review eligibility' },
      },
      '/api/v1/admin/system-health': {
        get: { summary: 'Restricted admin diagnostics with live MongoDB Atlas ping, transaction capability, Cloudinary, and Resend status', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/admin/products': {
        post: { summary: 'Create catalog product (RBAC: products:write)', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/admin/orders': {
        get: { summary: 'List or paginate orders (RBAC: analytics:read)', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/admin/orders/{id}/status': {
        patch: { summary: 'Transition order status with state-machine enforcement & automatic restock (RBAC: orders:write)', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/admin/inventory/adjust': {
        post: { summary: 'Atomic variant stock adjustment & inventory transaction log (RBAC: inventory:write)', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/mobile/config': {
        get: { summary: 'Fetch mobile app handshake config, version check, payments, and endpoint manifest' },
      },
      '/api/v1/mobile/bootstrap': {
        get: { summary: "Fetch categories (including Women's 16 subcategories), active products, campaigns, and settings with absolute image URLs" },
      },
      '/api/v1/mobile/products': {
        get: { summary: 'Paginated mobile product catalog search & filtering' },
      },
      '/api/v1/mobile/products/{slugOrId}': {
        get: { summary: 'Single product details, variants, approved reviews, and related pieces' },
      },
      '/api/v1/mobile/auth/register': {
        post: { summary: 'Register customer account and receive a 30-day mobile Bearer token' },
      },
      '/api/v1/mobile/auth/login': {
        post: { summary: 'Sign in customer and receive a 30-day mobile Bearer token' },
      },
      '/api/v1/mobile/auth/refresh': {
        post: { summary: 'Rotate customer Bearer token for another 30 days', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/mobile/auth/me': {
        get: { summary: 'Fetch signed-in customer profile, addresses, wishlist, and order history', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/mobile/auth/logout': {
        post: { summary: 'Revoke active mobile session token', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/mobile/orders': {
        get: { summary: 'Fetch signed-in customer orders with receipt URLs', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/mobile/orders/{orderNumber}/receipt': {
        get: { summary: 'Fetch JSON or downloadable HTML Virtual Payment Receipt (?format=html)', security: [{ bearerAuth: [] }] },
      },
      '/api/v1/mobile/devices/register': {
        post: { summary: 'Register FCM / APNs push notification token for order & promo alerts' },
      },
      '/api/v1/mobile/devices/{token}': {
        delete: { summary: 'Unregister mobile push notification token on logout' },
      },
    },
  };
}

interface RegisterMobileApiDeps {
  app: Express;
  getSafeBaseUrl: (req: Request) => string;
  authLimiter: (req: Request, res: Response, next: NextFunction) => void;
  writeLimiter: (req: Request, res: Response, next: NextFunction) => void;
  requireCustomer: (req: Request, res: Response, next: NextFunction) => void;
  requireAdmin: (
    permission?: import('../src/shared/types').AdminPermission,
  ) => (req: Request, res: Response, next: NextFunction) => void;
  toPublicCustomer: (u: CustomerUser) => PublicCustomer;
  logAdminAction: (email: string, role: AdminRole, action: string, target: string) => Promise<void> | void;
  onCustomerRegistered: (
    user: CustomerUser,
    baseUrl: string,
  ) => Promise<{ status: string }>;
}

const registerMobileUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(150),
  phone: z.string().min(6).max(30),
  password: z.string().min(6).max(120),
});

const loginMobileUserSchema = z.object({
  email: z.string().email().max(150),
  password: z.string().min(1).max(120),
});

const deviceRegisterSchema = z.object({
  pushToken: z.string().min(12).max(512),
  platform: z.enum(['android', 'ios', 'flutter', 'react-native', 'web-hybrid']),
  deviceName: z.string().max(120).optional(),
  appVersion: z.string().max(32).optional(),
});

const createKeySchema = z.object({
  name: z.string().min(2).max(80),
  platform: z.enum(['android', 'ios', 'flutter', 'react-native', 'web-hybrid']),
});

export function createMobileCorsMiddleware(getSafeBaseUrl: (req: Request) => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin) {
      const envOrigins = getServerConfig().mobile.allowedOrigins;
      const allowlist = parseAllowedOrigins(envOrigins, getSafeBaseUrl(req));
      const reqHost = String(req.get('x-forwarded-host') || req.get('host') || '')
        .replace(/[\r\n\s]/g, '')
        .trim();
      if (reqHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(reqHost)) {
        const proto = req.protocol === 'https' ? 'https' : 'http';
        allowlist.add(`${proto}://${reqHost}`);
      }
      if (process.env.VERCEL_URL) {
        allowlist.add(`https://${process.env.VERCEL_URL.trim()}`);
      }
      const allowed = isOriginAllowed(origin, allowlist);
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, X-Requested-With, X-Mobile-Api-Key, X-Brelvano-Client, X-App-Version, X-Platform',
        );
        res.setHeader('Access-Control-Max-Age', '600');
      }
      if (req.method === 'OPTIONS') {
        res.status(allowed ? 204 : 403).end();
        return;
      }
    }
    next();
  };
}

export function registerMobileApi(deps: RegisterMobileApiDeps) {
  const {
    app,
    getSafeBaseUrl,
    authLimiter,
    writeLimiter,
    requireCustomer,
    requireAdmin,
    toPublicCustomer,
    logAdminAction,
    onCustomerRegistered,
  } = deps;

  const requireMobileApiAccess = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      if (!mobileCfg.enabled) {
        res.status(503).json({ error: 'Mobile API access is currently paused by store administrator.' });
        return;
      }

      const isHandshake = req.path === '/config' || req.path === '/openapi.json';
      if (mobileCfg.maintenanceMode && !isHandshake) {
        res.status(503).json({
          error:
            mobileCfg.maintenanceMessage ||
            'Brelvano is undergoing brief scheduled maintenance. Please try again shortly.',
          maintenanceMode: true,
        });
        return;
      }

      const envKey = getServerConfig().mobile.apiKey;
      const rawHeaderKey = String(req.headers['x-mobile-api-key'] || '').trim();
      const shouldEnforceKey = mobileCfg.requireApiKey || Boolean(envKey);

      if (shouldEnforceKey && !isHandshake) {
        const storedKeys = await mobileApiKeyRepository.findAll();
        const verified = verifyMobileApiKey(rawHeaderKey, storedKeys, envKey);
        if (!verified.valid) {
          res.status(401).json({
            error: 'Valid X-Mobile-Api-Key header is required to access this mobile API endpoint.',
          });
          return;
        }
        if (verified.matchedKeyId && verified.matchedKeyId !== 'env') {
          await mobileApiKeyRepository.touchLastUsed(verified.matchedKeyId);
        }
      } else if (rawHeaderKey) {
        const storedKeys = await mobileApiKeyRepository.findAll();
        const verified = verifyMobileApiKey(rawHeaderKey, storedKeys, envKey);
        if (verified.valid && verified.matchedKeyId && verified.matchedKeyId !== 'env') {
          await mobileApiKeyRepository.touchLastUsed(verified.matchedKeyId);
        }
      }

      next();
    } catch (err) {
      next(err);
    }
  };

  // Deep Links (Android App Links & iOS Universal Links)
  app.get('/.well-known/assetlinks.json', async (_req, res, next) => {
    try {
      await db.ensureInitialized();
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(buildAndroidAssetLinks(mobileCfg));
    } catch (err) {
      next(err);
    }
  });

  app.get('/.well-known/apple-app-site-association', async (_req, res, next) => {
    try {
      await db.ensureInitialized();
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      res.type('application/json');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(buildAppleAppSiteAssociation(mobileCfg));
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/v1/mobile', requireMobileApiAccess);

  app.get('/api/v1/mobile/openapi.json', async (req, res, next) => {
    try {
      const settings = await storeSettingsRepository.get();
      res.json(buildMobileOpenApiSpec(getSafeBaseUrl(req), settings.brandName));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/mobile/config', async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl(req);
      const settings = await storeSettingsRepository.get();
      const mobileCfg = getEffectiveMobileConfig(settings);
      const clientVersion = String(req.headers['x-app-version'] || req.query.appVersion || '').trim();
      const versionStatus = evaluateAppVersion(clientVersion, mobileCfg);
      const integrations = db.getIntegrationStatus();

      res.json({
        apiVersion: 'v1',
        baseUrl,
        brand: {
          name: settings.brandName,
          tagline: settings.tagline,
          email: settings.storeEmail,
          phone: settings.storePhone,
          address: settings.storeAddress,
          currencySymbol: settings.currencySymbol,
          currencyCode: settings.currencyCode,
          announcementBar: settings.announcementBar,
        },
        shipping: {
          insideDhakaCharge: settings.insideDhakaCharge,
          outsideDhakaCharge: settings.outsideDhakaCharge,
          freeShippingThreshold: settings.freeShippingThreshold,
          courierPartners: settings.courierPartners,
        },
        enabledPayments: settings.enabledPayments,
        authProvider: integrations.authProvider,
        mediaStorage: {
          provider: integrations.cloudinaryConfigured ? 'cloudinary' : 'local',
          configured: integrations.cloudinaryConfigured,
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
          ...versionStatus,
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
          openApiSpec: `${baseUrl}/api/v1/mobile/openapi.json`,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/mobile/bootstrap', async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl(req);
      const [categories, products, campaigns, settings] = await Promise.all([
        categoryRepository.findAll({ activeOnly: true }),
        productRepository.findAll({ activeOnly: true }),
        campaignRepository.findAll({ activeOnly: true }),
        storeSettingsRepository.get(),
      ]);
      const mobileCfg = getEffectiveMobileConfig(settings);

      res.json({
        apiVersion: 'v1',
        serverTime: new Date().toISOString(),
        categories: categories.map((c) => normalizeCategoryForMobile(c, baseUrl)),
        products: products.map((p) => normalizeProductForMobile(p, baseUrl)),
        campaigns,
        settings,
        mobileApp: {
          deepLinkScheme: mobileCfg.deepLinkScheme,
          minSupportedVersion: mobileCfg.minSupportedVersion,
          latestVersion: mobileCfg.latestVersion,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/mobile/products', async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl(req);
      const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '20'), 10) || 20));
      const paged = await productRepository.query({
        q: String(req.query.q || '').trim() || undefined,
        category: String(req.query.category || '').trim() || undefined,
        subcategory: String(req.query.subcategory || '').trim() || undefined,
        brand: String(req.query.brand || '').trim() || undefined,
        size: String(req.query.size || '').trim() || undefined,
        color: String(req.query.color || '').trim() || undefined,
        minPrice: req.query.minPrice ? Number(req.query.minPrice) : undefined,
        maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
        minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
        sort: (String(req.query.sort || 'featured').trim().toLowerCase() as
          | 'featured'
          | 'price_asc'
          | 'price_desc'
          | 'rating'
          | 'newest'),
        page,
        limit,
      });

      res.json({
        items: paged.items.map((p) => normalizeProductForMobile(p, baseUrl)),
        pagination: paged.pagination,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/mobile/products/:slugOrId', async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl(req);
      const key = String(req.params.slugOrId || '').trim();
      const product = await productRepository.findBySlugOrId(key, true);
      if (!product) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      const [reviews, related] = await Promise.all([
        reviewRepository.findAll({ productId: product.id, status: 'Approved' }),
        productRepository.findRelated(product.id, product.categoryId, 4),
      ]);

      res.json({
        product: normalizeProductForMobile(product, baseUrl),
        reviews,
        related: related.map((p) => normalizeProductForMobile(p, baseUrl)),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v1/mobile/auth/register', authLimiter, async (req, res, next) => {
    try {
      const parsed = registerMobileUserSchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: 'Please fill all registration fields validly (password min 6 chars).' });
        return;
      }
      const email = parsed.data.email.trim().toLowerCase();
      if (await userRepository.findByEmail(email)) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      const now = new Date().toISOString();
      const user = await userRepository.create({
        id: `usr-${crypto.randomUUID().slice(0, 8)}`,
        name: parsed.data.name.trim(),
        email,
        phone: parsed.data.phone.trim(),
        passwordHash: hashPassword(parsed.data.password),
        status: 'Active',
        group: 'Standard',
        wishlistProductIds: [],
        addresses: [],
        createdAt: now,
        lastLoginAt: now,
      });

      const baseUrl = getSafeBaseUrl(req);
      const welcomeRes = await onCustomerRegistered(user, baseUrl);
      const sessionTtl = getServerConfig().mobile.sessionTtlMs || MOBILE_SESSION_TTL_MS;
      const session = await createPersistedSession({
        subjectId: user.id,
        email: user.email,
        kind: 'customer',
        ttlMs: sessionTtl,
      });

      res.status(201).json({
        token: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        user: toPublicCustomer(user),
        emailStatus: welcomeRes.status,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v1/mobile/auth/login', authLimiter, async (req, res, next) => {
    try {
      const parsed = loginMobileUserSchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res.status(400).json({ error: 'Please enter a valid email and password.' });
        return;
      }
      const email = parsed.data.email.trim().toLowerCase();
      const clientIp = req.ip || 'unknown';
      const lockout = loginAttemptGuard.check(`mobile:${email}`, clientIp);
      if (lockout.blocked) {
        res.setHeader('Retry-After', String(lockout.retryAfterSeconds));
        res.status(429).json({
          error: `Too many failed login attempts. Please try again in ${lockout.retryAfterSeconds} seconds.`,
        });
        return;
      }
      const user = await userRepository.findByEmail(email);
      if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
        loginAttemptGuard.recordFailure(`mobile:${email}`, clientIp);
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      if (user.status === 'Suspended') {
        res.status(403).json({ error: 'This customer account is suspended. Please contact support.' });
        return;
      }
      loginAttemptGuard.recordSuccess(`mobile:${email}`, clientIp);
      const updated =
        (await userRepository.updateById(user.id, { lastLoginAt: new Date().toISOString() })) || user;
      const sessionTtl = getServerConfig().mobile.sessionTtlMs || MOBILE_SESSION_TTL_MS;
      const session = await createPersistedSession({
        subjectId: updated.id,
        email: updated.email,
        kind: 'customer',
        ttlMs: sessionTtl,
      });
      res.json({
        token: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        user: toPublicCustomer(updated),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v1/mobile/auth/refresh', authLimiter, requireCustomer, async (req, res, next) => {
    try {
      const user = (req as AuthenticatedCustomerRequest).customerUser;
      await revokePersistedSession(req);
      const sessionTtl = getServerConfig().mobile.sessionTtlMs || MOBILE_SESSION_TTL_MS;
      const session = await createPersistedSession({
        subjectId: user.id,
        email: user.email,
        kind: 'customer',
        ttlMs: sessionTtl,
      });
      res.json({
        token: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        user: toPublicCustomer(user),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/mobile/auth/me', requireCustomer, async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl(req);
      const user = (req as AuthenticatedCustomerRequest).customerUser;
      const orders = (await orderRepository.findForCustomer(user.id, user.email)).map((o) =>
        normalizeOrderForMobile(o, baseUrl),
      );
      res.json({ user: toPublicCustomer(user), orders });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v1/mobile/auth/logout', async (req, res, next) => {
    try {
      await revokePersistedSession(req);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/mobile/orders', requireCustomer, async (req, res, next) => {
    try {
      const baseUrl = getSafeBaseUrl(req);
      const user = (req as AuthenticatedCustomerRequest).customerUser;
      const orders = (await orderRepository.findForCustomer(user.id, user.email)).map((o) =>
        normalizeOrderForMobile(o, baseUrl),
      );
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/mobile/orders/:orderNumber/receipt', authLimiter, async (req, res, next) => {
    try {
      const orderNum = String(req.params.orderNumber || '').trim().toUpperCase();
      const order = await orderRepository.findByOrderNumber(orderNum);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const session = await resolveSessionFromRequest(req, 'customer');
      const isOwner =
        Boolean(session) &&
        (order.userId === session!.subjectId ||
          order.customerEmail.toLowerCase() === session!.email.toLowerCase());
      const providedEmail = String(req.query.email || req.headers['x-order-email'] || '')
        .trim()
        .toLowerCase();
      const emailMatches =
        Boolean(providedEmail) &&
        safeEqualString(providedEmail, order.customerEmail.trim().toLowerCase());

      if (!isOwner && !emailMatches) {
        res.status(403).json({
          error: 'Sign in as the order owner or provide matching customer email to access this receipt.',
        });
        return;
      }

      const settings = await storeSettingsRepository.get();
      const format = String(req.query.format || 'json').toLowerCase();
      if (format === 'html') {
        const html = renderVirtualReceiptHtml(
          {
            ...order,
            destination: `${order.shippingAddress.area}, ${order.shippingAddress.district}`,
          },
          settings,
        );
        const filename = getReceiptFilename(order.orderNumber);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline';");
        if (req.query.download !== '0') {
          res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        }
        res.send(html);
        return;
      }

      const baseUrl = getSafeBaseUrl(req);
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
            image: normalizeAssetUrl(item.image, baseUrl),
          })),
          subtotal: order.subtotal,
          discountAmount: order.discountAmount,
          couponCode: order.couponCode,
          deliveryCharge: order.deliveryCharge,
          totalAmount: order.totalAmount,
          htmlDownloadUrl: `${baseUrl}/api/v1/mobile/orders/${encodeURIComponent(order.orderNumber)}/receipt?format=html`,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/v1/mobile/devices/register', writeLimiter, async (req, res, next) => {
    try {
      const parsed = deviceRegisterSchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide a valid pushToken (min 12 chars) and platform.' });
        return;
      }
      const session = await resolveSessionFromRequest(req, 'customer');
      const now = new Date().toISOString();
      await deviceTokenRepository.upsert({
        id: `dev-${crypto.randomUUID().slice(0, 8)}`,
        pushToken: parsed.data.pushToken.trim(),
        platform: parsed.data.platform,
        deviceName: parsed.data.deviceName?.trim(),
        appVersion: parsed.data.appVersion?.trim(),
        userId: session?.subjectId || null,
        email: session?.email,
        createdAt: now,
        updatedAt: now,
      });
      res.status(201).json({
        registered: true,
        platform: parsed.data.platform,
        linkedToCustomer: Boolean(session),
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/v1/mobile/devices/:token', writeLimiter, async (req, res, next) => {
    try {
      const token = String(req.params.token || '').trim();
      const removed = await deviceTokenRepository.deleteByPushToken(token);
      res.json({ removed });
    } catch (err) {
      next(err);
    }
  });

  // Admin Mobile Connector routes (mounted on both `/api/v1/admin/mobile/*` and legacy `/api/admin/mobile/*`)
  const handleAdminMobileSummary = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const baseUrl = getSafeBaseUrl(req);
      const [settings, apiKeys, devices, totalDevices] = await Promise.all([
        storeSettingsRepository.get(),
        mobileApiKeyRepository.findAll(),
        deviceTokenRepository.findRecent(40),
        deviceTokenRepository.count(),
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
          deviceName: d.deviceName || 'Mobile Device',
          appVersion: d.appVersion || '—',
          email: d.email || 'Guest',
          tokenPreview: `${d.pushToken.slice(0, 8)}...${d.pushToken.slice(-4)}`,
          updatedAt: d.updatedAt,
        })),
        totalDevices,
      });
    } catch (err) {
      next(err);
    }
  };

  const handleCreateMobileKey = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const admin = (req as AuthenticatedAdminRequest).adminUser;
      const parsed = createKeySchema.safeParse(stripDollarKeys(req.body));
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide a client name (2-80 chars) and target platform.' });
        return;
      }
      const activeCount = await mobileApiKeyRepository.countActive();
      if (activeCount >= MAX_MOBILE_KEYS) {
        res
          .status(400)
          .json({ error: 'Maximum active mobile API keys reached. Revoke unused keys first.' });
        return;
      }
      const generated = generateMobileApiKey();
      const record: MobileAppClientKey = {
        id: `mkey-${crypto.randomUUID().slice(0, 8)}`,
        name: parsed.data.name.trim(),
        platform: parsed.data.platform as MobileAppPlatform,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        active: true,
        createdAt: new Date().toISOString(),
        createdBy: admin.email,
      };
      await mobileApiKeyRepository.create(record);
      await logAdminAction(admin.email, admin.role, 'MOBILE_API_KEY_CREATED', `${record.name} (${record.platform})`);
      res.status(201).json({
        apiKey: generated.rawKey,
        key: toPublicMobileKey(record),
      });
    } catch (err) {
      next(err);
    }
  };

  const handleRevokeMobileKey = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const admin = (req as AuthenticatedAdminRequest).adminUser;
      const key = await mobileApiKeyRepository.revokeById(String(req.params.id || ''));
      if (!key) {
        res.status(404).json({ error: 'Mobile API key not found.' });
        return;
      }
      await logAdminAction(
        admin.email,
        admin.role,
        'MOBILE_API_KEY_REVOKED',
        `${key.name} (${key.keyPrefix}...)`,
      );
      res.json({ ok: true, key: toPublicMobileKey(key) });
    } catch (err) {
      next(err);
    }
  };

  app.get('/api/v1/admin/mobile/summary', requireAdmin('analytics:read'), handleAdminMobileSummary);
  app.post('/api/v1/admin/mobile/keys', requireAdmin('settings:write'), handleCreateMobileKey);
  app.delete('/api/v1/admin/mobile/keys/:id', requireAdmin('settings:write'), handleRevokeMobileKey);

  // Backward-compatible legacy admin mobile paths
  app.get('/api/admin/mobile/summary', requireAdmin('analytics:read'), handleAdminMobileSummary);
  app.post('/api/admin/mobile/keys', requireAdmin('settings:write'), handleCreateMobileKey);
  app.delete('/api/admin/mobile/keys/:id', requireAdmin('settings:write'), handleRevokeMobileKey);

  // Also expose canonical OpenAPI at `/api/v1/openapi.json`
  app.get('/api/v1/openapi.json', async (req, res, next) => {
    try {
      const settings = await storeSettingsRepository.get();
      res.json(buildMobileOpenApiSpec(getSafeBaseUrl(req), settings.brandName));
    } catch (err) {
      next(err);
    }
  });

  // Ensure auditLogRepository import stays referenced if caller passes custom logger
  void auditLogRepository;
}
