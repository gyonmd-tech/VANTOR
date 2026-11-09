import Decimal from 'decimal.js';

const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
type Input = string | number | Decimal | Quantity;
const QTY_DP = 4;

const toDecimal = (v: Input): Decimal => {
  if (v instanceof Quantity) return v.raw;
  if (typeof v === 'number' && !Number.isFinite(v)) throw new RangeError('Quantity must be finite');
  return new D(v);
};

/**
 * Immutable quantity with up to 4 decimals (numeric(18,4) in DB).
 * Stock is always stored in the product's base UoM; use `toBase`/`fromBase` for conversion.
 */
export class Quantity {
  private constructor(readonly raw: Decimal) {}

  static of(v: Input): Quantity {
    return new Quantity(toDecimal(v).toDecimalPlaces(QTY_DP));
  }
  static zero(): Quantity {
    return new Quantity(new D(0));
  }

  /** Convert a quantity in a transaction UoM to base UoM, e.g. 2 DUS × 48 = 96 PCS. */
  toBase(factorToBase: Input): Quantity {
    const f = toDecimal(factorToBase);
    if (f.lte(0)) throw new RangeError('UoM factor must be positive');
    return Quantity.of(this.raw.times(f));
  }
  /** Convert a base-UoM quantity to a transaction UoM, e.g. 96 PCS ÷ 48 = 2 DUS. */
  fromBase(factorToBase: Input): Quantity {
    const f = toDecimal(factorToBase);
    if (f.lte(0)) throw new RangeError('UoM factor must be positive');
    return Quantity.of(this.raw.dividedBy(f));
  }

  plus(o: Input): Quantity {
    return Quantity.of(this.raw.plus(toDecimal(o)));
  }
  minus(o: Input): Quantity {
    return Quantity.of(this.raw.minus(toDecimal(o)));
  }
  /** Multiply by a plain number (e.g. a count), kept at 4 decimals. */
  times(n: Input): Quantity {
    return Quantity.of(this.raw.times(toDecimal(n)));
  }
  negate(): Quantity {
    return Quantity.of(this.raw.negated());
  }
  abs(): Quantity {
    return Quantity.of(this.raw.abs());
  }
  static min(a: Quantity, b: Quantity): Quantity {
    return a.raw.lte(b.raw) ? a : b;
  }
  lessThan(o: Input): boolean {
    return this.raw.lessThan(toDecimal(o));
  }
  isZero(): boolean {
    return this.raw.isZero();
  }
  isNegative(): boolean {
    return this.raw.isNegative() && !this.raw.isZero();
  }
  isPositive(): boolean {
    return this.raw.isPositive() && !this.raw.isZero();
  }
  greaterThan(o: Input): boolean {
    return this.raw.greaterThan(toDecimal(o));
  }
  equals(o: Input): boolean {
    return this.raw.equals(toDecimal(o));
  }
  toString(): string {
    return this.raw.toFixed(QTY_DP);
  }
  toJSON(): string {
    return this.toString();
  }
}
