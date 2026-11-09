import { describe, expect, it } from 'vitest';
import { DomainError } from '@vantor/domain-kit';
import { ALL_BRANCHES, assertEditable, jakartaToday, resolvePrice, type PriceItem } from './price.js';

const BKS = 'branch-bks';
let n = 0;
const item = (p: Partial<PriceItem>): PriceItem => ({ id: `i${n++}`, branchId: ALL_BRANCHES, minQty: '1', price: '100', validFrom: '2026-11-01', ...p });

describe('resolvePrice (CORE-R21)', () => {
  it('uses the newest price that is already valid; scheduled prices wait', () => {
    const items = [item({ price: '100', validFrom: '2026-11-01' }), item({ price: '110', validFrom: '2026-12-01' })];
    expect(resolvePrice(items, { branchId: null, qty: '1', date: '2026-11-30' })!.price).toBe('100');
    expect(resolvePrice(items, { branchId: null, qty: '1', date: '2026-12-01' })!.price).toBe('110');
  });

  it('branch price beats company-wide price, only for that branch', () => {
    const items = [item({ price: '100' }), item({ price: '95', branchId: BKS })];
    expect(resolvePrice(items, { branchId: BKS, qty: '1', date: '2026-11-09' })).toMatchObject({ price: '95', branchSpecific: true });
    expect(resolvePrice(items, { branchId: 'other', qty: '1', date: '2026-11-09' })).toMatchObject({ price: '100', branchSpecific: false });
  });

  it('takes the highest quantity tier reached', () => {
    const items = [item({ price: '48000', minQty: '1' }), item({ price: '46000', minQty: '10' }), item({ price: '45000', minQty: '50' })];
    expect(resolvePrice(items, { branchId: null, qty: '9', date: '2026-11-09' })!.price).toBe('48000');
    expect(resolvePrice(items, { branchId: null, qty: '10', date: '2026-11-09' })!.price).toBe('46000');
    expect(resolvePrice(items, { branchId: null, qty: '200', date: '2026-11-09' })!.price).toBe('45000');
  });

  it('returns null when nothing applies (no price yet, or qty below every tier)', () => {
    expect(resolvePrice([item({ validFrom: '2027-01-01' })], { branchId: null, qty: '1', date: '2026-11-09' })).toBeNull();
    expect(resolvePrice([item({ minQty: '10' })], { branchId: null, qty: '2', date: '2026-11-09' })).toBeNull();
  });

  it('a branch tier set fully replaces company tiers (no mixing)', () => {
    const items = [item({ price: '40000', minQty: '10' }), item({ price: '47000', minQty: '1', branchId: BKS })];
    expect(resolvePrice(items, { branchId: BKS, qty: '20', date: '2026-11-09' })!.price).toBe('47000');
  });
});

describe('assertEditable (CORE-R20)', () => {
  it('past prices are immutable; today and future can change', () => {
    expect(() => assertEditable({ validFrom: '2026-11-08' }, '2026-11-09')).toThrow(DomainError);
    expect(() => assertEditable({ validFrom: '2026-11-09' }, '2026-11-09')).not.toThrow();
  });
});

describe('jakartaToday', () => {
  it('uses the Jakarta calendar', () => {
    expect(jakartaToday(new Date('2026-11-30T20:00:00Z'))).toBe('2026-12-01');
  });
});
