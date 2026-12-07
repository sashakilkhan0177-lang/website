import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Heart, Loader2, Menu, Moon, Search, ShoppingBag, Sun, User, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBDT } from '../../shared/commerce';
import type { Category, Product } from '../../shared/types';
import { BrandMark } from '../BrandMark';
import { SafeImage } from '../SafeImage';

interface NavbarProps {
  currentPath: string;
  cartCount: number;
  wishlistCount: number;
  customerName?: string;
  theme: 'dark' | 'light';
  products?: Product[];
  categories?: Category[];
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onOpenCart: () => void;
  onSearchSubmit: (query: string) => void;
}

export function Navbar({
  currentPath,
  cartCount,
  wishlistCount,
  customerName,
  theme,
  products = [],
  categories = [],
  onToggleTheme,
  onNavigate,
  onOpenCart,
  onSearchSubmit,
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileCategoriesOpen, setMobileCategoriesOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const categoriesMenuRef = useRef<HTMLDivElement | null>(null);

  const activeCategories = useMemo(
    () =>
      [...categories]
        .filter((c) => (c.status || 'Active') !== 'Inactive')
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [categories],
  );

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const links = [
    { label: 'Shop', path: '/shop' },
    { label: "Women's", path: '/category/womens-fashion' },
    { label: 'Men', path: '/category/mens-fashion' },
    { label: 'Watches', path: '/category/watches-timepieces' },
    { label: 'Track Order', path: '/track-order' },
  ];

  const trimmedQuery = query.trim();

  const openProductFromSuggestion = (slug: string) => {
    setSearchOpen(false);
    setMobileMenuOpen(false);
    setActiveIndex(-1);
    onNavigate(`/product/${slug}`);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeIndex >= 0 && results[activeIndex]) {
      openProductFromSuggestion(results[activeIndex].slug);
      return;
    }
    onSearchSubmit(trimmedQuery);
    setSearchOpen(false);
    setMobileMenuOpen(false);
    setActiveIndex(-1);
  };

  // Debounced live search autocomplete against /api/v1/products with instant local fallback
  useEffect(() => {
    if (!searchOpen) return;
    if (trimmedQuery.length < 1) {
      setResults([]);
      setSearching(false);
      setSearchError('');
      setActiveIndex(-1);
      return;
    }

    const qLower = trimmedQuery.toLowerCase();
    const localMatches = products
      .filter((p) => {
        const hay = `${p.name} ${p.sku} ${p.subcategory} ${p.brand || ''} ${p.description}`.toLowerCase();
        return hay.includes(qLower);
      })
      .slice(0, 6);
    if (localMatches.length > 0) {
      setResults(localMatches);
    }

    const controller = new AbortController();
    setSearching(true);
    setSearchError('');

    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ products: Product[] }>(
          `/api/v1/products?q=${encodeURIComponent(trimmedQuery)}&limit=6`,
          { signal: controller.signal },
        );
        setResults(res.products || []);
        setActiveIndex(-1);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          if (localMatches.length === 0) {
            setSearchError((err as Error).message || 'Search temporarily unavailable.');
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, searchOpen, products]);

  useEffect(() => {
    if (!mobileMenuOpen && !searchOpen && !categoriesOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setSearchOpen(false);
        setCategoriesOpen(false);
        setActiveIndex(-1);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        categoriesOpen &&
        categoriesMenuRef.current &&
        !categoriesMenuRef.current.contains(e.target as Node)
      ) {
        setCategoriesOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [mobileMenuOpen, searchOpen, categoriesOpen]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      openProductFromSuggestion(results[activeIndex].slug);
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-[#0B0B0B]/95 backdrop-blur-md border-b border-white/10">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4 lg:gap-6">
        {/* Zone 1: Single-line Brand */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="whitespace-nowrap shrink-0"
        >
          <BrandMark size="sm" showWordmark />
        </a>

        {/* Zone 2: Clean Single-line Nav Links */}
        <nav className="hidden lg:flex items-center gap-5 xl:gap-7" aria-label="Main navigation">
          {links.slice(0, 1).map((item) => {
            const active = currentPath === item.path || currentPath.startsWith(`${item.path}/`);
            return (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  setCategoriesOpen(false);
                  onNavigate(item.path);
                }}
                className={`inline-flex items-center min-h-[40px] px-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  active
                    ? 'text-[#D4AF37] border-[#D4AF37]'
                    : 'text-neutral-300 border-transparent hover:text-white hover:border-white/30'
                }`}
              >
                {item.label}
              </a>
            );
          })}

          {/* Dynamic Categories Dropdown */}
          <div ref={categoriesMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setCategoriesOpen((prev) => !prev)}
              aria-expanded={categoriesOpen}
              aria-haspopup="menu"
              className={`inline-flex items-center gap-1 min-h-[40px] px-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                categoriesOpen || currentPath.startsWith('/category/')
                  ? 'text-[#D4AF37] border-[#D4AF37]'
                  : 'text-neutral-300 border-transparent hover:text-white hover:border-white/30'
              }`}
            >
              <span>Categories</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${categoriesOpen ? 'rotate-180' : ''}`} />
            </button>

            {categoriesOpen && (
              <div
                role="menu"
                aria-label="Browse categories"
                className="absolute left-0 top-full mt-2 w-[500px] bg-[#0B0B0B] border border-white/15 rounded-sm shadow-2xl p-4 z-50"
              >
                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-white/10">
                  <span className="text-[11px] uppercase tracking-widest text-[#C5A059] font-medium">
                    Active Collections
                  </span>
                  <span className="text-[11px] text-neutral-500">
                    {activeCategories.length} Categories
                  </span>
                </div>

                {activeCategories.length === 0 ? (
                  <p className="text-xs text-neutral-400 py-4 text-center">No active categories available.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 max-h-[60dvh] overflow-y-auto pr-1">
                    {activeCategories.map((cat) => (
                      <a
                        key={cat.id}
                        role="menuitem"
                        href={`/category/${cat.slug}`}
                        onClick={(e) => {
                          e.preventDefault();
                          setCategoriesOpen(false);
                          onNavigate(`/category/${cat.slug}`);
                        }}
                        className="flex items-center gap-3 p-2 rounded-sm hover:bg-white/[0.05] border border-transparent hover:border-[#D4AF37]/40 transition-colors group"
                      >
                        {cat.image ? (
                          <div className="w-10 h-10 bg-[#141414] border border-white/10 rounded-sm overflow-hidden shrink-0">
                            <SafeImage
                              src={cat.image}
                              alt={cat.name}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          </div>
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-white group-hover:text-[#D4AF37] truncate">
                            {cat.name}
                          </p>
                          <p className="text-[11px] text-neutral-400 truncate">
                            {cat.subcategories?.length
                              ? `${cat.subcategories.length} edits`
                              : 'Curated Edit'}
                          </p>
                        </div>
                      </a>
                    ))}
                  </div>
                )}

                <div className="pt-3 mt-3 border-t border-white/10 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setCategoriesOpen(false);
                      onNavigate('/shop');
                    }}
                    className="text-xs font-medium text-[#D4AF37] hover:underline"
                  >
                    Browse All Products →
                  </button>
                </div>
              </div>
            )}
          </div>

          {links.slice(1).map((item) => {
            const active =
              item.path === '/'
                ? currentPath === '/'
                : item.path === '/category/womens-fashion'
                  ? currentPath === '/category/womens-fashion' ||
                    currentPath === '/category/womens' ||
                    currentPath.startsWith('/category/womens-fashion/')
                  : currentPath === item.path || currentPath.startsWith(`${item.path}/`);
            return (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  setCategoriesOpen(false);
                  onNavigate(item.path);
                }}
                className={`inline-flex items-center min-h-[40px] px-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  active
                    ? 'text-[#D4AF37] border-[#D4AF37]'
                    : 'text-neutral-300 border-transparent hover:text-white hover:border-white/30'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Action Cluster with Primary Bag CTA */}
        <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to White mode' : 'Switch to Dark mode'}
            title={theme === 'dark' ? 'Switch to White mode' : 'Switch to Dark mode'}
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center text-neutral-300 hover:text-[#D4AF37] border border-white/10 hover:border-[#D4AF37]/60 transition-colors rounded-sm"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setSearchOpen((s) => !s)}
            aria-label="Search catalog"
            aria-expanded={searchOpen}
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center text-neutral-300 hover:text-[#D4AF37] transition-colors rounded-sm"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/account')}
            aria-label={customerName ? `Account (${customerName})` : 'Account and Wishlist'}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-10 text-neutral-300 hover:text-[#D4AF37] transition-colors rounded-sm text-xs whitespace-nowrap"
          >
            <Heart className="w-4 h-4" />
            <span className="tabular-nums">{wishlistCount}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/account')}
            aria-label={customerName ? `Signed in as ${customerName}` : 'Sign in to account'}
            className="hidden sm:inline-flex items-center justify-center w-10 h-10 text-neutral-300 hover:text-[#D4AF37] transition-colors rounded-sm"
          >
            <User className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            aria-label={`Open shopping bag, ${cartCount} items`}
            className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 h-9 sm:h-10 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-xs font-semibold tracking-wide transition-colors rounded-sm whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-4 h-4" />
            <span className="hidden sm:inline">Bag</span>
            <span className="font-mono tabular-nums">({cartCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center text-neutral-300 hover:text-white rounded-sm"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Expandable Search Bar + Live Autocomplete Dropdown */}
      {searchOpen && (
        <div ref={searchContainerRef} className="border-t border-white/10 bg-[#141414]">
          <div className="max-w-3xl mx-auto px-4 py-3 relative">
            <form onSubmit={handleSearch} className="flex items-center gap-2 sm:gap-3">
              <label htmlFor="nav-search" className="sr-only">
                Search Brelvano products
              </label>
              <div className="relative flex-1">
                <input
                  id="nav-search"
                  type="search"
                  role="combobox"
                  aria-expanded={trimmedQuery.length >= 1}
                  aria-controls="nav-search-results"
                  aria-autocomplete="list"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleInputKeyDown}
                  placeholder="Search hoodies, monochrome sneakers, watches, SKU..."
                  autoFocus
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-4 py-2.5 pr-9 text-sm text-white placeholder-neutral-500 rounded-sm"
                />
                {searching && (
                  <Loader2
                    aria-label="Searching"
                    className="w-4 h-4 text-[#D4AF37] animate-spin absolute right-3 top-1/2 -translate-y-1/2"
                  />
                )}
              </div>
              <button
                type="submit"
                className="px-4 sm:px-5 py-2.5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm whitespace-nowrap shrink-0"
              >
                Search
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setActiveIndex(-1);
                }}
                aria-label="Close search"
                className="p-2 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </form>

            {trimmedQuery.length >= 1 && (
              <div
                id="nav-search-results"
                role="listbox"
                aria-label="Live search suggestions"
                className="mt-2 bg-[#0B0B0B] border border-white/15 rounded-sm shadow-2xl max-h-[60dvh] overflow-y-auto divide-y divide-white/10"
              >
                {searchError && results.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-red-400">{searchError}</p>
                ) : results.length === 0 && searching ? (
                  <p className="px-4 py-3 text-xs text-neutral-400">Searching Brelvano catalog...</p>
                ) : results.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-neutral-400 flex items-center justify-between gap-3">
                    <span>No matching pieces found for &ldquo;{trimmedQuery}&rdquo;.</span>
                    <button
                      type="button"
                      onClick={() => {
                        onSearchSubmit(trimmedQuery);
                        setSearchOpen(false);
                      }}
                      className="text-[#D4AF37] hover:underline whitespace-nowrap"
                    >
                      Search All
                    </button>
                  </div>
                ) : (
                  <>
                    {results.map((prod, idx) => {
                      const totalStock = prod.variants.reduce(
                        (s, v) => s + (v.available ? v.stock : 0),
                        0,
                      );
                      const highlighted = idx === activeIndex;
                      return (
                        <a
                          key={prod.id}
                          role="option"
                          aria-selected={highlighted}
                          href={`/product/${prod.slug}`}
                          onClick={(e) => {
                            e.preventDefault();
                            openProductFromSuggestion(prod.slug);
                          }}
                          className={`flex items-center gap-3.5 px-4 py-2.5 transition-colors ${
                            highlighted ? 'bg-[#D4AF37]/15' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="w-11 h-11 bg-[#141414] border border-white/10 rounded-sm overflow-hidden shrink-0">
                            <SafeImage
                              src={prod.images[0]}
                              alt={prod.name}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-white truncate">{prod.name}</p>
                            <p className="text-[11px] text-neutral-400 truncate">
                              {categoryMap.get(prod.categoryId) || prod.subcategory} · {prod.subcategory}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-xs font-semibold text-[#D4AF37] tabular-nums">
                              {formatBDT(prod.discountedPrice)}
                            </p>
                            <p
                              className={`text-[10px] ${
                                totalStock > 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {totalStock > 0 ? 'In Stock' : 'Sold Out'}
                            </p>
                          </div>
                        </a>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        onSearchSubmit(trimmedQuery);
                        setSearchOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs text-[#D4AF37] hover:bg-white/[0.04] font-medium"
                    >
                      View all catalog results for &ldquo;{trimmedQuery}&rdquo; →
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-white/10 bg-[#141414] px-4 py-4 space-y-2 max-h-[calc(100dvh-4rem)] overflow-y-auto">
          {links.slice(0, 1).map((item) => (
            <a
              key={item.path}
              href={item.path}
              onClick={(e) => {
                e.preventDefault();
                setMobileMenuOpen(false);
                onNavigate(item.path);
              }}
              className="block py-2.5 px-3 text-sm font-medium text-neutral-200 hover:text-[#D4AF37] hover:bg-white/5 rounded-sm"
            >
              {item.label}
            </a>
          ))}

          <div>
            <button
              type="button"
              onClick={() => setMobileCategoriesOpen((v) => !v)}
              aria-expanded={mobileCategoriesOpen}
              className="w-full flex items-center justify-between py-2.5 px-3 text-sm font-medium text-neutral-200 hover:text-[#D4AF37] hover:bg-white/5 rounded-sm"
            >
              <span>Categories</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${mobileCategoriesOpen ? 'rotate-180 text-[#D4AF37]' : ''}`}
              />
            </button>
            {mobileCategoriesOpen && (
              <div className="pl-3 mt-1 space-y-1 border-l border-white/10 ml-3">
                {activeCategories.map((cat) => (
                  <a
                    key={cat.id}
                    href={`/category/${cat.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      setMobileMenuOpen(false);
                      setMobileCategoriesOpen(false);
                      onNavigate(`/category/${cat.slug}`);
                    }}
                    className="flex items-center gap-2.5 py-2 px-2.5 text-xs text-neutral-300 hover:text-[#D4AF37] hover:bg-white/5 rounded-sm"
                  >
                    {cat.image ? (
                      <div className="w-7 h-7 bg-[#0B0B0B] border border-white/10 rounded-sm overflow-hidden shrink-0">
                        <SafeImage
                          src={cat.image}
                          alt={cat.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : null}
                    <span className="truncate">{cat.name}</span>
                  </a>
                ))}
              </div>
            )}
          </div>

          {links.slice(1).map((item) => (
            <a
              key={item.path}
              href={item.path}
              onClick={(e) => {
                e.preventDefault();
                setMobileMenuOpen(false);
                onNavigate(item.path);
              }}
              className="block py-2.5 px-3 text-sm font-medium text-neutral-200 hover:text-[#D4AF37] hover:bg-white/5 rounded-sm"
            >
              {item.label}
            </a>
          ))}
          <a
            href="/account"
            onClick={(e) => {
              e.preventDefault();
              setMobileMenuOpen(false);
              onNavigate('/account');
            }}
            className="block py-2.5 px-3 text-sm font-medium text-neutral-200 hover:text-[#D4AF37] hover:bg-white/5 rounded-sm"
          >
            {customerName ? `Account (${customerName})` : 'Sign In / Account'} · Wishlist ({wishlistCount})
          </a>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center justify-between py-2.5 px-3 text-sm font-medium text-neutral-200 hover:text-[#D4AF37] hover:bg-white/5 rounded-sm"
          >
            <span>Appearance</span>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#D4AF37]">
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Switch to White' : 'Switch to Dark'}</span>
            </span>
          </button>
        </div>
      )}
    </header>
  );
}
