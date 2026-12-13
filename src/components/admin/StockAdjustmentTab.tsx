import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  MinusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { generateCsvReport, hasPermission } from '../../shared/commerce';
import type { ReservedOrderSummary } from '../../shared/erp';
import {
  STOCK_REMOVAL_REASONS,
  type AdminRole,
  type InventoryTransaction,
  type Product,
  type StockRemovalReason,
} from '../../shared/types';

interface StockAdjustmentTabProps {
  products: Product[];
  adminRole?: AdminRole;
  onRefreshStorefront: () => Promise<void>;
}

type ActiveSubTab = 'adjust' | 'history';

type PendingConfirmAction =
  | {
      mode: 'partial';
      quantity: number;
      idempotencyKey: string;
    }
  | {
      mode: 'removeAll';
      quantity: number;
      idempotencyKey: string;
    };

function generateClientKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `stk-adj-${crypto.randomUUID()}`;
  }
  return `stk-adj-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function StockAdjustmentTab({
  products,
  adminRole = 'Super Admin',
  onRefreshStorefront,
}: StockAdjustmentTabProps) {
  const canWrite = hasPermission(adminRole, 'inventory:write');
  const [subTab, setSubTab] = useState<ActiveSubTab>('adjust');

  // Product / Variant search & selection state
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');

  // Form inputs
  const [quantityInput, setQuantityInput] = useState<string>('1');
  const [reason, setReason] = useState<StockRemovalReason>('Damaged Product');
  const [notes, setNotes] = useState<string>('');

  // Reserved stock summary across active unshipped orders
  const [reservedByVariant, setReservedByVariant] = useState<
    Record<string, { totalQuantity: number; orders: ReservedOrderSummary[] }>
  >({});

  // Action & Feedback state
  const [pendingAction, setPendingAction] = useState<PendingConfirmAction | null>(null);
  const [confirmRemoveAllChecked, setConfirmRemoveAllChecked] = useState(false);
  const [ackReservedConflict, setAckReservedConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [modalError, setModalError] = useState('');
  const [feedback, setFeedback] = useState('');

  // History sub-tab state
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyProductFilter, setHistoryProductFilter] = useState('All');
  const [historyReasonFilter, setHistoryReasonFilter] = useState('All');
  const [historySkuFilter, setHistorySkuFilter] = useState('');
  const [historyFromDate, setHistoryFromDate] = useState('');
  const [historyToDate, setHistoryToDate] = useState('');
  const [detailTx, setDetailTx] = useState<InventoryTransaction | null>(null);

  const loadReservedSummary = async () => {
    try {
      const res = await apiFetch<{
        reservedByVariant: Record<string, { totalQuantity: number; orders: ReservedOrderSummary[] }>;
      }>('/api/admin/inventory/reserved', { auth: 'admin' });
      setReservedByVariant(res.reservedByVariant || {});
    } catch {
      // Non-fatal; backend also validates reserved conflicts authoritatively
    }
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const qs = new URLSearchParams();
      if (historySearch.trim()) qs.set('search', historySearch.trim());
      if (historyProductFilter !== 'All') qs.set('productId', historyProductFilter);
      if (historyReasonFilter !== 'All') qs.set('reason', historyReasonFilter);
      if (historySkuFilter.trim()) qs.set('sku', historySkuFilter.trim());
      if (historyFromDate) qs.set('from', new Date(historyFromDate).toISOString());
      if (historyToDate) qs.set('to', new Date(`${historyToDate}T23:59:59`).toISOString());
      qs.set('limit', '500');

      const res = await apiFetch<{ transactions: InventoryTransaction[] }>(
        `/api/admin/inventory/transactions?${qs.toString()}`,
        { auth: 'admin' },
      );
      setTransactions(res.transactions || []);
    } catch (err) {
      setHistoryError((err as Error).message);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    loadReservedSummary();
  }, []);

  useEffect(() => {
    if (subTab === 'history') {
      loadHistory();
    }
  }, [
    subTab,
    historyProductFilter,
    historyReasonFilter,
    historyFromDate,
    historyToDate,
  ]);

  // Filter products by name or SKU (product SKU or any variant SKU)
  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.variants.some(
          (v) =>
            v.sku.toLowerCase().includes(q) ||
            v.color.toLowerCase().includes(q) ||
            v.size.toLowerCase().includes(q),
        ),
    );
  }, [products, productSearch]);

  // Keep selected product & variant synced safely
  useEffect(() => {
    if (filteredProducts.length === 0) {
      setSelectedProductId('');
      setSelectedVariantId('');
      return;
    }
    const stillValid = filteredProducts.some((p) => p.id === selectedProductId);
    const targetProduct = stillValid
      ? filteredProducts.find((p) => p.id === selectedProductId)!
      : filteredProducts[0];

    if (!stillValid) {
      setSelectedProductId(targetProduct.id);
    }

    // If user searched by an exact or partial SKU matching a specific variant, auto-select that variant
    const q = productSearch.trim().toLowerCase();
    const matchedVariantBySearch = q
      ? targetProduct.variants.find((v) => v.sku.toLowerCase().includes(q))
      : undefined;

    const currentVariantValid = targetProduct.variants.some((v) => v.id === selectedVariantId);
    if (matchedVariantBySearch && !currentVariantValid) {
      setSelectedVariantId(matchedVariantBySearch.id);
    } else if (!currentVariantValid) {
      setSelectedVariantId(targetProduct.variants[0]?.id || '');
    }
  }, [filteredProducts, selectedProductId, selectedVariantId, productSearch]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId],
  );

  const selectedVariant = useMemo(
    () => selectedProduct?.variants.find((v) => v.id === selectedVariantId) || null,
    [selectedProduct, selectedVariantId],
  );

  const uniqueColors = useMemo(() => {
    if (!selectedProduct) return [];
    return Array.from(new Set(selectedProduct.variants.map((v) => v.color)));
  }, [selectedProduct]);

  const sizesForSelectedColor = useMemo(() => {
    if (!selectedProduct || !selectedVariant) return [];
    return selectedProduct.variants.filter((v) => v.color === selectedVariant.color);
  }, [selectedProduct, selectedVariant]);

  const currentStock = selectedVariant?.stock ?? 0;
  const parsedQty = Math.floor(Number(quantityInput || 0));
  const reservedInfo = selectedVariant ? reservedByVariant[selectedVariant.id] || null : null;
  const reservedStock = reservedInfo?.totalQuantity || 0;

  const projectedNewStock = useMemo(() => {
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) return currentStock;
    return Math.max(0, currentStock - parsedQty);
  }, [currentStock, parsedQty]);

  const hasReservedConflictPartial =
    reservedStock > 0 && projectedNewStock < reservedStock && parsedQty > 0;
  const hasReservedConflictRemoveAll = reservedStock > 0;

  const openPartialConfirm = () => {
    setFormError('');
    setModalError('');
    setFeedback('');

    if (!selectedProduct || !selectedVariant) {
      setFormError('Select a product and variant before reducing stock.');
      return;
    }
    if (currentStock <= 0) {
      setFormError(`${selectedProduct.name} (${selectedVariant.sku}) already has 0 stock.`);
      return;
    }
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setFormError('Quantity to remove must be a positive whole number.');
      return;
    }
    if (parsedQty > currentStock) {
      setFormError(
        `Cannot remove ${parsedQty} unit(s); only ${currentStock} unit(s) currently available.`,
      );
      return;
    }

    setAckReservedConflict(false);
    setConfirmRemoveAllChecked(false);
    setPendingAction({
      mode: 'partial',
      quantity: parsedQty,
      idempotencyKey: generateClientKey(),
    });
  };

  const openRemoveAllConfirm = () => {
    setFormError('');
    setModalError('');
    setFeedback('');

    if (!selectedProduct || !selectedVariant) {
      setFormError('Select a product and variant before removing stock.');
      return;
    }
    if (currentStock <= 0) {
      setFormError(`${selectedProduct.name} (${selectedVariant.sku}) already has 0 stock.`);
      return;
    }

    setAckReservedConflict(false);
    setConfirmRemoveAllChecked(false);
    setPendingAction({
      mode: 'removeAll',
      quantity: currentStock,
      idempotencyKey: generateClientKey(),
    });
  };

  const executeReduction = async () => {
    if (!pendingAction || !selectedProduct || !selectedVariant || submitting) return;
    if (pendingAction.mode === 'removeAll' && !confirmRemoveAllChecked) {
      setModalError('Check the confirmation box to proceed with removing all stock.');
      return;
    }
    const needsConflictAck =
      pendingAction.mode === 'removeAll'
        ? hasReservedConflictRemoveAll
        : hasReservedConflictPartial;
    if (needsConflictAck && !ackReservedConflict) {
      setModalError('Acknowledge the pending-order stock warning before proceeding.');
      return;
    }

    setSubmitting(true);
    setModalError('');
    setFormError('');
    try {
      const res = await apiFetch<{
        transaction: InventoryTransaction;
        stock: number;
        variantAvailable: boolean;
        duplicate?: boolean;
      }>('/api/admin/inventory/reduce', {
        method: 'POST',
        auth: 'admin',
        body: JSON.stringify({
          productId: selectedProduct.id,
          variantId: selectedVariant.id,
          ...(pendingAction.mode === 'removeAll'
            ? { removeAll: true }
            : { quantity: pendingAction.quantity }),
          reason,
          notes: notes.trim(),
          idempotencyKey: pendingAction.idempotencyKey,
          acknowledgeReservedConflict: needsConflictAck ? ackReservedConflict : false,
        }),
      });

      const tx = res.transaction;
      setFeedback(
        `Stock updated for ${tx.productName} (${tx.sku}): ${tx.previousStock} → ${tx.newStock} pcs (${tx.adjustmentReason || tx.reason} · Tx ${tx.id}).`,
      );
      setPendingAction(null);
      setQuantityInput('1');
      setNotes('');
      await Promise.all([onRefreshStorefront(), loadReservedSummary()]);
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  // Show manual stock adjustment & write-off entries cleanly (plus all ledger rows when searched)
  const adjustmentHistoryRows = useMemo(() => {
    return transactions.filter((t) => {
      if (historyReasonFilter !== 'All') return true;
      return (
        t.delta < 0 ||
        t.transactionType === 'Stock Adjustment' ||
        t.transactionType === 'Damaged Stock' ||
        t.transactionType === 'Supplier Return'
      );
    });
  }, [transactions, historyReasonFilter]);

  const handleExportCsv = () => {
    const csvRows = adjustmentHistoryRows.map((tx) => ({
      id: tx.id,
      createdAt: tx.createdAt,
      productId: tx.productId,
      productName: tx.productName,
      sku: tx.sku,
      variantId: tx.variantId,
      color: tx.color,
      size: tx.size,
      previousStock: tx.previousStock,
      quantityRemoved: tx.quantityDeducted ?? Math.max(0, -tx.delta),
      newStock: tx.newStock,
      adjustmentReason: tx.adjustmentReason || tx.reason,
      notes: tx.notes || '',
      adminId: tx.adminId || '',
      actor: tx.actor,
    }));

    const csv = generateCsvReport(csvRows, [
      { key: 'id', header: 'Transaction ID' },
      { key: 'createdAt', header: 'Timestamp' },
      { key: 'productId', header: 'Product ID' },
      { key: 'productName', header: 'Product Name' },
      { key: 'sku', header: 'SKU' },
      { key: 'variantId', header: 'Variant ID' },
      { key: 'color', header: 'Color' },
      { key: 'size', header: 'Size' },
      { key: 'previousStock', header: 'Previous Stock' },
      { key: 'quantityRemoved', header: 'Quantity Removed' },
      { key: 'newStock', header: 'New Stock' },
      { key: 'adjustmentReason', header: 'Adjustment Reason' },
      { key: 'notes', header: 'Admin Notes' },
      { key: 'adminId', header: 'Admin ID' },
      { key: 'actor', header: 'Admin Email' },
    ]);

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brelvano-stock-adjustments-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Stock Adjustment</h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Manually reduce or remove inventory for damaged, lost, internal-use, QC, or returned items with full audit traceability.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('adjust')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-sm border transition-colors ${
              subTab === 'adjust'
                ? 'bg-[#D4AF37] border-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] border-white/15 text-neutral-300 hover:border-[#D4AF37]'
            }`}
          >
            <MinusCircle className="w-3.5 h-3.5" />
            <span>Reduce / Remove Stock</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-sm border transition-colors ${
              subTab === 'history'
                ? 'bg-[#D4AF37] border-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] border-white/15 text-neutral-300 hover:border-[#D4AF37]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Stock Adjustment History</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-start gap-2.5 bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 rounded-sm text-xs text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      {subTab === 'adjust' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left column: Search & Variant Selection + Adjustment Form */}
          <div className="lg:col-span-7 bg-[#141414] border border-white/10 rounded-sm p-5 space-y-5">
            <div className="space-y-3">
              <label htmlFor="stk-search" className="block text-xs font-medium text-[#C5A059]">
                1. Search Product or SKU
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="stk-search"
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search by product name, SKU, color, or size..."
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] pl-9 pr-3 py-2.5 text-xs text-white rounded-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="stk-product" className="block text-xs text-neutral-400 mb-1.5">
                  Select Product ({filteredProducts.length})
                </label>
                <select
                  id="stk-product"
                  value={selectedProductId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedProductId(nextId);
                    const nextProd = products.find((p) => p.id === nextId);
                    setSelectedVariantId(nextProd?.variants[0]?.id || '');
                    setFormError('');
                  }}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2.5 text-xs text-white rounded-sm"
                >
                  {filteredProducts.length === 0 ? (
                    <option value="">No matching products</option>
                  ) : (
                    filteredProducts.map((p) => {
                      const total = p.variants.reduce((s, v) => s + v.stock, 0);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name} ({total} pcs)
                        </option>
                      );
                    })
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="stk-variant" className="block text-xs text-neutral-400 mb-1.5">
                  Direct Variant / SKU Selector
                </label>
                <select
                  id="stk-variant"
                  value={selectedVariantId}
                  onChange={(e) => {
                    setSelectedVariantId(e.target.value);
                    setFormError('');
                  }}
                  disabled={!selectedProduct}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2.5 text-xs font-mono text-white rounded-sm disabled:opacity-50"
                >
                  {(selectedProduct?.variants || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.color} / {v.size} · {v.sku} ({v.stock} pcs)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedProduct && selectedVariant && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="stk-color" className="block text-xs text-neutral-400 mb-1.5">
                    Color
                  </label>
                  <select
                    id="stk-color"
                    value={selectedVariant.color}
                    onChange={(e) => {
                      const nextMatch = selectedProduct.variants.find(
                        (v) => v.color === e.target.value,
                      );
                      if (nextMatch) setSelectedVariantId(nextMatch.id);
                    }}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                  >
                    {uniqueColors.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="stk-size" className="block text-xs text-neutral-400 mb-1.5">
                    Size
                  </label>
                  <select
                    id="stk-size"
                    value={selectedVariant.id}
                    onChange={(e) => setSelectedVariantId(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                  >
                    {sizesForSelectedColor.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.size} ({v.stock} pcs available)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-white/10 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="stk-qty" className="block text-xs text-neutral-400 mb-1.5">
                    Quantity to Remove *
                  </label>
                  <input
                    id="stk-qty"
                    type="number"
                    min={1}
                    max={Math.max(1, currentStock)}
                    step={1}
                    disabled={!canWrite || currentStock === 0}
                    value={quantityInput}
                    onChange={(e) => {
                      setQuantityInput(e.target.value);
                      setFormError('');
                    }}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2.5 text-sm font-mono text-[#D4AF37] rounded-sm disabled:opacity-40"
                  />
                  {currentStock > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {[1, 2, 5, 10]
                        .filter((n) => n <= currentStock)
                        .map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setQuantityInput(String(preset));
                              setFormError('');
                            }}
                            className="px-2 py-1 text-[11px] font-mono border border-white/15 hover:border-[#D4AF37] text-neutral-300 hover:text-white rounded-sm"
                          >
                            -{preset}
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="stk-reason" className="block text-xs text-neutral-400 mb-1.5">
                    Adjustment Reason *
                  </label>
                  <select
                    id="stk-reason"
                    disabled={!canWrite}
                    value={reason}
                    onChange={(e) => setReason(e.target.value as StockRemovalReason)}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2.5 text-xs text-white rounded-sm"
                  >
                    {STOCK_REMOVAL_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="stk-notes" className="block text-xs text-neutral-400 mb-1.5">
                  Admin Notes / Reference (Optional)
                </label>
                <textarea
                  id="stk-notes"
                  rows={2}
                  maxLength={500}
                  disabled={!canWrite}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Document inspection finding, damage report, or internal transfer note..."
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                />
              </div>

              {formError && <p className="text-xs text-red-400">{formError}</p>}

              {canWrite && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    disabled={!selectedVariant || currentStock <= 0}
                    onClick={openRemoveAllConfirm}
                    className="inline-flex items-center gap-2 px-4 py-2.5 border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-semibold rounded-sm transition-colors disabled:opacity-40"
                  >
                    <ShieldAlert className="w-4 h-4" />
                    <span>Remove All Stock</span>
                  </button>

                  <button
                    type="button"
                    disabled={!selectedVariant || currentStock <= 0}
                    onClick={openPartialConfirm}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors disabled:opacity-40"
                  >
                    <MinusCircle className="w-4 h-4" />
                    <span>Confirm Stock Reduction</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right column: Live Inventory Preview & Reserved Stock Guard */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[#141414] border border-white/10 rounded-sm p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#C5A059]">
                  Live Variant Preview
                </h3>
                {selectedVariant && (
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-sm border font-medium ${
                      currentStock === 0
                        ? 'border-red-500/30 bg-red-500/10 text-red-400'
                        : currentStock <= 5
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                    }`}
                  >
                    {currentStock === 0
                      ? 'Out of Stock'
                      : currentStock <= 5
                        ? 'Low Stock'
                        : 'In Stock'}
                  </span>
                )}
              </div>

              {selectedProduct && selectedVariant ? (
                <div className="space-y-4 text-xs">
                  <div>
                    <p className="font-display text-base font-semibold text-white">
                      {selectedProduct.name}
                    </p>
                    <p className="font-mono text-neutral-400 mt-0.5">
                      SKU: {selectedVariant.sku} · {selectedVariant.color} / {selectedVariant.size}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-3 bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm">
                    <div>
                      <p className="text-[11px] text-neutral-400">Current Stock</p>
                      <p className="font-mono text-lg font-semibold text-white mt-0.5">
                        {currentStock}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-neutral-400">Remove Qty</p>
                      <p className="font-mono text-lg font-semibold text-amber-400 mt-0.5">
                        {currentStock === 0 || !Number.isFinite(parsedQty) || parsedQty <= 0
                          ? '—'
                          : `-${Math.min(parsedQty, currentStock)}`}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-neutral-400">New Stock</p>
                      <p
                        className={`font-mono text-lg font-semibold mt-0.5 ${
                          projectedNewStock === 0 ? 'text-red-400' : 'text-[#D4AF37]'
                        }`}
                      >
                        {currentStock === 0 ? 0 : projectedNewStock}
                      </p>
                    </div>
                  </div>

                  <div className="bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Reserved (Active Orders)</span>
                      <span className="font-mono font-semibold text-white">
                        {reservedStock} pcs
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">Storefront Availability</span>
                      <span
                        className={`font-medium ${
                          selectedVariant.available && currentStock > 0
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }`}
                      >
                        {selectedVariant.available && currentStock > 0
                          ? 'Available'
                          : 'Unavailable (Out of Stock)'}
                      </span>
                    </div>
                  </div>

                  {reservedStock > 0 && (
                    <div
                      role="alert"
                      className={`p-3.5 rounded-sm border text-xs space-y-1.5 ${
                        hasReservedConflictPartial || currentStock < reservedStock
                          ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                          : 'bg-[#0B0B0B] border-white/10 text-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-amber-300">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Active Order Fulfillment Notice</span>
                      </div>
                      <p>
                        {reservedStock} unit(s) appear in unshipped orders:{' '}
                        <span className="font-mono text-white">
                          {reservedInfo?.orders
                            .map((o) => `${o.orderNumber} (${o.status} ×${o.quantity})`)
                            .join(', ')}
                        </span>
                        .
                      </p>
                      {hasReservedConflictPartial && (
                        <p className="text-amber-300 font-medium">
                          Reducing stock to {projectedNewStock} drops below active order volume ({reservedStock}). Explicit conflict resolution confirmation will be required.
                        </p>
                      )}
                    </div>
                  )}

                  {projectedNewStock === 0 && currentStock > 0 && parsedQty >= currentStock && (
                    <p className="text-[11px] text-neutral-400">
                      Setting stock to 0 marks this variant Out of Stock across product pages, cart checkout, and linked Combo Bundles automatically (product record stays intact).
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-neutral-400">
                  Select a product variant to preview live stock and reservation impact.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Sub-tab 2: Stock Adjustment History */
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 bg-[#141414] border border-white/10 p-4 rounded-sm text-xs">
            <div className="flex-1 min-w-[200px]">
              <label htmlFor="hist-search" className="block text-neutral-400 mb-1">
                Search History
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="hist-search"
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadHistory();
                  }}
                  placeholder="Transaction ID, Product, SKU, Notes..."
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] pl-8 pr-3 py-2 text-white rounded-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="hist-prod" className="block text-neutral-400 mb-1">
                Product
              </label>
              <select
                id="hist-prod"
                value={historyProductFilter}
                onChange={(e) => setHistoryProductFilter(e.target.value)}
                className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm max-w-[200px]"
              >
                <option value="All">All Products</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hist-reason" className="block text-neutral-400 mb-1">
                Reason
              </label>
              <select
                id="hist-reason"
                value={historyReasonFilter}
                onChange={(e) => setHistoryReasonFilter(e.target.value)}
                className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
              >
                <option value="All">All Reasons</option>
                {STOCK_REMOVAL_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hist-sku" className="block text-neutral-400 mb-1">
                SKU Filter
              </label>
              <input
                id="hist-sku"
                type="text"
                value={historySkuFilter}
                onChange={(e) => setHistorySkuFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadHistory();
                }}
                placeholder="e.g. BRV-..."
                className="w-32 bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="hist-from" className="block text-neutral-400 mb-1">
                From
              </label>
              <input
                id="hist-from"
                type="date"
                value={historyFromDate}
                onChange={(e) => setHistoryFromDate(e.target.value)}
                className="bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="hist-to" className="block text-neutral-400 mb-1">
                To
              </label>
              <input
                id="hist-to"
                type="date"
                value={historyToDate}
                onChange={(e) => setHistoryToDate(e.target.value)}
                className="bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadHistory}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-white/15 hover:border-[#D4AF37] text-white rounded-sm"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Apply</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={adjustmentHistoryRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {historyError && <p className="text-xs text-red-400">{historyError}</p>}

          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4">Transaction ID / Time</th>
                    <th className="py-3 px-3">Product &amp; Variant</th>
                    <th className="py-3 px-3">SKU</th>
                    <th className="py-3 px-3 text-right">Prev</th>
                    <th className="py-3 px-3 text-right">Removed</th>
                    <th className="py-3 px-3 text-right">New</th>
                    <th className="py-3 px-3">Reason / Notes</th>
                    <th className="py-3 px-3">Admin</th>
                    <th className="py-3 px-4 text-right">Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {historyLoading ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-neutral-400">
                        Loading stock adjustment history...
                      </td>
                    </tr>
                  ) : adjustmentHistoryRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-neutral-400">
                        No stock adjustment records match your filters.
                      </td>
                    </tr>
                  ) : (
                    adjustmentHistoryRows.map((tx) => {
                      const removed = tx.quantityDeducted ?? Math.max(0, -tx.delta);
                      return (
                        <tr key={tx.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="font-mono text-white">{tx.id}</p>
                            <p className="text-[11px] text-neutral-400">
                              {new Date(tx.createdAt).toLocaleString()}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <p className="text-white font-medium">{tx.productName}</p>
                            <p className="text-[11px] text-neutral-400">
                              {tx.color} / {tx.size}
                            </p>
                          </td>
                          <td className="py-3 px-3 font-mono text-neutral-300 whitespace-nowrap">
                            {tx.sku}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-neutral-300">
                            {tx.previousStock}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-amber-400 font-semibold">
                            {removed > 0 ? `-${removed}` : `+${tx.delta}`}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-[#D4AF37] font-semibold">
                            {tx.newStock}
                          </td>
                          <td className="py-3 px-3 max-w-xs">
                            <p className="text-white truncate">
                              {tx.adjustmentReason || tx.reason}
                            </p>
                            {tx.notes && (
                              <p className="text-[11px] text-neutral-400 truncate">{tx.notes}</p>
                            )}
                          </td>
                          <td className="py-3 px-3 text-neutral-300 whitespace-nowrap">
                            <p className="truncate max-w-[160px]">{tx.actor}</p>
                            {tx.adminId && (
                              <p className="text-[10px] font-mono text-neutral-500">{tx.adminId}</p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setDetailTx(tx)}
                              aria-label={`Inspect transaction ${tx.id}`}
                              className="p-1.5 border border-white/15 hover:border-[#D4AF37] text-neutral-300 hover:text-[#D4AF37] rounded-sm"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog for Stock Reduction / Remove All Stock */}
      {pendingAction && selectedProduct && selectedVariant && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            pendingAction.mode === 'removeAll'
              ? 'Confirm Remove All Stock'
              : 'Confirm Stock Reduction'
          }
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) {
              setPendingAction(null);
            }
          }}
        >
          <div className="w-full max-w-md bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-sm border flex items-center justify-center shrink-0 ${
                    pendingAction.mode === 'removeAll'
                      ? 'bg-red-500/10 border-red-500/30 text-red-400'
                      : 'bg-[#D4AF37]/10 border-[#D4AF37]/40 text-[#D4AF37]'
                  }`}
                >
                  {pendingAction.mode === 'removeAll' ? (
                    <ShieldAlert className="w-5 h-5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    {pendingAction.mode === 'removeAll'
                      ? 'Confirm Remove All Stock'
                      : 'Confirm Stock Reduction'}
                  </h3>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    {pendingAction.mode === 'removeAll'
                      ? 'This will zero out all remaining units for this variant immediately.'
                      : 'Review the exact inventory deduction before saving to MongoDB.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPendingAction(null)}
                aria-label="Close confirmation dialog"
                className="p-1 text-neutral-400 hover:text-white disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#0B0B0B] border border-white/10 rounded-sm p-3.5 text-xs space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">Product</span>
                <span className="text-white font-medium text-right">{selectedProduct.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">Variant / SKU</span>
                <span className="font-mono text-neutral-200 text-right">
                  {selectedVariant.color} / {selectedVariant.size} · {selectedVariant.sku}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">Stock Change</span>
                <span className="font-mono text-right">
                  <span className="text-neutral-300">{currentStock}</span> →{' '}
                  <span className="text-amber-400">-{pendingAction.quantity}</span> →{' '}
                  <span className="text-[#D4AF37] font-semibold">
                    {Math.max(0, currentStock - pendingAction.quantity)} pcs
                  </span>
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">Reason</span>
                <span className="text-white text-right">{reason}</span>
              </div>
              {notes.trim() && (
                <div className="pt-1 border-t border-white/10">
                  <span className="text-neutral-400 block mb-0.5">Notes</span>
                  <p className="text-neutral-200">{notes.trim()}</p>
                </div>
              )}
            </div>

            {pendingAction.mode === 'removeAll' && (
              <label className="flex items-start gap-2.5 p-3 bg-red-500/10 border border-red-500/30 rounded-sm text-xs text-red-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmRemoveAllChecked}
                  onChange={(e) => setConfirmRemoveAllChecked(e.target.checked)}
                  className="mt-0.5 accent-red-500"
                />
                <span>
                  I confirm removing all <strong>{pendingAction.quantity} pcs</strong> and marking{' '}
                  <strong>{selectedVariant.sku}</strong> as Out of Stock.
                </span>
              </label>
            )}

            {(pendingAction.mode === 'removeAll'
              ? hasReservedConflictRemoveAll
              : hasReservedConflictPartial) && (
              <label className="flex items-start gap-2.5 p-3 bg-amber-500/10 border border-amber-500/40 rounded-sm text-xs text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ackReservedConflict}
                  onChange={(e) => setAckReservedConflict(e.target.checked)}
                  className="mt-0.5 accent-[#D4AF37]"
                />
                <span>
                  Active pending orders reserve <strong>{reservedStock} pcs</strong> (
                  {reservedInfo?.orders.map((o) => o.orderNumber).join(', ')}). I accept responsibility for resolving fulfillment availability.
                </span>
              </label>
            )}

            {modalError && <p className="text-xs text-red-400">{modalError}</p>}

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPendingAction(null)}
                className="px-4 py-2 border border-white/15 hover:border-white/30 text-xs text-neutral-300 rounded-sm disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={executeReduction}
                className={`px-4 py-2 text-xs font-semibold rounded-sm disabled:opacity-50 ${
                  pendingAction.mode === 'removeAll'
                    ? 'bg-red-500 hover:bg-red-600 text-white'
                    : 'bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B]'
                }`}
              >
                {submitting
                  ? 'Applying...'
                  : pendingAction.mode === 'removeAll'
                    ? 'Confirm Remove All Stock'
                    : 'Confirm Reduction'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Audit Detail Modal */}
      {detailTx && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Stock Adjustment Audit Detail"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailTx(null);
          }}
        >
          <div className="w-full max-w-lg bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-display text-base font-semibold text-white">
                Audit Transaction Record
              </h3>
              <button
                type="button"
                onClick={() => setDetailTx(null)}
                aria-label="Close audit detail"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-[#0B0B0B] border border-white/10 p-4 rounded-sm">
              <div>
                <p className="text-neutral-500">Transaction ID</p>
                <p className="font-mono text-white mt-0.5">{detailTx.id}</p>
              </div>
              <div>
                <p className="text-neutral-500">Timestamp</p>
                <p className="text-white mt-0.5">
                  {new Date(detailTx.createdAt).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-neutral-500">Product Name &amp; ID</p>
                <p className="text-white font-medium mt-0.5">{detailTx.productName}</p>
                <p className="font-mono text-[11px] text-neutral-400">{detailTx.productId}</p>
              </div>
              <div>
                <p className="text-neutral-500">Variant &amp; SKU</p>
                <p className="font-mono text-white mt-0.5">{detailTx.sku}</p>
                <p className="text-[11px] text-neutral-400">
                  {detailTx.color} / {detailTx.size} ({detailTx.variantId})
                </p>
              </div>
              <div>
                <p className="text-neutral-500">Previous → New Stock</p>
                <p className="font-mono text-white mt-0.5">
                  {detailTx.previousStock} →{' '}
                  <span className="text-[#D4AF37] font-semibold">{detailTx.newStock}</span>
                </p>
              </div>
              <div>
                <p className="text-neutral-500">Quantity Removed</p>
                <p className="font-mono text-amber-400 font-semibold mt-0.5">
                  {detailTx.quantityDeducted ?? Math.max(0, -detailTx.delta)} pcs
                </p>
              </div>
              <div>
                <p className="text-neutral-500">Adjustment Reason</p>
                <p className="text-white mt-0.5">
                  {detailTx.adjustmentReason || detailTx.reason}
                </p>
              </div>
              <div>
                <p className="text-neutral-500">Admin Actor</p>
                <p className="text-white mt-0.5">{detailTx.actor}</p>
                {detailTx.adminId && (
                  <p className="font-mono text-[11px] text-neutral-400">{detailTx.adminId}</p>
                )}
              </div>
              <div className="col-span-2 pt-2 border-t border-white/10">
                <p className="text-neutral-500">Admin Notes</p>
                <p className="text-neutral-200 mt-0.5">{detailTx.notes || '—'}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
