/**
 * Brelvano Database Bootstrap & Development-Only Local Store Adapter (`server/db.ts`)
 *
 * ARCHITECTURE:
 * - ZERO snapshot-based MongoDB synchronization (NO `deleteMany({}) + insertMany(...)` ever!).
 * - When `MONGODB_URI` is configured, Mongoose connects directly via `mongoLifecycle`, and all
 *   reads/writes go through dedicated per-document repositories in `server/repositories/`.
 * - In `NODE_ENV=production`, local file storage fallback is strictly disabled.
 * - In development/testing (when `MONGODB_URI` is unset and `ALLOW_LOCAL_DEV_STORAGE` is true),
 *   a local persistent JSON file (`data/brelvano-store.json`) backs the repository layer.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getConfigStatusSummary, getServerConfig } from '../config/env';
import type { DatabaseDocument, IntegrationStatus } from '../src/shared/types';
import { WOMENS_CATEGORY_ID, WOMENS_SUBCATEGORIES, buildDefaultAnnouncement } from '../src/shared/commerce';
import type { AddressDocument, PaymentRecord, SubcategoryRecord, WishlistRecord } from './types';
import {
  AdminUserModel,
  AnalyticsEventModel,
  AuditLogModel,
  CampaignModel,
  CartModel,
  CategoryModel,
  ComboModel,
  CouponModel,
  DeviceTokenModel,
  InventoryTransactionModel,
  LoginHistoryModel,
  MobileApiKeyModel,
  NewsletterSubscriberModel,
  NotificationModel,
  OrderModel,
  OrderStatusHistoryModel,
  PopupCampaignModel,
  ProductModel,
  PurchaseLotModel,
  PurchaseModel,
  ReviewModel,
  StoreSettingsModel,
  SubcategoryModel,
  SupplierPaymentModel,
  SystemMetaModel,
  TrafficEventModel,
  UserModel,
  WholesalerModel,
} from './models';
import { mongoLifecycle } from './services/mongoLifecycle';
import { buildInitialSeed } from './seed';
import { slugifyText } from './utils';

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  email: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface MediaAssetRecord {
  id: string;
  publicId?: string;
  url: string;
  secureUrl: string;
  mime: string;
  bytes: number;
  width?: number;
  height?: number;
  format?: string;
  folder?: string;
  storageProvider: 'cloudinary' | 'local';
  uploadedBy: string;
  createdAt: string;
}

export interface ExtendedDevStoreDocument extends DatabaseDocument {
  payments: PaymentRecord[];
  subcategories: SubcategoryRecord[];
  wishlists: WishlistRecord[];
  addresses: AddressDocument[];
  passwordResetTokens: PasswordResetTokenRecord[];
  mediaAssets: MediaAssetRecord[];
}

function buildSubcategoriesFromCategories(categories: DatabaseDocument['categories']): SubcategoryRecord[] {
  const records: SubcategoryRecord[] = [];
  for (const cat of categories) {
    (cat.subcategories || []).forEach((name, idx) => {
      const slug = slugifyText(name) || `sub-${idx + 1}`;
      records.push({
        id: `subcat-${cat.id}-${slug}`,
        categoryId: cat.id,
        name,
        slug,
        status: 'Active',
        displayOrder: idx + 1,
      });
    });
  }
  return records;
}

function createExtendedSeed(): ExtendedDevStoreDocument {
  const base = buildInitialSeed();
  return {
    ...base,
    combos: base.combos || [],
    orderStatusHistory: base.orderStatusHistory || [],
    wholesalers: base.wholesalers || [],
    purchases: base.purchases || [],
    supplierPayments: base.supplierPayments || [],
    purchaseLots: base.purchaseLots || [],
    payments: [],
    passwordResetTokens: [],
    mediaAssets: [],
    subcategories: buildSubcategoriesFromCategories(base.categories),
    wishlists: base.users.map((u) => ({
      userId: u.id,
      productIds: [...(u.wishlistProductIds || [])],
      updatedAt: u.createdAt,
    })),
    addresses: base.users.flatMap((u) =>
      (u.addresses || []).map((addr, idx) => ({
        id: `addr-${u.id}-${idx + 1}`,
        userId: u.id,
        label: idx === 0 ? 'Primary' : `Address ${idx + 1}`,
        isDefault: idx === 0,
        ...addr,
        createdAt: u.createdAt,
        updatedAt: u.createdAt,
      })),
    ),
  };
}

export class BrelvanoStore {
  private doc: ExtendedDevStoreDocument;
  private saveTimer: NodeJS.Timeout | null = null;
  private initPromise: Promise<void> | null = null;
  private mongoInitPromise: Promise<void> | null = null;
  private devStorageLoaded = false;
  private disableFileWritesForTests = false;
  private inMemoryTestMode = false;

  constructor() {
    this.doc = createExtendedSeed();
  }

  private getDataPaths() {
    const isVercel = getServerConfig().app.isVercel;
    const dataDir = isVercel ? path.resolve('/tmp', 'brelvano-data') : path.resolve(process.cwd(), 'data');
    return {
      dataDir,
      storeFile: path.join(dataDir, 'brelvano-store.json'),
    };
  }

  async ensureInitialized(): Promise<void> {
    if (this.inMemoryTestMode) {
      return;
    }

    const cfg = getServerConfig();
    const uri = cfg.database.mongodbUri;
    const g = globalThis as typeof globalThis & { __brelvanoSeedVerified?: boolean };

    if (uri) {
      // Fast path on warm Vercel invocations when already connected and initialized
      if (mongoLifecycle.isConnected && g.__brelvanoSeedVerified) {
        return;
      }

      if (!this.mongoInitPromise) {
        this.mongoInitPromise = (async () => {
          const connected = mongoLifecycle.isConnected
            ? true
            : await mongoLifecycle.connect();

          if (!connected) {
            // Never silently fall back to local JSON and NEVER latch failure forever:
            // next request will retry cleanly instead of permanently locking the container in 503.
            return;
          }

          await mongoLifecycle.ensureModelIndexes();
          await this.seedMongoIfEmpty();
        })().finally(() => {
          // Always clear in-flight promise so dropped idle sockets or transient errors auto-recover on the next request
          this.mongoInitPromise = null;
        });
      }

      return this.mongoInitPromise;
    }

    if (!this.initPromise) {
      this.initPromise = this.init().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  async init(): Promise<void> {
    const cfg = getServerConfig();
    const uri = cfg.database.mongodbUri;

    if (uri) {
      await this.ensureInitialized();
      return;
    }

    if (cfg.app.isProduction || !cfg.database.allowLocalDevStorage) {
      // Production never uses local file storage
      return;
    }

    this.loadFromLocalFile();
  }

  /**
   * One-time safe initial seed for a brand-new empty MongoDB Atlas database.
   * Never drops collections and never overwrites existing production records.
   */
  private async seedMongoIfEmpty(): Promise<void> {
    const g = globalThis as typeof globalThis & { __brelvanoSeedVerified?: boolean };
    if (g.__brelvanoSeedVerified) return;

    const existingSettings = await StoreSettingsModel.findOne({ _key: 'singleton' }).select('_id').lean();
    if (existingSettings) {
      g.__brelvanoSeedVerified = true;
      return;
    }

    const [existingCat, existingProd] = await Promise.all([
      CategoryModel.findOne({}, { _id: 1 }).lean(),
      ProductModel.findOne({}, { _id: 1 }).lean(),
    ]);
    if (existingCat || existingProd) {
      g.__brelvanoSeedVerified = true;
      return;
    }

    await mongoLifecycle.ensureModelIndexes();

    const seed = createExtendedSeed();
    const safeInsert = async (
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      model: { insertMany: (docs: any[], opts?: any) => Promise<unknown> },
      docs: unknown[],
    ) => {
      if (!docs.length) return;
      await model.insertMany(docs, { ordered: false }).catch(() => {
        // Ignore duplicate key races on concurrent cold starts
      });
    };

    await Promise.all([
      safeInsert(CategoryModel, seed.categories),
      safeInsert(SubcategoryModel, seed.subcategories),
      safeInsert(ProductModel, seed.products),
      safeInsert(ComboModel, seed.combos || []),
      safeInsert(UserModel, seed.users),
      safeInsert(AdminUserModel, seed.adminUsers),
      safeInsert(OrderModel, seed.orders),
      safeInsert(OrderStatusHistoryModel, seed.orderStatusHistory || []),
      safeInsert(ReviewModel, seed.reviews),
      safeInsert(InventoryTransactionModel, seed.inventoryAdjustments),
      safeInsert(WholesalerModel, seed.wholesalers || []),
      safeInsert(PurchaseModel, seed.purchases || []),
      safeInsert(SupplierPaymentModel, seed.supplierPayments || []),
      safeInsert(PurchaseLotModel, seed.purchaseLots || []),
      safeInsert(CouponModel, seed.coupons),
      safeInsert(TrafficEventModel, seed.trafficEvents),
      safeInsert(AnalyticsEventModel, seed.analyticsEvents),
      safeInsert(CampaignModel, seed.campaigns),
      safeInsert(PopupCampaignModel, seed.popups || []),
      safeInsert(NotificationModel, seed.notifications),
      safeInsert(NewsletterSubscriberModel, seed.newsletterSubscribers),
      safeInsert(AuditLogModel, seed.adminActivityLogs),
      safeInsert(LoginHistoryModel, seed.loginHistory),
      safeInsert(CartModel, seed.carts),
      safeInsert(MobileApiKeyModel, seed.mobileApiKeys),
      safeInsert(DeviceTokenModel, seed.mobileDevices),
      StoreSettingsModel.updateOne(
        { _key: 'singleton' },
        { $setOnInsert: { _key: 'singleton', data: seed.settings } },
        { upsert: true },
      ),
      SystemMetaModel.updateOne(
        { _key: 'singleton' },
        { $setOnInsert: { _key: 'singleton', ...seed.meta } },
        { upsert: true },
      ),
    ]);
    g.__brelvanoSeedVerified = true;
  }

  async disconnect(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      if (this.devStorageLoaded && !getServerConfig().app.isProduction) {
        try {
          this.writeLocalFileSync();
        } catch {
          // ignore on shutdown
        }
      }
    }
    await mongoLifecycle.disconnect();
  }

  private migrateStoreSchema(): void {
    let changed = false;

    for (const cat of this.doc.categories) {
      if (!cat.status) {
        cat.status = 'Active';
        changed = true;
      }
      if (cat.id === WOMENS_CATEGORY_ID) {
        if (cat.name === "Women's Fashion") {
          cat.name = "Women's";
          changed = true;
        }
        if (!cat.bannerImage && cat.image) {
          cat.bannerImage = cat.image;
          changed = true;
        }
        const existingLower = new Set(cat.subcategories.map((s) => s.toLowerCase()));
        const missing = WOMENS_SUBCATEGORIES.filter((sub) => !existingLower.has(sub.toLowerCase()));
        if (missing.length > 0) {
          const customExtras = cat.subcategories.filter(
            (s) =>
              !['Blazers & Coats', 'Knitwear', 'Evening Edit', 'Essentials'].includes(s) &&
              !WOMENS_SUBCATEGORIES.some((w) => w.toLowerCase() === s.toLowerCase()),
          );
          cat.subcategories = [...WOMENS_SUBCATEGORIES, ...customExtras];
          changed = true;
        }
      }
    }

    for (const prod of this.doc.products) {
      if (!prod.brand) {
        prod.brand = 'Brelvano';
        changed = true;
      }
      if (!prod.status) {
        prod.status = 'Active';
        changed = true;
      }
      if (prod.sizeSelectionEnabled === undefined) {
        prod.sizeSelectionEnabled = true;
        changed = true;
      }
      if (prod.id === 'prod-blazer-01' && prod.subcategory === 'Blazers & Coats') {
        prod.subcategory = "Women's Clothing";
        changed = true;
      }
    }

    if (!Array.isArray(this.doc.combos)) {
      this.doc.combos = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.orderStatusHistory)) {
      this.doc.orderStatusHistory = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.wholesalers)) {
      this.doc.wholesalers = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.purchases)) {
      this.doc.purchases = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.supplierPayments)) {
      this.doc.supplierPayments = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.purchaseLots)) {
      this.doc.purchaseLots = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.mobileApiKeys)) {
      this.doc.mobileApiKeys = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.mobileDevices)) {
      this.doc.mobileDevices = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.payments)) {
      this.doc.payments = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.passwordResetTokens)) {
      this.doc.passwordResetTokens = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.mediaAssets)) {
      this.doc.mediaAssets = [];
      changed = true;
    }
    if (!Array.isArray(this.doc.subcategories) || this.doc.subcategories.length === 0) {
      this.doc.subcategories = buildSubcategoriesFromCategories(this.doc.categories);
      changed = true;
    }
    if (!Array.isArray(this.doc.wishlists)) {
      this.doc.wishlists = this.doc.users.map((u) => ({
        userId: u.id,
        productIds: [...(u.wishlistProductIds || [])],
        updatedAt: u.createdAt,
      }));
      changed = true;
    }
    if (!Array.isArray(this.doc.addresses)) {
      this.doc.addresses = this.doc.users.flatMap((u) =>
        (u.addresses || []).map((addr, idx) => ({
          id: `addr-${crypto.randomUUID().slice(0, 8)}`,
          userId: u.id,
          label: idx === 0 ? 'Primary' : `Address ${idx + 1}`,
          isDefault: idx === 0,
          ...addr,
          createdAt: u.createdAt,
          updatedAt: u.createdAt,
        })),
      );
      changed = true;
    }
    if (!this.doc.settings.mobileApp) {
      this.doc.settings.mobileApp = {
        enabled: true,
        requireApiKey: false,
        androidPackageName: 'com.brelvano.app',
        androidSha256Fingerprint: '',
        iosBundleId: 'com.brelvano.app',
        iosTeamId: '',
        deepLinkScheme: 'brelvano',
        androidStoreUrl: '',
        iosStoreUrl: '',
        minSupportedVersion: '1.0.0',
        latestVersion: '1.0.0',
        forceUpdate: false,
        maintenanceMode: false,
        maintenanceMessage: '',
      };
      changed = true;
    }
    if (!Array.isArray(this.doc.popups)) {
      this.doc.popups = [];
      changed = true;
    }
    if (this.doc.settings.popupGlobalEnabled === undefined) {
      this.doc.settings.popupGlobalEnabled = true;
      changed = true;
    }
    if (!this.doc.settings.announcementConfig) {
      this.doc.settings.announcementConfig = buildDefaultAnnouncement(this.doc.settings);
      changed = true;
    }
    if (!this.doc.settings.contact) {
      this.doc.settings.contact = {
        businessName: this.doc.settings.brandName || 'Brelvano',
        phone: this.doc.settings.storePhone || '',
        whatsappNumber: this.doc.settings.storePhone || '',
        email: this.doc.settings.storeEmail || '',
        address: this.doc.settings.storeAddress || '',
        facebookUrl: 'https://facebook.com/brelvano',
        instagramUrl: 'https://instagram.com/brelvano',
        tiktokUrl: '',
        youtubeUrl: '',
        otherSocialLinks: [],
        customerSupportInfo: 'Dedicated client concierge for sizing, courier dispatch updates, and priority gift packaging.',
        openingHours: this.doc.settings.storeHours || 'Always open',
      };
      changed = true;
    }

    if (changed) {
      this.persistDevStore();
    }
  }

  private loadFromLocalFile(): void {
    const { storeFile } = this.getDataPaths();
    try {
      if (fs.existsSync(storeFile)) {
        const raw = fs.readFileSync(storeFile, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<ExtendedDevStoreDocument>;
        const seed = createExtendedSeed();
        this.doc = {
          ...seed,
          ...parsed,
          settings: { ...seed.settings, ...(parsed.settings || {}) },
          meta: { ...seed.meta, ...(parsed.meta || {}) },
        };
        this.devStorageLoaded = true;
        this.migrateStoreSchema();
        return;
      }
    } catch (err) {
      console.warn('[Brelvano Dev Store] Re-initializing local dev store:', (err as Error).message);
    }
    this.doc = createExtendedSeed();
    this.devStorageLoaded = true;
    this.migrateStoreSchema();
    this.writeLocalFileSync();
  }

  private writeLocalFileSync(): void {
    const cfg = getServerConfig();
    if (this.disableFileWritesForTests || cfg.app.isProduction || !cfg.database.allowLocalDevStorage) {
      return;
    }
    const { dataDir, storeFile } = this.getDataPaths();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
    const tmp = `${storeFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.doc, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, storeFile);
  }

  /**
   * Accessor for development/testing local store ONLY (used exclusively by repository dev-adapters).
   */
  get devState(): ExtendedDevStoreDocument {
    if (!this.devStorageLoaded && !mongoLifecycle.isConnected) {
      const cfg = getServerConfig();
      if (!cfg.app.isProduction && cfg.database.allowLocalDevStorage && !cfg.database.mongodbUri) {
        this.loadFromLocalFile();
      }
    }
    return this.doc;
  }

  /**
   * Backward-compatible alias for dev-mode state access.
   */
  get state(): ExtendedDevStoreDocument {
    return this.devState;
  }

  /**
   * Persists changes to the development-only local file store.
   * NEVER writes to MongoDB (MongoDB writes are strictly per-document in `server/repositories/`).
   */
  persistDevStore(): void {
    const cfg = getServerConfig();
    if (
      this.disableFileWritesForTests ||
      cfg.app.isProduction ||
      !cfg.database.allowLocalDevStorage ||
      mongoLifecycle.isConnected
    ) {
      return;
    }
    if (cfg.app.isVercel) {
      try {
        this.writeLocalFileSync();
      } catch (err) {
        console.error('[Brelvano Dev Store] Save error:', (err as Error).message);
      }
      return;
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        this.writeLocalFileSync();
      } catch (err) {
        console.error('[Brelvano Dev Store] Save error:', (err as Error).message);
      }
    }, 50);
  }

  /**
   * Backward-compatible alias that delegates strictly to dev-store persistence (never MongoDB snapshots).
   */
  persist(): void {
    this.persistDevStore();
  }

  /**
   * Resets in-memory dev store for isolated unit tests without writing over real data on disk.
   */
  resetInMemoryForTests(customSeed?: ExtendedDevStoreDocument): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.disableFileWritesForTests = true;
    this.inMemoryTestMode = true;
    this.doc = customSeed ? structuredClone(customSeed) : createExtendedSeed();
    this.devStorageLoaded = true;
    this.initPromise = Promise.resolve();
    this.mongoInitPromise = null;
  }

  /**
   * Clears initialization locks so tests can exercise real `ensureInitialized()` recovery paths.
   */
  resetConnectionStateForTests(): void {
    this.inMemoryTestMode = false;
    this.initPromise = null;
    this.mongoInitPromise = null;
    const g = globalThis as typeof globalThis & { __brelvanoSeedVerified?: boolean };
    delete g.__brelvanoSeedVerified;
  }

  getIntegrationStatus(): IntegrationStatus {
    const s = this.doc.settings.analyticsConfig;
    const envStatus = getConfigStatusSummary();
    return {
      databaseEngine: mongoLifecycle.isConnected ? 'mongodb' : 'local-file',
      authProvider: 'mongodb',
      cloudinaryConfigured: envStatus.cloudinaryConfigured,
      cloudinaryCloudName: envStatus.cloudinaryCloudName,
      sessionSecretConfigured: envStatus.sessionSecretConfigured,
      mongodbConfigured: envStatus.mongodbConfigured,
      mongodbConnected: mongoLifecycle.isConnected,
      bkashConfigured: envStatus.bkashConfigured,
      nagadConfigured: envStatus.nagadConfigured,
      resendConfigured: envStatus.resendConfigured,
      resendFromEmail:
        envStatus.resendFromEmail || `${this.doc.settings.brandName} <onboarding@resend.dev>`,
      smsConfigured: envStatus.smsConfigured,
      ga4Configured: Boolean(s.ga4MeasurementId || envStatus.ga4Configured),
      metaPixelConfigured: Boolean(s.metaPixelId || envStatus.metaPixelConfigured),
      tiktokPixelConfigured: Boolean(s.tiktokPixelId || envStatus.tiktokPixelConfigured),
      adminEnvPasscodeSet: envStatus.adminEnvPasscodeSet,
      adminEnvCredentialsSet: envStatus.adminEnvCredentialsSet,
      mobileApiEnabled: this.doc.settings.mobileApp?.enabled !== false,
      mobileApiKeysCount: (this.doc.mobileApiKeys || []).filter((k) => k.active).length,
      mobileDevicesCount: (this.doc.mobileDevices || []).length,
      mobileAllowedOriginsConfigured: envStatus.mobileAllowedOriginsConfigured,
    };
  }
}

export const db = new BrelvanoStore();
