import { describe, expect, it } from 'vitest';
import { markDuplicates } from './importer.js';
import { parseBool, parseDate, parseDecimal, parseInt } from './cells.js';

const val = <T>(c: { ok: boolean; value?: T; error?: string }) => (c.ok ? c.value : `ERR:${c.error}`);

describe('parseBool', () => {
  it.each([
    ['ya', true],
    ['Y', true],
    ['TRUE', true],
    ['tidak', false],
    ['', false],
    ['0', false],
  ])('%s → %s', (raw, exp) => expect(val(parseBool(raw, 'Aktif'))).toBe(exp));
  it('rejects other text and supports a fallback for empty', () => {
    expect(val(parseBool('mungkin', 'Aktif'))).toMatch(/^ERR/);
    expect(val(parseBool('', 'Aktif', true))).toBe(true);
  });
});

describe('parseDecimal (Indonesian spreadsheets)', () => {
  it.each([
    ['12500', '12500'],
    ['12500.5', '12500.5'],
    ['12500,5', '12500.5'],
    ['Rp 12.500', '12500'],
    ['12.500,50', '12500.50'],
    ['12,500.50', '12500.50'],
  ])('%s → %s', (raw, exp) => expect(val(parseDecimal(raw, 'Harga', 2))).toBe(exp));

  it('rejects ambiguous, non-numeric, too many decimals, below minimum', () => {
    expect(val(parseDecimal('1,250', 'Harga', 2))).toMatch(/ambigu/);
    expect(val(parseDecimal('abc', 'Harga', 2))).toMatch(/bukan angka/);
    expect(val(parseDecimal('1.234', 'Faktor', 4))).toBe('1.234'); // qty columns keep dots as decimals
    expect(val(parseDecimal('1.2345', 'Harga', 2))).toMatch(/desimal/);
    expect(val(parseDecimal('-5', 'Harga', 2, { min: 0 }))).toMatch(/minimal/);
    expect(val(parseDecimal('', 'Harga', 2, { required: true }))).toMatch(/wajib/);
    expect(val(parseDecimal('', 'Harga', 2))).toBeNull();
  });
});

describe('parseInt / parseDate', () => {
  it('integers with bounds and fallback', () => {
    expect(val(parseInt('14', 'Termin', { max: 180 }))).toBe(14);
    expect(val(parseInt('', 'Termin', { fallback: 0 }))).toBe(0);
    expect(val(parseInt('1.5', 'Termin'))).toMatch(/bulat/);
  });
  it('dates in ISO or Indonesian order, and impossible dates', () => {
    expect(val(parseDate('2026-12-01', 'Berlaku'))).toBe('2026-12-01');
    expect(val(parseDate('1/12/2026', 'Berlaku'))).toBe('2026-12-01');
    expect(val(parseDate('31-02-2026', 'Berlaku'))).toMatch(/tidak ada/);
    expect(val(parseDate('besok', 'Berlaku'))).toMatch(/bukan tanggal/);
  });
});

describe('markDuplicates (CORE-R23)', () => {
  it('flags repeated keys case-insensitively', () => {
    const plan = markDuplicates([
      { rowNo: 2, key: 'A-1', action: 'CREATE', errors: [] },
      { rowNo: 3, key: 'a-1', action: 'UPDATE', errors: [] },
    ]);
    expect(plan[1]).toMatchObject({ action: 'ERROR' });
    expect(plan[1]!.errors[0]).toMatch(/baris 2/);
  });
});
