interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showTagline?: boolean;
}

export function BrandMark({ size = 'md', showWordmark = true, showTagline = false }: BrandMarkProps) {
  const circleSizes = {
    sm: 'w-9 h-9',
    md: 'w-11 h-11',
    lg: 'w-20 h-20',
  };

  return (
    <span className="inline-flex items-center gap-3 shrink-0 select-none">
      <span
        className={`theme-keep-dark ${circleSizes[size]} rounded-full overflow-hidden border border-[#D4AF37]/60 bg-[#0B0B0B] shrink-0 flex items-center justify-center`}
      >
        <img
          src="/assets/aistudio/brelvano-crest.png"
          alt="Brelvano Crest"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </span>
      {showWordmark && (
        <span className="inline-flex flex-col leading-none">
          <span
            className={`font-display font-semibold tracking-wide text-white whitespace-nowrap ${
              size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-lg' : 'text-xl'
            }`}
          >
            Brelvano
          </span>
          {showTagline && (
            <span className="mt-1 text-[10px] tracking-[0.22em] text-[#D4AF37] uppercase whitespace-nowrap">
              Wear Better. Live Bolder.
            </span>
          )}
        </span>
      )}
    </span>
  );
}
