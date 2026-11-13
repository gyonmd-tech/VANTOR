import { describe, expect, it } from 'vitest';
import { Money } from '@vantor/domain-kit';
import {
  assertBalanced,
  cashVoucherJournal,
  goodsReceiptJournal,
  jakartaDate,
  paymentJournal,
  purchaseReturnJournal,
  reversalLines,
  stockJournal,
  supplierInvoiceJournal,
  totals,
  type DraftLine,
} from './posting.js';
import { agingColumn, apBucket, checkAllocation, landingDate, lastDay, normalBalance, periodOf } from './periods.js';

const pick = (lines: DraftLine[], key: string) => lines.filter((l) => l.key === key || l.accountId === key);
const BR = { DC: 'b-dc', BKS: 'b-bks' };
const branchOf = (wh: string) => (wh === 'gd-ckr' ? BR.DC : BR.BKS);

describe('stock journals (ADR-017)', () => {
  it('opening stock: inventory per branch against opening equity', () => {
    const j = stockJournal(
      { movementType: 'OPENING', sourceId: 's', sourceNo: 'OPEN-1', date: '2026-11-01', lines: [{ warehouseId: 'gd-ckr', qtyBase: '10', unitCost: '1500.5' }, { warehouseId: 'gd-bks', qtyBase: '3', unitCost: '2000' }] },
      branchOf,
    )!;
    expect(j.sourceType).toBe('OPENING');
    expect(pick(j.lines, 'INVENTORY').map((l) => [l.branchId, l.debit])).toEqual([
      [BR.BKS, '6000.00'],
      [BR.DC, '15005.00'],
    ]);
    expect(pick(j.lines, 'OPENING_EQUITY').map((l) => l.credit)).toEqual(['6000.00', '15005.00']);
    expect(assertBalanced(j.lines).toString()).toBe('21005.00');
  });

  it('negative adjustment: stock variance expense / inventory', () => {
    const j = stockJournal({ movementType: 'ADJ', sourceId: 's', sourceNo: 'ADJ-1', date: '2026-11-02', lines: [{ warehouseId: 'gd-ckr', qtyBase: '-2', unitCost: '7938' }] }, branchOf)!;
    expect(pick(j.lines, 'STOCK_VARIANCE')[0]!.debit).toBe('15876.00');
    expect(pick(j.lines, 'INVENTORY')[0]!.credit).toBe('15876.00');
  });

  it('M7 register sales/returns are journaled by the session summary (ADR-026); other POS-typed movements still post', () => {
    const line = [{ warehouseId: 'gd-bks', qtyBase: '-2', unitCost: '3500' }];
    expect(stockJournal({ movementType: 'POS', sourceType: 'POS', sourceId: 's', sourceNo: 'BKS2611000001', date: '2026-11-12', lines: line }, branchOf)).toBeNull();
    expect(stockJournal({ movementType: 'PRN', sourceType: 'PRN', sourceId: 's', sourceNo: 'BKSR2611', date: '2026-11-12', lines: [{ ...line[0]!, qtyBase: '1' }] }, branchOf)).toBeNull();
    expect(stockJournal({ movementType: 'POS', sourceType: 'TEST', sourceId: 's', sourceNo: 'T', date: '2026-11-12', lines: line }, branchOf)).not.toBeNull();
  });

  it('transfer DC → store moves value between branches; inside one branch it is skipped', () => {
    const lines = [
      { warehouseId: 'gd-ckr', qtyBase: '-24', unitCost: '1000' },
      { warehouseId: 'gd-bks', qtyBase: '24', unitCost: '1000' },
    ];
    const j = stockJournal({ movementType: 'TRF_OUT', sourceId: 's', sourceNo: 'TRF-1', date: '2026-11-03', lines }, branchOf)!;
    expect(j.lines).toHaveLength(2);
    expect(pick(j.lines, 'INVENTORY').find((l) => l.branchId === BR.BKS)!.debit).toBe('24000.00');
    expect(stockJournal({ movementType: 'MOVE', sourceId: 's', sourceNo: 'M', date: '2026-11-03', lines: [lines[0]!, { ...lines[1]!, warehouseId: 'gd-ckr' }] }, branchOf)).toBeNull();
  });

  it('GR and purchase-return stock movements are journaled from purchasing events', () => {
    expect(stockJournal({ movementType: 'GR', sourceId: 's', sourceNo: 'GR', date: '2026-11-03', lines: [{ warehouseId: 'gd-ckr', qtyBase: '1', unitCost: '1' }] }, branchOf)).toBeNull();
    expect(stockJournal({ movementType: 'RET', sourceId: 's', sourceNo: 'R', date: '2026-11-03', lines: [{ warehouseId: 'gd-ckr', qtyBase: '-1', unitCost: '1' }] }, branchOf)).toBeNull();
  });
});

describe('purchasing journals', () => {
  it('goods receipt: inventory / GRNI; bonus-only receipt has no journal', () => {
    const j = goodsReceiptJournal({ receiptId: 'r', docNo: 'GR-1', date: '2026-11-04', value: '1250000', branchId: BR.DC, supplierId: 'sup', supplierName: 'PT A' })!;
    expect(j.lines.map((l) => [l.key, l.debit, l.credit])).toEqual([
      ['INVENTORY', '1250000.00', '0.00'],
      ['GRNI', '0.00', '1250000.00'],
    ]);
    expect(goodsReceiptJournal({ receiptId: 'r', docNo: 'GR-2', date: '2026-11-04', value: '0', branchId: BR.DC, supplierId: 'sup', supplierName: 'PT A' })).toBeNull();
  });

  it('PKP invoice 3% above the GR value: GRNI + VAT in + price variance / AP', () => {
    const j = supplierInvoiceJournal({
      invoiceId: 'i',
      docNo: 'PI-1',
      supplierInvoiceNo: 'INV/9',
      supplierId: 'sup',
      supplierName: 'PT A',
      date: '2026-11-05',
      isPkp: true,
      vatAmount: '113300',
      total: '1143300',
      grValueByBranch: [{ branchId: BR.DC, value: '1000000' }],
      apBranchId: BR.DC,
    });
    expect(pick(j.lines, 'GRNI')[0]!.debit).toBe('1000000.00');
    expect(pick(j.lines, 'VAT_IN')[0]!.debit).toBe('113300.00');
    expect(pick(j.lines, 'PRICE_VARIANCE')[0]!.debit).toBe('30000.00');
    expect(pick(j.lines, 'AP')[0]!.credit).toBe('1143300.00');
    assertBalanced(j.lines);
  });

  it('non-PKP invoice: VAT stays in the cost, no VAT-in line', () => {
    const j = supplierInvoiceJournal({ invoiceId: 'i', docNo: 'PI-2', supplierInvoiceNo: 'X', supplierId: 's', supplierName: 'S', date: '2026-11-05', isPkp: false, vatAmount: '110000', total: '1110000', grValueByBranch: [{ branchId: BR.DC, value: '1110000' }], apBranchId: BR.DC });
    expect(pick(j.lines, 'VAT_IN')).toHaveLength(0);
    expect(pick(j.lines, 'PRICE_VARIANCE')).toHaveLength(0);
    assertBalanced(j.lines);
  });

  it('return after invoicing: debit note to AP incl. VAT, cheaper average cost → variance', () => {
    const j = purchaseReturnJournal({ returnId: 'r', docNo: 'PRT-1', supplierId: 's', supplierName: 'S', date: '2026-11-06', branchId: BR.DC, isPkp: true, vatRate: '11', stockValue: '19500', uninvoicedGrValue: '0', invoicedDpp: '20000' })!;
    expect(pick(j.lines, 'AP')[0]!.debit).toBe('22200.00');
    expect(pick(j.lines, 'VAT_IN')[0]!.credit).toBe('2200.00');
    expect(pick(j.lines, 'INVENTORY')[0]!.credit).toBe('19500.00');
    expect(pick(j.lines, 'PRICE_VARIANCE')[0]!.credit).toBe('500.00');
    assertBalanced(j.lines);
  });

  it('return before invoicing reduces GRNI only', () => {
    const j = purchaseReturnJournal({ returnId: 'r', docNo: 'PRT-2', supplierId: 's', supplierName: 'S', date: '2026-11-06', branchId: BR.DC, isPkp: true, vatRate: '11', stockValue: '20000', uninvoicedGrValue: '20000', invoicedDpp: '0' })!;
    expect(j.lines.map((l) => l.key)).toEqual(['GRNI', 'INVENTORY']);
  });
});

describe('finance documents', () => {
  it('payment with a bank fee and a discount', () => {
    const j = paymentJournal({ paymentId: 'p', docNo: 'PAY-1', date: '2026-11-07', supplierId: 's', supplierName: 'S', cashAccountId: 'acc-bca', cashBranchId: 'ho', allocated: '1500000', bankFee: '6500', discount: '15000', reference: 'TRX1' });
    expect(pick(j.lines, 'AP')[0]!.debit).toBe('1500000.00');
    expect(pick(j.lines, 'acc-bca')[0]!.credit).toBe('1491500.00');
    expect(pick(j.lines, 'PURCHASE_DISCOUNT')[0]!.credit).toBe('15000.00');
    assertBalanced(j.lines);
  });

  it('cash out with two expense lines; transfer between accounts', () => {
    const out = cashVoucherJournal({ voucherId: 'v', docNo: 'CB-1', kind: 'OUT', date: '2026-11-08', description: 'Listrik', cashAccountId: 'kas', cashBranchId: 'ho', amount: '0', lines: [{ accountId: 'listrik', branchId: 'ho', amount: '700000', memo: null }, { accountId: 'listrik', branchId: 'bks', amount: '300000', memo: null }] });
    expect(totals(out.lines).debit.toString()).toBe('1000000.00');
    expect(pick(out.lines, 'kas')[0]!.credit).toBe('1000000.00');
    const trf = cashVoucherJournal({ voucherId: 'v', docNo: 'CB-2', kind: 'TRANSFER', date: '2026-11-08', description: 'Isi kas', cashAccountId: 'bca', cashBranchId: 'ho', toCashAccountId: 'kas-bks', toCashBranchId: 'bks', amount: '2000000', lines: [] });
    expect(trf.lines.map((l) => [l.accountId, l.branchId, l.debit, l.credit])).toEqual([
      ['kas-bks', 'bks', '2000000.00', '0.00'],
      ['bca', 'ho', '0.00', '2000000.00'],
    ]);
  });

  it('balance check and reversal', () => {
    expect(() => assertBalanced([{ key: 'AP', branchId: null, debit: '10.00', credit: '0.00' }])).toThrow(/tidak seimbang/);
    expect(() => assertBalanced([])).toThrow(/tanpa nilai/);
    const rev = reversalLines([{ debit: '5.00', credit: '0.00' }]);
    expect(rev[0]).toEqual({ debit: '0.00', credit: '5.00' });
  });
});

describe('periods & AP helpers (ADR-018)', () => {
  it('jakarta date crosses midnight', () => {
    expect(jakartaDate('2026-10-31T18:30:00.000Z')).toBe('2026-11-01');
    expect(jakartaDate('2026-10-31T16:59:00.000Z')).toBe('2026-10-31');
  });
  it('late event in a closed period lands on the first day of the next open one', () => {
    const closed = new Set(['2026-9', '2026-10']);
    const isClosed = (p: { year: number; month: number }) => closed.has(`${p.year}-${p.month}`);
    expect(landingDate('2026-09-30', isClosed)).toEqual({ date: '2026-11-01', redirectedFrom: '2026-09' });
    expect(landingDate('2026-11-10', isClosed)).toEqual({ date: '2026-11-10', redirectedFrom: null });
    expect(periodOf('2026-12-31')).toEqual({ year: 2026, month: 12 });
    expect(lastDay({ year: 2028, month: 2 })).toBe('2028-02-29');
  });
  it('normal balance, buckets, aging, allocation', () => {
    expect(normalBalance('LIABILITY', '100', '250').toString()).toBe('150.00');
    expect(normalBalance('ASSET', '100', '250').toString()).toBe('-150.00');
    expect(apBucket('2026-11-09', '2026-11-10')).toBe('OVERDUE');
    expect(apBucket('2026-11-17', '2026-11-10')).toBe('WEEK');
    expect(apBucket('2026-12-10', '2026-11-10')).toBe('MONTH');
    expect(agingColumn(45)).toBe('d31_60');
    expect(checkAllocation('1000.00', '1000.01')).toMatch(/Melebihi/);
    expect(checkAllocation('1000.00', '400')).toBeNull();
    expect(checkAllocation('-22200.00', '-22200')).toBeNull();
    expect(checkAllocation('-22200.00', '100')).toMatch(/minus/);
    expect(Money.of('1').toString()).toBe('1.00');
  });
});
