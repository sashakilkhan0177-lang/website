import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  Search,
  ShieldAlert,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBDT, hasPermission } from '../../shared/commerce';
import type {
  AdminRole,
  InventoryAdjustment,
  Order,
  OrderStatus,
  OrderStatusHistoryRecord,
  PaymentMethod,
  PaymentStatus,
} from '../../shared/types';

const ALL_STATUSES: OrderStatus[] = [
  'New',
  'Pending',
  'Confirmed',
  'Processing',
  'Packed',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
  'Returned',
  'Refunded',
];

const PAYMENT_STATUS_FILTERS: Array<'All' | PaymentStatus> = [
  'All',
  'Pending Verification',
  'Paid',
  'Unpaid',
  'Failed',
  'Refunded',
];

const PAYMENT_METHOD_FILTERS: Array<'All' | PaymentMethod> = [
  'All',
  'Cash on Delivery',
  'bKash',
  'Nagad',
  'Card',
];

interface InventoryItem {
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  color: string;
  colorHex: string;
  size: string;
  stock: number;
  status: 'In Stock' | 'Low Stock' | 'Out of Stock';
}

interface OrdersInventoryTabProps {
  initialSection?: 'orders' | 'inventory';
  adminRole?: AdminRole;
  onRefreshStorefront: () => Promise<void>;
}

export function OrdersInventoryTab({
  initialSection = 'orders',
  adminRole = 'Super Admin',
  onRefreshStorefront,
}: OrdersInventoryTabProps) {
  const canReadOrders = hasPermission(adminRole, 'orders:read');
  const canWriteOrders = hasPermission(adminRole, 'orders:write');
  const canVerifyPayments = hasPermission(adminRole, 'payments:verify');
  const canManageInventory = hasPermission(adminRole, 'inventory:write');

  const [section, setSection] = useState<'orders' | 'inventory'>(
    initialSection === 'inventory' && canManageInventory ? 'inventory' : 'orders',
  );
  const [orders, setOrders] = useState<Order[]>([]);
  const [statusFilter, setStatusFilter] = useState<'All' | OrderStatus>('All');
  const [paymentFilter, setPaymentFilter] = useState<'All' | PaymentStatus>('All');
  const [methodFilter, setMethodFilter] = useState<'All' | PaymentMethod>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'highest' | 'lowest'>('newest');

  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [adjustments, setAdjustments] = useState<InventoryAdjustment[]>([]);
  const [feedback, setFeedback] = useState('');
  const [lastEmailDispatch, setLastEmailDispatch] = useState<{
    provider: 'resend';
    sent: boolean;
    recipient: string;
    subject: string;
    status: 'Dispatched' | 'Failed' | 'Logged';
    messageId?: string;
    error?: string;
  } | null>(null);

  // Payment Verification Modal state
  const [inspectingOrder, setInspectingOrder] = useState<Order | null>(null);
  const [verifiedRefDraft, setVerifiedRefDraft] = useState('');
  const [paymentNoteDraft, setPaymentNoteDraft] = useState('');
  const [paymentActionError, setPaymentActionError] = useState('');
  const [verifyingPayment, setVerifyingPayment] = useState(false);

  // Rich Order Detail Drawer state
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [detailHistoryRecords, setDetailHistoryRecords] = useState<OrderStatusHistoryRecord[]>([]);
  const [editStatus, setEditStatus] = useState<OrderStatus>('New');
  const [editCourier, setEditCourier] = useState('');
  const [editTrackingCode, setEditTrackingCode] = useState('');
  const [editTrackingUrl, setEditTrackingUrl] = useState('');
  const [editEta, setEditEta] = useState('');
  const [editInternalNote, setEditInternalNote] = useState('');
  const [editStatusNote, setEditStatusNote] = useState('');
  const [savingDetail, setSavingDetail] = useState(false);

  const loadOrders = () => {
    if (!canReadOrders) return Promise.resolve();
    const qs = new URLSearchParams();
    if (statusFilter !== 'All') qs.set('status', statusFilter);
    if (paymentFilter !== 'All') qs.set('paymentStatus', paymentFilter);
    if (methodFilter !== 'All') qs.set('paymentMethod', methodFilter);
    if (searchQuery.trim()) qs.set('search', searchQuery.trim());
    if (dateFrom) qs.set('from', new Date(dateFrom).toISOString());
    if (dateTo) qs.set('to', new Date(`${dateTo}T23:59:59`).toISOString());
    if (sortOrder !== 'newest') qs.set('sort', sortOrder);

    return apiFetch<{ orders: Order[] }>(
      `/api/admin/orders${qs.toString() ? `?${qs.toString()}` : ''}`,
      { auth: 'admin' },
    ).then((r) => {
      setOrders(r.orders);
      setInspectingOrder((prev) =>
        prev ? r.orders.find((o) => o.id === prev.id) || prev : null,
      );
    });
  };

  const loadInventory = () =>
    canManageInventory && hasPermission(adminRole, 'analytics:read')
      ? apiFetch<{ items: InventoryItem[]; adjustments: InventoryAdjustment[] }>(
          '/api/admin/inventory',
          { auth: 'admin' },
        ).then((r) => {
          setInventory(r.items);
          setAdjustments(r.adjustments);
        })
      : Promise.resolve();

  useEffect(() => {
    setSection(initialSection === 'inventory' && canManageInventory ? 'inventory' : 'orders');
  }, [initialSection, canManageInventory]);

  useEffect(() => {
    loadOrders().catch(() => {});
  }, [adminRole, statusFilter, paymentFilter, methodFilter, dateFrom, dateTo, sortOrder]);

  useEffect(() => {
    loadInventory().catch(() => {});
  }, [adminRole]);

  const openOrderDetail = async (order: Order) => {
    setDetailOrder(order);
    setEditStatus(order.status);
    setEditCourier(order.courierName || '');
    setEditTrackingCode(order.trackingCode || '');
    setEditTrackingUrl(order.trackingUrl || '');
    setEditEta(order.estimatedDeliveryDate ? order.estimatedDeliveryDate.slice(0, 10) : '');
    setEditInternalNote(order.internalNote || '');
    setEditStatusNote('');
    setDetailHistoryRecords([]);
    try {
      const res = await apiFetch<{
        order: Order;
        statusRecords: OrderStatusHistoryRecord[];
      }>(`/api/admin/orders/${order.id}`, { auth: 'admin' });
      setDetailOrder(res.order);
      setDetailHistoryRecords(res.statusRecords || []);
    } catch {
      // keep initial summary if detail fetch fails
    }
  };

  const handleStatusChange = async (orderId: string, status: OrderStatus) => {
    setFeedback('');
    setLastEmailDispatch(null);
    try {
      const res = await apiFetch<{
        order: Order;
        emailDispatched?: {
          provider: 'resend';
          sent: boolean;
          recipient: string;
          subject: string;
          status: 'Dispatched' | 'Failed' | 'Logged';
          messageId?: string;
          error?: string;
        } | null;
      }>(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        auth: 'admin',
        body: JSON.stringify({ status }),
      });
      await Promise.all([loadOrders(), loadInventory(), onRefreshStorefront()]);
      if (detailOrder?.id === orderId) {
        await openOrderDetail(res.order);
      }
      if (res.emailDispatched) {
        setLastEmailDispatch(res.emailDispatched);
        setFeedback(
          `Order updated to ${status} · Resend email ${res.emailDispatched.status.toLowerCase()} for ${res.emailDispatched.recipient}.`,
        );
      } else {
        setFeedback(`Order status updated to ${status}.`);
      }
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleSaveOrderDetail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailOrder) return;
    setSavingDetail(true);
    setFeedback('');
    try {
      const res = await apiFetch<{
        order: Order;
        emailDispatched?: {
          provider: 'resend';
          sent: boolean;
          recipient: string;
          subject: string;
          status: 'Dispatched' | 'Failed' | 'Logged';
          messageId?: string;
          error?: string;
        } | null;
      }>(`/api/admin/orders/${detailOrder.id}/status`, {
        method: 'PATCH',
        auth: 'admin',
        body: JSON.stringify({
          status: editStatus,
          courierName: editCourier.trim() || undefined,
          trackingCode: editTrackingCode.trim() || undefined,
          trackingUrl: editTrackingUrl.trim() || undefined,
          estimatedDeliveryDate: editEta ? editEta : null,
          internalNote: editInternalNote.trim(),
          note: editStatusNote.trim() || undefined,
        }),
      });
      if (res.emailDispatched) setLastEmailDispatch(res.emailDispatched);
      setFeedback(`Saved fulfillment & tracking details for ${res.order.orderNumber}.`);
      await Promise.all([loadOrders(), loadInventory(), onRefreshStorefront()]);
      await openOrderDetail(res.order);
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setSavingDetail(false);
    }
  };

  const handleExportCsv = () => {
    const csvCell = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Order Number',
      'Created At',
      'Customer',
      'Phone',
      'Email',
      'Status',
      'Payment Method',
      'Payment Status',
      'Subtotal',
      'Discount',
      'Delivery',
      'Total',
      'Courier',
      'Tracking Code',
    ];
    const rows = orders.map((o) => [
      o.orderNumber,
      o.createdAt,
      o.customerName,
      o.customerPhone,
      o.customerEmail,
      o.status,
      o.paymentMethod,
      o.paymentStatus,
      o.subtotal,
      o.discountAmount,
      o.deliveryCharge,
      o.totalAmount,
      o.courierName,
      o.trackingCode,
    ]);
    const csv = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join(
      '\n',
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brelvano-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const openPaymentModal = (order: Order) => {
    setInspectingOrder(order);
    setVerifiedRefDraft(order.paymentReference || '');
    setPaymentNoteDraft('');
    setPaymentActionError('');
  };

  const handleVerifyPaymentAction = async (action: 'verify' | 'reject') => {
    if (!inspectingOrder) return;
    setVerifyingPayment(true);
    setPaymentActionError('');
    setFeedback('');
    try {
      const res = await apiFetch<{ order: Order }>(
        `/api/admin/orders/${inspectingOrder.id}/payment`,
        {
          method: 'PATCH',
          auth: 'admin',
          body: JSON.stringify({
            action,
            verifiedReference: verifiedRefDraft.trim() || undefined,
            note: paymentNoteDraft.trim() || undefined,
          }),
        },
      );
      setInspectingOrder(res.order);
      if (detailOrder?.id === res.order.id) setDetailOrder(res.order);
      setFeedback(
        action === 'verify'
          ? `Payment verified (Paid) for ${res.order.orderNumber}.`
          : `Payment rejected (${res.order.paymentStatus}) for ${res.order.orderNumber}.`,
      );
      await Promise.all([loadOrders(), onRefreshStorefront()]);
    } catch (err) {
      setPaymentActionError((err as Error).message);
    } finally {
      setVerifyingPayment(false);
    }
  };

  const handleAdjustStock = async (item: InventoryItem, delta: number) => {
    setFeedback('');
    try {
      await apiFetch('/api/admin/inventory/adjust', {
        method: 'POST',
        auth: 'admin',
        body: JSON.stringify({
          productId: item.productId,
          variantId: item.variantId,
          delta,
          reason: delta > 0 ? 'Warehouse restock' : 'Stock audit correction',
        }),
      });
      await Promise.all([loadInventory(), onRefreshStorefront()]);
      setFeedback(`Adjusted ${item.sku} by ${delta > 0 ? `+${delta}` : delta}.`);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const pendingVerificationCount = orders.filter(
    (o) => o.paymentStatus === 'Pending Verification',
  ).length;
  const lowStockCount = inventory.filter((i) => i.status === 'Low Stock').length;
  const outOfStockCount = inventory.filter((i) => i.status === 'Out of Stock').length;

  const paymentBadgeClass = (st: PaymentStatus) => {
    switch (st) {
      case 'Paid':
        return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
      case 'Pending Verification':
        return 'text-amber-300 border-amber-500/30 bg-amber-500/10';
      case 'Failed':
        return 'text-red-400 border-red-500/30 bg-red-500/10';
      case 'Refunded':
        return 'text-neutral-300 border-white/20 bg-white/5';
      default:
        return 'text-neutral-300 border-white/15 bg-[#0B0B0B]';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          {canReadOrders && (
            <button
              type="button"
              onClick={() => setSection('orders')}
              className={`px-4 py-2 text-xs font-medium rounded-sm ${
                section === 'orders'
                  ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                  : 'bg-[#141414] text-neutral-300 border border-white/10'
              }`}
            >
              Orders ({orders.length})
              {pendingVerificationCount > 0 ? ` · ${pendingVerificationCount} Unverified` : ''}
            </button>
          )}
          {canManageInventory && (
            <button
              type="button"
              onClick={() => setSection('inventory')}
              className={`px-4 py-2 text-xs font-medium rounded-sm ${
                section === 'inventory'
                  ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                  : 'bg-[#141414] text-neutral-300 border border-white/10'
              }`}
            >
              Quick Stock ({lowStockCount} Low · {outOfStockCount} Out)
            </button>
          )}
        </div>
        {feedback && <span className="text-xs text-[#D4AF37]">{feedback}</span>}
      </div>

      {lastEmailDispatch && (
        <div
          className={`p-3.5 rounded-sm flex flex-wrap items-center justify-between gap-3 border ${
            lastEmailDispatch.status === 'Dispatched'
              ? 'bg-emerald-500/10 border-emerald-500/30'
              : lastEmailDispatch.status === 'Failed'
                ? 'bg-red-500/10 border-red-500/30'
                : 'bg-amber-500/10 border-amber-500/30'
          }`}
        >
          <div className="text-xs">
            <p
              className={`font-semibold ${
                lastEmailDispatch.status === 'Dispatched'
                  ? 'text-emerald-400'
                  : lastEmailDispatch.status === 'Failed'
                    ? 'text-red-400'
                    : 'text-amber-400'
              }`}
            >
              Resend Email {lastEmailDispatch.status} →{' '}
              <span className="font-mono">{lastEmailDispatch.recipient}</span>
            </p>
            <p className="text-neutral-300 mt-0.5">{lastEmailDispatch.subject}</p>
            {lastEmailDispatch.messageId && (
              <p className="text-[11px] text-neutral-400 font-mono mt-0.5">
                Resend ID: {lastEmailDispatch.messageId}
              </p>
            )}
            {lastEmailDispatch.error && (
              <p className="text-[11px] text-neutral-400 mt-0.5">{lastEmailDispatch.error}</p>
            )}
          </div>
          <span className="px-2.5 py-1 bg-[#0B0B0B] border border-white/10 text-[11px] font-mono text-neutral-300 rounded-sm">
            Provider: Resend API
          </span>
        </div>
      )}

      {section === 'orders' ? (
        <>
          {/* Search, Date Range, Payment Method, Sort & CSV Export */}
          <div className="bg-[#141414] border border-white/10 p-4 rounded-sm space-y-3 text-xs">
            <div className="flex flex-wrap items-end gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadOrders().catch(() => {});
                }}
                className="flex items-center gap-2 flex-1 min-w-[220px]"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search Order #, customer name, phone, email..."
                    aria-label="Search orders"
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] pl-9 pr-3 py-2 text-white rounded-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-2 border border-white/15 hover:border-[#D4AF37] text-white rounded-sm"
                >
                  Search
                </button>
              </form>

              <div>
                <label htmlFor="ord-from" className="block text-[11px] text-neutral-400 mb-1">
                  From
                </label>
                <input
                  id="ord-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="bg-[#0B0B0B] border border-white/15 px-2.5 py-1.5 text-white rounded-sm"
                />
              </div>

              <div>
                <label htmlFor="ord-to" className="block text-[11px] text-neutral-400 mb-1">
                  To
                </label>
                <input
                  id="ord-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="bg-[#0B0B0B] border border-white/15 px-2.5 py-1.5 text-white rounded-sm"
                />
              </div>

              <div>
                <label htmlFor="ord-method" className="block text-[11px] text-neutral-400 mb-1">
                  Method
                </label>
                <select
                  id="ord-method"
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value as 'All' | PaymentMethod)}
                  className="bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                >
                  {PAYMENT_METHOD_FILTERS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ord-sort" className="block text-[11px] text-neutral-400 mb-1">
                  Sort
                </label>
                <select
                  id="ord-sort"
                  value={sortOrder}
                  onChange={(e) =>
                    setSortOrder(e.target.value as 'newest' | 'oldest' | 'highest' | 'lowest')
                  }
                  className="bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-white rounded-sm"
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="highest">Highest Total</option>
                  <option value="lowest">Lowest Total</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/15 hover:border-[#D4AF37] text-white rounded-sm"
              >
                <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {(['All', ...ALL_STATUSES] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs rounded-sm border transition-colors ${
                    statusFilter === st
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37] font-semibold'
                      : 'border-white/10 bg-[#0B0B0B] text-neutral-400 hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-neutral-400 mr-1">Payment:</span>
              {PAYMENT_STATUS_FILTERS.map((pst) => (
                <button
                  key={pst}
                  type="button"
                  onClick={() => setPaymentFilter(pst)}
                  className={`px-2.5 py-1 text-[11px] rounded-sm border transition-colors ${
                    paymentFilter === pst
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37] font-semibold'
                      : 'border-white/10 bg-[#0B0B0B] text-neutral-400 hover:text-white'
                  }`}
                >
                  {pst}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4">Order #</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Items &amp; Bundles</th>
                    <th className="py-3 px-3">Zone / Courier</th>
                    <th className="py-3 px-3">Payment &amp; Verification</th>
                    <th className="py-3 px-3 text-right">Total</th>
                    <th className="py-3 px-4">Update Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-neutral-400">
                        No orders match the current filters.
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr key={o.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => openOrderDetail(o)}
                            className="font-mono text-[#D4AF37] hover:underline font-semibold text-left"
                          >
                            {o.orderNumber}
                          </button>
                          <p className="text-[11px] text-neutral-500">
                            {new Date(o.createdAt).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="py-3 px-3">
                          <p className="text-white font-medium">{o.customerName}</p>
                          <p className="text-[11px] text-neutral-500">{o.customerPhone}</p>
                        </td>
                        <td className="py-3 px-3 text-neutral-300 max-w-xs">
                          <p className="truncate">
                            {o.items
                              .map((i) => `${i.productName} (${i.color}/${i.size}) ×${i.quantity}`)
                              .join(', ')}
                          </p>
                          {o.comboDetails && o.comboDetails.length > 0 && (
                            <p className="text-[11px] text-[#D4AF37] truncate">
                              Bundles:{' '}
                              {o.comboDetails
                                .map((c) => `${c.comboName} ×${c.quantity}`)
                                .join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 text-neutral-300">
                          <p>{o.courierName}</p>
                          <p className="text-[11px] text-neutral-500 font-mono">{o.trackingCode}</p>
                        </td>
                        <td className="py-3 px-3 text-neutral-300 space-y-1">
                          <p className="text-white">{o.paymentMethod}</p>
                          <span
                            className={`inline-block px-2 py-0.5 text-[10px] border rounded-sm font-medium ${paymentBadgeClass(
                              o.paymentStatus,
                            )}`}
                          >
                            {o.paymentStatus}
                          </span>
                          {o.paymentReference && (
                            <p className="text-[10px] font-mono text-neutral-400 truncate max-w-[150px]">
                              Ref: {o.paymentReference}
                            </p>
                          )}
                          {canVerifyPayments && (
                            <div>
                              <button
                                type="button"
                                onClick={() => openPaymentModal(o)}
                                className="mt-1 inline-flex items-center gap-1 px-2 py-1 border border-[#D4AF37]/40 hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-[11px] text-[#D4AF37] rounded-sm transition-colors"
                              >
                                <CreditCard className="w-3 h-3" />
                                <span>
                                  {o.paymentStatus === 'Paid' ? 'Audit Payment' : 'Verify Payment'}
                                </span>
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-white font-semibold">
                          {formatBDT(o.totalAmount)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            <select
                              aria-label={`Status for ${o.orderNumber}`}
                              disabled={!canWriteOrders}
                              value={o.status}
                              onChange={(e) => handleStatusChange(o.id, e.target.value as OrderStatus)}
                              className="bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-2.5 py-1.5 text-xs text-white rounded-sm disabled:opacity-50"
                            >
                              {ALL_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => openOrderDetail(o)}
                              aria-label={`View details for ${o.orderNumber}`}
                              className="p-1.5 border border-white/15 hover:border-[#D4AF37] text-neutral-300 hover:text-white rounded-sm"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Rich Order Details Drawer */}
          {detailOrder && (
            <div
              className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex justify-end"
              onClick={(e) => {
                if (e.target === e.currentTarget) setDetailOrder(null);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`Order Details ${detailOrder.orderNumber}`}
                className="w-full max-w-3xl bg-[#0B0B0B] border-l border-[#D4AF37]/40 h-full overflow-y-auto p-6 space-y-6 text-xs"
              >
                <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
                  <div>
                    <p className="text-[11px] text-[#C5A059] uppercase tracking-widest">
                      Order Fulfillment &amp; Audit Dossier
                    </p>
                    <h3 className="font-display text-2xl font-semibold text-white mt-0.5">
                      {detailOrder.orderNumber} · {formatBDT(detailOrder.totalAmount)}
                    </h3>
                    <p className="text-neutral-400 mt-1">
                      Placed {new Date(detailOrder.createdAt).toLocaleString()}
                      {detailOrder.shippedAt
                        ? ` · Shipped ${new Date(detailOrder.shippedAt).toLocaleString()}`
                        : ''}
                      {detailOrder.deliveredAt
                        ? ` · Delivered ${new Date(detailOrder.deliveredAt).toLocaleString()}`
                        : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailOrder(null)}
                    aria-label="Close order detail drawer"
                    className="p-2 text-neutral-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Customer & Shipping */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-[#141414] border border-white/10 p-4 rounded-sm space-y-1">
                    <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">Customer</p>
                    <p className="text-sm font-semibold text-white">{detailOrder.customerName}</p>
                    <p className="font-mono text-neutral-300">{detailOrder.customerPhone}</p>
                    <p className="text-neutral-300">{detailOrder.customerEmail}</p>
                    {detailOrder.customerNote && (
                      <p className="pt-2 text-amber-300">Note: {detailOrder.customerNote}</p>
                    )}
                  </div>
                  <div className="bg-[#141414] border border-white/10 p-4 rounded-sm space-y-1">
                    <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">
                      Shipping ({detailOrder.deliveryZone})
                    </p>
                    <p className="text-white">{detailOrder.shippingAddress.streetAddress}</p>
                    <p className="text-neutral-300">
                      {detailOrder.shippingAddress.area}, {detailOrder.shippingAddress.district}{' '}
                      {detailOrder.shippingAddress.postalCode}
                    </p>
                    <p className="text-neutral-400 pt-1">
                      Payment: {detailOrder.paymentMethod} ({detailOrder.paymentStatus})
                    </p>
                  </div>
                </div>

                {/* Items & Bundle Breakdown */}
                <div className="bg-[#141414] border border-white/10 p-4 rounded-sm space-y-3">
                  <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">
                    Line Items &amp; Bundle Decomposition
                  </p>
                  <div className="space-y-2 divide-y divide-white/10">
                    {(detailOrder.comboDetails || []).map((c) => (
                      <div key={c.comboId} className="pt-2 first:pt-0 flex justify-between gap-4">
                        <div>
                          <p className="text-white font-semibold">
                            <span className="text-[#D4AF37]">[Bundle]</span> {c.comboName} ×{' '}
                            {c.quantity}
                          </p>
                          <p className="text-[11px] text-neutral-400">
                            {c.components
                              .map((comp) => `${comp.productName} (${comp.sku}) ×${comp.totalQuantity}`)
                              .join(' · ')}
                          </p>
                        </div>
                        <span className="font-mono text-white">{formatBDT(c.lineTotal)}</span>
                      </div>
                    ))}
                    {detailOrder.items
                      .filter((i) => i.itemType !== 'combo')
                      .map((i) => (
                        <div key={i.variantId} className="pt-2 first:pt-0 flex justify-between gap-4">
                          <div>
                            <p className="text-white">{i.productName}</p>
                            <p className="text-[11px] font-mono text-neutral-400">
                              {i.sku} · {i.color}/{i.size} × {i.quantity}
                            </p>
                          </div>
                          <span className="font-mono text-white">{formatBDT(i.lineTotal)}</span>
                        </div>
                      ))}
                  </div>
                  <div className="pt-3 border-t border-white/10 space-y-1 text-right font-mono">
                    <p className="text-neutral-400">Subtotal: {formatBDT(detailOrder.subtotal)}</p>
                    {detailOrder.discountAmount > 0 && (
                      <p className="text-emerald-400">
                        Discount{detailOrder.couponCode ? ` (${detailOrder.couponCode})` : ''}: -
                        {formatBDT(detailOrder.discountAmount)}
                      </p>
                    )}
                    <p className="text-neutral-400">
                      Delivery: {formatBDT(detailOrder.deliveryCharge)}
                    </p>
                    <p className="text-sm font-semibold text-[#D4AF37]">
                      Grand Total: {formatBDT(detailOrder.totalAmount)}
                    </p>
                  </div>
                </div>

                {/* Fulfillment & Tracking Editor */}
                {canWriteOrders && (
                  <form
                    onSubmit={handleSaveOrderDetail}
                    className="bg-[#141414] border border-[#D4AF37]/35 p-4 rounded-sm space-y-3"
                  >
                    <div className="flex items-center gap-2 text-[#D4AF37] font-semibold uppercase tracking-wider">
                      <Truck className="w-4 h-4" />
                      <span>Fulfillment, Courier &amp; Internal Notes</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="od-status" className="block text-neutral-400 mb-1">
                          Status
                        </label>
                        <select
                          id="od-status"
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as OrderStatus)}
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                        >
                          {ALL_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="od-courier" className="block text-neutral-400 mb-1">
                          Courier Name
                        </label>
                        <input
                          id="od-courier"
                          type="text"
                          value={editCourier}
                          onChange={(e) => setEditCourier(e.target.value)}
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="od-track" className="block text-neutral-400 mb-1">
                          Tracking Code
                        </label>
                        <input
                          id="od-track"
                          type="text"
                          value={editTrackingCode}
                          onChange={(e) => setEditTrackingCode(e.target.value)}
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="od-url" className="block text-neutral-400 mb-1">
                          Courier Tracking URL
                        </label>
                        <input
                          id="od-url"
                          type="url"
                          value={editTrackingUrl}
                          onChange={(e) => setEditTrackingUrl(e.target.value)}
                          placeholder="https://steadfast.com.bd/t/..."
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="od-eta" className="block text-neutral-400 mb-1">
                          Estimated Delivery Date
                        </label>
                        <input
                          id="od-eta"
                          type="date"
                          value={editEta}
                          onChange={(e) => setEditEta(e.target.value)}
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="od-intnote" className="block text-neutral-400 mb-1">
                          Internal Admin Note
                        </label>
                        <input
                          id="od-intnote"
                          type="text"
                          value={editInternalNote}
                          onChange={(e) => setEditInternalNote(e.target.value)}
                          placeholder="Private warehouse or courier remark"
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="od-statnote" className="block text-neutral-400 mb-1">
                          Timeline Entry Note
                        </label>
                        <input
                          id="od-statnote"
                          type="text"
                          value={editStatusNote}
                          onChange={(e) => setEditStatusNote(e.target.value)}
                          placeholder="Note saved in status history"
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingDetail}
                        className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
                      >
                        {savingDetail ? 'Saving...' : 'Save Fulfillment & Tracking'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Status History Timeline */}
                <div className="bg-[#141414] border border-white/10 p-4 rounded-sm space-y-3">
                  <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">
                    Status Audit Timeline
                  </p>
                  <div className="space-y-2.5 divide-y divide-white/10">
                    {(detailHistoryRecords.length > 0
                      ? detailHistoryRecords
                      : detailOrder.statusHistory
                    ).map((entry, idx) => (
                      <div key={idx} className="pt-2.5 first:pt-0 space-y-0.5">
                        <div className="flex justify-between">
                          <span className="font-semibold text-white">{entry.status}</span>
                          <span className="text-neutral-500">
                            {new Date(entry.timestamp).toLocaleString()}
                          </span>
                        </div>
                        {entry.note && <p className="text-neutral-300">{entry.note}</p>}
                        {entry.adminEmail && (
                          <p className="text-[11px] text-neutral-500">
                            Updated by {entry.adminEmail} ({entry.adminRole || 'Admin'})
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Payment Verification & Audit Modal */}
          {inspectingOrder && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Payment Verification for ${inspectingOrder.orderNumber}`}
              className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) setInspectingOrder(null);
              }}
            >
              <div className="w-full max-w-lg bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 space-y-5 max-h-[90dvh] overflow-y-auto">
                <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/10">
                  <div>
                    <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">
                      Payment Verification Panel
                    </p>
                    <h3 className="font-display text-lg font-semibold text-white mt-0.5">
                      {inspectingOrder.orderNumber} · {formatBDT(inspectingOrder.totalAmount)}
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      {inspectingOrder.customerName} ({inspectingOrder.customerEmail})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectingOrder(null)}
                    aria-label="Close payment verification panel"
                    className="p-1.5 text-neutral-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs bg-[#0B0B0B] border border-white/10 p-4 rounded-sm">
                  <div>
                    <p className="text-neutral-500">Method</p>
                    <p className="text-white font-medium mt-0.5">{inspectingOrder.paymentMethod}</p>
                  </div>
                  <div>
                    <p className="text-neutral-500">Current Payment Status</p>
                    <span
                      className={`inline-block mt-1 px-2 py-0.5 text-[11px] border rounded-sm font-medium ${paymentBadgeClass(
                        inspectingOrder.paymentStatus,
                      )}`}
                    >
                      {inspectingOrder.paymentStatus}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <p className="text-neutral-500">Customer Reference</p>
                    <p className="font-mono text-[#D4AF37] mt-0.5 break-all">
                      {inspectingOrder.paymentReference || 'None provided'}
                    </p>
                  </div>
                  {inspectingOrder.paymentVerifiedBy && (
                    <div className="col-span-2">
                      <p className="text-neutral-500">Last Reviewed By</p>
                      <p className="text-neutral-200 mt-0.5">
                        {inspectingOrder.paymentVerifiedBy}
                        {inspectingOrder.paymentVerifiedAt
                          ? ` · ${new Date(inspectingOrder.paymentVerifiedAt).toLocaleString()}`
                          : ''}
                      </p>
                    </div>
                  )}
                  {inspectingOrder.paymentRejectionReason && (
                    <div className="col-span-2 text-red-400">
                      <p className="text-neutral-500">Rejection Reason</p>
                      <p className="mt-0.5">{inspectingOrder.paymentRejectionReason}</p>
                    </div>
                  )}
                </div>

                {inspectingOrder.paymentStatus !== 'Paid' &&
                  !['Cancelled', 'Refunded'].includes(inspectingOrder.status) && (
                    <div className="space-y-3 bg-[#0B0B0B] border border-white/10 p-4 rounded-sm">
                      {inspectingOrder.paymentMethod !== 'Cash on Delivery' && (
                        <div>
                          <label htmlFor="pv-ref" className="block text-xs text-neutral-400 mb-1">
                            Confirmed Transaction Reference (6–120 chars, no raw card PAN)
                          </label>
                          <input
                            id="pv-ref"
                            type="text"
                            value={verifiedRefDraft}
                            onChange={(e) => setVerifiedRefDraft(e.target.value)}
                            placeholder="TrxID / Gateway Auth Reference"
                            className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs font-mono text-white rounded-sm"
                          />
                        </div>
                      )}
                      <div>
                        <label htmlFor="pv-note" className="block text-xs text-neutral-400 mb-1">
                          Verification / Rejection Audit Note
                        </label>
                        <input
                          id="pv-note"
                          type="text"
                          value={paymentNoteDraft}
                          onChange={(e) => setPaymentNoteDraft(e.target.value)}
                          placeholder="e.g. Verified against merchant statement"
                          className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                        />
                      </div>

                      {paymentActionError && (
                        <p className="text-xs text-red-400 flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>{paymentActionError}</span>
                        </p>
                      )}

                      <div className="flex flex-wrap gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={verifyingPayment}
                          onClick={() => handleVerifyPaymentAction('verify')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{verifyingPayment ? 'Saving...' : 'Verify Payment (Paid)'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={verifyingPayment}
                          onClick={() => handleVerifyPaymentAction('reject')}
                          className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-red-600/80 hover:bg-red-600 text-white text-xs font-medium rounded-sm disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject Payment</span>
                        </button>
                      </div>
                    </div>
                  )}

                {inspectingOrder.paymentHistory && inspectingOrder.paymentHistory.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs text-[#C5A059] uppercase tracking-wider">
                      Payment Audit History
                    </p>
                    <div className="divide-y divide-white/10 border border-white/10 rounded-sm bg-[#0B0B0B]">
                      {inspectingOrder.paymentHistory.map((h, i) => (
                        <div key={`${h.timestamp}-${i}`} className="p-3 text-xs space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white">
                              {h.action.toUpperCase()} → {h.status}
                            </span>
                            <span className="text-[11px] text-neutral-500">
                              {new Date(h.timestamp).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-neutral-400">
                            By {h.verifiedBy} ({h.role})
                          </p>
                          {h.note && <p className="text-neutral-300">{h.note}</p>}
                          {h.reference && (
                            <p className="font-mono text-[11px] text-[#D4AF37]">Ref: {h.reference}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
              <p className="text-xs text-neutral-400">Active Variant SKUs</p>
              <p className="font-mono text-2xl font-semibold text-white mt-1">{inventory.length}</p>
            </div>
            <div className="bg-[#141414] border border-amber-500/30 p-4 rounded-sm">
              <p className="text-xs text-amber-400">Low Stock Alerts</p>
              <p className="font-mono text-2xl font-semibold text-amber-400 mt-1">{lowStockCount}</p>
            </div>
            <div className="bg-[#141414] border border-red-500/30 p-4 rounded-sm">
              <p className="text-xs text-red-400">Out of Stock SKUs</p>
              <p className="font-mono text-2xl font-semibold text-red-400 mt-1">{outOfStockCount}</p>
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4">SKU</th>
                    <th className="py-3 px-3">Product</th>
                    <th className="py-3 px-3">Variant</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Stock</th>
                    <th className="py-3 px-4 text-right">Quick Adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {inventory.map((item) => (
                    <tr key={item.variantId}>
                      <td className="py-3 px-4 font-mono text-neutral-300">{item.sku}</td>
                      <td className="py-3 px-3 text-white">{item.productName}</td>
                      <td className="py-3 px-3 text-neutral-300">
                        {item.color} / {item.size}
                      </td>
                      <td
                        className={`py-3 px-3 font-medium ${
                          item.status === 'Out of Stock'
                            ? 'text-red-400'
                            : item.status === 'Low Stock'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {item.status}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-white font-semibold">
                        {item.stock}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleAdjustStock(item, 5)}
                            className="px-2 py-1 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-white rounded-sm font-mono"
                          >
                            +5
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustStock(item, -1)}
                            disabled={item.stock <= 0}
                            className="px-2 py-1 bg-[#1C1C1C] hover:bg-red-500 text-white rounded-sm font-mono disabled:opacity-30"
                          >
                            -1
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10">
              <h3 className="font-display text-sm font-semibold text-white">
                Recent Quick Stock Adjustments
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-3">SKU</th>
                    <th className="py-2.5 px-3 text-right">Delta</th>
                    <th className="py-2.5 px-3 text-right">New Stock</th>
                    <th className="py-2.5 px-3">Reason</th>
                    <th className="py-2.5 px-4">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {adjustments.slice(0, 15).map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 text-neutral-400">
                        {new Date(a.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-white">{a.sku}</td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono ${
                          a.delta > 0 ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {a.delta > 0 ? `+${a.delta}` : a.delta}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-white">{a.newStock}</td>
                      <td className="py-2.5 px-3 text-neutral-300">{a.reason}</td>
                      <td className="py-2.5 px-4 text-neutral-400">{a.actor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
