import { Eye, Heart, ShoppingBag, Star } from 'lucide-react';
import { formatBDT } from '../../shared/commerce';
import type { Category, Product } from '../../shared/types';
import { SafeImage } from '../SafeImage';

interface ProductCardProps {
  product: Product;
  category?: Category;
  isWishlisted: boolean;
  onOpenProduct: (slug: string) => void;
  onToggleWishlist: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
  onQuickView?: (product: Product) => void;
}

export function ProductCard({
  product,
  category,
  isWishlisted,
  onOpenProduct,
  onToggleWishlist,
  onQuickAdd,
  onQuickView,
}: ProductCardProps) {
  const uniqueColors = Array.from(
    new Map(product.variants.map((v) => [v.color, v.colorHex])).entries(),
  );
  const totalStock = product.variants.reduce((sum, v) => sum + (v.available ? v.stock : 0), 0);
  const discountPct =
    product.regularPrice > product.discountedPrice
      ? Math.round(((product.regularPrice - product.discountedPrice) / product.regularPrice) * 100)
      : 0;

  return (
    <article className="product-card group flex flex-col bg-[#141414] border border-white/10 hover:border-[#D4AF37]/60 transition-all duration-200 hover:-translate-y-0.5 rounded-sm overflow-hidden">
      <div className="product-image relative w-full h-auto aspect-auto bg-transparent overflow-hidden">
        <a
          href={`/product/${product.slug}`}
          onClick={(e) => {
            e.preventDefault();
            onOpenProduct(product.slug);
          }}
          aria-label={`View ${product.name}`}
          className="block w-full h-auto text-left"
        >
          <SafeImage
            src={product.images[0]}
            alt={product.name}
            className="block w-full h-auto object-contain object-center transition-transform duration-300 group-hover:scale-[1.03]"
          />
        </a>

        <div className="absolute top-3 right-3 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onToggleWishlist(product)}
            aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors border ${
              isWishlisted
                ? 'bg-[#D4AF37] border-[#D4AF37] text-[#0B0B0B]'
                : 'theme-keep-dark bg-[#0B0B0B]/80 border-white/15 text-white hover:border-[#D4AF37] hover:text-[#D4AF37]'
            }`}
          >
            <Heart className="w-4 h-4" fill={isWishlisted ? 'currentColor' : 'none'} />
          </button>

          {onQuickView && (
            <button
              type="button"
              onClick={() => onQuickView(product)}
              aria-label={`Quick view ${product.name}`}
              title="Quick View"
              className="theme-keep-dark w-10 h-10 rounded-full flex items-center justify-center transition-colors border bg-[#0B0B0B]/80 border-white/15 text-white hover:border-[#D4AF37] hover:text-[#D4AF37]"
            >
              <Eye className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col flex-1 p-5">
        <div className="flex items-center justify-between gap-2 text-xs text-neutral-400 mb-1.5">
          <span className="truncate">{category?.name || product.subcategory}</span>
          {discountPct > 0 ? (
            <span className="text-[#D4AF37] tabular-nums shrink-0">Save {discountPct}%</span>
          ) : (
            <span className="shrink-0">{totalStock > 0 ? 'In Stock' : 'Sold Out'}</span>
          )}
        </div>

        <h3 className="font-display text-base font-semibold text-white leading-snug line-clamp-2 min-h-[2.75rem]">
          <a
            href={`/product/${product.slug}`}
            onClick={(e) => {
              e.preventDefault();
              onOpenProduct(product.slug);
            }}
            className="text-left hover:text-[#D4AF37] transition-colors block"
          >
            {product.name}
          </a>
        </h3>

        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5" aria-label="Available colors">
            {uniqueColors.slice(0, 4).map(([color, hex]) => (
              <span
                key={color}
                title={color}
                className="w-3.5 h-3.5 rounded-full border border-white/25"
                style={{ backgroundColor: hex }}
              />
            ))}
            {uniqueColors.length > 4 && (
              <span className="text-[11px] text-neutral-400">+{uniqueColors.length - 4}</span>
            )}
          </div>

          <div className="flex items-center gap-1 text-xs text-neutral-300 tabular-nums">
            <Star className="w-3.5 h-3.5 text-[#D4AF37]" fill="#D4AF37" />
            <span>{product.ratingAverage > 0 ? product.ratingAverage.toFixed(1) : 'New'}</span>
          </div>
        </div>

        <div className="mt-auto pt-4 border-t border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="font-mono text-base font-semibold text-white">
              {formatBDT(product.discountedPrice)}
            </span>
            {product.regularPrice > product.discountedPrice && (
              <span className="font-mono text-xs text-neutral-500 line-through">
                {formatBDT(product.regularPrice)}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={totalStock === 0}
            onClick={() => onQuickAdd(product)}
            aria-label={`Quick add ${product.name} to bag`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C1C1C] hover:bg-[#D4AF37] text-white hover:text-[#0B0B0B] border border-white/15 hover:border-[#D4AF37] transition-colors rounded-sm whitespace-nowrap shrink-0 disabled:opacity-40 disabled:pointer-events-none"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      </div>
    </article>
  );
}
