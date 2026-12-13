/**
 * Inventory Overview & Immutable Transaction Ledger Service
 * (`server/services/inventoryLedgerService.ts`)
 */
import crypto from 'crypto';
import {
  computeInventoryOverviewRows,
  computeReservedOrdersByVariant,
  type ReservedOrderSummary,
} from '../../src/shared/erp';
import type {
  AdminUser,
  InventoryTransaction,
  InventoryTransactionType,
  StockRemovalReason,
} from '../../src/shared/types';
import {
  auditLogRepository,
  inventoryTransactionRepository,
  orderRepository,
  productRepository,
  purchaseLotRepository,
  storeSettingsRepository,
  withConcurrencyLock,
} from '../repositories';
import { HttpError } from '../utils';
import { mongoLifecycle } from './mongoLifecycle';

export interface ReduceVariantStockPayload {
  productId: string;
  variantId: string;
  quantity?: number;
  removeAll?: boolean;
  reason: StockRemovalReason;
  notes?: string;
  wholesalerId?: string;
  idempotencyKey?: string;
  acknowledgeReservedConflict?: boolean;
}

export const inventoryLedgerService = {
  async getInventoryOverview(filters?: { search?: string; status?: string }) {
    const [settings, products, transactions, orders, lots] = await Promise.all([
      storeSettingsRepository.get(),
      productRepository.findAll(),
      inventoryTransactionRepository.findAll({ limit: 5000 }),
      orderRepository.findAll(),
      purchaseLotRepository.findAll(),
    ]);

    let rows = computeInventoryOverviewRows({
      products,
      transactions,
      orders,
      purchaseLots: lots,
      lowStockThreshold: settings.lowStockThreshold || 5,
    });

    if (filters?.search) {
      const q = filters.search.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.productName.toLowerCase().includes(q) ||
          r.sku.toLowerCase().includes(q) ||
          r.color.toLowerCase().includes(q) ||
          r.size.toLowerCase().includes(q),
      );
    }

    if (filters?.status && filters.status !== 'All') {
      rows = rows.filter((r) => r.status === filters.status);
    }

    const totalStockValue = rows.reduce((s, r) => s + r.stockValue, 0);
    const totalAvailableUnits = rows.reduce((s, r) => s + r.currentAvailableStock, 0);
    const totalDamagedUnits = rows.reduce((s, r) => s + r.damagedStock, 0);
    const lowStockCount = rows.filter((r) => r.status === 'Low Stock' || r.status === 'Out of Stock').length;

    return {
      rows,
      summary: {
        totalSkus: rows.length,
        totalAvailableUnits,
        totalStockValue: Math.round(totalStockValue * 100) / 100,
        totalDamagedUnits,
        lowStockCount,
      },
      lowStockThreshold: settings.lowStockThreshold,
    };
  },

  async getReservedInventorySummary(): Promise<{
    reservedByVariant: Record<string, { totalQuantity: number; orders: ReservedOrderSummary[] }>;
  }> {
    const orders = await orderRepository.findAll();
    const map = computeReservedOrdersByVariant(orders);
    const reservedByVariant: Record<string, { totalQuantity: number; orders: ReservedOrderSummary[] }> = {};
    for (const [variantId, summary] of map.entries()) {
      reservedByVariant[variantId] = summary;
    }
    return { reservedByVariant };
  },

  async listTransactions(filters?: {
    productId?: string;
    variantId?: string;
    transactionType?: string;
    sku?: string;
    reason?: string;
    search?: string;
    from?: string;
    to?: string;
    limit?: number;
  }) {
    const transactions = await inventoryTransactionRepository.findAll({
      productId: filters?.productId,
      variantId: filters?.variantId,
      transactionType: filters?.transactionType,
      sku: filters?.sku,
      reason: filters?.reason,
      search: filters?.search,
      from: filters?.from,
      to: filters?.to,
      limit: filters?.limit || 300,
    });
    return { transactions };
  },

  /**
   * Manual Stock Reduction / Remove All Stock with atomic non-negative MongoDB guarantees,
   * idempotency protection, pending-order conflict awareness, and immutable ledger logging.
   */
  async reduceVariantStock(payload: ReduceVariantStockPayload, admin: AdminUser) {
    const idempotencyKey = payload.idempotencyKey?.trim() || undefined;
    if (idempotencyKey) {
      const existing = await inventoryTransactionRepository.findByIdempotencyKey(idempotencyKey);
      if (existing) {
        return {
          transaction: existing,
          stock: existing.newStock,
          variantAvailable: existing.newStock > 0,
          duplicate: true,
          reservedConflict: null,
        };
      }
    }

    return withConcurrencyLock(`inv-move:${payload.productId}:${payload.variantId}`, async () => {
      if (idempotencyKey) {
        const existingLocked = await inventoryTransactionRepository.findByIdempotencyKey(idempotencyKey);
        if (existingLocked) {
          return {
            transaction: existingLocked,
            stock: existingLocked.newStock,
            variantAvailable: existingLocked.newStock > 0,
            duplicate: true,
            reservedConflict: null,
          };
        }
      }

      const product = await productRepository.findById(payload.productId);
      if (!product) {
        throw new HttpError(404, 'Selected product was not found.');
      }
      const variant = product.variants.find((v) => v.id === payload.variantId);
      if (!variant) {
        throw new HttpError(404, 'Selected product variant was not found.');
      }

      if (variant.stock <= 0) {
        throw new HttpError(400, `${product.name} (${variant.sku}) is already at 0 stock.`);
      }

      const qty = payload.removeAll
        ? variant.stock
        : Math.floor(Number(payload.quantity || 0));

      if (!Number.isFinite(qty) || qty <= 0) {
        throw new HttpError(400, 'Stock removal quantity must be a positive integer.');
      }
      if (qty > variant.stock) {
        throw new HttpError(
          400,
          `Cannot remove ${qty} unit(s); only ${variant.stock} unit(s) currently available for ${variant.sku}.`,
          'INSUFFICIENT_STOCK',
        );
      }

      const orders = await orderRepository.findAll();
      const reservedMap = computeReservedOrdersByVariant(orders);
      const reservedInfo = reservedMap.get(variant.id) || null;
      const projectedNewStock = variant.stock - qty;

      if (
        reservedInfo &&
        reservedInfo.totalQuantity > 0 &&
        projectedNewStock < reservedInfo.totalQuantity &&
        !payload.acknowledgeReservedConflict
      ) {
        throw new HttpError(
          409,
          `Active pending orders reserve ${reservedInfo.totalQuantity} unit(s) of ${variant.sku}. Confirm conflict resolution to reduce stock to ${projectedNewStock}.`,
          'RESERVED_STOCK_CONFLICT',
          {
            reservedStock: reservedInfo.totalQuantity,
            projectedNewStock,
            activeOrders: reservedInfo.orders,
          },
        );
      }

      const mappedType: Extract<
        InventoryTransactionType,
        'Stock Adjustment' | 'Damaged Stock' | 'Supplier Return'
      > =
        payload.reason === 'Damaged Product'
          ? 'Damaged Stock'
          : payload.reason === 'Supplier Return'
            ? 'Supplier Return'
            : 'Stock Adjustment';

      const cleanNotes = payload.notes?.trim() || undefined;
      const reasonSummary = payload.removeAll
        ? `${payload.reason} (Remove All Stock)`
        : payload.reason;

      const now = new Date().toISOString();
      const recorded = await mongoLifecycle.runTransaction<InventoryTransaction>(async (tx) => {
        const adj = await productRepository.atomicAdjustVariantStock(
          payload.productId,
          payload.variantId,
          -qty,
          { allowClampToZero: false, session: tx.session },
        );
        if (!adj) {
          throw new HttpError(
            409,
            'Variant stock changed concurrently or is insufficient for this removal. Please refresh and retry.',
            'STOCK_CONFLICT',
          );
        }

        tx.registerRollback(async () => {
          await productRepository.atomicAdjustVariantStock(
            payload.productId,
            payload.variantId,
            qty,
            { allowClampToZero: true },
          );
        });

        if (mappedType === 'Supplier Return') {
          await purchaseLotRepository.recordSupplierReturnForVariant(
            payload.variantId,
            qty,
            payload.wholesalerId,
            tx.session,
          );
        }

        const txRecord = await inventoryTransactionRepository.record(
          {
            id: `inv-${crypto.randomUUID().slice(0, 8)}`,
            productId: adj.product.id,
            productName: adj.product.name,
            variantId: adj.variant.id,
            sku: adj.variant.sku,
            color: adj.variant.color,
            size: adj.variant.size,
            transactionType: mappedType,
            quantityAdded: 0,
            quantityDeducted: qty,
            delta: -qty,
            previousStock: adj.previousStock,
            newStock: adj.newStock,
            wholesalerId: payload.wholesalerId,
            adjustmentReason: payload.reason,
            reason: reasonSummary,
            notes: cleanNotes,
            actor: admin.email,
            adminId: admin.id,
            idempotencyKey,
            createdAt: now,
          },
          tx.session,
        );

        tx.registerRollback(async () => {
          await inventoryTransactionRepository.deleteById(txRecord.id);
        });

        return txRecord;
      });

      const conflictNote =
        reservedInfo && recorded.newStock < reservedInfo.totalQuantity
          ? ` [CONFLICT ACKNOWLEDGED: ${reservedInfo.totalQuantity} reserved across ${reservedInfo.orders.map((o) => o.orderNumber).join(', ')}]`
          : '';

      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: payload.removeAll ? 'STOCK_REMOVED_ALL' : 'STOCK_REDUCED',
        target: `${recorded.sku} · -${qty} (${recorded.previousStock}→${recorded.newStock}) · ${payload.reason}${conflictNote}`,
        timestamp: now,
      });

      return {
        transaction: recorded,
        stock: recorded.newStock,
        variantAvailable: recorded.newStock > 0,
        duplicate: false,
        reservedConflict:
          reservedInfo && recorded.newStock < reservedInfo.totalQuantity ? reservedInfo : null,
      };
    });
  },

  async recordMovement(
    payload: {
      productId: string;
      variantId: string;
      transactionType: Extract<
        InventoryTransactionType,
        'Stock Adjustment' | 'Damaged Stock' | 'Supplier Return'
      >;
      quantity: number;
      direction?: 'add' | 'deduct';
      wholesalerId?: string;
      reason?: string;
      notes?: string;
    },
    admin: AdminUser,
  ) {
    const qty = Math.floor(Number(payload.quantity || 0));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new HttpError(400, 'Movement quantity must be a positive integer.');
    }

    return withConcurrencyLock(`inv-move:${payload.productId}:${payload.variantId}`, async () => {
      let delta = -qty;
      if (payload.transactionType === 'Stock Adjustment' && payload.direction !== 'deduct') {
        delta = qty;
      }

      const now = new Date().toISOString();
      const recorded = await mongoLifecycle.runTransaction<InventoryTransaction>(async (tx) => {
        const adj = await productRepository.atomicAdjustVariantStock(
          payload.productId,
          payload.variantId,
          delta,
          { allowClampToZero: false, session: tx.session },
        );
        if (!adj) {
          throw new HttpError(
            400,
            'Could not apply movement. Verify the SKU exists and has sufficient stock for deduction.',
          );
        }

        tx.registerRollback(async () => {
          await productRepository.atomicAdjustVariantStock(
            payload.productId,
            payload.variantId,
            -delta,
            { allowClampToZero: true },
          );
        });

        // Update supplier lot remaining quantity on Supplier Return or Damaged Stock
        if (payload.transactionType === 'Supplier Return') {
          await purchaseLotRepository.recordSupplierReturnForVariant(
            payload.variantId,
            qty,
            payload.wholesalerId,
            tx.session,
          );
        }

        const txRecord = await inventoryTransactionRepository.record(
          {
            id: `inv-${crypto.randomUUID().slice(0, 8)}`,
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
            reason:
              payload.reason?.trim() ||
              `${payload.transactionType} (${delta > 0 ? `+${delta}` : delta})`,
            notes: payload.notes?.trim() || undefined,
            actor: admin.email,
            adminId: admin.id,
            createdAt: now,
          },
          tx.session,
        );

        tx.registerRollback(async () => {
          await inventoryTransactionRepository.deleteById(txRecord.id);
        });

        return txRecord;
      });

      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'INVENTORY_MOVEMENT_RECORDED',
        target: `${recorded.sku} · ${payload.transactionType} (${recorded.delta > 0 ? '+' : ''}${recorded.delta})`,
        timestamp: now,
      });

      return { transaction: recorded, stock: recorded.newStock };
    });
  },
};
