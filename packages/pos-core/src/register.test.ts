import { describe, expect, it } from 'vitest';
import { Money } from '@vantor/domain-kit';
import {
  assertRefund,
  assertReturnWindow,
  assertReturnable,
  creditDecision,
  denominationTotal,
  discountAuthority,
  drawerVariance,
  expectedDrawer,
  isBalanced,
  mdrAmount,
  mergeLines,
  sessionJournalLines,
  settlePayments,
  settlementResult,
  voucherCode,
  type SessionFigures,
} from './register.js';

describe('drawer (POS-R05/R13)', () => {
  it('counts denominations and refuses unknown ones', () => {
    expect(denominationTotal({ '100000': 3, '50000': 1, '500': 4 })).toBe('352000.00');
    expect(() => denominationTotal({ '75000': 1 })).toThrow(/tidak dikenal/);
  });

  it('expected cash = float + net cash − refunds − drops − petty + top-ups', () => {
    expect(expectedDrawer({ openingFloat: '500000', cashNet: '2350000', cashRefunds: '25000', drops: '2000000', petty: '15000', floatIn: '100000' })).toBe('910000.00');
  });

  it('variance above the limit needs a note and verification', () => {
    expect(drawerVariance('990000', '1000000', 50000, null)).toEqual({ variance: '-10000.00', needsVerify: false });
    expect(() => drawerVariance('940000', '1000000', 50000, '')).toThrow(/tulis penjelasannya/);
    expect(drawerVariance('1060000', '1000000', 50000, 'Uang pas pelanggan')).toEqual({ variance: '60000.00', needsVerify: true });
  });
});

describe('discount authority (POS-R03)', () => {
  it('cashier ≤ 5%, store head PIN ≤ 10%, refused above', () => {
    expect(discountAuthority('5', { cashier: 5, head: 10 })).toBe('NONE');
    expect(discountAuthority('8', { cashier: 5, head: 10 })).toBe('PIN');
    expect(() => discountAuthority('12', { cashier: 5, head: 10 })).toThrow(/melebihi batas/);
  });
});

describe('payments (POS-R10/R11)', () => {
  it('cash gives change; non-cash never exceeds the total', () => {
    expect(settlePayments('87500', [{ method: 'CASH', amount: '100000' }], { allowCredit: false })).toMatchObject({ change: '12500.00', cashNet: '87500.00', credit: '0.00' });
    const mixed = settlePayments('150000', [{ method: 'QRIS', amount: '100000', providerId: 'p', reference: 'RRN123' }, { method: 'CASH', amount: '60000' }], { allowCredit: false });
    expect(mixed).toMatchObject({ nonCash: '100000.00', cash: '60000.00', change: '10000.00', cashNet: '50000.00' });
    expect(() => settlePayments('50000', [{ method: 'DEBIT', amount: '60000', providerId: 'p', reference: '123456' }], { allowCredit: false })).toThrow(/melebihi total/);
  });

  it('provider payments need a provider and a reference', () => {
    expect(() => settlePayments('10000', [{ method: 'QRIS', amount: '10000', reference: 'abc' }], { allowCredit: false })).toThrow(/penyedia/);
    expect(() => settlePayments('10000', [{ method: 'QRIS', amount: '10000', providerId: 'p' }], { allowCredit: false })).toThrow(/referensi/);
  });

  it('a shortfall is a bon only when allowed', () => {
    expect(() => settlePayments('100000', [{ method: 'CASH', amount: '40000' }], { allowCredit: false })).toThrow(/kurang/);
    expect(settlePayments('100000', [{ method: 'CASH', amount: '40000' }], { allowCredit: true })).toMatchObject({ credit: '60000.00', change: '0.00' });
    expect(settlePayments('100000', [], { allowCredit: true }).credit).toBe('100000.00');
  });

  it('vouchers and exchange credit count as non-cash', () => {
    expect(settlePayments('30000', [{ method: 'VOUCHER', amount: '20000' }, { method: 'CASH', amount: '10000' }], { allowCredit: false })).toMatchObject({ nonCash: '20000.00', change: '0.00' });
    expect(settlePayments('30000', [{ method: 'EXCHANGE', amount: '30000' }], { allowCredit: false }).cashNet).toBe('0.00');
  });
});

describe('bon (POS-R09)', () => {
  const base = { creditLimit: '5000000', termDays: 14, exposure: '4500000', amount: '400000', overdueDays: 0, overdueThreshold: 30, tolerancePct: 10 };
  it('within the limit, PIN up to the tolerance, refused beyond', () => {
    expect(creditDecision(base)).toBe('OK');
    expect(creditDecision({ ...base, amount: '900000' })).toBe('PIN');
    expect(() => creditDecision({ ...base, amount: '1100000' })).toThrow(/melebihi limit/);
  });
  it('cash customers and old overdue invoices cannot take a bon', () => {
    expect(() => creditDecision({ ...base, termDays: 0 })).toThrow(/tidak punya fasilitas/);
    expect(() => creditDecision({ ...base, overdueDays: 45 })).toThrow(/lewat jatuh tempo/);
  });
});

describe('returns (POS-R12)', () => {
  it('window, remaining qty, refund method', () => {
    expect(() => assertReturnWindow('2026-11-01', '2026-11-08', 7)).not.toThrow();
    expect(() => assertReturnWindow('2026-11-01', '2026-11-09', 7)).toThrow(/8 hari/);
    expect(() => assertReturnable({ qty: '3', qtyReturned: '2' }, '2', 'Teh')).toThrow(/sisa yang bisa diretur 1/);
    expect(() => assertRefund('CREDIT_NOTE', { creditAmount: '0', hasProvider: false }, null)).toThrow(/bon/);
    expect(() => assertRefund('ORIGINAL', { creditAmount: '0', hasProvider: false }, null)).toThrow(/non-tunai/);
    expect(() => assertRefund('ORIGINAL', { creditAmount: '0', hasProvider: true }, 'p')).not.toThrow();
  });
});

describe('settlement (POS-R15)', () => {
  it('MDR from the rate; a difference needs a reason', () => {
    expect(mdrAmount('1000000', '0.7')).toBe('7000.00');
    expect(settlementResult('1000000', '0.7', '993000', null)).toEqual({ mdr: '7000.00', expectedNet: '993000.00', difference: '0.00' });
    expect(() => settlementResult('1000000', '0.7', '990000', null)).toThrow(/alasannya/);
  });
});

describe('session journal (ADR-026)', () => {
  const f: SessionFigures = {
    retailSubtotal: '900900.90',
    wholesaleSubtotal: '180180.18',
    salesVat: '118918.92',
    cashNet: '700000',
    card: '300000',
    voucherUsed: '20000',
    exchangeIn: '30000',
    credit: [{ customerId: 'c1', amount: '150000' }],
    returnSubtotal: '45045.05',
    returnVat: '4954.95',
    refundCash: '10000',
    refundCard: '0',
    voucherIssued: '10000',
    exchangeOut: '30000',
    creditNotes: [],
    salesCost: '800000',
    returnCost: '35000',
    drops: '500000',
    petty: [{ category: 'SUPPLIES', amount: '15000' }],
    floatIn: '0',
    variance: '-5000',
    counted: '670000',
  };
  it('balances, merges per account and leaves the drawer at minus the float', () => {
    const lines = mergeLines(sessionJournalLines(f, 'b1', 'safe'));
    expect(isBalanced(lines)).toBe(true);
    const drawer = lines.filter((l) => l.key === 'DRAWER_CASH');
    expect(drawer).toHaveLength(1);
    // float 500.000: 500k + 700k − 10k − 500k − 15k − 5k (variance) = 670k counted → drawer net −500k (the float).
    expect(Money.of(drawer[0]!.debit).minus(drawer[0]!.credit).toString()).toBe('-500000.00');
    expect(lines.find((l) => l.key === 'AR')).toMatchObject({ partnerId: 'c1', debit: '150000.00' });
    expect(lines.find((l) => l.key === 'COGS')!.debit).toBe('765000.00');
    expect(lines.find((l) => l.key === 'CASH_VARIANCE')!.debit).toBe('5000.00');
    expect(lines.find((l) => l.accountId === 'safe')!.debit).toBe('1170000.00');
  });
});

describe('voucher code', () => {
  it('is readable and grouped', () => {
    const c = voucherCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 31]));
    expect(c).toMatch(/^V-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(c).not.toMatch(/[01IO]/);
  });
});
