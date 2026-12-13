import { useEffect, useMemo, useState } from 'react';
import { Layers, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, uploadAdminImage } from '../../lib/api';
import { formatBDT, hasPermission } from '../../shared/commerce';
import { computeComboPricing, computeComboRegularValue } from '../../shared/erp';
import type { AdminRole, Combo, Product } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface ComboManagementTabProps {
  products: Product[];
  adminRole?: AdminRole;
  onRefreshStorefront: () => Promise<void>;
}

interface DraftComboRow {
  productId: string;
  variantId: string;
  quantity: number;
}

export function ComboManagementTab({
  products,
  adminRole = 'Super Admin',
  onRefreshStorefront,
}: ComboManagementTabProps) {
  const canWrite = hasPermission(adminRole, 'combos:write');
  const [combos, setCombos] = useState<Combo[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  type PendingComboRemove =
    | { kind: 'combo'; combo: Combo }
    | { kind: 'row'; index: number; label: string };
  const [pendingRemove, setPendingRemove] = useState<PendingComboRemove | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);
  const [confirmDeleteError, setConfirmDeleteError] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [image, setImage] = useState('');
  const [discountedPrice, setDiscountedPrice] = useState('0');
  const [active, setActive] = useState(true);
  const [featured, setFeatured] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [rows, setRows] = useState<DraftComboRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  const loadCombos = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ combos: Combo[] }>('/api/admin/combos', { auth: 'admin' });
      setCombos(res.combos || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCombos();
  }, []);

  const firstProductWithVariant = useMemo(
    () => products.find((p) => p.variants.length > 0),
    [products],
  );

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setSlug('');
    setDescription('');
    setImage(firstProductWithVariant?.images[0] || '');
    const defaultRow: DraftComboRow = firstProductWithVariant
      ? {
          productId: firstProductWithVariant.id,
          variantId: firstProductWithVariant.variants[0].id,
          quantity: 1,
        }
      : { productId: '', variantId: '', quantity: 1 };
    setRows([defaultRow]);
    const initialRegular = firstProductWithVariant
      ? computeComboRegularValue({ items: [defaultRow] }, products)
      : 0;
    setDiscountedPrice(String(Math.max(0, Math.round(initialRegular * 0.9))));
    setActive(true);
    setFeatured(false);
    setStartsAt('');
    setEndsAt('');
    setError('');
    setModalOpen(true);
  };

  const openEditModal = (combo: Combo) => {
    setEditingId(combo.id);
    setName(combo.name);
    setSlug(combo.slug);
    setDescription(combo.description);
    setImage(combo.image);
    setRows(
      combo.items.map((i) => ({
        productId: i.productId,
        variantId: i.variantId,
        quantity: i.quantity,
      })),
    );
    setDiscountedPrice(String(combo.discountedPrice));
    setActive(combo.active);
    setFeatured(combo.featured);
    setStartsAt(combo.startsAt ? combo.startsAt.slice(0, 16) : '');
    setEndsAt(combo.endsAt ? combo.endsAt.slice(0, 16) : '');
    setError('');
    setModalOpen(true);
  };

  const handleUploadImage = async (file: File) => {
    setUploadingImg(true);
    setError('');
    try {
      const url = await uploadAdminImage(file, { folder: 'products' });
      setImage(url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingImg(false);
    }
  };

  const calculatedRegularValue = useMemo(
    () => computeComboRegularValue({ items: rows }, products),
    [rows, products],
  );
  const parsedDiscounted = Math.max(0, Number(discountedPrice) || 0);
  const pricingPreview = useMemo(
    () => computeComboPricing(calculatedRegularValue, parsedDiscounted),
    [calculatedRegularValue, parsedDiscounted],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const validRows = rows.filter((r) => r.productId && r.variantId && r.quantity >= 1);
    if (validRows.length === 0) {
      setError('Add at least one valid product variant to this combo bundle.');
      return;
    }
    if (parsedDiscounted <= 0) {
      setError('Bundle offer price must be greater than 0 BDT.');
      return;
    }
    if (calculatedRegularValue > 0 && parsedDiscounted > calculatedRegularValue) {
      setError('Bundle offer price cannot exceed the component regular total.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        slug: slug.trim() || undefined,
        description: description.trim(),
        image: image.trim() || undefined,
        items: validRows.map((r) => ({
          productId: r.productId,
          variantId: r.variantId,
          quantity: Math.max(1, Math.floor(r.quantity)),
        })),
        discountedPrice: parsedDiscounted,
        active,
        featured,
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
      };

      if (editingId) {
        await apiFetch(`/api/admin/combos/${editingId}`, {
          method: 'PUT',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Updated combo "${payload.name}".`);
      } else {
        await apiFetch('/api/admin/combos', {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Created combo "${payload.name}".`);
      }
      setModalOpen(false);
      await Promise.all([loadCombos(), onRefreshStorefront()]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const executeConfirmedRemoval = async () => {
    if (!pendingRemove) return;
    setConfirmDeleting(true);
    setConfirmDeleteError('');
    setFeedback('');
    setError('');
    try {
      if (pendingRemove.kind === 'combo') {
        const combo = pendingRemove.combo;
        await apiFetch(`/api/admin/combos/${combo.id}`, {
          method: 'DELETE',
          auth: 'admin',
        });
        setFeedback(`Deleted combo "${combo.name}".`);
        setPendingRemove(null);
        await Promise.all([loadCombos(), onRefreshStorefront()]);
      } else if (pendingRemove.kind === 'row') {
        setRows((prev) => prev.filter((_, i) => i !== pendingRemove.index));
        setPendingRemove(null);
      }
    } catch (err) {
      setConfirmDeleteError((err as Error).message);
    } finally {
      setConfirmDeleting(false);
    }
  };

  const filtered = combos.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.slug.toLowerCase().includes(q) ||
      c.items.some((i) => (i.productName || '').toLowerCase().includes(q))
    );
  });

  const activeCount = combos.filter((c) => c.active && (c.availableQuantity || 0) > 0).length;
  const featuredCount = combos.filter((c) => c.featured).length;
  const avgDiscount =
    combos.length > 0
      ? Math.round(combos.reduce((s, c) => s + (c.discountPercentage || 0), 0) / combos.length)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Combo &amp; Bundle Management
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Dynamic virtual bundles calculated from live component variant stock (never stored as independent stock).
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Create Combo Bundle</span>
          </button>
        )}
      </div>

      {feedback && <p className="text-xs text-[#D4AF37]">{feedback}</p>}
      {error && !modalOpen && <p className="text-xs text-red-400">{error}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">Total Combos</p>
          <p className="font-mono text-2xl font-semibold text-white mt-1">{combos.length}</p>
        </div>
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">In-Stock &amp; Active</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 mt-1">{activeCount}</p>
        </div>
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">Featured Combos</p>
          <p className="font-mono text-2xl font-semibold text-[#D4AF37] mt-1">{featuredCount}</p>
        </div>
        <div className="bg-[#141414] border border-white/10 p-4 rounded-sm">
          <p className="text-xs text-neutral-400">Avg Bundle Savings</p>
          <p className="font-mono text-2xl font-semibold text-white mt-1">{avgDiscount}%</p>
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search combos by name or product..."
          aria-label="Search combos"
          className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] pl-9 pr-3 py-2 text-xs text-white rounded-sm"
        />
      </div>

      {loading ? (
        <div className="bg-[#141414] border border-white/10 p-8 text-center text-xs text-neutral-400 rounded-sm">
          Loading combos...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#141414] border border-white/10 p-8 text-center text-xs text-neutral-400 rounded-sm">
          No combo bundles match your query. Create one to showcase curated sets on the storefront.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filtered.map((combo) => {
            const avail = combo.availableQuantity ?? 0;
            return (
              <div
                key={combo.id}
                className="bg-[#141414] border border-white/10 rounded-sm p-5 flex gap-4"
              >
                <div className="w-24 h-28 bg-[#0B0B0B] border border-white/10 rounded-sm overflow-hidden shrink-0">
                  <SafeImage
                    src={combo.image}
                    alt={combo.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-sm border font-medium ${
                            combo.active
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                              : 'border-white/15 bg-white/5 text-neutral-400'
                          }`}
                        >
                          {combo.active ? 'Active' : 'Inactive'}
                        </span>
                        {combo.featured && (
                          <span className="text-[10px] px-2 py-0.5 rounded-sm border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#D4AF37] font-medium">
                            Featured
                          </span>
                        )}
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-sm border font-mono ${
                            avail > 0
                              ? 'border-white/15 bg-[#0B0B0B] text-white'
                              : 'border-red-500/30 bg-red-500/10 text-red-400'
                          }`}
                        >
                          {avail > 0 ? `${avail} Sets Avail` : 'Out of Stock'}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-white truncate">
                        {combo.name}
                      </h3>
                    </div>

                    {canWrite && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(combo)}
                          className="px-2.5 py-1 border border-white/15 hover:border-[#D4AF37] text-[11px] text-white rounded-sm"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteError('');
                            setPendingRemove({ kind: 'combo', combo });
                          }}
                          aria-label={`Delete combo ${combo.name}`}
                          className="p-1.5 border border-white/15 hover:border-red-400 text-neutral-400 hover:text-red-400 rounded-sm"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 text-xs text-neutral-300">
                    {combo.items.map((item, idx) => (
                      <div key={`${item.variantId}-${idx}`} className="flex items-center gap-1.5 truncate">
                        <Layers className="w-3 h-3 text-[#D4AF37] shrink-0" />
                        <span className="truncate">
                          {item.productName || item.productId} ({item.variantLabel || item.variantId}) ×{' '}
                          {item.quantity}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono font-semibold text-[#D4AF37]">
                        {formatBDT(combo.discountedPrice)}
                      </span>
                      <span className="font-mono text-neutral-500 line-through">
                        {formatBDT(combo.regularPrice)}
                      </span>
                      {combo.discountPercentage > 0 && (
                        <span className="text-[11px] text-emerald-400">
                          (-{combo.discountPercentage}%)
                        </span>
                      )}
                    </div>
                    {(combo.startsAt || combo.endsAt) && (
                      <span className="text-[11px] text-neutral-500">
                        {combo.startsAt ? combo.startsAt.slice(0, 10) : 'Now'} →{' '}
                        {combo.endsAt ? combo.endsAt.slice(0, 10) : 'Open'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Combo Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit Combo Bundle' : 'Create Combo Bundle'}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-2xl bg-[#141414] border border-[#D4AF37]/40 rounded-sm p-6 max-h-[90dvh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-display text-lg font-semibold text-white">
                {editingId ? 'Edit Combo Bundle' : 'Create Combo Bundle'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close combo modal"
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cmb-name" className="block text-xs text-neutral-400 mb-1">
                    Combo Name *
                  </label>
                  <input
                    id="cmb-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. The Obsidian Signature Edit"
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="cmb-slug" className="block text-xs text-neutral-400 mb-1">
                    URL Slug (Optional)
                  </label>
                  <input
                    id="cmb-slug"
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="auto-generated-from-name"
                    className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cmb-desc" className="block text-xs text-neutral-400 mb-1">
                  Bundle Description
                </label>
                <textarea
                  id="cmb-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                />
              </div>

              <div>
                <label htmlFor="cmb-img" className="block text-xs text-neutral-400 mb-1">
                  Bundle Image URL or Upload
                </label>
                <div className="flex gap-2">
                  <input
                    id="cmb-img"
                    type="text"
                    value={image}
                    onChange={(e) => setImage(e.target.value)}
                    placeholder="/uploads/... or https://..."
                    className="flex-1 bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] border border-white/15 text-xs text-white rounded-sm cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingImg ? 'Uploading...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUploadImage(file);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#C5A059] uppercase tracking-wider">
                    Bundle Products &amp; Variants
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!firstProductWithVariant) return;
                      setRows((prev) => [
                        ...prev,
                        {
                          productId: firstProductWithVariant.id,
                          variantId: firstProductWithVariant.variants[0].id,
                          quantity: 1,
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-white/15 hover:border-[#D4AF37] text-[11px] text-white rounded-sm"
                  >
                    <Plus className="w-3 h-3 text-[#D4AF37]" />
                    <span>Add Item</span>
                  </button>
                </div>

                {rows.map((row, idx) => {
                  const selectedProd = products.find((p) => p.id === row.productId);
                  const variants = selectedProd?.variants || [];
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#0B0B0B] border border-white/10 p-2.5 rounded-sm"
                    >
                      <select
                        aria-label={`Product row ${idx + 1}`}
                        value={row.productId}
                        onChange={(e) => {
                          const nextProd = products.find((p) => p.id === e.target.value);
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    productId: e.target.value,
                                    variantId: nextProd?.variants[0]?.id || '',
                                  }
                                : r,
                            ),
                          );
                        }}
                        className="sm:col-span-5 bg-[#141414] border border-white/15 px-2.5 py-1.5 text-xs text-white rounded-sm"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label={`Variant row ${idx + 1}`}
                        value={row.variantId}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, variantId: e.target.value } : r)),
                          )
                        }
                        className="sm:col-span-4 bg-[#141414] border border-white/15 px-2.5 py-1.5 text-xs text-white rounded-sm"
                      >
                        {variants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.color} / {v.size} ({v.stock} stk)
                          </option>
                        ))}
                      </select>

                      <input
                        type="number"
                        min={1}
                        max={50}
                        aria-label={`Quantity row ${idx + 1}`}
                        value={row.quantity}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, quantity: Math.max(1, Number(e.target.value) || 1) }
                                : r,
                            ),
                          )
                        }
                        className="sm:col-span-2 bg-[#141414] border border-white/15 px-2.5 py-1.5 text-xs font-mono text-white rounded-sm"
                      />

                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        onClick={() => {
                          setConfirmDeleteError('');
                          setPendingRemove({
                            kind: 'row',
                            index: idx,
                            label: selectedProd?.name || `Bundle Item #${idx + 1}`,
                          });
                        }}
                        aria-label={`Remove item row ${idx + 1}`}
                        className="sm:col-span-1 p-1.5 text-neutral-400 hover:text-red-400 disabled:opacity-30 justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#0B0B0B] border border-white/10 p-3.5 rounded-sm text-xs">
                <div>
                  <p className="text-neutral-500">Component Regular Total</p>
                  <p className="font-mono text-sm text-white mt-1">
                    {formatBDT(calculatedRegularValue)}
                  </p>
                </div>
                <div>
                  <label htmlFor="cmb-price" className="block text-neutral-400 mb-1">
                    Bundle Offer Price (BDT) *
                  </label>
                  <input
                    id="cmb-price"
                    type="number"
                    min={1}
                    required
                    value={discountedPrice}
                    onChange={(e) => setDiscountedPrice(e.target.value)}
                    className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-2.5 py-1.5 font-mono text-xs text-[#D4AF37] rounded-sm"
                  />
                </div>
                <div>
                  <p className="text-neutral-500">Customer Savings</p>
                  <p className="font-mono text-sm text-emerald-400 mt-1">
                    {pricingPreview.discountPercentage}% ({formatBDT(pricingPreview.savings)})
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cmb-start" className="block text-xs text-neutral-400 mb-1">
                    Schedule Start (Optional)
                  </label>
                  <input
                    id="cmb-start"
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                  />
                </div>
                <div>
                  <label htmlFor="cmb-end" className="block text-xs text-neutral-400 mb-1">
                    Schedule End (Optional)
                  </label>
                  <input
                    id="cmb-end"
                    type="datetime-local"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-6 text-xs text-neutral-200 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Active on Storefront</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Featured Bundle</span>
                </label>
              </div>

              {error && <p className="text-xs text-red-400">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-white/15 text-xs text-neutral-300 rounded-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingId ? 'Save Combo Changes' : 'Create Combo Bundle'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(pendingRemove)}
        title={pendingRemove?.kind === 'combo' ? 'Delete Combo Bundle' : 'Remove Bundle Item'}
        itemName={
          pendingRemove?.kind === 'combo'
            ? pendingRemove.combo.name
            : pendingRemove?.kind === 'row'
              ? pendingRemove.label
              : ''
        }
        itemMeta={
          pendingRemove?.kind === 'combo'
            ? `/${pendingRemove.combo.slug} · ${formatBDT(pendingRemove.combo.discountedPrice)}`
            : undefined
        }
        description={
          pendingRemove?.kind === 'combo'
            ? 'This combo bundle will be permanently deleted from MongoDB and removed from the storefront.'
            : 'Remove this product row from the bundle?'
        }
        confirmLabel={pendingRemove?.kind === 'combo' ? 'Confirm Delete' : 'Confirm Remove'}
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
