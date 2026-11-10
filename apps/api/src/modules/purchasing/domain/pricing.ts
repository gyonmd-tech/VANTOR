import { DomainError, Money, Quantity } from '@vantor/domain-kit';

/**
 * Pure purchase pricing (ADR-015) and matching rules (ADR-016). Money: Money (2 dp at the end of a
 * line); unit prices/costs: 4 dp; quantities: Quantity (4 dp).
 */

const dp4 = (m: Money) => m.raw.toDecimalPlaces(4).toFixed(4);

/** PUR-R08: tiered discounts applied in order: price × (1 − d1) × (1 − d2) × (1 − d3). */
export function netPrice(price: string, d1 = '0', d2 = '0', d3 = '0'): string {
  let m = Money.of(price);
  for (const d of [d1, d2, d3]) {
    const pct = Number(d);
    if (!(pct >= 0 && pct < 100)) throw new DomainError('PUR_INVALID_DISCOUNT', `Diskon ${d}% tidak valid`);
    m = m.times(Money.of(100).minus(d).dividedBy(100));
  }
  return dp4(m);
}

/** Line amount = net price × qty, rounded per line to Rupiah cents. */
export function lineAmount(net: string, qty: string): string {
  return Money.of(net).times(Quantity.of(qty).toString()).round().toString();
}

export type VatPolicy = { vatRate: string; pricesIncludeVat: boolean; isPkp: boolean };

/** Document totals. With prices incl. VAT the DPP is taken out of the gross; else VAT is added. */
export function documentTotals(amounts: string[], vat: Pick<VatPolicy, 'vatRate' | 'pricesIncludeVat'>): { subtotal: string; vatAmount: string; total: string } {
  const sum = Money.sum(amounts.map((a) => Money.of(a)));
  const rate = Money.of(vat.vatRate).dividedBy(100);
  if (vat.pricesIncludeVat) {
    const subtotal = sum.dividedBy(rate.plus(1)).round();
    return { subtotal: subtotal.toString(), vatAmount: sum.minus(subtotal).round().toString(), total: sum.round().toString() };
  }
  const vatAmount = sum.times(rate).round();
  return { subtotal: sum.round().toString(), vatAmount: vatAmount.toString(), total: sum.plus(vatAmount).round().toString() };
}

/**
 * PUR-R09: cost per BASE unit of a paid line. DPP per uom (VAT taken out when prices include it);
 * a PKP company claims input VAT, so VAT is not cost; a non-PKP company carries it in the cost.
 */
export function unitCostBase(net: string, factor: string, vat: VatPolicy): string {
  const rate = Money.of(vat.vatRate).dividedBy(100);
  let dpp = Money.of(net);
  if (vat.pricesIncludeVat) dpp = dpp.dividedBy(rate.plus(1));
  const cost = vat.isPkp ? dpp : dpp.times(rate.plus(1));
  if (!(Number(factor) > 0)) throw new RangeError('UoM factor must be positive');
  return dp4(cost.dividedBy(factor));
}

/** PUR-R03: the most a GR may still take for a line (in the line's unit). */
export function receiveLimit(ordered: string, alreadyReceived: string, tolerancePct: string): string {
  // The tolerance applies to the line's ordered qty: ordered × (1 + tol%) − already received.
  const max = Money.of(Quantity.of(ordered).toString()).times(Money.of(100).plus(tolerancePct).dividedBy(100));
  const left = Quantity.of(max.raw.toDecimalPlaces(4).toString()).minus(alreadyReceived);
  return left.isNegative() ? '0.0000' : left.toString();
}

export function assertWithin(qty: string, limit: string, label: string): void {
  if (Quantity.of(qty).greaterThan(limit)) {
    throw new DomainError('PUR_OVER_RECEIPT', `${label}: melebihi batas terima ${Quantity.of(limit).toString()} (sisa PO + toleransi supplier)`, { limit: Quantity.of(limit).toString() });
  }
}

/** ADR-016 §3: what a GR line can still be invoiced (in its unit). */
export function invoiceable(line: { qtyAccepted: string; qtyQuarantine: string; qtyReturned: string; qtyInvoiced: string }): string {
  const q = Quantity.of(line.qtyAccepted).plus(line.qtyQuarantine).minus(line.qtyReturned).minus(line.qtyInvoiced);
  return q.isNegative() ? '0.0000' : q.toString();
}

/** What a GR line can still be returned (in its unit). */
export function returnable(line: { qtyAccepted: string; qtyQuarantine: string; qtyReturned: string }): string {
  const q = Quantity.of(line.qtyAccepted).plus(line.qtyQuarantine).minus(line.qtyReturned);
  return q.isNegative() ? '0.0000' : q.toString();
}

/**
 * ADR-016 §4 / PUR-R05: 3-way match of one invoice line. Returns the reason it does not match,
 * or null when it matches (price within 1% of the PO net price and qty within what can be invoiced).
 */
export function matchLine(input: { invoiceNet: string; poNet: string; qty: string; invoiceable: string; tolerancePct: number }): string | null {
  const reasons: string[] = [];
  const po = Number(input.poNet);
  const inv = Number(input.invoiceNet);
  if (po > 0) {
    const diff = ((inv - po) / po) * 100;
    if (Math.abs(diff) > input.tolerancePct) reasons.push(`Harga ${diff > 0 ? '+' : ''}${diff.toFixed(2)}% dari PO`);
  } else if (inv > 0) {
    reasons.push('PO berharga 0');
  }
  if (Quantity.of(input.qty).greaterThan(input.invoiceable)) {
    reasons.push(`Qty melebihi yang bisa ditagih (${Quantity.of(input.invoiceable).toString()})`);
  }
  return reasons.length ? reasons.join('; ') : null;
}

/** Due date = invoice date + payment term (days), ISO dates. */
export function dueDate(invoiceDate: string, termDays: number): string {
  const t = Date.parse(`${invoiceDate}T00:00:00Z`) + termDays * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
