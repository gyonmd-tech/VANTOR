import { describe, expect, it } from 'vitest';
import { allocateOldestFirst, approvalReasons, checkAllocations, deliveryOutcome, depositShortage, dueDate, lineAmount, netPrice, remainingToShip, soStatusAfterDelivery, totals } from './sales.js';

describe('prices & totals', () => {
  it('promo then manual discount, rounded per line', () => {
    expect(netPrice('48000', '0', '0')).toBe('48000.0000');
    expect(netPrice('48000', '5', '2')).toBe('44688.0000'); // 48.000 × 0,95 × 0,98
    expect(lineAmount('44688', '12')).toBe('536256.00');
  });
  it('VAT on top or included', () => {
    expect(totals(['536256.00', '0.00'], { vatRate: '11', pricesIncludeVat: false })).toEqual({ subtotal: '536256.00', vatAmount: '58988.16', total: '595244.16' });
    expect(totals(['111000'], { vatRate: '11', pricesIncludeVat: true })).toEqual({ subtotal: '100000.00', vatAmount: '11000.00', total: '111000.00' });
  });
});

describe('credit & discount control (SAL-R02..R04)', () => {
  const base = { creditLimit: '10000000', termDays: 30, exposure: '8000000', orderTotal: '1500000', oldestOverdueDays: 0, overdueThreshold: 30, maxDiscountPct: 5, discounts: [] };
  it('within limit → no reason', () => expect(approvalReasons(base)).toEqual([]));
  it('over limit, overdue, discount → three reasons', () => {
    const r = approvalReasons({ ...base, orderTotal: '2500000', oldestOverdueDays: 41, discounts: [{ label: 'TEH', pct: '7' }] });
    expect(r.map((x) => x.code)).toEqual(['CREDIT_LIMIT', 'OVERDUE', 'DISCOUNT']);
    expect(r[0]!.detail).toBe('Eksposur Rp 10.500.000 > limit Rp 10.000.000');
  });
  it('cash customers are not limit-checked but still overdue-checked', () => {
    expect(approvalReasons({ ...base, termDays: 0, creditLimit: '0', orderTotal: '99000000' })).toEqual([]);
    expect(approvalReasons({ ...base, termDays: 0, creditLimit: '0', oldestOverdueDays: 31 }).map((x) => x.code)).toEqual(['OVERDUE']);
  });
});

describe('deliveries', () => {
  it('status from shipped & accepted', () => {
    expect(soStatusAfterDelivery([{ qty: '12', qtyShipped: '10' }, { qty: '1', qtyShipped: '1' }])).toBe('PARTIAL');
    expect(soStatusAfterDelivery([{ qty: '12', qtyShipped: '12' }])).toBe('DELIVERED');
    expect(deliveryOutcome([{ qty: '10', qtyAccepted: '9' }])).toBe('PARTIAL');
    expect(deliveryOutcome([{ qty: '10', qtyAccepted: '0' }])).toBe('REJECTED');
    expect(remainingToShip({ qty: '12', qtyShipped: '10' })).toBe('2.0000');
    expect(dueDate('2026-11-11', 30)).toBe('2026-12-11');
  });
});

describe('receipts (SAL-R06, R10)', () => {
  const items = [
    { id: 'b', outstanding: '300000.00', dueDate: '2026-11-20', docDate: '2026-10-21' },
    { id: 'a', outstanding: '500000.00', dueDate: '2026-11-05', docDate: '2026-10-06' },
    { id: 'cn', outstanding: '-50000.00', dueDate: '2026-11-01', docDate: '2026-11-01' },
  ];
  it('credit notes first, then oldest due', () => {
    expect(allocateOldestFirst(items, '600000')).toEqual([
      { id: 'cn', amount: '-50000.00' },
      { id: 'a', amount: '500000.00' },
      { id: 'b', amount: '150000.00' },
    ]);
    expect(() => allocateOldestFirst(items, '800000')).toThrow(/melebihi tagihan/);
  });
  it('manual allocations must match the money and stay within each item', () => {
    const open = new Map(items.map((i) => [i.id, i.outstanding]));
    expect(() => checkAllocations(open, [{ arItemId: 'a', amount: '500000' }], '500000')).not.toThrow();
    expect(() => checkAllocations(open, [{ arItemId: 'a', amount: '500001' }], '500001')).toThrow(/melebihi sisa/);
    expect(() => checkAllocations(open, [{ arItemId: 'a', amount: '400000' }], '500000')).toThrow(/harus sama/);
    expect(() => checkAllocations(open, [{ arItemId: 'cn', amount: '50000' }], '50000')).toThrow(/searah/);
  });
  it('deposit shortage', () => {
    expect(depositShortage('1000000', '990000')).toBe('10000.00');
    expect(() => depositShortage('1000000', '1000001')).toThrow(/lebih besar/);
  });
});
