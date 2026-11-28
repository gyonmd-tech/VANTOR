import { Money } from '@vantor/domain-kit';
import { roundRp } from './tax.js';

/**
 * Kasbon & pinjaman (spec 2026-11-28 v0.12.2, LN-R01/R05): limits by tenure, instalment schedules
 * and deferrals. Pure — every figure comes from the input.
 */
export type LoanKind = 'KASBON' | 'PINJAMAN';

export type LoanRules = {
  /** Kasbon ≤ this % of basic pay. */
  kasbonPct: number;
  /** Kasbon requests per calendar year. */
  kasbonPerYear: number;
  /** Loan ceiling as a multiple of basic pay, by tenure (months) — the highest tier reached applies; multiple 0 = not allowed. */
  loanTiers: { minMonths: number; multiple: number }[];
  /** Longest loan tenor (months). */
  maxTenor: number;
  /** Deferral requests per calendar year, and months per request. */
  deferPerYear: number;
  deferMaxMonths: number;
};

export const DEFAULT_LOAN_RULES: LoanRules = {
  kasbonPct: 50,
  kasbonPerYear: 2,
  loanTiers: [
    { minMonths: 0, multiple: 0 },
    { minMonths: 12, multiple: 2 },
    { minMonths: 36, multiple: 4 },
  ],
  maxTenor: 12,
  deferPerYear: 2,
  deferMaxMonths: 2,
};

/** Whole months from `from` to `to` (YYYY-MM-DD), counting a month once its day is reached. */
export function tenureMonths(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = to.split('-').map(Number) as [number, number, number];
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}

export type LimitCheck = { ok: true; max: Money } | { ok: false; max: Money; reason: string };

/**
 * Whether a request fits the rules (LN-R01). `usedThisYear` = kasbon requests this year (kasbon) and
 * `activeOfKind` = loans of the same kind not yet paid off.
 */
export function checkLimit(i: { kind: LoanKind; amount: number | string; tenor: number; basic: number | string; tenure: number; usedThisYear: number; activeOfKind: number; rules?: LoanRules }): LimitCheck {
  const r = i.rules ?? DEFAULT_LOAN_RULES;
  const basic = Money.of(i.basic);
  const amount = Money.of(i.amount);
  const label = i.kind === 'KASBON' ? 'kasbon' : 'pinjaman';
  let max: Money;
  if (i.kind === 'KASBON') max = roundRp(basic.percent(r.kasbonPct));
  else {
    const tier = [...r.loanTiers].sort((a, b) => b.minMonths - a.minMonths).find((t) => i.tenure >= t.minMonths);
    max = roundRp(basic.times(tier?.multiple ?? 0));
  }
  const fail = (reason: string): LimitCheck => ({ ok: false, max, reason });
  if (!amount.greaterThan(0)) return fail('Jumlah harus lebih dari nol.');
  if (basic.isZero()) return fail('Gaji pokok belum ada di profil gaji.');
  if (i.activeOfKind > 0) return fail(`Masih ada ${label} yang berjalan. Lunasi dulu sebelum mengajukan lagi.`);
  if (i.kind === 'KASBON' && i.usedThisYear >= r.kasbonPerYear) return fail(`Kasbon sudah ${r.kasbonPerYear}× tahun ini.`);
  if (i.kind === 'PINJAMAN') {
    if (max.isZero()) return fail(`Pinjaman belum bisa diajukan pada masa kerja ${i.tenure} bulan.`);
    if (i.tenor < 1 || i.tenor > r.maxTenor) return fail(`Tenor 1–${r.maxTenor} bulan.`);
  }
  if (amount.greaterThan(max.raw.toString())) return fail(`Melebihi batas ${label}: maksimal ${max.format()}.`);
  return { ok: true, max };
}

export type LoanInstallment = { seq: number; dueMonth: string; amount: string };

const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

/** Instalments: principal ÷ tenor rounded to the rupiah, the difference in the last one (LN-R05). Kasbon = one instalment. */
export function schedule(i: { kind: LoanKind; amount: number | string; tenor: number; firstMonth: string }): LoanInstallment[] {
  const n = i.kind === 'KASBON' ? 1 : Math.max(1, i.tenor);
  const total = roundRp(Money.of(i.amount));
  const each = roundRp(total.dividedBy(n));
  const out: LoanInstallment[] = [];
  let left = total;
  for (let k = 1; k <= n; k++) {
    const amt = k === n ? left : each;
    out.push({ seq: k, dueMonth: addMonths(i.firstMonth, k - 1), amount: amt.toString() });
    left = left.minus(amt);
  }
  return out;
}

/** The first month instalments fall due: the month after the disbursement month. */
export function firstDueMonth(disbursedOn: string): string {
  return addMonths(disbursedOn.slice(0, 7), 1);
}

/** Pushes every not-yet-taken instalment due in or after `fromMonth` back by `months`. */
export function defer<T extends { dueMonth: string; status: string }>(items: T[], fromMonth: string, months: number): T[] {
  return items.map((it) => (it.status === 'JADWAL' && it.dueMonth >= fromMonth ? { ...it, dueMonth: addMonths(it.dueMonth, months) } : it));
}
