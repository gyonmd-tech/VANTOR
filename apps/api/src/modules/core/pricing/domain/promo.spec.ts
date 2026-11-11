import { describe, expect, it } from 'vitest';
import { applyPromotions, promoSummary, type Promo, type PromoLine } from './promo.js';

const base: Promo = { id: 'p', code: 'P', name: 'P', kind: 'BONUS', productId: 'teh', categoryId: null, buyQty: '10', buyUom: 'DUS', freeProductId: null, freeQty: '1', freeUom: 'DUS', discountPct: '0', minQty: '0' };
const line = (over: Partial<PromoLine> = {}): PromoLine => ({ key: 'l1', productId: 'teh', categoryId: 'minuman', uomCode: 'DUS', qty: '25', listPrice: '48000', ...over });
const noPrice = () => null;

describe('promotions (ADR-021)', () => {
  it('beli 10 gratis 1 fires per multiple, only in the promo unit', () => {
    const r = applyPromotions([line()], [base], noPrice);
    expect(r.bonus).toEqual([{ forKey: 'l1', promo: base, productId: 'teh', uomCode: 'DUS', qty: '2.0000' }]);
    expect(applyPromotions([line({ uomCode: 'PCS', qty: '240' })], [base], noPrice).bonus).toEqual([]);
    expect(applyPromotions([line({ qty: '9' })], [base], noPrice).lines.get('l1')).toBeNull();
  });

  it('discount by category with a minimum; the better promotion wins, never both', () => {
    const disc: Promo = { ...base, id: 'd', kind: 'DISCOUNT', productId: null, categoryId: 'minuman', discountPct: '5', minQty: '20', buyUom: 'DUS', freeQty: '0' };
    // 25 DUS: bonus 2 DUS = 96.000 vs 5% of 1.200.000 = 60.000 → bonus
    let r = applyPromotions([line()], [disc, base], noPrice);
    expect(r.lines.get('l1')?.promo.id).toBe('p');
    // bonus product priced low via priceOf → discount wins
    r = applyPromotions([line()], [disc, base], () => '10000');
    expect(r.lines.get('l1')).toMatchObject({ promoPct: '5.00' });
    expect(r.bonus).toEqual([]);
    expect(applyPromotions([line({ qty: '19' })], [disc], noPrice).lines.get('l1')).toBeNull();
  });

  it('bonus of another product and summaries', () => {
    const other: Promo = { ...base, freeProductId: 'gelas', freeQty: '2', freeUom: 'PCS' };
    expect(applyPromotions([line({ qty: '10' })], [other], noPrice).bonus[0]).toMatchObject({ productId: 'gelas', uomCode: 'PCS', qty: '2.0000' });
    expect(promoSummary(base)).toBe('Beli 10 DUS gratis 1 DUS');
    expect(promoSummary({ ...base, kind: 'DISCOUNT', discountPct: '7.5', minQty: '3' }, { product: 'Teh' })).toBe('Diskon 7.5% Teh (min 3 DUS)');
  });
});
