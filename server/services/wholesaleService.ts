/**
 * Wholesaler, Purchase Order, Stock Receiving & Supplier Payment Ledger Service
 * (`server/services/wholesaleService.ts`)
 */
import crypto from 'crypto';
import { sanitizeImageUrl } from '../../src/shared/commerce';
import {
  buildWholesalerSummaryPreview,
  computeWholesalerFinancials,
  computeWholesalerProductHistory,
  isValidOptionalEmail,
  isValidPhoneNumber,
  normalizeFacebookUrl,
} from '../../src/shared/erp';
import type {
  AdminUser,
  Product,
  PurchaseItem,
  PurchaseLot,
  PurchaseOrder,
  PurchaseStatus,
  SupplierPaymentMethod,
} from '../../src/shared/types';
import {
  auditLogRepository,
  inventoryTransactionRepository,
  productRepository,
  purchaseLotRepository,
  purchaseRepository,
  supplierPaymentRepository,
  wholesalerRepository,
  withConcurrencyLock,
} from '../repositories';
import { HttpError, parseSafeIsoDate } from '../utils';
import { mongoLifecycle } from './mongoLifecycle';

export interface WholesalerPayload {
  name: string;
  companyName?: string;
  contactPerson?: string;
  phone: string;
  whatsappNumber?: string;
  email?: string;
  facebookUrl?: string;
  address?: string;
  paymentTerms?: string;
  notes?: string;
  active?: boolean;
}

export interface PurchasePayload {
  wholesalerId: string;
  invoiceNumber?: string;
  purchaseDate?: string;
  expectedDeliveryDate?: string;
  status?: 'Draft' | 'Pending';
  additionalCost?: number;
  paidAmount?: number;
  paymentMethod?: SupplierPaymentMethod;
  paymentReference?: string;
  invoiceAttachment?: string;
  notes?: string;
  items: Array<{
    productId: string;
    variantId: string;
    orderedQuantity: number;
    unitCost: number;
    note?: string;
  }>;
}

function sanitizeWholesalerInput(payload: WholesalerPayload) {
  const name = String(payload.name || '').trim();
  if (name.length < 2) {
    throw new HttpError(400, 'Wholesaler name must be at least 2 characters.');
  }
  const phone = String(payload.phone || '').trim();
  if (!isValidPhoneNumber(phone)) {
    throw new HttpError(400, 'Provide a valid primary phone number for the wholesaler.');
  }
  const whatsappNumber = String(payload.whatsappNumber || '').trim();
  if (whatsappNumber && !isValidPhoneNumber(whatsappNumber)) {
    throw new HttpError(400, 'WhatsApp number format is invalid.');
  }
  const email = String(payload.email || '').trim().toLowerCase();
  if (email && !isValidOptionalEmail(email)) {
    throw new HttpError(400, 'Wholesaler email address is invalid.');
  }
  const facebookUrl = normalizeFacebookUrl(payload.facebookUrl);
  if (payload.facebookUrl && payload.facebookUrl.trim() && !facebookUrl) {
    throw new HttpError(400, 'Facebook URL must be a valid http(s) URL.');
  }
  return {
    name,
    companyName: String(payload.companyName || name).trim(),
    contactPerson: String(payload.contactPerson || '').trim() || undefined,
    phone,
    whatsappNumber: whatsappNumber || undefined,
    email: email || undefined,
    facebookUrl: facebookUrl || undefined,
    address: String(payload.address || '').trim() || 'Dhaka, Bangladesh',
    paymentTerms: String(payload.paymentTerms || '').trim() || undefined,
    notes: String(payload.notes || '').trim() || undefined,
    active: payload.active !== false,
  };
}

async function resolvePurchaseItems(
  rawItems: PurchasePayload['items'],
  productsById: Map<string, Product>,
): Promise<PurchaseItem[]> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, 'At least one purchase item is required.');
  }
  const resolved: PurchaseItem[] = [];
  const seen = new Set<string>();
  for (const row of rawItems) {
    const qty = Math.floor(Number(row.orderedQuantity || 0));
    const unitCost = Number(row.unitCost);
    if (!row.productId || !row.variantId || qty < 1 || !Number.isFinite(unitCost) || unitCost < 0) {
      throw new HttpError(
        400,
        'Every purchase item needs a valid variant, positive quantity, and non-negative unit cost.',
      );
    }
    const key = `${row.productId}::${row.variantId}`;
    if (seen.has(key)) {
      throw new HttpError(
        400,
        'Duplicate variant line detected in purchase order. Combine quantities on one row.',
      );
    }
    seen.add(key);

    const prod = productsById.get(row.productId);
    if (!prod) throw new HttpError(400, `Product "${row.productId}" not found.`);
    const variant = prod.variants.find((v) => v.id === row.variantId);
    if (!variant) throw new HttpError(400, `Variant "${row.variantId}" not found on ${prod.name}.`);

    const roundedCost = Math.round(unitCost * 100) / 100;
    resolved.push({
      productId: prod.id,
      productName: prod.name,
      variantId: variant.id,
      sku: variant.sku,
      color: variant.color,
      size: variant.size,
      orderedQuantity: qty,
      receivedQuantity: 0,
      unitCost: roundedCost,
      totalCost: Math.round(roundedCost * qty * 100) / 100,
      note: row.note?.trim() || undefined,
    });
  }
  return resolved;
}

export const wholesaleService = {
  async listWholesalers(search?: string) {
    const [allWholesalers, purchases, payments] = await Promise.all([
      wholesalerRepository.findAll(),
      purchaseRepository.findAll(),
      supplierPaymentRepository.findAll(),
    ]);
    const cleanQ = (search || '').trim().toLowerCase();
    const wholesalers = cleanQ
      ? allWholesalers.filter(
          (w) =>
            w.name.toLowerCase().includes(cleanQ) ||
            w.companyName.toLowerCase().includes(cleanQ) ||
            w.phone.toLowerCase().includes(cleanQ) ||
            (w.email || '').toLowerCase().includes(cleanQ),
        )
      : allWholesalers;

    return {
      wholesalers: wholesalers.map((w) => {
        const wPurchases = purchases.filter((p) => p.wholesalerId === w.id);
        const wPayments = payments.filter((pay) => pay.wholesalerId === w.id);
        const financials = computeWholesalerFinancials(wPurchases, wPayments);
        return {
          ...w,
          summaryPreview: buildWholesalerSummaryPreview(w),
          financialSummary: financials,
        };
      }),
    };
  },

  async createWholesaler(payload: WholesalerPayload, admin: AdminUser) {
    const clean = sanitizeWholesalerInput(payload);
    const now = new Date().toISOString();
    const created = await wholesalerRepository.create({
      id: `whl-${crypto.randomUUID().slice(0, 8)}`,
      ...clean,
      createdAt: now,
      updatedAt: now,
    });

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'WHOLESALER_CREATED',
      target: `${created.name} (${created.phone})`,
      timestamp: now,
    });
    return { wholesaler: created };
  },

  async updateWholesaler(id: string, payload: WholesalerPayload, admin: AdminUser) {
    const existing = await wholesalerRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Wholesaler not found.');
    const clean = sanitizeWholesalerInput(payload);
    const now = new Date().toISOString();
    const updated = (await wholesalerRepository.updateById(id, {
      ...clean,
      updatedAt: now,
    }))!;

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'WHOLESALER_UPDATED',
      target: `${updated.name} (${updated.phone})`,
      timestamp: now,
    });
    return { wholesaler: updated };
  },

  async deleteWholesaler(id: string, admin: AdminUser) {
    const existing = await wholesalerRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Wholesaler not found.');
    const linkedPurchases = await purchaseRepository.findAll({ wholesalerId: id });
    if (linkedPurchases.length > 0) {
      throw new HttpError(
        409,
        `Cannot delete "${existing.name}" because ${linkedPurchases.length} purchase order(s) reference this supplier. Mark inactive instead.`,
        'WHOLESALER_HAS_PURCHASES',
      );
    }
    await wholesalerRepository.deleteById(id);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'WHOLESALER_DELETED',
      target: existing.name,
      timestamp: new Date().toISOString(),
    });
    return { ok: true };
  },

  async getWholesalerProfile(wholesalerId: string) {
    const wholesaler = await wholesalerRepository.findById(wholesalerId);
    if (!wholesaler) throw new HttpError(404, 'Wholesaler not found.');

    const [purchases, payments, lots, products] = await Promise.all([
      purchaseRepository.findAll({ wholesalerId }),
      supplierPaymentRepository.findByWholesaler(wholesalerId),
      purchaseLotRepository.findAll({ wholesalerId }),
      productRepository.findAll(),
    ]);

    const paidByPurchase = new Map<string, number>();
    for (const pay of payments) {
      if (pay.purchaseId) {
        paidByPurchase.set(pay.purchaseId, (paidByPurchase.get(pay.purchaseId) || 0) + pay.amount);
      }
    }

    const enrichedPurchases = purchases.map((po) => {
      const paidAmount = Math.round((paidByPurchase.get(po.id) || 0) * 100) / 100;
      const dueAmount = Math.max(0, Math.round((po.totalCost - paidAmount) * 100) / 100);
      return { ...po, paidAmount, dueAmount };
    });

    const financialSummary = computeWholesalerFinancials(purchases, payments);
    const productHistory = computeWholesalerProductHistory({
      wholesalerId,
      purchases,
      lots,
      products,
    });

    return {
      wholesaler,
      quickActions: buildWholesalerSummaryPreview(wholesaler),
      financialSummary,
      purchaseHistory: enrichedPurchases,
      supplierPayments: payments,
      productHistory,
    };
  },

  async recordSupplierPayment(
    wholesalerId: string,
    payload: {
      purchaseId?: string;
      amount: number;
      paymentMethod: SupplierPaymentMethod;
      reference?: string;
      note?: string;
      paymentDate?: string;
    },
    admin: AdminUser,
  ) {
    return withConcurrencyLock(`supplier-pay:${wholesalerId}`, async () => {
      const wholesaler = await wholesalerRepository.findById(wholesalerId);
      if (!wholesaler) throw new HttpError(404, 'Wholesaler not found.');

      const amount = Math.round(Number(payload.amount || 0) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new HttpError(400, 'Payment amount must be greater than zero.');
      }

      let linkedPurchase: PurchaseOrder | null = null;
      if (payload.purchaseId) {
        linkedPurchase = await purchaseRepository.findById(payload.purchaseId);
        if (!linkedPurchase || linkedPurchase.wholesalerId !== wholesalerId) {
          throw new HttpError(404, 'Linked purchase invoice not found for this wholesaler.');
        }
        if (linkedPurchase.status === 'Cancelled') {
          throw new HttpError(400, 'Cannot record payment against a cancelled purchase order.');
        }
      }

      const paymentDate = payload.paymentDate
        ? parseSafeIsoDate(payload.paymentDate, new Date().toISOString())
        : new Date().toISOString();
      if (!paymentDate) throw new HttpError(400, 'Invalid payment date.');
      const now = new Date().toISOString();

      const createdPayment = await supplierPaymentRepository.create({
        id: `spay-${crypto.randomUUID().slice(0, 8)}`,
        wholesalerId,
        purchaseId: linkedPurchase?.id,
        purchaseNumber: linkedPurchase?.purchaseNumber,
        amount,
        paymentMethod: payload.paymentMethod,
        reference: payload.reference?.trim() || undefined,
        paymentDate,
        note: payload.note?.trim() || undefined,
        recordedBy: admin.email,
        createdAt: now,
      });

      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'SUPPLIER_PAYMENT_RECORDED',
        target: `${wholesaler.name} · ৳${amount.toLocaleString()} (${payload.paymentMethod})`,
        timestamp: now,
      });

      const profile = await this.getWholesalerProfile(wholesalerId);
      return { payment: createdPayment, profile };
    });
  },

  async listPurchases(filters?: { wholesalerId?: string; status?: string; search?: string }) {
    const [purchases, payments] = await Promise.all([
      purchaseRepository.findAll({ wholesalerId: filters?.wholesalerId, status: filters?.status }),
      supplierPaymentRepository.findAll(),
    ]);
    const cleanQ = (filters?.search || '').trim().toLowerCase();
    const filtered = cleanQ
      ? purchases.filter(
          (p) =>
            p.purchaseNumber.toLowerCase().includes(cleanQ) ||
            (p.invoiceNumber || '').toLowerCase().includes(cleanQ) ||
            p.wholesalerName.toLowerCase().includes(cleanQ),
        )
      : purchases;

    const paidByPurchase = new Map<string, number>();
    for (const pay of payments) {
      if (pay.purchaseId) {
        paidByPurchase.set(pay.purchaseId, (paidByPurchase.get(pay.purchaseId) || 0) + pay.amount);
      }
    }

    return {
      purchases: filtered.map((p) => {
        const paidAmount = Math.round((paidByPurchase.get(p.id) || 0) * 100) / 100;
        return {
          ...p,
          paidAmount,
          dueAmount: Math.max(0, Math.round((p.totalCost - paidAmount) * 100) / 100),
        };
      }),
    };
  },

  async getPurchaseDetail(id: string) {
    const purchase = await purchaseRepository.findById(id);
    if (!purchase) throw new HttpError(404, 'Purchase order not found.');
    const [wholesaler, payments] = await Promise.all([
      wholesalerRepository.findById(purchase.wholesalerId),
      supplierPaymentRepository.findByWholesaler(purchase.wholesalerId),
    ]);
    const poPayments = payments.filter((p) => p.purchaseId === purchase.id);
    const paidAmount = Math.round(poPayments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
    return {
      purchase: {
        ...purchase,
        paidAmount,
        dueAmount: Math.max(0, Math.round((purchase.totalCost - paidAmount) * 100) / 100),
      },
      wholesaler,
      payments: poPayments,
    };
  },

  async createPurchase(payload: PurchasePayload, admin: AdminUser) {
    const wholesaler = await wholesalerRepository.findById(payload.wholesalerId);
    if (!wholesaler) throw new HttpError(404, 'Selected wholesaler does not exist.');

    const products = await productRepository.findAll();
    const byId = new Map(products.map((p) => [p.id, p]));
    const items = await resolvePurchaseItems(payload.items, byId);

    const subtotal = Math.round(items.reduce((sum, i) => sum + i.totalCost, 0) * 100) / 100;
    const additionalCost = Math.max(0, Math.round(Number(payload.additionalCost || 0) * 100) / 100);
    const totalCost = Math.round((subtotal + additionalCost) * 100) / 100;
    const paidAmount = Math.max(0, Math.round(Number(payload.paidAmount || 0) * 100) / 100);

    const purchaseDate = payload.purchaseDate
      ? parseSafeIsoDate(payload.purchaseDate, new Date().toISOString())
      : new Date().toISOString();
    if (!purchaseDate) throw new HttpError(400, 'Invalid purchase date.');

    const expectedDeliveryDate = payload.expectedDeliveryDate
      ? parseSafeIsoDate(payload.expectedDeliveryDate, '') || undefined
      : undefined;

    const now = new Date().toISOString();
    const purchaseNumber = `PO-${Date.now().toString().slice(-4)}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
    const initialStatus: PurchaseStatus = payload.status === 'Draft' ? 'Draft' : 'Pending';

    const created = await mongoLifecycle.runTransaction(async (tx) => {
      const po = await purchaseRepository.create(
        {
          id: `pur-${crypto.randomUUID().slice(0, 8)}`,
          purchaseNumber,
          invoiceNumber: payload.invoiceNumber?.trim() || undefined,
          wholesalerId: wholesaler.id,
          wholesalerName: wholesaler.name,
          purchaseDate,
          expectedDeliveryDate,
          items,
          additionalCost,
          subtotal,
          totalCost,
          status: initialStatus,
          invoiceAttachment: payload.invoiceAttachment
            ? sanitizeImageUrl(payload.invoiceAttachment)
            : undefined,
          notes: String(payload.notes || '').trim() || undefined,
          receiveLogs: [],
          createdBy: admin.email,
          createdAt: now,
          updatedAt: now,
        },
        tx.session,
      );
      tx.registerRollback(async () => {
        await purchaseRepository.deleteById(po.id);
      });

      if (paidAmount > 0) {
        const pay = await supplierPaymentRepository.create(
          {
            id: `spay-${crypto.randomUUID().slice(0, 8)}`,
            wholesalerId: wholesaler.id,
            purchaseId: po.id,
            purchaseNumber: po.purchaseNumber,
            amount: paidAmount,
            paymentMethod: payload.paymentMethod || 'Bank Transfer',
            reference: payload.paymentReference?.trim() || undefined,
            paymentDate: now,
            note: `Initial payment recorded on ${po.purchaseNumber}`,
            recordedBy: admin.email,
            createdAt: now,
          },
          tx.session,
        );
        tx.registerRollback(async () => {
          await supplierPaymentRepository.deleteById(pay.id);
        });
      }

      return po;
    });

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'PURCHASE_CREATED',
      target: `${created.purchaseNumber} · ${wholesaler.name} (৳${created.totalCost.toLocaleString()})`,
      timestamp: now,
    });

    return { purchase: created };
  },

  async updatePurchase(
    id: string,
    payload: {
      status?: PurchaseStatus;
      additionalCost?: number;
      invoiceNumber?: string;
      invoiceAttachment?: string;
      notes?: string;
      items?: PurchasePayload['items'];
    },
    admin: AdminUser,
  ) {
    const existing = await purchaseRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Purchase order not found.');

    if (existing.status === 'Received' && payload.items) {
      throw new HttpError(400, 'Cannot alter line items on an already received purchase order.');
    }

    if (payload.status === 'Cancelled') {
      const anyReceived = existing.items.some((i) => i.receivedQuantity > 0);
      if (anyReceived) {
        throw new HttpError(400, 'Cannot cancel a purchase order that already has received inventory.');
      }
    }

    let nextItems = existing.items;
    if (payload.items && ['Draft', 'Pending'].includes(existing.status)) {
      const products = await productRepository.findAll();
      const byId = new Map(products.map((p) => [p.id, p]));
      nextItems = await resolvePurchaseItems(payload.items, byId);
    }

    const subtotal = Math.round(nextItems.reduce((sum, i) => sum + i.totalCost, 0) * 100) / 100;
    const additionalCost =
      payload.additionalCost !== undefined
        ? Math.max(0, Math.round(Number(payload.additionalCost) * 100) / 100)
        : existing.additionalCost;
    const totalCost = Math.round((subtotal + additionalCost) * 100) / 100;

    let nextStatus = existing.status;
    if (payload.status === 'Pending' && existing.status === 'Draft') nextStatus = 'Pending';
    else if (payload.status === 'Draft' && existing.status === 'Pending') nextStatus = 'Draft';
    else if (payload.status === 'Cancelled') nextStatus = 'Cancelled';

    const now = new Date().toISOString();
    const updated = (await purchaseRepository.updateById(id, {
      status: nextStatus,
      items: nextItems,
      subtotal,
      additionalCost,
      totalCost,
      invoiceNumber:
        payload.invoiceNumber !== undefined
          ? payload.invoiceNumber.trim() || undefined
          : existing.invoiceNumber,
      invoiceAttachment:
        payload.invoiceAttachment !== undefined
          ? sanitizeImageUrl(payload.invoiceAttachment) || undefined
          : existing.invoiceAttachment,
      notes: payload.notes !== undefined ? payload.notes.trim() || undefined : existing.notes,
      updatedAt: now,
    }))!;

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'PURCHASE_UPDATED',
      target: `${updated.purchaseNumber} -> ${updated.status}`,
      timestamp: now,
    });

    return { purchase: updated };
  },

  /**
   * Atomically receives full or partial quantities from a Purchase Order into sellable inventory.
   * Guarded by concurrency lock so simultaneous submissions cannot double-receive the same units.
   */
  async receivePurchaseItems(
    purchaseId: string,
    payload: {
      items?: Array<{ variantId: string; quantity: number }>;
      note?: string;
    },
    admin: AdminUser,
  ) {
    return withConcurrencyLock(`purchase-receive:${purchaseId}`, async () => {
      const purchase = await purchaseRepository.findById(purchaseId);
      if (!purchase) throw new HttpError(404, 'Purchase order not found.');

      if (purchase.status === 'Cancelled') {
        throw new HttpError(400, 'Cannot receive stock for a cancelled purchase order.');
      }
      if (purchase.status === 'Received') {
        throw new HttpError(409, `Purchase order ${purchase.purchaseNumber} has already been fully received.`);
      }

      const receiveMap = new Map<string, number>();
      if (payload.items && payload.items.length > 0) {
        for (const row of payload.items) {
          const qty = Math.floor(Number(row.quantity || 0));
          if (qty < 0) throw new HttpError(400, 'Receive quantity cannot be negative.');
          if (qty > 0) {
            receiveMap.set(row.variantId, (receiveMap.get(row.variantId) || 0) + qty);
          }
        }
      } else {
        for (const item of purchase.items) {
          const rem = Math.max(0, item.orderedQuantity - item.receivedQuantity);
          if (rem > 0) receiveMap.set(item.variantId, rem);
        }
      }

      if (receiveMap.size === 0) {
        throw new HttpError(400, 'Specify at least one positive quantity to receive.');
      }

      const receiveList: Array<{ item: PurchaseItem; qty: number }> = [];
      for (const [variantId, qty] of receiveMap.entries()) {
        const line = purchase.items.find((i) => i.variantId === variantId);
        if (!line) {
          throw new HttpError(
            400,
            `Variant "${variantId}" is not part of purchase ${purchase.purchaseNumber}.`,
          );
        }
        const remainingToReceive = Math.max(0, line.orderedQuantity - line.receivedQuantity);
        if (qty > remainingToReceive) {
          throw new HttpError(
            400,
            `Cannot receive ${qty} units of ${line.sku}; only ${remainingToReceive} unit(s) remain unreceived.`,
          );
        }
        receiveList.push({ item: line, qty });
      }

      const now = new Date().toISOString();

      const updatedPurchase = await mongoLifecycle.runTransaction(async (tx) => {
        const receivedSummary: Array<{
          productId: string;
          variantId: string;
          sku: string;
          quantity: number;
          unitCost: number;
        }> = [];
        const createdLots: PurchaseLot[] = [];

        for (const { item, qty } of receiveList) {
          const adj = await productRepository.atomicAdjustVariantStock(
            item.productId,
            item.variantId,
            qty,
            { session: tx.session },
          );
          if (!adj) {
            throw new HttpError(404, `Product variant ${item.sku} no longer exists.`);
          }
          tx.registerRollback(async () => {
            await productRepository.atomicAdjustVariantStock(
              item.productId,
              item.variantId,
              -qty,
              { allowClampToZero: true },
            );
          });

          const txId = `inv-${crypto.randomUUID().slice(0, 8)}`;
          await inventoryTransactionRepository.record(
            {
              id: txId,
              productId: item.productId,
              productName: item.productName,
              variantId: item.variantId,
              sku: item.sku,
              color: item.color,
              size: item.size,
              transactionType: 'Purchase Received',
              quantityAdded: qty,
              quantityDeducted: 0,
              delta: qty,
              previousStock: adj.previousStock,
              newStock: adj.newStock,
              relatedPurchaseId: purchase.id,
              wholesalerId: purchase.wholesalerId,
              unitCost: item.unitCost,
              reason: `Purchase Received (${purchase.purchaseNumber}) from ${purchase.wholesalerName}`,
              notes: payload.note?.trim() || undefined,
              actor: admin.email,
              createdAt: now,
            },
            tx.session,
          );
          tx.registerRollback(async () => {
            await inventoryTransactionRepository.deleteById(txId);
          });

          createdLots.push({
            id: `lot-${crypto.randomUUID().slice(0, 8)}`,
            purchaseId: purchase.id,
            purchaseNumber: purchase.purchaseNumber,
            wholesalerId: purchase.wholesalerId,
            wholesalerName: purchase.wholesalerName,
            productId: item.productId,
            variantId: item.variantId,
            sku: item.sku,
            unitCost: item.unitCost,
            originalQuantity: qty,
            remainingQuantity: qty,
            soldQuantity: 0,
            returnedQuantity: 0,
            receivedAt: now,
          });

          receivedSummary.push({
            productId: item.productId,
            variantId: item.variantId,
            sku: item.sku,
            quantity: qty,
            unitCost: item.unitCost,
          });
        }

        await purchaseLotRepository.createMany(createdLots, tx.session);
        tx.registerRollback(async () => {
          await purchaseLotRepository.deleteByIds(createdLots.map((l) => l.id));
        });

        const nextItems = purchase.items.map((item) => {
          const add = receiveMap.get(item.variantId) || 0;
          return {
            ...item,
            receivedQuantity: item.receivedQuantity + add,
          };
        });

        const allReceived = nextItems.every((i) => i.receivedQuantity >= i.orderedQuantity);
        const nextStatus: PurchaseStatus = allReceived ? 'Received' : 'Partially Received';
        const nextLogs = [
          ...(purchase.receiveLogs || []),
          {
            id: `rcv-${crypto.randomUUID().slice(0, 8)}`,
            receivedAt: now,
            receivedBy: admin.email,
            note: payload.note?.trim() || undefined,
            items: receivedSummary,
          },
        ];

        const saved = (await purchaseRepository.updateById(
          purchase.id,
          {
            status: nextStatus,
            items: nextItems,
            receiveLogs: nextLogs,
            updatedAt: now,
          },
          tx.session,
        ))!;

        tx.registerRollback(async () => {
          await purchaseRepository.updateById(purchase.id, {
            status: purchase.status,
            items: purchase.items,
            receiveLogs: purchase.receiveLogs,
            updatedAt: purchase.updatedAt,
          });
        });

        return saved;
      });

      await auditLogRepository.record({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        adminEmail: admin.email,
        adminRole: admin.role,
        action: 'PURCHASE_STOCK_RECEIVED',
        target: `${updatedPurchase.purchaseNumber} -> ${updatedPurchase.status}`,
        timestamp: now,
      });

      return { purchase: updatedPurchase };
    });
  },
};
