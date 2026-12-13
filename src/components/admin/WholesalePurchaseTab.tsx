import { useEffect, useState } from 'react';
import {
  Building2,
  PackageCheck,
  Plus,
  Receipt,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch, uploadAdminImage } from '../../lib/api';
import { formatBDT, hasPermission } from '../../shared/commerce';
import type { WholesalerFinancialSummary } from '../../shared/erp';
import type {
  AdminRole,
  Product,
  PurchaseOrder,
  PurchaseStatus,
  SupplierPayment,
  SupplierPaymentMethod,
  Wholesaler,
} from '../../shared/types';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { WholesalerProfileDrawer } from './WholesalerProfileDrawer';

interface WholesalerWithSummary extends Wholesaler {
  financialSummary?: WholesalerFinancialSummary;
}

interface PurchaseWithPayment extends PurchaseOrder {
  paidAmount?: number;
  dueAmount?: number;
}

interface WholesalePurchaseTabProps {
  products: Product[];
  adminRole?: AdminRole;
  onRefreshStorefront: () => Promise<void>;
}

interface DraftPoRow {
  productId: string;
  variantId: string;
  orderedQuantity: number;
  unitCost: number;
  note: string;
}

const PO_STATUSES: Array<'All' | PurchaseStatus> = [
  'All',
  'Draft',
  'Pending',
  'Partially Received',
  'Received',
  'Cancelled',
];

export function WholesalePurchaseTab({
  products,
  adminRole = 'Super Admin',
  onRefreshStorefront,
}: WholesalePurchaseTabProps) {
  const canWrite = hasPermission(adminRole, 'wholesalers:write');
  const [activeTab, setActiveTab] = useState<'wholesalers' | 'purchases'>('wholesalers');
  const [wholesalers, setWholesalers] = useState<WholesalerWithSummary[]>([]);
  const [purchases, setPurchases] = useState<PurchaseWithPayment[]>([]);
  const [search, setSearch] = useState('');
  const [poStatusFilter, setPoStatusFilter] = useState<'All' | PurchaseStatus>('All');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Clickable Wholesaler Profile Drawer
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);

  type PendingWholesaleRemove =
    | { kind: 'wholesaler'; wholesaler: Wholesaler }
    | { kind: 'poRow'; index: number; label: string };
  const [pendingRemove, setPendingRemove] = useState<PendingWholesaleRemove | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);
  const [confirmDeleteError, setConfirmDeleteError] = useState('');

  // Wholesaler Create / Edit Modal
  const [whlModalOpen, setWhlModalOpen] = useState(false);
  const [editingWhlId, setEditingWhlId] = useState<string | null>(null);
  const [wName, setWName] = useState('');
  const [wCompany, setWCompany] = useState('');
  const [wContactPerson, setWContactPerson] = useState('');
  const [wPhone, setWPhone] = useState('');
  const [wWhatsapp, setWWhatsapp] = useState('');
  const [wEmail, setWEmail] = useState('');
  const [wFacebook, setWFacebook] = useState('');
  const [wAddress, setWAddress] = useState('');
  const [wTerms, setWTerms] = useState('');
  const [wNotes, setWNotes] = useState('');
  const [wActive, setWActive] = useState(true);
  const [savingWhl, setSavingWhl] = useState(false);

  // Purchase Order Create Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poWholesalerId, setPoWholesalerId] = useState('');
  const [poInvoiceNum, setPoInvoiceNum] = useState('');
  const [poDate, setPoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poInitStatus, setPoInitStatus] = useState<'Draft' | 'Pending'>('Pending');
  const [poAdditionalCost, setPoAdditionalCost] = useState('0');
  const [poPaidAmount, setPoPaidAmount] = useState('0');
  const [poPayMethod, setPoPayMethod] = useState<SupplierPaymentMethod>('Bank Transfer');
  const [poPayRef, setPoPayRef] = useState('');
  const [poAttachment, setPoAttachment] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poRows, setPoRows] = useState<DraftPoRow[]>([]);
  const [savingPo, setSavingPo] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  // Receive Stock Modal
  const [receivePo, setReceivePo] = useState<PurchaseWithPayment | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, number>>({});
  const [receiveNote, setReceiveNote] = useState('');
  const [receiving, setReceiving] = useState(false);

  // Purchase Detail Modal
  const [poDetail, setPoDetail] = useState<{
    purchase: PurchaseWithPayment;
    wholesaler: Wholesaler | null;
    payments: SupplierPayment[];
  } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [wRes, pRes] = await Promise.all([
        apiFetch<{ wholesalers: WholesalerWithSummary[] }>('/api/admin/wholesalers', {
          auth: 'admin',
        }),
        apiFetch<{ purchases: PurchaseWithPayment[] }>('/api/admin/purchases', { auth: 'admin' }),
      ]);
      setWholesalers(wRes.wholesalers || []);
      setPurchases(pRes.purchases || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openWholesalerModal = (w?: Wholesaler) => {
    setEditingWhlId(w?.id || null);
    setWName(w?.name || '');
    setWCompany(w?.companyName || '');
    setWContactPerson(w?.contactPerson || '');
    setWPhone(w?.phone || '');
    setWWhatsapp(w?.whatsappNumber || '');
    setWEmail(w?.email || '');
    setWFacebook(w?.facebookUrl || '');
    setWAddress(w?.address || '');
    setWTerms(w?.paymentTerms || '');
    setWNotes(w?.notes || '');
    setWActive(w ? w.active : true);
    setError('');
    setWhlModalOpen(true);
  };

  const handleSaveWholesaler = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWhl(true);
    setError('');
    setFeedback('');
    try {
      const payload = {
        name: wName.trim(),
        companyName: wCompany.trim() || wName.trim(),
        contactPerson: wContactPerson.trim() || undefined,
        phone: wPhone.trim(),
        whatsappNumber: wWhatsapp.trim(),
        email: wEmail.trim(),
        facebookUrl: wFacebook.trim(),
        address: wAddress.trim() || 'Dhaka, Bangladesh',
        paymentTerms: wTerms.trim() || undefined,
        notes: wNotes.trim() || undefined,
        active: wActive,
      };
      if (editingWhlId) {
        await apiFetch(`/api/admin/wholesalers/${editingWhlId}`, {
          method: 'PUT',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Updated wholesaler "${payload.name}".`);
      } else {
        await apiFetch('/api/admin/wholesalers', {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Added wholesaler "${payload.name}".`);
      }
      setWhlModalOpen(false);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingWhl(false);
    }
  };

  const executeConfirmedRemoval = async () => {
    if (!pendingRemove) return;
    setConfirmDeleting(true);
    setConfirmDeleteError('');
    setError('');
    setFeedback('');
    try {
      if (pendingRemove.kind === 'wholesaler') {
        const w = pendingRemove.wholesaler;
        await apiFetch(`/api/admin/wholesalers/${w.id}`, {
          method: 'DELETE',
          auth: 'admin',
        });
        setFeedback(`Removed wholesaler "${w.name}".`);
        setPendingRemove(null);
        await loadAll();
      } else if (pendingRemove.kind === 'poRow') {
        setPoRows((prev) => prev.filter((_, i) => i !== pendingRemove.index));
        setPendingRemove(null);
      }
    } catch (err) {
      setConfirmDeleteError((err as Error).message);
    } finally {
      setConfirmDeleting(false);
    }
  };

  const firstProd = products.find((p) => p.variants.length > 0);

  const openNewPoModal = () => {
    setPoWholesalerId(wholesalers[0]?.id || '');
    setPoInvoiceNum('');
    setPoDate(new Date().toISOString().slice(0, 10));
    setPoExpectedDate('');
    setPoInitStatus('Pending');
    setPoAdditionalCost('0');
    setPoPaidAmount('0');
    setPoPayMethod('Bank Transfer');
    setPoPayRef('');
    setPoAttachment('');
    setPoNotes('');
    setPoRows(
      firstProd
        ? [
            {
              productId: firstProd.id,
              variantId: firstProd.variants[0].id,
              orderedQuantity: 10,
              unitCost: Math.max(100, Math.round(firstProd.discountedPrice * 0.5)),
              note: '',
            },
          ]
        : [],
    );
    setError('');
    setPoModalOpen(true);
  };

  const handleUploadInvoice = async (file: File) => {
    setUploadingAttachment(true);
    setError('');
    try {
      const url = await uploadAdminImage(file, { folder: 'banners' });
      setPoAttachment(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingAttachment(false);
    }
  };

  const poSubtotal = poRows.reduce(
    (s, r) => s + Math.max(0, r.orderedQuantity) * Math.max(0, r.unitCost),
    0,
  );
  const poGrandTotal = poSubtotal + Math.max(0, Number(poAdditionalCost) || 0);

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPo(true);
    setError('');
    setFeedback('');
    try {
      const payload = {
        wholesalerId: poWholesalerId,
        invoiceNumber: poInvoiceNum.trim() || undefined,
        purchaseDate: poDate ? new Date(poDate).toISOString() : undefined,
        expectedDeliveryDate: poExpectedDate ? new Date(poExpectedDate).toISOString() : undefined,
        status: poInitStatus,
        additionalCost: Math.max(0, Number(poAdditionalCost) || 0),
        paidAmount: Math.max(0, Number(poPaidAmount) || 0),
        paymentMethod: Number(poPaidAmount) > 0 ? poPayMethod : undefined,
        paymentReference: poPayRef.trim() || undefined,
        invoiceAttachment: poAttachment.trim() || undefined,
        notes: poNotes.trim() || undefined,
        items: poRows.map((r) => ({
          productId: r.productId,
          variantId: r.variantId,
          orderedQuantity: Math.max(1, Math.floor(r.orderedQuantity)),
          unitCost: Math.max(0, Number(r.unitCost) || 0),
          note: r.note.trim() || undefined,
        })),
      };
      const res = await apiFetch<{ purchase: PurchaseOrder }>('/api/admin/purchases', {
        method: 'POST',
        auth: 'admin',
        body: JSON.stringify(payload),
      });
      setPoModalOpen(false);
      setActiveTab('purchases');
      setFeedback(`Created purchase order ${res.purchase.purchaseNumber}.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingPo(false);
    }
  };

  const openReceiveModal = (po: PurchaseWithPayment) => {
    const initial: Record<string, number> = {};
    for (const item of po.items) {
      const remaining = Math.max(0, item.orderedQuantity - item.receivedQuantity);
      initial[item.variantId] = remaining;
    }
    setReceiveQtys(initial);
    setReceiveNote('');
    setError('');
    setReceivePo(po);
  };

  const handleConfirmReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivePo) return;
    setReceiving(true);
    setError('');
    setFeedback('');
    try {
      const items = Object.entries(receiveQtys)
        .filter(([, qty]) => qty > 0)
        .map(([variantId, quantity]) => ({ variantId, quantity: Math.floor(quantity) }));
      const res = await apiFetch<{ purchase: PurchaseOrder }>(
        `/api/admin/purchases/${receivePo.id}/receive`,
        {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify({
            items,
            note: receiveNote.trim() || undefined,
          }),
        },
      );
      setReceivePo(null);
      setFeedback(`Received stock into inventory for ${res.purchase.purchaseNumber}.`);
      await Promise.all([loadAll(), onRefreshStorefront()]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setReceiving(false);
    }
  };

  const handleOpenPoDetail = async (purchaseId: string) => {
    setError('');
    try {
      const res = await apiFetch<{
        purchase: PurchaseWithPayment;
        wholesaler: Wholesaler | null;
        payments: SupplierPayment[];
      }>(`/api/admin/purchases/${purchaseId}`, { auth: 'admin' });
      setPoDetail(res);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCancelPo = async (po: PurchaseWithPayment) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/purchases/${po.id}`, {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({ status: 'Cancelled' }),
      });
      setPoDetail(null);
      setFeedback(`Cancelled purchase order ${po.purchaseNumber}.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filteredWholesalers = wholesalers.filter((w) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      w.name.toLowerCase().includes(q) ||
      w.companyName.toLowerCase().includes(q) ||
      w.phone.toLowerCase().includes(q) ||
      (w.email || '').toLowerCase().includes(q)
    );
  });

  const filteredPurchases = purchases.filter((po) => {
    const matchStatus = poStatusFilter === 'All' || po.status === poStatusFilter;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      po.purchaseNumber.toLowerCase().includes(q) ||
      po.wholesalerName.toLowerCase().includes(q) ||
      (po.invoiceNumber || '').toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('wholesalers')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-sm ${
              activeTab === 'wholesalers'
                ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] text-neutral-300 border border-white/10'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Wholesalers ({wholesalers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('purchases')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-sm ${
              activeTab === 'purchases'
                ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] text-neutral-300 border border-white/10'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5" />
            <span>Purchase Orders ({purchases.length})</span>
          </button>
        </div>

        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openWholesalerModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/15 hover:border-[#D4AF37] text-xs text-white rounded-sm"
            >
              <Plus className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Add Wholesaler</span>
            </button>
            <button
              type="button"
              disabled={wholesalers.length === 0}
              onClick={openNewPoModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Purchase Order</span>
            </button>
          </div>
        )}
      </div>

      {feedback && <p className="text-xs text-[#D4AF37]">{feedback}</p>}
      {error && !whlModalOpen && !poModalOpen && !receivePo && (
        <p className="text-xs text-red-400">{error}</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              activeTab === 'wholesalers'
                ? 'Search suppliers by name, phone, company...'
                : 'Search PO #, invoice #, or supplier...'
            }
            aria-label="Search wholesale & purchases"
            className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] pl-9 pr-3 py-2 text-xs text-white rounded-sm"
          />
        </div>

        {activeTab === 'purchases' && (
          <div className="flex flex-wrap gap-1.5">
            {PO_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setPoStatusFilter(st)}
                className={`px-3 py-1.5 text-xs rounded-sm border transition-colors ${
                  poStatusFilter === st
                    ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37] font-semibold'
                    : 'border-white/10 bg-[#141414] text-neutral-400 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Wholesalers Directory */}
      {activeTab === 'wholesalers' && (
        <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                <tr>
                  <th className="py-3 px-4">Supplier / Company</th>
                  <th className="py-3 px-3">Contact Details</th>
                  <th className="py-3 px-3 text-right">Total Purchased</th>
                  <th className="py-3 px-3 text-right">Paid</th>
                  <th className="py-3 px-3 text-right">Outstanding Due</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 tabular-nums">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-neutral-400">
                      Loading suppliers...
                    </td>
                  </tr>
                ) : filteredWholesalers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-neutral-400">
                      No wholesalers found. Add a supplier to start recording purchase orders.
                    </td>
                  </tr>
                ) : (
                  filteredWholesalers.map((w) => {
                    const fin = w.financialSummary;
                    return (
                      <tr key={w.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setActiveProfileId(w.id)}
                            className="text-left font-medium text-[#D4AF37] hover:underline flex items-center gap-1.5"
                          >
                            <UserCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>{w.name}</span>
                          </button>
                          <p className="text-[11px] text-neutral-400 mt-0.5">{w.companyName}</p>
                        </td>
                        <td className="py-3 px-3 text-neutral-300">
                          <p className="font-mono text-white">{w.phone}</p>
                          <p className="text-[11px] text-neutral-500">
                            {w.whatsappNumber ? `WA: ${w.whatsappNumber}` : ''}
                            {w.email ? `${w.whatsappNumber ? ' · ' : ''}${w.email}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-white">
                          {formatBDT(fin?.totalPurchaseAmount || 0)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-emerald-400">
                          {formatBDT(fin?.totalPaid || 0)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono font-semibold ${
                            (fin?.outstandingDue || 0) > 0 ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          {formatBDT(fin?.outstandingDue || 0)}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 text-[10px] border rounded-sm ${
                              w.active
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                                : 'border-white/15 bg-white/5 text-neutral-400'
                            }`}
                          >
                            {w.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setActiveProfileId(w.id)}
                              className="px-2.5 py-1 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-[11px] font-semibold rounded-sm"
                            >
                              Open Profile
                            </button>
                            {canWrite && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openWholesalerModal(w)}
                                  className="px-2.5 py-1 border border-white/15 hover:border-[#D4AF37] text-[11px] text-white rounded-sm"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteError('');
                                    setPendingRemove({ kind: 'wholesaler', wholesaler: w });
                                  }}
                                  aria-label={`Delete wholesaler ${w.name}`}
                                  className="p-1.5 border border-white/15 hover:border-red-400 text-neutral-400 hover:text-red-400 rounded-sm"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Purchase Orders Table */}
      {activeTab === 'purchases' && (
        <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                <tr>
                  <th className="py-3 px-4">PO # / Invoice</th>
                  <th className="py-3 px-3">Wholesaler</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3 text-right">Qty (Rec/Ord)</th>
                  <th className="py-3 px-3 text-right">Total Cost</th>
                  <th className="py-3 px-3 text-right">Due</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 tabular-nums">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-neutral-400">
                      Loading purchase orders...
                    </td>
                  </tr>
                ) : filteredPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-neutral-400">
                      No purchase orders match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredPurchases.map((po) => {
                    const ordUnits = po.items.reduce((s, i) => s + i.orderedQuantity, 0);
                    const recUnits = po.items.reduce((s, i) => s + i.receivedQuantity, 0);
                    const canReceive =
                      canWrite &&
                      ['Draft', 'Pending', 'Partially Received'].includes(po.status) &&
                      recUnits < ordUnits;
                    return (
                      <tr key={po.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => handleOpenPoDetail(po.id)}
                            className="font-mono text-[#D4AF37] hover:underline font-semibold"
                          >
                            {po.purchaseNumber}
                          </button>
                          {po.invoiceNumber && (
                            <p className="text-[11px] font-mono text-neutral-500">
                              Inv: {po.invoiceNumber}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => setActiveProfileId(po.wholesalerId)}
                            className="text-white hover:text-[#D4AF37] hover:underline text-left"
                          >
                            {po.wholesalerName}
                          </button>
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
                        <td
                          className={`py-3 px-3 text-right font-mono ${
                            (po.dueAmount || 0) > 0 ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          {formatBDT(po.dueAmount || 0)}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 text-[10px] border rounded-sm font-medium ${
                              po.status === 'Received'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                                : po.status === 'Partially Received'
                                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                  : po.status === 'Cancelled'
                                    ? 'border-red-500/30 bg-red-500/10 text-red-400'
                                    : 'border-white/15 bg-[#0B0B0B] text-neutral-300'
                            }`}
                          >
                            {po.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canReceive && (
                              <button
                                type="button"
                                onClick={() => openReceiveModal(po)}
                                className="px-2.5 py-1 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-[11px] font-semibold rounded-sm"
                              >
                                Receive Stock
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenPoDetail(po.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-white/15 hover:border-[#D4AF37] text-[11px] text-white rounded-sm"
                            >
                              <Receipt className="w-3 h-3 text-[#D4AF37]" />
                              <span>Details</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Wholesaler Create / Edit Modal */}
      {whlModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingWhlId ? 'Edit Wholesaler' : 'Add Wholesaler'}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWhlModalOpen(false);
          }}
        >
          <div className="w-full max-w-xl bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 max-h-[90dvh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-display text-lg font-semibold text-white">
                {editingWhlId ? 'Edit Wholesaler Profile' : 'Register New Wholesaler'}
              </h3>
              <button
                type="button"
                onClick={() => setWhlModalOpen(false)}
                aria-label="Close wholesaler modal"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveWholesaler} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="w-name" className="block text-neutral-400 mb-1">
                    Supplier Name *
                  </label>
                  <input
                    id="w-name"
                    type="text"
                    required
                    value={wName}
                    onChange={(e) => setWName(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="w-company" className="block text-neutral-400 mb-1">
                    Company / Mill Name
                  </label>
                  <input
                    id="w-company"
                    type="text"
                    value={wCompany}
                    onChange={(e) => setWCompany(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-white rounded-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="w-phone" className="block text-neutral-400 mb-1">
                    Primary Phone *
                  </label>
                  <input
                    id="w-phone"
                    type="tel"
                    required
                    value={wPhone}
                    onChange={(e) => setWPhone(e.target.value)}
                    placeholder="+8801711000000"
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="w-wa" className="block text-neutral-400 mb-1">
                    WhatsApp Number (Optional)
                  </label>
                  <input
                    id="w-wa"
                    type="tel"
                    value={wWhatsapp}
                    onChange={(e) => setWWhatsapp(e.target.value)}
                    placeholder="+8801711000000"
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-white rounded-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="w-email" className="block text-neutral-400 mb-1">
                    Email Address (Optional)
                  </label>
                  <input
                    id="w-email"
                    type="email"
                    value={wEmail}
                    onChange={(e) => setWEmail(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="w-fb" className="block text-neutral-400 mb-1">
                    Facebook Page URL (Optional)
                  </label>
                  <input
                    id="w-fb"
                    type="url"
                    value={wFacebook}
                    onChange={(e) => setWFacebook(e.target.value)}
                    placeholder="https://facebook.com/..."
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-white rounded-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="w-person" className="block text-neutral-400 mb-1">
                    Contact Person
                  </label>
                  <input
                    id="w-person"
                    type="text"
                    value={wContactPerson}
                    onChange={(e) => setWContactPerson(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="w-terms" className="block text-neutral-400 mb-1">
                    Payment Terms
                  </label>
                  <input
                    id="w-terms"
                    type="text"
                    value={wTerms}
                    onChange={(e) => setWTerms(e.target.value)}
                    placeholder="e.g. Net 15 Days"
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="w-addr" className="block text-neutral-400 mb-1">
                  Address
                </label>
                <input
                  id="w-addr"
                  type="text"
                  value={wAddress}
                  onChange={(e) => setWAddress(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                />
              </div>

              <div>
                <label htmlFor="w-notes" className="block text-neutral-400 mb-1">
                  Internal Supplier Notes
                </label>
                <textarea
                  id="w-notes"
                  rows={2}
                  value={wNotes}
                  onChange={(e) => setWNotes(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={wActive}
                  onChange={(e) => setWActive(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                <span className="text-neutral-200">Active Wholesaler</span>
              </label>

              {error && <p className="text-red-400">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWhlModalOpen(false)}
                  className="px-4 py-2 border border-white/15 text-neutral-300 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingWhl}
                  className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
                >
                  {savingWhl ? 'Saving...' : editingWhlId ? 'Save Changes' : 'Register Wholesaler'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Purchase Order Modal */}
      {poModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Purchase Order"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPoModalOpen(false);
          }}
        >
          <div className="w-full max-w-3xl bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 max-h-[90dvh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-display text-lg font-semibold text-white">
                Create Wholesale Purchase Order
              </h3>
              <button
                type="button"
                onClick={() => setPoModalOpen(false)}
                aria-label="Close purchase modal"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePo} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="po-whl" className="block text-neutral-400 mb-1">
                    Wholesaler *
                  </label>
                  <select
                    id="po-whl"
                    value={poWholesalerId}
                    onChange={(e) => setPoWholesalerId(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  >
                    {wholesalers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.companyName})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="po-status" className="block text-neutral-400 mb-1">
                    Initial Status
                  </label>
                  <select
                    id="po-status"
                    value={poInitStatus}
                    onChange={(e) => setPoInitStatus(e.target.value as 'Draft' | 'Pending')}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  >
                    <option value="Pending">Pending (Confirmed PO)</option>
                    <option value="Draft">Draft</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="po-inv" className="block text-neutral-400 mb-1">
                    Supplier Invoice #
                  </label>
                  <input
                    id="po-inv"
                    type="text"
                    value={poInvoiceNum}
                    onChange={(e) => setPoInvoiceNum(e.target.value)}
                    placeholder="INV-2026-01"
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="po-date" className="block text-neutral-400 mb-1">
                    Purchase Date
                  </label>
                  <input
                    id="po-date"
                    type="date"
                    value={poDate}
                    onChange={(e) => setPoDate(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="po-exp" className="block text-neutral-400 mb-1">
                    Expected Delivery
                  </label>
                  <input
                    id="po-exp"
                    type="date"
                    value={poExpectedDate}
                    onChange={(e) => setPoExpectedDate(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-1.5 text-white rounded-sm"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#C5A059] uppercase tracking-wider">
                    Purchase Line Items
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!firstProd) return;
                      setPoRows((prev) => [
                        ...prev,
                        {
                          productId: firstProd.id,
                          variantId: firstProd.variants[0].id,
                          orderedQuantity: 10,
                          unitCost: Math.max(100, Math.round(firstProd.discountedPrice * 0.5)),
                          note: '',
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-white/15 hover:border-[#D4AF37] text-white rounded-sm"
                  >
                    <Plus className="w-3 h-3 text-[#D4AF37]" />
                    <span>Add Line</span>
                  </button>
                </div>

                {poRows.map((row, idx) => {
                  const prod = products.find((p) => p.id === row.productId);
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#0B0B0B] border border-white/10 p-2.5 rounded-sm"
                    >
                      <select
                        aria-label={`Purchase product row ${idx + 1}`}
                        value={row.productId}
                        onChange={(e) => {
                          const p = products.find((pr) => pr.id === e.target.value);
                          setPoRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    productId: e.target.value,
                                    variantId: p?.variants[0]?.id || '',
                                  }
                                : r,
                            ),
                          );
                        }}
                        className="sm:col-span-4 bg-[#141414] border border-white/15 px-2 py-1.5 text-white rounded-sm"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label={`Purchase variant row ${idx + 1}`}
                        value={row.variantId}
                        onChange={(e) =>
                          setPoRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, variantId: e.target.value } : r)),
                          )
                        }
                        className="sm:col-span-3 bg-[#141414] border border-white/15 px-2 py-1.5 text-white rounded-sm"
                      >
                        {(prod?.variants || []).map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.color}/{v.size} ({v.sku})
                          </option>
                        ))}
                      </select>

                      <input
                        type="number"
                        min={1}
                        aria-label={`Ordered qty row ${idx + 1}`}
                        value={row.orderedQuantity}
                        onChange={(e) =>
                          setPoRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, orderedQuantity: Math.max(1, Number(e.target.value) || 1) }
                                : r,
                            ),
                          )
                        }
                        placeholder="Qty"
                        className="sm:col-span-2 bg-[#141414] border border-white/15 px-2 py-1.5 font-mono text-white rounded-sm"
                      />

                      <input
                        type="number"
                        min={0}
                        step="any"
                        aria-label={`Unit cost row ${idx + 1}`}
                        value={row.unitCost}
                        onChange={(e) =>
                          setPoRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, unitCost: Math.max(0, Number(e.target.value) || 0) }
                                : r,
                            ),
                          )
                        }
                        placeholder="Unit Cost"
                        className="sm:col-span-2 bg-[#141414] border border-white/15 px-2 py-1.5 font-mono text-[#D4AF37] rounded-sm"
                      />

                      <button
                        type="button"
                        disabled={poRows.length <= 1}
                        onClick={() => {
                          setConfirmDeleteError('');
                          setPendingRemove({
                            kind: 'poRow',
                            index: idx,
                            label: selectedProd?.name || `Purchase Line #${idx + 1}`,
                          });
                        }}
                        aria-label={`Remove purchase line ${idx + 1}`}
                        className="sm:col-span-1 p-1.5 text-neutral-400 hover:text-red-400 disabled:opacity-30 justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm">
                <div>
                  <label htmlFor="po-addcost" className="block text-neutral-400 mb-1">
                    Shipping / Misc Cost
                  </label>
                  <input
                    id="po-addcost"
                    type="number"
                    min={0}
                    value={poAdditionalCost}
                    onChange={(e) => setPoAdditionalCost(e.target.value)}
                    className="w-full bg-[#141414] border border-white/15 px-2.5 py-1.5 font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="po-paid" className="block text-neutral-400 mb-1">
                    Advance Paid Now
                  </label>
                  <input
                    id="po-paid"
                    type="number"
                    min={0}
                    value={poPaidAmount}
                    onChange={(e) => setPoPaidAmount(e.target.value)}
                    className="w-full bg-[#141414] border border-white/15 px-2.5 py-1.5 font-mono text-emerald-400 rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="po-paym" className="block text-neutral-400 mb-1">
                    Payment Method
                  </label>
                  <select
                    id="po-paym"
                    value={poPayMethod}
                    onChange={(e) => setPoPayMethod(e.target.value as SupplierPaymentMethod)}
                    className="w-full bg-[#141414] border border-white/15 px-2.5 py-1.5 text-white rounded-sm"
                  >
                    {['Bank Transfer', 'Cash', 'bKash', 'Nagad', 'Cheque', 'Other'].map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <p className="text-neutral-500">Grand PO Total</p>
                  <p className="font-mono text-base font-semibold text-[#D4AF37] mt-1">
                    {formatBDT(poGrandTotal)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="po-att" className="block text-neutral-400 mb-1">
                    Invoice Attachment (URL or Upload)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="po-att"
                      type="text"
                      value={poAttachment}
                      onChange={(e) => setPoAttachment(e.target.value)}
                      placeholder="/uploads/... or URL"
                      className="flex-1 bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                    />
                    <label className="inline-flex items-center gap-1 px-3 py-2 bg-[#1C1C1C] border border-white/15 text-white rounded-sm cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingAttachment ? '...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleUploadInvoice(file);
                        }}
                      />
                    </label>
                  </div>
                </div>
                <div>
                  <label htmlFor="po-notes" className="block text-neutral-400 mb-1">
                    Notes
                  </label>
                  <input
                    id="po-notes"
                    type="text"
                    value={poNotes}
                    onChange={(e) => setPoNotes(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                  />
                </div>
              </div>

              {error && <p className="text-red-400">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPoModalOpen(false)}
                  className="px-4 py-2 border border-white/15 text-neutral-300 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPo}
                  className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
                >
                  {savingPo ? 'Saving...' : 'Create Purchase Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive Stock Modal (Partial or Full) */}
      {receivePo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Receive Stock for ${receivePo.purchaseNumber}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReceivePo(null);
          }}
        >
          <div className="w-full max-w-xl bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  Receive Stock · {receivePo.purchaseNumber}
                </h3>
                <p className="text-xs text-neutral-400">{receivePo.wholesalerName}</p>
              </div>
              <button
                type="button"
                onClick={() => setReceivePo(null)}
                aria-label="Close receive modal"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmReceive} className="space-y-3 text-xs">
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {receivePo.items.map((item) => {
                  const remaining = Math.max(0, item.orderedQuantity - item.receivedQuantity);
                  return (
                    <div
                      key={item.variantId}
                      className="flex items-center justify-between gap-3 bg-[#0B0B0B] border border-white/10 p-3 rounded-sm"
                    >
                      <div>
                        <p className="text-white font-medium">{item.productName}</p>
                        <p className="text-[11px] font-mono text-neutral-400">
                          {item.sku} · {item.color}/{item.size} · Rec {item.receivedQuantity}/
                          {item.orderedQuantity} (Rem: {remaining})
                        </p>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={remaining}
                        disabled={remaining === 0}
                        aria-label={`Receive qty for ${item.sku}`}
                        value={receiveQtys[item.variantId] ?? 0}
                        onChange={(e) =>
                          setReceiveQtys((prev) => ({
                            ...prev,
                            [item.variantId]: Math.max(
                              0,
                              Math.min(remaining, Number.parseInt(e.target.value, 10) || 0),
                            ),
                          }))
                        }
                        className="w-24 bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-2.5 py-1.5 font-mono text-white rounded-sm text-right"
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label htmlFor="rec-note" className="block text-neutral-400 mb-1">
                  Warehouse Receiving Note
                </label>
                <input
                  id="rec-note"
                  type="text"
                  value={receiveNote}
                  onChange={(e) => setReceiveNote(e.target.value)}
                  placeholder="e.g. QC passed on batch 1 cartons"
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-white rounded-sm"
                />
              </div>

              {error && <p className="text-red-400">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReceivePo(null)}
                  className="px-4 py-2 border border-white/15 text-neutral-300 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={receiving}
                  className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] font-semibold rounded-sm disabled:opacity-50"
                >
                  {receiving ? 'Updating Inventory...' : 'Confirm & Receive Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Purchase Detail / Invoice Modal */}
      {poDetail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Purchase Invoice ${poDetail.purchase.purchaseNumber}`}
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPoDetail(null);
          }}
        >
          <div className="w-full max-w-2xl bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 max-h-[90dvh] overflow-y-auto space-y-5 text-xs">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/10">
              <div>
                <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">
                  Purchase Order &amp; Supplier Invoice
                </p>
                <h3 className="font-display text-xl font-semibold text-white mt-0.5">
                  {poDetail.purchase.purchaseNumber}
                </h3>
                <p className="text-neutral-400 mt-0.5">
                  Supplier: {poDetail.purchase.wholesalerName}
                  {poDetail.purchase.invoiceNumber
                    ? ` · Invoice #${poDetail.purchase.invoiceNumber}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPoDetail(null)}
                aria-label="Close purchase invoice detail"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm">
              <div>
                <p className="text-neutral-500">Status</p>
                <p className="text-white font-semibold mt-0.5">{poDetail.purchase.status}</p>
              </div>
              <div>
                <p className="text-neutral-500">Total Cost</p>
                <p className="font-mono text-[#D4AF37] font-semibold mt-0.5">
                  {formatBDT(poDetail.purchase.totalCost)}
                </p>
              </div>
              <div>
                <p className="text-neutral-500">Paid</p>
                <p className="font-mono text-emerald-400 mt-0.5">
                  {formatBDT(
                    poDetail.payments.reduce((s, p) => s + p.amount, 0),
                  )}
                </p>
              </div>
              <div>
                <p className="text-neutral-500">Date</p>
                <p className="text-white mt-0.5">
                  {new Date(poDetail.purchase.purchaseDate).toLocaleDateString()}
                </p>
              </div>
            </div>

            {poDetail.purchase.invoiceAttachment && (
              <div>
                <a
                  href={poDetail.purchase.invoiceAttachment}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#D4AF37] hover:underline"
                >
                  View Attached Supplier Invoice ↗
                </a>
              </div>
            )}

            <div className="border border-white/10 rounded-sm overflow-hidden">
              <table className="w-full text-left">
                <thead className="bg-[#0B0B0B] text-neutral-400 border-b border-white/10">
                  <tr>
                    <th className="py-2.5 px-3">Product / Variant</th>
                    <th className="py-2.5 px-3 text-right">Ordered</th>
                    <th className="py-2.5 px-3 text-right">Received</th>
                    <th className="py-2.5 px-3 text-right">Unit Cost</th>
                    <th className="py-2.5 px-3 text-right">Line Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {poDetail.purchase.items.map((item) => (
                    <tr key={item.variantId}>
                      <td className="py-2.5 px-3 text-white">
                        {item.productName} ({item.color}/{item.size})
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{item.orderedQuantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                        {item.receivedQuantity}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {formatBDT(item.unitCost)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-white">
                        {formatBDT(item.totalCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {poDetail.purchase.receiveLogs && poDetail.purchase.receiveLogs.length > 0 && (
              <div className="space-y-2">
                <p className="text-[#C5A059] uppercase tracking-wider font-semibold">
                  Receiving History
                </p>
                <div className="space-y-2">
                  {poDetail.purchase.receiveLogs.map((log) => (
                    <div
                      key={log.id}
                      className="bg-[#0B0B0B] border border-white/10 p-3 rounded-sm space-y-1"
                    >
                      <div className="flex justify-between text-neutral-300">
                        <span>By {log.receivedBy}</span>
                        <span>{new Date(log.receivedAt).toLocaleString()}</span>
                      </div>
                      {log.note && <p className="text-neutral-400">{log.note}</p>}
                      <p className="font-mono text-[11px] text-[#D4AF37]">
                        {log.items.map((i) => `${i.sku} +${i.quantity}`).join(', ')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-between items-center pt-2">
              {canWrite &&
              ['Draft', 'Pending'].includes(poDetail.purchase.status) &&
              poDetail.purchase.items.every((i) => i.receivedQuantity === 0) ? (
                <button
                  type="button"
                  onClick={() => handleCancelPo(poDetail.purchase)}
                  className="px-3.5 py-2 border border-red-500/40 text-red-400 hover:bg-red-500/10 rounded-sm"
                >
                  Cancel Purchase Order
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setPoDetail(null)}
                className="px-4 py-2 bg-[#D4AF37] text-[#0B0B0B] font-semibold rounded-sm"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clickable Wholesaler Profile Drawer */}
      <WholesalerProfileDrawer
        wholesalerId={activeProfileId}
        adminRole={adminRole}
        onClose={() => setActiveProfileId(null)}
        onEditWholesaler={(w) => openWholesalerModal(w)}
        onOpenPurchaseDetail={(id) => handleOpenPoDetail(id)}
        onDataChanged={() => loadAll()}
      />

      <ConfirmDeleteModal
        open={Boolean(pendingRemove)}
        title={pendingRemove?.kind === 'wholesaler' ? 'Delete Wholesaler' : 'Remove Purchase Item'}
        itemName={
          pendingRemove?.kind === 'wholesaler'
            ? pendingRemove.wholesaler.name
            : pendingRemove?.kind === 'poRow'
              ? pendingRemove.label
              : ''
        }
        itemMeta={
          pendingRemove?.kind === 'wholesaler'
            ? `${pendingRemove.wholesaler.companyName} · ${pendingRemove.wholesaler.phone}`
            : undefined
        }
        description={
          pendingRemove?.kind === 'wholesaler'
            ? 'This supplier will be permanently removed if they have no linked purchase history.'
            : 'Remove this line item from the purchase order?'
        }
        confirmLabel={pendingRemove?.kind === 'wholesaler' ? 'Confirm Delete' : 'Confirm Remove'}
        deleting={confirmDeleting}
        errorMsg={confirmDeleteError}
        onCancel={() => {
          if (!confirmDeleting) {
            setPendingRemove(null);
            setConfirmDeleteError('');
          }
        }}
        onConfirm={executeConfirmedRemoval}
      />
    </div>
  );
}
