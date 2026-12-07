import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../../lib/api';
import { ALL_TRAFFIC_PLATFORMS, formatBDT, type ProductBehaviorRow } from '../../shared/commerce';
import type { Category } from '../../shared/types';

interface BehaviorResponse {
  behavior: {
    products: ProductBehaviorRow[];
    mostViewed: ProductBehaviorRow[];
    mostWishlisted: ProductBehaviorRow[];
    mostAddedToCart: ProductBehaviorRow[];
    mostPurchased: ProductBehaviorRow[];
    mostAbandoned: ProductBehaviorRow[];
    highViewsLowSales: ProductBehaviorRow[];
    categoryAttention: Array<{
      categoryId: string;
      categoryName: string;
      views: number;
      wishlists: number;
      orders: number;
      revenue: number;
    }>;
  };
}

interface BehaviorAnalyticsTabProps {
  categories: Category[];
}

export function BehaviorAnalyticsTab({ categories }: BehaviorAnalyticsTabProps) {
  const [period, setPeriod] = useState<'weekly' | 'monthly' | 'yearly'>('monthly');
  const [categoryId, setCategoryId] = useState('all');
  const [source, setSource] = useState('all');
  const [segment, setSegment] = useState('all');
  const [activeList, setActiveList] = useState<
    'mostViewed' | 'mostWishlisted' | 'mostAddedToCart' | 'mostPurchased' | 'mostAbandoned' | 'highViewsLowSales'
  >('mostViewed');
  const [data, setData] = useState<BehaviorResponse['behavior'] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = new URLSearchParams({ period, categoryId, source, segment });
    apiFetch<BehaviorResponse>(`/api/admin/analytics/behavior?${qs.toString()}`, { auth: 'admin' })
      .then((res) => {
        if (active) setData(res.behavior);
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
  }, [period, categoryId, source, segment]);

  const rows = data ? data[activeList] : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Customer Behavior Analytics
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Track product discovery, repeat views, wishlists, cart abandonment, and high-view/low-sale opportunities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as typeof period)}
            className="bg-[#141414] border border-white/15 px-3 py-1.5 text-xs text-white rounded-sm"
          >
            <option value="weekly">Last 7 Days</option>
            <option value="monthly">Last 30 Days</option>
            <option value="yearly">Last 365 Days</option>
          </select>

          <select
            aria-label="Filter by category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="bg-[#141414] border border-white/15 px-3 py-1.5 text-xs text-white rounded-sm"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by traffic source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="bg-[#141414] border border-white/15 px-3 py-1.5 text-xs text-white rounded-sm"
          >
            <option value="all">All Sources</option>
            {ALL_TRAFFIC_PLATFORMS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by customer segment"
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className="bg-[#141414] border border-white/15 px-3 py-1.5 text-xs text-white rounded-sm"
          >
            <option value="all">All Segments</option>
            <option value="VIP">VIP Customers</option>
            <option value="Standard">Standard Customers</option>
            <option value="Guest">Guest Shoppers</option>
          </select>
        </div>
      </div>

      {loading || !data ? (
        <div className="h-64 bg-[#141414] border border-white/10 rounded-sm animate-pulse" />
      ) : (
        <>
          {/* Category Attention Chart */}
          <div className="bg-[#141414] border border-white/10 p-5 rounded-sm">
            <h3 className="font-display text-sm font-semibold text-white mb-4">
              Category Attention (Views vs Wishlists vs Orders)
            </h3>
            <div className="h-60 w-full min-w-0">
              <ResponsiveContainer width="100%" height={240} minWidth={0}>
                <BarChart data={data.categoryAttention}>
                  <CartesianGrid stroke="#262626" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="categoryName" stroke="#737373" fontSize={11} />
                  <YAxis stroke="#737373" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B0B0B',
                      border: '1px solid rgba(212,175,55,0.4)',
                      fontSize: '12px',
                      color: '#fff',
                    }}
                  />
                  <Bar dataKey="views" name="Views" fill="#525252" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="wishlists" name="Wishlists" fill="#C5A059" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="orders" name="Units Sold" fill="#D4AF37" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Ranked Behavior Segments */}
          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex flex-wrap gap-1.5">
              {(
                [
                  ['mostViewed', 'Most Viewed'],
                  ['mostWishlisted', 'Most Wishlisted'],
                  ['mostAddedToCart', 'Most Added-to-Cart'],
                  ['mostPurchased', 'Most Purchased'],
                  ['mostAbandoned', 'Most Abandoned'],
                  ['highViewsLowSales', 'High Views / Low Sales'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveList(key)}
                  className={`px-3 py-1.5 text-xs rounded-sm whitespace-nowrap transition-colors ${
                    activeList === key
                      ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                      : 'text-neutral-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-3 text-right">Views</th>
                    <th className="py-3 px-3 text-right">Repeat Views</th>
                    <th className="py-3 px-3 text-right">Wishlists</th>
                    <th className="py-3 px-3 text-right">Cart Adds</th>
                    <th className="py-3 px-3 text-right">Removals</th>
                    <th className="py-3 px-3 text-right">Purchased</th>
                    <th className="py-3 px-3 text-right">Abandonment</th>
                    <th className="py-3 px-4 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-neutral-500">
                        No matching behavior records for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.productId} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 text-white font-medium">{r.productName}</td>
                        <td className="py-3 px-3 text-right font-mono text-white">{r.views}</td>
                        <td className="py-3 px-3 text-right font-mono text-neutral-400">{r.repeatViews}</td>
                        <td className="py-3 px-3 text-right font-mono text-neutral-300">{r.wishlists}</td>
                        <td className="py-3 px-3 text-right font-mono text-neutral-300">{r.addToCart}</td>
                        <td className="py-3 px-3 text-right font-mono text-neutral-400">{r.removeFromCart}</td>
                        <td className="py-3 px-3 text-right font-mono text-[#D4AF37] font-semibold">{r.purchases}</td>
                        <td className="py-3 px-3 text-right font-mono text-amber-400">{r.abandonmentRate.toFixed(1)}%</td>
                        <td className="py-3 px-4 text-right font-mono text-white">{formatBDT(r.revenue)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
