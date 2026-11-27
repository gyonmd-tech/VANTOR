import { describe, expect, it } from 'vitest';
import { grossUpTer, pasal17, pph21Annual, pph21Daily, pph21Ter } from './tax.js';
import { ptkpAmount, terCategory, type PtkpStatus, type TerCategory } from './tariffs.js';

// Reference values are computed by hand from PP 58/2023 (TER), UU HPP (Pasal 17, PTKP).

describe('terCategory (PP 58/2023 Pasal 2)', () => {
  it.each<[PtkpStatus, TerCategory]>([
    ['TK/0', 'A'], ['TK/1', 'A'], ['K/0', 'A'],
    ['TK/2', 'B'], ['TK/3', 'B'], ['K/1', 'B'], ['K/2', 'B'],
    ['K/3', 'C'],
  ])('%s → %s', (s, c) => expect(terCategory(s)).toBe(c));
});

describe('ptkpAmount', () => {
  it.each<[PtkpStatus, number]>([
    ['TK/0', 54_000_000], ['K/0', 58_500_000], ['TK/3', 67_500_000], ['K/3', 72_000_000],
  ])('%s = %d', (s, v) => expect(ptkpAmount(s)).toBe(v));
});

describe('pph21Ter — monthly TER', () => {
  it.each<[TerCategory, number, number, string]>([
    ['A', 5_400_000, 0, '0.00'],
    ['A', 5_400_001, 0.25, '13500.00'],
    ['A', 5_650_000, 0.25, '14125.00'],
    ['A', 5_650_001, 0.5, '28250.00'],
    ['A', 6_000_000, 0.75, '45000.00'],
    ['A', 10_000_000, 2, '200000.00'],
    ['A', 25_000_000, 10, '2500000.00'],
    ['A', 2_000_000_000, 34, '680000000.00'],
    ['B', 6_200_000, 0, '0.00'],
    ['B', 9_000_000, 1, '90000.00'],
    ['C', 7_000_000, 0.5, '35000.00'],
    ['C', 6_600_000, 0, '0.00'],
  ])('%s Rp %d → %d%% = %s', (cat, gross, rate, tax) => {
    const r = pph21Ter(gross, cat);
    expect(r.rate).toBe(rate);
    expect(r.tax.toString()).toBe(tax);
  });
  it('zero or negative gross → no tax', () => {
    expect(pph21Ter(0, 'A').tax.toString()).toBe('0.00');
    expect(pph21Ter(-5, 'A').tax.toString()).toBe('0.00');
  });
});

describe('pph21Daily — daily TER', () => {
  it('Rp 450.000 a day is not taxed', () => expect(pph21Daily([450_000]).tax.toString()).toBe('0.00'));
  it('Rp 450.001 a day is taxed 0,5% (rounded down)', () => expect(pph21Daily([450_001]).tax.toString()).toBe('2250.00'));
  it('six days of Rp 150.000 → 0', () => expect(pph21Daily(Array(6).fill(150_000)).tax.toString()).toBe('0.00'));
  it('above Rp 2,5 jt: Pasal 17 on the gross × 360, back to a day', () => {
    // 3jt × 360 = 1,08 M → 3 + 28,5 + 62,5 + 174 = 268 jt a year → ÷ 360 = 744.444,44
    expect(pph21Daily([3_000_000]).tax.toString()).toBe('744444.00');
  });
});

describe('pasal17 — progressive annual tax', () => {
  it.each<[number, string]>([
    [0, '0.00'],
    [50_000_000, '2500000.00'],
    [60_000_000, '3000000.00'],
    [100_000_000, '9000000.00'],
    [300_000_000, '44000000.00'],
    [600_000_000, '124000000.00'],
    [6_000_000_000, '1794000000.00'],
  ])('PKP %d → %s', (pkp, tax) => expect(pasal17(pkp).toString()).toBe(tax));
});

describe('pph21Annual — December / leaving month', () => {
  it('full year TK/0: Rp 120 jt gross, JHT+JP 3,6 jt, withheld 1 jt → due 1,82 jt', () => {
    const r = pph21Annual({ grossYear: 120_000_000, pensionContribYear: 3_600_000, months: 12, ptkp: 'TK/0', withheld: 1_000_000 });
    expect(r.biayaJabatan.toString()).toBe('6000000.00');
    expect(r.neto.toString()).toBe('110400000.00');
    expect(r.pkp.toString()).toBe('56400000.00');
    expect(r.taxYear.toString()).toBe('2820000.00');
    expect(r.due.toString()).toBe('1820000.00');
  });
  it('6 months K/0 below PTKP → no tax, biaya jabatan capped per month', () => {
    const r = pph21Annual({ grossYear: 30_000_000, pensionContribYear: 900_000, months: 6, ptkp: 'K/0', withheld: 0 });
    expect(r.biayaJabatan.toString()).toBe('1500000.00');
    expect(r.pkp.toString()).toBe('0.00');
    expect(r.due.toString()).toBe('0.00');
  });
  it('overpaid during the year → negative due (refund)', () => {
    const r = pph21Annual({ grossYear: 60_000_000, pensionContribYear: 1_800_000, months: 12, ptkp: 'TK/0', withheld: 500_000 });
    expect(r.taxYear.toString()).toBe('60000.00');
    expect(r.due.toString()).toBe('-440000.00');
  });
  it('PKP is rounded down to the thousand', () => {
    const r = pph21Annual({ grossYear: 100_123_456, pensionContribYear: 0, months: 12, ptkp: 'TK/0', withheld: 0 });
    expect(r.biayaJabatan.toString()).toBe('5006173.00');
    expect(r.pkp.toString()).toBe('41117000.00');
    expect(r.taxYear.toString()).toBe('2055850.00');
  });
});

describe('grossUpTer — tax allowance borne by the company', () => {
  it('below the 0% bracket → no allowance', () => expect(grossUpTer(5_000_000, 'A').allowance.toString()).toBe('0.00'));
  it('Rp 8 jt TER A → Rp 121.827 (fixed point)', () => {
    const r = grossUpTer(8_000_000, 'A');
    expect(r.allowance.toString()).toBe('121827.00');
    expect(r.rate).toBe(1.5);
  });
  it.each([7_450_000, 9_600_000, 12_400_000, 28_400_000, 50_000_000, 160_000_000])('allowance equals the tax on base + allowance (Rp %d)', (base) => {
    const r = grossUpTer(base, 'A');
    expect(pph21Ter(r.allowance.plus(base), 'A').tax.toString()).toBe(r.allowance.toString());
  });
});
