import { describe, expect, it } from 'vitest';
import { assertAdjustmentPending, assertCountAction, assertTransferAction, countVariances, receiveOutcome } from './documents.js';

describe('transfer status machine (C5)', () => {
  it('allows the happy path', () => {
    expect(() => assertTransferAction('REQUESTED', 'approve')).not.toThrow();
    expect(() => assertTransferAction('APPROVED', 'ship')).not.toThrow();
    expect(() => assertTransferAction('SHIPPED', 'receive')).not.toThrow();
  });
  it('can only cancel before shipping, reject only a request', () => {
    expect(() => assertTransferAction('APPROVED', 'cancel')).not.toThrow();
    expect(() => assertTransferAction('SHIPPED', 'cancel')).toThrow(/tidak bisa/);
    expect(() => assertTransferAction('APPROVED', 'reject')).toThrow();
    expect(() => assertTransferAction('RECEIVED', 'receive')).toThrow();
  });
});

describe('receiving (INV-R06)', () => {
  const line = (shipped: string, received: string) => ({ lineNo: 1, productCode: 'P', shipped, received });
  it('full receipt', () => {
    expect(receiveOutcome([line('10', '10')], null)).toEqual({ status: 'RECEIVED', variances: [] });
  });
  it('a shortfall is a variance and needs a note', () => {
    expect(() => receiveOutcome([line('10', '8')], null)).toThrow(/catatan/);
    expect(receiveOutcome([line('10', '8')], 'dus penyok')).toEqual({ status: 'RECEIVED_WITH_VARIANCE', variances: [{ lineNo: 1, qty: '2.0000' }] });
  });
  it('cannot receive more than shipped', () => {
    expect(() => receiveOutcome([line('10', '11')], 'x')).toThrow(/melebihi/);
  });
});

describe('stock count (C6)', () => {
  it('status machine', () => {
    expect(() => assertCountAction('COUNTING', 'submit')).not.toThrow();
    expect(() => assertCountAction('PENDING_APPROVAL', 'count')).toThrow();
    expect(() => assertCountAction('PENDING_APPROVAL', 'rejected')).not.toThrow();
    expect(() => assertCountAction('POSTED', 'cancel')).toThrow();
  });
  it('requires every line counted and returns only differences', () => {
    const base = { locationId: 'L', batchId: 'B' };
    expect(() => countVariances([{ ...base, productId: 'P', systemQty: '5', countedQty: null }])).toThrow(/belum dihitung/);
    const v = countVariances([
      { ...base, productId: 'P1', systemQty: '5', countedQty: '5' },
      { ...base, productId: 'P2', systemQty: '5', countedQty: '3' },
      { ...base, productId: 'P3', systemQty: '0', countedQty: '2' },
    ]);
    expect(v.map((l) => [l.productId, l.diff])).toEqual([
      ['P2', '-2.0000'],
      ['P3', '2.0000'],
    ]);
  });
});

describe('adjustment', () => {
  it('only a pending adjustment can be posted or rejected', () => {
    expect(() => assertAdjustmentPending('PENDING_APPROVAL')).not.toThrow();
    expect(() => assertAdjustmentPending('POSTED')).toThrow(/sudah diproses/);
  });
});
