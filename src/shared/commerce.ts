import type {
  AdminPermission,
  AdminRole,
  AnalyticsEvent,
  AnnouncementBanner,
  Category,
  Coupon,
  Order,
  PopupCampaign,
  Product,
  StoreSettings,
  TrafficChannelType,
  TrafficEvent,
  TrafficPlatform,
} from './types';

export const ALL_TRAFFIC_PLATFORMS: TrafficPlatform[] = [
  'Google Search',
  'Google Ads',
  'Facebook',
  'Facebook Ads',
  'Instagram',
  'Instagram Ads',
  'TikTok',
  'TikTok Ads',
  'Direct Traffic',
  'Referral Websites',
  'Other Sources',
];

export const BANGLADESH_DISTRICTS: Record<string, string[]> = {
  Dhaka: [
    'Rampura & Banasree',
    'Gulshan',
    'Banani',
    'Dhanmondi',
    'Uttara',
    'Mirpur',
    'Bashundhara R/A',
    'Motijheel',
    'Mohammadpur',
    'Baridhara',
  ],
  Chattogram: ['Agrabad', 'Nasirabad', 'GEC Circle', 'Halishahar', 'Panchlaish'],
  Sylhet: ['Zindabazar', 'Amberkhana', 'Subid Bazar', 'Shahjalal Upashahar'],
  Rajshahi: ['Shaheb Bazar', 'Boalia', 'Motihar', 'Uposhohor'],
  Khulna: ['Sonadanga', 'Khalishpur', 'Shib Bari', 'Daulatpur'],
  Gazipur: ['Tongi', 'Joydebpur', 'Board Bazar', 'Konabari'],
  Narayanganj: ['Chashara', 'Fatullah', 'Siddhirganj', 'Bandar'],
  Barishal: ['Sadar Road', 'Nathullabad', 'Rupatali'],
  Rangpur: ['Jahaj Company More', 'Dhap', 'Modern More'],
  Mymensingh: ['Ganginar Par', 'Town Hall', 'Charpara'],
};

const PAID_MEDIUMS = new Set(['cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'ads', 'display', 'cpm', 'sponsored']);

export function classifyTrafficSource(
  utmSource?: string | null,
  utmMedium?: string | null,
  referrer?: string | null,
): { source: TrafficPlatform; channelType: TrafficChannelType } {
  const src = (utmSource || '').trim().toLowerCase();
  const med = (utmMedium || '').trim().toLowerCase();
  const ref = (referrer || '').trim().toLowerCase();
  const isPaid = PAID_MEDIUMS.has(med) || src.includes('ads') || src.includes('adwords');

  if (src) {
    if (src.includes('google') || src === 'gclid' || src === 'adwords') {
      return isPaid
        ? { source: 'Google Ads', channelType: 'paid' }
        : { source: 'Google Search', channelType: 'organic' };
    }
    if (src.includes('facebook') || src === 'fb' || src === 'meta') {
      return isPaid
        ? { source: 'Facebook Ads', channelType: 'paid' }
        : { source: 'Facebook', channelType: 'organic' };
    }
    if (src.includes('instagram') || src === 'ig') {
      return isPaid
        ? { source: 'Instagram Ads', channelType: 'paid' }
        : { source: 'Instagram', channelType: 'organic' };
    }
    if (src.includes('tiktok') || src === 'tt') {
      return isPaid
        ? { source: 'TikTok Ads', channelType: 'paid' }
        : { source: 'TikTok', channelType: 'organic' };
    }
    if (src === 'direct') {
      return { source: 'Direct Traffic', channelType: 'direct' };
    }
    if (med === 'referral') {
      return { source: 'Referral Websites', channelType: 'referral' };
    }
    return { source: 'Other Sources', channelType: isPaid ? 'paid' : 'other' };
  }

  if (ref) {
    if (ref.includes('google.')) {
      return { source: 'Google Search', channelType: 'organic' };
    }
    if (ref.includes('facebook.com') || ref.includes('fb.com') || ref.includes('m.facebook.com')) {
      return { source: 'Facebook', channelType: 'organic' };
    }
    if (ref.includes('instagram.com') || ref.includes('l.instagram.com')) {
      return { source: 'Instagram', channelType: 'organic' };
    }
    if (ref.includes('tiktok.com')) {
      return { source: 'TikTok', channelType: 'organic' };
    }
    if (ref.includes('localhost') || ref.includes('127.0.0.1') || ref.includes('brelvano')) {
      return { source: 'Direct Traffic', channelType: 'direct' };
    }
    return { source: 'Referral Websites', channelType: 'referral' };
  }

  return { source: 'Direct Traffic', channelType: 'direct' };
}

export function calculateDeliveryCharge(
  district: string,
  subtotal: number,
  settings: Pick<StoreSettings, 'insideDhakaCharge' | 'outsideDhakaCharge' | 'freeShippingThreshold'>,
): { charge: number; zone: 'Inside Dhaka' | 'Outside Dhaka'; freeShippingApplied: boolean } {
  const isDhaka = district.trim().toLowerCase() === 'dhaka';
  const zone: 'Inside Dhaka' | 'Outside Dhaka' = isDhaka ? 'Inside Dhaka' : 'Outside Dhaka';
  if (settings.freeShippingThreshold > 0 && subtotal >= settings.freeShippingThreshold) {
    return { charge: 0, zone, freeShippingApplied: true };
  }
  return {
    charge: isDhaka ? settings.insideDhakaCharge : settings.outsideDhakaCharge,
    zone,
    freeShippingApplied: false,
  };
}

export function applyCouponDiscount(
  subtotal: number,
  coupon: Coupon | null | undefined,
  nowIso: string = new Date().toISOString(),
  customerUsageCount?: number,
): { valid: boolean; discount: number; reason?: string } {
  if (!coupon) {
    return { valid: false, discount: 0, reason: 'Coupon code not found.' };
  }
  if (!coupon.active) {
    return { valid: false, discount: 0, reason: 'This coupon is no longer active.' };
  }
  if (new Date(coupon.expiresAt).getTime() < new Date(nowIso).getTime()) {
    return { valid: false, discount: 0, reason: 'This coupon has expired.' };
  }
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discount: 0, reason: 'Coupon usage limit has been reached.' };
  }
  if (
    coupon.perCustomerLimit &&
    coupon.perCustomerLimit > 0 &&
    typeof customerUsageCount === 'number' &&
    customerUsageCount >= coupon.perCustomerLimit
  ) {
    return {
      valid: false,
      discount: 0,
      reason: `Coupon limit of ${coupon.perCustomerLimit} use(s) per customer has been reached.`,
    };
  }
  if (subtotal < coupon.minOrderAmount) {
    return {
      valid: false,
      discount: 0,
      reason: `Minimum order of ৳${coupon.minOrderAmount.toLocaleString()} required.`,
    };
  }
  let discount =
    coupon.type === 'percentage'
      ? Math.round((subtotal * coupon.value) / 100)
      : Math.round(coupon.value);
  if (coupon.maxDiscount && coupon.maxDiscount > 0) {
    discount = Math.min(discount, coupon.maxDiscount);
  }
  discount = Math.min(discount, subtotal);
  return { valid: true, discount };
}

export interface DateWindow {
  fromMs: number;
  toMs: number;
  prevFromMs: number;
  prevToMs: number;
}

export function resolveDateWindow(
  period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom',
  nowMs: number = Date.now(),
  customFrom?: string,
  customTo?: string,
): DateWindow {
  const dayMs = 86_400_000;
  if (period === 'custom' && customFrom && customTo) {
    const f = new Date(customFrom).getTime();
    const t = new Date(customTo).getTime() + dayMs - 1;
    if (Number.isFinite(f) && Number.isFinite(t) && t >= f) {
      const span = Math.max(dayMs, t - f);
      return { fromMs: f, toMs: t, prevFromMs: f - span, prevToMs: f - 1 };
    }
  }
  const spanDays =
    period === 'daily' ? 1 : period === 'weekly' ? 7 : period === 'monthly' ? 30 : 365;
  const spanMs = spanDays * dayMs;
  const toMs = nowMs;
  const fromMs = toMs - spanMs;
  return {
    fromMs,
    toMs,
    prevFromMs: fromMs - spanMs,
    prevToMs: fromMs - 1,
  };
}

function pctDelta(current: number, previous: number): number {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export interface OverviewMetrics {
  totalRevenue: number;
  totalOrders: number;
  totalCustomers: number;
  totalVisitors: number;
  uniqueVisitors: number;
  productViews: number;
  wishlistActivities: number;
  addToCartEvents: number;
  checkoutInitiations: number;
  completedPurchases: number;
  cancelledOrders: number;
  pendingOrders: number;
  conversionRate: number;
  averageOrderValue: number;
  deltas: {
    revenue: number;
    orders: number;
    visitors: number;
    conversionRate: number;
    aov: number;
  };
  timeline: Array<{ label: string; revenue: number; orders: number; visitors: number }>;
  statusBreakdown: Array<{ status: string; count: number }>;
}

export function computeOverviewMetrics(
  trafficEvents: TrafficEvent[],
  analyticsEvents: AnalyticsEvent[],
  orders: Order[],
  totalCustomersCount: number,
  window: DateWindow,
): OverviewMetrics {
  const inWindow = (iso: string) => {
    const ms = new Date(iso).getTime();
    return ms >= window.fromMs && ms <= window.toMs;
  };
  const inPrev = (iso: string) => {
    const ms = new Date(iso).getTime();
    return ms >= window.prevFromMs && ms <= window.prevToMs;
  };

  const currTraffic = trafficEvents.filter((e) => inWindow(e.timestamp));
  const prevTraffic = trafficEvents.filter((e) => inPrev(e.timestamp));

  const currEvents = analyticsEvents.filter((e) => inWindow(e.timestamp));
  const currOrders = orders.filter((o) => inWindow(o.createdAt));
  const prevOrders = orders.filter((o) => inPrev(o.createdAt));

  const validCurrOrders = currOrders.filter(
    (o) => o.status !== 'Cancelled' && o.status !== 'Refunded' && o.status !== 'Returned',
  );
  const validPrevOrders = prevOrders.filter(
    (o) => o.status !== 'Cancelled' && o.status !== 'Refunded' && o.status !== 'Returned',
  );

  const totalRevenue = validCurrOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const prevRevenue = validPrevOrders.reduce((sum, o) => sum + o.totalAmount, 0);

  const totalVisitors = currTraffic.length;
  const uniqueVisitors = new Set(currTraffic.map((t) => t.visitorId)).size;
  const prevUniqueVisitors = new Set(prevTraffic.map((t) => t.visitorId)).size;

  const productViews = currEvents.filter((e) => e.type === 'product_view').length;
  const wishlistActivities = currEvents.filter((e) => e.type === 'wishlist_add').length;
  const addToCartEvents = currEvents.filter((e) => e.type === 'add_to_cart').length;
  const checkoutInitiations = currEvents.filter((e) => e.type === 'checkout_start').length;

  const completedPurchases = validCurrOrders.length;
  const cancelledOrders = currOrders.filter((o) => o.status === 'Cancelled').length;
  const pendingOrders = currOrders.filter(
    (o) => o.status === 'New' || o.status === 'Pending',
  ).length;

  const conversionRate =
    uniqueVisitors > 0 ? Math.round((completedPurchases / uniqueVisitors) * 10000) / 100 : 0;
  const prevConversionRate =
    prevUniqueVisitors > 0
      ? Math.round((validPrevOrders.length / prevUniqueVisitors) * 10000) / 100
      : 0;

  const averageOrderValue =
    completedPurchases > 0 ? Math.round(totalRevenue / completedPurchases) : 0;
  const prevAov =
    validPrevOrders.length > 0 ? Math.round(prevRevenue / validPrevOrders.length) : 0;

  // Build 7 buckets across the selected date window
  const bucketCount = 7;
  const span = Math.max(1, window.toMs - window.fromMs);
  const bucketSpan = span / bucketCount;
  const timeline = Array.from({ length: bucketCount }, (_, i) => {
    const bStart = window.fromMs + i * bucketSpan;
    const bEnd = i === bucketCount - 1 ? window.toMs + 1 : window.fromMs + (i + 1) * bucketSpan;
    const bDate = new Date(bStart);
    const label = `${bDate.toLocaleString('en-US', { month: 'short' })} ${bDate.getDate()}`;
    const bOrders = validCurrOrders.filter((o) => {
      const ms = new Date(o.createdAt).getTime();
      return ms >= bStart && ms < bEnd;
    });
    const bVisits = currTraffic.filter((t) => {
      const ms = new Date(t.timestamp).getTime();
      return ms >= bStart && ms < bEnd;
    });
    return {
      label,
      revenue: bOrders.reduce((s, o) => s + o.totalAmount, 0),
      orders: bOrders.length,
      visitors: bVisits.length,
    };
  });

  const statusMap = new Map<string, number>();
  for (const o of currOrders) {
    statusMap.set(o.status, (statusMap.get(o.status) || 0) + 1);
  }
  const statusBreakdown = Array.from(statusMap.entries()).map(([status, count]) => ({
    status,
    count,
  }));

  return {
    totalRevenue,
    totalOrders: currOrders.length,
    totalCustomers: totalCustomersCount,
    totalVisitors,
    uniqueVisitors,
    productViews,
    wishlistActivities,
    addToCartEvents,
    checkoutInitiations,
    completedPurchases,
    cancelledOrders,
    pendingOrders,
    conversionRate,
    averageOrderValue,
    deltas: {
      revenue: pctDelta(totalRevenue, prevRevenue),
      orders: pctDelta(currOrders.length, prevOrders.length),
      visitors: pctDelta(totalVisitors, prevTraffic.length),
      conversionRate: pctDelta(conversionRate, prevConversionRate),
      aov: pctDelta(averageOrderValue, prevAov),
    },
    timeline,
    statusBreakdown,
  };
}

export interface TrafficSourceRow {
  source: TrafficPlatform;
  channelType: TrafficChannelType;
  totalVisitors: number;
  uniqueVisitors: number;
  productViews: number;
  wishlistActions: number;
  addToCartActions: number;
  checkoutInitiations: number;
  completedOrders: number;
  revenue: number;
  conversionRate: number;
}

export function computeTrafficAnalytics(
  trafficEvents: TrafficEvent[],
  analyticsEvents: AnalyticsEvent[],
  orders: Order[],
  attributionMode: 'first_touch' | 'last_touch' = 'last_touch',
): {
  sources: TrafficSourceRow[];
  organicSummary: { visitors: number; orders: number; revenue: number };
  paidSummary: { visitors: number; orders: number; revenue: number };
  campaigns: Array<{ campaign: string; visitors: number; orders: number; revenue: number }>;
  landingPages: Array<{ page: string; visitors: number; uniqueVisitors: number }>;
} {
  const channelTypeForPlatform = (platform: TrafficPlatform): TrafficChannelType => {
    if (platform.includes('Ads')) return 'paid';
    if (platform === 'Direct Traffic') return 'direct';
    if (platform === 'Referral Websites') return 'referral';
    if (platform === 'Other Sources') return 'other';
    return 'organic';
  };

  const rows: TrafficSourceRow[] = ALL_TRAFFIC_PLATFORMS.map((platform) => {
    const platTraffic = trafficEvents.filter((t) => t.source === platform);
    const uniqueSet = new Set(platTraffic.map((t) => t.visitorId));
    const platEvents = analyticsEvents.filter((e) =>
      attributionMode === 'first_touch'
        ? e.firstTouchSource === platform
        : e.lastTouchSource === platform,
    );
    const platOrders = orders.filter(
      (o) =>
        o.status !== 'Cancelled' &&
        o.status !== 'Refunded' &&
        o.status !== 'Returned' &&
        (attributionMode === 'first_touch'
          ? o.firstTouchSource === platform
          : o.lastTouchSource === platform),
    );
    const revenue = platOrders.reduce((s, o) => s + o.totalAmount, 0);
    const uniqueCount = uniqueSet.size;
    return {
      source: platform,
      channelType: channelTypeForPlatform(platform),
      totalVisitors: platTraffic.length,
      uniqueVisitors: uniqueCount,
      productViews: platEvents.filter((e) => e.type === 'product_view').length,
      wishlistActions: platEvents.filter((e) => e.type === 'wishlist_add').length,
      addToCartActions: platEvents.filter((e) => e.type === 'add_to_cart').length,
      checkoutInitiations: platEvents.filter((e) => e.type === 'checkout_start').length,
      completedOrders: platOrders.length,
      revenue,
      conversionRate:
        uniqueCount > 0 ? Math.round((platOrders.length / uniqueCount) * 10000) / 100 : 0,
    };
  });

  const organicRows = rows.filter(
    (r) => r.channelType === 'organic' || r.channelType === 'direct' || r.channelType === 'referral',
  );
  const paidRows = rows.filter((r) => r.channelType === 'paid');

  const organicSummary = {
    visitors: organicRows.reduce((s, r) => s + r.totalVisitors, 0),
    orders: organicRows.reduce((s, r) => s + r.completedOrders, 0),
    revenue: organicRows.reduce((s, r) => s + r.revenue, 0),
  };
  const paidSummary = {
    visitors: paidRows.reduce((s, r) => s + r.totalVisitors, 0),
    orders: paidRows.reduce((s, r) => s + r.completedOrders, 0),
    revenue: paidRows.reduce((s, r) => s + r.revenue, 0),
  };

  const campMap = new Map<string, { visitors: number; orders: number; revenue: number }>();
  for (const t of trafficEvents) {
    if (t.utmCampaign) {
      const prev = campMap.get(t.utmCampaign) || { visitors: 0, orders: 0, revenue: 0 };
      prev.visitors += 1;
      campMap.set(t.utmCampaign, prev);
    }
  }
  for (const o of orders) {
    if (
      o.utmCampaign &&
      o.status !== 'Cancelled' &&
      o.status !== 'Refunded' &&
      o.status !== 'Returned'
    ) {
      const prev = campMap.get(o.utmCampaign) || { visitors: 0, orders: 0, revenue: 0 };
      prev.orders += 1;
      prev.revenue += o.totalAmount;
      campMap.set(o.utmCampaign, prev);
    }
  }
  const campaigns = Array.from(campMap.entries())
    .map(([campaign, v]) => ({ campaign, ...v }))
    .sort((a, b) => b.revenue - a.revenue || b.visitors - a.visitors);

  const pageMap = new Map<string, Set<string>>();
  const pageCount = new Map<string, number>();
  for (const t of trafficEvents) {
    const p = t.landingPage || '/';
    pageCount.set(p, (pageCount.get(p) || 0) + 1);
    const set = pageMap.get(p) || new Set<string>();
    set.add(t.visitorId);
    pageMap.set(p, set);
  }
  const landingPages = Array.from(pageCount.entries())
    .map(([page, visitors]) => ({
      page,
      visitors,
      uniqueVisitors: pageMap.get(page)?.size || 0,
    }))
    .sort((a, b) => b.visitors - a.visitors)
    .slice(0, 10);

  return { sources: rows, organicSummary, paidSummary, campaigns, landingPages };
}

export interface ColorSizeBreakdownRow {
  label: string;
  colorHex?: string;
  views: number;
  selections: number;
  wishlists: number;
  cartAdditions: number;
  sales: number;
  revenue: number;
  conversionRate: number;
  remainingStock: number;
}

export interface VariantMatrixRow {
  variantId: string;
  sku: string;
  color: string;
  colorHex: string;
  size: string;
  views: number;
  selections: number;
  wishlists: number;
  cartAdditions: number;
  sales: number;
  revenue: number;
  conversionRate: number;
  remainingStock: number;
}

export function computeVariantAnalytics(
  product: Product,
  analyticsEvents: AnalyticsEvent[],
  orders: Order[],
): {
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
} {
  const prodEvents = analyticsEvents.filter((e) => e.productId === product.id);
  const validOrders = orders.filter(
    (o) => o.status !== 'Cancelled' && o.status !== 'Refunded' && o.status !== 'Returned',
  );

  const colorMap = new Map<string, ColorSizeBreakdownRow>();
  const sizeMap = new Map<string, ColorSizeBreakdownRow>();
  const variantMap = new Map<string, VariantMatrixRow>();

  for (const v of product.variants) {
    if (!colorMap.has(v.color)) {
      colorMap.set(v.color, {
        label: v.color,
        colorHex: v.colorHex,
        views: 0,
        selections: 0,
        wishlists: 0,
        cartAdditions: 0,
        sales: 0,
        revenue: 0,
        conversionRate: 0,
        remainingStock: 0,
      });
    }
    colorMap.get(v.color)!.remainingStock += v.stock;

    if (!sizeMap.has(v.size)) {
      sizeMap.set(v.size, {
        label: v.size,
        views: 0,
        selections: 0,
        wishlists: 0,
        cartAdditions: 0,
        sales: 0,
        revenue: 0,
        conversionRate: 0,
        remainingStock: 0,
      });
    }
    sizeMap.get(v.size)!.remainingStock += v.stock;

    variantMap.set(v.id, {
      variantId: v.id,
      sku: v.sku,
      color: v.color,
      colorHex: v.colorHex,
      size: v.size,
      views: 0,
      selections: 0,
      wishlists: 0,
      cartAdditions: 0,
      sales: 0,
      revenue: 0,
      conversionRate: 0,
      remainingStock: v.stock,
    });
  }

  for (const e of prodEvents) {
    const colorRow = e.color ? colorMap.get(e.color) : undefined;
    const sizeRow = e.size ? sizeMap.get(e.size) : undefined;
    const varRow = e.variantId ? variantMap.get(e.variantId) : undefined;

    if (e.type === 'product_view') {
      if (colorRow) colorRow.views += 1;
      if (sizeRow) sizeRow.views += 1;
      if (varRow) varRow.views += 1;
    } else if (e.type === 'color_select') {
      if (colorRow) {
        colorRow.selections += 1;
        colorRow.views += 1;
      }
      if (varRow) varRow.selections += 1;
    } else if (e.type === 'size_select') {
      if (sizeRow) {
        sizeRow.selections += 1;
        sizeRow.views += 1;
      }
      if (varRow) varRow.selections += 1;
    } else if (e.type === 'wishlist_add') {
      if (colorRow) colorRow.wishlists += 1;
      if (sizeRow) sizeRow.wishlists += 1;
      if (varRow) varRow.wishlists += 1;
    } else if (e.type === 'add_to_cart') {
      const qty = e.quantity || 1;
      if (colorRow) colorRow.cartAdditions += qty;
      if (sizeRow) sizeRow.cartAdditions += qty;
      if (varRow) varRow.cartAdditions += qty;
    }
  }

  for (const order of validOrders) {
    for (const item of order.items) {
      if (item.productId !== product.id) continue;
      const colorRow = colorMap.get(item.color);
      const sizeRow = sizeMap.get(item.size);
      const varRow = variantMap.get(item.variantId);
      if (colorRow) {
        colorRow.sales += item.quantity;
        colorRow.revenue += item.lineTotal;
      }
      if (sizeRow) {
        sizeRow.sales += item.quantity;
        sizeRow.revenue += item.lineTotal;
      }
      if (varRow) {
        varRow.sales += item.quantity;
        varRow.revenue += item.lineTotal;
      }
    }
  }

  const finalize = <T extends { views: number; selections: number; sales: number; conversionRate: number }>(
    list: T[],
  ) =>
    list.map((r) => {
      const denom = Math.max(r.views, r.selections, r.sales);
      return {
        ...r,
        conversionRate: denom > 0 ? Math.round((r.sales / denom) * 10000) / 100 : 0,
      };
    });

  const byColor = finalize(Array.from(colorMap.values())).sort((a, b) => b.sales - a.sales || b.views - a.views);
  const bySize = finalize(Array.from(sizeMap.values())).sort((a, b) => b.sales - a.sales || b.selections - a.selections);
  const byVariant = finalize(Array.from(variantMap.values())).sort((a, b) => b.sales - a.sales || b.cartAdditions - a.cartAdditions);

  const pickTop = <T,>(arr: T[], score: (x: T) => number, format: (x: T) => string): string => {
    if (arr.length === 0) return '—';
    const sorted = [...arr].sort((a, b) => score(b) - score(a));
    return score(sorted[0]) > 0 ? format(sorted[0]) : 'No events yet';
  };

  return {
    byColor,
    bySize,
    byVariant,
    leaders: {
      mostViewedColor: pickTop(byColor, (r) => r.views, (r) => `${r.label} (${r.views})`),
      mostSelectedColor: pickTop(byColor, (r) => r.selections, (r) => `${r.label} (${r.selections})`),
      mostWishlistedColor: pickTop(byColor, (r) => r.wishlists, (r) => `${r.label} (${r.wishlists})`),
      mostViewedSize: pickTop(bySize, (r) => r.views, (r) => `${r.label} (${r.views})`),
      mostSelectedSize: pickTop(bySize, (r) => r.selections, (r) => `${r.label} (${r.selections})`),
      mostWishlistedSize: pickTop(bySize, (r) => r.wishlists, (r) => `${r.label} (${r.wishlists})`),
      mostAddedVariant: pickTop(byVariant, (r) => r.cartAdditions, (r) => `${r.color} / ${r.size} (${r.cartAdditions})`),
      mostPurchasedVariant: pickTop(byVariant, (r) => r.sales, (r) => `${r.color} / ${r.size} (${r.sales})`),
      topConversionVariant: pickTop(byVariant, (r) => r.conversionRate, (r) => `${r.color} / ${r.size} (${r.conversionRate}%)`),
    },
  };
}

export interface ProductBehaviorRow {
  productId: string;
  productName: string;
  categoryId: string;
  views: number;
  repeatViews: number;
  wishlists: number;
  addToCart: number;
  removeFromCart: number;
  purchases: number;
  revenue: number;
  abandonmentRate: number;
  conversionRate: number;
}

export function computeCustomerBehavior(
  products: Product[],
  categories: Category[],
  analyticsEvents: AnalyticsEvent[],
  orders: Order[],
): {
  products: ProductBehaviorRow[];
  mostViewed: ProductBehaviorRow[];
  mostWishlisted: ProductBehaviorRow[];
  mostAddedToCart: ProductBehaviorRow[];
  mostPurchased: ProductBehaviorRow[];
  mostAbandoned: ProductBehaviorRow[];
  highViewsLowSales: ProductBehaviorRow[];
  categoryAttention: Array<{ categoryId: string; categoryName: string; views: number; wishlists: number; orders: number; revenue: number }>;
} {
  const validOrders = orders.filter(
    (o) => o.status !== 'Cancelled' && o.status !== 'Refunded' && o.status !== 'Returned',
  );

  const rows: ProductBehaviorRow[] = products.map((p) => {
    const evs = analyticsEvents.filter((e) => e.productId === p.id);
    const viewEvs = evs.filter((e) => e.type === 'product_view');
    const uniqueViewers = new Set(viewEvs.map((e) => e.visitorId)).size;
    const views = viewEvs.length;
    const repeatViews = Math.max(0, views - uniqueViewers);
    const wishlists = evs.filter((e) => e.type === 'wishlist_add').length;
    const addToCart = evs
      .filter((e) => e.type === 'add_to_cart')
      .reduce((s, e) => s + (e.quantity || 1), 0);
    const removeFromCart = evs
      .filter((e) => e.type === 'remove_from_cart')
      .reduce((s, e) => s + (e.quantity || 1), 0);

    let purchases = 0;
    let revenue = 0;
    for (const o of validOrders) {
      for (const item of o.items) {
        if (item.productId === p.id) {
          purchases += item.quantity;
          revenue += item.lineTotal;
        }
      }
    }

    const abandonmentRate =
      addToCart > 0 ? Math.max(0, Math.round(((addToCart - purchases) / addToCart) * 1000) / 10) : 0;
    const conversionRate =
      views > 0 ? Math.round((purchases / views) * 10000) / 100 : 0;

    return {
      productId: p.id,
      productName: p.name,
      categoryId: p.categoryId,
      views,
      repeatViews,
      wishlists,
      addToCart,
      removeFromCart,
      purchases,
      revenue,
      abandonmentRate,
      conversionRate,
    };
  });

  const catMap = new Map<
    string,
    { categoryId: string; categoryName: string; views: number; wishlists: number; orders: number; revenue: number }
  >();
  for (const c of categories) {
    catMap.set(c.id, { categoryId: c.id, categoryName: c.name, views: 0, wishlists: 0, orders: 0, revenue: 0 });
  }
  for (const r of rows) {
    const c = catMap.get(r.categoryId);
    if (c) {
      c.views += r.views;
      c.wishlists += r.wishlists;
      c.orders += r.purchases;
      c.revenue += r.revenue;
    }
  }

  return {
    products: rows,
    mostViewed: [...rows].sort((a, b) => b.views - a.views).slice(0, 6),
    mostWishlisted: [...rows].sort((a, b) => b.wishlists - a.wishlists).slice(0, 6),
    mostAddedToCart: [...rows].sort((a, b) => b.addToCart - a.addToCart).slice(0, 6),
    mostPurchased: [...rows].sort((a, b) => b.purchases - a.purchases).slice(0, 6),
    mostAbandoned: [...rows]
      .filter((r) => r.addToCart > 0)
      .sort((a, b) => b.abandonmentRate - a.abandonmentRate)
      .slice(0, 6),
    highViewsLowSales: [...rows]
      .filter((r) => r.views >= 3)
      .sort((a, b) => a.conversionRate - b.conversionRate || b.views - a.views)
      .slice(0, 6),
    categoryAttention: Array.from(catMap.values()).sort((a, b) => b.views - a.views),
  };
}

const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  'Super Admin': [
    'analytics:read',
    'products:write',
    'combos:write',
    'categories:write',
    'orders:read',
    'orders:write',
    'payments:verify',
    'inventory:write',
    'wholesalers:read',
    'wholesalers:write',
    'customers:read',
    'customers:write',
    'marketing:write',
    'reviews:read',
    'reviews:write',
    'reports:export',
    'settings:write',
    'team:write',
  ],
  Admin: [
    'analytics:read',
    'products:write',
    'combos:write',
    'categories:write',
    'orders:read',
    'orders:write',
    'payments:verify',
    'inventory:write',
    'wholesalers:read',
    'wholesalers:write',
    'customers:read',
    'customers:write',
    'marketing:write',
    'reviews:read',
    'reviews:write',
    'reports:export',
    'settings:write',
  ],
  'Product Manager': [
    'analytics:read',
    'products:write',
    'combos:write',
    'categories:write',
    'inventory:write',
    'wholesalers:read',
    'wholesalers:write',
  ],
  'Order Manager': [
    'analytics:read',
    'orders:read',
    'orders:write',
    'payments:verify',
    'inventory:write',
    'wholesalers:read',
    'reports:export',
  ],
  'Marketing Manager': ['analytics:read', 'combos:write', 'marketing:write', 'reports:export'],
  'Customer Support': [
    'orders:read',
    'orders:write',
    'customers:read',
    'customers:write',
    'reviews:read',
    'reviews:write',
  ],
};

export function hasPermission(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function getRolePermissions(role: AdminRole): AdminPermission[] {
  return ROLE_PERMISSIONS[role] || [];
}

function escapeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCsvReport<T extends Record<string, unknown>>(
  rows: T[],
  columns: Array<{ key: keyof T; header: string }>,
): string {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row[c.key])).join(','),
  );
  return [headerLine, ...dataLines].join('\r\n');
}

function escapeXml(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateExcelXmlReport<T extends Record<string, unknown>>(
  sheetName: string,
  rows: T[],
  columns: Array<{ key: keyof T; header: string }>,
): string {
  const safeSheet = escapeXml(sheetName.slice(0, 31));
  const headerXml = columns
    .map((c) => `<Cell><Data ss:Type="String">${escapeXml(c.header)}</Data></Cell>`)
    .join('');
  const rowsXml = rows
    .map((row) => {
      const cells = columns
        .map((c) => {
          const val = row[c.key];
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<Cell><Data ss:Type="Number">${val}</Data></Cell>`;
          }
          return `<Cell><Data ss:Type="String">${escapeXml(val)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${safeSheet}">
    <Table>
      <Row>${headerXml}</Row>
      ${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`;
}

export function sanitizeImageUrl(url: string): string {
  const raw = url || '';
  if (/[\u0000-\u001F\u007F]/.test(raw)) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export const WOMENS_CATEGORY_ID = 'cat-womens';

export const WOMENS_SUBCATEGORIES = [
  "Women's Clothing",
  'Saree',
  'Three Piece',
  'Kurti & Tunics',
  'Tops & T-Shirts',
  'Dresses & Gowns',
  'Jeans & Pants',
  'Leggings',
  'Hijab & Scarves',
  "Women's Shoes",
  'Handbags',
  "Women's Watches",
  'Jewelry',
  'Cosmetics & Beauty',
  'Skincare',
  "Women's Accessories",
] as const;

export const CLOTHING_STANDARD_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;

export function calculateDiscountPercentage(regularPrice: number, discountedPrice: number): number {
  if (!Number.isFinite(regularPrice) || regularPrice <= 0) return 0;
  if (!Number.isFinite(discountedPrice) || discountedPrice >= regularPrice || discountedPrice < 0) return 0;
  return Math.round(((regularPrice - discountedPrice) / regularPrice) * 100);
}

export interface CatalogFilterCriteria {
  categorySlug?: string;
  subcategory?: string;
  search?: string;
  maxPrice?: number;
  color?: string;
  size?: string;
  brand?: string;
  minRating?: number;
  sort?: 'featured' | 'newest' | 'price-asc' | 'price-desc' | 'rating';
}

export function resolveCategoryBySlug(
  categories: Category[],
  slug?: string,
): Category | undefined {
  if (!slug || slug === 'all') return undefined;
  const normalized = slug.trim().toLowerCase();
  if (normalized === 'womens' || normalized === "women's") {
    return categories.find((c) => c.id === WOMENS_CATEGORY_ID || c.slug === 'womens-fashion' || c.slug === 'womens');
  }
  return categories.find((c) => c.slug.toLowerCase() === normalized || c.id === slug);
}

export function filterCatalogProducts(
  products: Product[],
  categories: Category[],
  criteria: CatalogFilterCriteria,
): Product[] {
  let list = products.filter((p) => (p.status || 'Active') === 'Active');

  const activeCat = resolveCategoryBySlug(categories, criteria.categorySlug);
  if (activeCat) {
    list = list.filter((p) => p.categoryId === activeCat.id);
  }

  if (criteria.subcategory && criteria.subcategory !== 'all') {
    const subLower = criteria.subcategory.trim().toLowerCase();
    list = list.filter((p) => p.subcategory.trim().toLowerCase() === subLower);
  }

  if (criteria.search?.trim()) {
    const q = criteria.search.trim().toLowerCase();
    list = list.filter((p) => {
      const catName = categories.find((c) => c.id === p.categoryId)?.name.toLowerCase() || '';
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.subcategory.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.brand || 'Brelvano').toLowerCase().includes(q) ||
        catName.includes(q)
      );
    });
  }

  if (criteria.color && criteria.color !== 'all') {
    list = list.filter((p) => p.variants.some((v) => v.color === criteria.color));
  }

  if (criteria.size && criteria.size !== 'all') {
    list = list.filter((p) => p.variants.some((v) => v.size === criteria.size && v.stock > 0));
  }

  if (criteria.brand && criteria.brand !== 'all') {
    const brandLower = criteria.brand.trim().toLowerCase();
    list = list.filter((p) => (p.brand || 'Brelvano').trim().toLowerCase() === brandLower);
  }

  if (typeof criteria.minRating === 'number' && criteria.minRating > 0) {
    list = list.filter((p) => p.ratingAverage >= criteria.minRating!);
  }

  if (typeof criteria.maxPrice === 'number' && Number.isFinite(criteria.maxPrice)) {
    list = list.filter((p) => p.discountedPrice <= criteria.maxPrice!);
  }

  switch (criteria.sort) {
    case 'price-asc':
      return [...list].sort((a, b) => a.discountedPrice - b.discountedPrice);
    case 'price-desc':
      return [...list].sort((a, b) => b.discountedPrice - a.discountedPrice);
    case 'newest':
      return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'rating':
      return [...list].sort((a, b) => b.ratingAverage - a.ratingAverage);
    default:
      return [...list].sort((a, b) => Number(b.featured) - Number(a.featured));
  }
}

export function formatBDT(amount: number): string {
  return `৳${Math.round(amount).toLocaleString('en-US')}`;
}

export function sanitizeSafeActionUrl(rawUrl: string): string {
  const raw = rawUrl || '';
  if (/[\u0000-\u001F\u007F]/.test(raw)) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim();
  return /^#[0-9A-Fa-f]{6}$/.test(clean) || /^#[0-9A-Fa-f]{3}$/.test(clean) ? clean : fallback;
}

export function isWithinScheduleWindow(
  startsAt?: string | null,
  endsAt?: string | null,
  nowMs = Date.now(),
): boolean {
  if (startsAt) {
    const s = new Date(startsAt).getTime();
    if (Number.isFinite(s) && nowMs < s) return false;
  }
  if (endsAt) {
    const e = new Date(endsAt).getTime();
    if (Number.isFinite(e) && nowMs > e) return false;
  }
  return true;
}

export function buildDefaultAnnouncement(settings: StoreSettings): AnnouncementBanner {
  return {
    id: 'ann-v1',
    version: 1,
    enabled: Boolean(settings.announcementBar?.trim()),
    text:
      settings.announcementBar ||
      `Nationwide courier delivery across Bangladesh · Inside Dhaka ৳${settings.insideDhakaCharge} · Outside Dhaka ৳${settings.outsideDhakaCharge}`,
    promoMessage: '',
    promoCode: 'BRELVANO10',
    insideDhakaCharge: settings.insideDhakaCharge,
    outsideDhakaCharge: settings.outsideDhakaCharge,
    freeShippingThreshold: settings.freeShippingThreshold,
    backgroundColor: '#141414',
    textColor: '#C5A059',
    startsAt: null,
    endsAt: null,
    status: 'published',
    publishedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function resolveActiveAnnouncement(
  settings: StoreSettings,
  nowMs = Date.now(),
): AnnouncementBanner | null {
  const cfg = settings.announcementConfig || buildDefaultAnnouncement(settings);
  if (!cfg.enabled || cfg.status !== 'published') return null;
  if (!cfg.text?.trim()) return null;
  if (!isWithinScheduleWindow(cfg.startsAt, cfg.endsAt, nowMs)) return null;
  return cfg;
}

export function resolveActivePopup(
  popups: PopupCampaign[],
  globalEnabled = true,
  nowMs = Date.now(),
): PopupCampaign | null {
  if (!globalEnabled) return null;
  const eligible = popups
    .filter(
      (p) =>
        p.status === 'published' &&
        Boolean(p.title?.trim()) &&
        isWithinScheduleWindow(p.startsAt, p.endsAt, nowMs),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return eligible[0] || null;
}
