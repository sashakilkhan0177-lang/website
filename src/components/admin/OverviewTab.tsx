import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { formatBDT, type OverviewMetrics } from '../../shared/commerce';
import type { IntegrationStatus, Order } from '../../shared/types';
import { SystemHealthPanel } from './SystemHealthPanel';

export function OverviewTab() {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom'>('weekly');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [metrics, setMetrics] = useState<OverviewMetrics | null>(null);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ period });
    if (period === 'custom' && customFrom && customTo) {
      qs.set('from', customFrom);
      qs.set('to', customTo);
    }
    apiFetch<{ metrics: OverviewMetrics; recentOrders: Order[]; integrations: IntegrationStatus }>(
      `/api/admin/analytics/overview?${qs.toString()}`,
      { auth: 'admin' },
    )
      .then((res) => {
        if (!active) return;
        setMetrics(res.metrics);
        setRecentOrders(res.recentOrders);
        setIntegrations(res.integrations);
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period, customFrom, customTo]);

  const formatDelta = (val: number) => `${val >= 0 ? '+' : ''}${val.toFixed(1)}% vs prior`;

  return (
    <div className="space-y-6">
      {/* Period Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Executive Overview</h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Live database metrics · Engine:{' '}
            <span className="text-[#D4AF37]">
              {integrations?.databaseEngine === 'mongodb' ? 'MongoDB Connected' : 'Local Persistent Store (Set MONGODB_URI for Atlas)'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <div className="inline-flex bg-[#141414] border border-white/10 p-1 rounded-sm max-w-full overflow-x-auto">
            {(['daily', 'weekly', 'monthly', 'yearly', 'custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 text-xs capitalize rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  period === p
                    ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Start date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="bg-[#141414] border border-white/15 px-2.5 py-1.5 text-xs text-white rounded-sm"
              />
              <span className="text-xs text-neutral-500">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="bg-[#141414] border border-white/15 px-2.5 py-1.5 text-xs text-white rounded-sm"
              />
            </div>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      {/* Live Backend Database & System Health Card */}
      <SystemHealthPanel compact />

      {loading || !metrics ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 bg-[#141414] border border-white/10 rounded-sm animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* Primary KPI Grid (All 14 Required Metrics) */}
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
            {[
              { label: 'Total Revenue', val: formatBDT(metrics.totalRevenue), delta: formatDelta(metrics.deltas.revenue), gold: true },
              { label: 'Total Orders', val: metrics.totalOrders.toLocaleString(), delta: formatDelta(metrics.deltas.orders) },
              { label: 'Total Customers', val: metrics.totalCustomers.toLocaleString(), delta: 'Registered accounts' },
              { label: 'Website Visitors', val: metrics.totalVisitors.toLocaleString(), delta: formatDelta(metrics.deltas.visitors) },
              { label: 'Unique Visitors', val: metrics.uniqueVisitors.toLocaleString(), delta: 'Distinct sessions' },
              { label: 'Conversion Rate', val: `${metrics.conversionRate.toFixed(2)}%`, delta: formatDelta(metrics.deltas.conversionRate) },
              { label: 'Avg Order Value', val: formatBDT(metrics.averageOrderValue), delta: formatDelta(metrics.deltas.aov) },
              { label: 'Product Views', val: metrics.productViews.toLocaleString(), delta: 'Tracked views' },
              { label: 'Wishlist Actions', val: metrics.wishlistActivities.toLocaleString(), delta: 'Saved items' },
              { label: 'Add-to-Cart', val: metrics.addToCartEvents.toLocaleString(), delta: 'Bag additions' },
              { label: 'Checkout Starts', val: metrics.checkoutInitiations.toLocaleString(), delta: 'Funnel entries' },
              { label: 'Completed Sales', val: metrics.completedPurchases.toLocaleString(), delta: 'Active & delivered' },
              { label: 'Pending Orders', val: metrics.pendingOrders.toLocaleString(), delta: 'New / awaiting action' },
              { label: 'Cancelled Orders', val: metrics.cancelledOrders.toLocaleString(), delta: 'Voided orders' },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-[#141414] border border-white/10 p-4 rounded-sm flex flex-col justify-between"
              >
                <span className="text-[11px] text-neutral-400">{kpi.label}</span>
                <span
                  className={`font-mono text-lg sm:text-xl font-semibold tabular-nums mt-1.5 ${
                    kpi.gold ? 'text-[#D4AF37]' : 'text-white'
                  }`}
                >
                  {kpi.val}
                </span>
                <span className="text-[11px] text-neutral-500 mt-1 truncate">{kpi.delta}</span>
              </div>
            ))}
          </div>

          {/* Interactive Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-[#141414] border border-white/10 p-5 rounded-sm">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-sm font-semibold text-white">
                  Revenue &amp; Traffic Trend
                </h3>
                <span className="text-xs text-neutral-400">BDT Revenue</span>
              </div>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height={256} minWidth={0}>
                  <AreaChart data={metrics.timeline}>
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
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="Revenue (৳)"
                      stroke="#D4AF37"
                      fill="#D4AF37"
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 bg-[#141414] border border-white/10 p-5 rounded-sm">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-sm font-semibold text-white">
                  Orders vs Visitors
                </h3>
                <span className="text-xs text-neutral-400">Period buckets</span>
              </div>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height={256} minWidth={0}>
                  <BarChart data={metrics.timeline}>
                    <CartesianGrid stroke="#262626" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" stroke="#737373" fontSize={11} />
                    <YAxis stroke="#737373" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B0B0B',
                        border: '1px solid rgba(255,255,255,0.15)',
                        fontSize: '12px',
                        color: '#fff',
                      }}
                    />
                    <Bar dataKey="visitors" name="Visitors" fill="#525252" radius={[2, 2, 0, 0]} />
                    <Bar dataKey="orders" name="Orders" fill="#D4AF37" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Recent Orders Table */}
          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">Recent Orders</h3>
              <span className="text-xs text-neutral-400 tabular-nums">
                Latest {recentOrders.length} orders
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Source</th>
                    <th className="py-3 px-4 font-medium">Payment</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {recentOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono text-[#D4AF37]">{o.orderNumber}</td>
                      <td className="py-3 px-4 text-white">{o.customerName}</td>
                      <td className="py-3 px-4 text-neutral-300">{o.lastTouchSource}</td>
                      <td className="py-3 px-4 text-neutral-300">{o.paymentMethod}</td>
                      <td className="py-3 px-4 text-neutral-200">{o.status}</td>
                      <td className="py-3 px-4 font-mono text-white text-right tabular-nums">
                        {formatBDT(o.totalAmount)}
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
