import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Heart, Minus, Plus, ShieldCheck, ShoppingBag, Star, Truck, ZoomIn } from 'lucide-react';
import { trackFirebaseAnalyticsEvent } from '../../../config/firebase';
import { apiFetch, recordEvent, updateSeoMeta } from '../../lib/api';
import { calculateDiscountPercentage, formatBDT } from '../../shared/commerce';
import type { Category, Product, ProductVariant, Review, StoreSettings } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import { ProductCard } from './ProductCard';

interface ProductDetailPageProps {
  product: Product;
  category?: Category;
  allProducts: Product[];
  categories: Category[];
  reviews: Review[];
  settings: StoreSettings;
  isWishlisted: boolean;
  wishlistIds: string[];
  onNavigate: (path: string) => void;
  onAddToCart: (product: Product, variant: ProductVariant, quantity: number, openDrawer?: boolean) => void;
  onToggleWishlist: (product: Product, variant?: ProductVariant) => void;
  onReviewSubmitted: (review: Review) => void;
  onProductViewed: (productId: string) => void;
}

export function ProductDetailPage({
  product,
  category,
  allProducts,
  categories,
  reviews,
  settings,
  isWishlisted,
  wishlistIds,
  onNavigate,
  onAddToCart,
  onToggleWishlist,
  onReviewSubmitted,
  onProductViewed,
}: ProductDetailPageProps) {
  const uniqueColors = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of product.variants) {
      if (!map.has(v.color)) map.set(v.color, v.colorHex);
    }
    return Array.from(map.entries());
  }, [product]);

  const initialVariant =
    product.variants.find((v) => v.stock > 0 && v.available) || product.variants[0];
  const [selectedColor, setSelectedColor] = useState(initialVariant?.color || '');
  const [selectedSize, setSelectedSize] = useState(initialVariant?.size || '');
  const [activeImage, setActiveImage] = useState(initialVariant?.image || product.images[0] || '');
  const [zoomActive, setZoomActive] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);

  // Review form state
  const [revName, setRevName] = useState('');
  const [revEmail, setRevEmail] = useState('');
  const [revOrderNumber, setRevOrderNumber] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revTitle, setRevTitle] = useState('');
  const [revComment, setRevComment] = useState('');
  const [revStatus, setRevStatus] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [submittingRev, setSubmittingRev] = useState(false);

  // Reset selections when switching products
  useEffect(() => {
    const first =
      product.variants.find((v) => v.stock > 0 && v.available) || product.variants[0];
    if (first) {
      setSelectedColor(first.color);
      setSelectedSize(first.size);
      setActiveImage(first.image || product.images[0] || '');
    } else {
      setActiveImage(product.images[0] || '');
    }
    setQuantity(1);
    onProductViewed(product.id);

    recordEvent({
      type: 'product_view',
      productId: product.id,
      categoryId: product.categoryId,
      variantId: first?.id,
      color: first?.color,
      size: first?.size,
      value: product.discountedPrice,
    });
    trackFirebaseAnalyticsEvent('view_item', {
      currency: settings.currencyCode || 'BDT',
      value: product.discountedPrice,
      items: [
        {
          item_id: product.id,
          item_name: product.name,
          item_brand: product.brand || 'Brelvano',
          item_category: category?.name || product.subcategory,
          price: product.discountedPrice,
        },
      ],
    });

    const origin = window.location.origin;
    const absoluteImages = product.images.map((img) =>
      /^https?:\/\//i.test(img) ? img : `${origin}${img.startsWith('/') ? img : `/${img}`}`,
    );
    const productUrl = `${origin}/product/${product.slug}`;
    const priceValidUntil = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    updateSeoMeta({
      title: `${product.name} — Brelvano`,
      description: product.description.slice(0, 155),
      canonicalPath: `/product/${product.slug}`,
      image: product.images[0] || '/assets/aistudio/hero-banner.png',
      ogType: 'product',
      googleSiteVerification: settings.analyticsConfig?.gscVerificationCode || '',
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Product',
            name: product.name,
            sku: product.sku,
            url: productUrl,
            description: product.description,
            image: absoluteImages,
            brand: { '@type': 'Brand', name: product.brand || 'Brelvano' },
            offers: {
              '@type': 'Offer',
              url: productUrl,
              priceCurrency: settings.currencyCode || 'BDT',
              price: product.discountedPrice,
              priceValidUntil,
              itemCondition: 'https://schema.org/NewCondition',
              availability: product.variants.some((v) => v.stock > 0)
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock',
            },
            ...(product.ratingCount > 0
              ? {
                  aggregateRating: {
                    '@type': 'AggregateRating',
                    ratingValue: product.ratingAverage,
                    reviewCount: product.ratingCount,
                  },
                }
              : {}),
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
              ...(category
                ? [
                    {
                      '@type': 'ListItem',
                      position: 2,
                      name: category.name,
                      item: `${origin}/category/${category.slug}`,
                    },
                  ]
                : []),
              {
                '@type': 'ListItem',
                position: category ? 3 : 2,
                name: product.name,
                item: productUrl,
              },
            ],
          },
        ],
      },
    });
  }, [product.id]);

  const sizesForColor = useMemo(
    () => product.variants.filter((v) => v.color === selectedColor),
    [product, selectedColor],
  );

  const selectedVariant = useMemo(() => {
    return (
      product.variants.find((v) => v.color === selectedColor && v.size === selectedSize) ||
      sizesForColor[0] ||
      product.variants[0]
    );
  }, [product, selectedColor, selectedSize, sizesForColor]);

  // Keep selected quantity clamped to available stock when switching color/size variants
  useEffect(() => {
    if (selectedVariant && selectedVariant.stock > 0) {
      setQuantity((q) => Math.max(1, Math.min(q, selectedVariant.stock)));
    } else {
      setQuantity(1);
    }
  }, [selectedVariant?.id, selectedVariant?.stock]);

  const finalPrice = Math.max(
    0,
    product.discountedPrice + (selectedVariant?.priceAdjustment || 0),
  );
  const regularAdjusted = Math.max(
    finalPrice,
    product.regularPrice + (selectedVariant?.priceAdjustment || 0),
  );

  const handleSelectColor = (color: string) => {
    setSelectedColor(color);
    const matching = product.variants.filter((v) => v.color === color);
    const nextVar =
      matching.find((v) => v.size === selectedSize && v.stock > 0 && v.available) ||
      matching.find((v) => v.stock > 0 && v.available) ||
      matching.find((v) => v.size === selectedSize) ||
      matching[0];
    if (nextVar) {
      setSelectedSize(nextVar.size);
      if (nextVar.image) setActiveImage(nextVar.image);
      recordEvent({
        type: 'color_select',
        productId: product.id,
        categoryId: product.categoryId,
        variantId: nextVar.id,
        color: nextVar.color,
        size: nextVar.size,
      });
    }
  };

  const handleSelectSize = (size: string) => {
    setSelectedSize(size);
    const nextVar = product.variants.find((v) => v.color === selectedColor && v.size === size);
    if (nextVar) {
      recordEvent({
        type: 'size_select',
        productId: product.id,
        categoryId: product.categoryId,
        variantId: nextVar.id,
        color: nextVar.color,
        size: nextVar.size,
      });
    }
  };

  const isSelectedInStock = Boolean(
    selectedVariant && selectedVariant.available && selectedVariant.stock > 0,
  );

  const handleAdd = (buyNow = false) => {
    if (!selectedVariant || !isSelectedInStock) return;
    onAddToCart(product, selectedVariant, quantity, !buyNow);
    setAddedFeedback(true);
    setTimeout(() => setAddedFeedback(false), 1800);
    if (buyNow) {
      onNavigate('/checkout');
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRevStatus(null);
    setSubmittingRev(true);
    try {
      const cleanOrderNum = revOrderNumber.trim().toUpperCase();
      let storedToken: string | undefined;
      if (cleanOrderNum && typeof window !== 'undefined') {
        try {
          const rawTokens = window.sessionStorage.getItem('brv_delivery_tokens');
          const parsedTokens = rawTokens ? JSON.parse(rawTokens) : {};
          if (typeof parsedTokens[cleanOrderNum] === 'string') {
            storedToken = parsedTokens[cleanOrderNum];
          }
        } catch {
          // ignore
        }
      }
      const res = await apiFetch<{ review: Review }>(`/api/products/${product.id}/reviews`, {
        method: 'POST',
        auth: 'customer',
        body: JSON.stringify({
          customerName: revName,
          customerEmail: revEmail.trim() || undefined,
          orderNumber: cleanOrderNum || undefined,
          confirmToken: storedToken,
          rating: revRating,
          title: revTitle,
          comment: revComment,
        }),
      });
      onReviewSubmitted(res.review);
      setRevName('');
      setRevEmail('');
      setRevOrderNumber('');
      setRevTitle('');
      setRevComment('');
      setRevRating(5);
      setRevStatus({ type: 'ok', msg: 'Thank you — your review has been published.' });
    } catch (err) {
      setRevStatus({ type: 'err', msg: (err as Error).message });
    } finally {
      setSubmittingRev(false);
    }
  };

  const galleryImages = useMemo(() => {
    const set = new Set<string>(product.images);
    for (const v of product.variants) {
      if (v.image) set.add(v.image);
    }
    return Array.from(set).filter(Boolean);
  }, [product]);

  const productReviews = reviews.filter((r) => r.productId === product.id);
  const relatedProducts = allProducts
    .filter((p) => p.id !== product.id && p.categoryId === product.categoryId)
    .slice(0, 3);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-20">
      <button
        type="button"
        onClick={() => onNavigate('/shop')}
        className="inline-flex items-center gap-2 text-xs text-neutral-400 hover:text-[#D4AF37] mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Catalog</span>
      </button>

      {/* Main Contiguous Purchase Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left: Sticky Gallery + Interactive Hover Zoom */}
        <div className="lg:col-span-7 lg:sticky lg:top-24 space-y-4">
          <div
            className="relative aspect-[4/3] bg-[#141414] border border-white/10 rounded-sm overflow-hidden lg:cursor-zoom-in"
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') setZoomActive(true);
            }}
            onPointerLeave={() => setZoomActive(false)}
            onPointerMove={(e) => {
              if (e.pointerType !== 'mouse') return;
              const rect = e.currentTarget.getBoundingClientRect();
              const x = ((e.clientX - rect.left) / rect.width) * 100;
              const y = ((e.clientY - rect.top) / rect.height) * 100;
              setZoomPos({ x, y });
            }}
          >
            <div
              className="w-full h-full transition-transform duration-150"
              style={{
                transform: zoomActive ? 'scale(1.85)' : 'scale(1)',
                transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
              }}
            >
              <SafeImage
                src={activeImage || product.images[0]}
                alt={`${product.name} — ${selectedColor}`}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="theme-keep-dark hidden lg:flex pointer-events-none absolute bottom-3 right-3 px-2.5 py-1 bg-[#0B0B0B]/80 text-[11px] text-neutral-300 items-center gap-1.5 rounded-sm">
              <ZoomIn className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Hover to zoom</span>
            </div>
          </div>

          {galleryImages.length > 1 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {galleryImages.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  onClick={() => setActiveImage(img)}
                  aria-label={`View gallery image ${i + 1}`}
                  className={`aspect-[4/3] bg-[#141414] border rounded-sm overflow-hidden transition-colors ${
                    activeImage === img ? 'border-[#D4AF37]' : 'border-white/10 hover:border-white/30'
                  }`}
                >
                  <SafeImage src={img} alt={`${product.name} view ${i + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Contiguous Purchase Panel */}
        <div className="lg:col-span-5 bg-[#141414] border border-white/10 p-5 sm:p-8 rounded-sm space-y-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-neutral-400">
              <span>
                {product.brand && product.brand !== 'Brelvano' ? `${product.brand} · ` : ''}
                {category?.name || 'Collection'} · {product.subcategory}
              </span>
              <span className="font-mono text-neutral-500 whitespace-nowrap shrink-0">
                SKU: {selectedVariant?.sku || product.sku}
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-2">
              {product.name}
            </h1>

            <div className="mt-3 flex items-center gap-3 text-xs text-neutral-300">
              <div className="flex items-center gap-1">
                <Star className="w-4 h-4 text-[#D4AF37]" fill="#D4AF37" />
                <span className="font-mono tabular-nums font-medium">
                  {product.ratingAverage > 0 ? product.ratingAverage.toFixed(1) : 'New'}
                </span>
              </div>
              <span aria-hidden="true">·</span>
              <span>{productReviews.length} Verified Reviews</span>
              <span aria-hidden="true">·</span>
              <span
                className={isSelectedInStock ? 'text-emerald-400' : 'text-red-400'}
              >
                {isSelectedInStock && selectedVariant
                  ? `${selectedVariant.stock} in stock`
                  : 'Out of Stock'}
              </span>
            </div>
          </div>

          <div className="flex items-baseline gap-3 pb-5 border-b border-white/10 tabular-nums">
            <span className="font-mono text-3xl font-semibold text-white">
              {formatBDT(finalPrice)}
            </span>
            {regularAdjusted > finalPrice && (
              <>
                <span className="font-mono text-base text-neutral-500 line-through">
                  {formatBDT(regularAdjusted)}
                </span>
                <span className="font-mono text-xs text-[#D4AF37] font-semibold">
                  Save {calculateDiscountPercentage(regularAdjusted, finalPrice)}%
                </span>
              </>
            )}
          </div>

          {/* Color Selection */}
          <div>
            <div className="flex items-center justify-between text-xs mb-3">
              <span className="text-neutral-400 uppercase tracking-wider">Color</span>
              <span className="text-white font-medium">{selectedColor}</span>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {uniqueColors.map(([color, hex]) => {
                const active = selectedColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => handleSelectColor(color)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs rounded-sm border transition-colors ${
                      active
                        ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-white font-medium'
                        : 'border-white/15 bg-[#0B0B0B] text-neutral-300 hover:border-white/40'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/30"
                      style={{ backgroundColor: hex }}
                    />
                    <span>{color}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Size Selection (hidden when product disables size selection) */}
          {product.sizeSelectionEnabled !== false && sizesForColor.length > 0 && (
            <div>
              <div className="flex items-center justify-between text-xs mb-3">
                <span className="text-neutral-400 uppercase tracking-wider">Size</span>
                <span className="text-white font-mono">{selectedSize}</span>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {sizesForColor.map((v) => {
                  const active = selectedSize === v.size;
                  const oos = v.stock <= 0 || !v.available;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={oos}
                      onClick={() => handleSelectSize(v.size)}
                      aria-pressed={active}
                      className={`min-w-[3.25rem] px-3.5 py-2 text-xs font-mono rounded-sm border transition-colors ${
                        active
                          ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                          : oos
                            ? 'border-white/10 bg-[#0B0B0B] text-neutral-600 line-through cursor-not-allowed'
                            : 'border-white/15 bg-[#0B0B0B] text-white hover:border-[#D4AF37]'
                      }`}
                    >
                      {v.size}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity & Primary Actions */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center border border-white/15 bg-[#0B0B0B] rounded-sm">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="w-10 h-11 flex items-center justify-center text-neutral-300 hover:text-white"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-10 text-center font-mono text-sm tabular-nums text-white">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((q) => Math.min(selectedVariant?.stock || 1, q + 1))
                  }
                  aria-label="Increase quantity"
                  className="w-10 h-11 flex items-center justify-center text-neutral-300 hover:text-white"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={!isSelectedInStock}
                onClick={() => handleAdd(false)}
                className="flex-1 h-11 inline-flex items-center justify-center gap-2 px-5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm transition-colors disabled:opacity-40"
              >
                {addedFeedback ? <Check className="w-4 h-4" /> : <ShoppingBag className="w-4 h-4" />}
                <span>{addedFeedback ? 'Added to Bag' : 'Add to Cart'}</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleWishlist(product, selectedVariant)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                className={`w-11 h-11 flex items-center justify-center border rounded-sm transition-colors ${
                  isWishlisted
                    ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#D4AF37]'
                    : 'border-white/15 bg-[#0B0B0B] text-neutral-300 hover:border-[#D4AF37] hover:text-[#D4AF37]'
                }`}
              >
                <Heart className="w-4 h-4" fill={isWishlisted ? 'currentColor' : 'none'} />
              </button>
            </div>

            <button
              type="button"
              disabled={!isSelectedInStock}
              onClick={() => handleAdd(true)}
              className="w-full h-11 bg-[#1C1C1C] hover:bg-[#D4AF37] hover:text-[#0B0B0B] hover:border-[#D4AF37] text-white border border-white/20 text-sm font-semibold rounded-sm transition-colors disabled:opacity-40"
            >
              Buy Now
            </button>
          </div>

          {/* Delivery & Authenticity Assurances */}
          <div className="pt-4 border-t border-white/10 space-y-2.5 text-xs text-neutral-400">
            <div className="flex items-center gap-2.5">
              <Truck className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>
                Inside Dhaka {formatBDT(settings.insideDhakaCharge)} · Outside Dhaka{' '}
                {formatBDT(settings.outsideDhakaCharge)}
                {settings.freeShippingThreshold > 0
                  ? ` · Free over ${formatBDT(settings.freeShippingThreshold)}`
                  : ''}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Official Brelvano craftsmanship · COD, bKash, Nagad &amp; Cards accepted</span>
            </div>
          </div>
        </div>
      </div>

      {/* Description & Specifications */}
      <section className="mt-16 pt-12 border-t border-white/10 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-6">
          <h2 className="font-display text-xl font-semibold text-white mb-4">Product Overview</h2>
          <p className="text-sm text-neutral-300 leading-relaxed">{product.description}</p>
        </div>

        <div className="lg:col-span-6">
          <h2 className="font-display text-xl font-semibold text-white mb-4">Specifications</h2>
          <dl className="divide-y divide-white/10 border-y border-white/10">
            {Object.entries(product.specifications).map(([key, value]) => (
              <div key={key} className="py-3 grid grid-cols-3 gap-4 text-sm">
                <dt className="text-neutral-400">{key}</dt>
                <dd className="col-span-2 text-white">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Customer Reviews + Write Review */}
      <section className="mt-16 pt-12 border-t border-white/10 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-4">
          <h2 className="font-display text-xl font-semibold text-white">
            Customer Reviews ({productReviews.length})
          </h2>
          {productReviews.length === 0 ? (
            <p className="text-sm text-neutral-400">
              No reviews yet for this piece. Share your experience on the right.
            </p>
          ) : (
            productReviews.map((rev) => (
              <article key={rev.id} className="bg-[#141414] border border-white/10 p-5 rounded-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {Array.from({ length: rev.rating }).map((_, idx) => (
                      <Star key={idx} className="w-3.5 h-3.5 text-[#D4AF37]" fill="#D4AF37" />
                    ))}
                  </div>
                  <span className="text-xs text-neutral-500">
                    {new Date(rev.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <h3 className="mt-2 font-display text-sm font-semibold text-white">{rev.title}</h3>
                <p className="mt-1.5 text-sm text-neutral-300 leading-relaxed">{rev.comment}</p>
                <p className="mt-2.5 text-xs text-neutral-500">
                  {rev.customerName} {rev.verifiedPurchase ? '· Verified Purchase' : ''}
                </p>
                {rev.adminReply && (
                  <div className="mt-3 pt-3 border-t border-white/10 text-xs text-[#C5A059]">
                    Brelvano Response: {rev.adminReply}
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        <div className="lg:col-span-5 bg-[#141414] border border-white/10 p-6 rounded-sm h-fit">
          <h3 className="font-display text-lg font-semibold text-white mb-1">Write a Review</h3>
          <p className="text-xs text-neutral-400 mb-4">
            Star rating & comment unlock once your order is accepted and delivered. You can also rate directly from{' '}
            <button
              type="button"
              onClick={() => onNavigate('/track-order')}
              className="text-[#D4AF37] underline hover:text-[#C5A059]"
            >
              Track Order
            </button>
            .
          </p>
          <form onSubmit={handleReviewSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="rev-name" className="block text-xs text-neutral-400 mb-1.5">
                  Your Name
                </label>
                <input
                  id="rev-name"
                  type="text"
                  required
                  value={revName}
                  onChange={(e) => setRevName(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
              <div>
                <label htmlFor="rev-order" className="block text-xs text-neutral-400 mb-1.5">
                  Delivered Order # (Required for Guest)
                </label>
                <input
                  id="rev-order"
                  type="text"
                  value={revOrderNumber}
                  onChange={(e) => setRevOrderNumber(e.target.value)}
                  placeholder="e.g. BRV-261101"
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white font-mono rounded-sm"
                />
              </div>
            </div>

            {revOrderNumber.trim() && (
              <div>
                <label htmlFor="rev-email" className="block text-xs text-neutral-400 mb-1.5">
                  Checkout Email (for Guest Verification)
                </label>
                <input
                  id="rev-email"
                  type="email"
                  value={revEmail}
                  onChange={(e) => setRevEmail(e.target.value)}
                  placeholder="Email used when placing the order"
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
            )}

            <div>
              <span className="block text-xs text-neutral-400 mb-1.5">Rating</span>
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRevRating(star)}
                    aria-label={`Rate ${star} stars`}
                    className="p-1"
                  >
                    <Star
                      className={`w-5 h-5 ${star <= revRating ? 'text-[#D4AF37]' : 'text-neutral-600'}`}
                      fill={star <= revRating ? '#D4AF37' : 'none'}
                    />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="rev-title" className="block text-xs text-neutral-400 mb-1.5">
                Headline
              </label>
              <input
                id="rev-title"
                type="text"
                required
                value={revTitle}
                onChange={(e) => setRevTitle(e.target.value)}
                placeholder="Summary of your impression"
                className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="rev-comment" className="block text-xs text-neutral-400 mb-1.5">
                Review
              </label>
              <textarea
                id="rev-comment"
                rows={3}
                required
                value={revComment}
                onChange={(e) => setRevComment(e.target.value)}
                placeholder="Share details on fit, materials, and finishing..."
                className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submittingRev}
              className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm disabled:opacity-50"
            >
              {submittingRev ? 'Submitting...' : 'Submit Review'}
            </button>

            {revStatus && (
              <p className={`text-xs ${revStatus.type === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
                {revStatus.msg}
              </p>
            )}
          </form>
        </div>
      </section>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section className="mt-16 pt-12 border-t border-white/10">
          <h2 className="font-display text-2xl font-semibold text-white mb-6">
            You May Also Appreciate
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {relatedProducts.map((rp) => (
              <ProductCard
                key={rp.id}
                product={rp}
                category={catMap.get(rp.categoryId)}
                isWishlisted={wishlistIds.includes(rp.id)}
                onOpenProduct={(slug) => onNavigate(`/product/${slug}`)}
                onToggleWishlist={(p) => onToggleWishlist(p)}
                onQuickAdd={(p) => {
                  const v = p.variants.find((x) => x.stock > 0 && x.available);
                  if (v) onAddToCart(p, v, 1, true);
                }}
              />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
