import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  FolderTree,
  Globe2,
  Layers,
  LogOut,
  Megaphone,
  Menu,
  MinusCircle,
  Moon,
  Palette,
  Phone,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { ApiError, apiFetch, setAdminToken } from '../../lib/api';
import { hasPermission } from '../../shared/commerce';
import type { AdminRole, Category, Product, PublicAdminUser } from '../../shared/types';
import { BrandMark } from '../BrandMark';
import { AnnouncementManagerTab } from './AnnouncementManagerTab';
import { BehaviorAnalyticsTab } from './BehaviorAnalyticsTab';
import { CategoryManagementTab } from './CategoryManagementTab';
import { ComboManagementTab } from './ComboManagementTab';
import { ContactInfoTab } from './ContactInfoTab';
import { CustomersMarketingTab } from './CustomersMarketingTab';
import { InventoryLedgerTab } from './InventoryLedgerTab';
import { InventoryOverviewTab } from './InventoryOverviewTab';
import { OrdersInventoryTab } from './OrdersInventoryTab';
import { OverviewTab } from './OverviewTab';
import { PopupManagerTab } from './PopupManagerTab';
import { ProductsManagerTab } from './ProductsManagerTab';
import { ReportsSettingsTab } from './ReportsSettingsTab';
import { StockAdjustmentTab } from './StockAdjustmentTab';
import { TrafficAnalyticsTab } from './TrafficAnalyticsTab';
import { VariantAnalyticsTab } from './VariantAnalyticsTab';
import { WholesalePurchaseTab } from './WholesalePurchaseTab';

type AdminSection =
  | 'overview'
  | 'products'
  | 'combos'
  | 'orders'
  | 'categories'
  | 'wholesale'
  | 'inventoryOverview'
  | 'stockAdjustment'
  | 'inventoryLedger'
  | 'contact'
  | 'announcements'
  | 'popups'
  | 'customers'
  | 'settings'
  | 'traffic'
  | 'behavior'
  | 'variants'
  | 'inventory'
  | 'marketing'
  | 'reviews'
  | 'reports';

interface AdminPortalProps {
  products: Product[];
  categories: Category[];
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onRefreshStorefront: () => Promise<void>;
  onNavigateStorefront: () => void;
}

export function AdminPortal({
  products,
  categories,
  theme,
  onToggleTheme,
  onRefreshStorefront,
  onNavigateStorefront,
}: AdminPortalProps) {
  const [admin, setAdmin] = useState<PublicAdminUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    needsSetup: boolean;
    envPasscodeSet: boolean;
    defaultEmail: string;
  }>({ loaded: false, needsSetup: false, envPasscodeSet: false, defaultEmail: '' });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [section, setSection] = useState<AdminSection>(() => {
    try {
      const saved = window.sessionStorage.getItem('brv_admin_section');
      if (saved) return saved as AdminSection;
    } catch {
      // ignore storage access issues
    }
    return 'overview';
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [adminProducts, setAdminProducts] = useState<Product[]>(products);
  const [adminCategories, setAdminCategories] = useState<Category[]>(categories);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('brv_admin_section', section);
    } catch {
      // ignore
    }
  }, [section]);

  const refreshAdminCatalog = async () => {
    try {
      const data = await apiFetch<{ products: Product[]; categories: Category[] }>(
        '/api/admin/catalog',
        { auth: 'admin' },
      );
      setAdminProducts(data.products);
      setAdminCategories(data.categories);
    } catch {
      setAdminProducts(products);
      setAdminCategories(categories);
    }
  };

  useEffect(() => {
    if (admin && hasPermission(admin.role, 'analytics:read')) {
      refreshAdminCatalog();
    } else {
      setAdminProducts(products);
      setAdminCategories(categories);
    }
  }, [admin, products, categories]);

  const handleRefreshAll = async () => {
    await Promise.all([
      onRefreshStorefront(),
      admin ? refreshAdminCatalog() : Promise.resolve(),
    ]);
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ needsSetup: boolean; envPasscodeSet: boolean; defaultEmail: string }>(
      '/api/admin/auth/status',
    )
      .then((res) => {
        if (cancelled) return;
        setAuthStatus({ loaded: true, ...res });
        if (res.defaultEmail) setEmail(res.defaultEmail);
      })
      .catch(() => {
        if (!cancelled) setAuthStatus((prev) => ({ ...prev, loaded: true }));
      });

    apiFetch<{ admin: PublicAdminUser }>('/api/admin/auth/me', { auth: 'admin' })
      .then((res) => {
        if (!cancelled) setAdmin(res.admin);
      })
      .catch((err) => {
        if (!cancelled && err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setAdminToken(null);
        }
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (authStatus.needsSetup && password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const endpoint = authStatus.needsSetup ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const res = await apiFetch<{ token: string; admin: PublicAdminUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAdminToken(res.token);
      setAdmin(res.admin);
      setPassword('');
      setConfirmPassword('');
      setAuthStatus((prev) => ({ ...prev, needsSetup: false }));
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/admin/auth/logout', { method: 'POST', auth: 'admin' }).catch(() => {});
    setAdminToken(null);
    setAdmin(null);
  };

  if (authChecking) {
    return (
      <div className="min-h-[100dvh] bg-[#0B0B0B] flex items-center justify-center text-sm text-[#D4AF37]">
        Verifying admin session...
      </div>
    );
  }

  // First-Run Claim or Admin Sign-In Gate
  if (!admin) {
    return (
      <div className="min-h-[100dvh] bg-[#0B0B0B] flex flex-col items-center justify-center px-4 py-12 relative">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to White mode' : 'Switch to Dark mode'}
          className="absolute top-4 right-4 inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#141414] border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 rounded-sm"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Moon className="w-3.5 h-3.5 text-[#D4AF37]" />}
          <span>{theme === 'dark' ? 'White Mode' : 'Dark Mode'}</span>
        </button>
        <div className="w-full max-w-md bg-[#141414] border border-white/10 p-8 rounded-sm space-y-6">
          <div className="flex flex-col items-center text-center">
            <BrandMark size="md" showWordmark showTagline />
            <h1 className="font-display text-xl font-semibold text-white mt-5">
              {authStatus.needsSetup ? 'Initialize Super Admin Access' : 'Admin Console Sign In'}
            </h1>
            <p className="text-xs text-neutral-400 mt-1.5">
              {authStatus.needsSetup
                ? 'Choose your Super Admin password to lock and activate the Brelvano Admin Console.'
                : authStatus.envPasscodeSet
                  ? 'Sign in with your admin email and configured passcode.'
                  : 'Sign in with your Brelvano admin account credentials.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label htmlFor="adm-email" className="block text-xs text-neutral-400 mb-1.5">
                Admin Email
              </label>
              <input
                id="adm-email"
                type="email"
                required
                placeholder="admin@brelvano.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
              />
            </div>

            <div>
              <label htmlFor="adm-pass" className="block text-xs text-neutral-400 mb-1.5">
                {authStatus.needsSetup ? 'Create Password (min 8 characters)' : 'Password'}
              </label>
              <input
                id="adm-pass"
                type="password"
                required
                minLength={authStatus.needsSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
              />
            </div>

            {authStatus.needsSetup && (
              <div>
                <label htmlFor="adm-pass-confirm" className="block text-xs text-neutral-400 mb-1.5">
                  Confirm Password
                </label>
                <input
                  id="adm-pass-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-[#0B0B0B] border border-white/15 focus:border-[#D4AF37] px-3.5 py-2.5 text-sm text-white rounded-sm"
                />
              </div>
            )}

            {authError && <p className="text-xs text-red-400">{authError}</p>}

            <button
              type="submit"
              disabled={authSubmitting || !authStatus.loaded}
              className="w-full py-3 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm transition-colors disabled:opacity-50"
            >
              {authSubmitting
                ? 'Verifying...'
                : authStatus.needsSetup
                  ? 'Claim Super Admin & Enter Dashboard'
                  : 'Sign In to Dashboard'}
            </button>
          </form>

          <button
            type="button"
            onClick={onNavigateStorefront}
            className="w-full inline-flex items-center justify-center gap-2 text-xs text-neutral-400 hover:text-[#D4AF37] pt-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Brelvano Storefront</span>
          </button>
        </div>
      </div>
    );
  }

  const isSectionAllowed = (role: AdminRole, id: AdminSection): boolean => {
    switch (id) {
      case 'overview':
      case 'traffic':
      case 'behavior':
      case 'variants':
      case 'inventoryOverview':
      case 'inventoryLedger':
        return hasPermission(role, 'analytics:read');
      case 'products':
        return hasPermission(role, 'products:write');
      case 'combos':
        return hasPermission(role, 'combos:write');
      case 'categories':
        return hasPermission(role, 'categories:write');
      case 'orders':
        return hasPermission(role, 'orders:read');
      case 'wholesale':
        return hasPermission(role, 'wholesalers:read');
      case 'stockAdjustment':
      case 'inventory':
        return hasPermission(role, 'inventory:write');
      case 'customers':
        return hasPermission(role, 'customers:read');
      case 'announcements':
      case 'popups':
      case 'marketing':
        return hasPermission(role, 'marketing:write');
      case 'reviews':
        return hasPermission(role, 'reviews:read');
      case 'reports':
        return hasPermission(role, 'reports:export');
      case 'contact':
      case 'settings':
        return hasPermission(role, 'settings:write') || hasPermission(role, 'team:write');
    }
  };

  const allNavItems: Array<{ id: AdminSection; label: string; icon: typeof BarChart3 }> = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'products', label: 'Product Management', icon: ShoppingBag },
    { id: 'combos', label: 'Combo & Bundle Management', icon: Layers },
    { id: 'orders', label: 'Order Management', icon: Boxes },
    { id: 'wholesale', label: 'Wholesale & Purchases', icon: Building2 },
    { id: 'inventoryOverview', label: 'Inventory Overview', icon: Warehouse },
    { id: 'stockAdjustment', label: 'Stock Adjustment', icon: MinusCircle },
    { id: 'inventoryLedger', label: 'Inventory Transaction History', icon: ClipboardList },
    { id: 'categories', label: 'Category Management', icon: FolderTree },
    { id: 'contact', label: 'Contact Information', icon: Phone },
    { id: 'announcements', label: 'Announcement Bar Management', icon: Megaphone },
    { id: 'popups', label: 'Popup Management', icon: Sparkles },
    { id: 'customers', label: 'Customer Management', icon: Users },
    { id: 'settings', label: 'Website Settings', icon: Settings },
    { id: 'traffic', label: 'Traffic Sources', icon: Globe2 },
    { id: 'behavior', label: 'Customer Behavior', icon: Activity },
    { id: 'variants', label: 'Color & Size Analytics', icon: Palette },
    { id: 'inventory', label: 'Quick Stock Adjust', icon: Boxes },
    { id: 'marketing', label: 'Marketing & Coupons', icon: Megaphone },
    { id: 'reviews', label: 'Reviews', icon: Activity },
    { id: 'reports', label: 'Reports & Export', icon: FileSpreadsheet },
  ];

  const navItems = allNavItems.filter((item) => isSectionAllowed(admin.role, item.id));
  const resolvedSection: AdminSection = navItems.some((n) => n.id === section)
    ? section
    : navItems[0]?.id || 'orders';

  const activeLabel = navItems.find((n) => n.id === resolvedSection)?.label || 'Admin';

  const renderSidebarContent = (navLabel: string) => (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b border-white/10">
        <BrandMark size="sm" showWordmark />
        <p className="text-[11px] text-[#C5A059] mt-2">Commerce Intelligence Suite</p>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label={navLabel}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = resolvedSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-sm transition-colors text-left ${
                active
                  ? 'bg-[#D4AF37] text-[#0B0B0B] font-semibold'
                  : 'text-neutral-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-2 text-xs">
        <p className="text-white font-medium truncate">{admin.name}</p>
        <p className="text-neutral-500 truncate">
          {admin.role} · {admin.email}
        </p>
        <div className="pt-2 flex gap-2">
          <button
            type="button"
            onClick={onNavigateStorefront}
            className="flex-1 py-2 border border-white/15 hover:border-[#D4AF37] text-neutral-300 hover:text-white rounded-sm"
          >
            Storefront
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out of admin"
            className="px-3 py-2 border border-white/15 hover:border-red-400 text-neutral-300 hover:text-red-400 rounded-sm"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] bg-[#0B0B0B] text-white flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#111111] border-r border-white/10 sticky top-0 h-[100dvh]">
        {renderSidebarContent('Admin navigation')}
      </aside>

      {/* Mobile & iPad Portrait Sidebar */}
      {sidebarOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile admin menu"
          className="fixed inset-0 z-50 bg-black/80 flex lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSidebarOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] bg-[#111111] border-r border-white/10 h-full relative pb-[env(safe-area-inset-bottom)]">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
              className="absolute top-3 right-3 w-10 h-10 flex items-center justify-center text-neutral-400 hover:text-white rounded-sm"
            >
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent('Mobile admin navigation')}
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-3 sm:px-6 border-b border-white/10 bg-[#0B0B0B]/95 sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden w-10 h-10 flex items-center justify-center text-neutral-300 hover:text-white rounded-sm shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-xs text-neutral-400 truncate">
              <span className="hidden sm:inline">Brelvano Admin <span className="mx-1.5">/</span></span>
              <span className="text-white font-medium">{activeLabel}</span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to White mode' : 'Switch to Dark mode'}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 h-9 border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 hover:text-[#D4AF37] rounded-sm whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{theme === 'dark' ? 'White' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={onNavigateStorefront}
              className="px-2.5 sm:px-3.5 h-9 border border-white/15 hover:border-[#D4AF37] text-xs text-neutral-200 hover:text-[#D4AF37] rounded-sm whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Store</span>
              <span className="hidden sm:inline">View Storefront</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {resolvedSection === 'overview' && <OverviewTab />}
          {resolvedSection === 'traffic' && <TrafficAnalyticsTab />}
          {resolvedSection === 'behavior' && <BehaviorAnalyticsTab categories={categories} />}
          {resolvedSection === 'variants' && <VariantAnalyticsTab />}
          {resolvedSection === 'products' && (
            <ProductsManagerTab
              products={adminProducts}
              categories={adminCategories}
              onRefreshStorefront={handleRefreshAll}
              hideCategoriesTab
            />
          )}
          {resolvedSection === 'combos' && (
            <ComboManagementTab
              products={adminProducts}
              adminRole={admin.role}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
          {resolvedSection === 'categories' && (
            <CategoryManagementTab
              categories={adminCategories}
              products={adminProducts}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
          {resolvedSection === 'wholesale' && (
            <WholesalePurchaseTab
              products={adminProducts}
              adminRole={admin.role}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
          {resolvedSection === 'inventoryOverview' && (
            <InventoryOverviewTab
              products={adminProducts}
              adminRole={admin.role}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
          {resolvedSection === 'stockAdjustment' && (
            <StockAdjustmentTab
              products={adminProducts}
              adminRole={admin.role}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
          {resolvedSection === 'inventoryLedger' && (
            <InventoryLedgerTab products={adminProducts} />
          )}
          {resolvedSection === 'contact' && (
            <ContactInfoTab onRefreshStorefront={handleRefreshAll} />
          )}
          {resolvedSection === 'announcements' && (
            <AnnouncementManagerTab onRefreshStorefront={handleRefreshAll} />
          )}
          {resolvedSection === 'popups' && (
            <PopupManagerTab onRefreshStorefront={handleRefreshAll} />
          )}
          {(resolvedSection === 'orders' || resolvedSection === 'inventory') && (
            <OrdersInventoryTab
              initialSection={resolvedSection}
              adminRole={admin.role}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
          {(resolvedSection === 'customers' ||
            resolvedSection === 'marketing' ||
            resolvedSection === 'reviews') && (
            <CustomersMarketingTab
              initialSection={resolvedSection}
              adminRole={admin.role}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
          {(resolvedSection === 'reports' || resolvedSection === 'settings') && (
            <ReportsSettingsTab
              initialSection={resolvedSection}
              onRefreshStorefront={handleRefreshAll}
            />
          )}
        </main>
      </div>
    </div>
  );
}
