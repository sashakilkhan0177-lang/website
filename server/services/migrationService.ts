/**
 * Safe, Idempotent Data Migration Service (`server/services/migrationService.ts`)
 *
 * Phase 7 Requirements:
 * 1. Inspects existing local storage (`data/brelvano-store.json`) and generates a Migration Inventory.
 * 2. Prevents duplicate imports using `$setOnInsert` upserts keyed on business `id` / `_key`.
 * 3. Never overwrites existing production records automatically.
 * 4. Validates post-migration document counts against source inventory.
 * 5. Creates a timestamped pre-migration backup snapshot & provides explicit rollback steps.
 */

import fs from 'fs';
import path from 'path';
import type { DatabaseDocument } from '../../src/shared/types';
import {
  AdminUserModel,
  AnalyticsEventModel,
  AuditLogModel,
  CampaignModel,
  CartModel,
  CategoryModel,
  CouponModel,
  DeviceTokenModel,
  InventoryTransactionModel,
  LoginHistoryModel,
  MobileApiKeyModel,
  NewsletterSubscriberModel,
  NotificationModel,
  OrderModel,
  ProductModel,
  ReviewModel,
  StoreSettingsModel,
  SubcategoryModel,
  SystemMetaModel,
  TrafficEventModel,
  UserModel,
  WishlistModel,
} from '../models';
import { slugifyText } from '../utils';
import { mongoLifecycle } from './mongoLifecycle';

export interface MigrationInventory {
  sourceFile: string;
  sourceExists: boolean;
  inspectedAt: string;
  counts: {
    categories: number;
    subcategories: number;
    products: number;
    totalVariants: number;
    users: number;
    adminUsers: number;
    orders: number;
    reviews: number;
    inventoryTransactions: number;
    coupons: number;
    campaigns: number;
    notifications: number;
    auditLogs: number;
    carts: number;
    deviceTokens: number;
    mobileApiKeys: number;
    newsletterSubscribers: number;
    trafficEvents: number;
    analyticsEvents: number;
    loginHistory: number;
  };
  adminClaimed: boolean;
}

export interface MigrationExecutionReport {
  mode: 'dry-run' | 'executed';
  inventory: MigrationInventory;
  backupFile: string | null;
  insertedCounts: Record<string, number>;
  skippedExistingCounts: Record<string, number>;
  validationPassed: boolean;
  validationNotes: string[];
  rollbackInstructions: string[];
}

export function inspectLocalDataSource(
  sourceFile = path.resolve(process.cwd(), 'data', 'brelvano-store.json'),
): { inventory: MigrationInventory; data: Partial<DatabaseDocument> | null } {
  const inspectedAt = new Date().toISOString();
  if (!fs.existsSync(sourceFile)) {
    return {
      data: null,
      inventory: {
        sourceFile,
        sourceExists: false,
        inspectedAt,
        counts: {
          categories: 0,
          subcategories: 0,
          products: 0,
          totalVariants: 0,
          users: 0,
          adminUsers: 0,
          orders: 0,
          reviews: 0,
          inventoryTransactions: 0,
          coupons: 0,
          campaigns: 0,
          notifications: 0,
          auditLogs: 0,
          carts: 0,
          deviceTokens: 0,
          mobileApiKeys: 0,
          newsletterSubscribers: 0,
          trafficEvents: 0,
          analyticsEvents: 0,
          loginHistory: 0,
        },
        adminClaimed: false,
      },
    };
  }

  const raw = JSON.parse(fs.readFileSync(sourceFile, 'utf-8')) as Partial<DatabaseDocument>;
  const categories = raw.categories || [];
  const products = raw.products || [];
  const subcategoriesCount = categories.reduce((sum, c) => sum + (c.subcategories?.length || 0), 0);
  const totalVariants = products.reduce((sum, p) => sum + (p.variants?.length || 0), 0);

  return {
    data: raw,
    inventory: {
      sourceFile,
      sourceExists: true,
      inspectedAt,
      counts: {
        categories: categories.length,
        subcategories: subcategoriesCount,
        products: products.length,
        totalVariants,
        users: (raw.users || []).length,
        adminUsers: (raw.adminUsers || []).length,
        orders: (raw.orders || []).length,
        reviews: (raw.reviews || []).length,
        inventoryTransactions: (raw.inventoryAdjustments || []).length,
        coupons: (raw.coupons || []).length,
        campaigns: (raw.campaigns || []).length,
        notifications: (raw.notifications || []).length,
        auditLogs: (raw.adminActivityLogs || []).length,
        carts: (raw.carts || []).length,
        deviceTokens: (raw.mobileDevices || []).length,
        mobileApiKeys: (raw.mobileApiKeys || []).length,
        newsletterSubscribers: (raw.newsletterSubscribers || []).length,
        trafficEvents: (raw.trafficEvents || []).length,
        analyticsEvents: (raw.analyticsEvents || []).length,
        loginHistory: (raw.loginHistory || []).length,
      },
      adminClaimed: Boolean(raw.meta?.adminClaimed),
    },
  };
}

/**
 * Pure idempotent merge helper (also unit-testable without a live MongoDB cluster).
 * Inserts only records whose unique key does not already exist in the target set.
 */
export function mergeWithoutDuplicates<T>(
  existing: T[],
  incoming: T[],
  keyFn: (item: T) => string,
): { merged: T[]; inserted: number; skipped: number } {
  const seen = new Set(existing.map(keyFn));
  const merged = [...existing];
  let inserted = 0;
  let skipped = 0;

  for (const item of incoming) {
    const key = keyFn(item);
    if (seen.has(key)) {
      skipped += 1;
    } else {
      seen.add(key);
      merged.push(item);
      inserted += 1;
    }
  }
  return { merged, inserted, skipped };
}

export async function runSafeMigrationToMongo(options: {
  sourceFile?: string;
  dryRun?: boolean;
  createBackup?: boolean;
} = {}): Promise<MigrationExecutionReport> {
  const dryRun = options.dryRun !== false;
  const sourceFile = options.sourceFile || path.resolve(process.cwd(), 'data', 'brelvano-store.json');
  const { inventory, data } = inspectLocalDataSource(sourceFile);

  const rollbackInstructions = [
    '1. Do NOT delete the pre-migration backup JSON file until post-migration traffic is verified.',
    '2. To restore MongoDB Atlas to its pre-migration state, use MongoDB Atlas Point-in-Time Recovery / Snapshot Restore.',
    '3. If you need to verify imported records without touching existing data, re-run with `--dry-run` (all imports use `$setOnInsert` and never overwrite existing documents).',
  ];

  if (!inventory.sourceExists || !data) {
    return {
      mode: dryRun ? 'dry-run' : 'executed',
      inventory,
      backupFile: null,
      insertedCounts: {},
      skippedExistingCounts: {},
      validationPassed: false,
      validationNotes: [`Source file not found at ${sourceFile}`],
      rollbackInstructions,
    };
  }

  let backupFile: string | null = null;
  if (!dryRun && options.createBackup !== false) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupFile = `${sourceFile}.pre-migration-${stamp}.bak.json`;
    fs.copyFileSync(sourceFile, backupFile);
  }

  if (dryRun) {
    return {
      mode: 'dry-run',
      inventory,
      backupFile,
      insertedCounts: {},
      skippedExistingCounts: {},
      validationPassed: true,
      validationNotes: [
        'Dry-run completed cleanly. Zero writes were sent to MongoDB Atlas.',
        `Ready to idempotently upsert ${inventory.counts.products} products, ${inventory.counts.categories} categories, ${inventory.counts.users} customers, and ${inventory.counts.orders} orders.`,
      ],
      rollbackInstructions,
    };
  }

  const connected = await mongoLifecycle.connect();
  if (!connected) {
    throw new Error(
      `Cannot execute migration: MongoDB Atlas is not connected (${mongoLifecycle.lastErrorMessage || 'MONGODB_URI missing'}).`,
    );
  }

  const insertedCounts: Record<string, number> = {};
  const skippedExistingCounts: Record<string, number> = {};

  // Idempotent `$setOnInsert` bulk upsert helper — NEVER overwrites existing production docs
  async function upsertCollection(
    name: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    model: { bulkWrite: (ops: any[], opts?: any) => Promise<{ upsertedCount?: number }> },
    docs: Array<Record<string, unknown>>,
    keyField = 'id',
  ) {
    if (!docs.length) {
      insertedCounts[name] = 0;
      skippedExistingCounts[name] = 0;
      return;
    }
    const res = await model.bulkWrite(
      docs.map((doc) => ({
        updateOne: {
          filter: { [keyField]: doc[keyField] },
          update: { $setOnInsert: doc },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    const inserted = res.upsertedCount || 0;
    insertedCounts[name] = inserted;
    skippedExistingCounts[name] = Math.max(0, docs.length - inserted);
  }

  const subcategories = (data.categories || []).flatMap((cat) =>
    (cat.subcategories || []).map((name, idx) => {
      const slug = slugifyText(name) || `sub-${idx + 1}`;
      return {
        id: `subcat-${cat.id}-${slug}`,
        categoryId: cat.id,
        name,
        slug,
        status: 'Active',
        displayOrder: idx + 1,
      };
    }),
  );

  const wishlists = (data.users || []).map((u) => ({
    userId: u.id,
    productIds: u.wishlistProductIds || [],
  }));

  await upsertCollection('categories', CategoryModel, (data.categories || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('subcategories', SubcategoryModel, subcategories);
  await upsertCollection('products', ProductModel, (data.products || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('users', UserModel, (data.users || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('adminUsers', AdminUserModel, (data.adminUsers || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('orders', OrderModel, (data.orders || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('reviews', ReviewModel, (data.reviews || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection(
    'inventoryTransactions',
    InventoryTransactionModel,
    (data.inventoryAdjustments || []) as unknown as Array<Record<string, unknown>>,
  );
  await upsertCollection('coupons', CouponModel, (data.coupons || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('campaigns', CampaignModel, (data.campaigns || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('notifications', NotificationModel, (data.notifications || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('auditLogs', AuditLogModel, (data.adminActivityLogs || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('carts', CartModel, (data.carts || []) as unknown as Array<Record<string, unknown>>, 'sessionId');
  await upsertCollection('deviceTokens', DeviceTokenModel, (data.mobileDevices || []) as unknown as Array<Record<string, unknown>>, 'pushToken');
  await upsertCollection('mobileApiKeys', MobileApiKeyModel, (data.mobileApiKeys || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('wishlists', WishlistModel, wishlists, 'userId');
  await upsertCollection('newsletterSubscribers', NewsletterSubscriberModel, (data.newsletterSubscribers || []) as unknown as Array<Record<string, unknown>>, 'email');
  await upsertCollection('trafficEvents', TrafficEventModel, (data.trafficEvents || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('analyticsEvents', AnalyticsEventModel, (data.analyticsEvents || []) as unknown as Array<Record<string, unknown>>);
  await upsertCollection('loginHistory', LoginHistoryModel, (data.loginHistory || []) as unknown as Array<Record<string, unknown>>);

  if (data.settings) {
    await StoreSettingsModel.updateOne(
      { _key: 'singleton' },
      { $setOnInsert: { _key: 'singleton', data: data.settings } },
      { upsert: true },
    );
  }
  if (data.meta) {
    await SystemMetaModel.updateOne(
      { _key: 'singleton' },
      { $setOnInsert: { _key: 'singleton', ...data.meta, migratedAt: new Date().toISOString() } },
      { upsert: true },
    );
  }

  // Post-migration count verification
  const [liveProducts, liveCategories, liveOrders, liveUsers] = await Promise.all([
    ProductModel.countDocuments(),
    CategoryModel.countDocuments(),
    OrderModel.countDocuments(),
    UserModel.countDocuments(),
  ]);

  const validationNotes: string[] = [];
  let validationPassed = true;
  if (liveProducts < inventory.counts.products) {
    validationPassed = false;
    validationNotes.push(`Product count mismatch: expected >= ${inventory.counts.products}, found ${liveProducts}`);
  }
  if (liveCategories < inventory.counts.categories) {
    validationPassed = false;
    validationNotes.push(`Category count mismatch: expected >= ${inventory.counts.categories}, found ${liveCategories}`);
  }
  if (liveOrders < inventory.counts.orders) {
    validationPassed = false;
    validationNotes.push(`Order count mismatch: expected >= ${inventory.counts.orders}, found ${liveOrders}`);
  }
  if (liveUsers < inventory.counts.users) {
    validationPassed = false;
    validationNotes.push(`User count mismatch: expected >= ${inventory.counts.users}, found ${liveUsers}`);
  }
  if (validationPassed) {
    validationNotes.push(
      `Verified live MongoDB Atlas counts: ${liveProducts} products, ${liveCategories} categories, ${liveUsers} users, ${liveOrders} orders.`,
    );
  }

  return {
    mode: 'executed',
    inventory,
    backupFile,
    insertedCounts,
    skippedExistingCounts,
    validationPassed,
    validationNotes,
    rollbackInstructions,
  };
}
