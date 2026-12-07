import { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  ensureFirebaseUserProfile,
  subscribeFirebaseAuth,
  syncCartToFirestore,
  syncFirebaseWishlist,
  syncOrderToFirestore,
  trackFirebaseAnalyticsEvent,
} from '../config/firebase';
import { AdminPortal } from './components/admin/AdminPortal';
import { AccountPage, TrackOrderPage } from './components/storefront/AccountAndTrackPages';
import { AnnouncementBar } from './components/storefront/AnnouncementBar';
import { CartDrawer, type ClientCartItem } from './components/storefront/CartDrawer';
import { CatalogPage } from './components/storefront/CatalogPage';
import { CheckoutPage } from './components/storefront/CheckoutPage';
import { ContactPage } from './components/storefront/ContactPage';
import { Footer } from './components/storefront/Footer';
import { HomePage } from './components/storefront/HomePage';
import { Navbar } from './components/storefront/Navbar';
import { ProductDetailPage } from './components/storefront/ProductDetailPage';
import { PromoPopupModal } from './components/storefront/PromoPopupModal';
import { apiFetch, recordEvent, recordVisit, updateSeoMeta } from './lib/api';
import { resolveActiveAnnouncement, resolveCategoryBySlug } from './shared/commerce';
import type {
  AnnouncementBanner,
  Campaign,
  Category,
  IntegrationStatus,
  Order,
  PopupCampaign,
  Product,
  ProductVariant,
  PublicCustomer,
  Review,
  StoreSettings,
} from './shared/types';

interface BootstrapPayload {
  categories: Category[];
  products: Product[];
  reviews: Review[];
  campaigns: Campaign[];
  settings: StoreSettings;
  activeAnnouncement?: AnnouncementBanner | null;
  activePopup?: PopupCampaign | null;
  popupGlobalEnabled?: boolean;
  integrations: IntegrationStatus;
}

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname + window.location.search);
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [cart, setCart] = useState<ClientCartItem[]>(() => {
    try {
      const raw = window.localStorage.getItem('brv_cart');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('brv_wishlist');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('brv_recent');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [customer, setCustomer] = useState<PublicCustomer | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        ensureFirebaseUserProfile(fbUser)
          .then(({ wishlistProductIds }) => {
            if (wishlistProductIds.length > 0) {
              setWishlistIds((prev) => Array.from(new Set([...prev, ...wishlistProductIds])));
            }
          })
          .catch(() => {});
      }
    });
    return () => unsub();
  }, []);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem('brv_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });
  const [cookieConsent, setCookieConsent] = useState<'accepted' | 'essential'>(() => {
    try {
      const saved = window.localStorage.getItem('brv_consent');
      if (saved === 'essential') return 'essential';
    } catch {
      // ignore
    }
    return 'accepted';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#FFFFFF' : '#0B0B0B');
    }
    try {
      window.localStorage.setItem('brv_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('brv_cart', JSON.stringify(cart));
    } catch {
      // ignore storage quota/privacy errors
    }
    if (firebaseUser && firebaseUser.emailVerified) {
      syncCartToFirestore(
        firebaseUser,
        cart.map((c) => ({ productId: c.productId, variantId: c.variantId, quantity: c.quantity })),
      ).catch(() => {});
    }
  }, [cart, firebaseUser]);

  useEffect(() => {
    try {
      window.localStorage.setItem('brv_wishlist', JSON.stringify(wishlistIds));
    } catch {
      // ignore
    }
  }, [wishlistIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem('brv_recent', JSON.stringify(recentlyViewedIds));
    } catch {
      // ignore
    }
  }, [recentlyViewedIds]);

  const loadStorefront = useCallback(async () => {
    try {
      const res = await apiFetch<BootstrapPayload>('/api/storefront/bootstrap');
      setData(res);
      setCart((prev) =>
        prev
          .map((item) => {
            const prod = res.products.find((p) => p.id === item.productId);
            const variant = prod?.variants.find((v) => v.id === item.variantId);
            if (!prod || !variant || !variant.available || variant.stock <= 0) return null;
            return {
              ...item,
              productName: prod.name,
              productSlug: prod.slug,
              categoryId: prod.categoryId,
              sku: variant.sku,
              color: variant.color,
              size: variant.size,
              image: variant.image || prod.images[0] || item.image,
              unitPrice: Math.max(0, prod.discountedPrice + variant.priceAdjustment),
              maxStock: variant.stock,
              quantity: Math.min(variant.stock, Math.max(1, item.quantity)),
            };
          })
          .filter((item): item is ClientCartItem => item !== null),
      );
      setLoadError('');
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStorefront();
    recordVisit(window.location.pathname || '/');

    const onPopState = () => {
      setPath(window.location.pathname + window.location.search);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [loadStorefront]);

  const navigate = useCallback((nextPath: string) => {
    const currentFull = window.location.pathname + window.location.search + window.location.hash;
    if (nextPath !== currentFull) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath);
    const hashIdx = nextPath.indexOf('#');
    if (hashIdx !== -1) {
      const targetId = nextPath.slice(hashIdx + 1);
      window.setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  const pathWithoutHash = path.split('#')[0];
  const cleanPath = pathWithoutHash.split('?')[0];
  const searchParams = new URLSearchParams(
    pathWithoutHash.includes('?') ? pathWithoutHash.split('?')[1] : '',
  );

  // Keep default page title, OpenGraph, robots, and JSON-LD synced across routes
  useEffect(() => {
    if (!data) return;
    trackFirebaseAnalyticsEvent('page_view', { page_path: cleanPath });
    const gscCode = data.settings.analyticsConfig?.gscVerificationCode || '';
    const origin = window.location.origin;

    if (cleanPath === '/') {
      updateSeoMeta({
        title: data.settings.seoDefaults.metaTitle,
        description: data.settings.seoDefaults.metaDescription,
        canonicalPath: '/',
        image: '/assets/aistudio/hero-banner.png',
        googleSiteVerification: gscCode,
      });
    } else if (cleanPath === '/shop') {
      updateSeoMeta({
        title: 'Shop All Collections — Brelvano',
        description: 'Explore Brelvano luxury menswear, womenswear, monochrome footwear, and gold-bezel timepieces with nationwide Bangladesh delivery.',
        canonicalPath: '/shop',
        image: '/assets/aistudio/hero-banner.png',
        googleSiteVerification: gscCode,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: 'Shop All Collections — Brelvano',
          url: `${origin}/shop`,
        },
      });
    } else if (cleanPath.startsWith('/category/')) {
      const slug = cleanPath.replace('/category/', '').replace(/\/$/, '');
      const cat = resolveCategoryBySlug(data.categories, slug);
      const catName = cat ? cat.name : 'Collection';
      updateSeoMeta({
        title: `${catName} — Brelvano`,
        description:
          cat?.description ||
          `Explore curated ${catName} luxury essentials at Brelvano Bangladesh.`,
        canonicalPath: cleanPath,
        image: cat?.bannerImage || cat?.image || '/assets/aistudio/hero-banner.png',
        googleSiteVerification: gscCode,
        jsonLd: {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'CollectionPage',
              name: `${catName} — Brelvano`,
              description: cat?.description || '',
              url: `${origin}${cleanPath}`,
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
                { '@type': 'ListItem', position: 2, name: 'Shop', item: `${origin}/shop` },
                { '@type': 'ListItem', position: 3, name: catName, item: `${origin}${cleanPath}` },
              ],
            },
          ],
        },
      });
    } else if (cleanPath === '/track-order') {
      updateSeoMeta({
        title: 'Track Your Order — Brelvano',
        description: 'Live order tracking, courier dispatch status, and downloadable Virtual Payment Receipts for Brelvano Bangladesh.',
        canonicalPath: '/track-order',
        googleSiteVerification: gscCode,
      });
    } else if (cleanPath === '/contact') {
      updateSeoMeta({
        title: `Contact ${data.settings.brandName} — Client Concierge`,
        description: `Reach ${data.settings.brandName} via phone, WhatsApp, or email for sizing assistance, orders, and concierge inquiries.`,
        canonicalPath: '/contact',
        googleSiteVerification: gscCode,
      });
    } else if (cleanPath === '/checkout') {
      updateSeoMeta({
        title: 'Secure Checkout — Brelvano',
        description: 'Complete your Brelvano order with Cash on Delivery, bKash, Nagad, or Card.',
        canonicalPath: '/checkout',
        noIndex: true,
        googleSiteVerification: gscCode,
      });
    } else if (cleanPath === '/account') {
      updateSeoMeta({
        title: 'My Account — Brelvano',
        description: 'Manage your Brelvano orders, saved addresses, wishlist, and virtual receipts.',
        canonicalPath: '/account',
        noIndex: true,
        googleSiteVerification: gscCode,
      });
    } else if (cleanPath.startsWith('/admin')) {
      updateSeoMeta({
        title: 'Admin Console — Brelvano',
        description: 'Brelvano commercial analytics and e-commerce operations dashboard.',
        canonicalPath: '/admin',
        noIndex: true,
      });
    }
  }, [cleanPath, data]);

  const syncCartSnapshot = (nextCart: ClientCartItem[]) => {
    return nextCart.map((i) => ({
      productId: i.productId,
      productName: i.productName,
      variantId: i.variantId,
      color: i.color,
      size: i.size,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    }));
  };

  const handleAddToCart = (
    product: Product,
    variant: ProductVariant,
    quantity: number,
    openDrawer = true,
  ) => {
    if (!variant.available || variant.stock <= 0 || quantity <= 0) return;
    const unitPrice = Math.max(0, product.discountedPrice + variant.priceAdjustment);
    let nextCart: ClientCartItem[] = [];
    setCart((prev) => {
      const existing = prev.find((i) => i.variantId === variant.id);
      if (existing) {
        nextCart = prev.map((i) =>
          i.variantId === variant.id
            ? { ...i, maxStock: variant.stock, quantity: Math.min(variant.stock, i.quantity + quantity) }
            : i,
        );
      } else {
        nextCart = [
          ...prev,
          {
            productId: product.id,
            productName: product.name,
            productSlug: product.slug,
            categoryId: product.categoryId,
            variantId: variant.id,
            sku: variant.sku,
            color: variant.color,
            size: variant.size,
            image: variant.image || product.images[0] || '',
            unitPrice,
            maxStock: variant.stock,
            quantity: Math.min(variant.stock, quantity),
          },
        ];
      }
      recordEvent({
        type: 'add_to_cart',
        productId: product.id,
        categoryId: product.categoryId,
        variantId: variant.id,
        color: variant.color,
        size: variant.size,
        quantity,
        value: unitPrice * quantity,
        cartItems: syncCartSnapshot(nextCart),
      });
      trackFirebaseAnalyticsEvent('add_to_cart', {
        currency: data?.settings.currencyCode || 'BDT',
        value: unitPrice * quantity,
        items: [
          {
            item_id: product.id,
            item_name: product.name,
            item_variant: `${variant.color} / ${variant.size}`,
            price: unitPrice,
            quantity,
          },
        ],
      });
      return nextCart;
    });
    if (openDrawer) setCartOpen(true);
  };

  const handleQuickAdd = (product: Product) => {
    const firstAvailable = product.variants.find((v) => v.stock > 0 && v.available);
    if (firstAvailable) {
      handleAddToCart(product, firstAvailable, 1, true);
    }
  };

  const handleUpdateQty = (variantId: string, delta: number) => {
    setCart((prev) => {
      const target = prev.find((i) => i.variantId === variantId);
      const next = prev
        .map((i) =>
          i.variantId === variantId
            ? { ...i, quantity: Math.min(i.maxStock, i.quantity + delta) }
            : i,
        )
        .filter((i) => i.quantity > 0);
      if (target && target.quantity + delta <= 0) {
        recordEvent({
          type: 'remove_from_cart',
          productId: target.productId,
          categoryId: target.categoryId,
          variantId: target.variantId,
          color: target.color,
          size: target.size,
          quantity: target.quantity,
          cartItems: syncCartSnapshot(next),
        });
      }
      return next;
    });
  };

  const handleRemoveCartItem = (item: ClientCartItem) => {
    setCart((prev) => {
      const next = prev.filter((i) => i.variantId !== item.variantId);
      recordEvent({
        type: 'remove_from_cart',
        productId: item.productId,
        categoryId: item.categoryId,
        variantId: item.variantId,
        color: item.color,
        size: item.size,
        quantity: item.quantity,
        cartItems: syncCartSnapshot(next),
      });
      return next;
    });
  };

  const handleChangeCartVariant = (
    oldVariantId: string,
    nextVariant: ProductVariant,
    product: Product,
  ) => {
    if (!nextVariant.available || nextVariant.stock <= 0 || oldVariantId === nextVariant.id) return;
    const unitPrice = Math.max(0, product.discountedPrice + nextVariant.priceAdjustment);
    setCart((prev) => {
      const oldItem = prev.find((i) => i.variantId === oldVariantId);
      if (!oldItem) return prev;
      const existingTarget = prev.find((i) => i.variantId === nextVariant.id);
      let nextCart: ClientCartItem[];
      if (existingTarget) {
        nextCart = prev
          .filter((i) => i.variantId !== oldVariantId)
          .map((i) =>
            i.variantId === nextVariant.id
              ? {
                  ...i,
                  maxStock: nextVariant.stock,
                  unitPrice,
                  quantity: Math.min(nextVariant.stock, i.quantity + oldItem.quantity),
                }
              : i,
          );
      } else {
        nextCart = prev.map((i) =>
          i.variantId === oldVariantId
            ? {
                ...i,
                variantId: nextVariant.id,
                sku: nextVariant.sku,
                color: nextVariant.color,
                size: nextVariant.size,
                image: nextVariant.image || product.images[0] || i.image,
                unitPrice,
                maxStock: nextVariant.stock,
                quantity: Math.min(nextVariant.stock, Math.max(1, i.quantity)),
              }
            : i,
        );
      }
      recordEvent({
        type: nextVariant.color !== oldItem.color ? 'color_select' : 'size_select',
        productId: product.id,
        categoryId: product.categoryId,
        variantId: nextVariant.id,
        color: nextVariant.color,
        size: nextVariant.size,
        cartItems: syncCartSnapshot(nextCart),
      });
      return nextCart;
    });
  };

  const handleToggleWishlist = (product: Product, variant?: ProductVariant) => {
    const v = variant || product.variants[0];
    setWishlistIds((prev) => {
      const exists = prev.includes(product.id);
      const next = exists ? prev.filter((id) => id !== product.id) : [...prev, product.id];
      recordEvent({
        type: exists ? 'wishlist_remove' : 'wishlist_add',
        productId: product.id,
        categoryId: product.categoryId,
        variantId: v?.id,
        color: v?.color,
        size: v?.size,
      });
      if (customer) {
        apiFetch('/api/auth/wishlist', {
          method: 'PUT',
          auth: 'customer',
          body: JSON.stringify({ productIds: next }),
        }).catch(() => {});
      }
      if (firebaseUser) {
        syncFirebaseWishlist(firebaseUser, next).catch(() => {});
      }
      return next;
    });
  };

  const handleOrderComplete = (order: Order) => {
    setCart([]);
    if (firebaseUser) {
      syncOrderToFirestore(firebaseUser, order).catch(() => {});
    }
    loadStorefront();
  };

  const handleConsent = (choice: 'accepted' | 'essential') => {
    setCookieConsent(choice);
    try {
      window.localStorage.setItem('brv_consent', choice);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] flex items-center justify-center text-sm text-[#D4AF37]">
        Loading Brelvano...
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] flex flex-col items-center justify-center p-6 text-center">
        <p className="font-display text-lg text-white">Unable to connect to Brelvano store server.</p>
        <p className="text-xs text-neutral-400 mt-2">{loadError}</p>
        <button
          type="button"
          onClick={() => loadStorefront()}
          className="mt-4 px-5 py-2.5 bg-[#D4AF37] text-[#0B0B0B] text-xs font-semibold rounded-sm"
        >
          Retry
        </button>
      </div>
    );
  }

  // Dedicated Admin Workspace Route
  if (cleanPath.startsWith('/admin')) {
    return (
      <AdminPortal
        products={data.products}
        categories={data.categories}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onRefreshStorefront={loadStorefront}
        onNavigateStorefront={() => navigate('/')}
      />
    );
  }

  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0);

  let content: React.ReactNode = null;
  if (cleanPath === '/' || cleanPath === '') {
    content = (
      <HomePage
        categories={data.categories}
        products={data.products}
        reviews={data.reviews}
        campaigns={data.campaigns}
        settings={data.settings}
        wishlistIds={wishlistIds}
        recentlyViewedIds={recentlyViewedIds}
        onNavigate={navigate}
        onToggleWishlist={handleToggleWishlist}
        onQuickAdd={handleQuickAdd}
      />
    );
  } else if (cleanPath === '/shop' || cleanPath.startsWith('/category/')) {
    const slug = cleanPath.startsWith('/category/')
      ? cleanPath.replace('/category/', '').replace(/\/$/, '')
      : 'all';
    const q = searchParams.get('q') || '';
    const sub = searchParams.get('sub') || 'all';
    content = (
      <CatalogPage
        key={`${slug}:${sub}:${q}`}
        categories={data.categories}
        products={data.products}
        initialCategorySlug={slug}
        initialSubcategory={sub}
        initialSearchQuery={q}
        wishlistIds={wishlistIds}
        onNavigate={navigate}
        onToggleWishlist={handleToggleWishlist}
        onQuickAdd={handleQuickAdd}
        onAddToCart={handleAddToCart}
      />
    );
  } else if (cleanPath.startsWith('/product/')) {
    const slug = cleanPath.replace('/product/', '').replace(/\/$/, '');
    const product = data.products.find((p) => p.slug === slug || p.id === slug);
    if (product) {
      content = (
        <ProductDetailPage
          product={product}
          category={data.categories.find((c) => c.id === product.categoryId)}
          allProducts={data.products}
          categories={data.categories}
          reviews={data.reviews}
          settings={data.settings}
          isWishlisted={wishlistIds.includes(product.id)}
          wishlistIds={wishlistIds}
          onNavigate={navigate}
          onAddToCart={handleAddToCart}
          onToggleWishlist={handleToggleWishlist}
          onReviewSubmitted={(rev) =>
            setData((prev) => {
              if (!prev) return prev;
              const nextReviews = [rev, ...prev.reviews];
              const nextProducts = prev.products.map((p) => {
                if (p.id !== rev.productId) return p;
                const prodRevs = nextReviews.filter(
                  (r) => r.productId === p.id && r.status === 'Approved',
                );
                const avg =
                  prodRevs.length > 0
                    ? Math.round(
                        (prodRevs.reduce((s, r) => s + r.rating, 0) / prodRevs.length) * 10,
                      ) / 10
                    : 0;
                return { ...p, ratingCount: prodRevs.length, ratingAverage: avg };
              });
              return { ...prev, reviews: nextReviews, products: nextProducts };
            })
          }
          onProductViewed={(id) =>
            setRecentlyViewedIds((prev) => [id, ...prev.filter((x) => x !== id)].slice(0, 6))
          }
        />
      );
    } else {
      content = (
        <main className="max-w-3xl mx-auto px-4 py-20 text-center">
          <h1 className="font-display text-2xl font-semibold text-white">Product Not Found</h1>
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="mt-5 px-5 py-2.5 bg-[#D4AF37] text-[#0B0B0B] text-xs font-semibold rounded-sm"
          >
            Back to Catalog
          </button>
        </main>
      );
    }
  } else if (cleanPath === '/checkout') {
    content = (
      <CheckoutPage
        items={cart}
        settings={data.settings}
        integrations={data.integrations}
        customer={customer}
        firebaseUser={firebaseUser}
        onOrderComplete={handleOrderComplete}
        onNavigate={navigate}
      />
    );
  } else if (cleanPath === '/track-order') {
    content = (
      <TrackOrderPage
        initialOrderNumber={searchParams.get('order') || ''}
        settings={data.settings}
        onReviewSubmitted={(rev) =>
          setData((prev) => {
            if (!prev) return prev;
            const nextReviews = [rev, ...prev.reviews];
            const nextProducts = prev.products.map((p) => {
              if (p.id !== rev.productId) return p;
              const prodRevs = nextReviews.filter(
                (r) => r.productId === p.id && r.status === 'Approved',
              );
              const avg =
                prodRevs.length > 0
                  ? Math.round(
                      (prodRevs.reduce((s, r) => s + r.rating, 0) / prodRevs.length) * 10,
                    ) / 10
                  : 0;
              return { ...p, ratingCount: prodRevs.length, ratingAverage: avg };
            });
            return { ...prev, reviews: nextReviews, products: nextProducts };
          })
        }
      />
    );
  } else if (cleanPath === '/account') {
    content = (
      <AccountPage
        customer={customer}
        firebaseUser={firebaseUser}
        products={data.products}
        wishlistIds={wishlistIds}
        settings={data.settings}
        onAuthChange={(user) => {
          setCustomer(user);
          if (user) {
            setWishlistIds((prev) => Array.from(new Set([...prev, ...user.wishlistProductIds])));
          }
        }}
        onNavigate={navigate}
        onQuickAdd={handleQuickAdd}
        onToggleWishlist={handleToggleWishlist}
      />
    );
  } else if (cleanPath === '/contact') {
    content = <ContactPage settings={data.settings} onNavigate={navigate} />;
  } else {
    content = (
      <HomePage
        categories={data.categories}
        products={data.products}
        reviews={data.reviews}
        campaigns={data.campaigns}
        settings={data.settings}
        wishlistIds={wishlistIds}
        recentlyViewedIds={recentlyViewedIds}
        onNavigate={navigate}
        onToggleWishlist={handleToggleWishlist}
        onQuickAdd={handleQuickAdd}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col">
      <Navbar
        currentPath={cleanPath}
        cartCount={cartCount}
        wishlistCount={wishlistIds.length}
        customerName={customer?.name || firebaseUser?.displayName || undefined}
        theme={theme}
        products={data.products}
        categories={data.categories}
        onToggleTheme={handleToggleTheme}
        onNavigate={navigate}
        onOpenCart={() => setCartOpen(true)}
        onSearchSubmit={(q) => navigate(q ? `/shop?q=${encodeURIComponent(q)}` : '/shop')}
      />

      <AnnouncementBar
        announcement={
          data.activeAnnouncement !== undefined
            ? data.activeAnnouncement
            : resolveActiveAnnouncement(data.settings)
        }
      />

      <div className="flex-1">{content}</div>

      <Footer
        categories={data.categories}
        settings={data.settings}
        cookieConsent={cookieConsent}
        onConsentChange={handleConsent}
        onNavigate={navigate}
      />

      <CartDrawer
        open={cartOpen}
        items={cart}
        products={data.products}
        settings={data.settings}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onChangeVariant={handleChangeCartVariant}
        onRemoveItem={handleRemoveCartItem}
        onCheckout={() => {
          setCartOpen(false);
          navigate('/checkout');
        }}
      />

      <PromoPopupModal
        popup={data.activePopup || null}
        globalEnabled={data.popupGlobalEnabled !== false}
        currentPath={cleanPath}
        cartOpen={cartOpen}
        onNavigate={navigate}
      />
    </div>
  );
}
