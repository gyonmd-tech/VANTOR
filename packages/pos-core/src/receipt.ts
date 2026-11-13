import { DomainError, Money, Quantity } from '@vantor/domain-kit';
import { applyPromotions, type Promo } from './promo.js';
import { lineAmount, netPrice, receiptTotals } from './register.js';

/**
 * Pricing a receipt (POS-R08, ADR-028 §1): the same code runs on the server (with prices read from
 * the database) and in the register (with the offline pack), so an offline total equals the one the
 * server computes from the same pack version (POS-R17).
 */
export type CatalogEntry = {
  id: string;
  code: string;
  name: string;
  baseUom: string;
  categoryId: string | null;
  isActive: boolean;
  /** Units other than the base unit → factor to the base unit. */
  factors: Record<string, string>;
};
export type ReceiptLineIn = { productId: string; uomCode: string; qty: string; discPct: string; overrideToken?: string | null };
export type PricedLine = {
  key: number;
  productId: string;
  code: string;
  name: string;
  uomCode: string;
  factor: string;
  qty: string;
  listPrice: string;
  promoPct: string;
  discPct: string;
  netPrice: string;
  amount: string;
  isBonus: boolean;
  promotion: { code: string; name: string } | null;
  promotionId: string | null;
  overrideToken: string | null;
};
export type PricingContext = {
  product: (id: string) => CatalogEntry | undefined;
  /** List price of a product unit in the active price list, or null when it has none. */
  price: (productId: string, uomCode: string) => string | null;
  promos: Promo[];
};
export type Tax = { vatRate: string; pricesIncludeVat: boolean };

/** Products a receipt may need beyond its own lines (free goods of the promotions). */
export function bonusProductIds(promos: Promo[]): string[] {
  return [...new Set(promos.map((p) => p.freeProductId).filter((x): x is string => !!x))];
}

export function priceLines(lines: ReceiptLineIn[], ctx: PricingContext): PricedLine[] {
  const base = lines.map((l, i) => {
    const p = ctx.product(l.productId);
    if (!p || !p.isActive) throw new DomainError('POS_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan atau nonaktif');
    const factor = l.uomCode === p.baseUom ? '1' : p.factors[l.uomCode];
    if (!factor) throw new DomainError('POS_UOM_INVALID', `${p.code} tidak punya satuan ${l.uomCode}`);
    const listPrice = ctx.price(p.id, l.uomCode);
    if (!listPrice) throw new DomainError('POS_PRICE_MISSING', `Harga ${p.code} (${l.uomCode}) belum ada di daftar harga`);
    return { key: i, ...l, factor, listPrice, categoryId: p.categoryId, code: p.code, name: p.name };
  });
  const applied = applyPromotions(
    base.map((b) => ({ key: String(b.key), productId: b.productId, categoryId: b.categoryId, uomCode: b.uomCode, qty: b.qty, listPrice: b.listPrice })),
    ctx.promos,
    ctx.price,
  );
  const out: PricedLine[] = base.map((b) => {
    const a = applied.lines.get(String(b.key));
    const promoPct = a && a.promo.kind === 'DISCOUNT' ? a.promoPct : '0';
    const net = netPrice(b.listPrice, promoPct, b.discPct);
    return {
      key: b.key,
      productId: b.productId,
      code: b.code,
      name: b.name,
      uomCode: b.uomCode,
      factor: b.factor,
      qty: Quantity.of(b.qty).toString(),
      listPrice: Money.of(b.listPrice).toString(),
      promoPct: Money.of(promoPct).toString(),
      discPct: Money.of(b.discPct).toString(),
      netPrice: net,
      amount: lineAmount(net, b.qty),
      isBonus: false,
      promotion: a ? { code: a.promo.code, name: a.promo.name } : null,
      promotionId: a ? a.promo.id : null,
      overrideToken: b.overrideToken ?? null,
    };
  });
  for (const x of applied.bonus) {
    const p = ctx.product(x.productId);
    const factor = p ? (x.uomCode === p.baseUom ? '1' : p.factors[x.uomCode]) : undefined;
    if (!p || !factor) continue;
    out.push({
      key: out.length,
      productId: x.productId,
      code: p.code,
      name: p.name,
      uomCode: x.uomCode,
      factor,
      qty: x.qty,
      listPrice: Money.of(ctx.price(x.productId, x.uomCode) ?? '0').toString(),
      promoPct: '100.00',
      discPct: '0.00',
      netPrice: '0.0000',
      amount: '0.00',
      isBonus: true,
      promotion: { code: x.promo.code, name: x.promo.name },
      promotionId: x.promo.id,
      overrideToken: null,
    });
  }
  return out;
}

/** Receipt figures shown on the register and stored with the sale. */
export function receiptFigures(lines: PricedLine[], tax: Tax): { grossAmount: string; discountAmount: string; subtotal: string; vatAmount: string; total: string } {
  const totals = receiptTotals(lines.map((l) => l.amount), tax);
  const gross = Money.sum(lines.filter((l) => !l.isBonus).map((l) => Money.of(l.listPrice).times(l.qty))).round();
  const net = Money.sum(lines.map((l) => Money.of(l.amount)));
  return { grossAmount: gross.toString(), discountAmount: gross.minus(net).round().toString(), ...totals };
}
