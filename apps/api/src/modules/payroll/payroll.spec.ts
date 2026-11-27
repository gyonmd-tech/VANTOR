import { describe, expect, it } from 'vitest';
import { Money } from '@vantor/domain-kit';
import { payslip } from '@vantor/payroll-core';
import { journalAmounts, monthEnd, runLabel } from './runs.service.js';
import { bankFile, bankOf } from './bank-files.js';
import { payrollRunJournal, totals } from '../accounting/domain/posting.js';

const rules = { workWeek: 6 as const, absentDivisor: 25, latePerMinute: 1000, netFloorPct: 60 };

describe('payroll journal amounts', () => {
  const cases = [
    payslip({ frequency: 'MONTHLY', workdays: 24, fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 4_800_000 }], perDay: [{ code: 'MAKAN', label: 'Makan', perDay: 25_000 }], attendance: { present: 22, absent: 2, lateMinutes: 38, overtime: [{ hours: 2, kind: 'WORKDAY' }] }, rules, tax: { method: 'GROSS', ptkp: 'TK/0' }, bpjs: {}, adjustments: [{ code: 'SERAGAM', label: 'Seragam', amount: -150_000, taxable: false }], installments: [{ ref: 'L1', label: 'Kasbon', amount: 300_000 }] }),
    payslip({ frequency: 'MONTHLY', workdays: 22, fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 25_000_000 }], perDay: [], attendance: { present: 22, absent: 0, lateMinutes: 0, overtime: [] }, rules, tax: { method: 'GROSS_UP', ptkp: 'K/1' }, bpjs: {} }),
    payslip({ frequency: 'MONTHLY', workdays: 22, fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 10_000_000 }], perDay: [], attendance: { present: 22, absent: 0, lateMinutes: 0, overtime: [] }, rules, tax: { method: 'GROSS', ptkp: 'TK/0' }, bpjs: { enrol: { kesehatan: false, jht: false, jkk: false, jkm: false, jp: false } }, annual: { months: 12, grossBefore: 110_000_000, pensionBefore: 0, withheldBefore: 3_500_000 } }),
  ];
  it.each(cases.map((p, i) => [i, p] as const))('case %i: the run journal balances and owes exactly the net pay', (_i, p) => {
    const a = journalAmounts(p);
    expect(a.net).toBe(p.net);
    const j = payrollRunJournal({ runId: 'r', runNo: 'GJ-2026-11', date: '2026-11-30', byBranch: [{ branchId: 'b', ...a }] })!;
    const t = totals(j.lines);
    expect(t.debit.toString()).toBe(t.credit.toString());
    const owed = j.lines.filter((l) => l.key === 'SALARY_PAYABLE').reduce((x, l) => x.plus(l.credit).minus(l.debit), Money.zero());
    expect(owed.toString()).toBe(p.net);
  });
  it('instalments go to employee receivable, the refund reduces PPh 21 payable', () => {
    expect(journalAmounts(cases[0]!).receivable).toBe('300000.00');
    expect(Number(journalAmounts(cases[2]!).pph21)).toBeLessThan(0);
  });
});

describe('payroll helpers', () => {
  it('month end and labels', () => {
    expect(monthEnd('2026-02')).toBe('2026-02-28');
    expect(monthEnd('2028-02')).toBe('2028-02-29');
    expect(runLabel('BULANAN', '2026-11-01', '2026-11-30')).toBe('November 2026');
  });
  it('bank family from the bank name', () => {
    expect(bankOf('Bank Central Asia (BCA)')).toBe('BCA');
    expect(bankOf('Bank Mandiri')).toBe('MANDIRI');
    expect(bankOf('Jago')).toBeNull();
  });
  it('bank files: digits only for accounts, whole rupiah, header totals', () => {
    const rows = [{ employeeCode: 'K1', name: 'Siti "Ani" Rahma', bankName: 'BCA', account: '123-456 7890', amount: '4608000.00' }, { employeeCode: 'K2', name: 'Budi', bankName: 'BCA', account: '0987654321', amount: '5000000.50' }];
    const bca = bankFile('BCA', { runNo: 'GJ-2026-11', stage: 1, date: '2026-11-28' }, rows);
    expect(bca.filename).toBe('GJ-2026-11-tahap1-bca.csv');
    expect(bca.content.split('\r\n')[1]).toBe('1,1234567890,Siti Ani Rahma,4608000,GAJI GJ-2026-11');
    expect(bankFile('MANDIRI', { runNo: 'GJ-2026-11', stage: 1, date: '2026-11-28' }, rows).content.split('\r\n')[0]).toBe('P,20261128,,2,9608001');
    expect(bankFile('CSV', { runNo: 'GJ-2026-11', stage: 2, date: '2026-11-28' }, rows).content).toContain('"Siti \'Ani\' Rahma"');
  });
});
