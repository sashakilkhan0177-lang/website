import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Edit2, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, uploadAdminImage } from '../../lib/api';
import type { Category, Product } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface CategoryWithCount extends Category {
  productCount?: number;
}

interface CategoryManagementTabProps {
  categories: CategoryWithCount[];
  products: Product[];
  onRefreshStorefront: () => Promise<void>;
}

export function CategoryManagementTab({
  categories,
  products,
  onRefreshStorefront,
}: CategoryManagementTabProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSubList, setCatSubList] = useState<string[]>([]);
  const [catSubInput, setCatSubInput] = useState('');
  const [catStatus, setCatStatus] = useState<'Active' | 'Inactive'>('Active');
  const [catFeatured, setCatFeatured] = useState(true);
  const [catImage, setCatImage] = useState('');
  const [catBannerImage, setCatBannerImage] = useState('');
  const [uploadingCatImg, setUploadingCatImg] = useState(false);
  const [uploadingCatBanner, setUploadingCatBanner] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  type PendingRemove =
    | { kind: 'category'; cat: CategoryWithCount; prodCount: number }
    | { kind: 'subcategory'; name: string }
    | { kind: 'catImage' }
    | { kind: 'catBanner' };
  const [pendingRemove, setPendingRemove] = useState<PendingRemove | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);
  const [confirmDeleteError, setConfirmDeleteError] = useState('');

  const countByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.categoryId, (map.get(p.categoryId) || 0) + 1);
    }
    return map;
  }, [products]);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.displayOrder - b.displayOrder),
    [categories],
  );

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedCategories.filter((cat) => {
      const cStatus = cat.status || 'Active';
      if (statusFilter !== 'all' && cStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        cat.name.toLowerCase().includes(q) ||
        cat.slug.toLowerCase().includes(q) ||
        cat.subcategories.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [sortedCategories, search, statusFilter]);

  const resetForm = () => {
    setEditingCategoryId(null);
    setCatName('');
    setCatDesc('');
    setCatSubList([]);
    setCatSubInput('');
    setCatStatus('Active');
    setCatFeatured(true);
    setCatImage('');
    setCatBannerImage('');
  };

  const openEdit = (cat: CategoryWithCount) => {
    setErrorMsg('');
    setFeedback('');
    setEditingCategoryId(cat.id);
    setCatName(cat.name);
    setCatDesc(cat.description || '');
    setCatSubList([...cat.subcategories]);
    setCatSubInput('');
    setCatStatus(cat.status || 'Active');
    setCatFeatured(cat.featured);
    setCatImage(cat.image || '');
    setCatBannerImage(cat.bannerImage || '');
  };

  const handleImageUpload = async (file: File | null, target: 'image' | 'banner') => {
    if (!file) return;
    setErrorMsg('');
    if (target === 'image') setUploadingCatImg(true);
    else setUploadingCatBanner(true);
    setUploadProgress(15);
    try {
      const url = await uploadAdminImage(file, {
        folder: target === 'banner' ? 'banners' : 'categories',
        onProgress: (pct) => setUploadProgress(pct),
      });
      if (target === 'image') setCatImage(url);
      else setCatBannerImage(url);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      if (target === 'image') setUploadingCatImg(false);
      else setUploadingCatBanner(false);
      window.setTimeout(() => setUploadProgress(0), 500);
    }
  };

  const handleAddSubcategories = () => {
    const incoming = catSubInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!incoming.length) return;
    setCatSubList((prev) => {
      const seen = new Set(prev.map((s) => s.toLowerCase()));
      const merged = [...prev];
      for (const item of incoming) {
        if (!seen.has(item.toLowerCase())) {
          merged.push(item);
          seen.add(item.toLowerCase());
        }
      }
      return merged.slice(0, 40);
    });
    setCatSubInput('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setSaving(true);
    setFeedback('');
    setErrorMsg('');

    const pendingSubs = catSubInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedSubs = Array.from(new Set([...catSubList, ...pendingSubs])).slice(0, 40);

    try {
      if (editingCategoryId) {
        const res = await apiFetch<{ category: Category }>(
          `/api/admin/categories/${editingCategoryId}`,
          {
            method: 'PUT',
            auth: 'admin',
            body: JSON.stringify({
              name: catName.trim(),
              description: catDesc.trim(),
              subcategories: mergedSubs,
              status: catStatus,
              featured: catFeatured,
              image: catImage,
              bannerImage: catBannerImage,
            }),
          },
        );
        setFeedback(`Updated category "${res.category.name}".`);
      } else {
        const res = await apiFetch<{ category: Category }>('/api/admin/categories', {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify({
            name: catName.trim(),
            description: catDesc.trim(),
            subcategories: mergedSubs,
            status: catStatus,
            featured: catFeatured,
            image: catImage || undefined,
            bannerImage: catBannerImage || catImage || undefined,
          }),
        });
        setFeedback(`Created category "${res.category.name}".`);
      }
      resetForm();
      await onRefreshStorefront();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (cat: CategoryWithCount) => {
    setErrorMsg('');
    setFeedback('');
    const nextStatus = (cat.status || 'Active') === 'Active' ? 'Inactive' : 'Active';
    try {
      await apiFetch<{ category: Category }>(`/api/admin/categories/${cat.id}`, {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback(`Category "${cat.name}" is now ${nextStatus}.`);
      await onRefreshStorefront();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleReorder = async (cat: CategoryWithCount, delta: number) => {
    setErrorMsg('');
    const idx = sortedCategories.findIndex((c) => c.id === cat.id);
    const neighbor = sortedCategories[idx + delta];
    if (!neighbor) return;
    try {
      await Promise.all([
        apiFetch(`/api/admin/categories/${cat.id}`, {
          method: 'PUT',
          auth: 'admin',
          body: JSON.stringify({ displayOrder: neighbor.displayOrder }),
        }),
        apiFetch(`/api/admin/categories/${neighbor.id}`, {
          method: 'PUT',
          auth: 'admin',
          body: JSON.stringify({ displayOrder: cat.displayOrder }),
        }),
      ]);
      await onRefreshStorefront();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const executeConfirmedRemoval = async () => {
    if (!pendingRemove) return;
    setConfirmDeleting(true);
    setConfirmDeleteError('');
    setErrorMsg('');
    setFeedback('');
    try {
      if (pendingRemove.kind === 'category') {
        const { cat } = pendingRemove;
        await apiFetch(`/api/admin/categories/${cat.id}`, { method: 'DELETE', auth: 'admin' });
        if (editingCategoryId === cat.id) resetForm();
        setFeedback(`Deleted category "${cat.name}".`);
        setPendingRemove(null);
        await onRefreshStorefront();
      } else if (pendingRemove.kind === 'subcategory') {
        setCatSubList((prev) => prev.filter((item) => item !== pendingRemove.name));
        setPendingRemove(null);
      } else if (pendingRemove.kind === 'catImage') {
        setCatImage('');
        setPendingRemove(null);
      } else if (pendingRemove.kind === 'catBanner') {
        setCatBannerImage('');
        setPendingRemove(null);
      }
    } catch (err) {
      setConfirmDeleteError((err as Error).message);
    } finally {
      setConfirmDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Category Management</h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Active categories populate the public &ldquo;Categories&rdquo; menu automatically. Categories with products cannot be deleted.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search categories"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search categories..."
              className="bg-[#141414] border border-white/15 focus:border-[#D4AF37] pl-8 pr-3 py-2 text-xs text-white rounded-sm w-48"
            />
          </div>

          <select
            aria-label="Filter categories by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'Active' | 'Inactive')}
            className="bg-[#141414] border border-white/15 px-3 py-2 text-xs text-neutral-200 rounded-sm"
          >
            <option value="all">All Statuses ({categories.length})</option>
            <option value="Active">Active Only</option>
            <option value="Inactive">Inactive Only</option>
          </select>

          <button
            type="button"
            onClick={resetForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Category</span>
          </button>
        </div>
      </div>

      {feedback && (
        <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2 rounded-sm">
          {feedback}
        </p>
      )}
      {errorMsg && (
        <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 px-3.5 py-2 rounded-sm">
          {errorMsg}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Category Directory Table */}
        <div className="lg:col-span-7 bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                <tr>
                  <th className="py-3 px-4">Order</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3 text-right">Products</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredCategories.map((cat) => {
                  const cStatus = cat.status || 'Active';
                  const prodCount = cat.productCount ?? countByCategory.get(cat.id) ?? 0;
                  return (
                    <tr key={cat.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono text-neutral-400">#{cat.displayOrder}</td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          {cat.image && (
                            <div className="w-9 h-9 rounded-sm overflow-hidden bg-[#1C1C1C] border border-white/10 shrink-0">
                              <SafeImage src={cat.image} alt={cat.name} className="w-full h-full object-cover" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-white font-medium truncate">{cat.name}</p>
                            <p className="text-[10px] font-mono text-neutral-500 truncate">/{cat.slug}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-200 tabular-nums">
                        {prodCount}
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(cat)}
                          className={`px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-sm border ${
                            cStatus === 'Active'
                              ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'
                              : 'border-white/15 text-neutral-400 bg-white/5'
                          }`}
                        >
                          {cStatus}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(cat)}
                            aria-label={`Edit ${cat.name}`}
                            className="p-1 text-neutral-300 hover:text-[#D4AF37]"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReorder(cat, -1)}
                            aria-label={`Move ${cat.name} up`}
                            className="p-1 text-neutral-400 hover:text-white"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReorder(cat, 1)}
                            aria-label={`Move ${cat.name} down`}
                            className="p-1 text-neutral-400 hover:text-white"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteError('');
                              setPendingRemove({ kind: 'category', cat, prodCount });
                            }}
                            aria-label={`Delete ${cat.name}`}
                            title={
                              prodCount > 0
                                ? `${prodCount} products assigned — reassign products before deleting`
                                : `Delete ${cat.name}`
                            }
                            className={`p-1 ${
                              prodCount > 0
                                ? 'text-neutral-600 hover:text-amber-400'
                                : 'text-neutral-400 hover:text-red-400'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredCategories.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-neutral-400">
                      No matching categories found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Category Create/Edit Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 bg-[#141414] border border-white/10 p-6 rounded-sm space-y-4 h-fit"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-white">
              {editingCategoryId ? `Edit Category: ${catName}` : 'Add New Category'}
            </h3>
            {editingCategoryId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-neutral-400 hover:text-white"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="catmgr-name" className="block text-xs text-neutral-400 mb-1">
                Category Name *
              </label>
              <input
                id="catmgr-name"
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Outerwear"
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
              />
            </div>
            <div>
              <label htmlFor="catmgr-status" className="block text-xs text-neutral-400 mb-1">
                Visibility Status
              </label>
              <select
                id="catmgr-status"
                value={catStatus}
                onChange={(e) => setCatStatus(e.target.value as 'Active' | 'Inactive')}
                className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
              >
                <option value="Active">Active (Visible on Storefront)</option>
                <option value="Inactive">Inactive (Hidden)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="catmgr-subs" className="block text-xs text-neutral-400 mb-1">
              Subcategories ({catSubList.length})
            </label>
            <div className="flex gap-2">
              <input
                id="catmgr-subs"
                type="text"
                value={catSubInput}
                onChange={(e) => setCatSubInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubcategories();
                  }
                }}
                placeholder="Add subcategory (or comma-separated)"
                className="flex-1 bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
              />
              <button
                type="button"
                onClick={handleAddSubcategories}
                className="px-3 py-2 bg-[#1C1C1C] border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm"
              >
                Add
              </button>
            </div>
            {catSubList.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2.5 max-h-36 overflow-y-auto pr-1">
                {catSubList.map((sub) => (
                  <span
                    key={sub}
                    className="inline-flex items-center gap-1 px-2 py-1 bg-[#0B0B0B] border border-white/15 text-[11px] text-neutral-200 rounded-sm"
                  >
                    <span>{sub}</span>
                    <button
                      type="button"
                      aria-label={`Remove subcategory ${sub}`}
                      onClick={() => {
                        setConfirmDeleteError('');
                        setPendingRemove({ kind: 'subcategory', name: sub });
                      }}
                      className="text-neutral-400 hover:text-red-400"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="catmgr-desc" className="block text-xs text-neutral-400 mb-1">
              Description
            </label>
            <textarea
              id="catmgr-desc"
              rows={2}
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className="block text-xs text-neutral-400 mb-1.5">Category Card Image</span>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-dashed border-[#D4AF37]/50 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{uploadingCatImg ? 'Uploading...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={(e) => handleImageUpload(e.target.files?.[0] || null, 'image')}
                  />
                </label>
                {catImage && (
                  <div className="flex items-center gap-1.5">
                    <div className="w-9 h-9 bg-[#0B0B0B] border border-white/15 rounded-sm overflow-hidden">
                      <SafeImage src={catImage} alt="Category preview" className="w-full h-full object-cover" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteError('');
                        setPendingRemove({ kind: 'catImage' });
                      }}
                      className="text-[11px] text-red-400 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <span className="block text-xs text-neutral-400 mb-1.5">Category Banner Image</span>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0B0B] border border-dashed border-[#D4AF37]/50 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{uploadingCatBanner ? 'Uploading...' : 'Banner'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={(e) => handleImageUpload(e.target.files?.[0] || null, 'banner')}
                  />
                </label>
                {catBannerImage && (
                  <div className="flex items-center gap-1.5">
                    <div className="w-9 h-9 bg-[#0B0B0B] border border-white/15 rounded-sm overflow-hidden">
                      <SafeImage src={catBannerImage} alt="Banner preview" className="w-full h-full object-cover" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteError('');
                        setPendingRemove({ kind: 'catBanner' });
                      }}
                      className="text-[11px] text-red-400 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {uploadProgress > 0 && (
            <div className="w-full bg-[#0B0B0B] h-1.5 rounded-sm overflow-hidden">
              <div className="bg-[#D4AF37] h-full transition-all" style={{ width: `${uploadProgress}%` }} />
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
            <input
              type="checkbox"
              checked={catFeatured}
              onChange={(e) => setCatFeatured(e.target.checked)}
              className="accent-[#D4AF37]"
            />
            <span>Feature on Homepage Categories Grid</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : editingCategoryId
                ? 'Save Category Changes'
                : 'Create Category'}
          </button>
        </form>
      </div>

      <ConfirmDeleteModal
        open={Boolean(pendingRemove)}
        title={pendingRemove?.kind === 'category' ? 'Delete Category' : 'Confirm Removal'}
        itemName={
          pendingRemove?.kind === 'category'
            ? pendingRemove.cat.name
            : pendingRemove?.kind === 'subcategory'
              ? pendingRemove.name
              : pendingRemove?.kind === 'catImage'
                ? 'Category Card Image'
                : pendingRemove?.kind === 'catBanner'
                  ? 'Category Banner Image'
                  : ''
        }
        itemMeta={
          pendingRemove?.kind === 'category'
            ? `/${pendingRemove.cat.slug} · ${pendingRemove.prodCount} assigned products`
            : undefined
        }
        description={
          pendingRemove?.kind === 'category'
            ? pendingRemove.prodCount > 0
              ? `This category currently has ${pendingRemove.prodCount} assigned product(s). Reassign or remove them before deleting.`
              : 'This category will be permanently deleted from MongoDB.'
            : 'Do you want to remove this item?'
        }
        confirmLabel={pendingRemove?.kind === 'category' ? 'Confirm Delete' : 'Confirm Remove'}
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
