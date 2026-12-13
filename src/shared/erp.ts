import { isWithinScheduleWindow } from './commerce';
import type {
  Combo,
  InventoryAdjustment,
  InventoryOverviewRow,
  Order,
  OrderStatus,
  Product,
  PurchaseLot,
  PurchaseOrder,
  SupplierPayment,
  Wholesaler,
} from './types';

export function computeComboPricing(
  regularPrice: number,
  discountedPrice: number,
): { discountPercentage: number; savings: number } {
  if (!Number.isFinite(regularPrice) || regularPrice <= 0) {
    return { discountPercentage: 0, savings: 0 };
  }
  const safeRegular = Math.max(0, Math.round(regularPrice));
  const safeDiscounted = Math.max(0, Math.min(safeRegular, Math.round(discountedPrice)));
  const savings = Math.max(0, safeRegular - safeDiscounted);
  const discountPercentage =
    safeRegular > 0 && savings > 0 ? Math.round((savings / safeRegular) * 100) : 0;
  return { discountPercentage, savings };
}

export function computeComboRegularValue(combo: Pick<Combo, 'items'>, products: Product[]): number {
  const productMap = new Map(products.map((p) => [p.id, p]));
  let total = 0;
  for (const item of combo.items) {
    const product = productMap.get(item.productId);
    const variant = product?.variants.find((v) => v.id === item.variantId);
    if (!product || !variant) continue;
    const unit = Math.max(0, product.discountedPrice + variant.priceAdjustment);
    total += unit * Math.max(1, item.quantity);
  }
  return total;
}

export function computeComboAvailableQuantity(
  combo: Pick<Combo, 'items' | 'active' | 'startsAt' | 'endsAt'>,
  products: Product[],
  options: { nowMs?: number; ignoreSchedule?: boolean } = {},
): number {
  if (!combo.active) return 0;
  if (!options.ignoreSchedule && !isWithinScheduleWindow(combo.startsAt, combo.endsAt, options.nowMs)) {
    return 0;
  }
  if (!combo.items || combo.items.length === 0) return 0;

  const productMap = new Map(products.map((p) => [p.id, p]));
  // Aggregate required units per variant in case the same variant appears multiple times
  const requiredPerVariant = new Map<string, { productId: string; variantId: string; quantity: number }>();
  for (const item of combo.items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) return 0;
    const key = `${item.productId}::${item.variantId}`;
    const prev = requiredPerVariant.get(key);
    if (prev) prev.quantity += item.quantity;
    else requiredPerVariant.set(key, { productId: item.productId, variantId: item.variantId, quantity: item.quantity });
  }

  let minCombos = Number.POSITIVE_INFINITY;
  for (const req of requiredPerVariant.values()) {
    const product = productMap.get(req.productId);
    if (!product || (product.status || 'Active') !== 'Active') return 0;
    const variant = product.variants.find((v) => v.id === req.variantId);
    if (!variant || !variant.available || variant.stock <= 0) return 0;
    const possible = Math.floor(variant.stock / req.quantity);
    if (possible <= 0) return 0;
    if (possible < minCombos) minCombos = possible;
  }

  return Number.isFinite(minCombos) ? Math.max(0, minCombos) : 0;
}

export function enrichComboWithLiveStock(combo: Combo, products: Product[], nowMs = Date.now()): Combo {
  const pricing = computeComboPricing(combo.regularPrice, combo.discountedPrice);
  const productMap = new Map(products.map((p) => [p.id, p]));
  return {
    ...combo,
    discountPercentage: pricing.discountPercentage,
    availableQuantity: computeComboAvailableQuantity(combo, products, { nowMs }),
    items: combo.items.map((item) => {
      const prod = productMap.get(item.productId);
      const variant = prod?.variants.find((v) => v.id === item.variantId);
      return {
        ...item,
        productName: prod?.name || item.productName || 'Product',
        variantLabel: variant ? `${variant.color} / ${variant.size}` : item.variantLabel || '',
        sku: variant?.sku || item.sku || '',
      };
    }),
  };
}

export const RESERVED_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'New',
  'Pending',
  'Confirmed',
  'Processing',
  'Packed',
]);

export interface ReservedOrderSummary {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  quantity: number;
}

export function computeReservedOrdersByVariant(orders: Order[] = []): Map<string, { totalQuantity: number; orders: ReservedOrderSummary[] }> {
  const map = new Map<string, { totalQuantity: number; orders: ReservedOrderSummary[] }>();
  for (const ord of orders) {
    if (!RESERVED_ORDER_STATUSES.has(ord.status)) continue;
    for (const item of ord.items) {
      const existing = map.get(item.variantId) || { totalQuantity: 0, orders: [] };
      existing.totalQuantity += item.quantity;
      const foundOrd = existing.orders.find((o) => o.orderId === ord.id);
      if (foundOrd) {
        foundOrd.quantity += item.quantity;
      } else {
        existing.orders.push({
          orderId: ord.id,
          orderNumber: ord.orderNumber,
          status: ord.status,
          quantity: item.quantity,
        });
      }
      map.set(item.variantId, existing);
    }
  }
  return map;
}

export function computeInventoryOverviewRows(params: {
  products: Product[];
  transactions: InventoryAdjustment[];
  orders?: Order[];
  purchaseLots?: PurchaseLot[];
  lowStockThreshold?: number;
}): InventoryOverviewRow[] {
  const threshold = params.lowStockThreshold ?? 5;
  const txByVariant = new Map<string, InventoryAdjustment[]>();
  for (const tx of params.transactions) {
    const list = txByVariant.get(tx.variantId) || [];
    list.push(tx);
    txByVariant.set(tx.variantId, list);
  }

  // Pending / Confirmed / Processing / Packed orders represent reserved operational fulfillment
  const reservedByVariant = computeReservedOrdersByVariant(params.orders || []);

  // Latest purchase unit cost per variant (or weighted FIFO remaining cost if lots exist)
  const lotsByVariant = new Map<string, PurchaseLot[]>();
  for (const lot of params.purchaseLots || []) {
    const list = lotsByVariant.get(lot.variantId) || [];
    list.push(lot);
    lotsByVariant.set(lot.variantId, list);
  }

  const rows: InventoryOverviewRow[] = [];
  for (const product of params.products) {
    for (const variant of product.variants) {
      const txs = txByVariant.get(variant.id) || [];
      let totalPurchased = 0;
      let totalSold = 0;
      let returnedToStock = 0;
      let damagedStock = 0;
      let supplierReturnedStock = 0;
      let latestCost = 0;
      let latestCostAt = '';

      for (const tx of txs) {
        const txType = tx.transactionType;
        if (txType === 'Purchase Received') {
          totalPurchased += tx.quantityAdded ?? Math.max(0, tx.delta);
          if (typeof tx.unitCost === 'number' && tx.unitCost >= 0 && tx.createdAt >= latestCostAt) {
            latestCost = tx.unitCost;
            latestCostAt = tx.createdAt;
          }
        } else if (txType === 'Customer Sale' || txType === 'Combo Sale') {
          totalSold += tx.quantityDeducted ?? Math.max(0, -tx.delta);
        } else if (txType === 'Customer Return' || txType === 'Order Cancellation') {
          returnedToStock += tx.quantityAdded ?? Math.max(0, tx.delta);
        } else if (txType === 'Damaged Stock' || tx.adjustmentReason === 'Damaged Product') {
          damagedStock += tx.quantityDeducted ?? Math.max(0, -tx.delta);
        } else if (txType === 'Supplier Return' || tx.adjustmentReason === 'Supplier Return') {
          supplierReturnedStock += tx.quantityDeducted ?? Math.max(0, -tx.delta);
        } else {
          // Legacy or generic Stock Adjustment inference from reason when transactionType is missing
          const reasonLower = (tx.reason || '').toLowerCase();
          if (reasonLower.startsWith('order brv-') && tx.delta < 0) {
            totalSold += Math.abs(tx.delta);
          } else if (reasonLower.startsWith('restocked') && tx.delta > 0) {
            returnedToStock += tx.delta;
          } else if (reasonLower.startsWith('reopened') && tx.delta < 0) {
            totalSold += Math.abs(tx.delta);
          } else if (reasonLower.includes('purchase') && tx.delta > 0) {
            totalPurchased += tx.delta;
          }
        }
      }

      const lots = lotsByVariant.get(variant.id) || [];
      const activeLots = lots.filter((l) => l.remainingQuantity > 0);
      let purchaseCost = latestCost;
      let stockValue = variant.stock * purchaseCost;
      if (activeLots.length > 0) {
        const totalLotQty = activeLots.reduce((s, l) => s + l.remainingQuantity, 0);
        const totalLotVal = activeLots.reduce((s, l) => s + l.remainingQuantity * l.unitCost, 0);
        if (totalLotQty > 0) {
          purchaseCost = Math.round((totalLotVal / totalLotQty) * 100) / 100;
          // Value remaining stock at FIFO lots cost + latest cost for un-lotted initial stock
          const unlottedQty = Math.max(0, variant.stock - totalLotQty);
          stockValue = Math.round(totalLotVal + unlottedQty * purchaseCost);
        }
      }

      const sellingPrice = Math.max(0, product.discountedPrice + variant.priceAdjustment);
      const currentAvailableStock = variant.stock;

      rows.push({
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        variantId: variant.id,
        sku: variant.sku,
        color: variant.color,
        colorHex: variant.colorHex,
        size: variant.size,
        totalPurchased,
        totalSold,
        returnedToStock,
        reservedStock: reservedByVariant.get(variant.id)?.totalQuantity || 0,
        damagedStock,
        supplierReturnedStock,
        currentAvailableStock,
        purchaseCost,
        sellingPrice,
        stockValue,
        potentialRevenue: currentAvailableStock * sellingPrice,
        status:
          currentAvailableStock === 0
            ? 'Out of Stock'
            : currentAvailableStock <= threshold
              ? 'Low Stock'
              : 'In Stock',
      });
    }
  }

  return rows;
}

export interface WholesalerFinancialSummary {
  totalPurchaseAmount: number;
  totalPaid: number;
  outstandingDue: number;
  totalTransactions: number;
  totalUnitsPurchased: number;
  totalUnitsReceived: number;
}

export function computeWholesalerFinancials(
  purchases: PurchaseOrder[],
  payments: SupplierPayment[],
): WholesalerFinancialSummary {
  const nonCancelled = purchases.filter((p) => p.status !== 'Cancelled');
  const receivedOrActive = nonCancelled.filter((p) => p.status !== 'Draft');
  const totalPurchaseAmount = receivedOrActive.reduce((s, p) => s + p.totalCost, 0);
  const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
  const outstandingDue = Math.max(0, totalPurchaseAmount - totalPaid);
  const totalUnitsPurchased = receivedOrActive.reduce(
    (s, p) => s + p.items.reduce((is, item) => is + item.orderedQuantity, 0),
    0,
  );
  const totalUnitsReceived = receivedOrActive.reduce(
    (s, p) => s + p.items.reduce((is, item) => is + item.receivedQuantity, 0),
    0,
  );

  return {
    totalPurchaseAmount,
    totalPaid,
    outstandingDue,
    totalTransactions: receivedOrActive.length,
    totalUnitsPurchased,
    totalUnitsReceived,
  };
}

export interface WholesalerProductHistoryRow {
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  color: string;
  size: string;
  totalPurchased: number;
  totalReceived: number;
  totalSoldAttributed: number;
  currentStock: number;
  lastPurchaseDate: string;
  lastUnitCost: number;
  priceHistory: Array<{
    purchaseId: string;
    purchaseNumber: string;
    purchaseDate: string;
    unitCost: number;
    quantity: number;
  }>;
}

export function computeWholesalerProductHistory(params: {
  wholesalerId: string;
  purchases: PurchaseOrder[];
  lots: PurchaseLot[];
  products: Product[];
}): WholesalerProductHistoryRow[] {
  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const map = new Map<string, WholesalerProductHistoryRow>();

  const supplierPurchases = params.purchases
    .filter((p) => p.wholesalerId === params.wholesalerId && p.status !== 'Cancelled')
    .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));

  for (const po of supplierPurchases) {
    for (const item of po.items) {
      const key = `${item.productId}::${item.variantId}`;
      const prod = productMap.get(item.productId);
      const variant = prod?.variants.find((v) => v.id === item.variantId);
      const existing = map.get(key) || {
        productId: item.productId,
        productName: prod?.name || item.productName,
        variantId: item.variantId,
        sku: variant?.sku || item.sku,
        color: variant?.color || item.color,
        size: variant?.size || item.size,
        totalPurchased: 0,
        totalReceived: 0,
        totalSoldAttributed: 0,
        currentStock: variant?.stock ?? 0,
        lastPurchaseDate: po.purchaseDate,
        lastUnitCost: item.unitCost,
        priceHistory: [],
      };
      existing.totalPurchased += item.orderedQuantity;
      existing.totalReceived += item.receivedQuantity;
      if (po.purchaseDate > existing.lastPurchaseDate) {
        existing.lastPurchaseDate = po.purchaseDate;
        existing.lastUnitCost = item.unitCost;
      }
      existing.priceHistory.push({
        purchaseId: po.id,
        purchaseNumber: po.purchaseNumber,
        purchaseDate: po.purchaseDate,
        unitCost: item.unitCost,
        quantity: item.orderedQuantity,
      });
      map.set(key, existing);
    }
  }

  for (const lot of params.lots) {
    if (lot.wholesalerId !== params.wholesalerId) continue;
    const key = `${lot.productId}::${lot.variantId}`;
    const row = map.get(key);
    if (row) {
      row.totalSoldAttributed += lot.soldQuantity;
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    b.lastPurchaseDate.localeCompare(a.lastPurchaseDate),
  );
}

/**
 * Pure FIFO lot allocation simulation for deterministic unit testing and server execution.
 * Deducts `quantity` across oldest lots with remainingQuantity > 0.
 */
export function allocateFifoLotsPure(
  lots: PurchaseLot[],
  variantId: string,
  quantity: number,
): {
  updatedLots: PurchaseLot[];
  allocations: Array<{ lotId: string; wholesalerId: string; quantity: number; unitCost: number }>;
} {
  let remainingToAllocate = Math.max(0, quantity);
  const matching = lots
    .filter((l) => l.variantId === variantId && l.remainingQuantity > 0)
    .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));

  const touched = new Map<string, PurchaseLot>();
  const allocations: Array<{ lotId: string; wholesalerId: string; quantity: number; unitCost: number }> = [];

  for (const lot of matching) {
    if (remainingToAllocate <= 0) break;
    const take = Math.min(lot.remainingQuantity, remainingToAllocate);
    const updated: PurchaseLot = {
      ...lot,
      remainingQuantity: lot.remainingQuantity - take,
      soldQuantity: lot.soldQuantity + take,
    };
    touched.set(lot.id, updated);
    allocations.push({
      lotId: lot.id,
      wholesalerId: lot.wholesalerId,
      quantity: take,
      unitCost: lot.unitCost,
    });
    remainingToAllocate -= take;
  }

  return {
    updatedLots: lots.map((l) => touched.get(l.id) || l),
    allocations,
  };
}

export function normalizeDialDigits(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return '';
  return hasPlus ? `+${digits}` : digits;
}

export function buildWhatsappUrl(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return '';
  return `https://wa.me/${digits}`;
}

export function isValidPhoneNumber(raw?: string): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return false;
  const digits = clean.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 16 && /^[+\d\s\-()]+$/.test(clean);
}

export function isValidOptionalEmail(raw?: string): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function normalizeFacebookUrl(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  try {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function buildWholesalerSummaryPreview(w: Wholesaler) {
  return {
    telUrl: normalizeDialDigits(w.phone) ? `tel:${normalizeDialDigits(w.phone)}` : '',
    whatsappUrl: buildWhatsappUrl(w.whatsappNumber),
    facebookUrl: normalizeFacebookUrl(w.facebookUrl),
    mailtoUrl: w.email?.trim() ? `mailto:${w.email.trim()}` : '',
  };
}
