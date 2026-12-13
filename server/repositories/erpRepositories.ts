/**
 * ERP Repositories (`server/repositories/erpRepositories.ts`)
 *
 * Covers:
 * - Combos (`combos`)
 * - Wholesalers (`wholesalers`)
 * - Purchases (`purchases`)
 * - Supplier Payments (`supplierPayments`)
 * - FIFO Purchase Lots (`purchaseLots`)
 * - Order Status History (`orderStatusHistory`)
 */

import type { ClientSession } from 'mongoose';
import type {
  Combo,
  OrderStatusHistoryRecord,
  PurchaseLot,
  PurchaseOrder,
  SupplierPayment,
  Wholesaler,
} from '../../src/shared/types';
import { db } from '../db';
import {
  ComboModel,
  OrderStatusHistoryModel,
  PurchaseLotModel,
  PurchaseModel,
  SupplierPaymentModel,
  WholesalerModel,
} from '../models';
import { HttpError } from '../utils';
import { assertDatabaseAvailable, withConcurrencyLock } from './storageMode';

function stripMongoInternal<T>(doc: unknown): T {
  if (!doc || typeof doc !== 'object') return doc as T;
  const obj = { ...(doc as Record<string, unknown>) };
  delete obj._id;
  delete obj.__v;
  if (obj.createdAt instanceof Date) obj.createdAt = obj.createdAt.toISOString();
  if (obj.updatedAt instanceof Date) obj.updatedAt = obj.updatedAt.toISOString();
  return obj as T;
}

export const comboRepository = {
  async findAll(options: { activeOnly?: boolean } = {}): Promise<Combo[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = { deletedAt: null };
      if (options.activeOnly) filter.active = true;
      const docs = await ComboModel.find(filter).sort({ featured: -1, createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<Combo>(d));
    }
    const list = db.devState.combos || [];
    const filtered = options.activeOnly ? list.filter((c) => c.active) : [...list];
    return filtered.sort((a, b) => Number(b.featured) - Number(a.featured) || b.createdAt.localeCompare(a.createdAt));
  },

  async findById(id: string): Promise<Combo | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await ComboModel.findOne({ id, deletedAt: null }).lean();
      return doc ? stripMongoInternal<Combo>(doc) : null;
    }
    return (db.devState.combos || []).find((c) => c.id === id) || null;
  },

  async findBySlugOrId(slugOrId: string): Promise<Combo | null> {
    const clean = slugOrId.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await ComboModel.findOne({
        $or: [{ id: slugOrId }, { slug: clean }],
        deletedAt: null,
      }).lean();
      return doc ? stripMongoInternal<Combo>(doc) : null;
    }
    return (
      (db.devState.combos || []).find((c) => c.id === slugOrId || c.slug.toLowerCase() === clean) ||
      null
    );
  },

  async existsBySlug(slug: string, excludeId?: string): Promise<boolean> {
    const clean = slug.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = { slug: clean, deletedAt: null };
      if (excludeId) filter.id = { $ne: excludeId };
      return (await ComboModel.countDocuments(filter)) > 0;
    }
    return (db.devState.combos || []).some(
      (c) => c.slug.toLowerCase() === clean && c.id !== excludeId,
    );
  },

  async create(combo: Combo): Promise<Combo> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await ComboModel.create(combo);
      return stripMongoInternal<Combo>(created.toObject());
    }
    if (!Array.isArray(db.devState.combos)) db.devState.combos = [];
    db.devState.combos.unshift(combo);
    db.persistDevStore();
    return combo;
  },

  async updateById(id: string, patch: Partial<Combo>): Promise<Combo | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await ComboModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: patch },
        { new: true },
      ).lean();
      return updated ? stripMongoInternal<Combo>(updated) : null;
    }
    const existing = (db.devState.combos || []).find((c) => c.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },

  async deleteById(id: string): Promise<Combo | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const removed = await ComboModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: { deletedAt: new Date(), active: false } },
        { new: true },
      ).lean();
      return removed ? stripMongoInternal<Combo>(removed) : null;
    }
    const list = db.devState.combos || [];
    const idx = list.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    db.persistDevStore();
    return removed;
  },
};

export const wholesalerRepository = {
  async findAll(): Promise<Wholesaler[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await WholesalerModel.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<Wholesaler>(d));
    }
    return [...(db.devState.wholesalers || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async findById(id: string): Promise<Wholesaler | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await WholesalerModel.findOne({ id }).lean();
      return doc ? stripMongoInternal<Wholesaler>(doc) : null;
    }
    return (db.devState.wholesalers || []).find((w) => w.id === id) || null;
  },

  async create(wholesaler: Wholesaler): Promise<Wholesaler> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await WholesalerModel.create(wholesaler);
      return stripMongoInternal<Wholesaler>(created.toObject());
    }
    if (!Array.isArray(db.devState.wholesalers)) db.devState.wholesalers = [];
    db.devState.wholesalers.unshift(wholesaler);
    db.persistDevStore();
    return wholesaler;
  },

  async updateById(id: string, patch: Partial<Wholesaler>): Promise<Wholesaler | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await WholesalerModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true },
      ).lean();
      return updated ? stripMongoInternal<Wholesaler>(updated) : null;
    }
    const existing = (db.devState.wholesalers || []).find((w) => w.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },

  async deleteById(id: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await WholesalerModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const list = db.devState.wholesalers || [];
    const idx = list.findIndex((w) => w.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    db.persistDevStore();
    return true;
  },
};

export const purchaseRepository = {
  async findAll(options: { wholesalerId?: string; status?: string } = {}): Promise<PurchaseOrder[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (options.wholesalerId) filter.wholesalerId = options.wholesalerId;
      if (options.status && options.status !== 'all') filter.status = options.status;
      const docs = await PurchaseModel.find(filter).sort({ purchaseDate: -1, createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<PurchaseOrder>(d));
    }
    let list = [...(db.devState.purchases || [])];
    if (options.wholesalerId) list = list.filter((p) => p.wholesalerId === options.wholesalerId);
    if (options.status && options.status !== 'all') list = list.filter((p) => p.status === options.status);
    return list.sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate) || b.createdAt.localeCompare(a.createdAt));
  },

  async findById(id: string, session?: ClientSession): Promise<PurchaseOrder | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await PurchaseModel.findOne({ id }, null, { session }).lean();
      return doc ? stripMongoInternal<PurchaseOrder>(doc) : null;
    }
    return (db.devState.purchases || []).find((p) => p.id === id) || null;
  },

  async create(purchase: PurchaseOrder, session?: ClientSession): Promise<PurchaseOrder> {
    const mode = assertDatabaseAvailable();
    const normalized: PurchaseOrder = {
      ...purchase,
      purchaseNumber: purchase.purchaseNumber.trim().toUpperCase(),
    };
    if (mode === 'mongodb') {
      try {
        const [created] = await PurchaseModel.create([normalized], session ? { session } : undefined);
        return stripMongoInternal<PurchaseOrder>(created.toObject());
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) {
          throw new HttpError(409, 'Purchase number already exists.', 'DUPLICATE_PURCHASE');
        }
        throw err;
      }
    }
    if (!Array.isArray(db.devState.purchases)) db.devState.purchases = [];
    if (db.devState.purchases.some((p) => p.purchaseNumber.toUpperCase() === normalized.purchaseNumber)) {
      throw new HttpError(409, 'Purchase number already exists.', 'DUPLICATE_PURCHASE');
    }
    db.devState.purchases.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },

  async deleteById(id: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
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

  async updateById(
    id: string,
    patch: Partial<PurchaseOrder>,
    session?: ClientSession,
  ): Promise<PurchaseOrder | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await PurchaseModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true, session },
      ).lean();
      return updated ? stripMongoInternal<PurchaseOrder>(updated) : null;
    }
    const existing = (db.devState.purchases || []).find((p) => p.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },
};

export const supplierPaymentRepository = {
  async findByWholesaler(wholesalerId: string): Promise<SupplierPayment[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await SupplierPaymentModel.find({ wholesalerId })
        .sort({ paymentDate: -1, createdAt: -1 })
        .lean();
      return docs.map((d) => stripMongoInternal<SupplierPayment>(d));
    }
    return (db.devState.supplierPayments || [])
      .filter((p) => p.wholesalerId === wholesalerId)
      .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt));
  },

  async findAll(): Promise<SupplierPayment[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await SupplierPaymentModel.find({}).sort({ paymentDate: -1, createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<SupplierPayment>(d));
    }
    return [...(db.devState.supplierPayments || [])];
  },

  async create(payment: SupplierPayment, session?: ClientSession): Promise<SupplierPayment> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const [created] = await SupplierPaymentModel.create(
        [payment],
        session ? { session } : undefined,
      );
      return stripMongoInternal<SupplierPayment>(created.toObject());
    }
    if (!Array.isArray(db.devState.supplierPayments)) db.devState.supplierPayments = [];
    db.devState.supplierPayments.unshift(payment);
    db.persistDevStore();
    return payment;
  },

  async deleteById(id: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await SupplierPaymentModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const list = db.devState.supplierPayments || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    db.persistDevStore();
    return true;
  },
};

export const purchaseLotRepository = {
  async findAll(options: { wholesalerId?: string; variantId?: string } = {}): Promise<PurchaseLot[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (options.wholesalerId) filter.wholesalerId = options.wholesalerId;
      if (options.variantId) filter.variantId = options.variantId;
      const docs = await PurchaseLotModel.find(filter).sort({ receivedAt: 1 }).lean();
      return docs.map((d) => stripMongoInternal<PurchaseLot>(d));
    }
    return (db.devState.purchaseLots || [])
      .filter(
        (l) =>
          (!options.wholesalerId || l.wholesalerId === options.wholesalerId) &&
          (!options.variantId || l.variantId === options.variantId),
      )
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  },

  async createMany(lots: PurchaseLot[], session?: ClientSession): Promise<PurchaseLot[]> {
    if (!lots.length) return [];
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await PurchaseLotModel.create(lots, session ? { session } : undefined);
      return docs.map((d) => stripMongoInternal<PurchaseLot>(d.toObject()));
    }
    if (!Array.isArray(db.devState.purchaseLots)) db.devState.purchaseLots = [];
    db.devState.purchaseLots.push(...lots);
    db.persistDevStore();
    return lots;
  },

  async allocateFifoForSale(
    variantId: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<Array<{ lotId: string; quantity: number }>> {
    if (quantity <= 0) return [];
    const mode = assertDatabaseAvailable();
    return withConcurrencyLock(`fifo-lot:${variantId}`, async () => {
      if (mode === 'mongodb') {
        const openLots = await PurchaseLotModel.find(
          { variantId, remainingQuantity: { $gt: 0 } },
          null,
          { session },
        )
          .sort({ receivedAt: 1 })
          .lean();

        let left = quantity;
        const allocations: Array<{ lotId: string; quantity: number }> = [];
        for (const lot of openLots) {
          if (left <= 0) break;
          const avail = Number(lot.remainingQuantity || 0);
          if (avail <= 0) continue;
          const take = Math.min(avail, left);
          await PurchaseLotModel.updateOne(
            { id: lot.id },
            { $inc: { remainingQuantity: -take, soldQuantity: take } },
            { session },
          );
          allocations.push({ lotId: String(lot.id), quantity: take });
          left -= take;
        }
        return allocations;
      }

      if (!Array.isArray(db.devState.purchaseLots)) db.devState.purchaseLots = [];
      const openLots = db.devState.purchaseLots
        .filter((l) => l.variantId === variantId && l.remainingQuantity > 0)
        .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
      let left = quantity;
      const allocations: Array<{ lotId: string; quantity: number }> = [];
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

  async releaseFifoAllocations(
    allocations: Array<{ lotId: string; quantity: number }>,
    session?: ClientSession,
  ): Promise<void> {
    if (!allocations.length) return;
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      for (const alloc of allocations) {
        await PurchaseLotModel.updateOne(
          { id: alloc.lotId },
          { $inc: { remainingQuantity: alloc.quantity, soldQuantity: -alloc.quantity } },
          { session },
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

  async restockLatestForVariant(
    variantId: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<void> {
    if (quantity <= 0) return;
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const soldLots = await PurchaseLotModel.find(
        { variantId, soldQuantity: { $gt: 0 } },
        null,
        { session },
      )
        .sort({ receivedAt: -1 })
        .lean();
      let left = quantity;
      for (const lot of soldLots) {
        if (left <= 0) break;
        const canRestore = Math.min(Number(lot.soldQuantity || 0), left);
        if (canRestore <= 0) continue;
        await PurchaseLotModel.updateOne(
          { id: lot.id },
          { $inc: { remainingQuantity: canRestore, soldQuantity: -canRestore } },
          { session },
        );
        left -= canRestore;
      }
      return;
    }
    const soldLots = (db.devState.purchaseLots || [])
      .filter((l) => l.variantId === variantId && l.soldQuantity > 0)
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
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

  async deleteByIds(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await PurchaseLotModel.deleteMany({ id: { $in: ids } });
      return;
    }
    const idSet = new Set(ids);
    db.devState.purchaseLots = (db.devState.purchaseLots || []).filter((l) => !idSet.has(l.id));
    db.persistDevStore();
  },

  async recordSupplierReturnForVariant(
    variantId: string,
    quantity: number,
    wholesalerId?: string,
    session?: ClientSession,
  ): Promise<void> {
    if (quantity <= 0) return;
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = { variantId, remainingQuantity: { $gt: 0 } };
      if (wholesalerId) filter.wholesalerId = wholesalerId;
      const openLots = await PurchaseLotModel.find(filter, null, { session })
        .sort({ receivedAt: -1 })
        .lean();
      let left = quantity;
      for (const lot of openLots) {
        if (left <= 0) break;
        const take = Math.min(Number(lot.remainingQuantity || 0), left);
        if (take <= 0) continue;
        await PurchaseLotModel.updateOne(
          { id: lot.id },
          { $inc: { remainingQuantity: -take, returnedQuantity: take } },
          { session },
        );
        left -= take;
      }
      return;
    }
    const openLots = (db.devState.purchaseLots || [])
      .filter(
        (l) =>
          l.variantId === variantId &&
          l.remainingQuantity > 0 &&
          (!wholesalerId || l.wholesalerId === wholesalerId),
      )
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    let left = quantity;
    for (const lot of openLots) {
      if (left <= 0) break;
      const take = Math.min(lot.remainingQuantity, left);
      lot.remainingQuantity -= take;
      lot.returnedQuantity += take;
      left -= take;
    }
    db.persistDevStore();
  },
};

export const orderStatusHistoryRepository = {
  async record(entry: OrderStatusHistoryRecord, session?: ClientSession): Promise<OrderStatusHistoryRecord> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const [created] = await OrderStatusHistoryModel.create(
        [entry],
        session ? { session } : undefined,
      );
      return stripMongoInternal<OrderStatusHistoryRecord>(created.toObject());
    }
    if (!Array.isArray(db.devState.orderStatusHistory)) db.devState.orderStatusHistory = [];
    db.devState.orderStatusHistory.unshift(entry);
    db.persistDevStore();
    return entry;
  },

  async findByOrderId(orderId: string): Promise<OrderStatusHistoryRecord[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await OrderStatusHistoryModel.find({ orderId }).sort({ timestamp: -1 }).lean();
      return docs.map((d) => stripMongoInternal<OrderStatusHistoryRecord>(d));
    }
    return (db.devState.orderStatusHistory || [])
      .filter((h) => h.orderId === orderId)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  },
};
