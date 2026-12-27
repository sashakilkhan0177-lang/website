import { useEffect, useMemo, useState } from 'react';
import { Heart, ShoppingBag, SlidersHorizontal, Star, X } from 'lucide-react';
import {
  calculateDiscountPercentage,
  filterCatalogProducts,
  formatBDT,
  resolveCategoryBySlug,
} from '../../shared/commerce';
import type { Category, Product, ProductVariant } from '../../shared/types';
import { SafeImage } from '../SafeImage';
import { ProductCard } from './ProductCard';

interface CatalogPageProps {
  categories: Category[];
  products: Product[];
  initialCategorySlug?: string;
  initialSubcategory?: string;
  initialSearchQuery?: string;
  wishlistIds: string[];
  onNavigate: (path: string) => void;
  onToggleWishlist: (product: Product, variant?: ProductVariant) => void;
  onQuickAdd: (product: Product) => void;
  onAddToCart?: (product: Product, variant: ProductVariant, quantity: number, openDrawer?: boolean) => void;
}

const PAGE_SIZE = 9;

export function CatalogPage({
  categories,
  products,
  initialCategorySlug = 'all',
  initialSubcategory = 'all',
  initialSearchQuery = '',
  wishlistIds,
  onNavigate,
  onToggleWishlist,
  onQuickAdd,
  onAddToCart,
}: CatalogPageProps) {
  const priceCeiling = useMemo(() => {
    const highest = products.reduce((max, p) => Math.max(max, p.discountedPrice), 0);
    return Math.max(20000, Math.ceil(highest / 1000) * 1000);
  }, [products]);

  const resolvedInitialCat = useMemo(
    () => resolveCategoryBySlug(categories, initialCategorySlug),
    [categories, initialCategorySlug],
  );

  const [selectedCategory, setSelectedCategory] = useState(
    resolvedInitialCat?.slug || initialCategorySlug,
  );
  const [selectedSubcategory, setSelectedSubcategory] = useState(initialSubcategory || 'all');
  const [search, setSearch] = useState(initialSearchQuery);
  const [selectedColor, setSelectedColor] = useState('all');
  const [selectedSize, setSelectedSize] = useState('all');
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [minRating, setMinRating] = useState(0);
  const [maxPrice, setMaxPrice] = useState(priceCeiling);
  const [sortBy, setSortBy] = useState<'featured' | 'newest' | 'price-asc' | 'price-desc' | 'rating'>('featured');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Quick View modal state
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [qvColor, setQvColor] = useState('');
  const [qvSize, setQvSize] = useState('');
  const [qvImage, setQvImage] = useState('');

  useEffect(() => {
    setMaxPrice((prev) => (prev < priceCeiling && prev === 20000 ? priceCeiling : Math.min(prev, priceCeiling)));
  }, [priceCeiling]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [
    selectedCategory,
    selectedSubcategory,
    search,
    selectedColor,
    selectedSize,
    selectedBrand,
    minRating,
    maxPrice,
    sortBy,
  ]);

  useEffect(() => {
    if (!mobileFiltersOpen && !quickViewProduct) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileFiltersOpen(false);
        setQuickViewProduct(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileFiltersOpen, quickViewProduct]);

  const openQuickView = (product: Product) => {
    const first =
      product.variants.find((v) => v.stock > 0 && v.available) || product.variants[0];
    setQuickViewProduct(product);
    setQvColor(first?.color || '');
    setQvSize(first?.size || '');
    setQvImage(first?.image || product.images[0] || '');
  };

  // Sync active category heading with current selection (supports /category/womens alias too)
  const activeCatObj = useMemo(
    () => resolveCategoryBySlug(categories, selectedCategory),
    [categories, selectedCategory],
  );

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const activeCategoryProducts = useMemo(() => {
    const activeOnly = products.filter((p) => (p.status || 'Active') === 'Active');
    if (!activeCatObj) return activeOnly;
    return activeOnly.filter((p) => p.categoryId === activeCatObj.id);
  }, [products, activeCatObj]);

  const allColors = useMemo(() => {
    const map = new Map<string, string>();
    const scope = activeCategoryProducts.length > 0 ? activeCategoryProducts : products;
    for (const p of scope) {
      for (const v of p.variants) {
        if (!map.has(v.color)) map.set(v.color, v.colorHex);
      }
    }
    return Array.from(map.entries());
  }, [activeCategoryProducts, products]);

  const allSizes = useMemo(() => {
    const set = new Set<string>();
    const scope = activeCategoryProducts.length > 0 ? activeCategoryProducts : products;
    for (const p of scope) {
      if (p.sizeSelectionEnabled === false) continue;
      for (const v of p.variants) set.add(v.size);
    }
    return Array.from(set);
  }, [activeCategoryProducts, products]);

  const allBrands = useMemo(() => {
    const set = new Set<string>();
    const scope = activeCategoryProducts.length > 0 ? activeCategoryProducts : products;
    for (const p of scope) {
      set.add((p.brand || 'Brelvano').trim());
    }
    return Array.from(set).sort();
  }, [activeCategoryProducts, products]);

  const filteredProducts = useMemo(
    () =>
      filterCatalogProducts(products, categories, {
        categorySlug: selectedCategory,
        subcategory: selectedSubcategory,
        search,
        color: selectedColor,
        size: selectedSize,
        brand: selectedBrand,
        minRating,
        maxPrice,
        sort: sortBy,
      }),
    [
      products,
      categories,
      selectedCategory,
      selectedSubcategory,
      search,
      selectedColor,
      selectedSize,
      selectedBrand,
      minRating,
      maxPrice,
      sortBy,
    ],
  );

  const visibleProducts = filteredProducts.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredProducts.length - visibleProducts.length);

  const resetFilters = (keepCategory = false) => {
    if (!keepCategory) {
      setSelectedCategory('all');
    }
    setSelectedSubcategory('all');
    setSearch('');
    setSelectedColor('all');
    setSelectedSize('all');
    setSelectedBrand('all');
    setMinRating(0);
    setMaxPrice(priceCeiling);
    setSortBy('featured');
    setMobileFiltersOpen(false);
    if (!keepCategory) {
      onNavigate('/shop');
    } else if (activeCatObj) {
      onNavigate(`/category/${activeCatObj.slug}`);
    }
  };

  // Quick View derived variant
  const qvColors = useMemo(() => {
    if (!quickViewProduct) return [];
    const map = new Map<string, string>();
    for (const v of quickViewProduct.variants) {
      if (!map.has(v.color)) map.set(v.color, v.colorHex);
    }
    return Array.from(map.entries());
  }, [quickViewProduct]);

  const qvSizesForColor = useMemo(() => {
    if (!quickViewProduct) return [];
    return quickViewProduct.variants.filter((v) => v.color === qvColor);
  }, [quickViewProduct, qvColor]);

  const qvSelectedVariant = useMemo(() => {
    if (!quickViewProduct) return undefined;
    return (
      quickViewProduct.variants.find((v) => v.color === qvColor && v.size === qvSize) ||
      qvSizesForColor[0] ||
      quickViewProduct.variants[0]
    );
  }, [quickViewProduct, qvColor, qvSize, qvSizesForColor]);

  const FilterPanel = (
    <div className="space-y-7">
      <div>
        <label htmlFor="catalog-search" className="block text-xs text-[#C5A059] uppercase tracking-wider mb-2">
          Search
        </label>
        <input
          id="catalog-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, brand, SKU, subcategory..."
          className="w-full bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white placeholder-neutral-500 rounded-sm"
        />
      </div>

      <div>
        <h3 className="text-xs text-[#C5A059] uppercase tracking-wider mb-3">Categories</h3>
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all');
              setSelectedSubcategory('all');
              setMobileFiltersOpen(false);
              onNavigate('/shop');
            }}
            className={`w-full text-left px-3 py-2 text-sm rounded-sm transition-colors ${
              selectedCategory === 'all'
                ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'text-neutral-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            All Collections ({products.filter((p) => (p.status || 'Active') === 'Active').length})
          </button>
          {categories.map((cat) => {
            const count = products.filter(
              (p) => p.categoryId === cat.id && (p.status || 'Active') === 'Active',
            ).length;
            const isSelected = activeCatObj?.id === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.slug);
                  setSelectedSubcategory('all');
                  setMobileFiltersOpen(false);
                  onNavigate(`/category/${cat.slug}`);
                }}
                className={`w-full text-left px-3 py-2 text-sm rounded-sm transition-colors flex items-center justify-between ${
                  isSelected
                    ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                    : 'text-neutral-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="truncate">{cat.name}</span>
                <span className="text-xs opacity-75 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-xs mb-2">
          <label htmlFor="price-ceiling" className="text-[#C5A059] uppercase tracking-wider">
            Max Price
          </label>
          <span className="font-mono text-white tabular-nums">{formatBDT(maxPrice)}</span>
        </div>
        <input
          id="price-ceiling"
          type="range"
          min={1500}
          max={priceCeiling}
          step={500}
          value={maxPrice}
          onChange={(e) => setMaxPrice(Number(e.target.value))}
          className="w-full accent-[#D4AF37]"
        />
      </div>

      {allBrands.length > 0 && (
        <div>
          <h3 className="text-xs text-[#C5A059] uppercase tracking-wider mb-3">Brand</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedBrand('all')}
              className={`px-2.5 py-1.5 text-xs rounded-sm border ${
                selectedBrand === 'all'
                  ? 'border-[#D4AF37] text-[#D4AF37]'
                  : 'border-white/15 text-neutral-300 hover:border-white/40'
              }`}
            >
              All Brands
            </button>
            {allBrands.map((brand) => (
              <button
                key={brand}
                type="button"
                onClick={() => setSelectedBrand(brand === selectedBrand ? 'all' : brand)}
                className={`px-2.5 py-1.5 text-xs rounded-sm border transition-colors ${
                  selectedBrand === brand
                    ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-white'
                    : 'border-white/15 text-neutral-300 hover:border-white/40'
                }`}
              >
                {brand}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <h3 className="text-xs text-[#C5A059] uppercase tracking-wider mb-3">Color</h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedColor('all')}
            className={`px-2.5 py-1.5 text-xs rounded-sm border ${
              selectedColor === 'all'
                ? 'border-[#D4AF37] text-[#D4AF37]'
                : 'border-white/15 text-neutral-300 hover:border-white/40'
            }`}
          >
            Any
          </button>
          {allColors.map(([color, hex]) => (
            <button
              key={color}
              type="button"
              onClick={() => setSelectedColor(color === selectedColor ? 'all' : color)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-sm border transition-colors ${
                selectedColor === color
                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-white'
                  : 'border-white/15 text-neutral-300 hover:border-white/40'
              }`}
            >
              <span className="w-3 h-3 rounded-full border border-white/30" style={{ backgroundColor: hex }} />
              <span>{color}</span>
            </button>
          ))}
        </div>
      </div>

      {allSizes.length > 0 && (
        <div>
          <h3 className="text-xs text-[#C5A059] uppercase tracking-wider mb-3">Size</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedSize('all')}
              className={`px-3 py-1.5 text-xs rounded-sm border ${
                selectedSize === 'all'
                  ? 'border-[#D4AF37] text-[#D4AF37]'
                  : 'border-white/15 text-neutral-300 hover:border-white/40'
              }`}
            >
              All
            </button>
            {allSizes.map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => setSelectedSize(size === selectedSize ? 'all' : size)}
                className={`px-3 py-1.5 text-xs rounded-sm border font-mono ${
                  selectedSize === size
                    ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                    : 'border-white/15 text-neutral-300 hover:border-white/40'
                }`}
              >
                {size}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <h3 className="text-xs text-[#C5A059] uppercase tracking-wider mb-3">Minimum Rating</h3>
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Any', value: 0 },
            { label: '4.5★+', value: 4.5 },
            { label: '4★+', value: 4 },
            { label: '3★+', value: 3 },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setMinRating(opt.value)}
              className={`px-2.5 py-1.5 text-xs rounded-sm border transition-colors ${
                minRating === opt.value
                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37] font-medium'
                  : 'border-white/15 text-neutral-300 hover:border-white/40'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => resetFilters(false)}
        className="w-full py-2.5 text-xs text-neutral-300 hover:text-white border border-white/15 hover:border-[#D4AF37] rounded-sm transition-colors"
      >
        Reset All Filters
      </button>
    </div>
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Category Banner (when browsing a specific category like Women's) */}
      {activeCatObj && (activeCatObj.bannerImage || activeCatObj.image) && (
        <section className="theme-keep-dark relative mb-8 rounded-sm overflow-hidden border border-white/10 bg-[#141414]">
          <div className="relative h-44 sm:h-52 w-full overflow-hidden">
            <SafeImage
              src={activeCatObj.bannerImage || activeCatObj.image}
              alt={`${activeCatObj.name} collection banner`}
              className="w-full h-full object-cover object-center opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B0B0B]/95 via-[#0B0B0B]/70 to-[#0B0B0B]/35" />
            <div className="absolute inset-0 p-6 sm:p-8 flex flex-col justify-end">
              <p className="text-[11px] text-[#D4AF37] tracking-[0.22em] uppercase">
                Brelvano · Curated Department
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white mt-1">
                {activeCatObj.name}
              </h1>
              {activeCatObj.description && (
                <p className="mt-2 text-xs sm:text-sm text-neutral-300 max-w-2xl line-clamp-2">
                  {activeCatObj.description}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-white/10">
        <div>
          {!activeCatObj && (
            <>
              <p className="text-xs text-[#C5A059] tracking-widest uppercase">Brelvano Catalog</p>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white mt-1">
                All Collections
              </h1>
            </>
          )}
          {activeCatObj && (
            <p className="text-xs text-neutral-400">
              {activeCatObj.name}
              {selectedSubcategory !== 'all' ? ` · ${selectedSubcategory}` : ' · All Subcategories'}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden inline-flex items-center gap-2 px-4 py-2.5 bg-[#141414] border border-white/15 text-xs text-white rounded-sm"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#D4AF37]" />
            <span>Filters</span>
          </button>

          <div className="flex items-center gap-2">
            <label htmlFor="catalog-sort" className="text-xs text-neutral-400 whitespace-nowrap">
              Sort by
            </label>
            <select
              id="catalog-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-3 py-2 text-xs text-white rounded-sm"
            >
              <option value="featured">Featured</option>
              <option value="newest">Newest Arrivals</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="rating">Highest Rated</option>
            </select>
          </div>
        </div>
      </div>

      {/* Subcategory Navigation Bar */}
      {activeCatObj && activeCatObj.subcategories.length > 0 && (
        <nav
          aria-label={`${activeCatObj.name} subcategories`}
          className="mt-6 pb-2 flex flex-wrap gap-2"
        >
          <button
            type="button"
            onClick={() => setSelectedSubcategory('all')}
            aria-pressed={selectedSubcategory === 'all'}
            className={`px-3.5 py-2 text-xs rounded-sm border transition-colors ${
              selectedSubcategory === 'all'
                ? 'bg-[#D4AF37] border-[#D4AF37] text-[#0B0B0B] font-semibold'
                : 'bg-[#141414] border-white/15 text-neutral-300 hover:border-[#D4AF37]/60 hover:text-white'
            }`}
          >
            All {activeCatObj.name} ({activeCategoryProducts.length})
          </button>
          {activeCatObj.subcategories.map((sub) => {
            const subCount = activeCategoryProducts.filter(
              (p) => p.subcategory.trim().toLowerCase() === sub.trim().toLowerCase(),
            ).length;
            const active = selectedSubcategory.toLowerCase() === sub.toLowerCase();
            return (
              <button
                key={sub}
                type="button"
                onClick={() => setSelectedSubcategory(active ? 'all' : sub)}
                aria-pressed={active}
                className={`px-3.5 py-2 text-xs rounded-sm border transition-colors ${
                  active
                    ? 'bg-[#D4AF37] border-[#D4AF37] text-[#0B0B0B] font-semibold'
                    : 'bg-[#141414] border-white/15 text-neutral-300 hover:border-[#D4AF37]/60 hover:text-white'
                }`}
              >
                <span>{sub}</span>
                {subCount > 0 && (
                  <span className="ml-1.5 opacity-75 tabular-nums">({subCount})</span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block lg:col-span-3">{FilterPanel}</aside>

        {/* Product Grid */}
        <div className="lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <p className="text-xs text-neutral-400 tabular-nums">
              Showing {visibleProducts.length} of {filteredProducts.length}{' '}
              {filteredProducts.length === 1 ? 'piece' : 'pieces'}
            </p>
            {(selectedSubcategory !== 'all' ||
              selectedBrand !== 'all' ||
              selectedColor !== 'all' ||
              selectedSize !== 'all' ||
              minRating > 0 ||
              search.trim()) && (
              <button
                type="button"
                onClick={() => resetFilters(Boolean(activeCatObj))}
                className="text-xs text-[#D4AF37] hover:underline"
              >
                Clear Active Filters
              </button>
            )}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="bg-[#141414] border border-white/10 p-12 text-center rounded-sm">
              <p className="text-xs text-[#C5A059] uppercase tracking-widest mb-2">
                {activeCatObj ? activeCatObj.name : 'Brelvano Catalog'}
              </p>
              <h2 className="font-display text-lg font-semibold text-white">
                {selectedSubcategory !== 'all'
                  ? `No ${selectedSubcategory} pieces listed yet`
                  : 'No pieces match your current filters'}
              </h2>
              <p className="mt-2 text-sm text-neutral-400 max-w-md mx-auto">
                {selectedSubcategory !== 'all'
                  ? `Explore other ${activeCatObj?.name || 'collection'} subcategories or check back soon as new arrivals are added.`
                  : 'Try clearing a subcategory, brand, color, size, rating, or price filter to explore the complete collection.'}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {selectedSubcategory !== 'all' && activeCatObj && (
                  <button
                    type="button"
                    onClick={() => setSelectedSubcategory('all')}
                    className="px-5 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm"
                  >
                    View All {activeCatObj.name}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => resetFilters(false)}
                  className={`px-5 py-2.5 text-xs font-semibold rounded-sm ${
                    selectedSubcategory !== 'all' && activeCatObj
                      ? 'border border-white/20 text-white hover:border-[#D4AF37]'
                      : 'bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B]'
                  }`}
                >
                  Browse All Collections
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
                {visibleProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    category={categoryMap.get(product.categoryId)}
                    isWishlisted={wishlistIds.includes(product.id)}
                    onOpenProduct={(slug) => onNavigate(`/product/${slug}`)}
                    onToggleWishlist={onToggleWishlist}
                    onQuickAdd={onQuickAdd}
                    onQuickView={openQuickView}
                  />
                ))}
              </div>

              {remainingCount > 0 && (
                <div className="mt-10 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="px-7 py-3 bg-[#141414] hover:bg-[#D4AF37] hover:text-[#0B0B0B] text-white border border-white/15 hover:border-[#D4AF37] text-xs font-semibold tracking-wide rounded-sm transition-colors"
                  >
                    Load More Pieces ({remainingCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Quick View Modal */}
      {quickViewProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Quick view ${quickViewProduct.name}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickViewProduct(null);
          }}
        >
          <div className="bg-[#141414] border border-white/15 rounded-sm max-w-3xl w-full max-h-[90vh] overflow-y-auto grid grid-cols-1 md:grid-cols-12">
            <div className="md:col-span-6 bg-transparent p-4 flex flex-col gap-3">
              <div className="w-full h-auto bg-transparent overflow-hidden rounded-sm">
                <SafeImage
                  src={qvImage || quickViewProduct.images[0]}
                  alt={quickViewProduct.name}
                  className="block w-full h-auto object-contain object-center"
                />
              </div>
              {quickViewProduct.images.length > 1 && (
                <div className="grid grid-cols-4 gap-2 items-start">
                  {quickViewProduct.images.slice(0, 4).map((img, i) => (
                    <button
                      key={`${img}-${i}`}
                      type="button"
                      onClick={() => setQvImage(img)}
                      aria-label={`Preview image ${i + 1}`}
                      className={`w-full h-auto bg-transparent border rounded-sm overflow-hidden ${
                        qvImage === img ? 'border-[#D4AF37]' : 'border-white/10'
                      }`}
                    >
                      <SafeImage src={img} alt={`${quickViewProduct.name} ${i + 1}`} className="block w-full h-auto object-contain object-center" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="md:col-span-6 p-6 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-[#C5A059] uppercase tracking-wider">
                      {quickViewProduct.brand || 'Brelvano'} · {quickViewProduct.subcategory}
                    </p>
                    <h2 className="font-display text-xl font-semibold text-white mt-1">
                      {quickViewProduct.name}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickViewProduct(null)}
                    aria-label="Close quick view"
                    className="p-1.5 text-neutral-400 hover:text-white shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs text-neutral-300">
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-[#D4AF37]" fill="#D4AF37" />
                    <span className="font-mono">{quickViewProduct.ratingAverage.toFixed(1)}</span>
                  </span>
                  <span>·</span>
                  <span className="font-mono text-neutral-400">
                    SKU: {qvSelectedVariant?.sku || quickViewProduct.sku}
                  </span>
                </div>

                <div className="flex items-baseline gap-2.5 tabular-nums">
                  <span className="font-mono text-2xl font-semibold text-white">
                    {formatBDT(
                      Math.max(
                        0,
                        quickViewProduct.discountedPrice + (qvSelectedVariant?.priceAdjustment || 0),
                      ),
                    )}
                  </span>
                  {quickViewProduct.regularPrice > quickViewProduct.discountedPrice && (
                    <>
                      <span className="font-mono text-xs text-neutral-500 line-through">
                        {formatBDT(quickViewProduct.regularPrice)}
                      </span>
                      <span className="text-xs text-[#D4AF37] font-mono">
                        -{calculateDiscountPercentage(quickViewProduct.regularPrice, quickViewProduct.discountedPrice)}%
                      </span>
                    </>
                  )}
                </div>

                <p className="text-xs text-neutral-400 line-clamp-3 leading-relaxed">
                  {quickViewProduct.description}
                </p>

                {/* Quick View Color Selector */}
                {qvColors.length > 0 && (
                  <div>
                    <p className="text-[11px] text-neutral-400 uppercase tracking-wider mb-2">
                      Color: <span className="text-white">{qvColor}</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {qvColors.map(([color, hex]) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => {
                            setQvColor(color);
                            const match =
                              quickViewProduct.variants.find(
                                (v) => v.color === color && v.stock > 0 && v.available,
                              ) || quickViewProduct.variants.find((v) => v.color === color);
                            if (match) {
                              setQvSize(match.size);
                              if (match.image) setQvImage(match.image);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-sm border ${
                            qvColor === color
                              ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-white'
                              : 'border-white/15 bg-[#0B0B0B] text-neutral-300'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-white/30"
                            style={{ backgroundColor: hex }}
                          />
                          <span>{color}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick View Size Selector (hidden when sizeSelectionEnabled === false) */}
                {quickViewProduct.sizeSelectionEnabled !== false && qvSizesForColor.length > 0 && (
                  <div>
                    <p className="text-[11px] text-neutral-400 uppercase tracking-wider mb-2">
                      Size: <span className="text-white font-mono">{qvSize}</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {qvSizesForColor.map((v) => {
                        const oos = v.stock <= 0 || !v.available;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            disabled={oos}
                            onClick={() => setQvSize(v.size)}
                            className={`min-w-[2.75rem] px-2.5 py-1.5 text-xs font-mono rounded-sm border ${
                              qvSize === v.size
                                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                                : oos
                                  ? 'border-white/10 text-neutral-600 line-through cursor-not-allowed'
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
              </div>

              <div className="space-y-2.5 pt-3 border-t border-white/10">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!qvSelectedVariant || !qvSelectedVariant.available || qvSelectedVariant.stock <= 0}
                    onClick={() => {
                      if (!qvSelectedVariant) return;
                      if (onAddToCart) {
                        onAddToCart(quickViewProduct, qvSelectedVariant, 1, true);
                      } else {
                        onQuickAdd(quickViewProduct);
                      }
                      setQuickViewProduct(null);
                    }}
                    className="flex-1 h-10 inline-flex items-center justify-center gap-2 px-4 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold rounded-sm disabled:opacity-40"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>Add to Bag</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleWishlist(quickViewProduct, qvSelectedVariant)}
                    aria-label="Toggle wishlist"
                    className={`w-10 h-10 flex items-center justify-center border rounded-sm ${
                      wishlistIds.includes(quickViewProduct.id)
                        ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#D4AF37]'
                        : 'border-white/15 bg-[#0B0B0B] text-neutral-300 hover:border-[#D4AF37]'
                    }`}
                  >
                    <Heart
                      className="w-4 h-4"
                      fill={wishlistIds.includes(quickViewProduct.id) ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const slug = quickViewProduct.slug;
                    setQuickViewProduct(null);
                    onNavigate(`/product/${slug}`);
                  }}
                  className="w-full py-2 text-xs text-neutral-300 hover:text-[#D4AF37] border border-white/10 hover:border-[#D4AF37]/50 rounded-sm transition-colors"
                >
                  View Full Product Details
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Filters Modal */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex justify-end lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileFiltersOpen(false);
          }}
        >
          <div className="w-full max-w-xs bg-[#0B0B0B] border-l border-white/10 h-full overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-display text-base font-semibold text-white">Filter Catalog</h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className="p-2 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {FilterPanel}
          </div>
        </div>
      )}
    </main>
  );
}
