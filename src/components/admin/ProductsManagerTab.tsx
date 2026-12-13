import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Edit2, ImagePlus, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, uploadAdminImage } from '../../lib/api';
import {
  CLOTHING_STANDARD_SIZES,
  calculateDiscountPercentage,
  formatBDT,
} from '../../shared/commerce';
import type { Category, Product, ProductVariant } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface ProductsManagerTabProps {
  products: Product[];
  categories: Category[];
  onRefreshStorefront: () => Promise<void>;
  hideCategoriesTab?: boolean;
}

const EMPTY_VARIANT: ProductVariant = {
  id: '',
  color: 'Midnight Black',
  colorHex: '#111111',
  size: 'L',
  sku: 'BRV-NEW-BLK-L',
  stock: 10,
  priceAdjustment: 0,
  available: true,
};

export function ProductsManagerTab({
  products,
  categories,
  onRefreshStorefront,
  hideCategoriesTab = false,
}: ProductsManagerTabProps) {
  const [subTab, setSubTab] = useState<'products' | 'categories'>('products');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  // Product form state
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [brand, setBrand] = useState('Brelvano');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [subcategory, setSubcategory] = useState('');
  const [description, setDescription] = useState('');
  const [regularPrice, setRegularPrice] = useState(4000);
  const [discountedPrice, setDiscountedPrice] = useState(3500);
  const [status, setStatus] = useState<'Active' | 'Draft' | 'Archived'>('Active');
  const [sizeSelectionEnabled, setSizeSelectionEnabled] = useState(true);
  const [imagesText, setImagesText] = useState('/src/assets/images/product_obsidian_hoodie_1795794714415.jpg');
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const productFileInputRef = useRef<HTMLInputElement | null>(null);
  const [featured, setFeatured] = useState(true);
  const [newArrival, setNewArrival] = useState(true);
  const [bestSeller, setBestSeller] = useState(false);
  const [trending, setTrending] = useState(false);
  const [specialOffer, setSpecialOffer] = useState(false);
  const [variants, setVariants] = useState<ProductVariant[]>([{ ...EMPTY_VARIANT }]);

  // Category form state (supports both Create & Edit)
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
  const [catUploadProgress, setCatUploadProgress] = useState(0);

  type PendingRemoveAction =
    | { kind: 'product'; product: Product }
    | { kind: 'category'; category: Category }
    | { kind: 'productImage'; index: number; url: string }
    | { kind: 'variant'; index: number; label: string }
    | { kind: 'catImage' }
    | { kind: 'catBanner' }
    | { kind: 'subcategory'; name: string };
  const [pendingRemove, setPendingRemove] = useState<PendingRemoveAction | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);
  const [confirmDeleteError, setConfirmDeleteError] = useState('');

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.id === categoryId) || null,
    [categories, categoryId],
  );

  const filteredProducts = useMemo(() => {
    if (categoryFilter === 'all') return products;
    return products.filter((p) => p.categoryId === categoryFilter);
  }, [products, categoryFilter]);

  const imageList = imagesText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const discountPct = calculateDiscountPercentage(regularPrice, discountedPrice);

  const handleProductImageFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setUploadError('');
    setUploadingImages(true);
    setUploadProgress(5);
    try {
      const fileArr = Array.from(files);
      const uploadedUrls: string[] = [];
      for (let i = 0; i < fileArr.length; i++) {
        const url = await uploadAdminImage(fileArr[i], {
          folder: 'products',
          onProgress: (pct) => {
            const overall = Math.round(((i + pct / 100) / fileArr.length) * 100);
            setUploadProgress(overall);
          },
        });
        uploadedUrls.push(url);
      }
      if (uploadedUrls.length > 0) {
        setImagesText((prev) => {
          const existing = prev
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          return [...existing, ...uploadedUrls].join('\n');
        });
      }
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploadingImages(false);
      setTimeout(() => setUploadProgress(0), 500);
      if (productFileInputRef.current) productFileInputRef.current.value = '';
    }
  };

  const handleRemoveProductImage = (idxToRemove: number) => {
    const next = imageList.filter((_, i) => i !== idxToRemove);
    setImagesText(next.join('\n'));
  };

  const handleMakePrimaryImage = (idxToPromote: number) => {
    if (idxToPromote <= 0 || idxToPromote >= imageList.length) return;
    const chosen = imageList[idxToPromote];
    const next = [chosen, ...imageList.filter((_, i) => i !== idxToPromote)];
    setImagesText(next.join('\n'));
  };

  const handleVariantImageUpload = async (idx: number, file: File | null) => {
    if (!file) return;
    setUploadError('');
    try {
      const url = await uploadAdminImage(file, { folder: 'products' });
      setVariants((prev) => prev.map((v, i) => (i === idx ? { ...v, image: url } : v)));
    } catch (err) {
      setUploadError((err as Error).message);
    }
  };

  const handleCategoryImageUpload = async (file: File | null, target: 'image' | 'banner') => {
    if (!file) return;
    setFeedback('');
    if (target === 'image') setUploadingCatImg(true);
    else setUploadingCatBanner(true);
    setCatUploadProgress(10);
    try {
      const url = await uploadAdminImage(file, {
        folder: target === 'banner' ? 'banners' : 'categories',
        onProgress: (pct) => setCatUploadProgress(pct),
      });
      if (target === 'image') setCatImage(url);
      else setCatBannerImage(url);
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      if (target === 'image') setUploadingCatImg(false);
      else setUploadingCatBanner(false);
      setTimeout(() => setCatUploadProgress(0), 500);
    }
  };

  const openNewProduct = (defaultCategoryId?: string) => {
    const targetCatId = defaultCategoryId || (categoryFilter !== 'all' ? categoryFilter : categories[0]?.id || '');
    const targetCat = categories.find((c) => c.id === targetCatId);
    const code = Date.now().toString().slice(-4);
    setEditingProduct(null);
    setUploadError('');
    setName('');
    setSku(`BRV-${code}`);
    setBrand('Brelvano');
    setCategoryId(targetCatId);
    setSubcategory(targetCat?.subcategories[0] || 'Signature');
    setDescription('');
    setRegularPrice(4500);
    setDiscountedPrice(3950);
    setStatus('Active');
    setSizeSelectionEnabled(true);
    setImagesText(
      targetCat?.image || '/src/assets/images/product_obsidian_hoodie_1795794714415.jpg',
    );
    setFeatured(true);
    setNewArrival(true);
    setBestSeller(false);
    setTrending(false);
    setSpecialOffer(false);
    setVariants([{ ...EMPTY_VARIANT, sku: `BRV-${code}-BLK-M`, size: 'M' }]);
    setModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setUploadError('');
    setName(p.name);
    setSku(p.sku);
    setBrand(p.brand || 'Brelvano');
    setCategoryId(p.categoryId);
    setSubcategory(p.subcategory);
    setDescription(p.description);
    setRegularPrice(p.regularPrice);
    setDiscountedPrice(p.discountedPrice);
    setStatus(p.status || 'Active');
    setSizeSelectionEnabled(p.sizeSelectionEnabled !== false);
    setImagesText(p.images.join('\n'));
    setFeatured(p.featured);
    setNewArrival(p.newArrival);
    setBestSeller(p.bestSeller);
    setTrending(p.trending);
    setSpecialOffer(p.specialOffer);
    setVariants(p.variants.map((v) => ({ ...v })));
    setModalOpen(true);
  };

  const handleGenerateClothingSizes = () => {
    const baseColor = variants[0]?.color || 'Midnight Black';
    const baseHex = variants[0]?.colorHex || '#111111';
    const baseImage = variants[0]?.image;
    const baseSku = (sku || 'BRV-ITEM').trim().toUpperCase();
    const existingKeys = new Set(
      variants.map((v) => `${v.color.toLowerCase()}::${v.size.toLowerCase()}`),
    );
    const additions: ProductVariant[] = [];
    for (const sz of CLOTHING_STANDARD_SIZES) {
      const key = `${baseColor.toLowerCase()}::${sz.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        additions.push({
          id: '',
          color: baseColor,
          colorHex: baseHex,
          size: sz,
          sku: `${baseSku}-${baseColor.slice(0, 3).toUpperCase()}-${sz}`,
          stock: 10,
          priceAdjustment: 0,
          image: baseImage,
          available: true,
        });
      }
    }
    if (additions.length > 0) {
      setVariants((prev) => [...prev, ...additions]);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    try {
      const payload = {
        name,
        sku,
        brand: brand.trim() || 'Brelvano',
        categoryId,
        subcategory: subcategory.trim() || 'General',
        description,
        regularPrice: Number(regularPrice),
        discountedPrice: Number(discountedPrice),
        status,
        sizeSelectionEnabled,
        images: imagesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        variants: variants.map((v) => ({
          ...v,
          size: sizeSelectionEnabled ? v.size.trim() || 'Standard' : v.size.trim() || 'One Size',
          stock: Number(v.stock),
          priceAdjustment: Number(v.priceAdjustment || 0),
          available: Number(v.stock) > 0,
        })),
        specifications: {
          ...(editingProduct?.specifications || {}),
          Brand: brand.trim() || 'Brelvano',
        },
        featured,
        newArrival,
        bestSeller,
        trending,
        specialOffer,
      };
      if (editingProduct) {
        await apiFetch<{ product: Product }>(`/api/admin/products/${editingProduct.id}`, {
          method: 'PUT',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Updated "${name}".`);
      } else {
        await apiFetch<{ product: Product }>('/api/admin/products', {
          method: 'POST',
          auth: 'admin',
          body: JSON.stringify(payload),
        });
        setFeedback(`Created "${name}".`);
      }
      await onRefreshStorefront();
      setModalOpen(false);
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const executeConfirmedRemoval = async () => {
    if (!pendingRemove) return;
    setConfirmDeleting(true);
    setConfirmDeleteError('');
    try {
      if (pendingRemove.kind === 'product') {
        const p = pendingRemove.product;
        await apiFetch(`/api/admin/products/${p.id}`, { method: 'DELETE', auth: 'admin' });
        setFeedback(`Deleted "${p.name}".`);
        setPendingRemove(null);
        await onRefreshStorefront();
      } else if (pendingRemove.kind === 'category') {
        const cat = pendingRemove.category;
        await apiFetch(`/api/admin/categories/${cat.id}`, { method: 'DELETE', auth: 'admin' });
        if (editingCategoryId === cat.id) resetCategoryForm();
        setFeedback(`Deleted category "${cat.name}".`);
        setPendingRemove(null);
        await onRefreshStorefront();
      } else if (pendingRemove.kind === 'productImage') {
        handleRemoveProductImage(pendingRemove.index);
        setPendingRemove(null);
      } else if (pendingRemove.kind === 'variant') {
        setVariants((prev) => prev.filter((_, i) => i !== pendingRemove.index));
        setPendingRemove(null);
      } else if (pendingRemove.kind === 'catImage') {
        setCatImage('');
        setPendingRemove(null);
      } else if (pendingRemove.kind === 'catBanner') {
        setCatBannerImage('');
        setPendingRemove(null);
      } else if (pendingRemove.kind === 'subcategory') {
        setCatSubList((prev) => prev.filter((item) => item !== pendingRemove.name));
        setPendingRemove(null);
      }
    } catch (err) {
      setConfirmDeleteError((err as Error).message);
    } finally {
      setConfirmDeleting(false);
    }
  };

  const resetCategoryForm = () => {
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

  const openEditCategory = (cat: Category) => {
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

  const handleAddSubcategoriesFromInput = () => {
    const incoming = catSubInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    setCatSubList((prev) => {
      const existing = new Set(prev.map((s) => s.toLowerCase()));
      const merged = [...prev];
      for (const item of incoming) {
        if (!existing.has(item.toLowerCase())) {
          merged.push(item);
          existing.add(item.toLowerCase());
        }
      }
      return merged.slice(0, 40);
    });
    setCatSubInput('');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setFeedback('');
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
      resetCategoryForm();
      await onRefreshStorefront();
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleToggleCategoryStatus = async (cat: Category) => {
    const nextStatus = (cat.status || 'Active') === 'Active' ? 'Inactive' : 'Active';
    try {
      await apiFetch<{ category: Category }>(`/api/admin/categories/${cat.id}`, {
        method: 'PUT',
        auth: 'admin',
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback(`${cat.name} set to ${nextStatus}.`);
      await onRefreshStorefront();
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleReorderCategory = async (cat: Category, delta: number) => {
    setFeedback('');
    const sorted = [...categories].sort((a, b) => a.displayOrder - b.displayOrder);
    const idx = sorted.findIndex((c) => c.id === cat.id);
    const neighbor = sorted[idx + delta];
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
      setFeedback((err as Error).message);
    }
  };

  // Category & item deletions are executed through ConfirmDeleteModal via executeConfirmedRemoval

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('products')}
            className={`px-4 py-2 text-xs font-medium rounded-sm ${
              subTab === 'products'
                ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] text-neutral-300 border border-white/10'
            }`}
          >
            Products ({products.length})
          </button>
          {!hideCategoriesTab && (
            <button
              type="button"
              onClick={() => setSubTab('categories')}
              className={`px-4 py-2 text-xs font-medium rounded-sm ${
                subTab === 'categories'
                  ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                  : 'bg-[#141414] text-neutral-300 border border-white/10'
              }`}
            >
              Categories ({categories.length})
            </button>
          )}
        </div>

        {subTab === 'products' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter products by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="bg-[#141414] border border-white/15 px-3 py-2 text-xs text-neutral-200 rounded-sm"
            >
              <option value="all">All Categories ({products.length})</option>
              {categories.map((c) => {
                const count = products.filter((p) => p.categoryId === c.id).length;
                return (
                  <option key={c.id} value={c.id}>
                    {c.name} ({count})
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              onClick={() => openNewProduct()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Add Product</span>
            </button>
          </div>
        )}
      </div>

      {feedback && <p className="text-xs text-[#D4AF37]">{feedback}</p>}

      {subTab === 'products' ? (
        <div className="bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                <tr>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">SKU</th>
                  <th className="py-3 px-3 text-right">Price</th>
                  <th className="py-3 px-3 text-right">Variants</th>
                  <th className="py-3 px-3 text-right">Stock</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 tabular-nums">
                {filteredProducts.map((p) => {
                  const stock = p.variants.reduce((s, v) => s + v.stock, 0);
                  const catName = categories.find((c) => c.id === p.categoryId)?.name || '—';
                  const pStatus = p.status || 'Active';
                  const pDiscount = calculateDiscountPercentage(p.regularPrice, p.discountedPrice);
                  return (
                    <tr key={p.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-[#1C1C1C] rounded-sm overflow-hidden shrink-0">
                            <SafeImage src={p.images[0]} alt={p.name} className="w-full h-full object-cover" />
                          </div>
                          <div>
                            <p className="font-medium text-white">{p.name}</p>
                            <p className="text-[11px] text-neutral-500">
                              {p.brand || 'Brelvano'} · {p.subcategory}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-neutral-300">{catName}</td>
                      <td className="py-3 px-3 font-mono text-neutral-300">{p.sku}</td>
                      <td className="py-3 px-3 text-right font-mono text-white">
                        <span>{formatBDT(p.discountedPrice)}</span>
                        {pDiscount > 0 && (
                          <span className="block text-[10px] text-[#D4AF37]">-{pDiscount}%</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-300">{p.variants.length}</td>
                      <td className="py-3 px-3 text-right font-mono text-white">{stock}</td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-sm border ${
                            pStatus === 'Active'
                              ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'
                              : pStatus === 'Draft'
                                ? 'border-[#D4AF37]/30 text-[#D4AF37] bg-[#D4AF37]/10'
                                : 'border-white/15 text-neutral-400 bg-white/5'
                          }`}
                        >
                          {pStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            aria-label={`Edit ${p.name}`}
                            className="p-1.5 text-neutral-300 hover:text-[#D4AF37]"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteError('');
                              setPendingRemove({ kind: 'product', product: p });
                            }}
                            aria-label={`Delete ${p.name}`}
                            className="p-1.5 text-neutral-400 hover:text-red-400"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-neutral-400">
                      No products in this category yet. Click &ldquo;Add Product&rdquo; to publish one.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-[#141414] border border-white/10 rounded-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-neutral-400 bg-[#0B0B0B]/60">
                  <tr>
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Subcategories</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {categories.map((cat) => {
                    const cStatus = cat.status || 'Active';
                    return (
                      <tr key={cat.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-mono text-neutral-400">#{cat.displayOrder}</td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            {cat.image && (
                              <div className="w-8 h-8 rounded-sm overflow-hidden bg-[#1C1C1C] shrink-0">
                                <SafeImage src={cat.image} alt={cat.name} className="w-full h-full object-cover" />
                              </div>
                            )}
                            <div>
                              <p className="text-white font-medium">{cat.name}</p>
                              <p className="text-[10px] font-mono text-neutral-500">/{cat.slug}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-neutral-400 max-w-[260px]">
                          <span className="text-[#D4AF37] font-mono text-[11px] mr-1.5">
                            ({cat.subcategories.length})
                          </span>
                          <span className="line-clamp-2">{cat.subcategories.join(', ') || '—'}</span>
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => handleToggleCategoryStatus(cat)}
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
                              onClick={() => openEditCategory(cat)}
                              aria-label={`Edit ${cat.name}`}
                              className="p-1 text-neutral-300 hover:text-[#D4AF37]"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReorderCategory(cat, -1)}
                              aria-label={`Move ${cat.name} up`}
                              className="p-1 text-neutral-400 hover:text-white"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReorderCategory(cat, 1)}
                              aria-label={`Move ${cat.name} down`}
                              className="p-1 text-neutral-400 hover:text-white"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteError('');
                                setPendingRemove({ kind: 'category', category: cat });
                              }}
                              aria-label={`Delete ${cat.name}`}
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
          </div>

          <form
            onSubmit={handleSaveCategory}
            className="lg:col-span-5 bg-[#141414] border border-white/10 p-6 rounded-sm space-y-4 h-fit"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-white">
                {editingCategoryId ? `Edit Category: ${catName}` : 'Add New Category'}
              </h3>
              {editingCategoryId && (
                <button
                  type="button"
                  onClick={resetCategoryForm}
                  className="text-xs text-neutral-400 hover:text-white"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cat-name" className="block text-xs text-neutral-400 mb-1">
                  Category Name *
                </label>
                <input
                  id="cat-name"
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="e.g. Women's"
                  className="w-full bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                />
              </div>
              <div>
                <label htmlFor="cat-status" className="block text-xs text-neutral-400 mb-1">
                  Status
                </label>
                <select
                  id="cat-status"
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
              <label htmlFor="cat-subs" className="block text-xs text-neutral-400 mb-1">
                Subcategories ({catSubList.length})
              </label>
              <div className="flex gap-2">
                <input
                  id="cat-subs"
                  type="text"
                  value={catSubInput}
                  onChange={(e) => setCatSubInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubcategoriesFromInput();
                    }
                  }}
                  placeholder="Add subcategory (or comma-separated)"
                  className="flex-1 bg-[#0B0B0B] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                />
                <button
                  type="button"
                  onClick={handleAddSubcategoriesFromInput}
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
              <label htmlFor="cat-desc" className="block text-xs text-neutral-400 mb-1">
                Description
              </label>
              <textarea
                id="cat-desc"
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
                      onChange={(e) => handleCategoryImageUpload(e.target.files?.[0] || null, 'image')}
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
                      onChange={(e) => handleCategoryImageUpload(e.target.files?.[0] || null, 'banner')}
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

            {catUploadProgress > 0 && (
              <div className="w-full bg-[#0B0B0B] h-1.5 rounded-sm overflow-hidden">
                <div
                  className="bg-[#D4AF37] h-full transition-all"
                  style={{ width: `${catUploadProgress}%` }}
                />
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
              className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
            >
              {editingCategoryId ? 'Save Category Changes' : 'Create Category'}
            </button>
          </form>
        </div>
      )}

      {/* Product Create/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveProduct}
            className="bg-[#0B0B0B] border border-white/15 rounded-sm w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-display text-lg font-semibold text-white">
                {editingProduct ? `Edit ${editingProduct.name}` : 'Create New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close product form"
                className="text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Base SKU *</label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Brand</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Brelvano"
                    className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-neutral-400 mb-1">Main Category *</label>
                <select
                  value={categoryId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setCategoryId(nextId);
                    const nextCat = categories.find((c) => c.id === nextId);
                    if (nextCat && nextCat.subcategories.length > 0) {
                      setSubcategory(nextCat.subcategories[0]);
                    }
                  }}
                  className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Subcategory</label>
                <input
                  type="text"
                  list="admin-subcategory-suggestions"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  placeholder="Select or enter subcategory"
                  className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                />
                <datalist id="admin-subcategory-suggestions">
                  {(selectedCategoryObj?.subcategories || []).map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs text-neutral-400 mb-1">Regular Price (BDT) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={regularPrice}
                  onChange={(e) => setRegularPrice(Number(e.target.value))}
                  className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs text-neutral-400">Sale / Discounted Price (BDT) *</label>
                  {discountPct > 0 && (
                    <span className="text-[11px] font-mono text-[#D4AF37]">-{discountPct}% off</span>
                  )}
                </div>
                <input
                  type="number"
                  required
                  min={1}
                  value={discountedPrice}
                  onChange={(e) => setDiscountedPrice(Number(e.target.value))}
                  className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-neutral-400 mb-1">Product Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'Active' | 'Draft' | 'Archived')}
                  className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
                >
                  <option value="Active">Active (Published)</option>
                  <option value="Draft">Draft (Hidden from Storefront)</option>
                  <option value="Archived">Archived</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
                  <input
                    type="checkbox"
                    checked={sizeSelectionEnabled}
                    onChange={(e) => setSizeSelectionEnabled(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Require Size Selection (uncheck for bags, jewelry, beauty)</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs text-neutral-400 mb-1">Description *</label>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs text-white rounded-sm"
              />
            </div>

            {/* Product Images: Direct Upload (Cloudinary / Server) + Live Progress + Previews */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-neutral-300">
                  Product Gallery Images (Upload from Device or Paste URLs)
                </label>
                <span className="text-[11px] text-neutral-500">PNG, JPG, WebP, GIF · Max 5 MB each</span>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  handleProductImageFiles(e.dataTransfer.files);
                }}
                className={`border border-dashed rounded-sm p-4 text-center transition-colors ${
                  dragActive
                    ? 'border-[#D4AF37] bg-[#D4AF37]/10'
                    : 'border-white/20 bg-[#141414] hover:border-[#D4AF37]/60'
                }`}
              >
                <input
                  ref={productFileInputRef}
                  id="prod-image-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  className="sr-only"
                  onChange={(e) => handleProductImageFiles(e.target.files)}
                />
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={uploadingImages}
                    onClick={() => productFileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    <span>
                      {uploadingImages ? `Uploading (${uploadProgress}%)...` : 'Upload Product Images'}
                    </span>
                  </button>
                  <span className="text-xs text-neutral-400">
                    or drag &amp; drop raw image files here
                  </span>
                </div>
                {uploadProgress > 0 && (
                  <div className="mt-3 w-full bg-[#0B0B0B] h-1.5 rounded-sm overflow-hidden">
                    <div
                      className="bg-[#D4AF37] h-full transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>

              {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}

              {imageList.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {imageList.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl}-${idx}`}
                      className="relative group bg-[#141414] border border-white/15 rounded-sm overflow-hidden"
                    >
                      <div className="aspect-[4/3] bg-[#0B0B0B]">
                        <SafeImage src={imgUrl} alt={`Product preview ${idx + 1}`} className="w-full h-full object-cover" />
                      </div>
                      <div className="p-1.5 flex items-center justify-between gap-1 bg-[#0B0B0B]/90 text-[10px]">
                        {idx === 0 ? (
                          <span className="text-[#D4AF37] font-semibold">Primary</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleMakePrimaryImage(idx)}
                            className="text-neutral-300 hover:text-[#D4AF37]"
                          >
                            Set Primary
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteError('');
                            setPendingRemove({ kind: 'productImage', index: idx, url: imgUrl });
                          }}
                          aria-label={`Remove image ${idx + 1}`}
                          className="text-neutral-400 hover:text-red-400"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label htmlFor="prod-image-urls" className="block text-[11px] text-neutral-500 mb-1">
                  Image URLs (one per line — auto-filled when you upload above)
                </label>
                <textarea
                  id="prod-image-urls"
                  rows={2}
                  value={imagesText}
                  onChange={(e) => setImagesText(e.target.value)}
                  className="w-full bg-[#141414] border border-white/15 px-3 py-2 text-xs font-mono text-white rounded-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-neutral-300">
              {[
                ['Featured', featured, setFeatured],
                ['New Arrival', newArrival, setNewArrival],
                ['Best Seller', bestSeller, setBestSeller],
                ['Trending', trending, setTrending],
                ['Special Offer', specialOffer, setSpecialOffer],
              ].map(([label, val, setter]) => (
                <label key={label as string} className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={val as boolean}
                    onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>{label as string}</span>
                </label>
              ))}
            </div>

            {/* Variants Builder */}
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">
                  Color &amp; Size Variants
                </h4>
                <div className="flex items-center gap-3">
                  {sizeSelectionEnabled && (
                    <button
                      type="button"
                      onClick={handleGenerateClothingSizes}
                      className="text-xs text-neutral-300 hover:text-[#D4AF37] border border-white/15 px-2.5 py-1 rounded-sm"
                    >
                      + Add S–XXL Sizes
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setVariants((prev) => [
                        ...prev,
                        {
                          ...EMPTY_VARIANT,
                          size: sizeSelectionEnabled ? 'M' : 'One Size',
                          sku: `${sku}-V${prev.length + 1}`,
                        },
                      ])
                    }
                    className="text-xs text-[#D4AF37] hover:underline"
                  >
                    + Add Variant
                  </button>
                </div>
              </div>
              {variants.map((v, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 items-center p-2.5 md:p-0 bg-[#141414]/60 md:bg-transparent border border-white/10 md:border-0 rounded-sm"
                >
                  <input
                    type="text"
                    placeholder="Color"
                    value={v.color}
                    onChange={(e) => {
                      const next = [...variants];
                      next[idx] = { ...v, color: e.target.value };
                      setVariants(next);
                    }}
                    className="bg-[#141414] border border-white/15 px-2 py-1.5 text-xs text-white rounded-sm"
                  />
                  <input
                    type="color"
                    aria-label="Color swatch hex"
                    value={v.colorHex}
                    onChange={(e) => {
                      const next = [...variants];
                      next[idx] = { ...v, colorHex: e.target.value };
                      setVariants(next);
                    }}
                    className="h-8 w-full bg-[#141414] border border-white/15 rounded-sm"
                  />
                  <input
                    type="text"
                    placeholder={sizeSelectionEnabled ? 'Size (S/M/L/XL/XXL)' : 'One Size'}
                    value={v.size}
                    onChange={(e) => {
                      const next = [...variants];
                      next[idx] = { ...v, size: e.target.value };
                      setVariants(next);
                    }}
                    className="bg-[#141414] border border-white/15 px-2 py-1.5 text-xs font-mono text-white rounded-sm"
                  />
                  <input
                    type="text"
                    placeholder="SKU"
                    value={v.sku}
                    onChange={(e) => {
                      const next = [...variants];
                      next[idx] = { ...v, sku: e.target.value };
                      setVariants(next);
                    }}
                    className="bg-[#141414] border border-white/15 px-2 py-1.5 text-xs font-mono text-white rounded-sm"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Stock"
                    value={v.stock}
                    onChange={(e) => {
                      const next = [...variants];
                      next[idx] = { ...v, stock: Number(e.target.value) };
                      setVariants(next);
                    }}
                    className="bg-[#141414] border border-white/15 px-2 py-1.5 text-xs font-mono text-white rounded-sm"
                  />
                  <label
                    title="Upload variant photo"
                    className="inline-flex items-center justify-center gap-1 h-8 px-2 bg-[#141414] border border-white/15 hover:border-[#D4AF37] text-[11px] text-neutral-300 rounded-sm cursor-pointer overflow-hidden"
                  >
                    {v.image ? (
                      <SafeImage src={v.image} alt={`${v.color} photo`} className="w-5 h-5 object-cover rounded-sm shrink-0" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    )}
                    <span className="truncate">{v.image ? 'Change' : 'Photo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      onChange={(e) => handleVariantImageUpload(idx, e.target.files?.[0] || null)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={variants.length <= 1}
                    onClick={() => {
                      setConfirmDeleteError('');
                      setPendingRemove({
                        kind: 'variant',
                        index: idx,
                        label: `${v.color} / ${v.size} (${v.sku})`,
                      });
                    }}
                    className="text-xs text-red-400 disabled:opacity-30"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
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
                className="px-5 py-2 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
              >
                {saving ? 'Saving...' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(pendingRemove)}
        title={
          pendingRemove?.kind === 'product'
            ? 'Delete Product'
            : pendingRemove?.kind === 'category'
              ? 'Delete Category'
              : pendingRemove?.kind === 'variant'
                ? 'Remove Variant'
                : pendingRemove?.kind === 'productImage'
                  ? 'Remove Product Image'
                  : 'Confirm Removal'
        }
        itemName={
          pendingRemove?.kind === 'product'
            ? pendingRemove.product.name
            : pendingRemove?.kind === 'category'
              ? pendingRemove.category.name
              : pendingRemove?.kind === 'variant'
                ? pendingRemove.label
                : pendingRemove?.kind === 'productImage'
                  ? `Image #${pendingRemove.index + 1}`
                  : pendingRemove?.kind === 'subcategory'
                    ? pendingRemove.name
                    : pendingRemove?.kind === 'catImage'
                      ? 'Category Card Image'
                      : pendingRemove?.kind === 'catBanner'
                        ? 'Category Banner Image'
                        : ''
        }
        itemMeta={
          pendingRemove?.kind === 'product'
            ? `SKU: ${pendingRemove.product.sku} · ${formatBDT(pendingRemove.product.discountedPrice)}`
            : pendingRemove?.kind === 'category'
              ? `/${pendingRemove.category.slug}`
              : pendingRemove?.kind === 'productImage'
                ? pendingRemove.url
                : undefined
        }
        description={
          pendingRemove?.kind === 'product'
            ? 'This product and all its variants will be permanently deleted from MongoDB and hidden from the storefront.'
            : pendingRemove?.kind === 'category'
              ? 'This category will be permanently deleted if no products are assigned to it.'
              : 'Do you want to remove this item?'
        }
        confirmLabel={
          pendingRemove?.kind === 'product' || pendingRemove?.kind === 'category'
            ? 'Confirm Delete'
            : 'Confirm Remove'
        }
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
