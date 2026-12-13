import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Lock, Printer, ReceiptText, ShieldCheck, Tag } from 'lucide-react';
import { apiFetch, getAttribution, recordEvent } from '../../lib/api';
import { BANGLADESH_DISTRICTS, calculateDeliveryCharge, formatBDT } from '../../shared/commerce';
import {
  downloadVirtualReceipt,
  printVirtualReceipt,
  type VirtualReceiptInput,
} from '../../shared/receipt';
import type { IntegrationStatus, Order, PaymentMethod, PublicCustomer, StoreSettings } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import type { ClientCartItem } from './CartDrawer';
import { VirtualReceiptModal } from './VirtualReceiptModal';

interface CheckoutPageProps {
  items: ClientCartItem[];
  settings: StoreSettings;
  integrations: IntegrationStatus;
  customer: PublicCustomer | null;
  onOrderComplete: (order: Order) => void;
  onNavigate: (path: string) => void;
}

export function CheckoutPage({
  items,
  settings,
  integrations,
  customer,
  onOrderComplete,
  onNavigate,
}: CheckoutPageProps) {
  const defaultAddress = customer?.addresses?.[0];
  const [fullName, setFullName] = useState(
    defaultAddress?.fullName || customer?.name || '',
  );
  const [phone, setPhone] = useState(defaultAddress?.phone || customer?.phone || '');
  const [email, setEmail] = useState(
    defaultAddress?.email || customer?.email || '',
  );
  const [district, setDistrict] = useState(defaultAddress?.district || 'Dhaka');
  const [area, setArea] = useState(defaultAddress?.area || BANGLADESH_DISTRICTS.Dhaka[0]);
  const [streetAddress, setStreetAddress] = useState(defaultAddress?.streetAddress || '');
  const [postalCode, setPostalCode] = useState(defaultAddress?.postalCode || '1219');

  const [sameBilling, setSameBilling] = useState(true);
  const [billingAddressText, setBillingAddressText] = useState('');
  const [customerNote, setCustomerNote] = useState('');

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponError, setCouponError] = useState('');

  const enabledMethods = (
    ['Cash on Delivery', 'bKash', 'Nagad', 'Card'] as PaymentMethod[]
  ).filter((m) => settings.enabledPayments[m]);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    enabledMethods[0] || 'Cash on Delivery',
  );
  const [paymentReference, setPaymentReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const cartFingerprint = useMemo(
    () => items.map((i) => `${i.variantId}:${i.quantity}`).sort().join('|'),
    [items],
  );
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  );

  useEffect(() => {
    setIdempotencyKey(`idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  }, [cartFingerprint]);

  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const discount = appliedCoupon?.discount || 0;
  const shipping = calculateDeliveryCharge(district, Math.max(0, subtotal - discount), settings);
  const grandTotal = Math.max(0, subtotal - discount + shipping.charge);

  useEffect(() => {
    if (enabledMethods.length > 0 && !enabledMethods.includes(paymentMethod)) {
      setPaymentMethod(enabledMethods[0]);
    }
  }, [settings.enabledPayments]);

  useEffect(() => {
    setAppliedCoupon(null);
  }, [subtotal]);

  useEffect(() => {
    const addr = customer?.addresses?.[0];
    const nextName = addr?.fullName || customer?.name || '';
    const nextPhone = addr?.phone || customer?.phone || '';
    const nextEmail = addr?.email || customer?.email || '';
    const nextStreet = addr?.streetAddress || '';
    if (nextName) setFullName((prev) => prev || nextName);
    if (nextPhone) setPhone((prev) => prev || nextPhone);
    if (nextEmail) setEmail((prev) => prev || nextEmail);
    if (nextStreet) setStreetAddress((prev) => prev || nextStreet);
  }, [customer]);

  useEffect(() => {
    if (items.length > 0) {
      recordEvent({
        type: 'checkout_start',
        value: subtotal,
      });
    }
  }, []);

  const areasForDistrict = BANGLADESH_DISTRICTS[district] || ['City Center'];

  const handleDistrictChange = (nextDistrict: string) => {
    setDistrict(nextDistrict);
    const list = BANGLADESH_DISTRICTS[nextDistrict] || ['City Center'];
    setArea(list[0]);
  };

  const handleApplyCoupon = async () => {
    setCouponError('');
    if (!couponInput.trim()) return;
    try {
      const res = await apiFetch<{ valid: boolean; code: string; discount: number }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          auth: customer ? 'customer' : 'none',
          body: JSON.stringify({
            code: couponInput.trim(),
            subtotal,
            email: email.trim() || undefined,
          }),
        },
      );
      setAppliedCoupon({ code: res.code, discount: res.discount });
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError((err as Error).message);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (items.length === 0) {
      setError('Your shopping bag is empty.');
      return;
    }
    const cleanPayRef = paymentReference.trim();
    if (paymentMethod !== 'Cash on Delivery') {
      if (cleanPayRef.length < 6) {
        setError(
          `Please enter your ${paymentMethod} transaction or authorization reference (at least 6 characters).`,
        );
        return;
      }
      if (/^\d{13,19}$/.test(cleanPayRef.replace(/[\s-]/g, ''))) {
        setError(
          'Never enter a raw card number as your reference. Provide the gateway transaction ID only.',
        );
        return;
      }
    }
    setSubmitting(true);
    try {
      const attr = getAttribution();
      const shippingAddr = {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        district,
        area,
        streetAddress: streetAddress.trim(),
        postalCode: postalCode.trim(),
      };
      const billingAddr = sameBilling
        ? shippingAddr
        : { ...shippingAddr, streetAddress: billingAddressText.trim() || shippingAddr.streetAddress };

      const regularPayloadItems = items
        .filter((i) => i.itemType !== 'combo')
        .map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          quantity: i.quantity,
        }));
      const comboPayloadItems = items
        .filter((i) => i.itemType === 'combo')
        .map((i) => ({
          comboId: i.comboId || i.productId,
          quantity: i.quantity,
        }));

      const res = await apiFetch<{ order: Order; deliveryConfirmToken?: string }>('/api/orders', {
        method: 'POST',
        auth: customer ? 'customer' : 'none',
        body: JSON.stringify({
          idempotencyKey,
          shippingAddress: shippingAddr,
          billingAddress: billingAddr,
          items: regularPayloadItems,
          comboItems: comboPayloadItems,
          customerNote: customerNote.trim() || undefined,
          couponCode: appliedCoupon?.code || null,
          paymentMethod,
          paymentReference:
            paymentMethod === 'Cash on Delivery' ? undefined : cleanPayRef || undefined,
          sessionId: attr.sessionId,
          visitorId: attr.visitorId,
          firstTouchSource: attr.firstTouchSource,
          lastTouchSource: attr.lastTouchSource,
          utmCampaign: attr.utmCampaign,
        }),
      });
      if (res.deliveryConfirmToken && typeof window !== 'undefined') {
        try {
          const rawTokens = window.sessionStorage.getItem('brv_delivery_tokens');
          const parsedTokens = rawTokens ? JSON.parse(rawTokens) : {};
          parsedTokens[res.order.orderNumber] = res.deliveryConfirmToken;
          window.sessionStorage.setItem('brv_delivery_tokens', JSON.stringify(parsedTokens));
        } catch {
          // ignore storage quota errors
        }
      }
      setConfirmedOrder(res.order);
      onOrderComplete(res.order);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedOrder) {
    const receiptData: VirtualReceiptInput = {
      orderNumber: confirmedOrder.orderNumber,
      trackingCode: confirmedOrder.trackingCode,
      createdAt: confirmedOrder.createdAt,
      status: confirmedOrder.status,
      customerName: confirmedOrder.customerName,
      customerEmail: confirmedOrder.customerEmail,
      customerPhone: confirmedOrder.customerPhone,
      destination: [
        confirmedOrder.shippingAddress.streetAddress,
        confirmedOrder.shippingAddress.area,
        confirmedOrder.shippingAddress.district,
        confirmedOrder.shippingAddress.postalCode,
      ]
        .filter(Boolean)
        .join(', '),
      deliveryZone: confirmedOrder.deliveryZone,
      courierName: confirmedOrder.courierName,
      paymentMethod: confirmedOrder.paymentMethod,
      paymentStatus: confirmedOrder.paymentStatus,
      paymentReference: confirmedOrder.paymentReference,
      items: confirmedOrder.items,
      comboDetails: confirmedOrder.comboDetails,
      subtotal: confirmedOrder.subtotal,
      discountAmount: confirmedOrder.discountAmount,
      couponCode: confirmedOrder.couponCode,
      deliveryCharge: confirmedOrder.deliveryCharge,
      totalAmount: confirmedOrder.totalAmount,
    };

    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="bg-[#141414] border border-[#D4AF37]/50 p-8 sm:p-10 rounded-sm">
          <div className="flex items-center gap-3 text-[#D4AF37] mb-4">
            <CheckCircle2 className="w-7 h-7" />
            <span className="text-xs uppercase tracking-widest font-semibold">Order Confirmed</span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-white">
            Thank you, {confirmedOrder.customerName}
          </h1>
          <p className="mt-2 text-sm text-neutral-300">
            Order <span className="font-mono text-[#D4AF37] font-semibold">{confirmedOrder.orderNumber}</span> has been recorded.
            Our Dhaka fulfillment team will dispatch via {confirmedOrder.courierName}.
          </p>

          {/* Auto-Generated Virtual Payment Receipt Banner */}
          <div className="mt-6 bg-[#0B0B0B] border border-[#D4AF37]/40 p-4 sm:p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ReceiptText className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-white">
                  Virtual Payment Receipt Ready · {confirmedOrder.orderNumber}
                </p>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Official Brelvano digital invoice ({confirmedOrder.paymentMethod} · {confirmedOrder.paymentStatus}). Download or save as PDF anytime.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setReceiptModalOpen(true)}
                className="px-3 py-2 border border-white/15 hover:border-[#D4AF37] text-xs text-white rounded-sm transition-colors"
              >
                View Receipt
              </button>
              <button
                type="button"
                onClick={() => printVirtualReceipt(receiptData, settings)}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm transition-colors"
              >
                <Printer className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => downloadVirtualReceipt(receiptData, settings)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Receipt</span>
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 py-5 border-y border-white/10 text-xs">
            <div>
              <p className="text-neutral-500">Order Number</p>
              <p className="font-mono text-white mt-1">{confirmedOrder.orderNumber}</p>
            </div>
            <div>
              <p className="text-neutral-500">Tracking Code</p>
              <p className="font-mono text-white mt-1">{confirmedOrder.trackingCode}</p>
            </div>
            <div>
              <p className="text-neutral-500">Payment</p>
              <p className="text-white mt-1">{confirmedOrder.paymentMethod}</p>
            </div>
            <div>
              <p className="text-neutral-500">Total Payable</p>
              <p className="font-mono text-[#D4AF37] font-semibold mt-1 tabular-nums">
                {formatBDT(confirmedOrder.totalAmount)}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {confirmedOrder.items
              .filter((item) => item.itemType !== 'combo')
              .map((item) => (
                <div key={item.variantId} className="flex items-center justify-between text-sm">
                  <span className="text-neutral-200">
                    {item.productName} ({item.color} / {item.size}) × {item.quantity}
                  </span>
                  <span className="font-mono text-white tabular-nums">{formatBDT(item.lineTotal)}</span>
                </div>
              ))}
            {(confirmedOrder.comboDetails || []).map((combo) => (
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
          </div>

          <p className="mt-6 text-xs text-neutral-400">
            Need help with delivery? Contact Brelvano at {settings.storePhone} or {settings.storeEmail}.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate(`/track-order?order=${confirmedOrder.orderNumber}`)}
              className="px-6 py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm"
            >
              Track This Order
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/shop')}
              className="px-6 py-3 border border-white/20 hover:border-[#D4AF37] text-white text-sm rounded-sm"
            >
              Continue Shopping
            </button>
          </div>
        </div>

        <VirtualReceiptModal
          receipt={receiptModalOpen ? receiptData : null}
          settings={settings}
          onClose={() => setReceiptModalOpen(false)}
        />
      </main>
    );
  }

  if (items.length === 0) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-semibold text-white">Your Shopping Bag Is Empty</h1>
        <p className="mt-2 text-sm text-neutral-400">Add items to your bag before checking out.</p>
        <button
          type="button"
          onClick={() => onNavigate('/shop')}
          className="mt-6 px-6 py-3 bg-[#D4AF37] text-[#0B0B0B] text-sm font-semibold rounded-sm"
        >
          Browse Collection
        </button>
      </main>
    );
  }

  const rawPaymentOptions: Array<{
    method: PaymentMethod;
    subtitle: string;
    gatewayReady: boolean;
  }> = [
    { method: 'Cash on Delivery', subtitle: 'Pay in cash upon delivery anywhere in Bangladesh', gatewayReady: true },
    {
      method: 'bKash',
      subtitle: integrations.bkashConfigured
        ? 'Official bKash tokenized checkout active'
        : 'Manual bKash merchant confirmation (API credentials pending in env)',
      gatewayReady: integrations.bkashConfigured,
    },
    {
      method: 'Nagad',
      subtitle: integrations.nagadConfigured
        ? 'Official Nagad gateway active'
        : 'Manual Nagad confirmation (API credentials pending in env)',
      gatewayReady: integrations.nagadConfigured,
    },
    {
      method: 'Card',
      subtitle: 'Visa / Mastercard / Amex debit or credit card (raw card data never stored)',
      gatewayReady: true,
    },
  ];
  const paymentOptions = rawPaymentOptions.filter((p) => settings.enabledPayments[p.method]);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 pb-20">
      <div className="mb-8">
        <p className="text-xs text-[#C5A059] uppercase tracking-widest">Secure Checkout</p>
        <h1 className="font-display text-3xl font-semibold text-white mt-1">
          Complete Your Brelvano Order
        </h1>
      </div>

      <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Left: Shipping & Payment */}
        <div className="lg:col-span-7 space-y-8">
          <section className="bg-[#141414] border border-white/10 p-6 sm:p-8 rounded-sm space-y-5">
            <h2 className="font-display text-lg font-semibold text-white">
              1. Shipping Information {customer ? '(Signed In)' : '(Guest Checkout)'}
            </h2>

            {customer && customer.addresses && customer.addresses.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-[#C5A059] uppercase tracking-wider">Saved Addresses</p>
                <div className="flex flex-wrap gap-2">
                  {customer.addresses.map((addr, idx) => (
                    <button
                      key={`${addr.streetAddress}-${idx}`}
                      type="button"
                      onClick={() => {
                        setFullName(addr.fullName);
                        setPhone(addr.phone);
                        setEmail(addr.email || email);
                        setDistrict(addr.district);
                        setArea(addr.area);
                        setStreetAddress(addr.streetAddress);
                        setPostalCode(addr.postalCode || '');
                      }}
                      className="px-3 py-1.5 text-xs bg-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] text-neutral-200 rounded-sm transition-colors text-left"
                    >
                      {addr.fullName} · {addr.area}, {addr.district}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="chk-name" className="block text-xs text-neutral-400 mb-1.5">
                  Full Name *
                </label>
                <input
                  id="chk-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
              <div>
                <label htmlFor="chk-phone" className="block text-xs text-neutral-400 mb-1.5">
                  Phone Number *
                </label>
                <input
                  id="chk-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+880 1XXX-XXXXXX"
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="chk-email" className="block text-xs text-neutral-400 mb-1.5">
                Email Address *
              </label>
              <input
                id="chk-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
              />
            </div>

            <div>
              <span className="block text-xs text-neutral-400 mb-2">
                Delivery Zone &amp; Charge *
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleDistrictChange('Dhaka')}
                  aria-pressed={district === 'Dhaka'}
                  className={`flex items-center justify-between px-4 py-3 border rounded-sm text-left transition-colors ${
                    district === 'Dhaka'
                      ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-white'
                      : 'border-white/15 bg-[#0B0B0B] text-neutral-300 hover:border-white/30'
                  }`}
                >
                  <div>
                    <p className="text-xs font-semibold text-white">Inside Dhaka</p>
                    <p className="text-[11px] text-neutral-400">Dhaka Metro Delivery</p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#D4AF37]">
                    +{formatBDT(settings.insideDhakaCharge)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (district === 'Dhaka') handleDistrictChange('Chattogram');
                  }}
                  aria-pressed={district !== 'Dhaka'}
                  className={`flex items-center justify-between px-4 py-3 border rounded-sm text-left transition-colors ${
                    district !== 'Dhaka'
                      ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-white'
                      : 'border-white/15 bg-[#0B0B0B] text-neutral-300 hover:border-white/30'
                  }`}
                >
                  <div>
                    <p className="text-xs font-semibold text-white">Outside Dhaka</p>
                    <p className="text-[11px] text-neutral-400">Nationwide Courier</p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#D4AF37]">
                    +{formatBDT(settings.outsideDhakaCharge)}
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="chk-district" className="block text-xs text-neutral-400 mb-1.5">
                  District *
                </label>
                <select
                  id="chk-district"
                  value={district}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                >
                  {Object.keys(BANGLADESH_DISTRICTS).map((d) => (
                    <option key={d} value={d}>
                      {d} ({d === 'Dhaka' ? `Inside Dhaka +${formatBDT(settings.insideDhakaCharge)}` : `Outside Dhaka +${formatBDT(settings.outsideDhakaCharge)}`})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="chk-area" className="block text-xs text-neutral-400 mb-1.5">
                  Area / Thana *
                </label>
                <select
                  id="chk-area"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                >
                  {areasForDistrict.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="chk-street" className="block text-xs text-neutral-400 mb-1.5">
                  Street / House / Apartment *
                </label>
                <input
                  id="chk-street"
                  type="text"
                  required
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  placeholder="House, Road, Block"
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
              <div>
                <label htmlFor="chk-postal" className="block text-xs text-neutral-400 mb-1.5">
                  Postal Code
                </label>
                <input
                  id="chk-postal"
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-neutral-300 pt-1">
              <input
                type="checkbox"
                checked={sameBilling}
                onChange={(e) => setSameBilling(e.target.checked)}
                className="accent-[#D4AF37]"
              />
              <span>Billing address matches shipping address</span>
            </label>

            {!sameBilling && (
              <div>
                <label htmlFor="chk-billing" className="block text-xs text-neutral-400 mb-1.5">
                  Billing Street Address
                </label>
                <input
                  id="chk-billing"
                  type="text"
                  value={billingAddressText}
                  onChange={(e) => setBillingAddressText(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
            )}

            <div>
              <label htmlFor="chk-note" className="block text-xs text-neutral-400 mb-1.5">
                Delivery Instructions / Order Note (Optional)
              </label>
              <textarea
                id="chk-note"
                rows={2}
                maxLength={500}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="e.g. Call before arrival, gift wrapping request, or gate code"
                className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2 text-sm text-white rounded-sm"
              />
            </div>
          </section>

          <section className="bg-[#141414] border border-white/10 p-6 sm:p-8 rounded-sm space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">2. Payment Method</h2>
            <div className="space-y-3">
              {paymentOptions.map((opt) => (
                <label
                  key={opt.method}
                  className={`flex items-start gap-3 p-4 border rounded-sm cursor-pointer transition-colors ${
                    paymentMethod === opt.method
                      ? 'border-[#D4AF37] bg-[#D4AF37]/10'
                      : 'border-white/10 bg-[#0B0B0B] hover:border-white/25'
                  }`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={opt.method}
                    checked={paymentMethod === opt.method}
                    onChange={() => setPaymentMethod(opt.method)}
                    className="mt-1 accent-[#D4AF37]"
                  />
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white">{opt.method}</span>
                      <span className="text-[11px] text-neutral-400">
                        {opt.gatewayReady ? 'Live Ready' : 'Reference Mode'}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400 mt-1">{opt.subtitle}</p>
                  </div>
                </label>
              ))}
            </div>

            {(paymentMethod === 'bKash' || paymentMethod === 'Nagad' || paymentMethod === 'Card') && (
              <div className="pt-2">
                <label htmlFor="pay-ref" className="block text-xs text-neutral-400 mb-1.5">
                  {paymentMethod === 'Card'
                    ? 'Card Authorization / Transaction Reference * (Do NOT enter card number)'
                    : `${paymentMethod} Transaction Reference * (Merchant ${settings.storePhone})`}
                </label>
                <input
                  id="pay-ref"
                  type="text"
                  required
                  minLength={6}
                  maxLength={120}
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder={
                    paymentMethod === 'Card'
                      ? 'e.g. AUTH-8F42KL91 (Gateway Reference ID)'
                      : 'e.g. TrxID 9G42KL88'
                  }
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
            )}

            <div className="p-3.5 bg-[#0B0B0B] border border-white/10 rounded-sm flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-neutral-300">
                Delivery Charge ({shipping.zone}) added to {paymentMethod}:
              </span>
              <span className="font-mono font-semibold text-[#D4AF37] tabular-nums">
                {shipping.freeShippingApplied ? 'Free (৳0)' : `+${formatBDT(shipping.charge)}`} · Total Payable: {formatBDT(grandTotal)}
              </span>
            </div>

            <p className="text-xs text-neutral-500 flex items-center gap-2 pt-1">
              <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Brelvano never stores raw card numbers. Digital transactions use official gateway handshakes.</span>
            </p>
          </section>
        </div>

        {/* Right: Order Summary */}
        <aside className="lg:col-span-5">
          <div className="bg-[#141414] border border-white/10 p-6 sm:p-8 rounded-sm lg:sticky lg:top-24 space-y-6">
            <h2 className="font-display text-lg font-semibold text-white">Order Summary</h2>

            <div className="space-y-4 max-h-72 overflow-y-auto pr-1">
              {items.map((item) => (
                <div key={item.variantId} className="flex items-center gap-3.5">
                  <div className="w-14 h-14 bg-[#0B0B0B] border border-white/10 rounded-sm overflow-hidden shrink-0">
                    <SafeImage src={item.image} alt={item.productName} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-white truncate">
                      {item.itemType === 'combo' && (
                        <span className="text-[#D4AF37] font-semibold mr-1">[Bundle]</span>
                      )}
                      {item.productName}
                    </p>
                    <p className="text-xs text-neutral-400 truncate">
                      {item.itemType === 'combo' && item.comboComponentsLabel
                        ? `${item.comboComponentsLabel} · Qty ${item.quantity}`
                        : `${item.color} · ${item.size} × ${item.quantity}`}
                    </p>
                  </div>
                  <span className="font-mono text-sm text-white tabular-nums">
                    {formatBDT(item.unitPrice * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            {/* Coupon (Optional) */}
            <div className="pt-4 border-t border-white/10">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="chk-coupon" className="block text-xs text-neutral-300">
                  Promo Code <span className="text-neutral-500">(Optional)</span>
                </label>
                <span className="text-[11px] text-neutral-500">Try BRELVANO10</span>
              </div>
              <div className="flex gap-2">
                <input
                  id="chk-coupon"
                  type="text"
                  value={couponInput}
                  onChange={(e) => {
                    const nextVal = e.target.value.toUpperCase();
                    setCouponInput(nextVal);
                    if (couponError) setCouponError('');
                    if (!nextVal.trim() && appliedCoupon) setAppliedCoupon(null);
                  }}
                  placeholder="Optional coupon code"
                  className="flex-1 bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2 text-xs font-mono text-white rounded-sm"
                />
                <button
                  type="button"
                  onClick={handleApplyCoupon}
                  disabled={!couponInput.trim()}
                  className="px-4 py-2 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] disabled:opacity-40 border border-white/15 text-xs font-medium text-white rounded-sm whitespace-nowrap transition-colors"
                >
                  Apply
                </button>
              </div>
              {!appliedCoupon && !couponError && (
                <p className="mt-1.5 text-[11px] text-neutral-500">
                  No promo code needed — leave blank to place your order directly.
                </p>
              )}
              {appliedCoupon && (
                <div className="mt-2 flex items-center justify-between text-xs text-emerald-400">
                  <span className="flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" />
                    <span>
                      Code {appliedCoupon.code} applied (-{formatBDT(appliedCoupon.discount)})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponInput('');
                      setCouponError('');
                    }}
                    className="text-[11px] text-neutral-400 hover:text-white underline"
                  >
                    Remove
                  </button>
                </div>
              )}
              {couponError && <p className="mt-2 text-xs text-red-400">{couponError}</p>}
            </div>

            {/* Totals */}
            <div className="pt-4 border-t border-white/10 space-y-2.5 text-sm">
              <div className="flex justify-between text-neutral-300">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatBDT(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-emerald-400">
                  <span>Discount ({appliedCoupon?.code})</span>
                  <span className="font-mono tabular-nums">-{formatBDT(discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-neutral-300">
                <span>Delivery Charge ({shipping.zone})</span>
                <span className="font-mono tabular-nums text-white">
                  {shipping.freeShippingApplied ? 'Free' : `+${formatBDT(shipping.charge)}`}
                </span>
              </div>
              <div className="pt-3 border-t border-white/10 flex justify-between text-base font-semibold text-white">
                <span>Total (incl. Delivery)</span>
                <span className="font-mono text-[#D4AF37] tabular-nums">{formatBDT(grandTotal)}</span>
              </div>
            </div>

            {error && <p className="text-xs text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm transition-colors disabled:opacity-50"
            >
              {submitting ? 'Confirming Order...' : `Place Order · ${formatBDT(grandTotal)}`}
            </button>

            <div className="flex items-center gap-2 text-xs text-neutral-500">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Support: {settings.storePhone} · {settings.storeEmail}</span>
            </div>
          </div>
        </aside>
      </form>
    </main>
  );
}
