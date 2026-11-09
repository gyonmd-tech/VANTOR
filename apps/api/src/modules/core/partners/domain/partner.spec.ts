import { describe, expect, it } from 'vitest';
import { DomainError } from '@vantor/domain-kit';
import { assertHasRole, normalizePrimary } from './partner.js';

const a = (id: string, isPrimary = false, isActive = true) => ({ id, isPrimary, isActive });

describe('normalizePrimary (CORE-R19)', () => {
  it('keeps exactly one primary among active addresses', () => {
    const r = normalizePrimary([a('1', true), a('2', true), a('3')]);
    expect(r.filter((x) => x.isPrimary).map((x) => x.id)).toEqual(['1']);
  });
  it('prefers the requested address', () => {
    expect(normalizePrimary([a('1', true), a('2')], '2').find((x) => x.isPrimary)!.id).toBe('2');
  });
  it('moves primary away from an inactive address, and none when all inactive', () => {
    expect(normalizePrimary([a('1', true, false), a('2')]).find((x) => x.isPrimary)!.id).toBe('2');
    expect(normalizePrimary([a('1', true, false)]).some((x) => x.isPrimary)).toBe(false);
  });
});

describe('assertHasRole', () => {
  it('requires customer or supplier', () => {
    expect(() => assertHasRole({ isCustomer: false, isSupplier: false })).toThrow(DomainError);
    expect(() => assertHasRole({ isCustomer: false, isSupplier: true })).not.toThrow();
  });
});
