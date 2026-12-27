import { useEffect, useState } from 'react';
import { Minus, PackageCheck, ShoppingBag, Sparkles, X } from 'lucide-react';
import { formatBDT } from '../../shared/commerce';
import { computeComboAvailableQuantity, computeComboPricing } from '../../shared/erp';
import type { Combo, Product } from '../../shared/types';
import { SafeImage } from '../SafeImage';

interface ComboDetailModalProps {
  combo: Combo | null;
  products: Product[];
  onClose: () => void;
  onAddCombo: (combo: Combo, quantity: number) => void;
  onOpenProduct: (slug: string) => void;
}

export function ComboDetailModal({
  combo,
  products,
  onClose,
  onAddCombo,
  onOpenProduct,
}: ComboDetailModalProps) {
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    setQuantity(1);
  }, [combo?.id]);

  useEffect(() => {
    if (!combo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [combo, onClose]);

  if (!combo) return null;

  const availableQty =
    typeof combo.availableQuantity === 'number'
      ? combo.availableQuantity
      : computeComboAvailableQuantity(combo, products);
  const pricing = computeComboPricing(combo.regularPrice, combo.discountedPrice);
  const outOfStock = availableQty <= 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${combo.name} bundle details`}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-[#141414] border border-[#D4AF37]/40 rounded-sm shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#0B0B0B] sticky top-0 z-10">
          <div className="flex items-center gap-2 text-xs text-[#D4AF37] uppercase tracking-widest font-semibold">
            <Sparkles className="w-4 h-4" />
            <span>Curated Brelvano Bundle</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bundle details"
            className="w-8 h-8 flex items-center justify-center text-neutral-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-7">
          <div className="md:col-span-5">
            <div className="relative w-full h-auto bg-transparent border border-white/10 rounded-sm overflow-hidden">
              <SafeImage
                src={combo.image}
                alt={combo.name}
                className="block w-full h-auto object-contain object-center"
              />
              {pricing.discountPercentage > 0 && (
                <span className="absolute top-3 left-3 bg-[#D4AF37] text-[#0B0B0B] text-[11px] font-semibold px-2.5 py-1 rounded-sm">
                  Save {pricing.discountPercentage}% ({formatBDT(pricing.savings)})
                </span>
              )}
            </div>
          </div>

          <div className="md:col-span-7 flex flex-col justify-between space-y-5">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                {combo.name}
              </h2>
              <p className="mt-2.5 text-sm text-neutral-300 leading-relaxed">
                {combo.description}
              </p>

              <div className="mt-4 flex flex-wrap items-baseline gap-3">
                <span className="font-mono text-2xl font-semibold text-[#D4AF37] tabular-nums">
                  {formatBDT(combo.discountedPrice)}
                </span>
                {combo.regularPrice > combo.discountedPrice && (
                  <span className="font-mono text-sm text-neutral-500 line-through tabular-nums">
                    {formatBDT(combo.regularPrice)}
                  </span>
                )}
                <span
                  className={`ml-auto text-xs font-medium px-2.5 py-1 rounded-sm border ${
                    outOfStock
                      ? 'border-red-500/40 bg-red-500/10 text-red-300'
                      : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  }`}
                >
                  {outOfStock ? 'Currently Out of Stock' : `${availableQty} bundles ready to ship`}
                </span>
              </div>

              <div className="mt-6 pt-5 border-t border-white/10">
                <p className="text-xs text-[#C5A059] uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4" />
                  <span>Included Pieces ({combo.items.reduce((s, i) => s + i.quantity, 0)} items)</span>
                </p>
                <div className="space-y-2.5">
                  {combo.items.map((item, idx) => {
                    const product = products.find((p) => p.id === item.productId);
                    const variant = product?.variants.find((v) => v.id === item.variantId);
                    const unitRegular = product
                      ? Math.max(0, product.discountedPrice + (variant?.priceAdjustment || 0))
                      : 0;
                    const componentStock = variant?.stock ?? 0;

                    return (
                      <div
                        key={`${item.productId}-${item.variantId}-${idx}`}
                        className="flex items-center justify-between gap-3 bg-[#0B0B0B] border border-white/10 p-3 rounded-sm"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 bg-[#1C1C1C] border border-white/10 rounded-sm overflow-hidden shrink-0">
                            <SafeImage
                              src={variant?.image || product?.images[0] || combo.image}
                              alt={product?.name || item.productName || 'Bundle piece'}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            {product ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenProduct(product.slug);
                                }}
                                className="text-xs font-medium text-white hover:text-[#D4AF37] text-left truncate block max-w-full"
                              >
                                {product.name}
                              </button>
                            ) : (
                              <p className="text-xs font-medium text-white truncate">
                                {item.productName || 'Selected Piece'}
                              </p>
                            )}
                            <p className="text-[11px] text-neutral-400 mt-0.5">
                              {variant
                                ? `${variant.color} / Size ${variant.size}`
                                : item.variantLabel || 'Standard'}{' '}
                              · Qty {item.quantity}
                              {variant && (
                                <span
                                  className={`ml-2 ${
                                    componentStock >= item.quantity
                                      ? 'text-neutral-500'
                                      : 'text-red-400'
                                  }`}
                                >
                                  ({componentStock} in stock)
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        {unitRegular > 0 && (
                          <span className="font-mono text-xs text-neutral-400 tabular-nums shrink-0">
                            {formatBDT(unitRegular * item.quantity)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center border border-white/15 bg-[#0B0B0B] rounded-sm">
                <button
                  type="button"
                  disabled={outOfStock || quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease bundle quantity"
                  className="w-10 h-10 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-35"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-10 text-center font-mono text-sm text-white tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  disabled={outOfStock || quantity >= availableQty}
                  onClick={() => setQuantity((q) => Math.min(availableQty, q + 1))}
                  aria-label="Increase bundle quantity"
                  className="w-10 h-10 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-35"
                >
                  <span className="text-base leading-none">+</span>
                </button>
              </div>

              <button
                type="button"
                disabled={outOfStock}
                onClick={() => {
                  onAddCombo(combo, quantity);
                  onClose();
                }}
                className="flex-1 py-3 px-6 bg-[#D4AF37] hover:bg-[#C5A059] disabled:bg-neutral-800 disabled:text-neutral-500 text-[#0B0B0B] text-sm font-semibold rounded-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {outOfStock
                    ? 'Bundle Out of Stock'
                    : `Add Bundle to Bag · ${formatBDT(combo.discountedPrice * quantity)}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
