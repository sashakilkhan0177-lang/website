/**
 * ERP Controllers: Product Combos, Wholesalers, Purchases & Inventory Ledger
 * (`server/controllers/erpController.ts`)
 */
import { stripDollarKeys } from '../security';
import { comboService } from '../services/comboService';
import { inventoryLedgerService } from '../services/inventoryLedgerService';
import { orderService } from '../services/orderService';
import { wholesaleService } from '../services/wholesaleService';
import type { AuthenticatedAdminRequest } from '../types';
import { asyncHandler } from '../utils';
import {
  comboUpsertSchema,
  inventoryMovementSchema,
  purchasePatchSchema,
  purchaseUpsertSchema,
  receivePurchaseSchema,
  stockReduceSchema,
  supplierPaymentSchema,
  wholesalerUpsertSchema,
} from '../validators';

export const erpController = {
  // Public Storefront Combos
  listPublicCombos: asyncHandler(async (req, res) => {
    const featuredOnly = req.query.featured === 'true';
    const result = await comboService.listStorefrontCombos(featuredOnly);
    res.json(result);
  }),

  getPublicComboDetail: asyncHandler(async (req, res) => {
    const result = await comboService.getComboBySlugOrId(String(req.params.slug || ''));
    res.json(result);
  }),

  // Admin Combos CRUD
  listAdminCombos: asyncHandler(async (_req, res) => {
    const result = await comboService.listAdminCombos();
    res.json(result);
  }),

  createCombo: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = comboUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid combo configuration.', details: parsed.error.flatten() });
      return;
    }
    const result = await comboService.createCombo(parsed.data, admin);
    res.status(201).json(result);
  }),

  updateCombo: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = comboUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid combo configuration.', details: parsed.error.flatten() });
      return;
    }
    const result = await comboService.updateCombo(String(req.params.id || ''), parsed.data, admin);
    res.json(result);
  }),

  deleteCombo: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await comboService.deleteCombo(String(req.params.id || ''), admin);
    res.json(result);
  }),

  // Admin Order Detail (Customer + Shipping/Billing + Combo Breakdown + Status Audit History)
  getAdminOrderDetail: asyncHandler(async (req, res) => {
    const result = await orderService.getAdminOrderDetail(String(req.params.id || ''));
    res.json(result);
  }),

  // Wholesalers & Clickable Wholesaler Profile + Payment Ledger
  listWholesalers: asyncHandler(async (req, res) => {
    const search = req.query.search ? String(req.query.search) : undefined;
    const result = await wholesaleService.listWholesalers(search);
    res.json(result);
  }),

  createWholesaler: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = wholesalerUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid wholesaler details.', details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.createWholesaler(parsed.data, admin);
    res.status(201).json(result);
  }),

  updateWholesaler: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = wholesalerUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid wholesaler details.', details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.updateWholesaler(
      String(req.params.id || ''),
      parsed.data,
      admin,
    );
    res.json(result);
  }),

  deleteWholesaler: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const result = await wholesaleService.deleteWholesaler(String(req.params.id || ''), admin);
    res.json(result);
  }),

  getWholesalerProfile: asyncHandler(async (req, res) => {
    const result = await wholesaleService.getWholesalerProfile(String(req.params.id || ''));
    res.json(result);
  }),

  recordSupplierPayment: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = supplierPaymentSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid supplier payment payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.recordSupplierPayment(
      String(req.params.id || ''),
      parsed.data,
      admin,
    );
    res.status(201).json(result);
  }),

  // Purchase Orders & Atomic Receiving
  listPurchases: asyncHandler(async (req, res) => {
    const result = await wholesaleService.listPurchases({
      wholesalerId: req.query.wholesalerId ? String(req.query.wholesalerId) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
    });
    res.json(result);
  }),

  getPurchaseDetail: asyncHandler(async (req, res) => {
    const result = await wholesaleService.getPurchaseDetail(String(req.params.id || ''));
    res.json(result);
  }),

  createPurchase: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = purchaseUpsertSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid purchase order payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.createPurchase(parsed.data, admin);
    res.status(201).json(result);
  }),

  updatePurchase: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = purchasePatchSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid purchase update payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.updatePurchase(
      String(req.params.id || ''),
      parsed.data,
      admin,
    );
    res.json(result);
  }),

  receivePurchase: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = receivePurchaseSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid stock receiving payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await wholesaleService.receivePurchaseItems(
      String(req.params.id || ''),
      parsed.data,
      admin,
    );
    res.json(result);
  }),

  // Inventory Overview & Immutable Transaction Ledger
  getInventoryOverview: asyncHandler(async (req, res) => {
    const result = await inventoryLedgerService.getInventoryOverview({
      search: req.query.search ? String(req.query.search) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
    });
    res.json(result);
  }),

  getReservedInventorySummary: asyncHandler(async (_req, res) => {
    const result = await inventoryLedgerService.getReservedInventorySummary();
    res.json(result);
  }),

  listInventoryTransactions: asyncHandler(async (req, res) => {
    const limit = req.query.limit ? Number.parseInt(String(req.query.limit), 10) : 300;
    const result = await inventoryLedgerService.listTransactions({
      productId: req.query.productId ? String(req.query.productId) : undefined,
      variantId: req.query.variantId ? String(req.query.variantId) : undefined,
      transactionType: req.query.transactionType ? String(req.query.transactionType) : undefined,
      sku: req.query.sku ? String(req.query.sku) : undefined,
      reason: req.query.reason ? String(req.query.reason) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
      limit: Number.isFinite(limit) && limit > 0 ? Math.min(2000, limit) : 300,
    });
    res.json(result);
  }),

  recordInventoryMovement: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = inventoryMovementSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid inventory movement payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await inventoryLedgerService.recordMovement(parsed.data, admin);
    res.status(201).json(result);
  }),

  reduceInventoryStock: asyncHandler(async (req, res) => {
    const admin = (req as AuthenticatedAdminRequest).adminUser;
    const parsed = stockReduceSchema.safeParse(stripDollarKeys(req.body || {}));
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid stock reduction payload.', details: parsed.error.flatten() });
      return;
    }
    const result = await inventoryLedgerService.reduceVariantStock(parsed.data, admin);
    res.status(result.duplicate ? 200 : 201).json(result);
  }),
};
