import { useMemo, useState } from 'react';
import { ArrowRight, Check, Layers, ShoppingBag, Star } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBDT } from '../../shared/commerce';
import { computeComboAvailableQuantity, computeComboPricing } from '../../shared/erp';
import type { Campaign, Category, Combo, Product, Review, StoreSettings } from '../../shared/types';
import { BrandMark } from '../BrandMark';
import { SafeImage } from '../SafeImage';
import { ComboDetailModal } from './ComboDetailModal';
import { ProductCard } from './ProductCard';

interface HomePageProps {
  categories: Category[];
  products: Product[];
  combos?: Combo[];
  reviews: Review[];
  campaigns: Campaign[];
  settings: StoreSettings;
  wishlistIds: string[];
  recentlyViewedIds: string[];
  onNavigate: (path: string) => void;
  onToggleWishlist: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
  onAddComboToCart?: (combo: Combo, quantity: number, openDrawer?: boolean) => void;
}

type CollectionTab = 'featured' | 'new' | 'bestsellers' | 'trending' | 'offers';

export function HomePage({
  categories,
  products,
  combos = [],
  reviews,
  campaigns,
  settings,
  wishlistIds,
  recentlyViewedIds,
  onNavigate,
  onToggleWishlist,
  onQuickAdd,
  onAddComboToCart,
}: HomePageProps) {
  const [activeTab, setActiveTab] = useState<CollectionTab>('featured');
  const [selectedCombo, setSelectedCombo] = useState<Combo | null>(null);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterMsg, setNewsletterMsg] = useState('');
  const [newsletterError, setNewsletterError] = useState('');
  const [submittingNews, setSubmittingNews] = useState(false);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const tabProducts = useMemo(() => {
    const filtered = products.filter((p) => {
      if (activeTab === 'featured') return p.featured;
      if (activeTab === 'new') return p.newArrival;
      if (activeTab === 'bestsellers') return p.bestSeller;
      if (activeTab === 'trending') return p.trending;
      return p.specialOffer;
    });
    return (filtered.length > 0 ? filtered : products).slice(0, 6);
  }, [products, activeTab]);

  const recentlyViewedProducts = useMemo(
    () =>
      recentlyViewedIds
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p))
        .slice(0, 3),
    [recentlyViewedIds, products],
  );

  const recommendedProducts = useMemo(
    () =>
      [...products]
        .sort((a, b) => b.ratingAverage - a.ratingAverage)
        .slice(0, 3),
    [products],
  );

  const activeBanner = campaigns.find((c) => c.active);

  const handleNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewsletterError('');
    setNewsletterMsg('');
    setSubmittingNews(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail, source: 'Homepage' }),
      });
      setNewsletterMsg(res.message);
      setNewsletterEmail('');
    } catch (err) {
      setNewsletterError((err as Error).message);
    } finally {
      setSubmittingNews(false);
    }
  };

  return (
    <main className="bg-[#0B0B0B]">
      {/* Hero Section inspired directly by Brelvano Black & Gold Banner */}
      <section className="theme-keep-dark relative overflow-hidden border-b border-white/10">
        <div className="relative min-h-[460px] sm:min-h-[540px] lg:min-h-[600px] flex items-center">
          <img
            src="/src/assets/images/brelvano_hero_banner_1795794714201.jpg"
            alt="Brelvano luxury apparel, monochrome leather sneakers, and gold-bezel timepiece"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0B0B0B]/70 via-[#0B0B0B]/55 to-[#0B0B0B]/90" />

          <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center flex flex-col items-center">
            <div className="mb-5">
              <BrandMark size="lg" showWordmark={false} />
            </div>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-white max-w-2xl">
              Brelvano
            </h1>
            <p className="mt-3 text-xs sm:text-sm tracking-[0.28em] text-[#D4AF37] uppercase font-medium">
              Wear Better. Live Bolder.
            </p>
            <p className="mt-5 text-base sm:text-lg text-neutral-200 max-w-xl leading-relaxed">
              From heavyweight everyday tailoring to full-grain monochrome sneakers and gold-bezel
              timepieces — elevated essentials crafted for enduring presence.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('/shop')}
                className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold tracking-wide transition-colors rounded-sm whitespace-nowrap"
              >
                <span>Explore Collection</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/category/watches-timepieces')}
                className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#0B0B0B]/75 hover:bg-[#1C1C1C] text-white border border-white/20 hover:border-[#D4AF37] text-sm font-medium tracking-wide transition-colors rounded-sm whitespace-nowrap"
              >
                <span>Signature Timepieces</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Popular Categories Discovery Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs text-[#C5A059] tracking-widest uppercase">Departments</p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-1">
              Shop by Category
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/shop')}
            className="text-sm text-[#D4AF37] hover:text-[#C5A059] inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
          >
            <span>Browse Full Catalog</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-4">
          {categories.map((cat) => (
            <a
              key={cat.id}
              href={`/category/${cat.slug}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(`/category/${cat.slug}`);
              }}
              className="group text-left bg-[#141414] border border-white/10 hover:border-[#D4AF37]/70 rounded-sm overflow-hidden transition-all duration-200 hover:-translate-y-0.5 block"
            >
              <div className="aspect-[4/3] bg-[#1C1C1C] overflow-hidden">
                <SafeImage
                  src={cat.image}
                  alt={cat.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              </div>
              <div className="p-3.5">
                <h3 className="font-display text-sm font-semibold text-white group-hover:text-[#D4AF37] transition-colors truncate">
                  {cat.name}
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5 truncate">
                  {cat.subcategories.slice(0, 2).join(' · ') || 'Curated Edit'}
                </p>
              </div>
            </a>
          ))}
        </div>
      </section>

      {/* Curated Collections Showcase (Featured / New / Best Sellers / Trending / Offers) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-9">
          <div>
            <p className="text-xs text-[#C5A059] tracking-widest uppercase">Curated Selection</p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-1">
              The Brelvano Edit
            </h2>
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-[#141414] border border-white/10 rounded-sm overflow-x-auto"
            role="tablist"
            aria-label="Product collections"
          >
            {(
              [
                ['featured', 'Featured'],
                ['new', 'New Arrivals'],
                ['bestsellers', 'Best Sellers'],
                ['trending', 'Trending'],
                ['offers', 'Special Offers'],
              ] as Array<[CollectionTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => setActiveTab(key)}
                className={`px-4 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
          {tabProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              category={categoryMap.get(product.categoryId)}
              isWishlisted={wishlistIds.includes(product.id)}
              onOpenProduct={(slug) => onNavigate(`/product/${slug}`)}
              onToggleWishlist={onToggleWishlist}
              onQuickAdd={onQuickAdd}
            />
          ))}
        </div>
      </section>

      {/* Curated Combo Offers & Bundle Editions */}
      {combos.length > 0 && (
        <section id="combo-offers" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs text-[#C5A059] tracking-widest uppercase">
                Curated Sets · Bundle Savings
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-1">
                Combo Offers
              </h2>
            </div>
            <p className="text-xs text-neutral-400">
              Live component stock verified in real time.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-7">
            {combos.map((combo) => {
              const availableQty =
                typeof combo.availableQuantity === 'number'
                  ? combo.availableQuantity
                  : computeComboAvailableQuantity(combo, products);
              const pricing = computeComboPricing(combo.regularPrice, combo.discountedPrice);
              const outOfStock = availableQty <= 0;

              return (
                <article
                  key={combo.id}
                  className="group bg-[#141414] border border-white/10 hover:border-[#D4AF37]/60 rounded-sm overflow-hidden transition-colors flex flex-col sm:flex-row"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCombo(combo)}
                    aria-label={`Inspect bundle ${combo.name}`}
                    className="w-full sm:w-52 h-auto self-start sm:self-center bg-transparent relative overflow-hidden shrink-0 text-left"
                  >
                    <SafeImage
                      src={combo.image}
                      alt={combo.name}
                      className="block w-full h-auto object-contain object-center group-hover:scale-105 transition-transform duration-500"
                    />
                    {pricing.discountPercentage > 0 && (
                      <span className="absolute top-3 left-3 bg-[#D4AF37] text-[#0B0B0B] text-[10px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded-sm">
                        Save {pricing.discountPercentage}%
                      </span>
                    )}
                  </button>

                  <div className="flex-1 p-5 flex flex-col justify-between gap-4 min-w-0">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#C5A059] uppercase tracking-wider">
                        <span className="inline-flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5" />
                          <span>{combo.items.reduce((s, i) => s + i.quantity, 0)}-Piece Set</span>
                        </span>
                        <span className={outOfStock ? 'text-red-400' : 'text-emerald-400'}>
                          {outOfStock ? 'Out of Stock' : `${availableQty} Sets Ready`}
                        </span>
                      </div>

                      <h3 className="mt-1.5 font-display text-lg font-semibold text-white">
                        <button
                          type="button"
                          onClick={() => setSelectedCombo(combo)}
                          className="text-left hover:text-[#D4AF37] transition-colors"
                        >
                          {combo.name}
                        </button>
                      </h3>

                      <p className="mt-1.5 text-xs text-neutral-400 line-clamp-2">
                        {combo.description}
                      </p>

                      <ul className="mt-3 space-y-1 text-xs text-neutral-300">
                        {combo.items.slice(0, 3).map((item, idx) => {
                          const p = products.find((pr) => pr.id === item.productId);
                          const v = p?.variants.find((vr) => vr.id === item.variantId);
                          return (
                            <li key={`${item.variantId}-${idx}`} className="truncate text-neutral-300">
                              <span className="text-[#D4AF37]">·</span> {p?.name || item.productName || 'Item'}{' '}
                              <span className="text-neutral-500">
                                ({v ? `${v.color}/${v.size}` : item.variantLabel || 'Std'}) ×{item.quantity}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-base font-semibold text-[#D4AF37] tabular-nums">
                          {formatBDT(combo.discountedPrice)}
                        </span>
                        {combo.regularPrice > combo.discountedPrice && (
                          <span className="font-mono text-xs text-neutral-500 line-through tabular-nums">
                            {formatBDT(combo.regularPrice)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedCombo(combo)}
                          className="px-3 py-1.5 border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm transition-colors"
                        >
                          View Details
                        </button>
                        {onAddComboToCart && (
                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={() => onAddComboToCart(combo, 1, true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#D4AF37] hover:bg-[#C5A059] disabled:bg-neutral-800 disabled:text-neutral-500 text-[#0B0B0B] text-xs font-semibold rounded-sm transition-colors"
                          >
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span>Add Bundle</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Promotional Campaign Feature */}
      {activeBanner && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="bg-[#141414] border border-[#D4AF37]/30 rounded-sm p-8 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-8">
              <p className="text-xs text-[#D4AF37] tracking-widest uppercase">
                {activeBanner.badgeText} · {activeBanner.type}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-2">
                {activeBanner.headline}
              </h2>
              <p className="mt-3 text-sm sm:text-base text-neutral-300 max-w-2xl">
                {activeBanner.subtitle}
              </p>
            </div>
            <div className="lg:col-span-4 flex lg:justify-end">
              <button
                type="button"
                onClick={() => onNavigate('/shop')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm whitespace-nowrap"
              >
                <span>Shop This Offer</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Recently Viewed or Recommended Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-white/10">
        <div className="flex items-end justify-between mb-8">
          <div>
            <p className="text-xs text-[#C5A059] tracking-widest uppercase">
              {recentlyViewedProducts.length > 0 ? 'Continue Exploring' : 'Handpicked For You'}
            </p>
            <h2 className="font-display text-2xl font-semibold text-white mt-1">
              {recentlyViewedProducts.length > 0 ? 'Recently Viewed' : 'Recommended by Brelvano'}
            </h2>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
          {(recentlyViewedProducts.length > 0 ? recentlyViewedProducts : recommendedProducts).map(
            (product) => (
              <ProductCard
                key={product.id}
                product={product}
                category={categoryMap.get(product.categoryId)}
                isWishlisted={wishlistIds.includes(product.id)}
                onOpenProduct={(slug) => onNavigate(`/product/${slug}`)}
                onToggleWishlist={onToggleWishlist}
                onQuickAdd={onQuickAdd}
              />
            ),
          )}
        </div>
      </section>

      {/* Verified Customer Reviews & Newsletter */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 border-t border-white/10 grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-7">
          <p className="text-xs text-[#C5A059] tracking-widest uppercase">Client Impressions</p>
          <h2 className="font-display text-2xl font-semibold text-white mt-1 mb-6">
            Verified Reviews
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {reviews.slice(0, 4).map((rev) => (
              <div key={rev.id} className="bg-[#141414] border border-white/10 p-5 rounded-sm">
                <div className="flex items-center gap-1 mb-2.5" aria-label={`${rev.rating} out of 5 stars`}>
                  {Array.from({ length: rev.rating }).map((_, idx) => (
                    <Star key={idx} className="w-3.5 h-3.5 text-[#D4AF37]" fill="#D4AF37" />
                  ))}
                </div>
                <h3 className="font-display text-sm font-semibold text-white">{rev.title}</h3>
                <p className="mt-2 text-xs text-neutral-300 leading-relaxed">{rev.comment}</p>
                <p className="mt-3 text-xs text-neutral-500">
                  {rev.customerName} {rev.verifiedPurchase ? '· Verified Client' : ''}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col justify-center bg-[#141414] border border-white/10 p-8 rounded-sm">
          <p className="text-xs text-[#D4AF37] tracking-widest uppercase">Private List</p>
          <h2 className="font-display text-2xl font-semibold text-white mt-2">
            Early Access to Limited Drops
          </h2>
          <p className="mt-3 text-sm text-neutral-400 leading-relaxed">
            Receive private invitations to seasonal releases, numbered timepiece batches, and
            client-only pricing across Bangladesh.
          </p>
          <form onSubmit={handleNewsletter} className="mt-6 space-y-3">
            <label htmlFor="newsletter-email" className="sr-only">
              Email address
            </label>
            <input
              id="newsletter-email"
              type="email"
              required
              value={newsletterEmail}
              onChange={(e) => setNewsletterEmail(e.target.value)}
              placeholder="Enter your email address"
              className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-4 py-3 text-sm text-white placeholder-neutral-500 rounded-sm"
            />
            <button
              type="submit"
              disabled={submittingNews}
              className="w-full py-3 px-5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold tracking-wide transition-colors rounded-sm disabled:opacity-60"
            >
              {submittingNews ? 'Subscribing...' : 'Join Private List'}
            </button>
          </form>
          {newsletterMsg && (
            <p className="mt-3 text-xs text-emerald-400 flex items-center gap-1.5">
              <Check className="w-4 h-4" />
              <span>{newsletterMsg}</span>
            </p>
          )}
          {newsletterError && <p className="mt-3 text-xs text-red-400">{newsletterError}</p>}
        </div>
      </section>

      <ComboDetailModal
        combo={selectedCombo}
        products={products}
        onClose={() => setSelectedCombo(null)}
        onAddCombo={(combo, qty) => {
          onAddComboToCart?.(combo, qty, true);
        }}
        onOpenProduct={(slug) => onNavigate(`/product/${slug}`)}
      />
    </main>
  );
}
