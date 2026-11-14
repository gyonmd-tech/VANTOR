import { describe, expect, it } from 'vitest';
import { DomainError } from '@vantor/domain-kit';
import { createProduct, updateProduct, validateUoms, type Uom } from './product.js';

const base = createProduct('p-1', 'c-1', {
  code: 'MIE-01',
  name: 'Mi Goreng',
  categoryId: 'cat-1',
  brandId: null,
  baseUom: 'PCS',
  trackBatch: true,
  soldByWeight: false,
  barcode: null,
  retailPrice: null,
});

describe('createProduct', () => {
  it('starts active at version 1', () => {
    expect(base).toMatchObject({ isActive: true, version: 1, categoryId: 'cat-1', brandId: null });
  });
});

describe('updateProduct', () => {
  it('bumps version and returns a field diff', () => {
    const { next, changes } = updateProduct(base, { version: 1, name: 'Mi Goreng Baru', brandId: 'b-1' });
    expect(next.version).toBe(2);
    expect(changes).toEqual({ name: { from: 'Mi Goreng', to: 'Mi Goreng Baru' }, brandId: { from: null, to: 'b-1' } });
  });

  it('no change keeps the same object and version', () => {
    const { next, changes } = updateProduct(base, { version: 1, name: 'Mi Goreng' });
    expect(changes).toEqual({});
    expect(next).toBe(base);
  });

  it('rejects a stale version (optimistic locking)', () => {
    expect(() => updateProduct(base, { version: 7, name: 'X' })).toThrow(DomainError);
  });

  it('null brand removes it; omitted brand keeps it', () => {
    const withBrand = { ...base, brandId: 'b-1' };
    expect(updateProduct(withBrand, { version: 1, brandId: null }).next.brandId).toBeNull();
    expect(updateProduct(withBrand, { version: 1, name: 'Z Z' }).next.brandId).toBe('b-1');
  });
});

const u = (p: Partial<Uom>): Uom => ({ uomCode: 'PCS', factorToBase: '1', isBase: false, isPurchaseDefault: false, isSalesDefault: false, ...p });

describe('validateUoms (CORE-R17)', () => {
  it('accepts a base unit plus larger units and fixes defaults', () => {
    const r = validateUoms('PCS', [u({ isBase: true }), u({ uomCode: 'DUS', factorToBase: '48', isPurchaseDefault: true })]);
    expect(r.find((x) => x.isPurchaseDefault)!.uomCode).toBe('DUS');
    expect(r.find((x) => x.isSalesDefault)!.uomCode).toBe('PCS');
  });

  it.each([
    ['no base unit', [u({ uomCode: 'DUS', factorToBase: '48' })]],
    ['base unit with factor ≠ 1', [u({ isBase: true, factorToBase: '2' })]],
    ['duplicate unit', [u({ isBase: true }), u({ uomCode: 'PCS', factorToBase: '2' })]],
    ['factor not above 1', [u({ isBase: true }), u({ uomCode: 'PAK', factorToBase: '1' })]],
  ])('rejects %s', (_l, uoms) => {
    expect(() => validateUoms('PCS', uoms)).toThrow(DomainError);
  });
});
