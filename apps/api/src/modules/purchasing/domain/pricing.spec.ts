import { describe, expect, it } from 'vitest';
import { assertWithin, documentTotals, dueDate, invoiceable, lineAmount, matchLine, netPrice, receiveLimit, returnable, unitCostBase } from './pricing.js';
import { assertOrderAction, assertRequestAction, orderStatusAfterReceipt, requestStatus } from './documents.js';

describe('harga bersih bertingkat (PUR-R08, ADR-015)', () => {
  it('applies discounts one after another, not summed', () => {
    // 120.000 × 0,90 × 0,98 = 105.840 (not 120.000 × 0,88 = 105.600)
    expect(netPrice('120000', '10', '2')).toBe('105840.0000');
    expect(netPrice('120000')).toBe('120000.0000');
    expect(netPrice('9999', '5', '2.5', '1')).toBe('9168.9580'); // 9999 × 0,95 × 0,975 × 0,99
  });
  it('rejects a discount of 100% or more', () => {
    expect(() => netPrice('100', '100')).toThrow(/Diskon/);
  });
  it('rounds the line amount to cents', () => {
    expect(lineAmount('9168.5331', '3')).toBe('27505.60');
    expect(lineAmount('105840', '10')).toBe('1058400.00');
  });
});

describe('PPN dokumen', () => {
  it('adds VAT when prices exclude it', () => {
    expect(documentTotals(['1058400.00', '41600.00'], { vatRate: '11', pricesIncludeVat: false })).toEqual({ subtotal: '1100000.00', vatAmount: '121000.00', total: '1221000.00' });
  });
  it('takes VAT out when prices include it', () => {
    expect(documentTotals(['1110000.00'], { vatRate: '11', pricesIncludeVat: true })).toEqual({ subtotal: '1000000.00', vatAmount: '110000.00', total: '1110000.00' });
  });
});

describe('harga pokok per satuan dasar (PUR-R09)', () => {
  const pkp = { vatRate: '11', pricesIncludeVat: false, isPkp: true };
  it('PKP: VAT is not cost; per base unit', () => {
    expect(unitCostBase('105840', '12', pkp)).toBe('8820.0000');
  });
  it('non-PKP carries VAT in the cost', () => {
    expect(unitCostBase('105840', '12', { ...pkp, isPkp: false })).toBe('9790.2000');
  });
  it('prices incl. VAT are reduced to DPP first', () => {
    expect(unitCostBase('11100', '1', { ...pkp, pricesIncludeVat: true })).toBe('10000.0000');
  });
});

describe('batas terima & toleransi (PUR-R03)', () => {
  it('ordered × (1 + tolerance) − received', () => {
    expect(receiveLimit('10', '0', '0')).toBe('10.0000');
    expect(receiveLimit('10', '4', '0')).toBe('6.0000');
    expect(receiveLimit('100', '0', '2')).toBe('102.0000');
    expect(receiveLimit('10', '12', '0')).toBe('0.0000');
  });
  it('refuses more than the limit', () => {
    expect(() => assertWithin('7', '6', 'Baris 1')).toThrow(/melebihi batas/);
    expect(() => assertWithin('6', '6', 'Baris 1')).not.toThrow();
  });
});

describe('qty boleh ditagih / diretur (ADR-016)', () => {
  const l = { qtyAccepted: '8', qtyQuarantine: '2', qtyReturned: '2', qtyInvoiced: '5' };
  it('received (incl. quarantine) − returned − invoiced', () => {
    expect(invoiceable(l)).toBe('3.0000');
    expect(returnable(l)).toBe('8.0000');
  });
});

describe('3-way match (PUR-R05)', () => {
  const base = { poNet: '105840', qty: '10', invoiceable: '10', tolerancePct: 1 };
  it('matches within 1% and within invoiceable qty', () => {
    expect(matchLine({ ...base, invoiceNet: '106500' })).toBeNull(); // +0,62%
  });
  it('flags price and qty differences with a reason', () => {
    expect(matchLine({ ...base, invoiceNet: '109015.20' })).toBe('Harga +3.00% dari PO');
    expect(matchLine({ ...base, invoiceNet: '105840', qty: '11' })).toBe('Qty melebihi yang bisa ditagih (10.0000)');
  });
  it('computes the due date from the payment term', () => {
    expect(dueDate('2026-11-10', 30)).toBe('2026-12-10');
    expect(dueDate('2026-12-20', 14)).toBe('2027-01-03');
  });
});

describe('status dokumen', () => {
  it('PR: by how much went into POs', () => {
    expect(requestStatus([{ qty: '10', qtyOrdered: '0' }])).toBe('SUBMITTED');
    expect(requestStatus([{ qty: '10', qtyOrdered: '4' }, { qty: '5', qtyOrdered: '5' }])).toBe('PARTIAL');
    expect(requestStatus([{ qty: '10', qtyOrdered: '10' }])).toBe('DONE');
    expect(() => assertRequestAction('DONE', 'cancel')).toThrow();
  });
  it('PO: receive only after approval; full when every line reached its qty', () => {
    expect(() => assertOrderAction('DRAFT', 'receive')).toThrow(/tidak bisa/);
    expect(() => assertOrderAction('PARTIAL', 'receive')).not.toThrow();
    expect(() => assertOrderAction('RECEIVED', 'close')).toThrow();
    expect(orderStatusAfterReceipt([{ qty: '10', qtyReceived: '10' }, { qty: '5', qtyReceived: '2' }])).toBe('PARTIAL');
    expect(orderStatusAfterReceipt([{ qty: '10', qtyReceived: '10.2' }])).toBe('RECEIVED');
  });
});
