import { DomainError, Money, Quantity } from '@vantor/domain-kit';
import type { SoApprovalReason, SoStatus } from '@vantor/contracts';

/** Pure sales rules (spec m5-sales). No I/O. */

/** Net price per unit after the promo % and the manual discount % (applied in that order), 4 decimals. */
export function netPrice(listPrice: string, promoPct: string, discPct: string): string {
  return Money.of(listPrice)
    .times(Money.of(1).minus(Money.of(promoPct).dividedBy(100)))
    .times(Money.of(1).minus(Money.of(discPct).dividedBy(100)))
    .raw.toDecimalPlaces(4)
    .toFixed(4);
}

export function lineAmount(net: string, qty: string): string {
  return Money.of(net).times(qty).round().toString();
}

/** Document totals; prices may include VAT (company tax setting). */
export function totals(amounts: string[], vat: { vatRate: string; pricesIncludeVat: boolean }): { subtotal: string; vatAmount: string; total: string } {
  const sum = Money.sum(amounts.map((a) => Money.of(a))).round();
  const rate = Money.of(vat.vatRate).dividedBy(100);
  if (vat.pricesIncludeVat) {
    const subtotal = sum.dividedBy(Money.of(1).plus(rate)).round();
    return { subtotal: subtotal.toString(), vatAmount: sum.minus(subtotal).toString(), total: sum.toString() };
  }
  const vatAmount = sum.times(rate).round();
  return { subtotal: sum.toString(), vatAmount: vatAmount.toString(), total: sum.plus(vatAmount).toString() };
}

export type CreditCheck = {
  creditLimit: string;
  termDays: number;
  /** Open AR (incl. credit notes) + confirmed SOs not invoiced yet. */
  exposure: string;
  /** This SO's total. */
  orderTotal: string;
  /** Days past due of the oldest open invoice (≤ 0 when none overdue). */
  oldestOverdueDays: number;
  overdueThreshold: number;
  maxDiscountPct: number;
  discounts: { label: string; pct: string }[];
  /** M6: pays on delivery — nothing is sold on credit, so the limit does not apply. */
  cod?: boolean;
};

/** SAL-R02..R04: why an SO needs the sales manager (empty → confirm at once). */
export function approvalReasons(c: CreditCheck): { code: SoApprovalReason; detail: string }[] {
  const out: { code: SoApprovalReason; detail: string }[] = [];
  const after = Money.of(c.exposure).plus(c.orderTotal);
  if (!c.cod && c.termDays > 0 && after.greaterThan(c.creditLimit)) {
    out.push({ code: 'CREDIT_LIMIT', detail: `Eksposur ${after.format()} > limit ${Money.of(c.creditLimit).format()}` });
  }
  if (c.oldestOverdueDays > c.overdueThreshold) {
    out.push({ code: 'OVERDUE', detail: `Faktur tertua lewat jatuh tempo ${c.oldestOverdueDays} hari (> ${c.overdueThreshold})` });
  }
  const over = c.discounts.filter((d) => Number(d.pct) > c.maxDiscountPct);
  if (over.length) {
    out.push({ code: 'DISCOUNT', detail: `${over.map((d) => `${d.label} ${Number(d.pct)}%`).join(', ')} > wewenang ${c.maxDiscountPct}%` });
  }
  return out;
}

export function dueDate(invoiceDate: string, termDays: number): string {
  return new Date(Date.parse(`${invoiceDate}T00:00:00Z`) + termDays * 86_400_000).toISOString().slice(0, 10);
}

/** SO status from shipped/accepted quantities (bonus lines count like any line). */
export function soStatusAfterDelivery(lines: { qty: string; qtyShipped: string }[]): SoStatus {
  const all = lines.every((l) => !Quantity.of(l.qtyShipped).raw.lessThan(Quantity.of(l.qty).raw));
  const any = lines.some((l) => Quantity.of(l.qtyShipped).isPositive());
  return all ? 'DELIVERED' : any ? 'PARTIAL' : 'CONFIRMED';
}

export function deliveryOutcome(lines: { qty: string; qtyAccepted: string }[]): 'DELIVERED' | 'PARTIAL' | 'REJECTED' {
  const accepted = lines.reduce((s, l) => s.plus(l.qtyAccepted), Quantity.zero());
  if (accepted.isZero()) return 'REJECTED';
  return lines.every((l) => Quantity.of(l.qtyAccepted).equals(l.qty)) ? 'DELIVERED' : 'PARTIAL';
}

/** SAL-R08: what can still go on a delivery for a line. */
export function remainingToShip(line: { qty: string; qtyShipped: string }): string {
  const r = Quantity.of(line.qty).minus(line.qtyShipped);
  return r.isNegative() ? '0.0000' : r.toString();
}

export type OpenAr = { id: string; outstanding: string; dueDate: string; docDate: string };

/**
 * SAL-R06: allocate a receipt. Credit notes (negative) are used first, then invoices by due date
 * (oldest first). Returns the allocations; the amounts sum to `amount` or throws when the open
 * invoices are not enough.
 */
export function allocateOldestFirst(items: OpenAr[], amount: string): { id: string; amount: string }[] {
  const credits = items.filter((i) => Money.of(i.outstanding).isNegative());
  const invoices = items.filter((i) => Money.of(i.outstanding).greaterThan(0)).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.docDate.localeCompare(b.docDate));
  let available = Money.of(amount);
  const out: { id: string; amount: string }[] = [];
  for (const c of credits) {
    out.push({ id: c.id, amount: c.outstanding });
    available = available.minus(c.outstanding);
  }
  for (const inv of invoices) {
    if (!available.greaterThan(0)) break;
    const take = available.lessThan(inv.outstanding) ? available : Money.of(inv.outstanding);
    out.push({ id: inv.id, amount: take.round().toString() });
    available = available.minus(take);
  }
  if (available.greaterThan(0)) throw new DomainError('SAL_OVERPAYMENT', `Pembayaran melebihi tagihan terbuka sebesar ${available.format()}`);
  // Credit notes not needed in full are trimmed so the allocations equal the cash received.
  return out.filter((a) => !Money.of(a.amount).isZero());
}

/** Allocations must sum to the receipt and each stay within its item's outstanding (same sign). */
export function checkAllocations(items: Map<string, string>, allocs: { arItemId: string; amount: string }[], amount: string): void {
  let sum = Money.zero();
  for (const a of allocs) {
    const out = items.get(a.arItemId);
    if (out === undefined) throw new DomainError('SAL_AR_ITEM_NOT_FOUND', 'Ada faktur yang tidak ditemukan atau sudah lunas');
    const o = Money.of(out);
    const v = Money.of(a.amount);
    if (v.isZero() || o.isNegative() !== v.isNegative()) throw new DomainError('SAL_ALLOCATION_INVALID', 'Nilai alokasi harus searah dengan sisa faktur/nota kredit');
    const absO = o.isNegative() ? Money.zero().minus(o) : o;
    const absV = v.isNegative() ? Money.zero().minus(v) : v;
    if (absV.greaterThan(absO)) throw new DomainError('SAL_OVER_ALLOCATION', `Alokasi ${v.format()} melebihi sisa ${o.format()}`);
    sum = sum.plus(v);
  }
  if (!sum.equals(Money.of(amount).round())) throw new DomainError('SAL_ALLOCATION_MISMATCH', `Total alokasi ${sum.format()} harus sama dengan uang diterima ${Money.of(amount).format()}`);
}

/** SAL-R10: deposit vs what the salesman collected in cash. */
export function depositShortage(expectedCash: string, receivedCash: string): string {
  const s = Money.of(expectedCash).minus(receivedCash);
  if (s.isNegative()) throw new DomainError('SAL_DEPOSIT_EXCESS', 'Uang disetor lebih besar dari tagihan tunai yang dipilih');
  return s.round().toString();
}
