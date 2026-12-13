import { useEffect } from 'react';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { formatBDT } from '../../shared/commerce';
import type { Product, ProductVariant, StoreSettings } from '../../shared/types';
import { SafeImage } from '../SafeImage';

export interface ClientCartItem {
  itemType?: 'product' | 'combo';
  comboId?: string;
  comboComponentsLabel?: string;
  productId: string;
  productName: string;
  productSlug: string;
  categoryId: string;
  variantId: string;
  sku: string;
  color: string;
  size: string;
  image: string;
  unitPrice: number;
  maxStock: number;
  quantity: number;
}

interface CartDrawerProps {
  open: boolean;
  items: ClientCartItem[];
  products?: Product[];
  settings: StoreSettings;
  onClose: () => void;
  onUpdateQty: (variantId: string, delta: number) => void;
  onChangeVariant?: (oldVariantId: string, nextVariant: ProductVariant, product: Product) => void;
  onRemoveItem: (item: ClientCartItem) => void;
  onCheckout: () => void;
}

export function CartDrawer({
  open,
  items,
  products = [],
  settings,
  onClose,
  onUpdateQty,
  onChangeVariant,
  onRemoveItem,
  onCheckout,
}: CartDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
  const remainingForFree = Math.max(0, settings.freeShippingThreshold - subtotal);
  const progress =
    settings.freeShippingThreshold > 0
      ? Math.min(100, (subtotal / settings.freeShippingThreshold) * 100)
      : 100;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Shopping Bag"
        className="w-full max-w-md bg-[#0B0B0B] border-l border-white/15 h-full flex flex-col"
      >
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#D4AF37]" />
            <h2 className="font-display text-lg font-semibold text-white">
              Shopping Bag ({items.reduce((s, i) => s + i.quantity, 0)})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shopping bag"
            className="w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Free Shipping Progress */}
        {items.length > 0 && settings.freeShippingThreshold > 0 && (
          <div className="px-6 py-3 bg-[#141414] border-b border-white/10">
            <p className="text-xs text-neutral-300">
              {remainingForFree === 0 ? (
                <span className="text-[#D4AF37]">
                  Complimentary nationwide delivery unlocked.
                </span>
              ) : (
                <>
                  Add <span className="font-mono text-white">{formatBDT(remainingForFree)}</span> more
                  for complimentary delivery.
                </>
              )}
            </p>
            <div className="mt-2 h-1 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#D4AF37] transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* Line Items */}
        <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-white/10">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <ShoppingBag className="w-10 h-10 text-neutral-600 mb-3" />
              <p className="font-display text-base font-medium text-white">Your bag is empty</p>
              <p className="mt-1 text-xs text-neutral-400 max-w-xs">
                Explore Brelvano apparel, handcrafted footwear, and timepieces to add your selections.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const isCombo = item.itemType === 'combo';
              const product = isCombo ? undefined : products.find((p) => p.id === item.productId);
              const uniqueColors = product
                ? Array.from(new Set(product.variants.map((v) => v.color)))
                : [];
              const sizesForColor = product
                ? product.variants.filter((v) => v.color === item.color)
                : [];
              const showColorSelect = Boolean(!isCombo && onChangeVariant && product && uniqueColors.length > 1);
              const showSizeSelect = Boolean(
                !isCombo &&
                  onChangeVariant &&
                  product &&
                  product.sizeSelectionEnabled !== false &&
                  sizesForColor.length > 1,
              );

              return (
                <div key={item.variantId} className="py-4 flex gap-4">
                  <div className="w-20 h-20 bg-[#141414] border border-white/10 rounded-sm overflow-hidden shrink-0">
                    <SafeImage src={item.image} alt={item.productName} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {isCombo && (
                          <span className="inline-block text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/40 rounded-sm mb-1">
                            Bundle
                          </span>
                        )}
                        <h3 className="text-sm font-medium text-white truncate">{item.productName}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item)}
                        aria-label={`Remove ${item.productName}`}
                        className="text-neutral-500 hover:text-red-400 p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      {isCombo && item.comboComponentsLabel
                        ? item.comboComponentsLabel
                        : `${item.color} · Size ${item.size}`}
                    </p>

                    {(showColorSelect || showSizeSelect) && product && onChangeVariant && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {showColorSelect && (
                          <select
                            aria-label={`Select color for ${item.productName}`}
                            value={item.color}
                            onChange={(e) => {
                              const nextColor = e.target.value;
                              const matching = product.variants.filter((v) => v.color === nextColor);
                              const nextVar =
                                matching.find((v) => v.size === item.size && v.available && v.stock > 0) ||
                                matching.find((v) => v.available && v.stock > 0);
                              if (nextVar && nextVar.id !== item.variantId) {
                                onChangeVariant(item.variantId, nextVar, product);
                              }
                            }}
                            className="bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-2 py-1 text-[11px] text-neutral-200 rounded-sm"
                          >
                            {uniqueColors.map((color) => {
                              const hasStock = product.variants.some(
                                (v) => v.color === color && v.available && v.stock > 0,
                              );
                              return (
                                <option key={color} value={color} disabled={!hasStock}>
                                  {color}
                                  {!hasStock ? ' (Sold Out)' : ''}
                                </option>
                              );
                            })}
                          </select>
                        )}
                        {showSizeSelect && (
                          <select
                            aria-label={`Select size for ${item.productName}`}
                            value={item.size}
                            onChange={(e) => {
                              const nextSize = e.target.value;
                              const nextVar = sizesForColor.find((v) => v.size === nextSize);
                              if (
                                nextVar &&
                                nextVar.available &&
                                nextVar.stock > 0 &&
                                nextVar.id !== item.variantId
                              ) {
                                onChangeVariant(item.variantId, nextVar, product);
                              }
                            }}
                            className="bg-[#141414] border border-white/15 focus:border-[#D4AF37] px-2 py-1 text-[11px] font-mono text-neutral-200 rounded-sm"
                          >
                            {sizesForColor.map((v) => {
                              const oos = !v.available || v.stock <= 0;
                              return (
                                <option key={v.id} value={v.size} disabled={oos}>
                                  Size {v.size}
                                  {oos ? ' (Out)' : ` (${v.stock})`}
                                </option>
                              );
                            })}
                          </select>
                        )}
                      </div>
                    )}

                    <div className="mt-3 flex items-center justify-between">
                      <div className="inline-flex items-center border border-white/15 bg-[#141414] rounded-sm">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.variantId, -1)}
                          aria-label={`Decrease quantity for ${item.productName}`}
                          className="w-7 h-7 flex items-center justify-center text-neutral-300 hover:text-white"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-7 text-center font-mono text-xs tabular-nums text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={item.quantity >= item.maxStock}
                          onClick={() => onUpdateQty(item.variantId, 1)}
                          aria-label={`Increase quantity for ${item.productName}`}
                          className="w-7 h-7 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="font-mono text-sm font-semibold text-white tabular-nums">
                        {formatBDT(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Totals */}
        {items.length > 0 && (
          <div className="p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#141414] space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-neutral-400">Subtotal</span>
              <span className="font-mono text-lg font-semibold text-white tabular-nums">
                {formatBDT(subtotal)}
              </span>
            </div>
            <p className="text-xs text-neutral-500">
              Delivery charges &amp; coupon codes are finalized at checkout.
            </p>
            <button
              type="button"
              onClick={onCheckout}
              className="w-full py-3.5 px-5 bg-[#D4AF37] hover:bg-[#C5A059] text-[#0B0B0B] text-sm font-semibold rounded-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Proceed to Checkout</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
