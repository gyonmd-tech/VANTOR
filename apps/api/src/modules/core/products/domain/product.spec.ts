import { describe, expect, it } from 'vitest';
import { DomainError } from '@sinergi/domain-kit';
import { createProduct, updateProduct } from './product.js';

const base = createProduct('p-1', 'c-1', {
  code: 'MIE-01',
  name: 'Mi Goreng',
  category: 'Mi Instan',
  baseUom: 'PCS',
  retailPrice: '3500',
  trackBatch: true,
});

describe('createProduct', () => {
  it('starts active at version 1 with Money price', () => {
    expect(base.isActive).toBe(true);
    expect(base.version).toBe(1);
    expect(base.retailPrice.toString()).toBe('3500.00');
    expect(base.barcode).toBeNull();
  });
});

describe('updateProduct', () => {
  it('bumps version and returns a field diff', () => {
    const { next, changes } = updateProduct(base, { version: 1, retailPrice: '3750', name: 'Mi Goreng' });
    expect(next.version).toBe(2);
    expect(next.retailPrice.toString()).toBe('3750.00');
    expect(changes).toEqual({ retailPrice: { from: '3500.00', to: '3750.00' } });
  });

  it('treats an equal price as no change', () => {
    const { next, changes } = updateProduct(base, { version: 1, retailPrice: '3500.00' });
    expect(changes).toEqual({});
    expect(next).toBe(base);
  });

  it('rejects a stale version (optimistic locking)', () => {
    try {
      updateProduct(base, { version: 7, name: 'X' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe('CORE_PRODUCT_VERSION_CONFLICT');
    }
  });

  it('rejects a negative price', () => {
    expect(() => updateProduct(base, { version: 1, retailPrice: '-1' })).toThrow(DomainError);
  });

  it('can deactivate and clear barcode', () => {
    const withBarcode = { ...base, barcode: '8991234567890' };
    const { next, changes } = updateProduct(withBarcode, { version: 1, isActive: false, barcode: undefined });
    expect(next.isActive).toBe(false);
    expect(Object.keys(changes)).toEqual(['isActive']);
  });
});
