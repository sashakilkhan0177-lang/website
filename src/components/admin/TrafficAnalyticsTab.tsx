import { useEffect, useState } from 'react';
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
import { formatBDT, type TrafficSourceRow } from '../../shared/commerce';
import type { IntegrationStatus } from '../../shared/types';

interface TrafficResponse {
  sources: TrafficSourceRow[];
  organicSummary: { visitors: number; orders: number; revenue: number };
  paidSummary: { visitors: number; orders: number; revenue: number };
  campaigns: Array<{ campaign: string; visitors: number; orders: number; revenue: number }>;
  landingPages: Array<{ page: string; visitors: number; uniqueVisitors: number }>;
  integrations: IntegrationStatus;
  analyticsConfig: {
    ga4MeasurementId: string;
    metaPixelId: string;
    tiktokPixelId: string;
    gscVerificationCode: string;
  };
}

export function TrafficAnalyticsTab() {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [attribution, setAttribution] = useState<'last_touch' | 'first_touch'>('last_touch');
  const [data, setData] = useState<TrafficResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<TrafficResponse>(
      `/api/admin/analytics/traffic?period=${period}&attribution=${attribution}`,
      { auth: 'admin' },
    )
      .then((res) => {
        if (active) setData(res);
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
  }, [period, attribution]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Traffic Source &amp; Attribution Analytics
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Real UTM, referrer, organic vs paid, and first/last-touch conversion tracking across all 11 channels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 max-w-full">
          <div className="inline-flex bg-[#141414] border border-white/10 p-1 rounded-sm max-w-full overflow-x-auto">
            {(
              [
                ['last_touch', 'Last-Touch'],
                ['first_touch', 'First-Touch'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setAttribution(val)}
                className={`px-3 py-1.5 text-xs rounded-sm whitespace-nowrap shrink-0 ${
                  attribution === val
                    ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex bg-[#141414] border border-white/10 p-1 rounded-sm max-w-full overflow-x-auto">
            {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 text-xs capitalize rounded-sm whitespace-nowrap shrink-0 ${
                  period === p
                    ? 'bg-[#1C1C1C] text-[#D4AF37] font-semibold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading || !data ? (
        <div className="h-64 bg-[#141414] border border-white/10 rounded-sm animate-pulse" />
      ) : (
        <>
          {/* Organic vs Paid Split + Pixel Connection Status */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-[#141414] border border-white/10 p-5 rounded-sm">
              <p className="text-xs text-neutral-400">Organic, Direct &amp; Referral Traffic</p>
              <p className="font-mono text-2xl font-semibold text-white mt-2 tabular-nums">
                {data.organicSummary.visitors.toLocaleString()} visits
              </p>
              <p className="text-xs text-neutral-400 mt-1 tabular-nums">
                {data.organicSummary.orders} orders · {formatBDT(data.organicSummary.revenue)} revenue
              </p>
            </div>

            <div className="bg-[#141414] border border-white/10 p-5 rounded-sm">
              <p className="text-xs text-neutral-400">Paid Advertising Traffic (Google / Meta / TikTok Ads)</p>
              <p className="font-mono text-2xl font-semibold text-[#D4AF37] mt-2 tabular-nums">
                {data.paidSummary.visitors.toLocaleString()} visits
              </p>
              <p className="text-xs text-neutral-400 mt-1 tabular-nums">
                {data.paidSummary.orders} orders · {formatBDT(data.paidSummary.revenue)} revenue
              </p>
            </div>

            <div className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-1.5">
              <p className="text-xs text-neutral-400">External Pixel &amp; Tag Status</p>
              <div className="text-xs flex justify-between pt-1">
                <span className="text-neutral-300">Google Analytics 4</span>
                <span className={data.integrations.ga4Configured ? 'text-emerald-400 font-mono' : 'text-amber-400'}>
                  {data.integrations.ga4Configured ? data.analyticsConfig.ga4MeasurementId || 'Configured (env)' : 'Not configured'}
                </span>
              </div>
              <div className="text-xs flex justify-between">
                <span className="text-neutral-300">Meta Pixel</span>
                <span className={data.integrations.metaPixelConfigured ? 'text-emerald-400 font-mono' : 'text-amber-400'}>
                  {data.integrations.metaPixelConfigured ? data.analyticsConfig.metaPixelId || 'Configured (env)' : 'Not configured'}
                </span>
              </div>
              <div className="text-xs flex justify-between">
                <span className="text-neutral-300">TikTok Pixel</span>
                <span className={data.integrations.tiktokPixelConfigured ? 'text-emerald-400 font-mono' : 'text-amber-400'}>
                  {data.integrations.tiktokPixelConfigured ? data.analyticsConfig.tiktokPixelId || 'Configured (env)' : 'Not configured'}
                </span>
              </div>
            </div>
          </div>

          {/* Chart: Visitors & Orders by Platform */}
          <div className="bg-[#141414] border border-white/10 p-5 rounded-sm">
            <h3 className="font-display text-sm font-semibold text-white mb-4">
              Visitors &amp; Completed Orders by Platform
            </h3>
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height={288} minWidth={0}>
                <BarChart data={data.sources}>
                  <CartesianGrid stroke="#262626" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="source" stroke="#737373" fontSize={10} angle={-18} textAnchor="end" height={54} />
                  <YAxis stroke="#737373" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B0B0B',
                      border: '1px solid rgba(212,175,55,0.4)',
                      fontSize: '12px',
                      color: '#fff',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="totalVisitors" name="Total Visitors" fill="#525252" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="productViews" name="Product Views" fill="#C5A059" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="completedOrders" name="Completed Orders" fill="#D4AF37" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* All 11 Platforms Table */}
          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10">
              <h3 className="font-display text-sm font-semibold text-white">
                Full Platform Funnel Breakdown ({attribution === 'first_touch' ? 'First-Touch' : 'Last-Touch'})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4 font-medium">Traffic Source</th>
                    <th className="py-3 px-3 font-medium">Channel</th>
                    <th className="py-3 px-3 font-medium text-right">Visitors</th>
                    <th className="py-3 px-3 font-medium text-right">Unique</th>
                    <th className="py-3 px-3 font-medium text-right">Prod Views</th>
                    <th className="py-3 px-3 font-medium text-right">Wishlist</th>
                    <th className="py-3 px-3 font-medium text-right">Add Cart</th>
                    <th className="py-3 px-3 font-medium text-right">Checkout</th>
                    <th className="py-3 px-3 font-medium text-right">Orders</th>
                    <th className="py-3 px-3 font-medium text-right">Revenue</th>
                    <th className="py-3 px-4 font-medium text-right">Conv. Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {data.sources.map((row) => (
                    <tr key={row.source} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-medium text-white whitespace-nowrap">{row.source}</td>
                      <td className="py-3 px-3 capitalize text-neutral-400">{row.channelType}</td>
                      <td className="py-3 px-3 text-right font-mono text-white">{row.totalVisitors}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{row.uniqueVisitors}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{row.productViews}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{row.wishlistActions}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{row.addToCartActions}</td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{row.checkoutInitiations}</td>
                      <td className="py-3 px-3 text-right font-mono text-[#D4AF37] font-semibold">{row.completedOrders}</td>
                      <td className="py-3 px-3 text-right font-mono text-white">{formatBDT(row.revenue)}</td>
                      <td className="py-3 px-4 text-right font-mono text-neutral-200">{row.conversionRate.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Campaigns & Landing Pages */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/10">
                <h3 className="font-display text-sm font-semibold text-white">UTM Campaign Attribution</h3>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400">
                  <tr>
                    <th className="py-2.5 px-4">Campaign</th>
                    <th className="py-2.5 px-3 text-right">Visitors</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-4 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {data.campaigns.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-neutral-500">
                        No UTM campaign visits recorded in this period.
                      </td>
                    </tr>
                  ) : (
                    data.campaigns.map((c) => (
                      <tr key={c.campaign}>
                        <td className="py-2.5 px-4 font-mono text-white">{c.campaign}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-neutral-300">{c.visitors}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#D4AF37]">{c.orders}</td>
                        <td className="py-2.5 px-4 text-right font-mono text-white">{formatBDT(c.revenue)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/10">
                <h3 className="font-display text-sm font-semibold text-white">Top Landing Pages</h3>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400">
                  <tr>
                    <th className="py-2.5 px-4">Landing Path</th>
                    <th className="py-2.5 px-3 text-right">Visits</th>
                    <th className="py-2.5 px-4 text-right">Unique</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {data.landingPages.map((lp) => (
                    <tr key={lp.page}>
                      <td className="py-2.5 px-4 font-mono text-neutral-200 truncate max-w-[220px]">{lp.page}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-white">{lp.visitors}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-neutral-400">{lp.uniqueVisitors}</td>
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
