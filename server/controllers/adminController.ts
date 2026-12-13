/**
 * Admin Dashboard Controllers (`server/controllers/adminController.ts`)
 */
import { z } from 'zod';
import { orderRepository, storeSettingsRepository } from '../repositories';
import { stripDollarKeys } from '../security';
import { adminOpsService } from '../services/adminOpsService';
import { authService } from '../services/authService';
import { catalogService } from '../services/catalogService';
import { orderService } from '../services/orderService';
import { buildAdminSystemHealth } from '../services/systemHealth';
import type { AuthenticatedAdminRequest } from '../types';
import { asyncHandler, getSafeBaseUrl } from '../utils';
import {
  adminTeamMemberSchema,
  announcementUpdateSchema,
  contactInfoSchema,
  orderAdminUpdateSchema,
  popupUpsertSchema,
  productUpsertSchema,
  verifyPaymentSchema,
} from '../validators';

export const adminController = {
  getSystemHealth: asyncHandler(async (req, res) => {
    const payload = await buildAdminSystemHealth(req);
    res.json(payload);
  }),

  getOverviewAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || 'monthly') as
      | 'daily'
      | 'weekly'
      | 'monthly'
      | 'yearly'
      | 'custom';
    const result = await adminOpsService.getOverviewAnalytics(
      period,
      req.query.from ? String(req.query.from) : undefined,
      req.query.to ? String(req.query.to) : undefined,
    );
    res.json(result);
  }),

  getTrafficAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || 'monthly') as
      | 'daily'
      | 'weekly'
      | 'monthly'
      | 'yearly'
      | 'custom';
    const attribution = req.query.attribution === 'first_touch' ? 'first_touch' : 'last_touch';
    const result = await adminOpsService.getTrafficAnalytics(
      period,
      attribution,
      req.query.from ? String(req.query.from) : undefined,
      req.query.to ? String(req.query.to) : undefined,
    );
    res.json(result);
  }),

  getBehaviorAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || 'monthly') as
      | 'daily'
      | 'weekly'
      | 'monthly'
      | 'yearly'
      | 'custom';
    const result = await adminOpsService.getBehaviorAnalytics({
      period,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
      categoryId: String(req.query.categoryId || 'all'),
      source: String(req.query.source || 'all'),
      segment: String(req.query.segment || 'all'),
    });
    res.json(result);
  }),

  getVariantAnalytics: asyncHandler(async (req, res) => {
    const period = String(req.query.period || 'yearly') as
      | 'daily'
      | 'weekly'
      | 'monthly'
      | 'yearly'
      | 'custom';
    const result = await adminOpsService.getVariantAnalytics({
      productId: req.query.productId ? String(req.query.productId) : undefined,
      period,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
    });
    res.json(result);
  }),

  getCatalog: asyncHandler(async (_req, res) => {
    const result = await catalogService.getAdminCatalog();
    res.json(result);
  }),

  uploadImage: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const folder = typeof req.body?.folder === 'string' ? req.body.folder.trim() : undefined;
    const result = await adminOpsService.saveUploadedImage(rawDataUrl, admin, folder);
    res.status(201).json(result);
  }),

  listUploads: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.listMediaAssets();
    res.json(result);
  }),

  deleteUpload: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.deleteUploadedImage(String(req.params.id || ''), admin);
    res.json(result);
  }),

  createProduct: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = productUpsertSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid product payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await catalogService.createProduct(parsed.data, admin);
    res.status(201).json(result);
  }),

  updateProduct: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = productUpsertSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid product data.' });
      return;
    }
    const result = await catalogService.updateProduct(String(req.params.id || ''), parsed.data, admin);
    res.json(result);
  }),

  deleteProduct: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await catalogService.deleteProduct(String(req.params.id || ''), admin);
    res.json(result);
  }),

  createCategory: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await catalogService.createCategory(
      stripDollarKeys(req.body || {}) as Record<string, unknown>,
      admin,
    );
    res.status(201).json(result);
  }),

  updateCategory: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await catalogService.updateCategory(
      String(req.params.id || ''),
      stripDollarKeys(req.body || {}) as Record<string, unknown>,
      admin,
    );
    res.json(result);
  }),

  deleteCategory: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await catalogService.deleteCategory(String(req.params.id || ''), admin);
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
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = contactInfoSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid contact information payload.', details: parsed.error.flatten() });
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
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = announcementUpdateSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid announcement configuration.', details: parsed.error.flatten() });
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
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const enabled = Boolean(req.body?.enabled);
    const result = await adminOpsService.setPopupGlobalEnabled(enabled, admin);
    res.json(result);
  }),

  createPopup: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = popupUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid popup campaign payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await adminOpsService.createPopup(parsed.data, admin);
    res.status(201).json(result);
  }),

  updatePopup: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = popupUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid popup campaign payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await adminOpsService.updatePopup(String(req.params.id || ''), parsed.data, admin);
    res.json(result);
  }),

  deletePopup: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.deletePopup(String(req.params.id || ''), admin);
    res.json(result);
  }),

  listOrders: asyncHandler(async (req, res) => {
    const page = req.query.page ? Number.parseInt(String(req.query.page), 10) : undefined;
    const limit = req.query.limit ? Number.parseInt(String(req.query.limit), 10) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : '';
    const paymentStatus = req.query.paymentStatus ? String(req.query.paymentStatus) : '';
    const paymentMethod = req.query.paymentMethod ? String(req.query.paymentMethod) : '';
    const from = req.query.from ? String(req.query.from) : '';
    const to = req.query.to ? String(req.query.to) : '';
    const sort = req.query.sort ? String(req.query.sort) : 'newest';

    const stripOrder = <T extends Record<string, unknown>>(ord: T): T => {
      const clone = { ...ord };
      delete clone.deliveryConfirmTokenHash;
      delete clone.deliveryConfirmTokenExpiresAt;
      delete clone.deliveryConfirmTokenUsedAt;
      return clone;
    };

    const hasAdvancedFilters = Boolean(
      search ||
        (paymentStatus && paymentStatus !== 'all') ||
        (paymentMethod && paymentMethod !== 'all') ||
        from ||
        to ||
        sort !== 'newest',
    );

    if (page && limit && !hasAdvancedFilters) {
      const paged = await orderRepository.paginate(page, limit, status);
      res.json({
        orders: paged.items.map((o) => stripOrder(o as unknown as Record<string, unknown>)),
        pagination: paged.pagination,
      });
      return;
    }

    let orders = await orderRepository.findAll({ status });
    if (search) {
      orders = orders.filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(search) ||
          o.customerName.toLowerCase().includes(search) ||
          o.customerPhone.toLowerCase().includes(search) ||
          o.customerEmail.toLowerCase().includes(search),
      );
    }
    if (paymentStatus && paymentStatus !== 'all') {
      orders = orders.filter((o) => o.paymentStatus === paymentStatus);
    }
    if (paymentMethod && paymentMethod !== 'all') {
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
    if (sort === 'oldest') {
      orders = [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } else if (sort === 'amount_desc') {
      orders = [...orders].sort((a, b) => b.totalAmount - a.totalAmount);
    } else if (sort === 'amount_asc') {
      orders = [...orders].sort((a, b) => a.totalAmount - b.totalAmount);
    }

    if (page && limit) {
      const safePage = Math.max(1, page);
      const safeLimit = Math.min(100, Math.max(1, limit));
      const total = orders.length;
      const start = (safePage - 1) * safeLimit;
      res.json({
        orders: orders
          .slice(start, start + safeLimit)
          .map((o) => stripOrder(o as unknown as Record<string, unknown>)),
        pagination: {
          page: safePage,
          limit: safeLimit,
          total,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        },
      });
      return;
    }

    res.json({ orders: orders.map((o) => stripOrder(o as unknown as Record<string, unknown>)) });
  }),

  updateOrderStatus: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const raw = stripDollarKeys(req.body || {});
    const parsed = orderAdminUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order update payload.' });
      return;
    }
    const result = await orderService.updateOrderStatusByAdmin(
      String(req.params.id || ''),
      parsed.data,
      admin,
      getSafeBaseUrl(req),
    );
    res.json(result);
  }),

  verifyOrderPayment: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = verifyPaymentSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment verification payload.' });
      return;
    }
    const result = await orderService.verifyOrderPaymentByAdmin(
      String(req.params.id || ''),
      parsed.data,
      admin,
    );
    res.json(result);
  }),

  getInventory: asyncHandler(async (_req, res) => {
    const result = await catalogService.getInventoryOverview();
    res.json(result);
  }),

  adjustInventory: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const body = stripDollarKeys(req.body || {}) as {
      productId?: string;
      variantId?: string;
      delta?: number;
      reason?: string;
    };
    const result = await catalogService.adjustInventory(
      {
        productId: String(body.productId || ''),
        variantId: String(body.variantId || ''),
        delta: Number(body.delta),
        reason: body.reason,
      },
      admin,
    );
    res.json(result);
  }),

  listCustomers: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.listAdminCustomers();
    res.json(result);
  }),

  updateCustomer: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const body = stripDollarKeys(req.body || {}) as { status?: string; group?: string };
    const result = await adminOpsService.updateAdminCustomer(
      String(req.params.id || ''),
      body,
      admin,
    );
    res.json(result);
  }),

  getMarketing: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.getMarketingSummary();
    res.json(result);
  }),

  createCoupon: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.createCoupon(
      stripDollarKeys(req.body || {}) as Record<string, unknown>,
      admin,
    );
    res.status(201).json(result);
  }),

  updateCoupon: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.updateCoupon(
      String(req.params.id || ''),
      stripDollarKeys(req.body || {}) as Record<string, unknown>,
      admin,
    );
    res.json(result);
  }),

  toggleCoupon: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.toggleCoupon(
      String(req.params.id || ''),
      typeof req.body?.active === 'boolean' ? req.body.active : undefined,
      admin,
    );
    res.json(result);
  }),

  deleteCoupon: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.deleteCoupon(String(req.params.id || ''), admin);
    res.json(result);
  }),

  createCampaign: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.createCampaign(
      stripDollarKeys(req.body || {}) as Record<string, unknown>,
      admin,
    );
    res.status(201).json(result);
  }),

  recoverAbandonedCart: asyncHandler(async (req, res) => {
    const result = await adminOpsService.recoverAbandonedCart(String(req.params.sessionId || ''));
    res.json(result);
  }),

  listReviews: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.listAdminReviews();
    res.json(result);
  }),

  moderateReview: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const body = stripDollarKeys(req.body || {}) as {
      status?: 'Pending' | 'Approved' | 'Rejected';
      adminReply?: string;
    };
    const result = await catalogService.moderateReview(String(req.params.id || ''), body, admin);
    res.json(result);
  }),

  getSettings: asyncHandler(async (_req, res) => {
    const result = await adminOpsService.getAdminSettings();
    res.json(result);
  }),

  updateSettings: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await adminOpsService.updateAdminSettings(
      stripDollarKeys(req.body || {}) as Record<string, unknown>,
      admin,
    );
    res.json(result);
  }),

  sendTestEmail: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const settings = await storeSettingsRepository.get();
    const rawRecipient = String(req.body?.recipient || admin.email || settings.storeEmail).trim();
    const parsedEmail = z.string().email().max(150).safeParse(rawRecipient);
    if (!parsedEmail.success) {
      res.status(400).json({ error: 'Please provide a valid recipient email address.' });
      return;
    }
    const result = await adminOpsService.sendTestEmail(
      parsedEmail.data,
      admin,
      getSafeBaseUrl(req),
    );
    res.json(result);
  }),

  createTeamMember: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = adminTeamMemberSchema.safeParse(stripDollarKeys(req.body));
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Provide name, valid email, role, and password (min 8 chars).' });
      return;
    }
    const result = await authService.createAdminTeamMember(parsed.data, {
      email: admin.email,
      role: admin.role,
    });
    res.status(201).json(result);
  }),

  exportReport: asyncHandler(async (req, res) => {
    const rawType = String(req.query.type || 'sales');
    const format = req.query.format === 'excel' ? 'excel' : 'csv';
    const report = await adminOpsService.exportReport(rawType, format);
    res.setHeader('Content-Type', report.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
    res.send(report.body);
  }),
};
