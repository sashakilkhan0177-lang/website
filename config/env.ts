/**
 * Centralized Server Environment & Secrets Configuration (`config/env.ts`)
 *
 * SECURITY RULE:
 * - SERVER-SIDE ONLY. Never import `config/env.ts` in browser (`src/`) code.
 * - All private keys, URIs, passwords, and tokens are read strictly from `process.env`.
 * - Secret values are never logged or serialized into API responses.
 * - Production mode strictly prohibits silent fallback to local JSON file storage.
 */

import { z } from 'zod';

const optionalUrl = z
  .string()
  .trim()
  .refine((v) => !v || /^https?:\/\//i.test(v), 'Must be a valid http(s) URL');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL: optionalUrl.default(''),
  API_BASE_URL: optionalUrl.default(''),
  FRONTEND_URL: optionalUrl.default(''),
  ALLOWED_ORIGINS: z.string().default(''),
  MOBILE_ALLOWED_ORIGINS: z.string().default(''),

  MONGODB_URI: z.preprocess(
    (val) => {
      if (typeof val !== 'string') return '';
      return val.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    },
    z
      .string()
      .refine(
        (v) => !v || /^mongodb(\+srv)?:\/\//i.test(v),
        'MONGODB_URI must start with mongodb:// or mongodb+srv://',
      )
      .default(''),
  ),
  MONGODB_DB_NAME: z.string().trim().min(1).max(64).default('brelvano'),
  ALLOW_LOCAL_DEV_STORAGE: z.string().trim().default(''),

  CLOUDINARY_CLOUD_NAME: z.string().trim().default(''),
  CLOUDINARY_API_KEY: z.string().trim().default(''),
  CLOUDINARY_API_SECRET: z.string().trim().default(''),
  CLOUDINARY_UPLOAD_FOLDER: z.string().trim().default('brelvano/products'),

  RESEND_API_KEY: z.string().trim().default(''),
  EMAIL_FROM: z.string().trim().default(''),
  RESEND_FROM_EMAIL: z.string().trim().default(''),
  ADMIN_NOTIFICATION_EMAIL: z.string().trim().default(''),

  ADMIN_EMAIL: z
    .string()
    .trim()
    .refine((v) => !v || z.string().email().safeParse(v).success, 'ADMIN_EMAIL must be a valid email')
    .default(''),
  ADMIN_PASSWORD: z.string().default(''),
  ADMIN_PASSCODE: z.string().trim().default(''),
  SESSION_SECRET: z.string().trim().default(''),
  JWT_SECRET: z.string().trim().default(''),
  ENCRYPTION_KEY: z
    .string()
    .trim()
    .refine((v) => !v || v.length >= 32, 'ENCRYPTION_KEY must be at least 32 characters long when provided')
    .default(''),

  REDIS_URL: z
    .string()
    .trim()
    .refine((v) => !v || /^rediss?:\/\//i.test(v), 'REDIS_URL must start with redis:// or rediss://')
    .default(''),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(10).max(10_000).default(120),

  MOBILE_API_KEY_SECRET: z.string().trim().default(''),
  MOBILE_APP_API_KEY: z.string().trim().default(''),
  MOBILE_SESSION_TTL: z.coerce
    .number()
    .int()
    .min(60_000)
    .max(1000 * 60 * 60 * 24 * 90)
    .default(1000 * 60 * 60 * 24 * 30),

  PAYMENT_BKASH_ENABLED: z.string().trim().default('true'),
  PAYMENT_NAGAD_ENABLED: z.string().trim().default('true'),
  PAYMENT_CARD_ENABLED: z.string().trim().default('true'),
  PAYMENT_COD_ENABLED: z.string().trim().default('true'),

  BKASH_APP_KEY: z.string().trim().default(''),
  BKASH_APP_SECRET: z.string().trim().default(''),
  BKASH_USERNAME: z.string().trim().default(''),
  BKASH_PASSWORD: z.string().trim().default(''),

  NAGAD_MERCHANT_ID: z.string().trim().default(''),
  NAGAD_PUBLIC_KEY: z.string().trim().default(''),
  NAGAD_PRIVATE_KEY: z.string().trim().default(''),

  SMS_PROVIDER_API_KEY: z.string().trim().default(''),
  SMS_SENDER_ID: z.string().trim().default(''),

  GOOGLE_ANALYTICS_ID: z.string().trim().default(''),
  GA4_MEASUREMENT_ID: z.string().trim().default(''),
  META_PIXEL_ID: z.string().trim().default(''),
  TIKTOK_PIXEL_ID: z.string().trim().default(''),
  GSC_VERIFICATION_CODE: z.string().trim().default(''),
});

// Static dev-only signing secret; strictly NEVER used when NODE_ENV === 'production'.
const DEV_ONLY_SIGNING_SECRET = 'brelvano-local-dev-session-secret-not-for-production';

function parseBoolFlag(raw: string, fallback = true): boolean {
  const clean = raw.trim().toLowerCase();
  if (!clean) return fallback;
  if (['false', '0', 'no', 'off'].includes(clean)) return false;
  if (['true', '1', 'yes', 'on'].includes(clean)) return true;
  return fallback;
}

export interface EnvValidationResult {
  ok: boolean;
  warnings: string[];
  errors: string[];
}

export function validateServerEnv(rawEnv: NodeJS.ProcessEnv = process.env): EnvValidationResult {
  const parsed = envSchema.safeParse(rawEnv);
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || 'ENV';
      errors.push(`${key}: ${issue.message}`);
    }
    return { ok: false, warnings, errors };
  }

  const data = parsed.data;
  const isProduction = data.NODE_ENV === 'production';

  if (!data.MONGODB_URI) {
    if (isProduction) {
      warnings.push(
        'MONGODB_URI is required in production — local file storage fallback is disabled and API write/read operations will fail safely with HTTP 503 until MongoDB Atlas is connected.',
      );
    } else {
      warnings.push(
        'MONGODB_URI is not configured — development local storage adapter is active (ALLOW_LOCAL_DEV_STORAGE).',
      );
    }
  }

  if (isProduction && parseBoolFlag(data.ALLOW_LOCAL_DEV_STORAGE, false)) {
    warnings.push(
      'ALLOW_LOCAL_DEV_STORAGE is ignored in production mode; MongoDB Atlas is strictly required.',
    );
  }

  if (isProduction && !data.ALLOWED_ORIGINS && !data.FRONTEND_URL) {
    warnings.push('ALLOWED_ORIGINS / FRONTEND_URL is not configured for production CORS allowlist.');
  }

  if (!data.RESEND_API_KEY) {
    warnings.push('RESEND_API_KEY is not configured — transactional emails will be logged locally.');
  }

  if (!data.CLOUDINARY_CLOUD_NAME || !data.CLOUDINARY_API_KEY || !data.CLOUDINARY_API_SECRET) {
    warnings.push(
      'Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are not configured — production image uploads will return HTTP 503.',
    );
  }

  if (isProduction && !data.JWT_SECRET && !data.SESSION_SECRET) {
    warnings.push(
      'JWT_SECRET / SESSION_SECRET is required in production for authentication session signing.',
    );
  }

  if (data.ENCRYPTION_KEY && data.ENCRYPTION_KEY.length < 32) {
    errors.push('ENCRYPTION_KEY must be at least 32 characters long when provided.');
  }

  return { ok: errors.length === 0, warnings, errors };
}

export function getServerConfig(rawEnv: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);
  const e = parsed.success ? parsed.data : envSchema.parse({});
  const isProduction = e.NODE_ENV === 'production';

  // Local file storage is strictly prohibited in production.
  const allowLocalDevStorage = !isProduction && parseBoolFlag(e.ALLOW_LOCAL_DEV_STORAGE, true);

  const combinedOrigins = [e.ALLOWED_ORIGINS, e.MOBILE_ALLOWED_ORIGINS, e.FRONTEND_URL]
    .filter(Boolean)
    .join(',');

  const configuredSessionSecret = e.SESSION_SECRET || e.JWT_SECRET || '';
  const configuredJwtSecret = e.JWT_SECRET || e.SESSION_SECRET || '';

  return {
    app: {
      url: e.API_BASE_URL || e.APP_URL || `http://localhost:${e.PORT}`,
      apiBaseUrl: e.API_BASE_URL || e.APP_URL || `http://localhost:${e.PORT}`,
      frontendUrl: e.FRONTEND_URL || e.APP_URL || `http://localhost:${e.PORT}`,
      port: e.PORT,
      nodeEnv: e.NODE_ENV,
      isProduction,
      isVercel: rawEnv.VERCEL === '1' || rawEnv.VERCEL === 'true',
    },
    database: {
      mongodbUri: e.MONGODB_URI,
      dbName: e.MONGODB_DB_NAME || 'brelvano',
      allowLocalDevStorage,
    },
    cloudinary: {
      cloudName: e.CLOUDINARY_CLOUD_NAME,
      apiKey: e.CLOUDINARY_API_KEY,
      apiSecret: e.CLOUDINARY_API_SECRET,
      uploadFolder: e.CLOUDINARY_UPLOAD_FOLDER || 'brelvano/products',
      configured: Boolean(e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET),
    },
    security: {
      adminEmail: e.ADMIN_EMAIL.toLowerCase(),
      adminPassword: e.ADMIN_PASSWORD,
      adminPasscode: e.ADMIN_PASSCODE,
      jwtSecret: isProduction ? configuredJwtSecret : configuredJwtSecret || DEV_ONLY_SIGNING_SECRET,
      sessionSecret: isProduction
        ? configuredSessionSecret
        : configuredSessionSecret || DEV_ONLY_SIGNING_SECRET,
      sessionSecretConfigured: Boolean(configuredSessionSecret),
      encryptionKey: e.ENCRYPTION_KEY,
      rateLimitWindowMs: e.RATE_LIMIT_WINDOW_MS,
      rateLimitMaxRequests: e.RATE_LIMIT_MAX_REQUESTS,
    },
    redis: {
      url: e.REDIS_URL,
      configured: Boolean(e.REDIS_URL),
    },
    payments: {
      flags: {
        'Cash on Delivery': parseBoolFlag(e.PAYMENT_COD_ENABLED, true),
        bKash: parseBoolFlag(e.PAYMENT_BKASH_ENABLED, true),
        Nagad: parseBoolFlag(e.PAYMENT_NAGAD_ENABLED, true),
        Card: parseBoolFlag(e.PAYMENT_CARD_ENABLED, true),
      },
      bkash: {
        appKey: e.BKASH_APP_KEY,
        appSecret: e.BKASH_APP_SECRET,
        username: e.BKASH_USERNAME,
        password: e.BKASH_PASSWORD,
      },
      nagad: {
        merchantId: e.NAGAD_MERCHANT_ID,
        publicKey: e.NAGAD_PUBLIC_KEY,
        privateKey: e.NAGAD_PRIVATE_KEY,
      },
    },
    email: {
      resendApiKey: e.RESEND_API_KEY,
      resendFromEmail: e.EMAIL_FROM || e.RESEND_FROM_EMAIL,
      adminNotificationEmail: e.ADMIN_NOTIFICATION_EMAIL,
    },
    sms: {
      providerApiKey: e.SMS_PROVIDER_API_KEY,
      senderId: e.SMS_SENDER_ID,
    },
    analytics: {
      ga4MeasurementId: e.GOOGLE_ANALYTICS_ID || e.GA4_MEASUREMENT_ID,
      metaPixelId: e.META_PIXEL_ID,
      tiktokPixelId: e.TIKTOK_PIXEL_ID,
      gscVerificationCode: e.GSC_VERIFICATION_CODE,
    },
    mobile: {
      allowedOrigins: combinedOrigins,
      apiKey: e.MOBILE_API_KEY_SECRET || e.MOBILE_APP_API_KEY,
      sessionTtlMs: e.MOBILE_SESSION_TTL,
    },
  };
}

export function getConfigStatusSummary(rawEnv: NodeJS.ProcessEnv = process.env) {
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
    mobileEnvApiKeyConfigured: Boolean(cfg.mobile.apiKey),
  };
}
