import { describe, expect, it } from 'vitest';
import type { OfficeEvent } from './office';
import { initialSceneState, reduceOffice, sceneAt, wibHour } from './office-player';

const D = '2026-03-17';
const e = (kind: OfficeEvent['kind'], wib: string, over: Partial<OfficeEvent> = {}): OfficeEvent => ({
  id: `${kind}-${wib}`,
  kind,
  at: new Date(`${D}T${wib}:00+07:00`).toISOString(),
  branchCode: null,
  docNo: null,
  n: null,
  amount: null,
  kpi: null,
  ...over,
});
const start = new Date(`${D}T07:00:00+07:00`).toISOString();

describe('pemutar Kantor 3D (ADR-033 §4)', () => {
  const day = [
    e('STOCK_BELOW_MIN', '07:00', { n: 12 }),
    e('TRIP_DEPARTED', '08:10', { docNo: 'TRP-1', n: 7 }),
    e('STORE_SALES_HOUR', '08:00', { n: 40 }),
    e('PO_SUBMITTED', '09:30'),
    e('GR_POSTED', '10:05'),
    e('STORE_SALES_HOUR', '11:00', { n: 110 }),
    e('PO_APPROVED', '12:00'),
    e('TRIP_RETURNED', '15:20', { docNo: 'TRP-1' }),
    e('SESSION_CLOSED', '21:30'),
  ].sort((a, b) => a.at.localeCompare(b.at));

  it('kejadian menggerakkan rak, antrean, truk, PO, dan lampu', () => {
    const s0930 = sceneAt(day, start, new Date(`${D}T09:45:00+07:00`).toISOString());
    expect(s0930.truck).toMatchObject({ phase: 'loading', trip: 'TRP-1' });
    expect(s0930.tripsOut).toBe(1);
    expect(s0930.racks.B).toBe(2); // one layer loaded onto the truck
    expect(s0930.poPending).toBe(1);
    expect(s0930.critical).toBe(12);
    expect(s0930.queue).toBe(2); // 40 receipts in the hour

    const s1300 = sceneAt(day, start, new Date(`${D}T13:00:00+07:00`).toISOString());
    expect(s1300.racks.B).toBe(4); // a supplier delivery
    expect(s1300.racks.A).toBe(5); // 150 receipts sold one layer of fast movers
    expect(s1300.queue).toBe(4);
    expect(s1300.poPending).toBe(0);

    const end = sceneAt(day, start, new Date(`${D}T21:45:00+07:00`).toISOString());
    expect(end.truck.phase).toBe('docked');
    expect(end.tripsDone).toBe(1);
    expect(end.queue).toBe(0);
    expect(end.status.fin).toBe('Setoran toko masuk');
    expect(end.grToday).toBe(1);
    expect(end.sessionsClosed).toBe(1);
  });

  it('gelembung dibatasi dan peran mendapat statusnya', () => {
    let s = initialSceneState(start);
    for (let i = 0; i < 30; i++) s = reduceOffice(s, e('PO_SUBMITTED', '09:30'));
    expect(s.bubbles.length).toBeLessThanOrEqual(12);
    expect(s.status.pur).toBe('PO menunggu persetujuan');
  });

  it('jam WIB', () => {
    expect(wibHour(new Date(`${D}T09:30:00+07:00`).toISOString())).toBe(9.5);
    expect(wibHour(new Date(`${D}T23:15:00+07:00`).toISOString())).toBe(23.25);
  });
});
