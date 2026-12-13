import { classifyTrafficSource } from '../shared/commerce';
import type {
  AnalyticsEventType,
  PublicAdminUser,
  PublicCustomer,
  TrafficPlatform,
} from '../shared/types';

// Strictly in-memory tokens (never stored in localStorage or sessionStorage)
let customerToken: string | null = null;
let adminToken: string | null = null;

export function setCustomerToken(token: string | null) {
  customerToken = token;
}

export function getCustomerToken(): string | null {
  return customerToken;
}

export function setAdminToken(token: string | null) {
  adminToken = token;
}

export function getAdminToken(): string | null {
  return adminToken;
}

// Privacy-respecting anonymous session/visitor identifiers (no PII)
function getOrCreateAnonId(key: string): string {
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const id = `${key}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    window.sessionStorage.setItem(key, id);
    return id;
  } catch {
    return `${key}-${Date.now().toString(36)}`;
  }
}

export interface AttributionContext {
  sessionId: string;
  visitorId: string;
  firstTouchSource: TrafficPlatform;
  lastTouchSource: TrafficPlatform;
  utmCampaign?: string;
}

let cachedAttribution: AttributionContext | null = null;

export function initAttributionFromUrl(): AttributionContext {
  const sessionId = getOrCreateAnonId('brv_sid');
  const visitorId = getOrCreateAnonId('brv_vid');
  const params = new URLSearchParams(window.location.search);
  const utmSource = params.get('utm_source') || '';
  const utmMedium = params.get('utm_medium') || '';
  const utmCampaign = params.get('utm_campaign') || '';
  const referrer = document.referrer || '';
  const classified = classifyTrafficSource(utmSource, utmMedium, referrer);

  let firstTouch: TrafficPlatform = classified.source;
  let lastTouch: TrafficPlatform = classified.source;
  let campaign = utmCampaign || undefined;

  try {
    const storedFirst = window.sessionStorage.getItem('brv_first_touch') as TrafficPlatform | null;
    if (storedFirst) {
      firstTouch = storedFirst;
    } else {
      window.sessionStorage.setItem('brv_first_touch', classified.source);
    }

    if (utmSource || referrer) {
      window.sessionStorage.setItem('brv_last_touch', classified.source);
      lastTouch = classified.source;
    } else {
      const storedLast = window.sessionStorage.getItem('brv_last_touch') as TrafficPlatform | null;
      if (storedLast) lastTouch = storedLast;
    }

    if (utmCampaign) {
      window.sessionStorage.setItem('brv_utm_campaign', utmCampaign);
    } else {
      campaign = window.sessionStorage.getItem('brv_utm_campaign') || undefined;
    }
  } catch {
    // fallback to in-memory
  }

  cachedAttribution = {
    sessionId,
    visitorId,
    firstTouchSource: firstTouch,
    lastTouchSource: lastTouch,
    utmCampaign: campaign,
  };
  return cachedAttribution;
}

export function getAttribution(): AttributionContext {
  return cachedAttribution || initAttributionFromUrl();
}

export function resolveApiUrl(pathOrUrl: string): string {
  const cleanPath = String(pathOrUrl || '').trim();
  if (/^https?:\/\//i.test(cleanPath)) return cleanPath;
  const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  const dedupedPath = normalizedPath.replace(/^\/api\/api(\/|$)/, '/api$1');
  const envBase = String(import.meta.env.VITE_API_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
  if (envBase && /^https?:\/\//i.test(envBase) && !/localhost|127\.0\.0\.1/i.test(envBase)) {
    return `${envBase}${dedupedPath}`;
  }
  return dedupedPath;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit & { auth?: 'customer' | 'admin' | 'none'; timeoutMs?: number } = {},
): Promise<T> {
  const { auth = 'none', headers, timeoutMs = 15000, signal, ...rest } = options;
  const finalHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'BrelvanoSPA',
    ...(headers as Record<string, string>),
  };
  if (auth === 'customer' && customerToken) {
    finalHeaders.Authorization = `Bearer ${customerToken}`;
  } else if (auth === 'admin' && adminToken) {
    finalHeaders.Authorization = `Bearer ${adminToken}`;
  }

  const controller = new AbortController();
  const timeoutId =
    timeoutMs > 0
      ? window.setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs)
      : null;

  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }

  try {
    const res = await fetch(resolveApiUrl(url), {
      credentials: 'include',
      cache: 'no-store',
      ...rest,
      signal: controller.signal,
      headers: finalHeaders,
    });
    const contentType = res.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      const msg =
        typeof payload === 'object' && payload && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : `Request failed (${res.status})`;
      throw new ApiError(msg, res.status);
    }
    return payload as T;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Store server connection timed out. Please retry.');
    }
    throw err;
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  }
}

function isEssentialOnlyConsent(): boolean {
  try {
    return window.localStorage.getItem('brv_consent') === 'essential';
  } catch {
    return false;
  }
}

export async function recordVisit(landingPage: string): Promise<void> {
  const attr = initAttributionFromUrl();
  if (isEssentialOnlyConsent()) return;
  const params = new URLSearchParams(window.location.search);
  try {
    await fetch('/api/track/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: attr.sessionId,
        visitorId: attr.visitorId,
        utmSource: params.get('utm_source') || undefined,
        utmMedium: params.get('utm_medium') || undefined,
        utmCampaign: params.get('utm_campaign') || undefined,
        referrer: document.referrer || undefined,
        landingPage,
      }),
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function recordEvent(payload: {
  type: AnalyticsEventType;
  productId?: string;
  categoryId?: string;
  variantId?: string;
  color?: string;
  size?: string;
  quantity?: number;
  value?: number;
  cartItems?: Array<{
    productId: string;
    productName: string;
    variantId: string;
    color: string;
    size: string;
    quantity: number;
    unitPrice: number;
  }>;
}): Promise<void> {
  if (isEssentialOnlyConsent()) return;
  const attr = getAttribution();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (customerToken) headers.Authorization = `Bearer ${customerToken}`;

  try {
    await fetch('/api/track/event', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...payload,
        sessionId: attr.sessionId,
        visitorId: attr.visitorId,
        firstTouchSource: attr.firstTouchSource,
        lastTouchSource: attr.lastTouchSource,
        utmCampaign: attr.utmCampaign,
      }),
    });
  } catch {
    // Non-blocking telemetry
  }
}

export function updateSeoMeta(params: {
  title: string;
  description: string;
  canonicalPath?: string;
  image?: string;
  ogType?: 'website' | 'product';
  noIndex?: boolean;
  googleSiteVerification?: string;
  jsonLd?: Record<string, unknown> | null;
}) {
  document.title = params.title;
  const setMeta = (selector: string, attr: string, content: string) => {
    let el = document.querySelector(selector);
    if (!el) {
      el = document.createElement('meta');
      if (selector.includes('property=')) {
        el.setAttribute('property', selector.match(/property="([^"]+)"/)?.[1] || '');
      } else {
        el.setAttribute('name', selector.match(/name="([^"]+)"/)?.[1] || '');
      }
      document.head.appendChild(el);
    }
    el.setAttribute(attr, content);
  };

  const canonicalUrl = `${window.location.origin}${params.canonicalPath || window.location.pathname}`;
  const rawImg = (params.image || '/assets/aistudio/hero-banner.png').trim();
  const absoluteImg = /^https?:\/\//i.test(rawImg)
    ? rawImg
    : `${window.location.origin}${rawImg.startsWith('/') ? rawImg : `/${rawImg}`}`;

  setMeta('meta[name="description"]', 'content', params.description);
  setMeta('meta[name="robots"]', 'content', params.noIndex ? 'noindex, nofollow' : 'index, follow');
  setMeta('meta[property="og:type"]', 'content', params.ogType || 'website');
  setMeta('meta[property="og:url"]', 'content', canonicalUrl);
  setMeta('meta[property="og:title"]', 'content', params.title);
  setMeta('meta[property="og:description"]', 'content', params.description);
  setMeta('meta[property="og:image"]', 'content', absoluteImg);
  setMeta('meta[name="twitter:title"]', 'content', params.title);
  setMeta('meta[name="twitter:description"]', 'content', params.description);
  setMeta('meta[name="twitter:image"]', 'content', absoluteImg);

  if (params.googleSiteVerification && params.googleSiteVerification.trim()) {
    setMeta('meta[name="google-site-verification"]', 'content', params.googleSiteVerification.trim());
  }

  let link = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', canonicalUrl);

  const existingScript = document.getElementById('brelvano-dynamic-jsonld');
  if (existingScript) existingScript.remove();
  if (params.jsonLd) {
    const script = document.createElement('script');
    script.id = 'brelvano-dynamic-jsonld';
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(params.jsonLd).replace(/</g, '\\u003c');
    document.head.appendChild(script);
  }
}

export async function downloadAdminReport(type: string, format: 'csv' | 'excel'): Promise<void> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'BrelvanoSPA',
  };
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  const res = await fetch(`/api/admin/reports/export?type=${encodeURIComponent(type)}&format=${format}`, {
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    throw new Error('Failed to generate report.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `brelvano-${type}-${new Date().toISOString().slice(0, 10)}.${format === 'excel' ? 'xls' : 'csv'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function uploadAdminImage(
  file: File,
  options?: {
    folder?: 'products' | 'categories' | 'banners';
    onProgress?: (percent: number) => void;
  },
): Promise<string> {
  const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  if (!allowedMimes.has(file.type)) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image file must be smaller than 5 MB.');
  }

  options?.onProgress?.(25);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
  options?.onProgress?.(65);
  const res = await apiFetch<{ url: string }>('/api/admin/uploads', {
    method: 'POST',
    auth: 'admin',
    body: JSON.stringify({ dataUrl, folder: options?.folder }),
  });
  options?.onProgress?.(100);
  return res.url;
}

export type { PublicAdminUser, PublicCustomer };


