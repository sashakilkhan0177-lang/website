/**
 * Catalog, Reviews & Inventory Service (`server/services/catalogService.ts`)
 */
import crypto from 'crypto';
import {
  resolveActiveAnnouncement,
  resolveActivePopup,
  sanitizeImageUrl,
} from '../../src/shared/commerce';
import type { AdminUser, Category, Order, Product } from '../../src/shared/types';
import { db } from '../db';
import {
  auditLogRepository,
  campaignRepository,
  categoryRepository,
  inventoryTransactionRepository,
  orderRepository,
  popupRepository,
  productRepository,
  reviewRepository,
  storeSettingsRepository,
  withConcurrencyLock,
} from '../repositories';
import { hashSessionToken, safeEqualString } from '../security';
import type { ProductQueryFilter } from '../types';
import { HttpError, slugifyText } from '../utils';
import { comboService } from './comboService';

export const catalogService = {
  async getStorefrontBootstrap() {
    const [categories, products, reviews, campaigns, settings, popups] = await Promise.all([
      categoryRepository.findAll({ activeOnly: true }),
      productRepository.findAll({ activeOnly: true }),
      reviewRepository.findAll({ status: 'Approved' }),
      campaignRepository.findAll({ activeOnly: true }),
      storeSettingsRepository.get(),
      popupRepository.findAll(),
    ]);
    const comboRes = await comboService.listStorefrontCombos(false, products);
    const popupGlobalEnabled = settings.popupGlobalEnabled !== false;
    return {
      categories,
      products,
      combos: comboRes.combos,
      reviews,
      campaigns,
      settings,
      activeAnnouncement: resolveActiveAnnouncement(settings),
      activePopup: resolveActivePopup(popups, popupGlobalEnabled),
      popupGlobalEnabled,
      integrations: db.getIntegrationStatus(),
    };
  },

  async queryProducts(filters: ProductQueryFilter) {
    return productRepository.query(filters);
  },

  async getProductDetail(slugOrId: string) {
    const product = await productRepository.findBySlugOrId(slugOrId, false);
    if (!product) throw new HttpError(404, 'Product not found.');
    const [reviews, related] = await Promise.all([
      reviewRepository.findAll({ productId: product.id, status: 'Approved' }),
      productRepository.findRelated(product.id, product.categoryId, 4),
    ]);
    return { product, reviews, related };
  },

  async submitReview(
    productId: string,
    payload: {
      customerName: string;
      customerEmail?: string;
      rating: number;
      title: string;
      comment: string;
      orderNumber?: string;
      confirmToken?: string;
    },
    customerSession?: { subjectId: string; email?: string } | null,
  ) {
    const product = await productRepository.findById(productId);
    if (!product) throw new HttpError(404, 'Product not found.');

    const rawOrderNum = (payload.orderNumber || '').trim().toUpperCase();
    let matchedDeliveredOrder: Order | undefined;

    if (rawOrderNum) {
      const ord = await orderRepository.findByOrderNumber(rawOrderNum);
      if (!ord || !ord.items.some((i) => i.productId === product.id)) {
        throw new HttpError(400, `Order ${rawOrderNum} was not found for ${product.name}.`);
      }

      if (customerSession) {
        const ownsById = Boolean(ord.userId && ord.userId === customerSession.subjectId);
        const ownsByEmail = Boolean(
          customerSession.email &&
            ord.customerEmail.toLowerCase() === customerSession.email.toLowerCase(),
        );
        if (!ownsById && !ownsByEmail) {
          throw new HttpError(
            403,
            'You can only review products from orders placed under your account.',
            'REVIEW_ORDER_FORBIDDEN',
          );
        }
      } else {
        const emailMatches = Boolean(
          payload.customerEmail &&
            ord.customerEmail.toLowerCase() === payload.customerEmail.trim().toLowerCase(),
        );
        const cleanTok = String(payload.confirmToken || '').trim();
        const tokenMatches = Boolean(
          cleanTok &&
            ord.deliveryConfirmTokenHash &&
            safeEqualString(hashSessionToken(cleanTok), ord.deliveryConfirmTokenHash),
        );
        if (!emailMatches && !tokenMatches) {
          throw new HttpError(
            403,
            'Please verify your order using your checkout email or tracking link to submit a review.',
            'REVIEW_ORDER_VERIFICATION_REQUIRED',
          );
        }
      }

      if (ord.status !== 'Delivered') {
        throw new HttpError(
          400,
          `Order ${ord.orderNumber} is currently ${ord.status}. Star rating and comments unlock once delivery is completed.`,
        );
      }
      matchedDeliveredOrder = ord;
    } else if (customerSession) {
      const customerOrders = await orderRepository.findForCustomer(
        customerSession.subjectId,
        customerSession.email || '',
      );
      const ordersForProduct = customerOrders.filter((o) =>
        o.items.some((i) => i.productId === product.id),
      );
      const deliveredOrders = ordersForProduct.filter((o) => o.status === 'Delivered');
      if (deliveredOrders.length === 0) {
        if (ordersForProduct.length > 0) {
          const pendingOrd = ordersForProduct[0];
          throw new HttpError(
            400,
            `Order ${pendingOrd.orderNumber} is currently ${pendingOrd.status}. Star rating and comments unlock once delivery is completed.`,
          );
        }
        throw new HttpError(
          403,
          'Only customers with a delivered order containing this product can submit a verified review.',
          'DELIVERED_ORDER_REQUIRED',
        );
      }

      for (const deliv of deliveredOrders) {
        const existingRev = await reviewRepository.findByProductAndOrder(
          product.id,
          deliv.orderNumber,
        );
        if (!existingRev) {
          matchedDeliveredOrder = deliv;
          break;
        }
      }

      if (!matchedDeliveredOrder) {
        throw new HttpError(
          409,
          'You have already submitted a review for this product on your delivered order.',
          'DUPLICATE_REVIEW',
        );
      }
    } else {
      throw new HttpError(
        401,
        'Please sign in or verify your delivered order number and email before submitting a review.',
        'REVIEW_AUTH_REQUIRED',
      );
    }

    const orderKey = matchedDeliveredOrder.orderNumber.toUpperCase();
    return withConcurrencyLock(`review:${product.id}:${orderKey}`, async () => {
      const duplicate = await reviewRepository.findByProductAndOrder(product.id, orderKey);
      if (duplicate) {
        throw new HttpError(
          409,
          'You have already submitted a review for this product on this order.',
          'DUPLICATE_REVIEW',
        );
      }

      const review = await reviewRepository.create({
        id: `rev-${crypto.randomUUID().slice(0, 8)}`,
        productId: product.id,
        userId: customerSession?.subjectId || matchedDeliveredOrder!.userId || null,
        orderNumber: orderKey,
        customerName: payload.customerName.trim(),
        rating: payload.rating,
        title: payload.title.trim(),
        comment: payload.comment.trim(),
        verifiedPurchase: true,
        status: 'Approved',
        createdAt: new Date().toISOString(),
      });

      const stats = await reviewRepository.aggregateRatingStats(product.id);
      await productRepository.updateById(product.id, {
        ratingCount: stats.ratingCount,
        ratingAverage: stats.ratingAverage,
      });

      return { review };
    });
  },

  async moderateReview(
    reviewId: string,
    payload: { status?: 'Pending' | 'Approved' | 'Rejected'; adminReply?: string },
    admin: AdminUser,
  ) {
    const rev = await reviewRepository.findById(reviewId);
    if (!rev) throw new HttpError(404, 'Review not found.');

    const patch: Partial<typeof rev> = {};
    if (payload.status === 'Approved' || payload.status === 'Rejected' || payload.status === 'Pending') {
      patch.status = payload.status;
    }
    if (typeof payload.adminReply === 'string') {
      patch.adminReply = payload.adminReply.trim();
    }

    const updated = (await reviewRepository.updateById(rev.id, patch)) || rev;
    const stats = await reviewRepository.aggregateRatingStats(rev.productId);
    await productRepository.updateById(rev.productId, {
      ratingCount: stats.ratingCount,
      ratingAverage: stats.ratingAverage,
    });

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'REVIEW_MODERATED',
      target: `${updated.id} -> ${updated.status}`,
      timestamp: new Date().toISOString(),
    });

    return { review: updated };
  },

  async getAdminCatalog() {
    const [categories, products] = await Promise.all([
      categoryRepository.findAll(),
      productRepository.findAll(),
    ]);
    const countMap = new Map<string, number>();
    for (const prod of products) {
      countMap.set(prod.categoryId, (countMap.get(prod.categoryId) || 0) + 1);
    }
    const categoriesWithCounts = categories.map((cat) => ({
      ...cat,
      productCount: countMap.get(cat.id) || 0,
    }));
    return { categories: categoriesWithCounts, products };
  },

  async createProduct(
    d: Omit<Product, 'id' | 'slug' | 'ratingAverage' | 'ratingCount' | 'createdAt' | 'updatedAt' | 'variants'> & {
      slug?: string;
      variants: Array<Omit<Product['variants'][number], 'id'> & { id?: string }>;
    },
    admin: AdminUser,
  ) {
    const now = new Date().toISOString();
    const baseSlug =
      (d.slug || slugifyText(d.name)) || `product-${crypto.randomBytes(2).toString('hex')}`;
    const slugExists = await productRepository.existsBySlug(baseSlug);
    const slug = slugExists ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}` : baseSlug;

    const product = await productRepository.create({
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
      name: d.name.trim(),
      slug,
      sku: d.sku.trim(),
      brand: (d.brand || 'Brelvano').trim(),
      categoryId: d.categoryId,
      subcategory: d.subcategory,
      description: d.description,
      regularPrice: d.regularPrice,
      discountedPrice: Math.min(d.discountedPrice, d.regularPrice),
      images: d.images.map(sanitizeImageUrl).filter(Boolean),
      variants: d.variants.map((v) => ({
        ...v,
        id: v.id || `var-${crypto.randomUUID().slice(0, 8)}`,
        image: v.image ? sanitizeImageUrl(v.image) : undefined,
        available: v.stock > 0 && v.available,
      })),
      specifications: d.specifications,
      sizeSelectionEnabled: d.sizeSelectionEnabled,
      status: d.status,
      featured: d.featured,
      newArrival: d.newArrival,
      bestSeller: d.bestSeller,
      trending: d.trending,
      specialOffer: d.specialOffer,
      ratingAverage: 0,
      ratingCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'PRODUCT_CREATED',
      target: product.name,
      timestamp: now,
    });

    return { product };
  },

  async updateProduct(
    id: string,
    d: Omit<Product, 'id' | 'slug' | 'ratingAverage' | 'ratingCount' | 'createdAt' | 'updatedAt' | 'variants'> & {
      slug?: string;
      variants: Array<Omit<Product['variants'][number], 'id'> & { id?: string }>;
    },
    admin: AdminUser,
  ) {
    const existing = await productRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Product not found.');

    const requestedSlug = (d.slug || existing.slug).trim();
    const slugTaken = await productRepository.existsBySlug(requestedSlug, existing.id);
    const nextSlug = slugTaken
      ? `${requestedSlug}-${crypto.randomBytes(2).toString('hex')}`
      : requestedSlug;
    const now = new Date().toISOString();

    const updated = (await productRepository.updateById(id, {
      name: d.name.trim(),
      slug: nextSlug,
      sku: d.sku.trim(),
      brand: (d.brand || 'Brelvano').trim(),
      categoryId: d.categoryId,
      subcategory: d.subcategory,
      description: d.description,
      regularPrice: d.regularPrice,
      discountedPrice: Math.min(d.discountedPrice, d.regularPrice),
      images: d.images.map(sanitizeImageUrl).filter(Boolean),
      variants: d.variants.map((v) => ({
        ...v,
        id: v.id || `var-${crypto.randomUUID().slice(0, 8)}`,
        image: v.image ? sanitizeImageUrl(v.image) : undefined,
        available: v.stock > 0 && v.available,
      })),
      specifications: d.specifications,
      sizeSelectionEnabled: d.sizeSelectionEnabled,
      status: d.status,
      featured: d.featured,
      newArrival: d.newArrival,
      bestSeller: d.bestSeller,
      trending: d.trending,
      specialOffer: d.specialOffer,
      updatedAt: now,
    }))!;

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'PRODUCT_UPDATED',
      target: updated.name,
      timestamp: now,
    });

    return { product: updated };
  },

  async deleteProduct(id: string, admin: AdminUser) {
    const removed = await productRepository.deleteById(id);
    if (!removed) throw new HttpError(404, 'Product not found.');
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'PRODUCT_DELETED',
      target: removed.name,
      timestamp: new Date().toISOString(),
    });
    return { ok: true };
  },

  async createCategory(body: Record<string, unknown>, admin: AdminUser) {
    const name = String(body.name || '').trim().slice(0, 80);
    if (name.length < 2) throw new HttpError(400, 'Category name required.');

    const rawSlug =
      slugifyText(String(body.slug || name)).slice(0, 80) ||
      `category-${crypto.randomBytes(2).toString('hex')}`;
    const exists = await categoryRepository.existsBySlug(rawSlug);
    const slug = exists ? `${rawSlug}-${crypto.randomBytes(2).toString('hex')}` : rawSlug;
    const count = await categoryRepository.count();

    const cat: Category = {
      id: `cat-${crypto.randomUUID().slice(0, 8)}`,
      name,
      slug,
      description: String(body.description || '').trim().slice(0, 400),
      parentId: null,
      subcategories: Array.isArray(body.subcategories)
        ? Array.from(
            new Set<string>(
              body.subcategories
                .map((s: unknown) => String(s).trim().slice(0, 60))
                .filter(Boolean),
            ),
          ).slice(0, 40)
        : [],
      displayOrder: count + 1,
      featured: Boolean(body.featured),
      status: body.status === 'Inactive' ? 'Inactive' : 'Active',
      image: sanitizeImageUrl(String(body.image || '')),
      bannerImage: sanitizeImageUrl(String(body.bannerImage || body.image || '')),
    };

    const created = await categoryRepository.create(cat);
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'CATEGORY_CREATED',
      target: created.name,
      timestamp: new Date().toISOString(),
    });
    return { category: created };
  },

  async updateCategory(id: string, body: Record<string, unknown>, admin: AdminUser) {
    const existing = await categoryRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Category not found.');

    const patch: Partial<Category> = {};
    if (body.name) patch.name = String(body.name).trim().slice(0, 80);
    if (body.description !== undefined) patch.description = String(body.description).trim().slice(0, 400);
    if (Array.isArray(body.subcategories)) {
      patch.subcategories = Array.from(
        new Set<string>(
          body.subcategories.map((s: unknown) => String(s).trim().slice(0, 60)).filter(Boolean),
        ),
      ).slice(0, 40);
    }
    if (typeof body.displayOrder === 'number' && Number.isFinite(body.displayOrder) && body.displayOrder >= 1) {
      patch.displayOrder = Math.floor(body.displayOrder);
    }
    if (typeof body.featured === 'boolean') patch.featured = body.featured;
    if (body.status === 'Active' || body.status === 'Inactive') patch.status = body.status;
    if (typeof body.image === 'string') patch.image = sanitizeImageUrl(body.image);
    if (typeof body.bannerImage === 'string') patch.bannerImage = sanitizeImageUrl(body.bannerImage);

    const updated = (await categoryRepository.updateById(id, patch))!;
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'CATEGORY_UPDATED',
      target: updated.name,
      timestamp: new Date().toISOString(),
    });
    return { category: updated };
  },

  async deleteCategory(id: string, admin: AdminUser) {
    const existing = await categoryRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Category not found.');

    const allProducts = await productRepository.findAll();
    const assignedCount = allProducts.filter((p) => p.categoryId === id).length;
    if (assignedCount > 0) {
      throw new HttpError(
        409,
        `Cannot delete "${existing.name}" because ${assignedCount} product${assignedCount === 1 ? ' is' : 's are'} assigned to it. Reassign or remove those products first.`,
        'CATEGORY_HAS_PRODUCTS',
      );
    }

    const removed = await categoryRepository.deleteById(id);
    if (!removed) throw new HttpError(404, 'Category not found.');
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'CATEGORY_DELETED',
      target: removed.name,
      timestamp: new Date().toISOString(),
    });
    return { ok: true };
  },

  async getInventoryOverview() {
    const [settings, products, adjustments] = await Promise.all([
      storeSettingsRepository.get(),
      productRepository.findAll(),
      inventoryTransactionRepository.findRecent(100),
    ]);
    const threshold = settings.lowStockThreshold;
    const items = products.flatMap((p) =>
      p.variants.map((v) => ({
        productId: p.id,
        productName: p.name,
        variantId: v.id,
        sku: v.sku,
        color: v.color,
        colorHex: v.colorHex,
        size: v.size,
        stock: v.stock,
        status: v.stock === 0 ? 'Out of Stock' : v.stock <= threshold ? 'Low Stock' : 'In Stock',
      })),
    );
    return { items, adjustments, lowStockThreshold: threshold };
  },

  async adjustInventory(
    payload: { productId: string; variantId: string; delta: number; reason?: string },
    admin: AdminUser,
  ) {
    if (!Number.isInteger(payload.delta) || payload.delta === 0) {
      throw new HttpError(400, 'Provide a valid product variant and non-zero stock delta.');
    }
    const result = await productRepository.atomicAdjustVariantStock(
      payload.productId,
      payload.variantId,
      payload.delta,
      { allowClampToZero: true },
    );
    if (!result) {
      throw new HttpError(400, 'Provide a valid product variant and non-zero stock delta.');
    }

    const now = new Date().toISOString();
    const adjustment = await inventoryTransactionRepository.record({
      id: `inv-${crypto.randomUUID().slice(0, 8)}`,
      productId: result.product.id,
      productName: result.product.name,
      variantId: result.variant.id,
      sku: result.variant.sku,
      color: result.variant.color,
      size: result.variant.size,
      delta: payload.delta,
      previousStock: result.previousStock,
      newStock: result.newStock,
      reason: String(payload.reason || 'Manual stock adjustment').slice(0, 140),
      actor: admin.email,
      createdAt: now,
    });

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'INVENTORY_ADJUSTED',
      target: `${result.variant.sku} (${payload.delta > 0 ? '+' : ''}${payload.delta})`,
      timestamp: now,
    });

    return { adjustment, stock: result.newStock };
  },

  async listActiveCategories() {
    const categories = await categoryRepository.findAll({ activeOnly: true });
    return { categories };
  },

  async listApprovedReviews(productId?: string) {
    const reviews = await reviewRepository.findAll({
      status: 'Approved',
      ...(productId ? { productId } : {}),
    });
    return { reviews };
  },

  async getPublicInventory(productId: string) {
    const product = await productRepository.findBySlugOrId(productId, true);
    if (!product) throw new HttpError(404, 'Product not found.');
    const totalStock = product.variants.reduce((sum, v) => sum + (v.available ? v.stock : 0), 0);
    return {
      productId: product.id,
      slug: product.slug,
      inStock: totalStock > 0,
      totalStock,
      variants: product.variants.map((v) => ({
        variantId: v.id,
        sku: v.sku,
        color: v.color,
        colorHex: v.colorHex,
        size: v.size,
        stock: v.stock,
        available: v.available && v.stock > 0,
      })),
    };
  },

  async getPublicCms() {
    const [settings, campaigns, popups] = await Promise.all([
      storeSettingsRepository.get(),
      campaignRepository.findAll({ activeOnly: true }),
      popupRepository.findAll(),
    ]);
    const popupGlobalEnabled = settings.popupGlobalEnabled !== false;
    return {
      brandName: settings.brandName,
      tagline: settings.tagline,
      announcementBar: settings.announcementBar,
      activeAnnouncement: resolveActiveAnnouncement(settings),
      activePopup: resolveActivePopup(popups, popupGlobalEnabled),
      popupGlobalEnabled,
      campaigns,
      seoDefaults: settings.seoDefaults,
      contact: settings.contact || null,
    };
  },

  async getPublicContact() {
    const settings = await storeSettingsRepository.get();
    return {
      contact: settings.contact || {
        businessName: settings.brandName || 'Brelvano',
        phone: settings.storePhone || '',
        whatsappNumber: settings.storePhone || '',
        email: settings.storeEmail || '',
        address: settings.storeAddress || '',
        facebookUrl: '',
        instagramUrl: '',
        tiktokUrl: '',
        youtubeUrl: '',
        otherSocialLinks: [],
        customerSupportInfo: '',
        openingHours: settings.storeHours || '',
      },
    };
  },

  async getPublicAnnouncements() {
    const settings = await storeSettingsRepository.get();
    return {
      activeAnnouncement: resolveActiveAnnouncement(settings),
      insideDhakaCharge: settings.insideDhakaCharge,
      outsideDhakaCharge: settings.outsideDhakaCharge,
      freeShippingThreshold: settings.freeShippingThreshold,
    };
  },

  async getPublicPopups() {
    const [settings, popups] = await Promise.all([
      storeSettingsRepository.get(),
      popupRepository.findAll(),
    ]);
    const popupGlobalEnabled = settings.popupGlobalEnabled !== false;
    return {
      popupGlobalEnabled,
      activePopup: resolveActivePopup(popups, popupGlobalEnabled),
    };
  },
};
