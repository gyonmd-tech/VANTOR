import { describe, expect, it } from 'vitest';
import { bpjs, FULL_ENROLMENT } from './bpjs.js';
import { dailyToMonthly, overtimeBase, overtimeMultipliers, overtimePay } from './overtime.js';

describe('bpjs — contributions on the wage base', () => {
  it('Rp 5 jt, all programs, lowest risk', () => {
    const r = bpjs(5_000_000);
    expect(r.employer.kesehatan.toString()).toBe('200000.00');
    expect(r.employer.jht.toString()).toBe('185000.00');
    expect(r.employer.jkk.toString()).toBe('12000.00');
    expect(r.employer.jkm.toString()).toBe('15000.00');
    expect(r.employer.jp.toString()).toBe('100000.00');
    expect(r.employer.total.toString()).toBe('512000.00');
    expect(r.employee.kesehatan.toString()).toBe('50000.00');
    expect(r.employee.jht.toString()).toBe('100000.00');
    expect(r.employee.jp.toString()).toBe('50000.00');
    expect(r.employee.total.toString()).toBe('200000.00');
  });
  it('taxable employer benefit = Kesehatan + JKK + JKM; pension = employee JHT + JP', () => {
    const r = bpjs(5_000_000);
    expect(r.taxableBenefit.toString()).toBe('227000.00');
    expect(r.pensionContribution.toString()).toBe('150000.00');
  });
  it('Rp 20 jt: Kesehatan capped at Rp 12 jt, JP at its cap, JHT uncapped', () => {
    const r = bpjs(20_000_000);
    expect(r.employer.kesehatan.toString()).toBe('480000.00');
    expect(r.employee.kesehatan.toString()).toBe('120000.00');
    expect(r.employer.jp.toString()).toBe('210948.00');
    expect(r.employee.jp.toString()).toBe('105474.00');
    expect(r.employer.jht.toString()).toBe('740000.00');
    expect(r.employee.jht.toString()).toBe('400000.00');
  });
  it('JKK follows the risk level (sedang 0,89%)', () => expect(bpjs(5_000_000, FULL_ENROLMENT, 'SEDANG').employer.jkk.toString()).toBe('44500.00'));
  it('a program not enrolled is zero', () => {
    const r = bpjs(5_000_000, { ...FULL_ENROLMENT, jp: false });
    expect(r.employer.jp.toString()).toBe('0.00');
    expect(r.employee.jp.toString()).toBe('0.00');
    expect(r.employee.total.toString()).toBe('150000.00');
  });
  it('odd wage rounds each contribution to the rupiah', () => {
    const r = bpjs(4_550_000);
    expect(r.employee.kesehatan.toString()).toBe('45500.00');
    expect(r.employee.jht.toString()).toBe('91000.00');
    expect(r.employee.jp.toString()).toBe('45500.00');
  });
  it('zero wage → zero', () => expect(bpjs(0).employer.total.toString()).toBe('0.00'));
});

describe('overtime — PP 35/2021', () => {
  it('workday 1 hour → 1,5×', () => expect(overtimeMultipliers({ hours: 1, kind: 'WORKDAY' }, 6)).toEqual([1.5]));
  it('workday 3 hours → 1,5 + 2 + 2', () => expect(overtimeMultipliers({ hours: 3, kind: 'WORKDAY' }, 6)).toEqual([1.5, 2, 2]));
  it('workday half an hour → half of 1,5×', () => expect(overtimeMultipliers({ hours: 0.5, kind: 'WORKDAY' }, 6)).toEqual([0.75]));
  it('rest day, 6-day week, 10 hours → 7×2 + 3 + 2×4 = 25', () => expect(overtimeMultipliers({ hours: 10, kind: 'REST_DAY' }, 6).reduce((a, b) => a + b, 0)).toBe(25));
  it('rest day, 5-day week, 11 hours → 8×2 + 3 + 2×4 = 27', () => expect(overtimeMultipliers({ hours: 11, kind: 'REST_DAY' }, 5).reduce((a, b) => a + b, 0)).toBe(27));
  it('holiday on the shortest day, 8 hours → 5×2 + 3 + 2×4 = 21', () => expect(overtimeMultipliers({ hours: 8, kind: 'SHORT_REST_DAY' }, 6).reduce((a, b) => a + b, 0)).toBe(21));
  it('Rp 4,8 jt, 3 hours on a workday → 5,5 × 1/173 × 4,8 jt = Rp 152.601', () => {
    const r = overtimePay(4_800_000, [{ hours: 3, kind: 'WORKDAY' }]);
    expect(r.paidHours).toBe(5.5);
    expect(r.amount.toString()).toBe('152601.00');
  });
  it('two workdays of 2 hours → 7 paid hours', () => expect(overtimePay(4_800_000, [{ hours: 2, kind: 'WORKDAY' }, { hours: 2, kind: 'WORKDAY' }]).paidHours).toBe(7));
  it('no overtime → zero', () => expect(overtimePay(4_800_000, []).amount.toString()).toBe('0.00'));
  it('daily wage to monthly: ×25 (6-day) and ×21 (5-day)', () => {
    expect(dailyToMonthly(150_000, 6).toString()).toBe('3750000.00');
    expect(dailyToMonthly(150_000, 5).toString()).toBe('3150000.00');
  });
  it('base is at least 75% of the total wage when variable pay is large', () => {
    expect(overtimeBase(4_000_000, 2_000_000).toString()).toBe('4500000.00');
    expect(overtimeBase(5_000_000, 1_000_000).toString()).toBe('5000000.00');
  });
});
