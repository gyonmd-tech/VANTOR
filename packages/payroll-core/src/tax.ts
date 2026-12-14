import { Money } from '@vantor/domain-kit';
import { bracketRate, ptkpAmount, terCategory, TARIFFS_2026, type PtkpStatus, type Tariffs, type TerCategory } from './tariffs.js';

type Amount = Money | string | number;
const M = (v: Amount) => Money.of(v instanceof Money ? v : v);
/** Rupiah amounts are whole; tax is rounded down (never withhold more than due). */
export const floorRp = (m: Money): Money => Money.of(m.raw.floor());
export const roundRp = (m: Money): Money => m.round(0);
const num = (m: Money) => m.raw.toNumber();

/** Monthly PPh 21 with the effective rate (TER) on the month's gross (PP 58/2023 Pasal 2). */
export function pph21Ter(gross: Amount, category: TerCategory, t: Tariffs = TARIFFS_2026): { rate: number; tax: Money } {
  const g = M(gross);
  if (g.isNegative() || g.isZero()) return { rate: 0, tax: Money.zero() };
  const rate = bracketRate(t.ter[category], num(g));
  return { rate, tax: floorRp(g.percent(rate)) };
}

/** PPh 21 for a daily-paid worker: daily TER on each day's gross, summed. */
export function pph21Daily(dailyGross: Amount[], t: Tariffs = TARIFFS_2026): { tax: Money; perDay: { gross: Money; rate: number; tax: Money }[] } {
  const perDay = dailyGross.map((d) => {
    const g = M(d);
    if (num(g) > t.terDailyMax) {
      // Above the daily ceiling: Pasal 17 on the gross annualised over 360 days, back to one day.
      const annual = pasal17(g.times(360), t);
      return { gross: g, rate: -1, tax: floorRp(annual.dividedBy(360)) };
    }
    const rate = bracketRate(t.terDaily, num(g));
    return { gross: g, rate, tax: floorRp(g.percent(rate)) };
  });
  return { tax: Money.sum(perDay.map((d) => d.tax)), perDay };
}

/** Progressive Pasal 17 tax on annual taxable income (PKP). */
export function pasal17(pkp: Amount, t: Tariffs = TARIFFS_2026): Money {
  let left = M(pkp);
  if (left.isNegative() || left.isZero()) return Money.zero();
  let prev = 0;
  let tax = Money.zero();
  for (const b of t.pasal17) {
    const width = b.upTo === null ? left : Money.of(Math.min(num(left), b.upTo - prev));
    if (width.isNegative() || width.isZero()) break;
    tax = tax.plus(width.percent(b.rate));
    left = left.minus(width);
    if (b.upTo === null || left.isZero()) break;
    prev = b.upTo;
  }
  return floorRp(tax);
}

export type AnnualInput = {
  /** Taxable gross for the whole tax period (incl. employer BPJS Kesehatan, JKK, JKM, tax allowance). */
  grossYear: Amount;
  /** Employee JHT + JP contributions paid in the period (deductible). */
  pensionContribYear: Amount;
  /** Months in the tax period (12 for a full year; fewer for someone who joined or left). */
  months: number;
  ptkp: PtkpStatus;
  /** PPh 21 already withheld Jan–Nov (or until the month before leaving). */
  withheld: Amount;
  /** Neto and PPh 21 from earlier employers this year (their 1721-A1, R6). */
  priorNeto?: Amount;
  priorWithheld?: Amount;
};

/**
 * PPh owed to this employer after crediting earlier employers' tax. Never negative: an earlier employer's
 * over-withholding is not refunded by this employer (only what this employer withheld can come back).
 */
export function owedAfterPrior(taxYear: Money, priorWithheld: Money): Money {
  const r = taxYear.minus(priorWithheld);
  return r.isNegative() ? Money.zero() : r;
}

export type AnnualResult = {
  biayaJabatan: Money;
  neto: Money;
  ptkp: Money;
  pkp: Money;
  taxYear: Money;
  due: Money;
};

/**
 * PPh 21 for the last month of the tax period (December, or the month the employee leaves):
 * the whole year's tax under Pasal 17 minus what TER already withheld. `due` may be negative
 * (overpaid → refunded to the employee in that month).
 */
export function pph21Annual(a: AnnualInput, t: Tariffs = TARIFFS_2026): AnnualResult {
  const gross = M(a.grossYear);
  const bjCap = Math.min(t.biayaJabatan.maxYear, t.biayaJabatan.maxMonth * a.months);
  const bj = roundRp(Money.of(Math.min(num(gross.percent(t.biayaJabatan.rate)), bjCap)));
  const neto = gross.minus(bj).minus(M(a.pensionContribYear));
  const ptkp = Money.of(ptkpAmount(a.ptkp, t));
  const raw = neto.plus(M(a.priorNeto ?? 0)).minus(ptkp);
  const pkp = raw.isNegative() ? Money.zero() : Money.of(raw.raw.dividedBy(1000).floor().times(1000));
  const taxYear = pasal17(pkp, t);
  return {
    biayaJabatan: bj,
    neto: roundRp(neto),
    ptkp,
    pkp,
    taxYear,
    due: owedAfterPrior(taxYear, M(a.priorWithheld ?? 0)).minus(M(a.withheld)),
  };
}

/**
 * Gross-up (company bears the tax): the tax allowance A such that A = TER(base + A) × (base + A).
 * Iterates to a fixed point; at a bracket edge it settles on the larger value so the employee's
 * net pay is never reduced by tax.
 */
export function grossUpTer(base: Amount, category: TerCategory, t: Tariffs = TARIFFS_2026): { allowance: Money; rate: number; iterations: number } {
  const b = M(base);
  let a = Money.zero();
  let seen = new Set<string>();
  for (let i = 1; i <= 30; i++) {
    const { rate, tax } = pph21Ter(b.plus(a), category, t);
    if (tax.equals(a)) return { allowance: a, rate, iterations: i };
    const key = tax.toString();
    if (seen.has(key)) {
      const higher = tax.greaterThan(a) ? tax : a;
      const r = pph21Ter(b.plus(higher), category, t);
      return { allowance: r.tax.greaterThan(higher) ? r.tax : higher, rate: r.rate, iterations: i };
    }
    seen.add(key);
    a = tax;
  }
  seen = new Set();
  return { allowance: a, rate: pph21Ter(b.plus(a), category, t).rate, iterations: 30 };
}

export { terCategory };
