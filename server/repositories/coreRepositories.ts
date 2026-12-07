/**
 * Core Domain Repositories (`server/repositories/coreRepositories.ts`)
 *
 * Covers:
 * 1. Users (`users`)
 * 2. Admin Users (`adminUsers`)
 * 3. Categories (`categories`)
 * 4. Subcategories (`subcategories`)
 * 5. Products (`products`) — including pagination, filtering, sorting, aggregation, atomic variant stock ops
 * 6. Wishlists (`wishlists`)
 * 7. Addresses (`addresses`)
 */

import crypto from 'crypto';
import type { ClientSession } from 'mongoose';
import type {
  AdminUser,
  Category,
  CustomerUser,
  Product,
  ProductVariant,
  ShippingAddress,
} from '../../src/shared/types';
import { db } from '../db';
import {
  AddressModel,
  AdminUserModel,
  CategoryModel,
  ProductModel,
  SubcategoryModel,
  UserModel,
  WishlistModel,
} from '../models';
import type {
  AddressDocument,
  PaginatedResult,
  ProductQueryFilter,
  SubcategoryRecord,
  WishlistRecord,
} from '../types';
import { slugifyText } from '../utils';
import { assertDatabaseAvailable, withConcurrencyLock } from './storageMode';

function stripMongoInternal<T>(doc: unknown): T {
  if (!doc || typeof doc !== 'object') return doc as T;
  const obj = { ...(doc as Record<string, unknown>) };
  delete obj._id;
  delete obj.__v;
  if (obj.createdAt instanceof Date) obj.createdAt = obj.createdAt.toISOString();
  if (obj.updatedAt instanceof Date) obj.updatedAt = obj.updatedAt.toISOString();
  return obj as T;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ============================================================================
// 1. USER REPOSITORY (`users`)
// ============================================================================
export const userRepository = {
  async findAll(): Promise<CustomerUser[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await UserModel.find({ deletedAt: null }).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<CustomerUser>(d));
    }
    return [...db.devState.users];
  },

  async count(): Promise<number> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      return UserModel.countDocuments({ deletedAt: null });
    }
    return db.devState.users.length;
  },

  async findById(id: string): Promise<CustomerUser | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await UserModel.findOne({ id, deletedAt: null }).lean();
      return doc ? stripMongoInternal<CustomerUser>(doc) : null;
    }
    return db.devState.users.find((u) => u.id === id) || null;
  },

  async findByEmail(email: string): Promise<CustomerUser | null> {
    const clean = email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await UserModel.findOne({ email: clean, deletedAt: null }).lean();
      return doc ? stripMongoInternal<CustomerUser>(doc) : null;
    }
    return db.devState.users.find((u) => u.email.toLowerCase() === clean) || null;
  },

  async create(user: CustomerUser, session?: ClientSession): Promise<CustomerUser> {
    const mode = assertDatabaseAvailable();
    const normalized: CustomerUser = {
      ...user,
      email: user.email.trim().toLowerCase(),
    };
    if (mode === 'mongodb') {
      const [created] = await UserModel.create([normalized], session ? { session } : undefined);
      return stripMongoInternal<CustomerUser>(created.toObject());
    }
    db.devState.users.push(normalized);
    db.persistDevStore();
    return normalized;
  },

  async updateById(
    id: string,
    patch: Partial<CustomerUser>,
    session?: ClientSession,
  ): Promise<CustomerUser | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await UserModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: patch },
        { new: true, session },
      ).lean();
      return updated ? stripMongoInternal<CustomerUser>(updated) : null;
    }
    const existing = db.devState.users.find((u) => u.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },

  async deleteById(id: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const res = await UserModel.updateOne(
        { id, deletedAt: null },
        { $set: { deletedAt: new Date(), status: 'Suspended' } },
      );
      return res.modifiedCount > 0;
    }
    const idx = db.devState.users.findIndex((u) => u.id === id);
    if (idx === -1) return false;
    db.devState.users.splice(idx, 1);
    db.persistDevStore();
    return true;
  },
};

// ============================================================================
// 2. ADMIN USER REPOSITORY (`adminUsers`)
// ============================================================================
export const adminUserRepository = {
  async findAll(): Promise<AdminUser[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await AdminUserModel.find({}).sort({ createdAt: 1 }).lean();
      return docs.map((d) => stripMongoInternal<AdminUser>(d));
    }
    return [...db.devState.adminUsers];
  },

  async findById(id: string): Promise<AdminUser | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await AdminUserModel.findOne({ id }).lean();
      return doc ? stripMongoInternal<AdminUser>(doc) : null;
    }
    return db.devState.adminUsers.find((a) => a.id === id) || null;
  },

  async findByEmail(email: string): Promise<AdminUser | null> {
    const clean = email.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await AdminUserModel.findOne({ email: clean }).lean();
      return doc ? stripMongoInternal<AdminUser>(doc) : null;
    }
    return db.devState.adminUsers.find((a) => a.email.toLowerCase() === clean) || null;
  },

  async findSuperAdmin(): Promise<AdminUser | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await AdminUserModel.findOne({ role: 'Super Admin' }).lean();
      return doc ? stripMongoInternal<AdminUser>(doc) : null;
    }
    return db.devState.adminUsers.find((a) => a.role === 'Super Admin') || null;
  },

  async create(admin: AdminUser): Promise<AdminUser> {
    const mode = assertDatabaseAvailable();
    const normalized: AdminUser = { ...admin, email: admin.email.trim().toLowerCase() };
    if (mode === 'mongodb') {
      const created = await AdminUserModel.create(normalized);
      return stripMongoInternal<AdminUser>(created.toObject());
    }
    db.devState.adminUsers.push(normalized);
    db.persistDevStore();
    return normalized;
  },

  async updateById(id: string, patch: Partial<AdminUser>): Promise<AdminUser | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await AdminUserModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true },
      ).lean();
      return updated ? stripMongoInternal<AdminUser>(updated) : null;
    }
    const existing = db.devState.adminUsers.find((a) => a.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    db.persistDevStore();
    return existing;
  },
};

// ============================================================================
// 3. CATEGORY REPOSITORY (`categories`)
// ============================================================================
export const categoryRepository = {
  async findAll(options: { activeOnly?: boolean } = {}): Promise<Category[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter = options.activeOnly ? { status: { $ne: 'Inactive' } } : {};
      const docs = await CategoryModel.find(filter).sort({ displayOrder: 1 }).lean();
      return docs.map((d) => stripMongoInternal<Category>(d));
    }
    let list = [...db.devState.categories];
    if (options.activeOnly) {
      list = list.filter((c) => (c.status || 'Active') === 'Active');
    }
    return list.sort((a, b) => a.displayOrder - b.displayOrder);
  },

  async findById(id: string): Promise<Category | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await CategoryModel.findOne({ id }).lean();
      return doc ? stripMongoInternal<Category>(doc) : null;
    }
    return db.devState.categories.find((c) => c.id === id) || null;
  },

  async findBySlugOrAlias(slugOrId: string): Promise<Category | null> {
    const clean = slugOrId.trim().toLowerCase();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const orClauses: Array<Record<string, unknown>> = [{ slug: clean }, { id: slugOrId.trim() }];
      if (clean === 'womens' || clean === "women's") {
        orClauses.push({ id: 'cat-womens' });
      }
      const doc = await CategoryModel.findOne({ $or: orClauses }).lean();
      return doc ? stripMongoInternal<Category>(doc) : null;
    }
    return (
      db.devState.categories.find(
        (c) =>
          c.slug.toLowerCase() === clean ||
          c.id.toLowerCase() === clean ||
          ((clean === 'womens' || clean === "women's") && c.id === 'cat-womens'),
      ) || null
    );
  },

  async existsBySlug(slug: string, excludeId?: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const query: Record<string, unknown> = { slug: slug.toLowerCase() };
      if (excludeId) query.id = { $ne: excludeId };
      return Boolean(await CategoryModel.exists(query));
    }
    return db.devState.categories.some(
      (c) => c.slug.toLowerCase() === slug.toLowerCase() && c.id !== excludeId,
    );
  },

  async count(): Promise<number> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') return CategoryModel.countDocuments();
    return db.devState.categories.length;
  },

  async create(category: Category): Promise<Category> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await CategoryModel.create(category);
      const out = stripMongoInternal<Category>(created.toObject());
      await subcategoryRepository.syncForCategory(out.id, out.subcategories);
      return out;
    }
    db.devState.categories.push(category);
    await subcategoryRepository.syncForCategory(category.id, category.subcategories);
    db.persistDevStore();
    return category;
  },

  async updateById(id: string, patch: Partial<Category>): Promise<Category | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await CategoryModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true },
      ).lean();
      if (!updated) return null;
      const out = stripMongoInternal<Category>(updated);
      if (patch.subcategories) {
        await subcategoryRepository.syncForCategory(out.id, out.subcategories);
      }
      return out;
    }
    const existing = db.devState.categories.find((c) => c.id === id);
    if (!existing) return null;
    Object.assign(existing, patch);
    if (patch.subcategories) {
      await subcategoryRepository.syncForCategory(existing.id, existing.subcategories);
    }
    db.persistDevStore();
    return existing;
  },

  async deleteById(id: string): Promise<Category | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const removed = await CategoryModel.findOneAndDelete({ id }).lean();
      if (removed) {
        await SubcategoryModel.deleteMany({ categoryId: id });
      }
      return removed ? stripMongoInternal<Category>(removed) : null;
    }
    const idx = db.devState.categories.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const [removed] = db.devState.categories.splice(idx, 1);
    db.devState.subcategories = db.devState.subcategories.filter((s) => s.categoryId !== id);
    db.persistDevStore();
    return removed;
  },
};

// ============================================================================
// 4. SUBCATEGORY REPOSITORY (`subcategories`)
// ============================================================================
export const subcategoryRepository = {
  async findByCategoryId(categoryId: string): Promise<SubcategoryRecord[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await SubcategoryModel.find({ categoryId }).sort({ displayOrder: 1 }).lean();
      return docs.map((d) => stripMongoInternal<SubcategoryRecord>(d));
    }
    return db.devState.subcategories
      .filter((s) => s.categoryId === categoryId)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  },

  async findAll(): Promise<SubcategoryRecord[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await SubcategoryModel.find({}).sort({ categoryId: 1, displayOrder: 1 }).lean();
      return docs.map((d) => stripMongoInternal<SubcategoryRecord>(d));
    }
    return [...db.devState.subcategories];
  },

  async syncForCategory(categoryId: string, names: string[]): Promise<SubcategoryRecord[]> {
    const mode = assertDatabaseAvailable();
    const records: SubcategoryRecord[] = names.map((name, idx) => {
      const slug = slugifyText(name) || `sub-${idx + 1}`;
      return {
        id: `subcat-${categoryId}-${slug}`,
        categoryId,
        name,
        slug,
        status: 'Active',
        displayOrder: idx + 1,
      };
    });

    if (mode === 'mongodb') {
      const keepSlugs = records.map((r) => r.slug);
      await SubcategoryModel.deleteMany({ categoryId, slug: { $nin: keepSlugs } });
      if (records.length > 0) {
        await SubcategoryModel.bulkWrite(
          records.map((r) => ({
            updateOne: {
              filter: { categoryId: r.categoryId, slug: r.slug },
              update: {
                $set: {
                  id: r.id,
                  name: r.name,
                  status: r.status,
                  displayOrder: r.displayOrder,
                },
              },
              upsert: true,
            },
          })),
        );
      }
      return records;
    }

    db.devState.subcategories = [
      ...db.devState.subcategories.filter((s) => s.categoryId !== categoryId),
      ...records,
    ];
    db.persistDevStore();
    return records;
  },
};

// ============================================================================
// 5. PRODUCT REPOSITORY (`products`)
// ============================================================================
export const productRepository = {
  async findAll(options: { activeOnly?: boolean } = {}): Promise<Product[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = { deletedAt: null };
      if (options.activeOnly) filter.status = { $nin: ['Draft', 'Archived'] };
      const docs = await ProductModel.find(filter).sort({ createdAt: -1 }).lean();
      return docs.map((d) => stripMongoInternal<Product>(d));
    }
    let list = [...db.devState.products];
    if (options.activeOnly) {
      list = list.filter((p) => (p.status || 'Active') === 'Active');
    }
    return list;
  },

  async query(filters: ProductQueryFilter): Promise<PaginatedResult<Product>> {
    const mode = assertDatabaseAvailable();
    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 20));
    const skip = (page - 1) * limit;

    let resolvedCategoryId: string | null = null;
    if (filters.category && filters.category.toLowerCase() !== 'all') {
      const cat = await categoryRepository.findBySlugOrAlias(filters.category);
      resolvedCategoryId = cat ? cat.id : '__none__';
    }

    if (mode === 'mongodb') {
      const mongoFilter: Record<string, unknown> = { deletedAt: null };
      if (filters.status !== 'all') {
        mongoFilter.status = filters.status || 'Active';
      }
      if (resolvedCategoryId) {
        mongoFilter.categoryId = resolvedCategoryId;
      }
      if (filters.subcategory && filters.subcategory.toLowerCase() !== 'all') {
        mongoFilter.subcategory = new RegExp(`^${escapeRegex(filters.subcategory.trim())}$`, 'i');
      }
      if (filters.brand && filters.brand.toLowerCase() !== 'all') {
        mongoFilter.brand = new RegExp(`^${escapeRegex(filters.brand.trim())}$`, 'i');
      }
      if (filters.size && filters.size.toLowerCase() !== 'all') {
        mongoFilter.variants = {
          $elemMatch: {
            size: new RegExp(`^${escapeRegex(filters.size.trim())}$`, 'i'),
            available: true,
          },
        };
      }
      if (filters.color && filters.color.toLowerCase() !== 'all') {
        mongoFilter.$and = [
          ...(Array.isArray(mongoFilter.$and) ? (mongoFilter.$and as unknown[]) : []),
          {
            variants: {
              $elemMatch: {
                color: new RegExp(`^${escapeRegex(filters.color.trim())}$`, 'i'),
                available: true,
              },
            },
          },
        ];
      }
      if (Number.isFinite(filters.minPrice) && (filters.minPrice || 0) > 0) {
        mongoFilter.discountedPrice = {
          ...((mongoFilter.discountedPrice as Record<string, unknown>) || {}),
          $gte: filters.minPrice,
        };
      }
      if (Number.isFinite(filters.maxPrice) && (filters.maxPrice || 0) > 0) {
        mongoFilter.discountedPrice = {
          ...((mongoFilter.discountedPrice as Record<string, unknown>) || {}),
          $lte: filters.maxPrice,
        };
      }
      if (Number.isFinite(filters.minRating) && (filters.minRating || 0) > 0) {
        mongoFilter.ratingAverage = { $gte: filters.minRating };
      }
      if (filters.q && filters.q.trim()) {
        const rx = new RegExp(escapeRegex(filters.q.trim()), 'i');
        mongoFilter.$or = [
          { name: rx },
          { description: rx },
          { sku: rx },
          { brand: rx },
          { subcategory: rx },
        ];
      }

      const sortSpec: Record<string, 1 | -1> =
        filters.sort === 'price_asc'
          ? { discountedPrice: 1 }
          : filters.sort === 'price_desc'
            ? { discountedPrice: -1 }
            : filters.sort === 'rating'
              ? { ratingAverage: -1, ratingCount: -1 }
              : filters.sort === 'newest'
                ? { createdAt: -1 }
                : { featured: -1, createdAt: -1 };

      const [docs, total] = await Promise.all([
        ProductModel.find(mongoFilter).sort(sortSpec).skip(skip).limit(limit).lean(),
        ProductModel.countDocuments(mongoFilter),
      ]);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      return {
        items: docs.map((d) => stripMongoInternal<Product>(d)),
        pagination: { page, limit, total, totalPages, hasNext: page < totalPages },
      };
    }

    // Development local adapter filtering
    let list = [...db.devState.products];
    if (filters.status !== 'all') {
      const targetStatus = filters.status || 'Active';
      list = list.filter((p) => (p.status || 'Active') === targetStatus);
    }
    if (resolvedCategoryId) {
      list = list.filter((p) => p.categoryId === resolvedCategoryId);
    }
    if (filters.subcategory && filters.subcategory.toLowerCase() !== 'all') {
      const sub = filters.subcategory.trim().toLowerCase();
      list = list.filter((p) => p.subcategory.trim().toLowerCase() === sub);
    }
    if (filters.brand && filters.brand.toLowerCase() !== 'all') {
      const brand = filters.brand.trim().toLowerCase();
      list = list.filter((p) => (p.brand || 'Brelvano').trim().toLowerCase() === brand);
    }
    if (filters.size && filters.size.toLowerCase() !== 'all') {
      const size = filters.size.trim().toLowerCase();
      list = list.filter((p) => p.variants.some((v) => v.size.toLowerCase() === size && v.available));
    }
    if (filters.color && filters.color.toLowerCase() !== 'all') {
      const color = filters.color.trim().toLowerCase();
      list = list.filter((p) => p.variants.some((v) => v.color.toLowerCase() === color && v.available));
    }
    if (Number.isFinite(filters.minPrice) && (filters.minPrice || 0) > 0) {
      list = list.filter((p) => p.discountedPrice >= (filters.minPrice || 0));
    }
    if (Number.isFinite(filters.maxPrice) && (filters.maxPrice || 0) > 0) {
      list = list.filter((p) => p.discountedPrice <= (filters.maxPrice || 0));
    }
    if (Number.isFinite(filters.minRating) && (filters.minRating || 0) > 0) {
      list = list.filter((p) => p.ratingAverage >= (filters.minRating || 0));
    }
    if (filters.q && filters.q.trim()) {
      const q = filters.q.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          p.subcategory.toLowerCase().includes(q),
      );
    }

    if (filters.sort === 'price_asc') list.sort((a, b) => a.discountedPrice - b.discountedPrice);
    else if (filters.sort === 'price_desc') list.sort((a, b) => b.discountedPrice - a.discountedPrice);
    else if (filters.sort === 'rating') list.sort((a, b) => b.ratingAverage - a.ratingAverage);
    else if (filters.sort === 'newest') list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      items: list.slice(skip, skip + limit),
      pagination: { page, limit, total, totalPages, hasNext: page < totalPages },
    };
  },

  async findById(id: string, session?: ClientSession): Promise<Product | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await ProductModel.findOne({ id, deletedAt: null }, null, { session }).lean();
      return doc ? stripMongoInternal<Product>(doc) : null;
    }
    return db.devState.products.find((p) => p.id === id) || null;
  },

  async findBySlugOrId(slugOrId: string, activeOnly = false): Promise<Product | null> {
    const key = slugOrId.trim();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const filter: Record<string, unknown> = {
        deletedAt: null,
        $or: [{ slug: key }, { id: key }],
      };
      if (activeOnly) filter.status = { $nin: ['Draft', 'Archived'] };
      const doc = await ProductModel.findOne(filter).lean();
      return doc ? stripMongoInternal<Product>(doc) : null;
    }
    return (
      db.devState.products.find(
        (p) =>
          (p.slug === key || p.id === key) &&
          (!activeOnly || (p.status || 'Active') === 'Active'),
      ) || null
    );
  },

  async findRelated(productId: string, categoryId: string, limit = 4): Promise<Product[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await ProductModel.find({
        deletedAt: null,
        status: { $nin: ['Draft', 'Archived'] },
        id: { $ne: productId },
        categoryId,
      })
        .limit(limit)
        .lean();
      return docs.map((d) => stripMongoInternal<Product>(d));
    }
    return db.devState.products
      .filter(
        (p) =>
          (p.status || 'Active') === 'Active' &&
          p.id !== productId &&
          p.categoryId === categoryId,
      )
      .slice(0, limit);
  },

  async existsBySlug(slug: string, excludeId?: string): Promise<boolean> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const query: Record<string, unknown> = { slug, deletedAt: null };
      if (excludeId) query.id = { $ne: excludeId };
      return Boolean(await ProductModel.exists(query));
    }
    return db.devState.products.some((p) => p.slug === slug && p.id !== excludeId);
  },

  async create(product: Product): Promise<Product> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const created = await ProductModel.create(product);
      return stripMongoInternal<Product>(created.toObject());
    }
    db.devState.products.unshift(product);
    db.persistDevStore();
    return product;
  },

  async updateById(id: string, patch: Partial<Product>, session?: ClientSession): Promise<Product | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const updated = await ProductModel.findOneAndUpdate(
        { id, deletedAt: null },
        { $set: patch },
        { new: true, session },
      ).lean();
      return updated ? stripMongoInternal<Product>(updated) : null;
    }
    const idx = db.devState.products.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    db.devState.products[idx] = { ...db.devState.products[idx], ...patch };
    db.persistDevStore();
    return db.devState.products[idx];
  },

  async deleteById(id: string): Promise<Product | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const removed = await ProductModel.findOneAndDelete({ id }).lean();
      return removed ? stripMongoInternal<Product>(removed) : null;
    }
    const idx = db.devState.products.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const [removed] = db.devState.products.splice(idx, 1);
    db.persistDevStore();
    return removed;
  },

  /**
   * ATOMIC variant stock deduction — prevents negative inventory & overselling under concurrency.
   * Returns previousStock & newStock if deduction succeeded, or null if insufficient stock.
   */
  async atomicDeductVariantStock(
    productId: string,
    variantId: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<{ product: Product; variant: ProductVariant; previousStock: number; newStock: number } | null> {
    if (!Number.isInteger(quantity) || quantity <= 0) return null;
    const mode = assertDatabaseAvailable();

    if (mode === 'mongodb') {
      const updatedDoc = await ProductModel.findOneAndUpdate(
        {
          id: productId,
          deletedAt: null,
          status: { $nin: ['Draft', 'Archived'] },
          variants: {
            $elemMatch: {
              id: variantId,
              available: true,
              stock: { $gte: quantity },
            },
          },
        },
        {
          $inc: { 'variants.$.stock': -quantity },
        },
        { new: true, session },
      ).lean();

      if (!updatedDoc) return null;
      const prod = stripMongoInternal<Product>(updatedDoc);
      const variant = prod.variants.find((v) => v.id === variantId);
      if (!variant) return null;
      const newStock = variant.stock;
      const previousStock = newStock + quantity;

      if (newStock === 0 && variant.available) {
        await ProductModel.updateOne(
          { id: productId, 'variants.id': variantId },
          { $set: { 'variants.$.available': false } },
          { session },
        );
        variant.available = false;
      }
      return { product: prod, variant, previousStock, newStock };
    }

    // Development local adapter: serialize per product-variant key to prevent concurrent overselling
    return withConcurrencyLock(`stock:${productId}:${variantId}`, async () => {
      const product = db.devState.products.find(
        (p) => p.id === productId && (p.status || 'Active') === 'Active',
      );
      if (!product) return null;
      const variant = product.variants.find((v) => v.id === variantId);
      if (!variant || !variant.available || variant.stock < quantity) {
        return null;
      }
      const previousStock = variant.stock;
      variant.stock = previousStock - quantity;
      variant.available = variant.stock > 0;
      product.updatedAt = new Date().toISOString();
      db.persistDevStore();
      return { product, variant: { ...variant }, previousStock, newStock: variant.stock };
    });
  },

  /**
   * ATOMIC variant stock adjustment (positive restock or negative deduction, strictly clamped >= 0).
   */
  async atomicAdjustVariantStock(
    productId: string,
    variantId: string,
    delta: number,
    options: { allowClampToZero?: boolean; session?: ClientSession } = {},
  ): Promise<{ product: Product; variant: ProductVariant; previousStock: number; newStock: number } | null> {
    if (!Number.isInteger(delta) || delta === 0) return null;
    const mode = assertDatabaseAvailable();

    if (mode === 'mongodb') {
      // For negative delta without clamping, enforce atomic `$gte` guard directly in MongoDB
      if (delta < 0 && !options.allowClampToZero) {
        const qty = Math.abs(delta);
        const updatedDoc = await ProductModel.findOneAndUpdate(
          {
            id: productId,
            deletedAt: null,
            variants: { $elemMatch: { id: variantId, stock: { $gte: qty } } },
          },
          { $inc: { 'variants.$.stock': delta } },
          { new: true, session: options.session },
        ).lean();
        if (!updatedDoc) return null;
        const prod = stripMongoInternal<Product>(updatedDoc);
        const variant = prod.variants.find((v) => v.id === variantId)!;
        const nextAvail = variant.stock > 0;
        if (variant.available !== nextAvail) {
          await ProductModel.updateOne(
            { id: productId, 'variants.id': variantId },
            { $set: { 'variants.$.available': nextAvail } },
            { session: options.session },
          );
          variant.available = nextAvail;
        }
        return { product: prod, variant, previousStock: variant.stock - delta, newStock: variant.stock };
      }

      // Positive restock or clamped manual admin adjustment
      if (delta > 0) {
        const updatedDoc = await ProductModel.findOneAndUpdate(
          { id: productId, deletedAt: null, 'variants.id': variantId },
          {
            $inc: { 'variants.$.stock': delta },
            $set: { 'variants.$.available': true },
          },
          { new: true, session: options.session },
        ).lean();
        if (!updatedDoc) return null;
        const prod = stripMongoInternal<Product>(updatedDoc);
        const variant = prod.variants.find((v) => v.id === variantId)!;
        return { product: prod, variant, previousStock: variant.stock - delta, newStock: variant.stock };
      }

      // Negative manual admin adjustment with clamp-to-zero using atomic update pipeline
      const existing = await this.findById(productId, options.session);
      const existingVar = existing?.variants.find((v) => v.id === variantId);
      if (!existing || !existingVar) return null;
      const previousStock = existingVar.stock;
      const newStock = Math.max(0, previousStock + delta);
      const updatedDoc = await ProductModel.findOneAndUpdate(
        { id: productId, deletedAt: null, 'variants.id': variantId },
        {
          $set: {
            'variants.$.stock': newStock,
            'variants.$.available': newStock > 0,
          },
        },
        { new: true, session: options.session },
      ).lean();
      if (!updatedDoc) return null;
      const prod = stripMongoInternal<Product>(updatedDoc);
      const variant = prod.variants.find((v) => v.id === variantId)!;
      return { product: prod, variant, previousStock, newStock };
    }

    return withConcurrencyLock(`stock:${productId}:${variantId}`, async () => {
      const product = db.devState.products.find((p) => p.id === productId);
      const variant = product?.variants.find((v) => v.id === variantId);
      if (!product || !variant) return null;
      if (delta < 0 && !options.allowClampToZero && variant.stock < Math.abs(delta)) {
        return null;
      }
      const previousStock = variant.stock;
      variant.stock = Math.max(0, previousStock + delta);
      variant.available = variant.stock > 0;
      product.updatedAt = new Date().toISOString();
      db.persistDevStore();
      return { product, variant: { ...variant }, previousStock, newStock: variant.stock };
    });
  },
};

// ============================================================================
// 6. WISHLIST REPOSITORY (`wishlists`)
// ============================================================================
export const wishlistRepository = {
  async findByUserId(userId: string): Promise<WishlistRecord | null> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const doc = await WishlistModel.findOne({ userId }).lean();
      return doc ? stripMongoInternal<WishlistRecord>(doc) : null;
    }
    return db.devState.wishlists.find((w) => w.userId === userId) || null;
  },

  async setForUser(userId: string, productIds: string[]): Promise<WishlistRecord> {
    const uniqueIds = Array.from(new Set(productIds));
    const now = new Date().toISOString();
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await Promise.all([
        WishlistModel.findOneAndUpdate(
          { userId },
          { $set: { userId, productIds: uniqueIds } },
          { upsert: true, new: true },
        ),
        UserModel.updateOne({ id: userId }, { $set: { wishlistProductIds: uniqueIds } }),
      ]);
      return { userId, productIds: uniqueIds, updatedAt: now };
    }
    const existing = db.devState.wishlists.find((w) => w.userId === userId);
    if (existing) {
      existing.productIds = uniqueIds;
      existing.updatedAt = now;
    } else {
      db.devState.wishlists.push({ userId, productIds: uniqueIds, updatedAt: now });
    }
    const user = db.devState.users.find((u) => u.id === userId);
    if (user) user.wishlistProductIds = uniqueIds;
    db.persistDevStore();
    return { userId, productIds: uniqueIds, updatedAt: now };
  },
};

// ============================================================================
// 7. ADDRESS REPOSITORY (`addresses`)
// ============================================================================
export const addressRepository = {
  async findByUserId(userId: string): Promise<AddressDocument[]> {
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      const docs = await AddressModel.find({ userId }).sort({ isDefault: -1, createdAt: 1 }).lean();
      return docs.map((d) => stripMongoInternal<AddressDocument>(d));
    }
    return db.devState.addresses.filter((a) => a.userId === userId);
  },

  async replaceForUser(userId: string, addresses: ShippingAddress[]): Promise<AddressDocument[]> {
    const now = new Date().toISOString();
    const docs: AddressDocument[] = addresses.map((addr, idx) => ({
      id: `addr-${crypto.randomUUID().slice(0, 8)}`,
      userId,
      label: idx === 0 ? 'Primary' : `Address ${idx + 1}`,
      isDefault: idx === 0,
      ...addr,
      createdAt: now,
      updatedAt: now,
    }));
    const mode = assertDatabaseAvailable();
    if (mode === 'mongodb') {
      await AddressModel.deleteMany({ userId });
      if (docs.length > 0) {
        await AddressModel.insertMany(docs);
      }
      await UserModel.updateOne({ id: userId }, { $set: { addresses } });
      return docs;
    }
    db.devState.addresses = [
      ...db.devState.addresses.filter((a) => a.userId !== userId),
      ...docs,
    ];
    const user = db.devState.users.find((u) => u.id === userId);
    if (user) user.addresses = addresses;
    db.persistDevStore();
    return docs;
  },
};
