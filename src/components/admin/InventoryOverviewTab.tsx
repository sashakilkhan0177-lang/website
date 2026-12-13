import { useEffect, useState } from 'react';
import { ArrowDownUp, Search, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBDT, hasPermission } from '../../shared/commerce';
import type {
  AdminRole,
  InventoryOverviewRow,
  InventoryTransactionType,
  Product,
  Wholesaler,
} from '../../shared/types';

interface InventoryOverviewTabProps {
  products: Product[];
  adminRole?: AdminRole;
  onRefreshStorefront: () => Promise<void>;
}

interface OverviewResponse {
  rows: InventoryOverviewRow[];
  summary: {
    totalSkus: number;
    totalAvailableUnits: number;
    totalStockValue: number;
    totalDamagedUnits: number;
    lowStockCount: number;
  };
}

export function InventoryOverviewTab({
  products,
  adminRole = 'Super Admin',
  onRefreshStorefront,
}: InventoryOverviewTabProps) {
  const canAdjust = hasPermission(adminRole, 'inventory:write');
  const [rows, setRows] = useState<InventoryOverviewRow[]>([]);
  const [summary, setSummary] = useState<OverviewResponse['summary']>({
    totalSkus: 0,
    totalAvailableUnits: 0,
    totalStockValue: 0,
    totalDamagedUnits: 0,
    lowStockCount: 0,
  });
  const [wholesalers, setWholesalers] = useState<Wholesaler[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'In Stock' | 'Low Stock' | 'Out of Stock'>('All');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Movement modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [variantId, setVariantId] = useState('');
  const [movementType, setMovementType] = useState<
    Extract<InventoryTransactionType, 'Stock Adjustment' | 'Damaged Stock' | 'Supplier Return'>
  >('Stock Adjustment');
  const [direction, setDirection] = useState<'add' | 'deduct'>('add');
  const [quantity, setQuantity] = useState('1');
  const [wholesalerId, setWholesalerId] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'All') qs.set('status', statusFilter);
      const res = await apiFetch<OverviewResponse>(
        `/api/admin/inventory/overview${qs.toString() ? `?${qs.toString()}` : ''}`,
        { auth: 'admin' },
      );
      setRows(res.rows || []);
      setSummary(res.summary);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [statusFilter]);

  useEffect(() => {
    if (hasPermission(adminRole, 'wholesalers:read')) {
      apiFetch<{ wholesalers: Wholesaler[] }>('/api/admin/wholesalers', { auth: 'admin' })
        .then((r) => setWholesalers(r.wholesalers || []))
        .catch(() => {});
    }
  }, [adminRole]);

  const openMovementModal = (presetRow?: InventoryOverviewRow) => {
    const targetProd =
      (presetRow && products.find((p) => p.id === presetRow.productId)) ||
      products.find((p) => p.variants.length > 0);
    setProductId(targetProd?.id || '');
    setVariantId(presetRow?.variantId || targetProd?.variants[0]?.id || '');
    setMovementType('Stock Adjustment');
    setDirection('add');
    setQuantity('1');
    setWholesalerId(wholesalers[0]?.id || '');
    setReason('');
    setNotes('');
    setError('');
    setModalOpen(true);
  };

  const handleSubmitMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/inventory/movements', {
        method: 'POST',
        auth: 'admin',
        body: JSON.stringify({
          productId,
          variantId,
          transactionType: movementType,
          direction: movementType === 'Stock Adjustment' ? direction : 'deduct',
          quantity: Math.max(1, Number.parseInt(quantity, 10) || 1),
          wholesalerId: movementType === 'Supplier Return' && wholesalerId ? wholesalerId : undefined,
          reason: reason.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      setModalOpen(false);
      setFeedback(`Recorded ${movementType} entry.`);
      await Promise.all([loadOverview(), onRefreshStorefront()]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedProduct = products.find((p) => p.id === productId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Inventory Overview</h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Per-SKU ledger totals computed from Purchase Received, Customer/Combo Sales, Returns, Damaged Stock, and Supplier Returns.
          </p>
        </div>
        {canAdjust && (
          <button
            type="button"
            onClick={() => openMovementModal()}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
          >
            <ArrowDownUp className="w-4 h-4" />
            <span>Record Stock Movement</span>
          </button>
        )}
      </div>

      {feedback && <p className="text-xs text-[#D4AF37]">{feedback}</p>}
      {error && !modalOpen && <p className="text-xs text-red-400">{error}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">Active SKUs</p>
          <p className="font-mono text-2xl font-semibold text-white mt-1">{summary.totalSkus}</p>
        </div>
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">Available Units</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 mt-1">
            {summary.totalAvailableUnits}
          </p>
        </div>
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">Stock Valuation (FIFO Cost)</p>
          <p className="font-mono text-xl font-semibold text-[#D4AF37] mt-1 tabular-nums">
            {formatBDT(summary.totalStockValue)}
          </p>
        </div>
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">Damaged Units</p>
          <p className="font-mono text-2xl font-semibold text-red-400 mt-1">
            {summary.totalDamagedUnits}
          </p>
        </div>
        <div className="bg-[#141414] border border-amber-500/30 p-4 rounded-sm">
          <p className="text-xs text-amber-400">Low / Out Alerts</p>
          <p className="font-mono text-2xl font-semibold text-amber-400 mt-1">
            {summary.lowStockCount}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadOverview();
          }}
          className="flex items-center gap-2 flex-1 max-w-md"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, product, color, size..."
              aria-label="Search inventory overview"
              className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] pl-9 pr-3 py-2 text-xs text-white rounded-sm"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 border border-white/15 hover:border-[#D4AF37] text-xs text-white rounded-sm"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {(['All', 'In Stock', 'Low Stock', 'Out of Stock'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs rounded-sm border transition-colors ${
                statusFilter === st
                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37] font-semibold'
                  : 'border-white/10 bg-[#141414] text-neutral-400 hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
              <tr>
                <th className="py-3 px-4">Product / SKU</th>
                <th className="py-3 px-2.5 text-right">Purchased</th>
                <th className="py-3 px-2.5 text-right">Sold</th>
                <th className="py-3 px-2.5 text-right">Returned</th>
                <th className="py-3 px-2.5 text-right">Reserved</th>
                <th className="py-3 px-2.5 text-right">Damaged</th>
                <th className="py-3 px-2.5 text-right">Available</th>
                <th className="py-3 px-2.5 text-right">Cost</th>
                <th className="py-3 px-2.5 text-right">Selling</th>
                <th className="py-3 px-2.5 text-right">Stock Value</th>
                <th className="py-3 px-3">Status</th>
                {canAdjust && <th className="py-3 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 tabular-nums">
              {loading ? (
                <tr>
                  <td colSpan={canAdjust ? 12 : 11} className="py-8 text-center text-neutral-400">
                    Calculating inventory metrics...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={canAdjust ? 12 : 11} className="py-8 text-center text-neutral-400">
                    No inventory variants match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.variantId} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4">
                      <p className="text-white font-medium">{r.productName}</p>
                      <p className="text-[11px] text-neutral-400 font-mono">
                        {r.sku} · {r.color} / {r.size}
                      </p>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono text-emerald-300">
                      {r.totalPurchased}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono text-neutral-200">{r.totalSold}</td>
                    <td className="py-3 px-2.5 text-right font-mono text-neutral-300">
                      {r.returnedToStock}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono text-amber-300">
                      {r.reservedStock}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono text-red-400">
                      {r.damagedStock}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono font-semibold text-white">
                      {r.currentAvailableStock}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono text-neutral-300">
                      {formatBDT(r.purchaseCost)}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono text-neutral-200">
                      {formatBDT(r.sellingPrice)}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono text-[#D4AF37]">
                      {formatBDT(r.stockValue)}
                    </td>
                    <td
                      className={`py-3 px-3 font-medium ${
                        r.status === 'Out of Stock'
                          ? 'text-red-400'
                          : r.status === 'Low Stock'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {r.status}
                    </td>
                    {canAdjust && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openMovementModal(r)}
                          className="px-2.5 py-1 border border-white/15 hover:border-[#D4AF37] text-[11px] text-neutral-200 rounded-sm"
                        >
                          Adjust
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stock Movement Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Record Stock Movement"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-lg bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-display text-lg font-semibold text-white">Record Stock Movement</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close movement modal"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitMovement} className="space-y-3.5 text-xs">
              <div>
                <label htmlFor="mov-prod" className="block text-neutral-400 mb-1">
                  Product *
                </label>
                <select
                  id="mov-prod"
                  value={productId}
                  onChange={(e) => {
                    const p = products.find((pr) => pr.id === e.target.value);
                    setProductId(e.target.value);
                    setVariantId(p?.variants[0]?.id || '');
                  }}
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="mov-var" className="block text-neutral-400 mb-1">
                  Variant *
                </label>
                <select
                  id="mov-var"
                  value={variantId}
                  onChange={(e) => setVariantId(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                >
                  {(selectedProduct?.variants || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.sku} — {v.color} / {v.size} (Current: {v.stock})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mov-type" className="block text-neutral-400 mb-1">
                    Movement Type *
                  </label>
                  <select
                    id="mov-type"
                    value={movementType}
                    onChange={(e) =>
                      setMovementType(
                        e.target.value as 'Stock Adjustment' | 'Damaged Stock' | 'Supplier Return',
                      )
                    }
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  >
                    <option value="Stock Adjustment">Stock Adjustment</option>
                    <option value="Damaged Stock">Damaged Stock</option>
                    <option value="Supplier Return">Supplier Return</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="mov-qty" className="block text-neutral-400 mb-1">
                    Quantity *
                  </label>
                  <input
                    id="mov-qty"
                    type="number"
                    min={1}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
              </div>

              {movementType === 'Stock Adjustment' && (
                <div>
                  <span className="block text-neutral-400 mb-1">Direction</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDirection('add')}
                      className={`py-2 border rounded-sm font-medium ${
                        direction === 'add'
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37]'
                          : 'border-white/15 bg-[#0B0B0B] text-neutral-400'
                      }`}
                    >
                      + Add Stock
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirection('deduct')}
                      className={`py-2 border rounded-sm font-medium ${
                        direction === 'deduct'
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37]'
                          : 'border-white/15 bg-[#0B0B0B] text-neutral-400'
                      }`}
                    >
                      - Deduct Stock
                    </button>
                  </div>
                </div>
              )}

              {movementType === 'Supplier Return' && wholesalers.length > 0 && (
                <div>
                  <label htmlFor="mov-whl" className="block text-neutral-400 mb-1">
                    Supplier / Wholesaler
                  </label>
                  <select
                    id="mov-whl"
                    value={wholesalerId}
                    onChange={(e) => setWholesalerId(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  >
                    <option value="">Auto-resolve latest FIFO lot</option>
                    {wholesalers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.companyName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="mov-reason" className="block text-neutral-400 mb-1">
                  Reason / Audit Note
                </label>
                <input
                  id="mov-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Monthly cycle count or defective fabric"
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                />
              </div>

              <div>
                <label htmlFor="mov-notes" className="block text-neutral-400 mb-1">
                  Additional Details (Optional)
                </label>
                <input
                  id="mov-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                />
              </div>

              {error && <p className="text-red-400">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-white/15 text-neutral-300 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
                >
                  {submitting ? 'Recording...' : 'Save Stock Movement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
