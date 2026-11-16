import { describe, expect, it } from 'vitest';
import type { OfficeEvent } from '@vantor/contracts';
import { kpiSnapshots } from './office-replay.service.js';

const D = '2026-03-17';
const e = (kind: OfficeEvent['kind'], wib: string, over: Partial<OfficeEvent> = {}): OfficeEvent => ({
  id: `${kind}-${wib}-${over.branchCode ?? ''}`,
  kind,
  at: new Date(`${D}T${wib}:00+07:00`).toISOString(),
  branchCode: 'DC-CKR',
  docNo: null,
  n: null,
  amount: null,
  kpi: null,
  ...over,
});
const branches = new Map([
  ['DC-CKR', { kind: 'WAREHOUSE' }],
  ['TK-CBT', { kind: 'STORE' }],
]);

describe('KPI per jam untuk replay', () => {
  const events = [
    e('STOCK_BELOW_MIN', '07:00', { n: 12 }),
    e('STOCK_BELOW_MIN', '07:00', { branchCode: 'TK-CBT', n: 3 }), // a store's own shelf: not the warehouse figure
    e('STORE_SALES_HOUR', '08:00', { branchCode: 'TK-CBT', n: 40, amount: '900000.00' }),
    e('STORE_SALES_HOUR', '09:00', { branchCode: 'TK-CBT', n: 60, amount: '1400000.00' }),
    e('PO_SUBMITTED', '09:30', { amount: '62500000.00' }),
    e('TRIP_DEPARTED', '08:10'),
    e('TRIP_DEPARTED', '09:40'),
    e('INVOICE_POSTED', '10:15', { amount: '4400000.00' }),
    e('PO_APPROVED', '12:05'),
    e('TRIP_RETURNED', '15:20'),
  ];
  const k = kpiSnapshots(D, events, branches);
  const at = (h: number) => k.find((x) => x.id === `kpi-${D}-${h}`)!.kpi!;

  it('satu snapshot tiap jam 07:00–21:00', () => {
    expect(k).toHaveLength(15);
    expect(k[0]!.at).toBe(new Date(`${D}T07:00:00+07:00`).toISOString());
  });

  it('angka kumulatif mengikuti jam: jam toko dihitung setelah jamnya lewat', () => {
    expect(at(7)).toEqual({ revenue: '0.00', receipts: 0, poPending: 0, tripsDone: 0, tripsPlanned: 2, stockCritical: 12 });
    expect(at(9)).toMatchObject({ revenue: '900000.00', receipts: 40 });
    expect(at(10)).toMatchObject({ revenue: '2300000.00', receipts: 100, poPending: 1 });
    expect(at(11)).toMatchObject({ revenue: '6700000.00' });
    expect(at(13)).toMatchObject({ poPending: 0 });
    expect(at(16)).toMatchObject({ tripsDone: 1, tripsPlanned: 2 });
  });
});
