/**
 * Storefront, Catalog, Tracking & Public Health Controllers
 * (`server/controllers/storefrontController.ts`)
 */
import type { Request, Response } from 'express';
import { db } from '../db';
import { cartRepository, userRepository } from '../repositories';
import { resolveSessionFromRequest, stripDollarKeys } from '../security';
import { adminOpsService } from '../services/adminOpsService';
import { catalogService } from '../services/catalogService';
import {
  buildBasicApiHealth,
  buildDatabaseHealth,
  buildPublicHealth,
} from '../services/systemHealth';
import { asyncHandler, toPublicCustomer } from '../utils';
import { cartSyncSchema, reviewSchema, trackEventSchema, trackVisitSchema } from '../validators';

export const storefrontController = {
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
      const session = await resolveSessionFromRequest(req, 'customer');
      if (session) {
        const user = await userRepository.findById(session.subjectId);
        if (user && user.status !== 'Suspended') {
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
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '100'), 10) || 100));
    const result = await catalogService.queryProducts({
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
    res.json({ products: result.items, pagination: result.pagination });
  }),

  getProductDetail: asyncHandler(async (req, res) => {
    const payload = await catalogService.getProductDetail(String(req.params.slug || ''));
    res.json(payload);
  }),

  listReviews: asyncHandler(async (req, res) => {
    const productId = req.query.productId ? String(req.query.productId).trim() : undefined;
    const payload = await catalogService.listApprovedReviews(productId);
    res.json(payload);
  }),

  getInventoryByProduct: asyncHandler(async (req, res) => {
    const payload = await catalogService.getPublicInventory(String(req.params.productId || ''));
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
    const sessionId = String(req.query.sessionId || req.headers['x-cart-session'] || '').trim();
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
      res.status(400).json({ error: 'Invalid cart synchronization payload.' });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, 'customer');
    const existing = await cartRepository.findBySessionId(parsed.data.sessionId);
    const saved = await cartRepository.upsert({
      sessionId: parsed.data.sessionId,
      email: customerSession?.email || parsed.data.email?.toLowerCase() || existing?.email,
      items: parsed.data.items,
      updatedAt: new Date().toISOString(),
      converted: false,
    });
    res.json({ cart: saved });
  }),

  submitReview: asyncHandler(async (req, res) => {
    const parsed = reviewSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete your name, rating, title, and review comment.' });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, 'customer');
    const result = await catalogService.submitReview(
      String(req.params.id || ''),
      parsed.data,
      customerSession,
    );
    res.status(201).json(result);
  }),

  recordVisit: asyncHandler(async (req, res) => {
    const parsed = trackVisitSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tracking payload.' });
      return;
    }
    const result = await adminOpsService.recordVisit(parsed.data);
    res.json(result);
  }),

  recordEvent: asyncHandler(async (req, res) => {
    const parsed = trackEventSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid event payload.' });
      return;
    }
    const customerSession = await resolveSessionFromRequest(req, 'customer');
    const result = await adminOpsService.recordBehaviorEvent(parsed.data, customerSession);
    res.json(result);
  }),

  validateCoupon: asyncHandler(async (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const subtotal = Number(req.body?.subtotal || 0);
    const customerSession = await resolveSessionFromRequest(req, 'customer');
    const bodyEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : undefined;
    try {
      const result = await adminOpsService.validateCoupon(code, subtotal, {
        email: customerSession?.email || bodyEmail,
        userId: customerSession?.subjectId || null,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        valid: false,
        error: err instanceof Error ? err.message : 'Invalid coupon code.',
      });
    }
  }),

  subscribeNewsletter: asyncHandler(async (req: Request, res: Response) => {
    const result = await adminOpsService.subscribeNewsletter(
      String(req.body?.email || ''),
      req.body?.source ? String(req.body.source) : undefined,
    );
    res.json(result);
  }),
};
