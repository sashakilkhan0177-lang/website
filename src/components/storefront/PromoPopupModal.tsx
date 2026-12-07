import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, Sparkles, X } from 'lucide-react';
import { isWithinScheduleWindow, sanitizeSafeActionUrl } from '../../shared/commerce';
import type { PopupCampaign } from '../../shared/types';
import { SafeImage } from '../SafeImage';

const SESSION_POPUP_KEY = 'brv_popup_session_seen';
const VISITOR_POPUP_KEY = 'brv_popup_history';
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

interface PromoPopupModalProps {
  popup: PopupCampaign | null;
  globalEnabled: boolean;
  currentPath: string;
  cartOpen: boolean;
  onNavigate: (path: string) => void;
}

function readVisitorHistory(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(VISITOR_POPUP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function recordPopupSeen(popupId: string) {
  try {
    const rawSession = window.sessionStorage.getItem(SESSION_POPUP_KEY);
    const list: string[] = rawSession ? JSON.parse(rawSession) : [];
    if (!list.includes(popupId)) {
      window.sessionStorage.setItem(SESSION_POPUP_KEY, JSON.stringify([...list, popupId]));
    }
  } catch {
    // ignore
  }
  try {
    const history = readVisitorHistory();
    history[popupId] = Date.now();
    window.localStorage.setItem(VISITOR_POPUP_KEY, JSON.stringify(history));
  } catch {
    // ignore
  }
}

function canShowByFrequency(popup: PopupCampaign): boolean {
  if (popup.frequency === 'always') return true;
  if (popup.frequency === 'once_per_session') {
    try {
      const raw = window.sessionStorage.getItem(SESSION_POPUP_KEY);
      const seen: string[] = raw ? JSON.parse(raw) : [];
      return !seen.includes(popup.id);
    } catch {
      return true;
    }
  }
  const history = readVisitorHistory();
  const lastShown = history[popup.id];
  if (!lastShown) return true;
  if (popup.frequency === 'once_per_visitor') return false;
  if (popup.frequency === 'every_24h') {
    return Date.now() - lastShown >= TWENTY_FOUR_HOURS_MS;
  }
  return true;
}

function matchesDeviceTarget(target: PopupCampaign['deviceTarget']): boolean {
  if (target === 'both') return true;
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  return target === 'mobile' ? isMobile : !isMobile;
}

export function PromoPopupModal({
  popup,
  globalEnabled,
  currentPath,
  cartOpen,
  onNavigate,
}: PromoPopupModalProps) {
  const [visible, setVisible] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});
  const [copiedCode, setCopiedCode] = useState(false);

  const isSuppressedRoute =
    currentPath.startsWith('/admin') ||
    currentPath.startsWith('/checkout') ||
    currentPath.startsWith('/account');

  const closePopup = useCallback(() => {
    setVisible(false);
    if (popup) {
      setDismissedIds((prev) => ({ ...prev, [popup.id]: true }));
      recordPopupSeen(popup.id);
    }
  }, [popup]);

  useEffect(() => {
    setVisible(false);
    if (!globalEnabled || !popup || popup.status !== 'published') return;
    if (cartOpen || isSuppressedRoute) return;
    if (dismissedIds[popup.id]) return;
    if (!isWithinScheduleWindow(popup.startsAt, popup.endsAt)) return;
    if (!matchesDeviceTarget(popup.deviceTarget)) return;
    if (!canShowByFrequency(popup)) return;

    const delayMs = Math.max(0, (popup.delaySeconds || 0) * 1000);
    const timer = window.setTimeout(() => {
      setVisible(true);
      recordPopupSeen(popup.id);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [popup, globalEnabled, cartOpen, isSuppressedRoute, dismissedIds]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePopup();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, closePopup]);

  const safeActionUrl = popup ? sanitizeSafeActionUrl(popup.ctaUrl) || '/shop' : '/shop';
  const isExternalUrl = /^https?:\/\//i.test(safeActionUrl);

  const handleCopyCoupon = () => {
    if (!popup?.couponCode) return;
    navigator.clipboard?.writeText(popup.couponCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  if (!visible || !popup) return null;

  return (
    <div
      onClick={closePopup}
      role="dialog"
      aria-modal="true"
      aria-labelledby="brelvano-promo-popup-title"
      className="theme-keep-dark fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm transition-opacity duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg bg-[#0B0B0B] border border-[#D4AF37]/40 rounded-sm shadow-2xl overflow-hidden transition-all duration-200"
      >
            <button
              type="button"
              onClick={closePopup}
              aria-label="Close promotional popup"
              className="absolute top-3 right-3 z-10 w-8 h-8 flex items-center justify-center rounded-sm bg-[#0B0B0B]/80 text-neutral-300 hover:text-white border border-white/15"
            >
              <X className="w-4 h-4" />
            </button>

            {popup.bannerImage && (
              <div className="w-full h-48 sm:h-56 bg-[#141414] overflow-hidden border-b border-white/10">
                <SafeImage
                  src={popup.bannerImage}
                  alt={popup.title}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="p-6 sm:p-8 text-center">
              {popup.offerText && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] text-[11px] font-semibold uppercase tracking-widest rounded-sm mb-4">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{popup.offerText}</span>
                </div>
              )}

              <h2
                id="brelvano-promo-popup-title"
                className="font-display text-2xl sm:text-3xl font-semibold text-white tracking-tight"
              >
                {popup.title}
              </h2>

              {popup.description && (
                <p className="mt-3 text-sm text-neutral-300 leading-relaxed max-w-md mx-auto">
                  {popup.description}
                </p>
              )}

              {popup.couponCode && (
                <div className="mt-5 inline-flex items-center gap-3 px-4 py-2 bg-[#141414] border border-dashed border-[#D4AF37]/60 rounded-sm">
                  <span className="text-xs text-neutral-400">Promo Code</span>
                  <span className="font-mono text-sm font-bold text-[#D4AF37] tracking-wider">
                    {popup.couponCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCoupon}
                    aria-label="Copy promo code"
                    className="inline-flex items-center gap-1 text-xs text-neutral-300 hover:text-white pl-2 border-l border-white/10"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                {isExternalUrl ? (
                  <a
                    href={safeActionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={closePopup}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold tracking-wider uppercase rounded-sm transition-colors"
                  >
                    <span>{popup.ctaText || 'Shop Collection'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      closePopup();
                      onNavigate(safeActionUrl);
                    }}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold tracking-wider uppercase rounded-sm transition-colors"
                  >
                    <span>{popup.ctaText || 'Shop Collection'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={closePopup}
                  className="text-xs text-neutral-400 hover:text-white py-2 px-3"
                >
                  Continue Browsing
                </button>
              </div>
            </div>
      </div>
    </div>
  );
}
