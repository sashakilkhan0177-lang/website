import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Receipt,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBDT, hasPermission } from '../../shared/commerce';
import type { WholesalerFinancialSummary, WholesalerProductHistoryRow } from '../../shared/erp';
import type {
  AdminRole,
  PurchaseOrder,
  SupplierPayment,
  SupplierPaymentMethod,
  Wholesaler,
} from '../../shared/types';

interface EnrichedPurchase extends PurchaseOrder {
  paidAmount?: number;
  dueAmount?: number;
}

interface WholesalerProfileResponse {
  wholesaler: Wholesaler;
  quickActions: {
    telUrl: string;
    whatsappUrl: string;
    facebookUrl: string;
    mailtoUrl: string;
  };
  financialSummary: WholesalerFinancialSummary;
  purchaseHistory: EnrichedPurchase[];
  supplierPayments: SupplierPayment[];
  productHistory: WholesalerProductHistoryRow[];
}

interface WholesalerProfileDrawerProps {
  wholesalerId: string | null;
  adminRole?: AdminRole;
  onClose: () => void;
  onEditWholesaler: (wholesaler: Wholesaler) => void;
  onOpenPurchaseDetail: (purchaseId: string) => void;
  onDataChanged: () => void;
}

const SUPPLIER_PAYMENT_METHODS: SupplierPaymentMethod[] = [
  'Bank Transfer',
  'Cash',
  'bKash',
  'Nagad',
  'Cheque',
  'Other',
];

export function WholesalerProfileDrawer({
  wholesalerId,
  adminRole = 'Super Admin',
  onClose,
  onEditWholesaler,
  onOpenPurchaseDetail,
  onDataChanged,
}: WholesalerProfileDrawerProps) {
  const canWrite = hasPermission(adminRole, 'wholesalers:write');
  const [profile, setProfile] = useState<WholesalerProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [subTab, setSubTab] = useState<'purchases' | 'payments' | 'products'>('purchases');
  const [copiedField, setCopiedField] = useState('');

  // Record payment form
  const [showPayForm, setShowPayForm] = useState(false);
  const [payPurchaseId, setPayPurchaseId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<SupplierPaymentMethod>('Bank Transfer');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNote, setPayNote] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);
  const [payMsg, setPayMsg] = useState('');

  const loadProfile = async (id: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<WholesalerProfileResponse>(
        `/api/admin/wholesalers/${encodeURIComponent(id)}/profile`,
        { auth: 'admin' },
      );
      setProfile(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!wholesalerId) {
      setProfile(null);
      return;
    }
    setSubTab('purchases');
    setShowPayForm(false);
    setPayMsg('');
    loadProfile(wholesalerId);
  }, [wholesalerId]);

  useEffect(() => {
    if (!wholesalerId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [wholesalerId, onClose]);

  if (!wholesalerId) return null;

  const copyValue = async (label: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      window.setTimeout(() => setCopiedField(''), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSubmittingPay(true);
    setError('');
    setPayMsg('');
    try {
      const res = await apiFetch<{ profile: WholesalerProfileResponse }>(
        `/api/admin/wholesalers/${encodeURIComponent(profile.wholesaler.id)}/payments`,
        {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify({
            purchaseId: payPurchaseId || undefined,
            amount: Number(payAmount),
            paymentMethod: payMethod,
            reference: payRef.trim() || undefined,
            paymentDate: payDate ? new Date(payDate).toISOString() : undefined,
            note: payNote.trim() || undefined,
          }),
        },
      );
      setProfile(res.profile);
      setPayAmount('');
      setPayRef('');
      setPayNote('');
      setPayPurchaseId('');
      setShowPayForm(false);
      setPayMsg('Supplier payment recorded and balance updated.');
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmittingPay(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={profile ? `Wholesaler Profile: ${profile.wholesaler.name}` : 'Wholesaler Profile'}
        className="w-full max-w-4xl bg-[#0B0B0B] border-l border-[#D4AF37]/40 h-full overflow-y-auto flex flex-col"
      >
        <div className="px-6 py-4 bg-[#141414] border-b border-white/10 flex items-center justify-between gap-4 sticky top-0 z-10">
          <div>
            <p className="text-[11px] text-[#C5A059] uppercase tracking-widest">
              Supplier Profile &amp; Contact Ledger
            </p>
            <h3 className="font-display text-xl font-semibold text-white mt-0.5">
              {profile?.wholesaler.name || 'Loading supplier...'}
            </h3>
            {profile?.wholesaler.companyName && (
              <p className="text-xs text-neutral-400">
                {profile.wholesaler.companyName}
                {profile.wholesaler.contactPerson ? ` · Attn: ${profile.wholesaler.contactPerson}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {profile && canWrite && (
              <button
                type="button"
                onClick={() => onEditWholesaler(profile.wholesaler)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/15 hover:border-[#D4AF37] text-xs text-white rounded-sm"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Edit Profile</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close wholesaler profile"
              className="p-2 text-neutral-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {loading && !profile && (
            <div className="bg-[#141414] border border-white/10 p-8 text-center text-xs text-neutral-400 rounded-sm">
              Loading wholesaler financials and purchase history...
            </div>
          )}

          {error && <p className="text-xs text-red-400">{error}</p>}
          {payMsg && <p className="text-xs text-emerald-400">{payMsg}</p>}

          {profile && (
            <>
              {/* Quick Contact Actions (strictly conditional on populated fields) */}
              <section className="bg-[#141414] border border-white/10 p-5 rounded-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[#C5A059] uppercase tracking-wider">
                    Contact &amp; Quick Actions
                  </h4>
                  {copiedField && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied {copiedField}</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {profile.quickActions.telUrl && (
                    <a
                      href={profile.quickActions.telUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Call</span>
                    </a>
                  )}

                  {profile.quickActions.whatsappUrl && (
                    <a
                      href={profile.quickActions.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-xs font-medium rounded-sm transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  )}

                  {profile.quickActions.facebookUrl && (
                    <a
                      href={profile.quickActions.facebookUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] text-xs text-white rounded-sm transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Facebook</span>
                    </a>
                  )}

                  {profile.quickActions.mailtoUrl && (
                    <a
                      href={profile.quickActions.mailtoUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] text-xs text-white rounded-sm transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Email</span>
                    </a>
                  )}

                  {profile.wholesaler.phone && (
                    <button
                      type="button"
                      onClick={() => copyValue('Phone', profile.wholesaler.phone)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-300 rounded-sm"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Phone</span>
                    </button>
                  )}

                  {profile.wholesaler.whatsappNumber && (
                    <button
                      type="button"
                      onClick={() =>
                        copyValue('WhatsApp', profile.wholesaler.whatsappNumber || '')
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-300 rounded-sm"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy WhatsApp</span>
                    </button>
                  )}

                  {profile.wholesaler.address && (
                    <button
                      type="button"
                      onClick={() => copyValue('Address', profile.wholesaler.address)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-300 rounded-sm"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Address</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-white/10 text-xs">
                  <div>
                    <p className="text-neutral-500">Primary Phone</p>
                    <p className="font-mono text-white mt-0.5">{profile.wholesaler.phone}</p>
                  </div>
                  {profile.wholesaler.whatsappNumber && (
                    <div>
                      <p className="text-neutral-500">WhatsApp Number</p>
                      <p className="font-mono text-white mt-0.5">
                        {profile.wholesaler.whatsappNumber}
                      </p>
                    </div>
                  )}
                  {profile.wholesaler.email && (
                    <div>
                      <p className="text-neutral-500">Email Address</p>
                      <p className="text-white mt-0.5 break-all">{profile.wholesaler.email}</p>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <p className="text-neutral-500">Factory / Office Address</p>
                    <p className="text-neutral-200 mt-0.5">{profile.wholesaler.address}</p>
                  </div>
                  {profile.wholesaler.paymentTerms && (
                    <div>
                      <p className="text-neutral-500">Payment Terms</p>
                      <p className="text-neutral-200 mt-0.5">{profile.wholesaler.paymentTerms}</p>
                    </div>
                  )}
                  {profile.wholesaler.notes && (
                    <div className="sm:col-span-3">
                      <p className="text-neutral-500">Notes</p>
                      <p className="text-neutral-300 mt-0.5">{profile.wholesaler.notes}</p>
                    </div>
                  )}
                </div>
              </section>

              {/* Financial Summary Cards */}
              <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-[#141414] border border-white/10 p-3.5 rounded-sm">
                  <p className="text-[11px] text-neutral-400">Total Purchased</p>
                  <p className="font-mono text-sm font-semibold text-white mt-1 tabular-nums">
                    {formatBDT(profile.financialSummary.totalPurchaseAmount)}
                  </p>
                </div>
                <div className="bg-[#141414] border border-white/10 p-3.5 rounded-sm">
                  <p className="text-[11px] text-neutral-400">Total Paid</p>
                  <p className="font-mono text-sm font-semibold text-emerald-400 mt-1 tabular-nums">
                    {formatBDT(profile.financialSummary.totalPaid)}
                  </p>
                </div>
                <div className="bg-[#141414] border border-white/10 p-3.5 rounded-sm">
                  <p className="text-[11px] text-neutral-400">Outstanding Due</p>
                  <p
                    className={`font-mono text-sm font-semibold mt-1 tabular-nums ${
                      profile.financialSummary.outstandingDue > 0
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {formatBDT(profile.financialSummary.outstandingDue)}
                  </p>
                </div>
                <div className="bg-[#141414] border border-white/10 p-3.5 rounded-sm">
                  <p className="text-[11px] text-neutral-400">Purchase Orders</p>
                  <p className="font-mono text-sm font-semibold text-white mt-1">
                    {profile.financialSummary.totalTransactions}
                  </p>
                </div>
                <div className="bg-[#141414] border border-white/10 p-3.5 rounded-sm">
                  <p className="text-[11px] text-neutral-400">Units Ordered</p>
                  <p className="font-mono text-sm font-semibold text-white mt-1">
                    {profile.financialSummary.totalUnitsPurchased}
                  </p>
                </div>
                <div className="bg-[#141414] border border-white/10 p-3.5 rounded-sm">
                  <p className="text-[11px] text-neutral-400">Units Received</p>
                  <p className="font-mono text-sm font-semibold text-[#D4AF37] mt-1">
                    {profile.financialSummary.totalUnitsReceived}
                  </p>
                </div>
              </section>

              {/* Profile Sub-Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSubTab('purchases')}
                    className={`px-3.5 py-2 text-xs rounded-sm font-medium ${
                      subTab === 'purchases'
                        ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                        : 'bg-[#141414] text-neutral-300 border border-white/10'
                    }`}
                  >
                    Purchase History ({profile.purchaseHistory.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('payments')}
                    className={`px-3.5 py-2 text-xs rounded-sm font-medium ${
                      subTab === 'payments'
                        ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                        : 'bg-[#141414] text-neutral-300 border border-white/10'
                    }`}
                  >
                    Payment Ledger ({profile.supplierPayments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('products')}
                    className={`px-3.5 py-2 text-xs rounded-sm font-medium ${
                      subTab === 'products'
                        ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                        : 'bg-[#141414] text-neutral-300 border border-white/10'
                    }`}
                  >
                    Supplied Products ({profile.productHistory.length})
                  </button>
                </div>

                {canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      setSubTab('payments');
                      setShowPayForm((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showPayForm ? 'Close Payment Form' : 'Record Payment'}</span>
                  </button>
                )}
              </div>

              {/* Tab 1: Purchase History */}
              {subTab === 'purchases' && (
                <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                        <tr>
                          <th className="py-3 px-4">PO # / Invoice</th>
                          <th className="py-3 px-3">Date</th>
                          <th className="py-3 px-3 text-right">Units (Rec/Ord)</th>
                          <th className="py-3 px-3 text-right">Total Cost</th>
                          <th className="py-3 px-3 text-right">Paid</th>
                          <th className="py-3 px-3 text-right">Due</th>
                          <th className="py-3 px-4">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10 tabular-nums">
                        {profile.purchaseHistory.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-neutral-400">
                              No purchase orders recorded for this supplier yet.
                            </td>
                          </tr>
                        ) : (
                          profile.purchaseHistory.map((po) => {
                            const ordUnits = po.items.reduce((s, i) => s + i.orderedQuantity, 0);
                            const recUnits = po.items.reduce((s, i) => s + i.receivedQuantity, 0);
                            return (
                              <tr key={po.id} className="hover:bg-white/[0.02]">
                                <td className="py-3 px-4">
                                  <button
                                    type="button"
                                    onClick={() => onOpenPurchaseDetail(po.id)}
                                    className="font-mono text-[#D4AF37] hover:underline font-semibold inline-flex items-center gap-1"
                                  >
                                    <Receipt className="w-3.5 h-3.5" />
                                    <span>{po.purchaseNumber}</span>
                                  </button>
                                  {po.invoiceNumber && (
                                    <p className="text-[11px] text-neutral-500 font-mono">
                                      Inv: {po.invoiceNumber}
                                    </p>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-neutral-300">
                                  {new Date(po.purchaseDate).toLocaleDateString()}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-white">
                                  {recUnits} / {ordUnits}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-white">
                                  {formatBDT(po.totalCost)}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-emerald-400">
                                  {formatBDT(po.paidAmount || 0)}
                                </td>
                                <td className="py-3 px-3 text-right font-mono text-amber-400">
                                  {formatBDT(po.dueAmount || 0)}
                                </td>
                                <td className="py-3 px-4 text-neutral-200">{po.status}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tab 2: Payment Ledger */}
              {subTab === 'payments' && (
                <div className="space-y-4">
                  {showPayForm && canWrite && (
                    <form
                      onSubmit={handleRecordPayment}
                      className="bg-[#141414] border border-[#D4AF37]/40 p-5 rounded-sm space-y-3 text-xs"
                    >
                      <h5 className="font-display text-sm font-semibold text-white">
                        Record Supplier Payment
                      </h5>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label htmlFor="sp-amount" className="block text-neutral-400 mb-1">
                            Amount (BDT) *
                          </label>
                          <input
                            id="sp-amount"
                            type="number"
                            min={1}
                            step="any"
                            required
                            value={payAmount}
                            onChange={(e) => setPayAmount(e.target.value)}
                            className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 font-mono text-white rounded-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="sp-method" className="block text-neutral-400 mb-1">
                            Payment Method *
                          </label>
                          <select
                            id="sp-method"
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value as SupplierPaymentMethod)}
                            className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                          >
                            {SUPPLIER_PAYMENT_METHODS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="sp-date" className="block text-neutral-400 mb-1">
                            Payment Date
                          </label>
                          <input
                            id="sp-date"
                            type="date"
                            value={payDate}
                            onChange={(e) => setPayDate(e.target.value)}
                            className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="sp-po" className="block text-neutral-400 mb-1">
                            Apply to Purchase Invoice (Optional)
                          </label>
                          <select
                            id="sp-po"
                            value={payPurchaseId}
                            onChange={(e) => setPayPurchaseId(e.target.value)}
                            className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                          >
                            <option value="">General Account Payment</option>
                            {profile.purchaseHistory
                              .filter((p) => p.status !== 'Cancelled')
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.purchaseNumber} (Due: {formatBDT(p.dueAmount || 0)})
                                </option>
                              ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="sp-ref" className="block text-neutral-400 mb-1">
                            Reference / Bank TrxID
                          </label>
                          <input
                            id="sp-ref"
                            type="text"
                            value={payRef}
                            onChange={(e) => setPayRef(e.target.value)}
                            placeholder="e.g. NPSB-881204"
                            className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="sp-note" className="block text-neutral-400 mb-1">
                          Payment Note
                        </label>
                        <input
                          id="sp-note"
                          type="text"
                          value={payNote}
                          onChange={(e) => setPayNote(e.target.value)}
                          placeholder="e.g. Partial settlement for batch invoice"
                          className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                        />
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowPayForm(false)}
                          className="px-3.5 py-2 border border-white/15 text-neutral-300 rounded-sm"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={submittingPay}
                          className="px-4 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
                        >
                          {submittingPay ? 'Saving...' : 'Save Payment Entry'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                          <tr>
                            <th className="py-3 px-4">Date</th>
                            <th className="py-3 px-3">Method</th>
                            <th className="py-3 px-3">Invoice</th>
                            <th className="py-3 px-3">Reference / Note</th>
                            <th className="py-3 px-3 text-right">Amount</th>
                            <th className="py-3 px-4">Recorded By</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10 tabular-nums">
                          {profile.supplierPayments.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-neutral-400">
                                No payments recorded yet.
                              </td>
                            </tr>
                          ) : (
                            profile.supplierPayments.map((pay) => (
                              <tr key={pay.id}>
                                <td className="py-3 px-4 text-neutral-300">
                                  {new Date(pay.paymentDate).toLocaleDateString()}
                                </td>
                                <td className="py-3 px-3 text-white">{pay.paymentMethod}</td>
                                <td className="py-3 px-3 font-mono text-[#D4AF37]">
                                  {pay.purchaseNumber || 'Account General'}
                                </td>
                                <td className="py-3 px-3 text-neutral-300">
                                  <p className="font-mono">{pay.reference || '—'}</p>
                                  {pay.note && (
                                    <p className="text-[11px] text-neutral-500">{pay.note}</p>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-400">
                                  {formatBDT(pay.amount)}
                                </td>
                                <td className="py-3 px-4 text-neutral-400">{pay.recordedBy}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 3: Supplied Products & FIFO Sales Attribution + Price History */}
              {subTab === 'products' && (
                <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                        <tr>
                          <th className="py-3 px-4">Product / SKU</th>
                          <th className="py-3 px-2.5 text-right">Purchased</th>
                          <th className="py-3 px-2.5 text-right">Received</th>
                          <th className="py-3 px-2.5 text-right">Sold (FIFO)</th>
                          <th className="py-3 px-2.5 text-right">Live Stock</th>
                          <th className="py-3 px-2.5 text-right">Last Cost</th>
                          <th className="py-3 px-4">Last Purchase &amp; Price History</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10 tabular-nums">
                        {profile.productHistory.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-neutral-400">
                              No supplied product history yet.
                            </td>
                          </tr>
                        ) : (
                          profile.productHistory.map((row) => (
                            <tr key={`${row.productId}-${row.variantId}`}>
                              <td className="py-3 px-4">
                                <p className="text-white font-medium">{row.productName}</p>
                                <p className="text-[11px] font-mono text-neutral-400">
                                  {row.sku} · {row.color} / {row.size}
                                </p>
                              </td>
                              <td className="py-3 px-2.5 text-right font-mono text-white">
                                {row.totalPurchased}
                              </td>
                              <td className="py-3 px-2.5 text-right font-mono text-emerald-300">
                                {row.totalReceived}
                              </td>
                              <td className="py-3 px-2.5 text-right font-mono text-[#D4AF37]">
                                {row.totalSoldAttributed}
                              </td>
                              <td className="py-3 px-2.5 text-right font-mono text-white">
                                {row.currentStock}
                              </td>
                              <td className="py-3 px-2.5 text-right font-mono text-white">
                                {formatBDT(row.lastUnitCost)}
                              </td>
                              <td className="py-3 px-4 text-neutral-300 space-y-1">
                                <p className="text-[11px] text-neutral-400">
                                  Latest: {new Date(row.lastPurchaseDate).toLocaleDateString()}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {row.priceHistory.map((ph, idx) => (
                                    <span
                                      key={`${ph.purchaseId}-${idx}`}
                                      className="inline-block px-1.5 py-0.5 bg-[#0B0B0B] border border-white/10 text-[10px] font-mono rounded-sm"
                                    >
                                      {ph.purchaseNumber}: {formatBDT(ph.unitCost)} ×{ph.quantity}
                                    </span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
