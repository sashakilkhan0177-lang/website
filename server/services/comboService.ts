/**
 * Product Combo & Bundle Management Service (`server/services/comboService.ts`)
 *
 * Combos have NO physical stock of their own; availability is computed live from
 * component product variants via `min(floor(variant.stock / qty))`.
 */
import crypto from 'crypto';
import { isWithinScheduleWindow, sanitizeImageUrl } from '../../src/shared/commerce';
import {
  computeComboAvailableQuantity,
  computeComboPricing,
  computeComboRegularValue,
  enrichComboWithLiveStock,
} from '../../src/shared/erp';
import type { AdminUser, Combo, ComboItem, Product } from '../../src/shared/types';
import { auditLogRepository, comboRepository, productRepository } from '../repositories';
import { HttpError, parseSafeIsoDate, slugifyText } from '../utils';

export interface ComboUpsertPayload {
  name: string;
  slug?: string;
  description?: string;
  image?: string;
  items: Array<{
    productId: string;
    variantId: string;
    quantity: number;
  }>;
  discountedPrice: number;
  active?: boolean;
  featured?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
}

async function resolveComboItems(
  rawItems: ComboUpsertPayload['items'],
  productsById: Map<string, Product>,
): Promise<{ items: ComboItem[]; firstImage: string }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, 'A combo must contain at least one product item.');
  }

  const merged = new Map<string, { productId: string; variantId: string; quantity: number }>();
  for (const item of rawItems) {
    const qty = Math.floor(Number(item.quantity || 0));
    if (!item.productId || !item.variantId || !Number.isFinite(qty) || qty < 1) {
      throw new HttpError(400, 'Every combo item requires a valid product, variant, and positive quantity.');
    }
    const key = `${item.productId}::${item.variantId}`;
    const prev = merged.get(key);
    if (prev) prev.quantity += qty;
    else merged.set(key, { productId: item.productId, variantId: item.variantId, quantity: qty });
  }

  const resolved: ComboItem[] = [];
  let firstImage = '';
  for (const entry of merged.values()) {
    const prod = productsById.get(entry.productId);
    if (!prod) {
      throw new HttpError(400, `Product "${entry.productId}" does not exist.`);
    }
    const variant = prod.variants.find((v) => v.id === entry.variantId);
    if (!variant) {
      throw new HttpError(400, `Variant "${entry.variantId}" was not found on ${prod.name}.`);
    }
    if (!firstImage) firstImage = variant.image || prod.images[0] || '';
    resolved.push({
      productId: prod.id,
      variantId: variant.id,
      quantity: entry.quantity,
      productName: prod.name,
      variantLabel: `${variant.color} / ${variant.size}`,
      sku: variant.sku,
    });
  }
  return { items: resolved, firstImage };
}

export const comboService = {
  async listAdminCombos() {
    const [combos, products] = await Promise.all([
      comboRepository.findAll(),
      productRepository.findAll(),
    ]);
    return {
      combos: combos.map((combo) => enrichComboWithLiveStock(combo, products)),
    };
  },

  async listStorefrontCombos(featuredOnly = false, preloadedProducts?: Product[]) {
    const [combos, products] = await Promise.all([
      comboRepository.findAll({ activeOnly: true }),
      preloadedProducts ? Promise.resolve(preloadedProducts) : productRepository.findAll({ activeOnly: true }),
    ]);
    const nowMs = Date.now();
    const enriched = combos
      .filter(
        (c) =>
          isWithinScheduleWindow(c.startsAt, c.endsAt, nowMs) &&
          (!featuredOnly || c.featured),
      )
      .map((combo) => enrichComboWithLiveStock(combo, products));
    return { combos: enriched };
  },

  async getComboBySlugOrId(slugOrId: string) {
    const [combo, products] = await Promise.all([
      comboRepository.findBySlugOrId(slugOrId),
      productRepository.findAll({ activeOnly: true }),
    ]);
    if (!combo) throw new HttpError(404, 'Combo offer not found.');
    return { combo: enrichComboWithLiveStock(combo, products) };
  },

  async createCombo(payload: ComboUpsertPayload, admin: AdminUser) {
    const products = await productRepository.findAll();
    const byId = new Map(products.map((p) => [p.id, p]));
    const { items, firstImage } = await resolveComboItems(payload.items, byId);

    const regularPrice = computeComboRegularValue({ items }, products);
    const requestedPrice = Math.round(Number(payload.discountedPrice || 0));
    if (!Number.isFinite(requestedPrice) || requestedPrice <= 0) {
      throw new HttpError(400, 'Combo offer price must be greater than zero.');
    }
    if (regularPrice > 0 && requestedPrice > regularPrice) {
      throw new HttpError(
        400,
        `Combo offer price (৳${requestedPrice}) cannot exceed component regular total (৳${regularPrice}).`,
      );
    }
    const pricing = computeComboPricing(regularPrice, requestedPrice);
    const safeDiscounted = requestedPrice;

    const startsAt = payload.startsAt ? parseSafeIsoDate(payload.startsAt, '') || null : null;
    const endsAt = payload.endsAt ? parseSafeIsoDate(payload.endsAt, '') || null : null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, 'Invalid combo start date.');
    if (payload.endsAt && !endsAt) throw new HttpError(400, 'Invalid combo end date.');
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, 'Combo end date must be after start date.');
    }

    const baseSlug =
      (payload.slug ? slugifyText(payload.slug) : slugifyText(payload.name)) ||
      `combo-${crypto.randomBytes(2).toString('hex')}`;
    const slugTaken = await comboRepository.existsBySlug(baseSlug);
    const slug = slugTaken ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}` : baseSlug;

    const now = new Date().toISOString();
    const created = await comboRepository.create({
      id: `cmb-${crypto.randomUUID().slice(0, 8)}`,
      name: payload.name.trim(),
      slug,
      description: String(payload.description || '').trim(),
      image: sanitizeImageUrl(String(payload.image || firstImage || '')),
      items,
      regularPrice,
      discountedPrice: safeDiscounted,
      discountPercentage: pricing.discountPercentage,
      active: payload.active !== false,
      featured: Boolean(payload.featured),
      startsAt,
      endsAt,
      createdAt: now,
      updatedAt: now,
    });

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'COMBO_CREATED',
      target: `${created.name} (৳${created.discountedPrice})`,
      timestamp: now,
    });

    return {
      combo: enrichComboWithLiveStock(created, products),
      availableQuantity: computeComboAvailableQuantity(created, products),
    };
  },

  async updateCombo(id: string, payload: ComboUpsertPayload, admin: AdminUser) {
    const existing = await comboRepository.findById(id);
    if (!existing) throw new HttpError(404, 'Combo offer not found.');

    const products = await productRepository.findAll();
    const byId = new Map(products.map((p) => [p.id, p]));
    const { items, firstImage } = await resolveComboItems(payload.items, byId);

    const regularPrice = computeComboRegularValue({ items }, products);
    const requestedPrice = Math.round(Number(payload.discountedPrice || 0));
    if (!Number.isFinite(requestedPrice) || requestedPrice <= 0) {
      throw new HttpError(400, 'Combo offer price must be greater than zero.');
    }
    if (regularPrice > 0 && requestedPrice > regularPrice) {
      throw new HttpError(
        400,
        `Combo offer price (৳${requestedPrice}) cannot exceed component regular total (৳${regularPrice}).`,
      );
    }
    const pricing = computeComboPricing(regularPrice, requestedPrice);
    const safeDiscounted = requestedPrice;

    const startsAt =
      payload.startsAt !== undefined
        ? payload.startsAt
          ? parseSafeIsoDate(payload.startsAt, '') || null
          : null
        : existing.startsAt || null;
    const endsAt =
      payload.endsAt !== undefined
        ? payload.endsAt
          ? parseSafeIsoDate(payload.endsAt, '') || null
          : null
        : existing.endsAt || null;
    if (payload.startsAt && !startsAt) throw new HttpError(400, 'Invalid combo start date.');
    if (payload.endsAt && !endsAt) throw new HttpError(400, 'Invalid combo end date.');
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new HttpError(400, 'Combo end date must be after start date.');
    }

    const requestedSlug = payload.slug ? slugifyText(payload.slug) : existing.slug;
    const slugTaken = await comboRepository.existsBySlug(requestedSlug, existing.id);
    const slug = slugTaken
      ? `${requestedSlug}-${crypto.randomBytes(2).toString('hex')}`
      : requestedSlug;

    const now = new Date().toISOString();
    const updated = (await comboRepository.updateById(id, {
      name: payload.name.trim(),
      slug,
      description: String(payload.description ?? existing.description).trim(),
      image:
        payload.image !== undefined
          ? sanitizeImageUrl(payload.image) || firstImage || ''
          : existing.image,
      items,
      regularPrice,
      discountedPrice: safeDiscounted,
      discountPercentage: pricing.discountPercentage,
      active: typeof payload.active === 'boolean' ? payload.active : existing.active,
      featured: typeof payload.featured === 'boolean' ? payload.featured : existing.featured,
      startsAt,
      endsAt,
      updatedAt: now,
    })) as Combo;

    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'COMBO_UPDATED',
      target: `${updated.name} (৳${updated.discountedPrice})`,
      timestamp: now,
    });

    return {
      combo: enrichComboWithLiveStock(updated, products),
    };
  },

  async deleteCombo(id: string, admin: AdminUser) {
    const removed = await comboRepository.deleteById(id);
    if (!removed) throw new HttpError(404, 'Combo offer not found.');
    await auditLogRepository.record({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      adminEmail: admin.email,
      adminRole: admin.role,
      action: 'COMBO_DELETED',
      target: removed.name,
      timestamp: new Date().toISOString(),
    });
    return { ok: true };
  },
};
