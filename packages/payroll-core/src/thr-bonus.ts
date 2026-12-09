import { Money } from '@vantor/domain-kit';
import { TARIFFS_2026, terCategory, type PtkpStatus, type Tariffs } from './tariffs.js';
import { pph21Ter, roundRp } from './tax.js';
import type { Payslip, PayslipLine, TaxMethod } from './payslip.js';

/**
 * THR & bonus (spec 2026-11-28 v0.12.3, T4–T7). Pure — every figure comes from the input.
 */
const m = (v: number | string | Money) => (v instanceof Money ? v : Money.of(v));

/** THR (Permenaker 6/2016): < 1 month none; 1–12 months prorata (months ÷ 12 × wage); ≥ 12 months one month's wage. */
export function thrAmount(i: { tenureMonths: number; monthlyWage: number | string }): Money {
  const wage = m(i.monthlyWage);
  if (i.tenureMonths < 1 || !wage.greaterThan(0)) return Money.zero();
  if (i.tenureMonths >= 12) return roundRp(wage);
  return roundRp(wage.times(i.tenureMonths).dividedBy(12));
}

/** Average monthly wage of a daily worker from the months that have pay (up to the last 12). */
export function averageMonthly(monthTotals: (number | string)[]): Money {
  const xs = monthTotals.map((x) => m(x)).filter((x) => x.greaterThan(0)).slice(-12);
  if (!xs.length) return Money.zero();
  return roundRp(Money.sum(xs).dividedBy(xs.length));
}

/** Bonus × months of pay (per grade), from a minimum tenure. */
export function multipleBonus(i: { basic: number | string; multiple: number; tenureMonths: number; minTenureMonths: number }): Money {
  if (i.tenureMonths < i.minTenureMonths || i.multiple <= 0) return Money.zero();
  return roundRp(m(i.basic).times(i.multiple));
}

/** Perfect-attendance bonus: the fixed amount when the period had no absence (and, if required, no late minutes). */
export function attendanceBonus(i: { absent: number; lateMinutes: number; amount: number | string; noLate: boolean; workdays: number }): Money {
  if (i.workdays <= 0 || i.absent > 0 || (i.noLate && i.lateMinutes > 0)) return Money.zero();
  return roundRp(m(i.amount));
}

/** Sales incentive with marginal tiers: each slice of revenue earns its own rate (`from` = lower bound of the slice). */
export function salesIncentive(i: { revenue: number | string; tiers: { from: number; pct: number }[] }): Money {
  const revenue = m(i.revenue);
  const tiers = [...i.tiers].sort((a, b) => a.from - b.from);
  let total = Money.zero();
  for (let k = 0; k < tiers.length; k++) {
    const lo = Money.of(tiers[k]!.from);
    const hi = tiers[k + 1] ? Money.of(tiers[k + 1]!.from) : null;
    if (!revenue.greaterThan(lo.raw.toString())) break;
    const top = hi && revenue.greaterThan(hi.raw.toString()) ? hi : revenue;
    total = total.plus(top.minus(lo).percent(tiers[k]!.pct));
  }
  return roundRp(total);
}

/**
 * PPh 21 on irregular pay paid apart from the month's salary (Q7): TER(regular + extra) − TER(regular).
 * Gross-up: the allowance is the extra tax it itself causes (fixed point).
 */
export function irregularTax(i: { regularTaxable: number | string | Money; extraTaxable: number | string | Money; ptkp: PtkpStatus; method: TaxMethod; hasNpwp?: boolean; tariffs?: Tariffs }): { pph: Money; allowance: Money; rate: number } {
  const t = i.tariffs ?? TARIFFS_2026;
  const cat = terCategory(i.ptkp);
  const reg = m(i.regularTaxable);
  const base = pph21Ter(reg, cat, t).tax;
  const due = (extra: Money) => {
    const r = pph21Ter(reg.plus(extra), cat, t);
    let d = r.tax.minus(base);
    if (i.hasNpwp === false && t.noNpwpSurcharge > 0 && d.greaterThan(0)) d = roundRp(d.percent(100 + t.noNpwpSurcharge));
    return { d: d.isNegative() ? Money.zero() : d, rate: r.rate };
  };
  const x = m(i.extraTaxable);
  if (i.method !== 'GROSS_UP') {
    const r = due(x);
    return { pph: r.d, allowance: Money.zero(), rate: r.rate };
  }
  let a = Money.zero();
  let rate = 0;
  for (let k = 0; k < 40; k++) {
    const r = due(x.plus(a));
    rate = r.rate;
    if (r.d.equals(a)) break;
    a = r.d;
  }
  return { pph: a, allowance: a, rate };
}

/**
 * A THR/bonus "payslip": the items, the tax allowance (gross-up), PPh 21 by Q7, and loan instalments of
 * someone leaving (no net floor, T8). Same shape as a salary payslip, so runs, payments and slips reuse it.
 */
export function irregularSlip(i: {
  items: { code: string; label: string; amount: number | string; note?: string }[];
  regularTaxable: number | string;
  tax: { method: TaxMethod; ptkp: PtkpStatus; hasNpwp?: boolean };
  installments?: { ref: string; label: string; amount: number | string }[];
  tariffs?: Tariffs;
}): Payslip {
  const lines: PayslipLine[] = [];
  const warnings: string[] = [];
  let gross = Money.zero();
  for (const it of i.items) {
    const a = roundRp(m(it.amount));
    if (a.isZero()) continue;
    lines.push({ code: it.code, label: it.label, kind: 'EARNING', amount: a.toString(), note: it.note });
    gross = gross.plus(a);
  }
  const tax = irregularTax({ regularTaxable: i.regularTaxable, extraTaxable: gross, ptkp: i.tax.ptkp, method: i.tax.method, hasNpwp: i.tax.hasNpwp, tariffs: i.tariffs });
  if (!tax.allowance.isZero()) lines.push({ code: 'TUNJ_PPH21', label: 'Tunjangan PPh 21', kind: 'EARNING', amount: tax.allowance.toString(), note: 'gross-up' });
  if (!tax.pph.isZero()) lines.push({ code: 'PPH21', label: 'PPh 21', kind: 'DEDUCTION', amount: tax.pph.toString(), note: `selisih TER (${String(tax.rate).replace('.', ',')}% atas gaji + ${gross.isZero() ? '0' : 'THR/bonus'})` });
  const total = gross.plus(tax.allowance);
  let net = total.minus(tax.pph);
  const deferred: Payslip['deferred'] = [];
  for (const inst of i.installments ?? []) {
    const want = roundRp(m(inst.amount));
    const take = net.isNegative() ? Money.zero() : want.greaterThan(net.raw.toString()) ? net : want;
    if (!take.isZero()) lines.push({ code: `CICIL:${inst.ref}`, label: inst.label, kind: 'DEDUCTION', amount: take.toString() });
    if (!want.minus(take).isZero()) deferred.push({ ref: inst.ref, label: inst.label, amount: want.minus(take).toString() });
    net = net.minus(take);
  }
  if (deferred.length) warnings.push('Sisa cicilan karyawan keluar belum tertutup — tetap jadi piutang karyawan.');
  return {
    lines,
    earnings: gross.toString(),
    taxableGross: total.toString(),
    pph21: tax.pph.toString(),
    pph21Rate: null,
    taxAllowance: tax.allowance.toString(),
    bpjsEmployee: '0.00',
    bpjsEmployer: '0.00',
    pensionContribution: '0.00',
    deductions: total.minus(net).toString(),
    net: net.toString(),
    employerCost: total.toString(),
    deferred,
    warnings,
  };
}
