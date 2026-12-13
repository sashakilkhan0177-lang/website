/**
 * Express Application Factory (`server/app.ts`)
 *
 * Clean, modular assembly of:
 * - Observability, Helmet, Compression, CORS, Rate Limiting
 * - Database initialization & Production fail-safe readiness gate
 * - Canonical `/api/v1/*` routes + Mobile API v1 + Backward-compatible `/api/*` adapters
 * - SEO & safe static upload routes
 * - Centralized API 404 & structured JSON error handling
 */
import crypto from 'crypto';
import express, { type Express } from 'express';
import { getServerConfig } from './config';
import { db } from './db';
import { sendAdminNotificationEmail, sendWelcomeEmail } from './integrations';
import { apiErrorHandler, requireAdmin, requireCustomer, requireDatabaseReady } from './middleware/auth';
import {
  apiRequestLoggerMiddleware,
  compressionMiddleware,
  helmetMiddleware,
  requestIdMiddleware,
} from './middleware/observability';
import { createMobileCorsMiddleware, registerMobileApi } from './mobileApi';
import { auditLogRepository, notificationRepository, storeSettingsRepository } from './repositories';
import { registerSeoAndStaticRoutes } from './routes/seoRoutes';
import { createBusinessApiRouter } from './routes/v1Router';
import { createRateLimiter } from './security';
import { getSafeBaseUrl, toPublicCustomer } from './utils';

export function createApp(): Express {
  const serverConfig = getServerConfig();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Core observability, security headers & compression
  app.use(requestIdMiddleware);
  app.use(helmetMiddleware);
  app.use(compressionMiddleware);
  app.use(apiRequestLoggerMiddleware);

  const defaultJsonParser = express.json({ limit: '2mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/admin/uploads' || req.path === '/api/v1/admin/uploads') {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  // Additional hardening headers & no-store cache protection for auth/admin/dynamic catalog endpoints
  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (
      req.path.startsWith('/api/admin') ||
      req.path.startsWith('/api/v1/admin') ||
      req.path.startsWith('/api/auth') ||
      req.path.startsWith('/api/v1/auth') ||
      req.path.startsWith('/api/v1/mobile/auth') ||
      req.path.startsWith('/api/storefront') ||
      req.path.startsWith('/api/v1/storefront') ||
      req.path.startsWith('/api/products') ||
      req.path.startsWith('/api/v1/products') ||
      req.path.startsWith('/api/categories') ||
      req.path.startsWith('/api/v1/categories') ||
      req.path.startsWith('/api/combos') ||
      req.path.startsWith('/api/v1/combos') ||
      req.path.startsWith('/api/v1/mobile/bootstrap') ||
      req.path.startsWith('/api/v1/mobile/products')
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Origin-allowlisted CORS & configurable global rate limiter
  app.use('/api', createMobileCorsMiddleware(getSafeBaseUrl));
  app.use(
    '/api',
    createRateLimiter(
      serverConfig.security.rateLimitMaxRequests,
      serverConfig.security.rateLimitWindowMs,
    ),
  );

  // Ensure DB initialization & enforce production MongoDB readiness gate (skip on health diagnostic routes)
  app.use('/api', async (req, _res, next) => {
    if (
      req.path === '/health' ||
      req.path === '/health/db' ||
      req.path === '/v1/health' ||
      req.path === '/v1/health/db'
    ) {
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
  app.use('/api', requireDatabaseReady);

  // Route-scoped rate limiters
  const limiters = {
    authLimiter: createRateLimiter(30, 60_000),
    writeLimiter: createRateLimiter(60, 60_000),
    trackLimiter: createRateLimiter(240, 60_000),
  };

  // SEO, sitemap.xml, robots.txt, safe uploads & favicon
  registerSeoAndStaticRoutes(app);

  // Unified Mobile API v1 (`/api/v1/mobile/*`, `/.well-known/*`, `/api/v1/openapi.json`, admin mobile)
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
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: email,
        adminRole: role,
        action,
        target,
        timestamp: new Date().toISOString(),
      });
    },
    onCustomerRegistered: async (user, baseUrl) => {
      const settings = await storeSettingsRepository.get();
      const [welcomeRes, adminAlertRes] = await Promise.all([
        sendWelcomeEmail({ name: user.name, email: user.email }, settings, baseUrl),
        sendAdminNotificationEmail(
          {
            type: 'new_customer',
            customerName: user.name,
            customerEmail: user.email,
            customerPhone: user.phone,
          },
          settings,
          baseUrl,
        ),
      ]);
      await Promise.all([
        notificationRepository.record({
          id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
          channel: 'Email',
          category: 'Account',
          recipient: welcomeRes.recipient,
          subject: welcomeRes.subject,
          message: welcomeRes.textBody,
          status: welcomeRes.status,
          provider: 'resend',
          messageId: welcomeRes.messageId,
          error: welcomeRes.error,
          createdAt: welcomeRes.sentAt,
        }),
        notificationRepository.record({
          id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
          channel: 'Email',
          category: 'Admin Alert',
          recipient: adminAlertRes.recipient,
          subject: adminAlertRes.subject,
          message: adminAlertRes.textBody,
          status: adminAlertRes.status,
          provider: 'resend',
          messageId: adminAlertRes.messageId,
          error: adminAlertRes.error,
          createdAt: adminAlertRes.sentAt,
        }),
      ]);
      return { status: welcomeRes.status };
    },
  });

  // Canonical Versioned Business API (`/api/v1/*`)
  app.use('/api/v1', createBusinessApiRouter(limiters, { legacyMode: false }));

  // Backward-Compatible Legacy API Adapter (`/api/*`) preserving 100% frontend compatibility
  app.use('/api', createBusinessApiRouter(limiters, { legacyMode: true }));

  // API 404 & Centralized Structured JSON Error Handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });
  app.use(apiErrorHandler);

  return app;
}
