import { describe, expect, it } from 'vitest';
import { payslip, type PayslipInput } from './payslip.js';
import { pph21Ter } from './tax.js';
import { TARIFFS_2026 } from './tariffs.js';

const NO_BPJS = { kesehatan: false, jht: false, jkk: false, jkm: false, jp: false };
const rules = { workWeek: 6 as const, absentDivisor: 25, latePerMinute: 1000, netFloorPct: 60 };
const base = (o: Partial<PayslipInput> = {}): PayslipInput => ({
  frequency: 'MONTHLY',
  workdays: 24,
  fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 4_800_000 }],
  perDay: [],
  attendance: { present: 24, absent: 0, lateMinutes: 0, overtime: [] },
  rules,
  tax: { method: 'GROSS', ptkp: 'TK/0' },
  bpjs: {},
  ...o,
});
const line = (p: ReturnType<typeof payslip>, code: string) => p.lines.find((l) => l.code === code)?.amount;

describe('payslip — monthly cashier (reference case)', () => {
  // Pokok 4,8 jt; makan 25.000 × 24; lembur 2 × 2 jam di hari kerja; telat 38 menit.
  const p = payslip(base({
    perDay: [{ code: 'MAKAN', label: 'Uang makan', perDay: 25_000 }],
    attendance: { present: 24, absent: 0, lateMinutes: 38, overtime: [{ hours: 2, kind: 'WORKDAY' }, { hours: 2, kind: 'WORKDAY' }] },
  }));
  it('earnings: 4,8 jt + 600.000 + lembur 194.220 − telat 38.000', () => {
    expect(line(p, 'POKOK')).toBe('4800000.00');
    expect(line(p, 'MAKAN')).toBe('600000.00');
    expect(line(p, 'LEMBUR')).toBe('194220.00');
    expect(line(p, 'TELAT')).toBe('38000.00');
    expect(p.earnings).toBe('5556220.00');
  });
  it('BPJS employee 192.000 on the fixed wage, employer 491.520', () => {
    expect(p.bpjsEmployee).toBe('192000.00');
    expect(p.bpjsEmployer).toBe('491520.00');
  });
  it('PPh 21: taxable gross includes employer Kesehatan, JKK and JKM → TER A 0,5%', () => {
    expect(p.taxableGross).toBe('5774140.00');
    expect(p.pph21Rate).toBe(0.5);
    expect(p.pph21).toBe('28870.00');
  });
  it('net and employer cost', () => {
    expect(p.net).toBe('5335350.00');
    expect(p.employerCost).toBe('6047740.00');
    expect(p.deferred).toEqual([]);
  });
});

describe('payslip — attendance and partial month', () => {
  it('new joiner: basic prorated by workdays employed', () => {
    const p = payslip(base({ workdays: 22, employedWorkdays: 13, fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 4_000_000 }], attendance: { present: 13, absent: 0, lateMinutes: 0, overtime: [] }, bpjs: { enrol: NO_BPJS } }));
    expect(line(p, 'POKOK')).toBe('2363636.00');
    expect(p.warnings.join(' ')).toContain('Prorata 13 dari 22');
  });
  it('3 absent days: 3 × 1/25 × pokok', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 4_500_000 }], attendance: { present: 21, absent: 3, lateMinutes: 0, overtime: [] }, bpjs: { enrol: NO_BPJS } }));
    expect(line(p, 'ALPA')).toBe('540000.00');
    expect(p.earnings).toBe('3960000.00');
  });
  it('absent days do not cut pay when the divisor is 0', () => {
    const p = payslip(base({ rules: { ...rules, absentDivisor: 0 }, attendance: { present: 21, absent: 3, lateMinutes: 0, overtime: [] }, bpjs: { enrol: NO_BPJS } }));
    expect(line(p, 'ALPA')).toBeUndefined();
  });
  it('fixed allowance is part of the BPJS wage base; per-day allowance is not', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 4_000_000 }, { code: 'TUNJ', label: 'Tunjangan jabatan', amount: 1_000_000 }], perDay: [{ code: 'MAKAN', label: 'Uang makan', perDay: 50_000 }] }));
    expect(p.bpjsEmployee).toBe('200000.00');
  });
});

describe('payslip — tax methods', () => {
  it('category C (K/3): 7 jt → 0,5%', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 7_000_000 }], tax: { method: 'GROSS', ptkp: 'K/3' }, bpjs: { enrol: NO_BPJS } }));
    expect(p.pph21).toBe('35000.00');
  });
  it('gross-up: the allowance equals the tax, so net = gross − employee BPJS', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 25_000_000 }, { code: 'TUNJ', label: 'Tunjangan jabatan', amount: 3_400_000 }], tax: { method: 'GROSS_UP', ptkp: 'TK/0' } }));
    expect(p.taxAllowance).toBe(p.pph21);
    expect(pph21Ter(p.taxableGross, 'A').tax.toString()).toBe(p.pph21);
    expect(p.bpjsEmployee).toBe('793474.00');
    expect(p.net).toBe('27606526.00');
  });
  it('taxable bonus raises the bracket', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 5_000_000 }], bpjs: { enrol: NO_BPJS }, adjustments: [{ code: 'BONUS', label: 'Bonus', amount: 1_000_000, taxable: true }] }));
    expect(p.pph21).toBe('45000.00');
    expect(p.net).toBe('5955000.00');
  });
  it('non-taxable deduction adjustment lowers net only', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 5_000_000 }], bpjs: { enrol: NO_BPJS }, adjustments: [{ code: 'SERAGAM', label: 'Potongan seragam', amount: -200_000, taxable: false }] }));
    expect(line(p, 'SERAGAM')).toBe('200000.00');
    expect(p.pph21).toBe('0.00');
    expect(p.net).toBe('4800000.00');
  });
  it('surcharge for an employee without NPWP when the tariff sets one', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 10_000_000 }], bpjs: { enrol: NO_BPJS }, tax: { method: 'GROSS', ptkp: 'TK/0', hasNpwp: false }, tariffs: { ...TARIFFS_2026, noNpwpSurcharge: 20 } }));
    expect(p.pph21).toBe('240000.00');
  });
});

describe('payslip — December settlement', () => {
  const dec = (withheld: number) => payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 10_000_000 }], bpjs: { enrol: NO_BPJS }, annual: { months: 12, grossBefore: 110_000_000, pensionBefore: 0, withheldBefore: withheld } }));
  it('year tax 3 jt − 2,2 jt withheld (TER 2% × 11) → 800.000 this month', () => {
    const p = dec(2_200_000);
    expect(p.pph21).toBe('800000.00');
    expect(p.pph21Rate).toBeNull();
    expect(p.net).toBe('9200000.00');
  });
  it('overpaid → refund is paid out as an earning', () => {
    const p = dec(3_500_000);
    expect(line(p, 'PPH21_LEBIH')).toBe('500000.00');
    expect(p.net).toBe('10500000.00');
  });
});

describe('payslip — weekly daily worker', () => {
  const weekly = (o: Partial<PayslipInput> = {}) => payslip(base({ frequency: 'WEEKLY', workdays: 6, fixed: [], dailyWage: 150_000, perDay: [{ code: 'MAKAN', label: 'Uang makan', perDay: 20_000 }], attendance: { present: 6, absent: 0, lateMinutes: 0, overtime: [] }, bpjs: { charge: false }, ...o }));
  it('daily wage × days + meal; daily TER 0%', () => {
    const p = weekly();
    expect(line(p, 'UPAH_HARIAN')).toBe('900000.00');
    expect(p.earnings).toBe('1020000.00');
    expect(p.pph21).toBe('0.00');
    expect(p.net).toBe('1020000.00');
  });
  it('BPJS charged once a month on daily wage × 25', () => {
    const p = weekly({ bpjs: { charge: true } });
    expect(p.bpjsEmployee).toBe('150000.00');
    expect(p.net).toBe('870000.00');
  });
  it('overtime on the monthly equivalent (150.000 × 25 ÷ 173)', () => {
    const p = weekly({ attendance: { present: 6, absent: 0, lateMinutes: 0, overtime: [{ hours: 2, kind: 'WORKDAY' }] } });
    expect(line(p, 'LEMBUR')).toBe('75867.00');
  });
  it('missing daily wage is flagged', () => expect(weekly({ dailyWage: undefined }).warnings).toContain('Upah harian belum diisi.'));
});

describe('payslip — loan instalments within the net floor (PY-R05)', () => {
  const run = (amount: number) => payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 3_000_000 }], bpjs: { enrol: NO_BPJS }, installments: [{ ref: 'L1', label: 'Cicilan kasbon', amount }] }));
  it('fits → taken in full', () => {
    const p = run(500_000);
    expect(line(p, 'CICIL:L1')).toBe('500000.00');
    expect(p.net).toBe('2500000.00');
    expect(p.deferred).toEqual([]);
  });
  it('too big → only down to 60% of earnings, the rest deferred', () => {
    const p = run(1_500_000);
    expect(line(p, 'CICIL:L1')).toBe('1200000.00');
    expect(p.net).toBe('1800000.00');
    expect(p.deferred).toEqual([{ ref: 'L1', label: 'Cicilan kasbon', amount: '300000.00' }]);
    expect(p.warnings.join(' ')).toContain('ditunda');
  });
  it('net never goes below the floor even with several instalments', () => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 3_000_000 }], bpjs: { enrol: NO_BPJS }, installments: [{ ref: 'A', label: 'Kasbon A', amount: 1_000_000 }, { ref: 'B', label: 'Pinjaman B', amount: 1_000_000 }] }));
    expect(p.net).toBe('1800000.00');
    expect(p.deferred.map((d) => d.amount)).toEqual(['800000.00']);
  });
});

describe('payslip — totals stay consistent', () => {
  it.each([3_700_000, 4_800_000, 6_500_000, 12_000_000, 28_400_000])('net + deductions = gross for pokok %d', (pokok) => {
    const p = payslip(base({ fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: pokok }] }));
    const earn = p.lines.filter((l) => l.kind === 'EARNING').reduce((a, l) => a + Number(l.amount), 0);
    const ded = p.lines.filter((l) => l.kind === 'DEDUCTION').reduce((a, l) => a + Number(l.amount), 0);
    expect(earn - ded).toBe(Number(p.net));
  });
});
