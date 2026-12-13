import { useEffect, useState } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBDT, hasPermission } from '../../shared/commerce';
import type {
  AdminRole,
  Campaign,
  CartSnapshot,
  Coupon,
  NewsletterSubscriber,
  NotificationRecord,
  PublicCustomer,
  Review,
} from '../../shared/types';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface EnrichedCustomer extends PublicCustomer {
  orderCount: number;
  totalSpent: number;
  orders: Array<{ orderNumber: string; status: string; totalAmount: number; createdAt: string }>;
}

interface CustomersMarketingTabProps {
  initialSection?: 'customers' | 'marketing' | 'reviews';
  adminRole?: AdminRole;
  onRefreshStorefront: () => Promise<void>;
}

export function CustomersMarketingTab({
  initialSection = 'customers',
  adminRole = 'Super Admin',
  onRefreshStorefront,
}: CustomersMarketingTabProps) {
  const canReadCustomers = hasPermission(adminRole, 'customers:read');
  const canWriteCustomers = hasPermission(adminRole, 'customers:write');
  const canManageMarketing =
    hasPermission(adminRole, 'marketing:write') && hasPermission(adminRole, 'analytics:read');
  const canReadReviews = hasPermission(adminRole, 'reviews:read');
  const canWriteReviews = hasPermission(adminRole, 'reviews:write');

  const resolveInitialSection = (req: 'customers' | 'marketing' | 'reviews') => {
    if (req === 'customers' && canReadCustomers) return 'customers';
    if (req === 'marketing' && canManageMarketing) return 'marketing';
    if (req === 'reviews' && canReadReviews) return 'reviews';
    if (canReadCustomers) return 'customers';
    if (canManageMarketing) return 'marketing';
    return 'reviews';
  };

  const [section, setSection] = useState<'customers' | 'marketing' | 'reviews'>(() =>
    resolveInitialSection(initialSection),
  );
  const [customers, setCustomers] = useState<EnrichedCustomer[]>([]);
  const [searchCust, setSearchCust] = useState('');

  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [subscribers, setSubscribers] = useState<NewsletterSubscriber[]>([]);
  const [abandonedCarts, setAbandonedCarts] = useState<CartSnapshot[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [reviews, setReviews] = useState<Array<Review & { productName: string }>>([]);

  // New coupon form
  const [code, setCode] = useState('');
  const [type, setType] = useState<'percentage' | 'fixed'>('percentage');
  const [value, setValue] = useState(15);
  const [minOrder, setMinOrder] = useState(2000);
  const [maxDiscount, setMaxDiscount] = useState<string>('');
  const [usageLimit, setUsageLimit] = useState(100);
  const [perCustomerLimit, setPerCustomerLimit] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState(() =>
    new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );

  // Coupon edit modal & delete confirmation
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editType, setEditType] = useState<'percentage' | 'fixed'>('percentage');
  const [editValue, setEditValue] = useState(10);
  const [editMinOrder, setEditMinOrder] = useState(0);
  const [editMaxDiscount, setEditMaxDiscount] = useState('');
  const [editUsageLimit, setEditUsageLimit] = useState(100);
  const [editPerCustomerLimit, setEditPerCustomerLimit] = useState('');
  const [editExpiresAt, setEditExpiresAt] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingDeleteCoupon, setPendingDeleteCoupon] = useState<Coupon | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);
  const [confirmDeleteError, setConfirmDeleteError] = useState('');

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setSection(resolveInitialSection(initialSection));
  }, [initialSection, adminRole]);

  const loadAll = async () => {
    const tasks: Array<Promise<void>> = [];
    if (canReadCustomers) {
      tasks.push(
        apiFetch<{ customers: EnrichedCustomer[] }>('/api/admin/customers', { auth: 'admin' }).then(
          (cRes) => setCustomers(cRes.customers),
        ),
      );
    }
    if (canManageMarketing) {
      tasks.push(
        apiFetch<{
          coupons: Coupon[];
          campaigns: Campaign[];
          subscribers: NewsletterSubscriber[];
          abandonedCarts: CartSnapshot[];
          notifications: NotificationRecord[];
        }>('/api/admin/marketing', { auth: 'admin' }).then((mRes) => {
          setCoupons(mRes.coupons);
          setCampaigns(mRes.campaigns);
          setSubscribers(mRes.subscribers);
          setAbandonedCarts(mRes.abandonedCarts);
          setNotifications(mRes.notifications);
        }),
      );
    }
    if (canReadReviews) {
      tasks.push(
        apiFetch<{ reviews: Array<Review & { productName: string }> }>('/api/admin/reviews', {
          auth: 'admin',
        }).then((rRes) => setReviews(rRes.reviews)),
      );
    }
    await Promise.all(tasks);
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, [adminRole]);

  const handleUpdateCustomer = async (id: string, patch: { status?: string; group?: string }) => {
    try {
      await apiFetch(`/api/admin/customers/${id}`, {
        method: 'PATCH',
        auth: 'admin',
        body: JSON.stringify(patch),
      });
      setFeedback('Customer updated.');
      await loadAll();
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setFeedback('');
    try {
      const parsedMax = maxDiscount.trim() ? Number(maxDiscount) : undefined;
      const parsedPerCust = perCustomerLimit.trim() ? Number(perCustomerLimit) : undefined;
      const cleanExpiry = expiresAt
        ? new Date(`${expiresAt}T23:59:59.000Z`).toISOString()
        : undefined;
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        auth: 'admin',
        body: JSON.stringify({
          code: code.trim(),
          type,
          value: Number(value),
          minOrderAmount: Number(minOrder),
          maxDiscount: parsedMax,
          usageLimit: Number(usageLimit) || 100,
          perCustomerLimit: parsedPerCust,
          expiresAt: cleanExpiry,
        }),
      });
      setCode('');
      setMaxDiscount('');
      setPerCustomerLimit('');
      setFeedback(`Coupon ${code.trim().toUpperCase()} created.`);
      await loadAll();
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const openEditCoupon = (cpn: Coupon) => {
    setEditingCoupon(cpn);
    setEditCode(cpn.code);
    setEditType(cpn.type);
    setEditValue(cpn.value);
    setEditMinOrder(cpn.minOrderAmount);
    setEditMaxDiscount(cpn.maxDiscount != null ? String(cpn.maxDiscount) : '');
    setEditUsageLimit(cpn.usageLimit);
    setEditPerCustomerLimit(cpn.perCustomerLimit != null ? String(cpn.perCustomerLimit) : '');
    setEditExpiresAt(cpn.expiresAt ? cpn.expiresAt.slice(0, 10) : '');
    setEditActive(cpn.active);
    setEditError('');
  };

  const handleSaveEditCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCoupon) return;
    setSavingEdit(true);
    setEditError('');
    try {
      const parsedMax = editMaxDiscount.trim() ? Number(editMaxDiscount) : null;
      const parsedPerCust = editPerCustomerLimit.trim() ? Number(editPerCustomerLimit) : null;
      const cleanExpiry = editExpiresAt
        ? new Date(`${editExpiresAt}T23:59:59.000Z`).toISOString()
        : editingCoupon.expiresAt;
      await apiFetch(`/api/admin/coupons/${editingCoupon.id}`, {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({
          code: editCode.trim().toUpperCase(),
          type: editType,
          value: Number(editValue),
          minOrderAmount: Number(editMinOrder),
          maxDiscount: parsedMax,
          usageLimit: Number(editUsageLimit),
          perCustomerLimit: parsedPerCust,
          expiresAt: cleanExpiry,
          active: editActive,
        }),
      });
      setFeedback(`Coupon ${editCode.trim().toUpperCase()} updated.`);
      setEditingCoupon(null);
      await loadAll();
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleCouponActive = async (cpn: Coupon) => {
    try {
      await apiFetch(`/api/admin/coupons/${cpn.id}`, {
        method: 'PATCH',
        auth: 'admin',
        body: JSON.stringify({ active: !cpn.active }),
      });
      setFeedback(`Coupon ${cpn.code} ${!cpn.active ? 'activated' : 'paused'}.`);
      await loadAll();
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const executeDeleteCoupon = async () => {
    if (!pendingDeleteCoupon) return;
    setConfirmDeleting(true);
    setConfirmDeleteError('');
    try {
      await apiFetch(`/api/admin/coupons/${pendingDeleteCoupon.id}`, {
        method: 'DELETE',
        auth: 'admin',
      });
      const deletedCode = pendingDeleteCoupon.code;
      setPendingDeleteCoupon(null);
      setFeedback(`Deleted coupon ${deletedCode}.`);
      await loadAll();
    } catch (err) {
      setConfirmDeleteError((err as Error).message);
    } finally {
      setConfirmDeleting(false);
    }
  };

  const handleRecoverCart = async (sessionId: string) => {
    try {
      await apiFetch(`/api/admin/abandoned-carts/${sessionId}/recover`, {
        method: 'POST',
        auth: 'admin',
      });
      setFeedback('Abandoned cart recovery notification queued.');
      await loadAll();
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleModerateReview = async (id: string, status: 'Approved' | 'Rejected') => {
    try {
      await apiFetch(`/api/admin/reviews/${id}`, {
        method: 'PATCH',
        auth: 'admin',
        body: JSON.stringify({ status, adminReply: replyDrafts[id] }),
      });
      setFeedback(`Review ${status.toLowerCase()}.`);
      await Promise.all([loadAll(), onRefreshStorefront()]);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const visibleCustomers = customers.filter(
    (c) =>
      !searchCust.trim() ||
      c.name.toLowerCase().includes(searchCust.toLowerCase()) ||
      c.email.toLowerCase().includes(searchCust.toLowerCase()),
  );

  const tabs: Array<readonly ['customers' | 'marketing' | 'reviews', string]> = [
    ...(canReadCustomers ? ([['customers', `Customers (${customers.length})`]] as const) : []),
    ...(canManageMarketing
      ? ([['marketing', `Marketing & Coupons (${coupons.length})`]] as const)
      : []),
    ...(canReadReviews ? ([['reviews', `Reviews (${reviews.length})`]] as const) : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSection(k)}
              className={`px-4 py-2 text-xs font-medium rounded-sm ${
                section === k
                  ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                  : 'bg-[#141414] text-neutral-300 border border-white/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {feedback && <span className="text-xs text-[#D4AF37]">{feedback}</span>}
      </div>

      {section === 'customers' && (
        <div className="space-y-4">
          <input
            type="search"
            aria-label="Search customers"
            placeholder="Search customers by name or email..."
            value={searchCust}
            onChange={(e) => setSearchCust(e.target.value)}
            className="w-full max-w-sm bg-[#141414] border border-white/15 px-3.5 py-2 text-xs text-white rounded-sm"
          />

          <div className="bg-[#141414] border border-white/10 rounded-sm overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                <tr>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-3">Group</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Orders</th>
                  <th className="py-3 px-3 text-right">Wishlist</th>
                  <th className="py-3 px-4 text-right">Total Spent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 tabular-nums">
                {visibleCustomers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4">
                      <p className="text-white font-medium">{c.name}</p>
                      <p className="text-[11px] text-neutral-500">{c.email}</p>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        aria-label={`Group for ${c.name}`}
                        disabled={!canWriteCustomers}
                        value={c.group}
                        onChange={(e) => handleUpdateCustomer(c.id, { group: e.target.value })}
                        className="bg-[#0B0B0B] border border-white/15 px-2 py-1 text-xs text-white rounded-sm disabled:opacity-50"
                      >
                        <option value="Standard">Standard</option>
                        <option value="VIP">VIP</option>
                        <option value="Wholesale">Wholesale</option>
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        aria-label={`Status for ${c.name}`}
                        disabled={!canWriteCustomers}
                        value={c.status}
                        onChange={(e) => handleUpdateCustomer(c.id, { status: e.target.value })}
                        className="bg-[#0B0B0B] border border-white/15 px-2 py-1 text-xs text-white rounded-sm disabled:opacity-50"
                      >
                        <option value="Active">Active</option>
                        <option value="Suspended">Suspended</option>
                      </select>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-white">{c.orderCount}</td>
                    <td className="py-3 px-3 text-right font-mono text-neutral-300">
                      {c.wishlistProductIds.length}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#D4AF37] font-semibold">
                      {formatBDT(c.totalSpent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'marketing' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-[#141414] border border-white/10 rounded-sm overflow-x-auto">
              <div className="px-5 py-3.5 border-b border-white/10">
                <h3 className="font-display text-sm font-semibold text-white">Coupon Codes</h3>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400">
                  <tr>
                    <th className="py-2.5 px-4">Code</th>
                    <th className="py-2.5 px-3">Discount</th>
                    <th className="py-2.5 px-3 text-right">Min Spend</th>
                    <th className="py-2.5 px-3">Usage &amp; Expiry</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {coupons.map((cpn) => {
                    const usagePct =
                      cpn.usageLimit > 0
                        ? Math.min(100, Math.round((cpn.usedCount / cpn.usageLimit) * 100))
                        : 0;
                    const expired = Boolean(
                      cpn.expiresAt && new Date(cpn.expiresAt).getTime() < Date.now(),
                    );
                    return (
                      <tr key={cpn.id}>
                        <td className="py-2.5 px-4 font-mono text-[#D4AF37] font-semibold">
                          {cpn.code}
                        </td>
                        <td className="py-2.5 px-3 text-white">
                          {cpn.type === 'percentage' ? `${cpn.value}%` : formatBDT(cpn.value)}
                          {cpn.maxDiscount ? (
                            <span className="block text-[10px] text-neutral-400">
                              Cap {formatBDT(cpn.maxDiscount)}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-neutral-300">
                          {formatBDT(cpn.minOrderAmount)}
                        </td>
                        <td className="py-2.5 px-3 text-neutral-300 min-w-[125px]">
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span>
                              {cpn.usedCount}/{cpn.usageLimit}
                            </span>
                            {cpn.perCustomerLimit ? (
                              <span className="text-neutral-500">{cpn.perCustomerLimit}/cust</span>
                            ) : null}
                          </div>
                          <div className="mt-1 h-1 bg-white/10 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#D4AF37]"
                              style={{ width: `${usagePct}%` }}
                            />
                          </div>
                          {cpn.expiresAt && (
                            <p
                              className={`text-[10px] mt-1 ${
                                expired ? 'text-red-400' : 'text-neutral-500'
                              }`}
                            >
                              {expired ? 'Expired ' : 'Exp '}
                              {new Date(cpn.expiresAt).toLocaleDateString()}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => handleToggleCouponActive(cpn)}
                            className={`px-2 py-0.5 text-[10px] border rounded-sm font-medium transition-colors ${
                              cpn.active
                                ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20'
                                : 'text-neutral-400 border-white/15 bg-[#0B0B0B] hover:text-white'
                            }`}
                          >
                            {cpn.active ? 'Active' : 'Paused'}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditCoupon(cpn)}
                              aria-label={`Edit coupon ${cpn.code}`}
                              className="p-1 text-neutral-400 hover:text-[#D4AF37]"
                              title="Edit Coupon"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteError('');
                                setPendingDeleteCoupon(cpn);
                              }}
                              aria-label={`Delete coupon ${cpn.code}`}
                              className="p-1 text-neutral-400 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <form
              onSubmit={handleCreateCoupon}
              className="lg:col-span-5 bg-[#141414] border border-white/10 p-5 rounded-sm space-y-3 h-fit"
            >
              <h3 className="font-display text-sm font-semibold text-white">Create Coupon</h3>
              <input
                type="text"
                required
                placeholder="Code (e.g. LUXURY15)"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  aria-label="New coupon type"
                  value={type}
                  onChange={(e) => setType(e.target.value as 'percentage' | 'fixed')}
                  className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed (BDT)</option>
                </select>
                <input
                  type="number"
                  aria-label="New coupon value"
                  min={1}
                  max={type === 'percentage' ? 95 : 100000}
                  value={value}
                  onChange={(e) => setValue(Number(e.target.value))}
                  className="bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-cpn-min" className="block text-[11px] text-neutral-400 mb-1">
                    Min Order (BDT)
                  </label>
                  <input
                    id="new-cpn-min"
                    type="number"
                    min={0}
                    value={minOrder}
                    onChange={(e) => setMinOrder(Number(e.target.value))}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="new-cpn-max" className="block text-[11px] text-neutral-400 mb-1">
                    Max Discount (Opt.)
                  </label>
                  <input
                    id="new-cpn-max"
                    type="number"
                    min={1}
                    placeholder="No cap"
                    value={maxDiscount}
                    onChange={(e) => setMaxDiscount(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="new-cpn-limit" className="block text-[11px] text-neutral-400 mb-1">
                    Usage Cap
                  </label>
                  <input
                    id="new-cpn-limit"
                    type="number"
                    min={1}
                    value={usageLimit}
                    onChange={(e) => setUsageLimit(Number(e.target.value))}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="new-cpn-cust" className="block text-[11px] text-neutral-400 mb-1">
                    Per Customer
                  </label>
                  <input
                    id="new-cpn-cust"
                    type="number"
                    min={1}
                    placeholder="Any"
                    value={perCustomerLimit}
                    onChange={(e) => setPerCustomerLimit(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-2.5 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="new-cpn-exp" className="block text-[11px] text-neutral-400 mb-1">
                    Expires
                  </label>
                  <input
                    id="new-cpn-exp"
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-2 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
              >
                Create Coupon
              </button>
            </form>
          </div>

          {/* Coupon Edit Modal */}
          {editingCoupon && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Edit Coupon ${editingCoupon.code}`}
              className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) setEditingCoupon(null);
              }}
            >
              <form
                onSubmit={handleSaveEditCoupon}
                className="w-full max-w-md bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 space-y-4"
              >
                <div className="flex items-center justify-between pb-3 border-b border-white/10">
                  <div>
                    <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">Edit Promotion</p>
                    <h3 className="font-display text-lg font-semibold text-white">
                      {editingCoupon.code}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingCoupon(null)}
                    aria-label="Close edit coupon modal"
                    className="p-1.5 text-neutral-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div>
                  <label htmlFor="edit-cpn-code" className="block text-xs text-neutral-400 mb-1">
                    Coupon Code
                  </label>
                  <input
                    id="edit-cpn-code"
                    type="text"
                    required
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-cpn-type" className="block text-xs text-neutral-400 mb-1">
                      Discount Type
                    </label>
                    <select
                      id="edit-cpn-type"
                      value={editType}
                      onChange={(e) => setEditType(e.target.value as 'percentage' | 'fixed')}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Fixed (BDT)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-cpn-val" className="block text-xs text-neutral-400 mb-1">
                      Value ({editType === 'percentage' ? '%' : 'BDT'})
                    </label>
                    <input
                      id="edit-cpn-val"
                      type="number"
                      required
                      min={1}
                      max={editType === 'percentage' ? 95 : 100000}
                      value={editValue}
                      onChange={(e) => setEditValue(Number(e.target.value))}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs font-mono text-white rounded-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-cpn-min" className="block text-xs text-neutral-400 mb-1">
                      Min Order Amount
                    </label>
                    <input
                      id="edit-cpn-min"
                      type="number"
                      min={0}
                      value={editMinOrder}
                      onChange={(e) => setEditMinOrder(Number(e.target.value))}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs font-mono text-white rounded-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-cpn-max" className="block text-xs text-neutral-400 mb-1">
                      Max Discount Cap
                    </label>
                    <input
                      id="edit-cpn-max"
                      type="number"
                      min={1}
                      placeholder="No cap"
                      value={editMaxDiscount}
                      onChange={(e) => setEditMaxDiscount(e.target.value)}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs font-mono text-white rounded-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="edit-cpn-limit" className="block text-xs text-neutral-400 mb-1">
                      Total Limit
                    </label>
                    <input
                      id="edit-cpn-limit"
                      type="number"
                      min={1}
                      value={editUsageLimit}
                      onChange={(e) => setEditUsageLimit(Number(e.target.value))}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-2.5 py-2 text-xs font-mono text-white rounded-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-cpn-cust" className="block text-xs text-neutral-400 mb-1">
                      Per Customer
                    </label>
                    <input
                      id="edit-cpn-cust"
                      type="number"
                      min={1}
                      placeholder="Unlimited"
                      value={editPerCustomerLimit}
                      onChange={(e) => setEditPerCustomerLimit(e.target.value)}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-2.5 py-2 text-xs font-mono text-white rounded-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-cpn-exp" className="block text-xs text-neutral-400 mb-1">
                      Expiry Date
                    </label>
                    <input
                      id="edit-cpn-exp"
                      type="date"
                      value={editExpiresAt}
                      onChange={(e) => setEditExpiresAt(e.target.value)}
                      className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-2 py-2 text-xs font-mono text-white rounded-sm"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-neutral-300">
                  <input
                    type="checkbox"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Coupon Active</span>
                </label>

                {editError && <p className="text-xs text-red-400">{editError}</p>}

                <div className="flex gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="flex-1 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving Changes...' : 'Save Changes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCoupon(null)}
                    className="px-4 py-2.5 border border-white/15 text-xs text-neutral-300 hover:text-white rounded-sm"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Abandoned Carts & Newsletter Subscribers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-3">
              <h3 className="font-display text-sm font-semibold text-white">
                Abandoned Carts ({abandonedCarts.length})
              </h3>
              {abandonedCarts.length === 0 ? (
                <p className="text-xs text-neutral-500">No active abandoned carts.</p>
              ) : (
                abandonedCarts.map((c) => (
                  <div
                    key={c.sessionId}
                    className="border border-white/10 bg-[#0B0B0B] p-3.5 rounded-sm flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="text-white font-medium">{c.email || `Session ${c.sessionId.slice(0, 10)}`}</p>
                      <p className="text-neutral-400">
                        {c.items.map((i) => `${i.productName} ×${i.quantity}`).join(', ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRecoverCart(c.sessionId)}
                      className="px-3 py-1.5 bg-[#D4AF37] text-[#0B0B0B] font-semibold rounded-sm whitespace-nowrap"
                    >
                      Send Recovery
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-3">
              <h3 className="font-display text-sm font-semibold text-white">
                Newsletter Subscribers ({subscribers.length}) &amp; Active Campaigns ({campaigns.length})
              </h3>
              <div className="divide-y divide-white/10 text-xs max-h-48 overflow-y-auto">
                {subscribers.map((s) => (
                  <div key={s.id} className="py-2 flex justify-between">
                    <span className="text-white">{s.email}</span>
                    <span className="text-neutral-500">{s.source}</span>
                  </div>
                ))}
              </div>
              <div className="pt-3 border-t border-white/10">
                <p className="text-[11px] text-neutral-400 mb-1.5">Recent Notifications Log ({notifications.length})</p>
                {notifications.slice(0, 3).map((n) => (
                  <p key={n.id} className="text-[11px] text-neutral-300 truncate">
                    [{n.category}] {n.subject} → {n.recipient}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {section === 'reviews' && (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div key={rev.id} className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-white font-semibold">{rev.customerName}</span>
                  <span className="text-neutral-500"> · {rev.productName} · {rev.rating}/5 Stars</span>
                </div>
                <span className="font-mono text-[#D4AF37]">{rev.status}</span>
              </div>
              <p className="text-sm font-medium text-white">{rev.title}</p>
              <p className="text-xs text-neutral-300">{rev.comment}</p>
              {canWriteReviews && (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <input
                    type="text"
                    placeholder="Write an official Brelvano response..."
                    value={replyDrafts[rev.id] ?? rev.adminReply ?? ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                    }
                    className="flex-1 min-w-[200px] bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-xs text-white rounded-sm"
                  />
                  <button
                    type="button"
                    onClick={() => handleModerateReview(rev.id, 'Approved')}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium rounded-sm"
                  >
                    Approve &amp; Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModerateReview(rev.id, 'Rejected')}
                    className="px-3 py-1.5 bg-red-600/80 hover:bg-red-600 text-white text-xs font-medium rounded-sm"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(pendingDeleteCoupon)}
        title="Delete Coupon"
        itemName={pendingDeleteCoupon?.code || ''}
        itemMeta={
          pendingDeleteCoupon
            ? `${pendingDeleteCoupon.type === 'percentage' ? `${pendingDeleteCoupon.value}% OFF` : `${formatBDT(pendingDeleteCoupon.value)} OFF`} · Used ${pendingDeleteCoupon.usedCount}/${pendingDeleteCoupon.usageLimit}`
            : undefined
        }
        description="This promo code will be permanently deleted from MongoDB and can no longer be redeemed at checkout."
        deleting={confirmDeleting}
        errorMsg={confirmDeleteError}
        onCancel={() => {
          if (!confirmDeleting) {
            setPendingDeleteCoupon(null);
            setConfirmDeleteError('');
          }
        }}
        onConfirm={executeDeleteCoupon}
      />
    </div>
  );
}
