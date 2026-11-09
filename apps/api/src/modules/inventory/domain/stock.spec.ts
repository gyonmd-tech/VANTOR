import { describe, expect, it } from 'vitest';
import {
  NIL_BATCH,
  allocateFefo,
  assertBalanceAllowed,
  daysUntil,
  isExpired,
  jakartaToday,
  pickDefaultLocation,
  movingAverage,
  nearestExpiry,
  reorderSuggestion,
  resolveBatch,
  stockValue,
  warehouseKind,
  type FefoCandidate,
} from './stock.js';

const B1 = '0190a0a0-0000-7000-8000-000000000001';

describe('warehouse kind & batch (ADR-013)', () => {
  it('derives the rule set from the branch kind', () => {
    expect(warehouseKind('STORE')).toBe('STORE');
    expect(warehouseKind('WAREHOUSE')).toBe('WAREHOUSE');
    expect(warehouseKind('OFFICE')).toBe('WAREHOUSE');
  });

  it('stores and non-batch products always use the nil batch', () => {
    expect(resolveBatch({ kind: 'STORE', trackBatch: true, batchId: B1, productCode: 'P' })).toBe(NIL_BATCH);
    expect(resolveBatch({ kind: 'WAREHOUSE', trackBatch: false, batchId: B1, productCode: 'P' })).toBe(NIL_BATCH);
  });

  it('a batch-tracked product in a warehouse needs a batch', () => {
    expect(resolveBatch({ kind: 'WAREHOUSE', trackBatch: true, batchId: B1, productCode: 'P' })).toBe(B1);
    expect(() => resolveBatch({ kind: 'WAREHOUSE', trackBatch: true, batchId: null, productCode: 'P' })).toThrow(/batch/);
    expect(() => resolveBatch({ kind: 'WAREHOUSE', trackBatch: true, batchId: NIL_BATCH, productCode: 'P' })).toThrow(/batch/);
  });
});

describe('negative stock (INV-R01)', () => {
  const base = { productCode: 'P', locationCode: 'L' };
  it('warehouse never goes negative', () => {
    expect(() => assertBalanceAllowed({ ...base, kind: 'WAREHOUSE', locationType: 'STORAGE', newQty: '-1' })).toThrow(/tidak cukup/);
    expect(() => assertBalanceAllowed({ ...base, kind: 'WAREHOUSE', locationType: 'STORAGE', newQty: '0' })).not.toThrow();
  });
  it('store may go negative, except its TRANSIT location', () => {
    expect(() => assertBalanceAllowed({ ...base, kind: 'STORE', locationType: 'DISPLAY', newQty: '-5' })).not.toThrow();
    expect(() => assertBalanceAllowed({ ...base, kind: 'STORE', locationType: 'TRANSIT', newQty: '-5' })).toThrow();
  });
});

describe('moving average (INV-R03)', () => {
  it('weights old and incoming stock', () => {
    // 10 @ 1000 + 30 @ 1200 = 46000 / 40 = 1150
    expect(movingAverage('10', '1000', '30', '1200')).toBe('1150.0000');
  });
  it('keeps 4 decimals', () => {
    // 3 @ 100 + 1 @ 101 = 401 / 4 = 100.25 ; 2 @ 10 + 1 @ 11 = 31/3 = 10.3333
    expect(movingAverage('3', '100', '1', '101')).toBe('100.2500');
    expect(movingAverage('2', '10', '1', '11')).toBe('10.3333');
  });
  it('uses the incoming cost when there was nothing or less than nothing', () => {
    expect(movingAverage('0', '999', '5', '1200')).toBe('1200.0000');
    expect(movingAverage('-4', '999', '5', '1200')).toBe('1200.0000');
  });
  it('rejects a non-positive incoming qty', () => {
    expect(() => movingAverage('1', '1', '0', '1')).toThrow(RangeError);
  });
  it('values stock in rupiah', () => {
    expect(stockValue('-3', '1150.3333')).toBe('-3451.00');
    expect(stockValue('2.5', '1000')).toBe('2500.00');
  });
});

describe('FEFO (INV-R04)', () => {
  const c = (loc: string, batchNo: string | null, expiry: string | null, qty: string): FefoCandidate => ({
    locationId: `id-${loc}`,
    locationCode: loc,
    batchId: `b-${batchNo ?? 'none'}-${loc}`,
    batchNo,
    expiryDate: expiry,
    qtyOnHand: qty,
  });
  const today = '2026-11-09';

  it('takes the nearest expiry first, no-expiry last', () => {
    const r = allocateFefo([c('A-01', 'X', null, '50'), c('A-02', 'L', '2027-03-01', '10'), c('B-01', 'E', '2026-12-01', '4')], '20', today);
    expect(r.picks.map((p) => [p.locationId, p.qty])).toEqual([
      ['id-B-01', '4.0000'],
      ['id-A-02', '10.0000'],
      ['id-A-01', '6.0000'],
    ]);
    expect(r.shortage).toBe('0.0000');
  });

  it('skips expired batches and empty or negative balances; the expiry day itself is usable', () => {
    const r = allocateFefo([c('A-01', 'OLD', '2026-11-08', '100'), c('A-02', 'TODAY', '2026-11-09', '3'), c('A-03', 'Z', '2027-01-01', '0'), c('A-04', 'N', null, '-2')], '5', today);
    expect(r.picks).toEqual([{ locationId: 'id-A-02', batchId: 'b-TODAY-A-02', qty: '3.0000', expiryDate: '2026-11-09' }]);
    expect(r.shortage).toBe('2.0000');
  });

  it('breaks ties by location code', () => {
    const r = allocateFefo([c('B-01', 'S', '2027-01-01', '5'), c('A-01', 'S', '2027-01-01', '5')], '6', today);
    expect(r.picks.map((p) => p.locationId)).toEqual(['id-A-01', 'id-B-01']);
  });

  it('nothing to allocate for zero', () => {
    expect(allocateFefo([c('A', 'S', null, '5')], '0', today)).toEqual({ picks: [], shortage: '0.0000' });
  });

  it('expiry helpers', () => {
    expect(isExpired('2026-11-08', today)).toBe(true);
    expect(isExpired('2026-11-09', today)).toBe(false);
    expect(isExpired(null, today)).toBe(false);
    expect(nearestExpiry([{ expiryDate: null }, { expiryDate: '2027-01-02' }, { expiryDate: '2026-12-31' }])).toBe('2026-12-31');
    expect(nearestExpiry([{ expiryDate: null }])).toBeNull();
    expect(daysUntil('2026-12-09', today)).toBe(30);
  });
});

describe('reorder (C9)', () => {
  it('suggests up to max when below min, counting goods in transit', () => {
    expect(reorderSuggestion({ onHand: '5', inTransit: '0', minQty: '10', maxQty: '50' })).toBe('45.0000');
    expect(reorderSuggestion({ onHand: '5', inTransit: '10', minQty: '10', maxQty: '50' })).toBe('0.0000');
    expect(reorderSuggestion({ onHand: '-3', inTransit: '0', minQty: '10', maxQty: '20' })).toBe('23.0000');
  });
});

describe('defaults', () => {
  it('picks the first active location of the preferred type', () => {
    const locs = [
      { code: 'B', type: 'STORAGE', isActive: true },
      { code: 'A', type: 'STORAGE', isActive: true },
      { code: 'S', type: 'STAGING', isActive: false },
      { code: 'D', type: 'DISPLAY', isActive: true },
    ];
    expect(pickDefaultLocation(locs, ['STAGING', 'STORAGE'])?.code).toBe('A');
    expect(pickDefaultLocation(locs, ['DISPLAY'])?.code).toBe('D');
    expect(pickDefaultLocation(locs, ['QUARANTINE'])).toBeNull();
  });
  it('uses the Jakarta day', () => {
    expect(jakartaToday(new Date('2026-11-09T17:30:00Z'))).toBe('2026-11-10');
    expect(jakartaToday(new Date('2026-11-09T16:59:00Z'))).toBe('2026-11-09');
  });
});
