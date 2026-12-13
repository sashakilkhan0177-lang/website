/**
 * Inventory Overview & Immutable Transaction Ledger Service
 * (`server/services/inventoryLedgerService.ts`)
 */
import crypto from 'crypto';
import { computeInventoryOverviewRows } from '../../src/shared/erp';
import type {
  AdminUser,
  InventoryTransaction,
  InventoryTransactionType,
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

  async listTransactions(filters?: {
    productId?: string;
    variantId?: string;
    transactionType?: string;
    from?: string;
    to?: string;
    limit?: number;
  }) {
    const transactions = await inventoryTransactionRepository.findAll({
      productId: filters?.productId,
      variantId: filters?.variantId,
      transactionType: filters?.transactionType,
      from: filters?.from,
      to: filters?.to,
      limit: filters?.limit || 300,
    });
    return { transactions };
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
