import { describe, expect, it } from 'vitest';
import { Money } from '@vantor/domain-kit';
import { a1Gross, addA1Gross, defaultSlipPrefix, emptyA1Gross, form1721A1, isNik, isNitku, monthsInYear, priorTotals, slipNumber, taxIssues, variance, type A1Gross } from './annual-tax.js';
import { pph21Annual } from './tax.js';
import { irregularSlip } from './thr-bonus.js';
import { payslip } from './payslip.js';

// Reference values computed by hand: UU HPP Pasal 17 & PTKP, PMK 168/2023 (biaya jabatan 5%, maks 500 rb/bulan, 6 jt/tahun).

const gross = (g: Partial<Record<keyof A1Gross, number>>): A1Gross => {
  const out = emptyA1Gross();
  for (const [k, v] of Object.entries(g)) out[k as keyof A1Gross] = Money.of(v);
  return out;
};

describe('a1Gross — payslip lines to 1721-A1 gross lines', () => {
  const slip = {
    taxableGross: '5827000.00',
    lines: [
      { code: 'POKOK', label: 'Gaji pokok', kind: 'EARNING' as const, amount: '5000000.00' },
      { code: 'TUNJ_TRANS', label: 'Transport', kind: 'EARNING' as const, amount: '500000.00' },
      { code: 'LEMBUR', label: 'Lembur', kind: 'EARNING' as const, amount: '200000.00' },
      { code: 'ALPA', label: 'Alpa', kind: 'DEDUCTION' as const, amount: '200000.00' },
      { code: 'ER_KES', label: 'Kes', kind: 'EMPLOYER' as const, amount: '200000.00' },
      { code: 'ER_JKK', label: 'JKK', kind: 'EMPLOYER' as const, amount: '12000.00' },
      { code: 'ER_JKM', label: 'JKM', kind: 'EMPLOYER' as const, amount: '15000.00' },
      { code: 'ER_JHT', label: 'JHT', kind: 'EMPLOYER' as const, amount: '185000.00' },
      { code: 'TUNJ_PPH21', label: 'Tunj PPh', kind: 'EARNING' as const, amount: '100000.00' },
    ],
  };
  const g = a1Gross(slip);
  it('basic pay → line 1', () => expect(g.salary.toString()).toBe('5000000.00'));
  it('gross-up allowance → line 2', () => expect(g.taxAllowance.toString()).toBe('100000.00'));
  it('employer Kesehatan + JKK + JKM → line 5 (JHT employer is not income)', () => expect(g.insurance.toString()).toBe('227000.00'));
  it('allowances + overtime − attendance cuts → line 3 (remainder)', () => expect(g.otherAllowances.toString()).toBe('500000.00'));
  it('lines add up to taxableGross', () => {
    const sum = g.salary.plus(g.taxAllowance).plus(g.otherAllowances).plus(g.insurance).plus(g.bonusThr);
    expect(sum.toString()).toBe('5827000.00');
  });
  it('THR payslip → line 7', () => {
    const p = irregularSlip({ items: [{ code: 'THR', label: 'THR Idul Fitri', amount: 8_000_000 }], regularTaxable: 8_000_000, tax: { method: 'GROSS', ptkp: 'TK/0' } });
    const t = a1Gross(p);
    expect(t.bonusThr.toString()).toBe('8000000.00');
    expect(t.otherAllowances.toString()).toBe('0.00');
  });
  it('gross-up THR: allowance on line 2, THR on line 7', () => {
    const p = irregularSlip({ items: [{ code: 'BONUS', label: 'Bonus tahunan', amount: 10_000_000 }], regularTaxable: 10_000_000, tax: { method: 'GROSS_UP', ptkp: 'TK/0' } });
    const t = a1Gross(p);
    expect(t.bonusThr.toString()).toBe('10000000.00');
    expect(t.taxAllowance.toString()).toBe(p.taxAllowance);
    expect(t.otherAllowances.toString()).toBe('0.00');
  });
  it('a real monthly payslip splits exactly', () => {
    const p = payslip({
      frequency: 'MONTHLY', workdays: 22, fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 6_000_000 }, { code: 'TUNJ_JAB', label: 'Jabatan', amount: 1_000_000 }], perDay: [{ code: 'MAKAN', label: 'Makan', perDay: 25_000 }],
      attendance: { present: 20, absent: 0, lateMinutes: 0, overtime: [] }, rules: { workWeek: 'FIVE_DAY', absentDivisor: 25, latePerMinute: 0, netFloorPct: 30 }, tax: { method: 'GROSS', ptkp: 'TK/0' }, bpjs: {},
    });
    const t = a1Gross(p);
    expect(t.salary.toString()).toBe('6000000.00');
    expect(t.otherAllowances.toString()).toBe('1500000.00');
    expect(t.salary.plus(t.otherAllowances).plus(t.insurance).toString()).toBe(p.taxableGross);
  });
  it('addA1Gross sums field by field', () => {
    const s = addA1Gross(gross({ salary: 1, bonusThr: 2 }), gross({ salary: 3, insurance: 4 }));
    expect([s.salary, s.bonusThr, s.insurance].map(String)).toEqual(['4.00', '2.00', '4.00']);
  });
});

describe('form1721A1', () => {
  it('full year, TK/0, biaya jabatan capped at 6 jt, kurang bayar', () => {
    const f = form1721A1({ gross: gross({ salary: 120_000_000, insurance: 5_448_000, bonusThr: 10_000_000 }), pension: 3_600_000, months: 12, ptkp: 'TK/0', withheld: 4_500_000 });
    expect(f.f8).toBe('135448000.00');
    expect(f.f9).toBe('6000000.00');
    expect(f.f12).toBe('9600000.00');
    expect(f.f13).toBe('125848000.00');
    expect(f.f16).toBe('54000000.00');
    expect(f.f17).toBe('71848000.00');
    expect(f.f18).toBe('4777200.00'); // 60 jt × 5% + 11.848 jt × 15%
    expect(f.f22).toBe('277200.00');
  });
  it('joined in July from another employer (K/1): prior neto & tax counted, no annualising', () => {
    const f = form1721A1({ gross: gross({ salary: 48_000_000 }), pension: 1_440_000, months: 6, ptkp: 'K/1', prior: [{ neto: 40_000_000, withheld: 1_000_000 }], withheld: 0 });
    expect(f.f9).toBe('2400000.00'); // 5% < cap 6 × 500 rb
    expect(f.f13).toBe('44160000.00');
    expect(f.f14).toBe('40000000.00');
    expect(f.f15).toBe('84160000.00');
    expect(f.f16).toBe('63000000.00');
    expect(f.f17).toBe('21160000.00');
    expect(f.f18).toBe('1058000.00');
    expect(f.f19).toBe('1000000.00');
    expect(f.f20).toBe('58000.00');
    expect(f.f22).toBe('58000.00');
  });
  it('biaya jabatan cap follows the months worked (3 months → 1,5 jt)', () => {
    const f = form1721A1({ gross: gross({ salary: 60_000_000 }), pension: 0, months: 3, ptkp: 'TK/0', withheld: 0 });
    expect(f.f9).toBe('1500000.00');
  });
  it('overpaid → negative line 22', () => {
    const f = form1721A1({ gross: gross({ salary: 60_000_000 }), pension: 0, months: 12, ptkp: 'TK/0', withheld: 500_000 });
    expect(f.f17).toBe('3000000.00');
    expect(f.f18).toBe('150000.00');
    expect(f.f22).toBe('-350000.00');
  });
  it('below PTKP → PKP 0, all withheld comes back', () => {
    const f = form1721A1({ gross: gross({ salary: 50_000_000 }), pension: 0, months: 12, ptkp: 'K/0', withheld: 120_000 });
    expect(f.f17).toBe('0.00');
    expect(f.f18).toBe('0.00');
    expect(f.f22).toBe('-120000.00');
  });
  it('PKP rounds down to thousands', () => {
    const f = form1721A1({ gross: gross({ salary: 60_000_999 }), pension: 0, months: 12, ptkp: 'TK/0', withheld: 0 });
    expect(f.f17).toBe('3000000.00'); // neto 57.000.949,05 → 3.000.949 → 3.000.000
  });
  it('agrees with the final-month settlement (pph21Annual) incl. prior employer', () => {
    const a = pph21Annual({ grossYear: 48_000_000, pensionContribYear: 1_440_000, months: 6, ptkp: 'K/1', withheld: 0, priorNeto: 40_000_000, priorWithheld: 1_000_000 });
    expect(a.taxYear.toString()).toBe('1058000.00');
    expect(a.due.toString()).toBe('58000.00');
  });
  it('earlier employer over-withheld → line 20 is 0, only own withholding comes back', () => {
    const f = form1721A1({
      gross: gross({ salary: 20_000_000 }),
      pension: 0,
      months: 2,
      ptkp: 'K/1',
      prior: [{ neto: 40_000_000, withheld: 1_000_000 }],
      withheld: 150_000,
    });
    expect(f.f18).toBe('0.00');
    expect(f.f20).toBe('0.00');
    expect(f.f22).toBe('-150000.00');
    const a = pph21Annual({
      grossYear: 20_000_000,
      pensionContribYear: 0,
      months: 2,
      ptkp: 'K/1',
      withheld: 150_000,
      priorNeto: 40_000_000,
      priorWithheld: 1_000_000,
    });
    expect(a.due.toString()).toBe('-150000.00');
  });
  it('zakat reduces neto (line 11)', () => {
    const f = form1721A1({ gross: gross({ salary: 120_000_000 }), pension: 0, zakat: 3_000_000, months: 12, ptkp: 'TK/0', withheld: 0 });
    expect(f.f12).toBe('9000000.00');
    expect(f.f13).toBe('111000000.00');
  });
});

describe('payslip annual settlement with a prior employer', () => {
  it('December: prior neto raises the bracket, prior tax is credited', () => {
    const base = {
      frequency: 'MONTHLY' as const, workdays: 22, fixed: [{ code: 'POKOK', label: 'Gaji pokok', amount: 8_000_000 }], perDay: [],
      attendance: { present: 22, absent: 0, lateMinutes: 0, overtime: [] }, rules: { workWeek: 'FIVE_DAY' as const, absentDivisor: 25, latePerMinute: 0, netFloorPct: 0 }, tax: { method: 'GROSS' as const, ptkp: 'K/1' as const }, bpjs: { charge: false },
    };
    const without = payslip({ ...base, annual: { months: 6, grossBefore: 40_000_000, pensionBefore: 0, withheldBefore: 0 } });
    const withPrior = payslip({ ...base, annual: { months: 6, grossBefore: 40_000_000, pensionBefore: 0, withheldBefore: 0, priorNeto: 40_000_000, priorWithheld: 1_000_000 } });
    // Without: neto 48 jt − 2,4 jt = 45,6 jt < PTKP 63 jt → 0. With: 85,6 jt − 63 jt = 22,6 jt → 1.130.000 − 1.000.000.
    expect(without.pph21).toBe('0.00');
    expect(withPrior.pph21).toBe('130000.00');
  });
  it('priorTotals sums several earlier employers', () => {
    const p = priorTotals([{ neto: 10, withheld: 1 }, { neto: 20, withheld: 2 }]);
    expect([p.neto.toString(), p.withheld.toString()]).toEqual(['30.00', '3.00']);
  });
});

describe('numbering', () => {
  it('slipNumber pads to 7 digits', () => expect(slipNumber('1.1-12.26-', 12)).toBe('1.1-12.26-0000012'));
  it('default prefix uses the 2-digit year', () => expect(defaultSlipPrefix(2026)).toBe('1.1-12.26-'));
  it('rejects 0 and fractions', () => {
    expect(() => slipNumber('x', 0)).toThrow();
    expect(() => slipNumber('x', 1.5)).toThrow();
  });
});

describe('monthsInYear', () => {
  it('whole year', () => expect(monthsInYear(2026, '2020-03-01', null)).toEqual({ from: 1, to: 12, months: 12 }));
  it('joined this year', () => expect(monthsInYear(2026, '2026-07-15', null)).toEqual({ from: 7, to: 12, months: 6 }));
  it('left this year', () => expect(monthsInYear(2026, '2019-01-01', '2026-04-30')).toEqual({ from: 1, to: 4, months: 4 }));
  it('joined and left in the same month', () => expect(monthsInYear(2026, '2026-05-02', '2026-05-20')).toEqual({ from: 5, to: 5, months: 1 }));
});

describe('taxIssues (TX-R03)', () => {
  const ok = { withholder: { npwp: '0123456789012345', signerName: 'Rini', signerId: '3171010101010001' }, branches: [{ id: 'b1', nitku: '0123456789012345000000' }], employees: [{ id: 'e1', branchId: 'b1', nik: '3171010101010002', ptkp: 'K/1', joinDate: '2024-01-01' }] };
  it('complete data → no issues', () => expect(taxIssues(ok)).toEqual([]));
  it('NIK not 16 digits', () => expect(taxIssues({ ...ok, employees: [{ ...ok.employees[0]!, nik: '12345' }] }).map((i) => i.code)).toEqual(['NIK']));
  it('missing PTKP and join date', () => expect(taxIssues({ ...ok, employees: [{ ...ok.employees[0]!, ptkp: null, joinDate: null }] }).map((i) => i.code)).toEqual(['PTKP', 'TANGGAL_MASUK']));
  it('withholder NPWP, signer and NITKU', () => {
    const r = taxIssues({ ...ok, withholder: { npwp: null, signerName: ' ', signerId: null }, branches: [{ id: 'b1', nitku: '123' }] });
    expect(r.map((i) => i.code)).toEqual(['NPWP_PEMOTONG', 'PENANDATANGAN', 'NITKU']);
  });
  it('a branch without employees needs no NITKU', () => expect(taxIssues({ ...ok, branches: [...ok.branches, { id: 'b2', nitku: null }] })).toEqual([]));
  it('format helpers', () => {
    expect(isNik('3171010101010001')).toBe(true);
    expect(isNik('317101010101000A')).toBe(false);
    expect(isNitku('0123456789012345000000')).toBe(true);
    expect(isNitku('0123456789012345')).toBe(false);
  });
});

describe('variance (R7)', () => {
  it('flags when both % and rupiah pass', () => expect(variance(15_000_000, 10_000_000)).toEqual({ diff: '5000000.00', pct: 50, flagged: true }));
  it('big % but small rupiah → not flagged', () => expect(variance(150_000, 100_000).flagged).toBe(false));
  it('big rupiah but small % → not flagged', () => expect(variance(105_000_000, 100_000_000).flagged).toBe(false));
  it('from zero → pct null, flagged on rupiah', () => expect(variance(2_000_000, 0)).toEqual({ diff: '2000000.00', pct: null, flagged: true }));
  it('drops are flagged too', () => expect(variance(5_000_000, 10_000_000)).toEqual({ diff: '-5000000.00', pct: -50, flagged: true }));
});
