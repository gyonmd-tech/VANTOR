import { describe, expect, it } from 'vitest';
import type { Promo } from './promo.js';
import { bonusProductIds, priceLines, receiptFigures, type CatalogEntry } from './receipt.js';

const teh: CatalogEntry = { id: 'teh', code: 'TEH', name: 'Teh', baseUom: 'PCS', categoryId: 'minuman', isActive: true, factors: { DUS: '24' } };
const gelas: CatalogEntry = { id: 'gelas', code: 'GLS', name: 'Gelas', baseUom: 'PCS', categoryId: null, isActive: true, factors: {} };
const prices: Record<string, string> = { 'teh|PCS': '3500', 'teh|DUS': '80000', 'gelas|PCS': '5000' };
const ctx = (promos: Promo[] = []) => ({ product: (id: string) => ({ teh, gelas })[id as 'teh'], price: (p: string, u: string) => prices[`${p}|${u}`] ?? null, promos });
const bonus: Promo = { id: 'b', code: 'B1', name: 'Beli 2 gratis gelas', kind: 'BONUS', productId: 'teh', categoryId: null, buyQty: '2', buyUom: 'DUS', freeProductId: 'gelas', freeQty: '1', freeUom: 'PCS', discountPct: '0', minQty: '0' };
const tax = { vatRate: '11', pricesIncludeVat: true };

describe('priceLines (POS-R08 / R17)', () => {
  it('prices units, applies a bonus as its own free line and totals the receipt', () => {
    const lines = priceLines([{ productId: 'teh', uomCode: 'DUS', qty: '2', discPct: '0' }, { productId: 'teh', uomCode: 'PCS', qty: '3', discPct: '5' }], ctx([bonus]));
    expect(lines.map((l) => [l.code, l.uomCode, l.amount, l.isBonus])).toEqual([
      ['TEH', 'DUS', '160000.00', false],
      ['TEH', 'PCS', '9975.00', false],
      ['GLS', 'PCS', '0.00', true],
    ]);
    expect(lines[0]!.factor).toBe('24');
    expect(receiptFigures(lines, tax)).toMatchObject({ grossAmount: '170500.00', discountAmount: '525.00', total: '169975.00' });
    expect(bonusProductIds([bonus])).toEqual(['gelas']);
  });

  it('refuses unknown products, units and missing prices', () => {
    expect(() => priceLines([{ productId: 'x', uomCode: 'PCS', qty: '1', discPct: '0' }], ctx())).toThrow('tidak ditemukan');
    expect(() => priceLines([{ productId: 'gelas', uomCode: 'DUS', qty: '1', discPct: '0' }], ctx())).toThrow('tidak punya satuan');
    prices['gelas|PCS'] = '';
    expect(() => priceLines([{ productId: 'gelas', uomCode: 'PCS', qty: '1', discPct: '0' }], ctx())).toThrow('belum ada');
    prices['gelas|PCS'] = '5000';
  });
});
