import { describe, expect, it } from 'vitest';
import { createProductSchema, productListQuerySchema, productUomInputSchema, updateProductSchema } from './index';

const CAT = '0190a0a0-0000-7000-8000-000000000000';
const valid = { code: 'mie-goreng-01', name: 'Mi Goreng Spesial 85g', categoryId: CAT, baseUom: 'pcs' };

describe('createProductSchema', () => {
  it('normalizes codes and defaults optional fields', () => {
    const r = createProductSchema.parse(valid);
    expect(r).toMatchObject({ code: 'MIE-GORENG-01', baseUom: 'PCS', trackBatch: false, brandId: null, barcode: null, retailPrice: null });
  });

  it('accepts an initial retail price and base barcode', () => {
    const r = createProductSchema.parse({ ...valid, retailPrice: 3500.5, barcode: '8991000000017' });
    expect(r.retailPrice).toBe('3500.5');
    expect(r.barcode).toBe('8991000000017');
  });

  it.each([
    ['price with 3 decimals', { retailPrice: '1.234' }],
    ['negative price', { retailPrice: '-1' }],
    ['bad code', { code: '!x' }],
    ['bad barcode', { barcode: '12' }],
    ['bad uom', { baseUom: 'G4' }],
    ['missing category', { categoryId: '' }],
  ])('rejects %s', (_label, patch) => {
    expect(createProductSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe('updateProductSchema', () => {
  it('requires version; omitted brand stays undefined (unchanged), empty brand means remove', () => {
    expect(updateProductSchema.safeParse({ name: 'X Y' }).success).toBe(false);
    expect('brandId' in updateProductSchema.parse({ version: 2 })).toBe(false);
    expect(updateProductSchema.parse({ version: 2, brandId: '' }).brandId).toBeNull();
  });
});

describe('productUomInputSchema (CORE-R17)', () => {
  it('needs a factor above 1', () => {
    expect(productUomInputSchema.safeParse({ uomCode: 'DUS', factorToBase: '1' }).success).toBe(false);
    expect(productUomInputSchema.parse({ uomCode: 'dus', factorToBase: '48' })).toMatchObject({ uomCode: 'DUS', factorToBase: '48' });
  });
});

describe('productListQuerySchema', () => {
  it('coerces paging and caps pageSize', () => {
    expect(productListQuerySchema.parse({ page: '2', isActive: 'true' })).toMatchObject({ page: 2, pageSize: 50, isActive: true });
    expect(productListQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
  });
});
