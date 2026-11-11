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
