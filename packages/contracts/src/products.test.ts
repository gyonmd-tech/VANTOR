import { describe, expect, it } from 'vitest';
import { createProductSchema, updateProductSchema, productListQuerySchema } from './index';

const valid = {
  code: 'mie-goreng-01',
  name: 'Mi Goreng Spesial 85g',
  category: 'Mi Instan',
  baseUom: 'PCS',
  retailPrice: '3500',
};

describe('createProductSchema', () => {
  it('normalizes code to upper case and defaults trackBatch', () => {
    const r = createProductSchema.parse(valid);
    expect(r.code).toBe('MIE-GORENG-01');
    expect(r.trackBatch).toBe(false);
    expect(r.barcode).toBeUndefined();
  });

  it('accepts numeric price and turns empty barcode into undefined', () => {
    const r = createProductSchema.parse({ ...valid, retailPrice: 3500.5, barcode: '' });
    expect(r.retailPrice).toBe('3500.5');
    expect(r.barcode).toBeUndefined();
  });

  it.each([
    ['price with 3 decimals', { retailPrice: '1.234' }],
    ['negative price', { retailPrice: '-1' }],
    ['bad code', { code: '!x' }],
    ['bad barcode', { barcode: '12ab' }],
    ['unknown uom', { baseUom: 'GALON' }],
  ])('rejects %s', (_label, patch) => {
    expect(createProductSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe('updateProductSchema', () => {
  it('requires version and ignores immutable fields', () => {
    expect(updateProductSchema.safeParse({ name: 'X Y' }).success).toBe(false);
    const r = updateProductSchema.parse({ name: 'Baru', version: 2, code: 'NOPE' });
    expect(r).toEqual({ name: 'Baru', version: 2 });
  });
});

describe('productListQuerySchema', () => {
  it('coerces paging and caps pageSize', () => {
    expect(productListQuerySchema.parse({ page: '2', isActive: 'true' })).toMatchObject({
      page: 2,
      pageSize: 50,
      isActive: true,
    });
    expect(productListQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
  });
});

describe('updateProductSchema barcode', () => {
  it('maps empty string to null (clear) and keeps undefined (unchanged)', () => {
    expect(updateProductSchema.parse({ version: 1, barcode: '' }).barcode).toBeNull();
    expect('barcode' in updateProductSchema.parse({ version: 1 })).toBe(false);
  });
});
