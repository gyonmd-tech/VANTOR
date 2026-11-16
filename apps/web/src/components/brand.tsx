import clsx from 'clsx';

/**
 * Vantor logo from the brand kit (never retyped). Light surfaces use the flat/primary art,
 * the dark theme swaps to the reversed art. Ratios: logo 929×156, symbol 320×156.
 */
export function VantorLogo({ height = 24, variant = 'flat', className }: { height?: number; variant?: 'flat' | 'primary'; className?: string }) {
  const width = Math.round((height * 929) / 156);
  return (
    <span className={clsx('inline-flex', className)} style={{ height }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/brand/vantor-logo-${variant}.svg`} alt="Vantor" width={width} height={height} className="brand-light" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/vantor-logo-reversed.svg" alt="Vantor" width={width} height={height} className="brand-dark" />
    </span>
  );
}

export function VantorSymbol({ height = 20, className }: { height?: number; className?: string }) {
  const width = Math.round((height * 320) / 156);
  return (
    <span className={clsx('inline-flex', className)} style={{ height }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/vantor-symbol-flat.svg" alt="Vantor" width={width} height={height} className="brand-light" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/vantor-symbol-reversed.svg" alt="Vantor" width={width} height={height} className="brand-dark" />
    </span>
  );
}

/**
 * Asisten AI mark (v0.10.2, kanvas "Logo Asisten AI"): an indigo speech bubble with a lime
 * four-point spark. `dark` = white bubble + indigo spark, for dark surfaces (Kantor 3D narrator).
 */
export function AiMark({ size = 24, variant = 'light', className, title }: { size?: number; variant?: 'light' | 'dark'; className?: string; title?: string }) {
  const bubble = variant === 'dark' ? '#FFFFFF' : '#4338CA';
  const spark = variant === 'dark' ? '#4338CA' : '#A3D30F';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={clsx('shrink-0', className)} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <path d="M6 2h12a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-6l-5 4v-4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z" fill={bubble} />
      <path d="M12 4.8l1.5 3.7 3.7 1.5-3.7 1.5L12 15.2l-1.5-3.7L6.8 10l3.7-1.5z" fill={spark} />
    </svg>
  );
}
