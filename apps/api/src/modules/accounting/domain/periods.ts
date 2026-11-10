import { Money } from '@vantor/domain-kit';
import type { AccountType, ApBucket } from '@vantor/contracts';

/** Fiscal periods are calendar months (ADR-018). */
export type Ym = { year: number; month: number };

export function periodOf(date: string): Ym {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}
export function nextPeriod(p: Ym): Ym {
  return p.month === 12 ? { year: p.year + 1, month: 1 } : { year: p.year, month: p.month + 1 };
}
export function prevPeriod(p: Ym): Ym {
  return p.month === 1 ? { year: p.year - 1, month: 12 } : { year: p.year, month: p.month - 1 };
}
export function ymKey(p: Ym): string {
  return `${p.year}-${String(p.month).padStart(2, '0')}`;
}
export function firstDay(p: Ym): string {
  return `${ymKey(p)}-01`;
}
export function lastDay(p: Ym): string {
  const d = new Date(Date.UTC(p.year, p.month, 0));
  return d.toISOString().slice(0, 10);
}
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export function periodLabel(p: Ym): string {
  return `${MONTHS[p.month - 1]} ${p.year}`;
}
export function compareYm(a: Ym, b: Ym): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/**
 * ADR-018 §3: where a journal dated `date` lands. If its period is closed it moves to the first day
 * of the first open period after it, with `redirectedFrom` set.
 */
export function landingDate(date: string, isClosed: (p: Ym) => boolean): { date: string; redirectedFrom: string | null } {
  let p = periodOf(date);
  if (!isClosed(p)) return { date, redirectedFrom: null };
  const from = ymKey(p);
  for (let i = 0; i < 240 && isClosed(p); i++) p = nextPeriod(p);
  return { date: firstDay(p), redirectedFrom: from };
}

/** Balance in the account's normal direction: debit-normal for assets & expenses. */
export function normalBalance(type: AccountType, debit: string | Money, credit: string | Money): Money {
  const d = Money.of(debit);
  const c = Money.of(credit);
  return type === 'ASSET' || type === 'EXPENSE' ? d.minus(c) : c.minus(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Due-date bucket for the AP list (Q2). */
export function apBucket(dueDate: string, today: string): ApBucket {
  const d = daysBetween(today, dueDate);
  if (d < 0) return 'OVERDUE';
  if (d <= 7) return 'WEEK';
  if (d <= 30) return 'MONTH';
  return 'LATER';
}

/** Aging column by days past due (0 or less = current). */
export function agingColumn(daysOverdue: number): 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'over90' {
  if (daysOverdue <= 0) return 'current';
  if (daysOverdue <= 30) return 'd1_30';
  if (daysOverdue <= 60) return 'd31_60';
  if (daysOverdue <= 90) return 'd61_90';
  return 'over90';
}

/**
 * ACC-R08: allocations must not exceed what is outstanding (same sign as the item), and the
 * cash out = allocated + fee − discount must not be negative.
 */
export function checkAllocation(outstanding: string, amount: string): string | null {
  const o = Money.of(outstanding);
  const a = Money.of(amount);
  if (a.isZero()) return 'Nilai tidak boleh 0';
  if (o.isNegative() !== a.isNegative()) return o.isNegative() ? 'Nota debit dialokasikan sebagai nilai minus' : 'Nilai tidak boleh minus';
  const absO = o.isNegative() ? Money.zero().minus(o) : o;
  const absA = a.isNegative() ? Money.zero().minus(a) : a;
  if (absA.greaterThan(absO)) return `Melebihi sisa ${o.toString()}`;
  return null;
}
