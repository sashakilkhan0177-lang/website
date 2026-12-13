import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Heart, KeyRound, Lock, LogOut, Mail, MapPin, Package, Plus, ReceiptText, Search, Star, Trash2, Truck } from 'lucide-react';
import { apiFetch, setCustomerToken } from '../../lib/api';
import { BANGLADESH_DISTRICTS, formatBDT } from '../../shared/commerce';
import { downloadVirtualReceipt, type VirtualReceiptInput } from '../../shared/receipt';
import type { Order, Product, PublicCustomer, Review, ShippingAddress, StoreSettings } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import { VirtualReceiptModal } from './VirtualReceiptModal';

interface TrackOrderPageProps {
  initialOrderNumber?: string;
  settings: StoreSettings;
  onReviewSubmitted?: (review: Review) => void;
}

interface DeliveryEmailInfo {
  provider: 'resend';
  sent: boolean;
  status: 'Dispatched' | 'Failed' | 'Logged';
  messageId?: string;
  error?: string;
  from: string;
  recipient: string;
  subject: string;
  textBody: string;
  sentAt: string;
}

interface TrackedOrderSummary {
  orderNumber: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  customerName?: string;
  customerEmail?: string;
  deliveryZone: string;
  courierName: string;
  trackingCode: string;
  trackingUrl?: string;
  estimatedDeliveryDate?: string;
  shippedAt?: string;
  deliveredAt?: string;
  customerNote?: string;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  discountAmount: number;
  deliveryCharge: number;
  totalAmount: number;
  destination: string;
  items: Order['items'];
  comboDetails?: Order['comboDetails'];
  statusHistory: Order['statusHistory'];
  canConfirmDelivery?: boolean;
  canRateAndReview?: boolean;
  reviewedProductIds?: string[];
  deliveryEmail?: DeliveryEmailInfo | null;
}

const TIMELINE_STEPS = ['New', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'];

export function TrackOrderPage({
  initialOrderNumber = '',
  settings,
  onReviewSubmitted,
}: TrackOrderPageProps) {
  const [orderInput, setOrderInput] = useState(initialOrderNumber);
  const [result, setResult] = useState<TrackedOrderSummary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmingDelivery, setConfirmingDelivery] = useState(false);
  const [deliveryNotice, setDeliveryNotice] = useState('');
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  // Per-product star rating & comment state after delivery
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [submittingProdId, setSubmittingProdId] = useState<string | null>(null);
  const [reviewMsg, setReviewMsg] = useState<Record<string, { type: 'ok' | 'err'; text: string }>>({});
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);

  const resolveConfirmToken = (orderNum: string): string => {
    const cleanNum = orderNum.trim().toUpperCase();
    if (typeof window === 'undefined') return '';
    try {
      const urlToken = new URLSearchParams(window.location.search).get('token')?.trim() || '';
      if (urlToken) {
        const rawTokens = window.sessionStorage.getItem('brv_delivery_tokens');
        const parsedTokens = rawTokens ? JSON.parse(rawTokens) : {};
        if (cleanNum && parsedTokens[cleanNum] !== urlToken) {
          parsedTokens[cleanNum] = urlToken;
          window.sessionStorage.setItem('brv_delivery_tokens', JSON.stringify(parsedTokens));
        }
        return urlToken;
      }
      const rawTokens = window.sessionStorage.getItem('brv_delivery_tokens');
      const parsedTokens = rawTokens ? JSON.parse(rawTokens) : {};
      return cleanNum && typeof parsedTokens[cleanNum] === 'string' ? parsedTokens[cleanNum] : '';
    } catch {
      return '';
    }
  };

  const lookup = async (num: string) => {
    const clean = num.trim().toUpperCase();
    if (!clean) return;
    setError('');
    setDeliveryNotice('');
    setLoading(true);
    try {
      const tok = resolveConfirmToken(clean);
      const url = tok
        ? `/api/orders/track/${encodeURIComponent(clean)}?token=${encodeURIComponent(tok)}`
        : `/api/orders/track/${encodeURIComponent(clean)}`;
      const res = await apiFetch<{ order: TrackedOrderSummary }>(url, { auth: 'customer' });
      setResult(res.order);
      setReviewedIds(res.order.reviewedProductIds || []);
    } catch (err) {
      setResult(null);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialOrderNumber) {
      setOrderInput(initialOrderNumber);
      lookup(initialOrderNumber);
    }
  }, [initialOrderNumber]);

  const handleConfirmDelivery = async () => {
    if (!result) return;
    setConfirmingDelivery(true);
    setError('');
    try {
      const confirmToken = resolveConfirmToken(result.orderNumber);
      const res = await apiFetch<{
        order: TrackedOrderSummary;
        emailDispatched: DeliveryEmailInfo;
      }>(`/api/orders/${encodeURIComponent(result.orderNumber)}/confirm-delivery`, {
        method: 'POST',
        auth: 'customer',
        body: JSON.stringify({ confirmToken: confirmToken || undefined }),
      });
      setResult(res.order);
      setReviewedIds(res.order.reviewedProductIds || []);
      setShowEmailPreview(true);
      setDeliveryNotice(
        `Delivery confirmed! A Delivered confirmation email has been sent to ${res.emailDispatched.recipient}, and 1–5 Star Rating & Comments are now unlocked below.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setConfirmingDelivery(false);
    }
  };

  const handleSubmitItemReview = async (e: React.FormEvent, productId: string, productName: string) => {
    e.preventDefault();
    if (!result) return;
    const rating = ratings[productId] || 5;
    const title = (titles[productId] || '').trim() || `Verified review for ${productName}`;
    const comment = (comments[productId] || '').trim();
    if (comment.length < 6) {
      setReviewMsg((prev) => ({
        ...prev,
        [productId]: { type: 'err', text: 'Please write at least 6 characters in your comment.' },
      }));
      return;
    }

    setSubmittingProdId(productId);
    setReviewMsg((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });

    try {
      const confirmToken = resolveConfirmToken(result.orderNumber);
      const res = await apiFetch<{ review: Review }>(`/api/products/${productId}/reviews`, {
        method: 'POST',
        auth: 'customer',
        body: JSON.stringify({
          customerName: result.customerName || 'Verified Brelvano Client',
          customerEmail: result.customerEmail,
          rating,
          title,
          comment,
          orderNumber: result.orderNumber,
          confirmToken: confirmToken || undefined,
        }),
      });
      onReviewSubmitted?.(res.review);
      setReviewedIds((prev) => Array.from(new Set([...prev, productId])));
      setReviewMsg((prev) => ({
        ...prev,
        [productId]: {
          type: 'ok',
          text: 'Thank you! Your verified star rating and comment are now live.',
        },
      }));
    } catch (err) {
      setReviewMsg((prev) => ({
        ...prev,
        [productId]: { type: 'err', text: (err as Error).message },
      }));
    } finally {
      setSubmittingProdId(null);
    }
  };

  const activeIdx = result ? TIMELINE_STEPS.indexOf(result.status) : -1;
  const isOrderAccepted =
    result &&
    ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'].includes(
      result.status,
    );
  const isDelivered = result?.status === 'Delivered';

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 pb-20">
      <div className="mb-8">
        <p className="text-xs text-[#C5A059] uppercase tracking-widest">Order Concierge</p>
        <h1 className="font-display text-3xl font-semibold text-white mt-1">Track Your Order</h1>
        <p className="mt-2 text-sm text-neutral-400">
          Enter your Brelvano order number (e.g. <span className="font-mono text-neutral-200">BRV-261101</span>) to view live dispatch status.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          lookup(orderInput);
        }}
        className="flex flex-col sm:flex-row gap-3 mb-8"
      >
        <label htmlFor="track-input" className="sr-only">
          Order number
        </label>
        <input
          id="track-input"
          type="text"
          required
          value={orderInput}
          onChange={(e) => setOrderInput(e.target.value)}
          placeholder="Enter order number (e.g. BRV-261101)"
          className="flex-1 bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-4 py-3 text-sm font-mono text-white rounded-sm"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm whitespace-nowrap"
        >
          <Search className="w-4 h-4" />
          <span>{loading ? 'Searching...' : 'Track Order'}</span>
        </button>
      </form>

      {error && (
        <div className="bg-[#141414] border border-red-500/40 p-5 rounded-sm text-sm text-red-400">
          {error}
        </div>
      )}

      {result && (() => {
        const trackedReceipt: VirtualReceiptInput = {
          orderNumber: result.orderNumber,
          trackingCode: result.trackingCode,
          createdAt: result.createdAt,
          status: result.status,
          customerName: result.customerName || 'Brelvano Client',
          customerEmail: result.customerEmail,
          destination: result.destination,
          deliveryZone: result.deliveryZone,
          courierName: result.courierName,
          paymentMethod: result.paymentMethod,
          paymentStatus: result.paymentStatus,
          items: result.items,
          comboDetails: result.comboDetails,
          subtotal: result.subtotal,
          discountAmount: result.discountAmount,
          deliveryCharge: result.deliveryCharge,
          totalAmount: result.totalAmount,
        };
        return (
        <div className="bg-[#141414] border border-white/10 p-6 sm:p-8 rounded-sm space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-white/10">
            <div>
              <p className="text-xs text-neutral-400">Order Reference</p>
              <h2 className="font-mono text-2xl font-semibold text-[#D4AF37]">{result.orderNumber}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setReceiptModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm transition-colors"
              >
                <ReceiptText className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>View Receipt</span>
              </button>
              <button
                type="button"
                onClick={() => downloadVirtualReceipt(trackedReceipt, settings)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Receipt</span>
              </button>
              <div className="text-right pl-2">
                <p className="text-xs text-neutral-400">Current Status</p>
                <p className="font-display text-lg font-semibold text-white">{result.status}</p>
              </div>
            </div>
          </div>

          {/* Progress Steps */}
          {['Cancelled', 'Returned', 'Refunded'].includes(result.status) ? (
            <div className="bg-[#0B0B0B] border border-red-500/30 px-4 py-3 rounded-sm text-xs text-red-300">
              This order is currently marked as <strong className="text-white">{result.status}</strong>. Contact Brelvano concierge for assistance.
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 sm:gap-2">
              {TIMELINE_STEPS.map((step, idx) => {
                const effectiveIdx = result.status === 'Pending' ? 0 : activeIdx;
                const reached = effectiveIdx >= idx;
                return (
                  <div key={step} className="text-center min-w-0">
                    <div
                      className={`h-1.5 rounded-full mb-2 ${
                        reached ? 'bg-[#D4AF37]' : 'bg-white/10'
                      }`}
                    />
                    <span
                      className={`text-[10px] sm:text-[11px] leading-tight block ${
                        reached ? 'text-white font-medium' : 'text-neutral-500'
                      }`}
                    >
                      {step}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs pt-2">
            <div>
              <p className="text-neutral-500">Courier Partner</p>
              <p className="text-white mt-1 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{result.courierName}</span>
              </p>
            </div>
            <div>
              <p className="text-neutral-500">Tracking Code</p>
              {result.trackingUrl ? (
                <a
                  href={result.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-[#D4AF37] hover:underline mt-1 inline-block"
                >
                  {result.trackingCode} ↗
                </a>
              ) : (
                <p className="font-mono text-white mt-1">{result.trackingCode}</p>
              )}
            </div>
            <div>
              <p className="text-neutral-500">Destination</p>
              <p className="text-white mt-1">{result.destination}</p>
            </div>
            <div>
              <p className="text-neutral-500">Payment</p>
              <p className="text-white mt-1">
                {result.paymentMethod} ({result.paymentStatus})
              </p>
            </div>
          </div>

          {(result.estimatedDeliveryDate || result.shippedAt || result.deliveredAt || result.customerNote) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#0B0B0B] border border-white/10 p-4 rounded-sm text-xs">
              {result.estimatedDeliveryDate && (
                <div>
                  <p className="text-neutral-500">Estimated Delivery</p>
                  <p className="text-white mt-0.5 font-mono">{result.estimatedDeliveryDate}</p>
                </div>
              )}
              {result.shippedAt && (
                <div>
                  <p className="text-neutral-500">Shipped On</p>
                  <p className="text-white mt-0.5">{new Date(result.shippedAt).toLocaleString()}</p>
                </div>
              )}
              {result.deliveredAt && (
                <div>
                  <p className="text-neutral-500">Delivered On</p>
                  <p className="text-emerald-400 mt-0.5">{new Date(result.deliveredAt).toLocaleString()}</p>
                </div>
              )}
              {result.customerNote && (
                <div className="sm:col-span-3">
                  <p className="text-neutral-500">Delivery Note</p>
                  <p className="text-neutral-200 mt-0.5">{result.customerNote}</p>
                </div>
              )}
            </div>
          )}

          <div className="border-t border-white/10 pt-5 space-y-3">
            <h3 className="text-xs text-[#C5A059] uppercase tracking-wider">Items</h3>
            {result.items
              .filter((i) => i.itemType !== 'combo')
              .map((i) => (
                <div key={i.variantId} className="flex items-center justify-between text-sm">
                  <span className="text-neutral-200">
                    {i.productName} ({i.color} / {i.size}) × {i.quantity}
                  </span>
                  <span className="font-mono text-white tabular-nums">{formatBDT(i.lineTotal)}</span>
                </div>
              ))}
            {(result.comboDetails || []).map((combo) => (
              <div key={combo.comboId} className="flex items-start justify-between gap-4 text-sm">
                <div>
                  <span className="text-neutral-200">
                    <span className="text-[#D4AF37] font-medium">[Bundle]</span> {combo.comboName} × {combo.quantity}
                  </span>
                  <p className="text-[11px] text-neutral-400">
                    {combo.components
                      .map((c) => `${c.productName} (${c.color}/${c.size}) ×${c.totalQuantity}`)
                      .join(' · ')}
                  </p>
                </div>
                <span className="font-mono text-white tabular-nums shrink-0">{formatBDT(combo.lineTotal)}</span>
              </div>
            ))}
            <div className="pt-3 border-t border-white/10 flex justify-between text-sm font-semibold text-white">
              <span>Order Total</span>
              <span className="font-mono text-[#D4AF37] tabular-nums">{formatBDT(result.totalAmount)}</span>
            </div>
          </div>

          {/* Delivery Notification & Post-Delivery Star Rating / Comment Section */}
          {!['Cancelled', 'Returned', 'Refunded'].includes(result.status) && (
            <div id="rate-order" className="border-t border-white/10 pt-6 space-y-5">
              {deliveryNotice && (
                <div className="bg-emerald-500/10 border border-emerald-500/40 p-4 rounded-sm text-xs text-emerald-300 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{deliveryNotice}</span>
                </div>
              )}

              {/* Delivered Email Notification Card */}
              {isDelivered && result.deliveryEmail && (
                <div className="bg-[#0B0B0B] border border-[#D4AF37]/40 p-5 rounded-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Mail className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-white">
                          Delivered Confirmation Email ({result.deliveryEmail.status} via Resend) →{' '}
                          <span className="font-mono text-[#D4AF37]">{result.deliveryEmail.recipient}</span>
                        </p>
                        <p className="text-[11px] text-neutral-400 mt-0.5">
                          Subject: {result.deliveryEmail.subject}
                          {result.deliveryEmail.messageId ? ` · ID: ${result.deliveryEmail.messageId}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowEmailPreview((v) => !v)}
                        className="px-3 py-1.5 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-white border border-white/15 text-xs rounded-sm transition-colors"
                      >
                        {showEmailPreview ? 'Hide Delivered Email' : 'View Delivered Email'}
                      </button>
                    </div>
                  </div>

                  {showEmailPreview && (
                    <pre className="mt-3 p-4 bg-[#141414] border border-white/10 rounded-sm text-xs text-neutral-200 font-mono whitespace-pre-wrap leading-relaxed overflow-x-auto">
                      {result.deliveryEmail.textBody}
                    </pre>
                  )}
                </div>
              )}

              {/* Stage 1: Order Placed (New/Pending) - Waiting for Order Acceptance */}
              {!isOrderAccepted && (
                <div className="bg-[#0B0B0B] border border-white/10 p-5 rounded-sm flex items-start gap-3">
                  <Lock className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                  <div className="text-xs text-neutral-400 space-y-1">
                    <p className="text-white font-medium">Awaiting Order Acceptance</p>
                    <p>
                      Once Brelvano accepts your order, your rating status will appear here, and 1–5 Star Rating &amp; Comments will unlock upon delivery.
                    </p>
                  </div>
                </div>
              )}

              {/* Stage 2: Order Accepted (Confirmed / Processing / Shipped) - Rating Option Visible, Unlocks After Delivery */}
              {isOrderAccepted && !isDelivered && (
                <div className="bg-[#0B0B0B] border border-[#D4AF37]/40 p-5 rounded-sm space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-xs text-[#D4AF37] font-semibold">
                        <Star className="w-4 h-4" fill="#D4AF37" />
                        <span>Order Accepted · Star Rating &amp; Review Option</span>
                      </div>
                      <p className="text-xs text-neutral-300">
                        Your order has been accepted ({result.status}). As soon as your delivery is completed, the 1–5 Star Rating and Comment form will unlock here and a Delivered confirmation email will be sent to{' '}
                        <span className="font-mono text-white">{result.customerEmail || 'your email'}</span>.
                      </p>
                    </div>
                    {result.canConfirmDelivery !== false ? (
                      <button
                        type="button"
                        disabled={confirmingDelivery}
                        onClick={handleConfirmDelivery}
                        className="px-4 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm whitespace-nowrap transition-colors disabled:opacity-50"
                      >
                        {confirmingDelivery ? 'Confirming Delivery...' : 'Confirm Delivery Received'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#C5A059] max-w-xs">
                        Sign in to your account or open the confirmation link from your email to confirm delivery.
                      </span>
                    )}
                  </div>

                  {/* Preview of Locked Star Rating Bar */}
                  <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-500">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star key={n} className="w-4 h-4 text-neutral-600" />
                      ))}
                      <span className="ml-2">Star rating &amp; comment box unlocks upon delivery</span>
                    </div>
                    <span className="font-mono text-[11px] text-[#C5A059]">Status: {result.status}</span>
                  </div>
                </div>
              )}

              {/* Stage 3: Order Delivered - Full 1-5 Star Rating & Comment Form Unlocked */}
              {isDelivered && (
                <div className="bg-[#0B0B0B] border border-[#D4AF37]/50 p-5 sm:p-6 rounded-sm space-y-5">
                  <div>
                    <p className="text-xs text-[#D4AF37] uppercase tracking-wider font-semibold">
                      Delivery Completed · Verified Client Feedback
                    </p>
                    <h3 className="font-display text-lg font-semibold text-white mt-1">
                      Rate Your Delivered Purchase &amp; Leave a Comment
                    </h3>
                    <p className="text-xs text-neutral-400 mt-1">
                      Select 1 to 5 stars and share your experience with your delivered Brelvano items.
                    </p>
                  </div>

                  <div className="space-y-6 divide-y divide-white/10">
                    {Array.from(
                      new Map(result.items.map((item) => [item.productId, item])).values(),
                    ).map((item) => {
                      const currentRating = ratings[item.productId] ?? 5;
                      const alreadyReviewed = reviewedIds.includes(item.productId);
                      const statusMsg = reviewMsg[item.productId];

                      return (
                        <div key={item.productId} className="pt-5 first:pt-0 space-y-4">
                          <div className="flex items-center gap-3.5">
                            {item.image && (
                              <div className="w-14 h-14 bg-[#141414] border border-white/10 rounded-sm overflow-hidden shrink-0">
                                <SafeImage
                                  src={item.image}
                                  alt={item.productName}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            )}
                            <div>
                              <p className="text-sm font-semibold text-white">{item.productName}</p>
                              <p className="text-xs text-neutral-400">
                                Delivered Variant: {item.color} / {item.size}
                              </p>
                            </div>
                          </div>

                          {alreadyReviewed ? (
                            <div className="bg-[#141414] border border-emerald-500/30 px-4 py-3 rounded-sm flex items-center gap-2 text-xs text-emerald-400">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>
                                Verified star rating &amp; comment submitted for {item.productName}.
                              </span>
                            </div>
                          ) : (
                            <form
                              onSubmit={(e) =>
                                handleSubmitItemReview(e, item.productId, item.productName)
                              }
                              className="space-y-3.5"
                            >
                              <div>
                                <span className="block text-xs text-neutral-400 mb-1.5">
                                  Your Star Rating (1–5 Stars) *
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {[1, 2, 3, 4, 5].map((star) => (
                                    <button
                                      key={star}
                                      type="button"
                                      onClick={() =>
                                        setRatings((prev) => ({ ...prev, [item.productId]: star }))
                                      }
                                      aria-label={`Rate ${item.productName} ${star} stars`}
                                      className="p-1.5 border border-white/10 bg-[#141414] hover:border-[#D4AF37] rounded-sm transition-colors"
                                    >
                                      <Star
                                        className="w-5 h-5 text-[#D4AF37]"
                                        fill={star <= currentRating ? '#D4AF37' : 'none'}
                                      />
                                    </button>
                                  ))}
                                  <span className="ml-2 font-mono text-xs text-[#D4AF37] font-semibold">
                                    {currentRating} / 5 Stars
                                  </span>
                                </div>
                              </div>

                              <div>
                                <label
                                  htmlFor={`rev-title-${item.productId}`}
                                  className="block text-xs text-neutral-400 mb-1"
                                >
                                  Review Headline *
                                </label>
                                <input
                                  id={`rev-title-${item.productId}`}
                                  type="text"
                                  required
                                  value={titles[item.productId] || ''}
                                  onChange={(e) =>
                                    setTitles((prev) => ({
                                      ...prev,
                                      [item.productId]: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. Impeccable fit and luxury finish"
                                  className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2 text-xs text-white rounded-sm"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`rev-comment-${item.productId}`}
                                  className="block text-xs text-neutral-400 mb-1"
                                >
                                  Your Comment *
                                </label>
                                <textarea
                                  id={`rev-comment-${item.productId}`}
                                  rows={3}
                                  required
                                  value={comments[item.productId] || ''}
                                  onChange={(e) =>
                                    setComments((prev) => ({
                                      ...prev,
                                      [item.productId]: e.target.value,
                                    }))
                                  }
                                  placeholder="Share your feedback on fabric quality, craftsmanship, and delivery..."
                                  className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2 text-xs text-white rounded-sm"
                                />
                              </div>

                              {statusMsg && (
                                <p
                                  className={`text-xs ${
                                    statusMsg.type === 'ok' ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {statusMsg.text}
                                </p>
                              )}

                              <button
                                type="submit"
                                disabled={submittingProdId === item.productId}
                                className="px-5 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors disabled:opacity-50"
                              >
                                {submittingProdId === item.productId
                                  ? 'Publishing Rating...'
                                  : 'Submit Star Rating & Comment'}
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <p className="text-xs text-neutral-500">
            Questions? Call or WhatsApp {settings.storePhone} or email {settings.storeEmail}.
          </p>

          <VirtualReceiptModal
            receipt={receiptModalOpen ? trackedReceipt : null}
            settings={settings}
            onClose={() => setReceiptModalOpen(false)}
          />
        </div>
        );
      })()}
    </main>
  );
}

interface AccountPageProps {
  customer: PublicCustomer | null;
  products: Product[];
  wishlistIds: string[];
  settings: StoreSettings;
  onAuthChange: (user: PublicCustomer | null) => void;
  onNavigate: (path: string) => void;
  onQuickAdd: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
}

export function AccountPage({
  customer,
  products,
  wishlistIds,
  settings,
  onAuthChange,
  onNavigate,
  onQuickAdd,
  onToggleWishlist,
}: AccountPageProps) {
  const initialParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialResetToken = initialParams?.get('resetToken') || '';
  const initialResetEmail = initialParams?.get('email') || '';

  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(
    initialResetToken ? 'reset' : 'login',
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialResetEmail);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeReceipt, setActiveReceipt] = useState<VirtualReceiptInput | null>(null);

  // Saved shipping address form state
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrName, setAddrName] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrDistrict, setAddrDistrict] = useState('Dhaka');
  const [addrArea, setAddrArea] = useState(BANGLADESH_DISTRICTS.Dhaka[0]);
  const [addrStreet, setAddrStreet] = useState('');
  const [addrPostal, setAddrPostal] = useState('1219');
  const [addrMsg, setAddrMsg] = useState('');
  const [savingAddr, setSavingAddr] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (customer) {
      apiFetch<{ user: PublicCustomer; orders: Order[] }>('/api/auth/me', { auth: 'customer' })
        .then((res) => setOrders(res.orders))
        .catch(() => {});
    } else {
      setOrders([]);
    }
  }, [customer]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: PublicCustomer }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setCustomerToken(res.token);
        setPassword('');
        onAuthChange(res.user);
      } else if (mode === 'register') {
        const res = await apiFetch<{ token: string; user: PublicCustomer }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, phone, password }),
        });
        setCustomerToken(res.token);
        setPassword('');
        onAuthChange(res.user);
      } else if (mode === 'reset') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email, token: resetToken, newPassword: password }),
        });
        setPassword('');
        setResetToken('');
        setMode('login');
        setMessage(res.message);
        if (typeof window !== 'undefined' && window.location.search.includes('resetToken')) {
          window.history.replaceState({}, '', '/account');
        }
      } else {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setMessage(res.message);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const saveAddressesList = async (nextAddresses: ShippingAddress[]) => {
    setSavingAddr(true);
    setAddrMsg('');
    try {
      if (customer) {
        const res = await apiFetch<{ user: PublicCustomer }>('/api/auth/addresses', {
          method: 'PUT',
          auth: 'customer',
          body: JSON.stringify({ addresses: nextAddresses }),
        });
        onAuthChange(res.user);
      }
      setAddrMsg('Saved addresses updated.');
    } catch (err) {
      setAddrMsg((err as Error).message);
    } finally {
      setSavingAddr(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextEntry: ShippingAddress = {
      fullName: addrName.trim() || customer?.name || 'Client',
      phone: addrPhone.trim() || customer?.phone || '',
      email: customer?.email || '',
      district: addrDistrict,
      area: addrArea,
      streetAddress: addrStreet.trim(),
      postalCode: addrPostal.trim(),
    };
    const nextList = [nextEntry, ...(customer?.addresses || [])].slice(0, 10);
    await saveAddressesList(nextList);
    setAddrStreet('');
    setShowAddrForm(false);
  };

  const handleRemoveAddress = async (idx: number) => {
    const nextList = (customer?.addresses || []).filter((_, i) => i !== idx);
    await saveAddressesList(nextList);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setPwLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicCustomer; message: string }>(
        '/api/auth/change-password',
        {
          method: 'PUT',
          auth: 'customer',
          body: JSON.stringify({ currentPassword, newPassword }),
        },
      );
      setCustomerToken(res.token);
      onAuthChange(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg({ type: 'ok', text: res.message || 'Password updated successfully.' });
    } catch (err) {
      setPwMsg({ type: 'err', text: (err as Error).message });
    } finally {
      setPwLoading(false);
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST', auth: 'customer' }).catch(() => {});
    setCustomerToken(null);
    setMode('login');
    setPassword('');
    setError('');
    setMessage('');
    onAuthChange(null);
  };

  const wishlistedProducts = products.filter((p) => wishlistIds.includes(p.id));
  const isSignedIn = Boolean(customer);

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 pb-20">
      {!isSignedIn ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 bg-[#141414] border border-white/10 p-8 rounded-sm">
            <div className="flex items-center gap-4 border-b border-white/10 pb-4 mb-6 text-sm">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setMessage('');
                }}
                className={mode === 'login' ? 'text-[#D4AF37] font-semibold' : 'text-neutral-400 hover:text-white'}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setMessage('');
                }}
                className={mode === 'register' ? 'text-[#D4AF37] font-semibold' : 'text-neutral-400 hover:text-white'}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('forgot');
                  setError('');
                  setMessage('');
                }}
                className={mode === 'forgot' ? 'text-[#D4AF37] font-semibold' : 'text-neutral-400 hover:text-white'}
              >
                Reset
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="acc-name" className="block text-xs text-neutral-400 mb-1.5">
                      Full Name
                    </label>
                    <input
                      id="acc-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="acc-phone" className="block text-xs text-neutral-400 mb-1.5">
                      Phone Number
                    </label>
                    <input
                      id="acc-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+880 1XXX-XXXXXX"
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                    />
                  </div>
                </>
              )}

              <div>
                <label htmlFor="acc-email" className="block text-xs text-neutral-400 mb-1.5">
                  Email Address
                </label>
                <input
                  id="acc-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>

              {mode === 'reset' && (
                <div>
                  <label htmlFor="acc-reset-token" className="block text-xs text-neutral-400 mb-1.5">
                    Reset Token
                  </label>
                  <input
                    id="acc-reset-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste token from your reset email"
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm font-mono text-white rounded-sm"
                  />
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <label htmlFor="acc-pass" className="block text-xs text-neutral-400 mb-1.5">
                    {mode === 'reset' ? 'New Password (min 6 chars)' : 'Password'}
                  </label>
                  <input
                    id="acc-pass"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                  />
                </div>
              )}

              {error && <p className="text-xs text-red-400">{error}</p>}
              {message && (
                <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{message}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign In'
                    : mode === 'register'
                      ? 'Create Brelvano Account'
                      : mode === 'reset'
                        ? 'Update Password'
                        : 'Send Recovery Instructions'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <h2 className="font-display text-xl font-semibold text-white flex items-center gap-2">
              <Heart className="w-5 h-5 text-[#D4AF37]" />
              <span>Saved Wishlist ({wishlistedProducts.length})</span>
            </h2>
            {wishlistedProducts.length === 0 ? (
              <div className="bg-[#141414] border border-white/10 p-8 rounded-sm text-sm text-neutral-400">
                Tap the heart icon on any product to save pieces here.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {wishlistedProducts.map((p) => (
                  <div key={p.id} className="bg-[#141414] border border-white/10 p-4 rounded-sm flex gap-4">
                    <div className="w-20 h-20 bg-[#1C1C1C] shrink-0 overflow-hidden rounded-sm">
                      <SafeImage src={p.images[0]} alt={p.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/product/${p.slug}`)}
                        className="text-sm font-medium text-white hover:text-[#D4AF37] truncate block w-full text-left"
                      >
                        {p.name}
                      </button>
                      <p className="font-mono text-xs text-[#D4AF37] mt-1">{formatBDT(p.discountedPrice)}</p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onQuickAdd(p)}
                          className="px-3 py-1 bg-[#D4AF37] text-[#0B0B0B] text-xs font-semibold rounded-sm"
                        >
                          Add to Bag
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleWishlist(p)}
                          className="text-xs text-neutral-400 hover:text-red-400"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-white/10">
            <div>
              <p className="text-xs text-[#C5A059] uppercase tracking-widest">
                {`${customer?.group || 'Standard'} Member`}
              </p>
              <h1 className="font-display text-3xl font-semibold text-white mt-1">
                {customer?.name || 'Brelvano Client'}
              </h1>
              <p className="text-xs text-neutral-400 mt-1">
                {customer?.email}
                {customer?.phone ? ` · ${customer.phone}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-4 py-2.5 border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-4">
              <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
                <Package className="w-4 h-4 text-[#D4AF37]" />
                <span>Order History ({orders.length})</span>
              </h2>
              {orders.length === 0 ? (
                <div className="bg-[#141414] border border-white/10 p-6 rounded-sm text-sm text-neutral-400">
                  No orders yet. Explore the catalog to place your first order.
                </div>
              ) : (
                orders.map((o) => (
                  <div key={o.id} className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-mono text-[#D4AF37] font-semibold">{o.orderNumber}</span>
                      <span className="text-neutral-300">{o.status}</span>
                    </div>
                    <div className="text-xs text-neutral-400 flex flex-wrap justify-between gap-2">
                      <span>{new Date(o.createdAt).toLocaleDateString()} · {o.paymentMethod}</span>
                      <span className="font-mono text-white font-semibold">{formatBDT(o.totalAmount)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/track-order?order=${o.orderNumber}`)}
                        className="text-xs text-[#D4AF37] hover:underline"
                      >
                        View Tracking Timeline
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const receiptPayload: VirtualReceiptInput = {
                            orderNumber: o.orderNumber,
                            trackingCode: o.trackingCode,
                            createdAt: o.createdAt,
                            status: o.status,
                            customerName: o.customerName,
                            customerEmail: o.customerEmail,
                            customerPhone: o.customerPhone,
                            destination: [
                              o.shippingAddress.streetAddress,
                              o.shippingAddress.area,
                              o.shippingAddress.district,
                              o.shippingAddress.postalCode,
                            ]
                              .filter(Boolean)
                              .join(', '),
                            deliveryZone: o.deliveryZone,
                            courierName: o.courierName,
                            paymentMethod: o.paymentMethod,
                            paymentStatus: o.paymentStatus,
                            paymentReference: o.paymentReference,
                            items: o.items,
                            comboDetails: o.comboDetails,
                            subtotal: o.subtotal,
                            discountAmount: o.discountAmount,
                            couponCode: o.couponCode,
                            deliveryCharge: o.deliveryCharge,
                            totalAmount: o.totalAmount,
                          };
                          setActiveReceipt(receiptPayload);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm transition-colors"
                      >
                        <ReceiptText className="w-3 h-3 text-[#D4AF37]" />
                        <span>Receipt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadVirtualReceipt(
                            {
                              orderNumber: o.orderNumber,
                              trackingCode: o.trackingCode,
                              createdAt: o.createdAt,
                              status: o.status,
                              customerName: o.customerName,
                              customerEmail: o.customerEmail,
                              customerPhone: o.customerPhone,
                              destination: [
                                o.shippingAddress.streetAddress,
                                o.shippingAddress.area,
                                o.shippingAddress.district,
                                o.shippingAddress.postalCode,
                              ]
                                .filter(Boolean)
                                .join(', '),
                              deliveryZone: o.deliveryZone,
                              courierName: o.courierName,
                              paymentMethod: o.paymentMethod,
                              paymentStatus: o.paymentStatus,
                              paymentReference: o.paymentReference,
                              items: o.items,
                              comboDetails: o.comboDetails,
                              subtotal: o.subtotal,
                              discountAmount: o.discountAmount,
                              couponCode: o.couponCode,
                              deliveryCharge: o.deliveryCharge,
                              totalAmount: o.totalAmount,
                            },
                            settings,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-xs text-neutral-200 border border-white/15 rounded-sm transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </button>
                      {['Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery'].includes(o.status) && (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/track-order?order=${o.orderNumber}#rate-order`)}
                          className="px-3 py-1 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-xs text-[#D4AF37] border border-[#D4AF37]/40 rounded-sm transition-colors"
                        >
                          Confirm Delivery &amp; Unlock Rating
                        </button>
                      )}
                      {o.status === 'Delivered' && (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/track-order?order=${o.orderNumber}#rate-order`)}
                          className="px-3 py-1 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
                        >
                          ★ Rate &amp; Comment Delivered Order
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="lg:col-span-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-white">
                Wishlist ({wishlistedProducts.length})
              </h2>
              {wishlistedProducts.length === 0 ? (
                <div className="bg-[#141414] border border-white/10 p-6 rounded-sm text-sm text-neutral-400">
                  No saved items yet.
                </div>
              ) : (
                wishlistedProducts.map((p) => (
                  <div key={p.id} className="bg-[#141414] border border-white/10 p-4 rounded-sm flex items-center gap-3">
                    <div className="w-14 h-14 bg-[#1C1C1C] shrink-0 overflow-hidden rounded-sm">
                      <SafeImage src={p.images[0]} alt={p.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/product/${p.slug}`)}
                        className="text-sm text-white hover:text-[#D4AF37] truncate block w-full text-left"
                      >
                        {p.name}
                      </button>
                      <p className="font-mono text-xs text-[#D4AF37]">{formatBDT(p.discountedPrice)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onQuickAdd(p)}
                        className="px-3 py-1.5 bg-[#D4AF37] text-[#0B0B0B] text-xs font-semibold rounded-sm"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(p)}
                        className="text-xs text-neutral-400 hover:text-red-400"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}

              {/* Saved Shipping Addresses */}
              {customer && (
                <div className="pt-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#D4AF37]" />
                      <span>Saved Addresses ({customer.addresses?.length || 0})</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddrForm((v) => !v);
                        setAddrName(customer.name || '');
                        setAddrPhone(customer.phone || '');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-white/15 hover:border-[#D4AF37] text-neutral-200 rounded-sm"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>{showAddrForm ? 'Cancel' : 'Add'}</span>
                    </button>
                  </div>

                  {addrMsg && <p className="text-xs text-[#D4AF37]">{addrMsg}</p>}

                  {showAddrForm && (
                    <form
                      onSubmit={handleAddAddress}
                      className="bg-[#141414] border border-white/10 p-4 rounded-sm space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          required
                          value={addrName}
                          onChange={(e) => setAddrName(e.target.value)}
                          placeholder="Recipient Name"
                          className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                        />
                        <input
                          type="tel"
                          required
                          value={addrPhone}
                          onChange={(e) => setAddrPhone(e.target.value)}
                          placeholder="+880 1XXX-XXXXXX"
                          className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <select
                          value={addrDistrict}
                          onChange={(e) => {
                            const d = e.target.value;
                            setAddrDistrict(d);
                            setAddrArea((BANGLADESH_DISTRICTS[d] || ['City Center'])[0]);
                          }}
                          className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                        >
                          {Object.keys(BANGLADESH_DISTRICTS).map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                        <select
                          value={addrArea}
                          onChange={(e) => setAddrArea(e.target.value)}
                          className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                        >
                          {(BANGLADESH_DISTRICTS[addrDistrict] || ['City Center']).map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          required
                          value={addrStreet}
                          onChange={(e) => setAddrStreet(e.target.value)}
                          placeholder="House, Road, Block"
                          className="col-span-2 bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                        />
                        <input
                          type="text"
                          value={addrPostal}
                          onChange={(e) => setAddrPostal(e.target.value)}
                          placeholder="Postal"
                          className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingAddr}
                        className="w-full py-2 bg-[#D4AF37] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
                      >
                        {savingAddr ? 'Saving...' : 'Save Address'}
                      </button>
                    </form>
                  )}

                  {(customer.addresses || []).length === 0 ? (
                    <div className="bg-[#141414] border border-white/10 p-4 rounded-sm text-xs text-neutral-400">
                      No saved shipping addresses yet.
                    </div>
                  ) : (
                    (customer.addresses || []).map((addr, idx) => (
                      <div
                        key={`${addr.streetAddress}-${idx}`}
                        className="bg-[#141414] border border-white/10 p-4 rounded-sm flex items-start justify-between gap-3"
                      >
                        <div className="text-xs space-y-0.5">
                          <p className="text-white font-medium">
                            {addr.fullName} · {addr.phone}
                          </p>
                          <p className="text-neutral-400">
                            {addr.streetAddress}, {addr.area}, {addr.district} {addr.postalCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveAddress(idx)}
                          aria-label={`Remove address ${addr.streetAddress}`}
                          className="p-1.5 text-neutral-400 hover:text-red-400 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}

                  {/* Change Password */}
                  <form
                    onSubmit={handleChangePassword}
                    className="bg-[#141414] border border-white/10 p-4 rounded-sm space-y-3 mt-6"
                  >
                    <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                      <span>Account Security · Change Password</span>
                    </h3>
                    <div>
                      <label htmlFor="acc-cur-pw" className="block text-[11px] text-neutral-400 mb-1">
                        Current Password
                      </label>
                      <input
                        id="acc-cur-pw"
                        type="password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="acc-new-pw" className="block text-[11px] text-neutral-400 mb-1">
                        New Password (min 6 chars)
                      </label>
                      <input
                        id="acc-new-pw"
                        type="password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                      />
                    </div>
                    {pwMsg && (
                      <p className={`text-xs ${pwMsg.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
                        {pwMsg.text}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={pwLoading}
                      className="w-full py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
                    >
                      {pwLoading ? 'Updating Password...' : 'Update Password'}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
          <VirtualReceiptModal
            receipt={activeReceipt}
            settings={settings}
            onClose={() => setActiveReceipt(null)}
          />
        </div>
      )}
    </main>
  );
}
