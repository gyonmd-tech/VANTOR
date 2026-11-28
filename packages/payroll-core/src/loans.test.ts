import { describe, expect, it } from 'vitest';
import { checkLimit, defer, firstDueMonth, schedule, tenureMonths } from './loans.js';

const base = { amount: 1_000_000, tenor: 1, basic: 4_800_000, tenure: 24, usedThisYear: 0, activeOfKind: 0 };

describe('loans — limits by tenure (Q1 B)', () => {
  it('tenure counts whole months', () => {
    expect(tenureMonths('2024-03-15', '2026-03-14')).toBe(23);
    expect(tenureMonths('2024-03-15', '2026-03-15')).toBe(24);
    expect(tenureMonths('2026-05-01', '2026-04-01')).toBe(0);
  });
  it('kasbon ≤ 50% basic', () => {
    expect(checkLimit({ ...base, kind: 'KASBON', amount: 2_400_000 })).toMatchObject({ ok: true });
    const r = checkLimit({ ...base, kind: 'KASBON', amount: 2_400_001 });
    expect(r.ok).toBe(false);
    expect(r.max.toString()).toBe('2400000.00');
  });
  it('kasbon at most twice a year, one active at a time', () => {
    expect(checkLimit({ ...base, kind: 'KASBON', usedThisYear: 2 })).toMatchObject({ ok: false });
    expect(checkLimit({ ...base, kind: 'KASBON', activeOfKind: 1 })).toMatchObject({ ok: false });
  });
  it('loan: none under 1 year, 2× from 1 year, 4× from 3 years', () => {
    expect(checkLimit({ ...base, kind: 'PINJAMAN', tenure: 11, tenor: 6 })).toMatchObject({ ok: false });
    expect(checkLimit({ ...base, kind: 'PINJAMAN', tenure: 12, tenor: 6, amount: 9_600_000 })).toMatchObject({ ok: true });
    expect(checkLimit({ ...base, kind: 'PINJAMAN', tenure: 12, tenor: 6, amount: 9_600_001 })).toMatchObject({ ok: false });
    expect(checkLimit({ ...base, kind: 'PINJAMAN', tenure: 40, tenor: 12, amount: 19_200_000 }).max.toString()).toBe('19200000.00');
  });
  it('tenor 1–12, basic required, positive amount', () => {
    expect(checkLimit({ ...base, kind: 'PINJAMAN', tenor: 13 })).toMatchObject({ ok: false });
    expect(checkLimit({ ...base, kind: 'PINJAMAN', basic: 0, tenor: 3 })).toMatchObject({ ok: false });
    expect(checkLimit({ ...base, kind: 'KASBON', amount: 0 })).toMatchObject({ ok: false });
  });
});

describe('loans — schedule (LN-R05)', () => {
  it('equal instalments, remainder in the last', () => {
    const s = schedule({ kind: 'PINJAMAN', amount: 1_000_000, tenor: 3, firstMonth: '2026-12' });
    expect(s.map((x) => x.amount)).toEqual(['333333.00', '333333.00', '333334.00']);
    expect(s.map((x) => x.dueMonth)).toEqual(['2026-12', '2027-01', '2027-02']);
  });
  it('kasbon is one instalment whatever the tenor', () => {
    expect(schedule({ kind: 'KASBON', amount: 750_000, tenor: 6, firstMonth: '2026-12' })).toEqual([{ seq: 1, dueMonth: '2026-12', amount: '750000.00' }]);
  });
  it('first due month = month after disbursement', () => expect(firstDueMonth('2026-11-28')).toBe('2026-12'));
  it('defer shifts only scheduled instalments from that month', () => {
    const items = [
      { dueMonth: '2026-12', status: 'TERPOTONG' },
      { dueMonth: '2027-01', status: 'JADWAL' },
      { dueMonth: '2027-02', status: 'JADWAL' },
    ];
    expect(defer(items, '2027-01', 2).map((x) => x.dueMonth)).toEqual(['2026-12', '2027-03', '2027-04']);
  });
});
