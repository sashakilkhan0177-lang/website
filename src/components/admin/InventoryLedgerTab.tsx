import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBDT } from '../../shared/commerce';
import type { InventoryTransaction, InventoryTransactionType, Product } from '../../shared/types';

interface InventoryLedgerTabProps {
  products: Product[];
}

const TX_TYPES: Array<'All' | InventoryTransactionType> = [
  'All',
  'Purchase Received',
  'Customer Sale',
  'Combo Sale',
  'Customer Return',
  'Order Cancellation',
  'Stock Adjustment',
  'Damaged Stock',
  'Supplier Return',
];

export function InventoryLedgerTab({ products }: InventoryLedgerTabProps) {
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [typeFilter, setTypeFilter] = useState<'All' | InventoryTransactionType>('All');
  const [productFilter, setProductFilter] = useState('All');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadTransactions = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (typeFilter !== 'All') qs.set('transactionType', typeFilter);
      if (productFilter !== 'All') qs.set('productId', productFilter);
      if (fromDate) qs.set('from', new Date(fromDate).toISOString());
      if (toDate) qs.set('to', new Date(`${toDate}T23:59:59`).toISOString());
      qs.set('limit', '300');
      const res = await apiFetch<{ transactions: InventoryTransaction[] }>(
        `/api/admin/inventory/transactions?${qs.toString()}`,
        { auth: 'admin' },
      );
      setTransactions(res.transactions || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTransactions();
  }, [typeFilter, productFilter, fromDate, toDate]);

  const txTypeBadgeClass = (t?: InventoryTransactionType) => {
    switch (t) {
      case 'Purchase Received':
      case 'Customer Return':
      case 'Order Cancellation':
        return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
      case 'Customer Sale':
      case 'Combo Sale':
        return 'border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#D4AF37]';
      case 'Damaged Stock':
      case 'Supplier Return':
        return 'border-red-500/30 bg-red-500/10 text-red-400';
      default:
        return 'border-white/15 bg-[#0B0B0B] text-neutral-300';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Inventory Transaction History
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Immutable audit ledger of every warehouse receipt, customer/combo sale, cancellation restock, damaged write-off, and supplier return.
          </p>
        </div>
        <button
          type="button"
          onClick={loadTransactions}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/15 hover:border-[#D4AF37] text-xs text-white rounded-sm"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-[#141414] border border-white/10 p-4 rounded-sm text-xs">
        <div>
          <label htmlFor="led-type" className="block text-neutral-400 mb-1">
            Transaction Type
          </label>
          <select
            id="led-type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'All' | InventoryTransactionType)}
            className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
          >
            {TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="led-prod" className="block text-neutral-400 mb-1">
            Product
          </label>
          <select
            id="led-prod"
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm max-w-[220px]"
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
          <label htmlFor="led-from" className="block text-neutral-400 mb-1">
            From Date
          </label>
          <input
            id="led-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
          />
        </div>

        <div>
          <label htmlFor="led-to" className="block text-neutral-400 mb-1">
            To Date
          </label>
          <input
            id="led-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
          />
        </div>

        {(typeFilter !== 'All' || productFilter !== 'All' || fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setTypeFilter('All');
              setProductFilter('All');
              setFromDate('');
              setToDate('');
            }}
            className="px-3 py-2 border border-white/15 hover:border-[#D4AF37] text-neutral-300 rounded-sm"
          >
            Clear Filters
          </button>
        )}
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}

      <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Product / SKU</th>
                <th className="py-3 px-2.5 text-right">+ Added</th>
                <th className="py-3 px-2.5 text-right">- Deducted</th>
                <th className="py-3 px-2.5 text-right">Prev → New</th>
                <th className="py-3 px-2.5 text-right">Unit Cost</th>
                <th className="py-3 px-3">Reason / Reference</th>
                <th className="py-3 px-4">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 tabular-nums">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-neutral-400">
                    Loading transaction ledger...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-neutral-400">
                    No inventory transactions match the selected filters.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const txType = tx.transactionType || 'Stock Adjustment';
                  const added = tx.quantityAdded ?? Math.max(0, tx.delta);
                  const deducted = tx.quantityDeducted ?? Math.max(0, -tx.delta);
                  return (
                    <tr key={tx.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 text-neutral-400 whitespace-nowrap">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] border rounded-sm font-medium ${txTypeBadgeClass(
                            txType,
                          )}`}
                        >
                          {txType}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <p className="text-white font-medium">{tx.productName}</p>
                        <p className="text-[11px] font-mono text-neutral-400">
                          {tx.sku} · {tx.color}/{tx.size}
                        </p>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-emerald-400">
                        {added > 0 ? `+${added}` : '—'}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-amber-400">
                        {deducted > 0 ? `-${deducted}` : '—'}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-white">
                        {tx.previousStock} → <span className="text-[#D4AF37]">{tx.newStock}</span>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-neutral-300">
                        {typeof tx.unitCost === 'number' && tx.unitCost > 0
                          ? formatBDT(tx.unitCost)
                          : '—'}
                      </td>
                      <td className="py-3 px-3 text-neutral-300 max-w-xs">
                        <p className="truncate">{tx.reason}</p>
                        {tx.notes && <p className="text-[11px] text-neutral-500 truncate">{tx.notes}</p>}
                      </td>
                      <td className="py-3 px-4 text-neutral-400 whitespace-nowrap">{tx.actor}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
