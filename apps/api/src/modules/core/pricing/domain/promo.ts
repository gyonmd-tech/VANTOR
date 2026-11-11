import { Money, Quantity } from '@vantor/domain-kit';

/**
 * Promotion rules (ADR-021), pure. A promotion applies to lines in the SAME unit as the promo's
 * buy unit (e.g. "beli 10 DUS gratis 1 DUS"); a DISCOUNT without a unit applies to any unit.
 * One best promotion per line (largest value), never stacked.
 */
export type Promo = {
  id: string;
  code: string;
  name: string;
  kind: 'BONUS' | 'DISCOUNT';
  productId: string | null;
  categoryId: string | null;
  buyQty: string;
  buyUom: string | null;
  freeProductId: string | null;
  freeQty: string;
  freeUom: string | null;
  discountPct: string;
  minQty: string;
};
export type PromoLine = { key: string; productId: string; categoryId: string | null; uomCode: string; qty: string; listPrice: string };
export type PromoResult = {
  /** Per line key: the applied promotion (DISCOUNT → promoPct; BONUS → bonus line). */
  lines: Map<string, { promo: Promo; promoPct: string } | null>;
  bonus: { forKey: string; promo: Promo; productId: string; uomCode: string; qty: string }[];
};

/** Times a BONUS fires for a line (0 when not eligible). */
export function bonusTimes(p: Promo, l: PromoLine): number {
  if (p.kind !== 'BONUS' || p.productId !== l.productId || p.buyUom !== l.uomCode) return 0;
  const buy = Number(p.buyQty);
  if (!(buy > 0)) return 0;
  return Math.floor(Number(l.qty) / buy + 1e-9);
}

export function discountApplies(p: Promo, l: PromoLine): boolean {
  if (p.kind !== 'DISCOUNT') return false;
  if (p.productId ? p.productId !== l.productId : !(p.categoryId && p.categoryId === l.categoryId)) return false;
  if (p.buyUom && p.buyUom !== l.uomCode) return false;
  return !Quantity.of(l.qty).raw.lessThan(Quantity.of(p.minQty || '0').raw);
}

/**
 * Apply promotions to SO/POS lines. `priceOf(productId, uom)` gives the list price used to value a
 * free unit when comparing a BONUS against a DISCOUNT on the same line.
 */
export function applyPromotions(lines: PromoLine[], promos: Promo[], priceOf: (productId: string, uom: string) => string | null): PromoResult {
  const result: PromoResult = { lines: new Map(), bonus: [] };
  for (const l of lines) {
    let best: { promo: Promo; value: Money; pct: string; times: number } | null = null;
    for (const p of promos) {
      if (discountApplies(p, l)) {
        const value = Money.of(l.listPrice).times(l.qty).percent(p.discountPct);
        if (!best || value.greaterThan(best.value)) best = { promo: p, value, pct: Money.of(p.discountPct).round().toString(), times: 0 };
        continue;
      }
      const times = bonusTimes(p, l);
      if (times > 0) {
        const freeProduct = p.freeProductId ?? p.productId!;
        const freeUom = p.freeUom ?? p.buyUom!;
        const unit = priceOf(freeProduct, freeUom) ?? (freeProduct === l.productId && freeUom === l.uomCode ? l.listPrice : '0');
        const value = Money.of(unit).times(Number(p.freeQty) * times);
        if (!best || value.greaterThan(best.value)) best = { promo: p, value, pct: '0.00', times };
      }
    }
    if (!best) {
      result.lines.set(l.key, null);
      continue;
    }
    result.lines.set(l.key, { promo: best.promo, promoPct: best.pct });
    if (best.promo.kind === 'BONUS') {
      result.bonus.push({
        forKey: l.key,
        promo: best.promo,
        productId: best.promo.freeProductId ?? best.promo.productId!,
        uomCode: best.promo.freeUom ?? best.promo.buyUom!,
        qty: Quantity.of(best.promo.freeQty).times(best.times).toString(),
      });
    }
  }
  return result;
}

/** Human summary for lists: "Beli 10 DUS gratis 1 DUS" / "Diskon 5% (min 3 DUS)". */
export function promoSummary(p: Promo, names: { product?: string; freeProduct?: string; category?: string } = {}): string {
  const n = (v: string) => String(Number(v));
  if (p.kind === 'BONUS') {
    const free = p.freeProductId && p.freeProductId !== p.productId ? ` ${names.freeProduct ?? ''}`.trimEnd() : '';
    return `Beli ${n(p.buyQty)} ${p.buyUom} gratis ${n(p.freeQty)} ${p.freeUom ?? p.buyUom}${free}`;
  }
  const target = p.productId ? (names.product ?? 'produk') : `kategori ${names.category ?? ''}`.trimEnd();
  const min = Number(p.minQty) > 0 ? ` (min ${n(p.minQty)}${p.buyUom ? ` ${p.buyUom}` : ''})` : '';
  return `Diskon ${n(p.discountPct)}% ${target}${min}`;
}
