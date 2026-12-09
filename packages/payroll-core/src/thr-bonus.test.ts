import { describe, expect, it } from 'vitest';
import { attendanceBonus, averageMonthly, irregularSlip, irregularTax, multipleBonus, salesIncentive, thrAmount } from './thr-bonus.js';
import { pph21Ter } from './tax.js';

describe('THR (Permenaker 6/2016)', () => {
  it('< 1 month none, prorata to 12, full from 12', () => {
    expect(thrAmount({ tenureMonths: 0, monthlyWage: 5_000_000 }).toString()).toBe('0.00');
    expect(thrAmount({ tenureMonths: 3, monthlyWage: 5_000_000 }).toString()).toBe('1250000.00');
    expect(thrAmount({ tenureMonths: 11, monthlyWage: 4_800_000 }).toString()).toBe('4400000.00');
    expect(thrAmount({ tenureMonths: 12, monthlyWage: 4_800_000 }).toString()).toBe('4800000.00');
    expect(thrAmount({ tenureMonths: 60, monthlyWage: 4_800_000 }).toString()).toBe('4800000.00');
  });
  it('daily worker: average of the months with pay, at most the last 12', () => {
    expect(averageMonthly([3_600_000, 3_900_000, 0]).toString()).toBe('3750000.00');
    expect(averageMonthly([]).toString()).toBe('0.00');
  });
});

describe('bonus rules', () => {
  it('× months of pay from a minimum tenure', () => {
    expect(multipleBonus({ basic: 4_000_000, multiple: 1.5, tenureMonths: 14, minTenureMonths: 12 }).toString()).toBe('6000000.00');
    expect(multipleBonus({ basic: 4_000_000, multiple: 1.5, tenureMonths: 6, minTenureMonths: 12 }).toString()).toBe('0.00');
  });
  it('perfect attendance: no absence, and no late minutes when required', () => {
    expect(attendanceBonus({ absent: 0, lateMinutes: 0, amount: 300_000, noLate: true, workdays: 24 }).toString()).toBe('300000.00');
    expect(attendanceBonus({ absent: 0, lateMinutes: 12, amount: 300_000, noLate: true, workdays: 24 }).toString()).toBe('0.00');
    expect(attendanceBonus({ absent: 0, lateMinutes: 12, amount: 300_000, noLate: false, workdays: 24 }).toString()).toBe('300000.00');
    expect(attendanceBonus({ absent: 1, lateMinutes: 0, amount: 300_000, noLate: false, workdays: 24 }).toString()).toBe('0.00');
  });
  it('sales incentive: marginal tiers', () => {
    const tiers = [{ from: 0, pct: 0 }, { from: 50_000_000, pct: 1 }, { from: 100_000_000, pct: 2 }];
    expect(salesIncentive({ revenue: 40_000_000, tiers }).toString()).toBe('0.00');
    expect(salesIncentive({ revenue: 80_000_000, tiers }).toString()).toBe('300000.00');
    expect(salesIncentive({ revenue: 130_000_000, tiers }).toString()).toBe('1100000.00');
  });
});

describe('PPh 21 on THR/bonus — difference of TER (Q7)', () => {
  it('TER(regular + extra) − TER(regular)', () => {
    // 5,0 jt regular (TER A 0%) + THR 5,0 jt → 10,0 jt at 2% = 200.000; tax on 5 jt alone = 0.
    const r = irregularTax({ regularTaxable: 5_000_000, extraTaxable: 5_000_000, ptkp: 'TK/0', method: 'GROSS' });
    expect(r.pph.toString()).toBe('200000.00');
    expect(r.rate).toBe(2);
  });
  it('the tax already on the salary is not charged twice', () => {
    const reg = 10_000_000;
    const r = irregularTax({ regularTaxable: reg, extraTaxable: 2_000_000, ptkp: 'TK/0', method: 'GROSS' });
    expect(r.pph.toString()).toBe(pph21Ter(12_000_000, 'A').tax.minus(pph21Ter(reg, 'A').tax).toString());
  });
  it('gross-up: the allowance equals the extra tax it causes', () => {
    const r = irregularTax({ regularTaxable: 9_000_000, extraTaxable: 9_000_000, ptkp: 'K/1', method: 'GROSS_UP' });
    expect(r.allowance.toString()).toBe(r.pph.toString());
    expect(pph21Ter(18_000_000 + Number(r.allowance.toString()), 'B').tax.minus(pph21Ter(9_000_000, 'B').tax).toString()).toBe(r.pph.toString());
  });
});

describe('THR/bonus slip', () => {
  it('earnings, tax, net; leaving staff repay without a floor', () => {
    const p = irregularSlip({ items: [{ code: 'THR', label: 'THR Idul Fitri', amount: 5_000_000 }], regularTaxable: 5_000_000, tax: { method: 'GROSS', ptkp: 'TK/0' }, installments: [{ ref: 'L:3', label: 'Cicilan pinjaman 3/4', amount: 2_000_000 }] });
    expect(p.pph21).toBe('200000.00');
    expect(p.lines.find((l) => l.code === 'CICIL:L:3')?.amount).toBe('2000000.00');
    expect(p.net).toBe('2800000.00');
    expect(p.bpjsEmployee).toBe('0.00');
  });
  it('instalments larger than the net are only partly taken', () => {
    const p = irregularSlip({ items: [{ code: 'BONUS', label: 'Bonus', amount: 1_000_000 }], regularTaxable: 0, tax: { method: 'GROSS', ptkp: 'TK/0' }, installments: [{ ref: 'L:1', label: 'Cicilan', amount: 3_000_000 }] });
    expect(p.net).toBe('0.00');
    expect(p.deferred).toEqual([{ ref: 'L:1', label: 'Cicilan', amount: '2000000.00' }]);
  });
});
