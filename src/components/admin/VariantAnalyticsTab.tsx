import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import {
  formatBDT,
  type ColorSizeBreakdownRow,
  type VariantMatrixRow,
} from '../../shared/commerce';

interface VariantAnalyticsResponse {
  product: { id: string; name: string; sku: string } | null;
  products: Array<{ id: string; name: string; sku: string }>;
  analytics: {
    byColor: ColorSizeBreakdownRow[];
    bySize: ColorSizeBreakdownRow[];
    byVariant: VariantMatrixRow[];
    leaders: {
      mostViewedColor: string;
      mostSelectedColor: string;
      mostWishlistedColor: string;
      mostViewedSize: string;
      mostSelectedSize: string;
      mostWishlistedSize: string;
      mostAddedVariant: string;
      mostPurchasedVariant: string;
      topConversionVariant: string;
    };
  } | null;
}

export function VariantAnalyticsTab() {
  const [selectedProductId, setSelectedProductId] = useState('');
  const [period, setPeriod] = useState<'weekly' | 'monthly' | 'yearly'>('yearly');
  const [sortCol, setSortCol] = useState<'sales' | 'views' | 'selections' | 'cartAdditions' | 'remainingStock'>('sales');
  const [data, setData] = useState<VariantAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = new URLSearchParams({ period });
    if (selectedProductId) qs.set('productId', selectedProductId);
    apiFetch<VariantAnalyticsResponse>(`/api/admin/analytics/variants?${qs.toString()}`, {
      auth: 'admin',
    })
      .then((res) => {
        if (!active) return;
        setData(res);
        if (!selectedProductId && res.product) {
          setSelectedProductId(res.product.id);
        }
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedProductId, period]);

  const sortedVariants = useMemo(() => {
    if (!data?.analytics) return [];
    return [...data.analytics.byVariant].sort((a, b) => b[sortCol] - a[sortCol]);
  }, [data, sortCol]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Product Color &amp; Size Analytics
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Live variant-level views, color &amp; size selections, wishlists, cart adds, sales, conversion rates, and remaining stock.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <label htmlFor="variant-product-select" className="sr-only">
            Select product
          </label>
          <select
            id="variant-product-select"
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="w-full sm:w-auto sm:min-w-[240px] bg-[#141414] border border-[#D4AF37]/50 px-3.5 py-2 text-xs text-white rounded-sm"
          >
            {(data?.products || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku})
              </option>
            ))}
          </select>

          <select
            aria-label="Timeframe"
            value={period}
            onChange={(e) => setPeriod(e.target.value as typeof period)}
            className="bg-[#141414] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
          >
            <option value="weekly">Last 7 Days</option>
            <option value="monthly">Last 30 Days</option>
            <option value="yearly">Last 365 Days</option>
          </select>
        </div>
      </div>

      {loading || !data?.analytics ? (
        <div className="h-64 bg-[#141414] border border-white/10 rounded-sm animate-pulse" />
      ) : (
        <>
          {/* 9 Mandatory Variant Leader Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              ['Most Viewed Color', data.analytics.leaders.mostViewedColor],
              ['Most Selected Color', data.analytics.leaders.mostSelectedColor],
              ['Most Wishlisted Color', data.analytics.leaders.mostWishlistedColor],
              ['Most Viewed Size', data.analytics.leaders.mostViewedSize],
              ['Most Selected Size', data.analytics.leaders.mostSelectedSize],
              ['Most Wishlisted Size', data.analytics.leaders.mostWishlistedSize],
              ['Most Added-to-Cart Variant', data.analytics.leaders.mostAddedVariant],
              ['Most Purchased Variant', data.analytics.leaders.mostPurchasedVariant],
              ['Top Variant Conversion Rate', data.analytics.leaders.topConversionVariant],
            ].map(([label, val]) => (
              <div key={label} className="bg-[#141414] border border-white/10 p-4 rounded-sm">
                <p className="text-[11px] text-neutral-400">{label}</p>
                <p className="font-mono text-sm font-semibold text-[#D4AF37] mt-1.5 truncate">{val}</p>
              </div>
            ))}
          </div>

          {/* Interactive Charts: Color-wise & Size-wise */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#141414] border border-white/10 p-5 rounded-sm">
              <h3 className="font-display text-sm font-semibold text-white mb-4">
                Color Performance — {data.product?.name}
              </h3>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height={256} minWidth={0}>
                  <BarChart data={data.analytics.byColor}>
                    <CartesianGrid stroke="#262626" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" stroke="#737373" fontSize={11} />
                    <YAxis stroke="#737373" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B0B0B',
                        border: '1px solid rgba(212,175,55,0.4)',
                        fontSize: '12px',
                        color: '#fff',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="views" name="Views" fill="#525252" />
                    <Bar dataKey="selections" name="Selections" fill="#A3A3A3" />
                    <Bar dataKey="wishlists" name="Wishlists" fill="#C5A059" />
                    <Bar dataKey="sales" name="Sales" fill="#D4AF37" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#141414] border border-white/10 p-5 rounded-sm">
              <h3 className="font-display text-sm font-semibold text-white mb-4">
                Size Performance — {data.product?.name}
              </h3>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height={256} minWidth={0}>
                  <BarChart data={data.analytics.bySize}>
                    <CartesianGrid stroke="#262626" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" stroke="#737373" fontSize={11} />
                    <YAxis stroke="#737373" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B0B0B',
                        border: '1px solid rgba(212,175,55,0.4)',
                        fontSize: '12px',
                        color: '#fff',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="selections" name="Selections" fill="#737373" />
                    <Bar dataKey="cartAdditions" name="Cart Adds" fill="#C5A059" />
                    <Bar dataKey="sales" name="Sales" fill="#D4AF37" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Color-wise Quick Summary Strip */}
          <div className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Color-Wise Live Breakdown
            </h3>
            <div className="divide-y divide-white/10">
              {data.analytics.byColor.map((c) => (
                <div
                  key={c.label}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums"
                >
                  <div className="flex items-center gap-2.5 font-medium text-white">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/30"
                      style={{ backgroundColor: c.colorHex || '#333' }}
                    />
                    <span>{c.label}</span>
                  </div>
                  <div className="font-mono text-neutral-300 flex flex-wrap gap-3">
                    <span>{c.views} views</span>
                    <span className="text-neutral-600">|</span>
                    <span>{c.selections} selections</span>
                    <span className="text-neutral-600">|</span>
                    <span>{c.wishlists} wishlists</span>
                    <span className="text-neutral-600">|</span>
                    <span>{c.cartAdditions} cart adds</span>
                    <span className="text-neutral-600">|</span>
                    <span className="text-[#D4AF37] font-semibold">{c.sales} sales</span>
                    <span className="text-neutral-600">|</span>
                    <span className="text-neutral-400">{c.remainingStock} stock left</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Sortable Variant Matrix Table */}
          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-sm font-semibold text-white">
                Complete Variant SKU Matrix
              </h3>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-neutral-400">Sort by:</span>
                {(
                  [
                    ['sales', 'Sales'],
                    ['views', 'Views'],
                    ['selections', 'Selections'],
                    ['cartAdditions', 'Cart Adds'],
                    ['remainingStock', 'Stock'],
                  ] as const
                ).map(([col, label]) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setSortCol(col)}
                    className={`px-2.5 py-1 rounded-sm ${
                      sortCol === col
                        ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4">SKU</th>
                    <th className="py-3 px-3">Color</th>
                    <th className="py-3 px-3">Size</th>
                    <th className="py-3 px-3 text-right">Views</th>
                    <th className="py-3 px-3 text-right">Selections</th>
                    <th className="py-3 px-3 text-right">Wishlists</th>
                    <th className="py-3 px-3 text-right">Cart Adds</th>
                    <th className="py-3 px-3 text-right">Sales</th>
                    <th className="py-3 px-3 text-right">Revenue</th>
                    <th className="py-3 px-3 text-right">Conv. Rate</th>
                    <th className="py-3 px-4 text-right">Remaining Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {sortedVariants.map((v) => (
                    <tr key={v.variantId} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono text-neutral-300">{v.sku}</td>
                      <td className="py-3 px-3 text-white">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-full border border-white/25"
                            style={{ backgroundColor: v.colorHex }}
                          />
                          <span>{v.color}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-neutral-200">{v.size}</td>
                      <td className="py-3 px-3 text-right font-mono text-white">{v.views}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{v.selections}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{v.wishlists}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{v.cartAdditions}</td>
                      <td className="py-3 px-3 text-right font-mono text-[#D4AF37] font-semibold">{v.sales}</td>
                      <td className="py-3 px-3 text-right font-mono text-white">{formatBDT(v.revenue)}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{v.conversionRate.toFixed(1)}%</td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold ${
                          v.remainingStock === 0
                            ? 'text-red-400'
                            : v.remainingStock <= 5
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {v.remainingStock}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
