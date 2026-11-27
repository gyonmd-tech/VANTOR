import { describe, expect, it } from 'vitest';
import { officeEventSchema } from '@vantor/contracts';
import type { DomainEvent } from '../../../platform/outbox/domain-event.js';
import { toOfficeEvent, uuidv7Floor } from './office-events.js';

const ev = (type: string, over: Partial<DomainEvent> = {}): DomainEvent => ({
  id: '01a1e000-0000-7000-8000-000000000001',
  type,
  occurredAt: '2026-03-18T03:20:00.000Z',
  companyId: 'c',
  branchId: 'b1',
  actor: { userId: 'u', roles: [] },
  aggregate: { type: 'X', id: 'a', documentNo: 'DOC-1' },
  summary: {},
  correlationId: 'k',
  payload: { customerName: 'Bu Sari', phone: '0812' },
  ...over,
});
const code = (id: string | null) => (id === 'b1' ? 'DC-CKR' : null);

describe('outbox → OfficeEvent (ADR-034)', () => {
  it('memetakan jenis yang tampil di kantor, dengan kode cabang & angka ringkas', () => {
    const gr = toOfficeEvent(ev('purchasing.GoodsReceived', { summary: { supplier: 'SUP01', value: '1250000.00', lines: 4 } }), code);
    expect(gr).toEqual({ id: '01a1e000-0000-7000-8000-000000000001', kind: 'GR_POSTED', at: '2026-03-18T03:20:00.000Z', branchCode: 'DC-CKR', docNo: 'DOC-1', n: 4, amount: '1250000.00', kpi: null });
    expect(toOfficeEvent(ev('distribution.TripDeparted', { summary: { stops: 7, cashAdvance: '500000.00' } }), code)?.n).toBe(7);
    expect(toOfficeEvent(ev('pos.SessionClosed', { summary: { sales: 210, total: '18250000.00', variance: '0.00' } }), code)).toMatchObject({ kind: 'SESSION_CLOSED', n: 210, amount: '18250000.00' });
    expect(toOfficeEvent(ev('core.ApprovalRequested', { summary: { docType: 'PO', amount: '62500000.00', levels: 2 } }), code)?.kind).toBe('PO_SUBMITTED');
    expect(toOfficeEvent(ev('core.ApprovalApproved', { summary: { docType: 'PO', amount: '62500000.00' } }), code)?.kind).toBe('PO_APPROVED');
    const inv = toOfficeEvent(ev('sales.SalesInvoicePosted', { summary: { customer: 'C-0012', total: '4400000.00', delivery: 'SJ-1' } }), code);
    expect(inv).toMatchObject({ kind: 'INVOICE_POSTED', amount: '4400000.00' });
    expect(JSON.stringify(inv)).not.toContain('C-0012'); // the customer stays out
    expect(toOfficeEvent(ev('inventory.StockPosted', { aggregate: { type: 'POS', id: 's', documentNo: 'TK-CBT-K1-000123' }, summary: { movementType: 'POS', value: '15000.00', lines: 2 } }), code)?.kind).toBe('STORE_SALE');
  });

  it('jenis lain tidak dikirim', () => {
    expect(toOfficeEvent(ev('core.ApprovalRequested', { summary: { docType: 'PI', amount: '1.00' } }), code)).toBeNull();
    expect(toOfficeEvent(ev('inventory.StockPosted', { aggregate: { type: 'GOODS_RECEIPT', id: 'g' }, summary: { movementType: 'RECEIPT' } }), code)).toBeNull();
    expect(toOfficeEvent(ev('core.ProductCreated'), code)).toBeNull();
  });

  it('tidak membawa data pribadi dan lolos skema kontrak (OF-R03)', () => {
    const e = toOfficeEvent(ev('pos.SessionClosed', { summary: { sales: 3, total: 'abc' } }), code)!;
    expect(JSON.stringify(e)).not.toMatch(/Sari|0812/);
    expect(e.amount).toBeNull(); // a malformed figure is dropped, not passed on
    expect(officeEventSchema.safeParse(e).success).toBe(true);
  });

  it('lantai uuidv7 untuk kursor waktu', () => {
    expect(uuidv7Floor(0)).toBe('00000000-0000-7000-8000-000000000000');
    expect(uuidv7Floor(0x0193_4a5b_6c7d)).toBe('01934a5b-6c7d-7000-8000-000000000000');
    expect(uuidv7Floor(Date.now()) < uuidv7Floor(Date.now() + 1000)).toBe(true);
  });
  it('HRD (M10 B7): tap, cuti, jadwal, tutup periode, porsi cuti — angka saja, tanpa nama', () => {
    const named = { payload: { employeeName: 'Dewi Santika', nik: '3275000000000001' } };
    const tap = toOfficeEvent(ev('hr.AttendanceTapped', { ...named, summary: { kind: 'IN', source: 'HP', taps: 1 } }), code)!;
    expect(tap).toMatchObject({ kind: 'STAFF_TAP', n: 1, branchCode: 'DC-CKR', docNo: null });
    expect(toOfficeEvent(ev('hr.LeaveApproved', { ...named, summary: { days: 3 } }), code)).toMatchObject({ kind: 'LEAVE_APPROVED', n: 3, docNo: null });
    expect(toOfficeEvent(ev('hr.SchedulePublished', { summary: { changes: 42 } }), code)).toMatchObject({ kind: 'SCHEDULE_PUBLISHED', n: 42 });
    expect(toOfficeEvent(ev('hr.PeriodClosed', { aggregate: { type: 'HrPeriod', id: '2026-10', documentNo: '2026-10' } }), code)).toMatchObject({ kind: 'PERIOD_CLOSED', docNo: '2026-10' });
    expect(toOfficeEvent(ev('payroll.RunApproved', { summary: { people: 49 } }), code)).toMatchObject({ kind: 'PAYROLL_APPROVED', n: 49, amount: null });
    expect(toOfficeEvent(ev('payroll.PaymentPaid', { summary: { stage: 2, people: 12 } }), code)).toMatchObject({ kind: 'PAYROLL_PAID', n: 12, amount: null });
    const pct = toOfficeEvent(ev('hr.StaffOnLeaveChanged', { summary: { pct: 12 } }), code)!;
    expect(pct).toMatchObject({ kind: 'STAFF_ON_LEAVE', n: 12, branchCode: null });
    for (const e of [tap, pct]) {
      expect(officeEventSchema.parse(e)).toEqual(e);
      expect(JSON.stringify(e)).not.toMatch(/Dewi|3275/);
    }
  });
});
