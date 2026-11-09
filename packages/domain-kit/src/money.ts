import Decimal from 'decimal.js';

/** Configured once: 34 significant digits, half-up rounding (standard for IDR invoices). */
const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
type Input = string | number | Decimal | Money;

const toDecimal = (v: Input): Decimal => {
  if (v instanceof Money) return v.raw;
  if (typeof v === 'number' && !Number.isFinite(v)) throw new RangeError('Money must be finite');
  return new D(v);
};

/**
 * Immutable monetary amount in IDR. Never use `number` for money (docs/foundation/07 §2).
 * Intermediate results keep full precision; call `round()` at the end of a line calculation.
 */
export class Money {
  private constructor(readonly raw: Decimal) {}

  static of(v: Input): Money {
    return new Money(toDecimal(v));
  }
  static zero(): Money {
    return new Money(new D(0));
  }
  static sum(items: Money[]): Money {
    return items.reduce((acc, m) => acc.plus(m), Money.zero());
  }

  plus(o: Input): Money {
    return new Money(this.raw.plus(toDecimal(o)));
  }
  minus(o: Input): Money {
    return new Money(this.raw.minus(toDecimal(o)));
  }
  times(factor: Input): Money {
    return new Money(this.raw.times(toDecimal(factor)));
  }
  dividedBy(divisor: Input): Money {
    const d = toDecimal(divisor);
    if (d.isZero()) throw new RangeError('Division by zero');
    return new Money(this.raw.dividedBy(d));
  }
  /** Percentage of this amount, e.g. `percent(11)` for 11%. */
  percent(p: Input): Money {
    return this.times(toDecimal(p).dividedBy(100));
  }
  /** Round to `dp` decimals (default 2), half-up. */
  round(dp = 2): Money {
    return new Money(this.raw.toDecimalPlaces(dp, Decimal.ROUND_HALF_UP));
  }

  isZero(): boolean {
    return this.raw.isZero();
  }
  isNegative(): boolean {
    return this.raw.isNegative() && !this.raw.isZero();
  }
  equals(o: Input): boolean {
    return this.raw.equals(toDecimal(o));
  }
  greaterThan(o: Input): boolean {
    return this.raw.greaterThan(toDecimal(o));
  }
  lessThan(o: Input): boolean {
    return this.raw.lessThan(toDecimal(o));
  }

  /** Fixed 2-decimal string, the wire/DB format ("12500.00"). */
  toString(): string {
    return this.raw.toFixed(2);
  }
  toJSON(): string {
    return this.toString();
  }
  /** Display format for Indonesian UI: "Rp 1.250.000" (2 decimals only if non-integer). */
  format(): string {
    const r = this.round();
    const fixed = r.raw.isInteger() ? r.raw.toFixed(0) : r.raw.toFixed(2);
    const [int = '0', frac] = fixed.replace('-', '').split('.');
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${r.isNegative() ? '-' : ''}Rp ${grouped}${frac ? ',' + frac : ''}`;
  }
}
