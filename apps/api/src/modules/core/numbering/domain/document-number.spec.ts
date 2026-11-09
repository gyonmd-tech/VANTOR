import { describe, expect, it } from 'vitest';
import { formatDocumentNumber, periodKey } from './document-number.js';

// 2026-11-30 20:00 UTC = 2026-12-01 03:00 in Jakarta (UTC+7): month boundary must follow Jakarta.
const lateNovUtc = new Date('2026-11-30T20:00:00Z');

describe('formatDocumentNumber', () => {
  it('replaces every token', () => {
    expect(
      formatDocumentNumber('{TYPE}/{BRANCH}/{YYYY}/{MM}/{SEQ:5}', { type: 'PO', branchCode: 'DC-CKR', date: new Date('2026-03-05T02:00:00Z'), seq: 12 }),
    ).toBe('PO/DC-CKR/2026/03/00012');
    expect(formatDocumentNumber('{TYPE}{YY}{MM}-{SEQ:4}', { type: 'SO', branchCode: null, date: new Date('2026-03-05T02:00:00Z'), seq: 7 })).toBe(
      'SO2603-0007',
    );
  });

  it('uses PST when there is no branch', () => {
    expect(formatDocumentNumber('{TYPE}/{BRANCH}/{SEQ:3}', { type: 'JV', branchCode: null, date: new Date(), seq: 1 })).toBe('JV/PST/001');
  });

  it('never truncates a counter wider than the pattern', () => {
    expect(formatDocumentNumber('{SEQ:3}', { type: 'X', branchCode: null, date: new Date(), seq: 12345 })).toBe('12345');
  });

  it('uses the Jakarta calendar', () => {
    expect(formatDocumentNumber('{YYYY}/{MM}', { type: 'X', branchCode: null, date: lateNovUtc, seq: 1 })).toBe('2026/12');
  });
});

describe('periodKey', () => {
  it('monthly, yearly, never', () => {
    expect(periodKey('MONTHLY', lateNovUtc)).toBe('202612');
    expect(periodKey('YEARLY', lateNovUtc)).toBe('2026');
    expect(periodKey('NEVER', lateNovUtc)).toBe('ALL');
  });
});
