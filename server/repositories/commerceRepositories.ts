/**
 * Commerce & Transaction Repositories (`server/repositories/commerceRepositories.ts`)
 *
 * Covers:
 * 8. Orders (`orders`) — with idempotency key lookup, pagination, filtering, status updates
 * 9. Payments (`payments`) — server-authoritative payment verification records
 * 10. Coupons (`coupons`) — atomic usage limit checks & increments
 * 11. Reviews (`reviews`) — with MongoDB aggregation for product rating stats
 * 12. Carts (`carts`) — abandoned cart persistence & conversion marking
 * 13. Inventory Transactions (`inventoryTransactions`) — immutable stock movement ledger
 * 14. Campaigns (`campaigns`)
 */

import type { ClientSession } from 'mongoose';
import type {
  Campaign,
  CartSnapshot,
  Coupon,
  InventoryAdjustment,
  Order,
  Review,
} from '../../src/shared/types';
import { db } from '../db';
import {
  CampaignModel,
  CartModel,
  CouponModel,
  InventoryTransactionModel,
  OrderModel,
  PaymentModel,
  ReviewModel,
} from '../models';
import type { PaginatedResult, PaymentRecord } from '../types';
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

// ============================================================================
// 8. ORDER REPOSITORY (`orders`)
// ============================================================================
export const orderRepository = {
  async findAll(options: {
    status?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<Order[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (options.status && options.status !== 'all') filter.status = options.status;
      let query = OrderModel.find(filter).sort({ createdAt: -1 });
      if (options.page && options.limit) {
        query = query.skip((options.page - 1) * options.limit).limit(options.limit);
      } else if (options.limit) {
        query = query.limit(options.limit);
      }
      const docs = await query.lean();
      return docs.map((d) => stripMongoInternal<Order>(d));
    }
    let list = [...db.devState.orders];
    if (options.status && options.status !== 'all') {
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

  async paginate(page = 1, limit = 25, status?: string): Promise<PaginatedResult<Order>> {
    const mode = assertDatabaseAvailable();
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (status && status !== 'all') filter.status = status;
      const [docs, total] = await Promise.all([
        OrderModel.find(filter)
          .sort({ createdAt: -1 })
          .skip((safePage - 1) * safeLimit)
          .limit(safeLimit)
          .lean(),
        OrderModel.countDocuments(filter),
      ]);
      const totalPages = Math.max(1, Math.ceil(total / safeLimit));
      return {
        items: docs.map((d) => stripMongoInternal<Order>(d)),
        pagination: { page: safePage, limit: safeLimit, total, totalPages, hasNext: safePage < totalPages },
      };
    }
    let list = [...db.devState.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (status && status !== 'all') list = list.filter((o) => o.status === status);
    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));
    return {
      items: list.slice((safePage - 1) * safeLimit, safePage * safeLimit),
      pagination: { page: safePage, limit: safeLimit, total, totalPages, hasNext: safePage < totalPages },
    };
  },

  async findById(id: string, session?: ClientSession): Promise<Order | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await OrderModel.findOne({ id }, null, { session }).lean();
      return doc ? stripMongoInternal<Order>(doc) : null;
    }
    return db.devState.orders.find((o) => o.id === id) || null;
  },

  async findByOrderNumber(orderNumber: string): Promise<Order | null> {
    const clean = orderNumber.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await OrderModel.findOne({ orderNumber: clean }).lean();
      return doc ? stripMongoInternal<Order>(doc) : null;
    }
    return db.devState.orders.find((o) => o.orderNumber.toUpperCase() === clean) || null;
  },

  async findByIdempotencyKey(
    idempotencyKey: string,
    customerEmail: string,
    session?: ClientSession,
  ): Promise<Order | null> {
    const cleanEmail = customerEmail.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await OrderModel.findOne(
        { idempotencyKey, customerEmail: cleanEmail },
        null,
        { session },
      ).lean();
      return doc ? stripMongoInternal<Order>(doc) : null;
    }
    return (
      db.devState.orders.find(
        (o) =>
          o.idempotencyKey === idempotencyKey &&
          o.customerEmail.toLowerCase() === cleanEmail,
      ) || null
    );
  },

  async findForCustomer(userId: string, email: string): Promise<Order[]> {
    const cleanEmail = email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await OrderModel.find({
        $or: [{ userId }, { customerEmail: cleanEmail }],
      })
        .sort({ createdAt: -1 })
        .lean();
      return docs.map((d) => stripMongoInternal<Order>(d));
    }
    return db.devState.orders
      .filter((o) => o.userId === userId || o.customerEmail.toLowerCase() === cleanEmail)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async create(order: Order, session?: ClientSession): Promise<Order> {
    const mode = assertDatabaseAvailable();
    const normalized: Order = {
      ...order,
      orderNumber: order.orderNumber.toUpperCase(),
      customerEmail: order.customerEmail.trim().toLowerCase(),
    };
    if (mode === 'mongodb') {
      const [created] = await OrderModel.create([normalized], session ? { session } : undefined);
      return stripMongoInternal<Order>(created.toObject());
    }
    db.devState.orders.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },

  async updateById(
    id: string,
    patch: Partial<Order>,
    session?: ClientSession,
  ): Promise<Order | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await OrderModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true, session },
      ).lean();
      return updated ? stripMongoInternal<Order>(updated) : null;
    }
    const existing = db.devState.orders.find((o) => o.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },

  async deleteById(id: string, session?: ClientSession): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await OrderModel.deleteOne({ id }, session ? { session } : undefined);
      return res.deletedCount > 0;
    }
    const idx = db.devState.orders.findIndex((o) => o.id === id);
    if (idx === -1) return false;
    db.devState.orders.splice(idx, 1);
    db.persistDevStore();
    return true;
  },

  async countCouponUsageByCustomer(
    couponCode: string,
    customerEmail: string,
    userId?: string | null,
  ): Promise<number> {
    const cleanCode = couponCode.trim().toUpperCase();
    const cleanEmail = customerEmail.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    const activeStatuses = { $nin: ['Cancelled', 'Refunded', 'Returned'] };
    if (mode === 'mongodb') {
      const customerMatch = userId
        ? { $or: [{ userId }, { customerEmail: cleanEmail }] }
        : { customerEmail: cleanEmail };
      return OrderModel.countDocuments({
        couponCode: cleanCode,
        status: activeStatuses,
        ...customerMatch,
      });
    }
    return db.devState.orders.filter(
      (o) =>
        (o.couponCode || '').toUpperCase() === cleanCode &&
        !['Cancelled', 'Refunded', 'Returned'].includes(o.status) &&
        ((userId && o.userId === userId) || o.customerEmail.toLowerCase() === cleanEmail),
    ).length;
  },

  async consumeDeliveryConfirmToken(
    orderId: string,
    tokenHash: string,
    nowIso: string,
  ): Promise<Order | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await OrderModel.findOneAndUpdate(
        {
          id: orderId,
          deliveryConfirmTokenHash: tokenHash,
          deliveryConfirmTokenExpiresAt: { $gt: nowIso },
          $or: [
            { deliveryConfirmTokenUsedAt: { $exists: false } },
            { deliveryConfirmTokenUsedAt: null },
            { deliveryConfirmTokenUsedAt: '' },
          ],
        },
        { $set: { deliveryConfirmTokenUsedAt: nowIso } },
        { new: true },
      ).lean();
      return updated ? stripMongoInternal<Order>(updated) : null;
    }
    return withConcurrencyLock(`delivery-token:${orderId}`, async () => {
      const existing = db.devState.orders.find((o) => o.id === orderId);
      if (!existing) return null;
      if (
        !existing.deliveryConfirmTokenHash ||
        existing.deliveryConfirmTokenHash !== tokenHash ||
        existing.deliveryConfirmTokenUsedAt ||
        !existing.deliveryConfirmTokenExpiresAt ||
        existing.deliveryConfirmTokenExpiresAt <= nowIso
      ) {
        return null;
      }
      existing.deliveryConfirmTokenUsedAt = nowIso;
      db.persistDevStore();
      return { ...existing };
    });
  },
};

// ============================================================================
// 9. PAYMENT REPOSITORY (`payments`)
// ============================================================================
export const paymentRepository = {
  async create(payment: PaymentRecord, session?: ClientSession): Promise<PaymentRecord> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const [created] = await PaymentModel.create([payment], session ? { session } : undefined);
      return stripMongoInternal<PaymentRecord>(created.toObject());
    }
    db.devState.payments.unshift(payment);
    db.persistDevStore();
    return payment;
  },

  async findByOrderNumber(orderNumber: string): Promise<PaymentRecord | null> {
    const clean = orderNumber.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await PaymentModel.findOne({ orderNumber: clean }).lean();
      return doc ? stripMongoInternal<PaymentRecord>(doc) : null;
    }
    return db.devState.payments.find((p) => p.orderNumber.toUpperCase() === clean) || null;
  },

  async updateStatusByOrderNumber(
    orderNumber: string,
    status: PaymentRecord['status'],
    meta?: { verifiedBy?: string; auditNote?: string },
    session?: ClientSession,
  ): Promise<PaymentRecord | null> {
    const clean = orderNumber.trim().toUpperCase();
    const now = new Date().toISOString();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await PaymentModel.findOneAndUpdate(
        { orderNumber: clean },
        {
          $set: {
            status,
            verifiedOnServer: status === 'Paid',
            ...(status === 'Paid' ? { verifiedAt: new Date() } : {}),
            ...(meta?.verifiedBy ? { verifiedBy: meta.verifiedBy } : {}),
            ...(meta?.auditNote ? { auditNote: meta.auditNote } : {}),
          },
        },
        { new: true, session },
      ).lean();
      return updated ? stripMongoInternal<PaymentRecord>(updated) : null;
    }
    const existing = db.devState.payments.find((p) => p.orderNumber.toUpperCase() === clean);
    if (!existing) return null;
    existing.status = status;
    existing.verifiedOnServer = status === 'Paid';
    if (status === 'Paid') existing.verifiedAt = now;
    if (meta?.verifiedBy) existing.verifiedBy = meta.verifiedBy;
    if (meta?.auditNote) existing.auditNote = meta.auditNote;
    existing.updatedAt = now;
    db.persistDevStore();
    return existing;
  },

  async deleteByOrderId(orderId: string, session?: ClientSession): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await PaymentModel.deleteOne({ orderId }, session ? { session } : undefined);
      return res.deletedCount > 0;
    }
    const idx = db.devState.payments.findIndex((p) => p.orderId === orderId);
    if (idx === -1) return false;
    db.devState.payments.splice(idx, 1);
    db.persistDevStore();
    return true;
  },
};

// ============================================================================
// 10. COUPON REPOSITORY (`coupons`)
// ============================================================================
export const couponRepository = {
  async findAll(): Promise<Coupon[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await CouponModel.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<Coupon>(d));
    }
    return [...db.devState.coupons];
  },

  async findByCode(code: string, session?: ClientSession): Promise<Coupon | null> {
    const clean = code.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await CouponModel.findOne({ code: clean }, null, { session }).lean();
      return doc ? stripMongoInternal<Coupon>(doc) : null;
    }
    return db.devState.coupons.find((c) => c.code.toUpperCase() === clean) || null;
  },

  async findById(id: string): Promise<Coupon | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await CouponModel.findOne({ id }).lean();
      return doc ? stripMongoInternal<Coupon>(doc) : null;
    }
    return db.devState.coupons.find((c) => c.id === id) || null;
  },

  async create(coupon: Coupon): Promise<Coupon> {
    const mode = assertDatabaseAvailable();
    const normalized: Coupon = { ...coupon, code: coupon.code.trim().toUpperCase() };
    if (mode === 'mongodb') {
      const created = await CouponModel.create(normalized);
      return stripMongoInternal<Coupon>(created.toObject());
    }
    db.devState.coupons.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },

  async updateById(id: string, patch: Partial<Coupon>): Promise<Coupon | null> {
    const normalizedPatch: Partial<Coupon> = {
      ...patch,
      ...(typeof patch.code === 'string' ? { code: patch.code.trim().toUpperCase() } : {}),
    };
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      try {
        const updated = await CouponModel.findOneAndUpdate(
          { id },
          { $set: normalizedPatch },
          { new: true },
        ).lean();
        return updated ? stripMongoInternal<Coupon>(updated) : null;
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) {
          throw new HttpError(409, 'A coupon with this code already exists.', 'DUPLICATE_COUPON');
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

  async deleteById(id: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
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
  async atomicIncrementUsage(code: string, session?: ClientSession): Promise<Coupon | null> {
    const clean = code.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await CouponModel.findOneAndUpdate(
        {
          code: clean,
          active: true,
          $or: [{ usageLimit: 0 }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
        },
        { $inc: { usedCount: 1 } },
        { new: true, session },
      ).lean();
      return updated ? stripMongoInternal<Coupon>(updated) : null;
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

  async atomicDecrementUsage(code: string, session?: ClientSession): Promise<void> {
    const clean = code.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await CouponModel.updateOne(
        { code: clean, usedCount: { $gt: 0 } },
        { $inc: { usedCount: -1 } },
        { session },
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
  },
};

// ============================================================================
// 11. REVIEW REPOSITORY (`reviews`)
// ============================================================================
export const reviewRepository = {
  async findAll(options: { status?: Review['status']; productId?: string } = {}): Promise<Review[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (options.status) filter.status = options.status;
      if (options.productId) filter.productId = options.productId;
      const docs = await ReviewModel.find(filter).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<Review>(d));
    }
    return db.devState.reviews.filter(
      (r) =>
        (!options.status || r.status === options.status) &&
        (!options.productId || r.productId === options.productId),
    );
  },

  async findById(id: string): Promise<Review | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await ReviewModel.findOne({ id }).lean();
      return doc ? stripMongoInternal<Review>(doc) : null;
    }
    return db.devState.reviews.find((r) => r.id === id) || null;
  },

  async findByProductAndOrder(productId: string, orderNumber: string): Promise<Review | null> {
    const cleanOrder = orderNumber.trim().toUpperCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await ReviewModel.findOne({ productId, orderNumber: cleanOrder }).lean();
      return doc ? stripMongoInternal<Review>(doc) : null;
    }
    return (
      db.devState.reviews.find(
        (r) => r.productId === productId && (r.orderNumber || '').toUpperCase() === cleanOrder,
      ) || null
    );
  },

  async create(review: Review): Promise<Review> {
    const normalized: Review = {
      ...review,
      ...(review.orderNumber ? { orderNumber: review.orderNumber.trim().toUpperCase() } : {}),
    };
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      try {
        const created = await ReviewModel.create(normalized);
        return stripMongoInternal<Review>(created.toObject());
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) {
          throw new HttpError(
            409,
            'You have already submitted a review for this product on this order.',
            'DUPLICATE_REVIEW',
          );
        }
        throw err;
      }
    }
    db.devState.reviews.unshift(normalized);
    db.persistDevStore();
    return normalized;
  },

  async updateById(id: string, patch: Partial<Review>): Promise<Review | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await ReviewModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true },
      ).lean();
      return updated ? stripMongoInternal<Review>(updated) : null;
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
  async aggregateRatingStats(productId: string): Promise<{ ratingAverage: number; ratingCount: number }> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const [agg] = await ReviewModel.aggregate<{ avgRating: number; count: number }>([
        { $match: { productId, status: 'Approved' } },
        { $group: { _id: '$productId', avgRating: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]);
      if (!agg) return { ratingAverage: 0, ratingCount: 0 };
      return {
        ratingAverage: Math.round(agg.avgRating * 10) / 10,
        ratingCount: agg.count,
      };
    }
    const approved = db.devState.reviews.filter((r) => r.productId === productId && r.status === 'Approved');
    return {
      ratingCount: approved.length,
      ratingAverage:
        approved.length > 0
          ? Math.round((approved.reduce((s, r) => s + r.rating, 0) / approved.length) * 10) / 10
          : 0,
    };
  },
};

// ============================================================================
// 12. CART REPOSITORY (`carts`)
// ============================================================================
export const cartRepository = {
  async findAbandoned(): Promise<CartSnapshot[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await CartModel.find({
        converted: false,
        'items.0': { $exists: true },
      })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean();
      return docs.map((d) => stripMongoInternal<CartSnapshot>(d));
    }
    return db.devState.carts.filter((c) => !c.converted && c.items.length > 0);
  },

  async findBySessionId(sessionId: string): Promise<CartSnapshot | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await CartModel.findOne({ sessionId }).lean();
      return doc ? stripMongoInternal<CartSnapshot>(doc) : null;
    }
    return db.devState.carts.find((c) => c.sessionId === sessionId) || null;
  },

  async upsert(cart: CartSnapshot): Promise<CartSnapshot> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await CartModel.findOneAndUpdate(
        { sessionId: cart.sessionId },
        { $set: { ...cart, updatedAt: new Date() } },
        { upsert: true, new: true },
      ).lean();
      return stripMongoInternal<CartSnapshot>(updated);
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

  async markConverted(sessionId: string, session?: ClientSession): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await CartModel.updateOne(
        { sessionId },
        { $set: { converted: true, updatedAt: new Date() } },
        { session },
      );
      return;
    }
    const existing = db.devState.carts.find((c) => c.sessionId === sessionId);
    if (existing) {
      existing.converted = true;
      db.persistDevStore();
    }
  },
};

// ============================================================================
// 13. INVENTORY TRANSACTION REPOSITORY (`inventoryTransactions`)
// ============================================================================
export const inventoryTransactionRepository = {
  async findRecent(limit = 100): Promise<InventoryAdjustment[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await InventoryTransactionModel.find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
      return docs.map((d) => stripMongoInternal<InventoryAdjustment>(d));
    }
    return db.devState.inventoryAdjustments.slice(0, limit);
  },

  async findByIdempotencyKey(idempotencyKey: string): Promise<InventoryAdjustment | null> {
    const clean = idempotencyKey.trim();
    if (!clean) return null;
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await InventoryTransactionModel.findOne({ idempotencyKey: clean }).lean();
      return doc ? stripMongoInternal<InventoryAdjustment>(doc) : null;
    }
    return db.devState.inventoryAdjustments.find((a) => a.idempotencyKey === clean) || null;
  },

  async findAll(options: {
    productId?: string;
    variantId?: string;
    transactionType?: string;
    sku?: string;
    reason?: string;
    search?: string;
    from?: string;
    to?: string;
    limit?: number;
  } = {}): Promise<InventoryAdjustment[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (options.productId) filter.productId = options.productId;
      if (options.variantId) filter.variantId = options.variantId;
      if (options.transactionType && options.transactionType !== 'all') {
        filter.transactionType = options.transactionType;
      }
      if (options.sku && options.sku !== 'all') {
        filter.sku = new RegExp(options.sku.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      }
      if (options.reason && options.reason !== 'all') {
        const escaped = options.reason.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
          { adjustmentReason: options.reason.trim() },
          { reason: new RegExp(escaped, 'i') },
        ];
      }
      if (options.search && options.search.trim()) {
        const rx = new RegExp(options.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const searchOr = [
          { id: rx },
          { productName: rx },
          { productId: rx },
          { sku: rx },
          { reason: rx },
          { adjustmentReason: rx },
          { notes: rx },
          { actor: rx },
        ];
        if (filter.$or) {
          filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
          delete filter.$or;
        } else {
          filter.$or = searchOr;
        }
      }
      if (options.from || options.to) {
        const range: Record<string, unknown> = {};
        if (options.from) range.$gte = new Date(options.from);
        if (options.to) range.$lte = new Date(options.to);
        filter.createdAt = range;
      }
      let q = InventoryTransactionModel.find(filter).sort({ createdAt: -1 });
      if (options.limit) q = q.limit(options.limit);
      const docs = await q.lean();
      return docs.map((d) => stripMongoInternal<InventoryAdjustment>(d));
    }

    let list = [...db.devState.inventoryAdjustments];
    if (options.productId) list = list.filter((t) => t.productId === options.productId);
    if (options.variantId) list = list.filter((t) => t.variantId === options.variantId);
    if (options.transactionType && options.transactionType !== 'all') {
      list = list.filter((t) => t.transactionType === options.transactionType);
    }
    if (options.sku && options.sku !== 'all') {
      const skuLower = options.sku.trim().toLowerCase();
      list = list.filter((t) => t.sku.toLowerCase().includes(skuLower));
    }
    if (options.reason && options.reason !== 'all') {
      const reasonLower = options.reason.trim().toLowerCase();
      list = list.filter(
        (t) =>
          (t.adjustmentReason || '').toLowerCase() === reasonLower ||
          (t.reason || '').toLowerCase().includes(reasonLower),
      );
    }
    if (options.search && options.search.trim()) {
      const q = options.search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.id.toLowerCase().includes(q) ||
          t.productName.toLowerCase().includes(q) ||
          t.productId.toLowerCase().includes(q) ||
          t.sku.toLowerCase().includes(q) ||
          (t.reason || '').toLowerCase().includes(q) ||
          (t.adjustmentReason || '').toLowerCase().includes(q) ||
          (t.notes || '').toLowerCase().includes(q) ||
          (t.actor || '').toLowerCase().includes(q),
      );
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

  async record(adj: InventoryAdjustment, session?: ClientSession): Promise<InventoryAdjustment> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const [created] = await InventoryTransactionModel.create(
        [adj],
        session ? { session } : undefined,
      );
      return stripMongoInternal<InventoryAdjustment>(created.toObject());
    }
    db.devState.inventoryAdjustments.unshift(adj);
    db.persistDevStore();
    return adj;
  },

  async deleteById(id: string, session?: ClientSession): Promise<void> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await InventoryTransactionModel.deleteOne({ id }, session ? { session } : undefined);
      return;
    }
    const idx = db.devState.inventoryAdjustments.findIndex((a) => a.id === id);
    if (idx !== -1) {
      db.devState.inventoryAdjustments.splice(idx, 1);
      db.persistDevStore();
    }
  },
};

// ============================================================================
// 14. CAMPAIGN REPOSITORY (`campaigns`)
// ============================================================================
export const campaignRepository = {
  async findAll(options: { activeOnly?: boolean } = {}): Promise<Campaign[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter = options.activeOnly ? { active: true } : {};
      const docs = await CampaignModel.find(filter).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<Campaign>(d));
    }
    return options.activeOnly
      ? db.devState.campaigns.filter((c) => c.active)
      : [...db.devState.campaigns];
  },

  async create(campaign: Campaign): Promise<Campaign> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await CampaignModel.create(campaign);
      return stripMongoInternal<Campaign>(created.toObject());
    }
    db.devState.campaigns.unshift(campaign);
    db.persistDevStore();
    return campaign;
  },
};
