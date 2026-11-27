import type { OfficeEvent } from '@vantor/contracts';
import type { DomainEvent } from '../../../platform/outbox/domain-event.js';

/**
 * Outbox event → office event (ADR-034 §3). Only kinds the office shows are mapped; everything
 * else returns null and is never sent. Only codes, document numbers and figures leave this
 * function — no names, addresses or phone numbers (OF-R03).
 */
export function toOfficeEvent(e: DomainEvent, branchCode: (branchId: string | null) => string | null): OfficeEvent | null {
  const s = e.summary ?? {};
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
  const amt = (v: unknown): string | null => (typeof v === 'string' && /^-?\d+(\.\d{1,2})?$/.test(v) ? v : typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2) : null);
  const base = { id: e.id, at: e.occurredAt, branchCode: branchCode(e.branchId), docNo: e.aggregate.documentNo ?? null, n: null, amount: null, kpi: null };
  switch (e.type) {
    case 'purchasing.GoodsReceived':
      return { ...base, kind: 'GR_POSTED', n: num(s.lines), amount: amt(s.value) };
    case 'distribution.TripDeparted':
      return { ...base, kind: 'TRIP_DEPARTED', n: num(s.stops) };
    case 'distribution.TripSettled':
      return { ...base, kind: 'TRIP_RETURNED' };
    case 'pos.SessionClosed':
      return { ...base, kind: 'SESSION_CLOSED', n: num(s.sales), amount: amt(s.total) };
    case 'sales.SalesInvoicePosted':
      return { ...base, kind: 'INVOICE_POSTED', amount: amt(s.total) };
    case 'core.ApprovalRequested':
      return s.docType === 'PO' ? { ...base, kind: 'PO_SUBMITTED', amount: amt(s.amount) } : null;
    case 'core.ApprovalApproved':
      return s.docType === 'PO' ? { ...base, kind: 'PO_APPROVED', amount: amt(s.amount) } : null;
    // M10 B7 — HRD: counts only, never who (OF-R03).
    case 'hr.AttendanceTapped':
      return { ...base, kind: 'STAFF_TAP', docNo: null, n: num(s.taps) ?? 1 };
    case 'hr.LeaveApproved':
      return { ...base, kind: 'LEAVE_APPROVED', docNo: null, n: num(s.days) };
    case 'hr.SchedulePublished':
      return { ...base, kind: 'SCHEDULE_PUBLISHED', docNo: null, n: num(s.changes) };
    case 'hr.PeriodClosed':
      return { ...base, kind: 'PERIOD_CLOSED' };
    // M11 — Penggajian: how many people, never how much (OF-R03).
    case 'payroll.RunApproved':
      return { ...base, kind: 'PAYROLL_APPROVED', n: num(s.people) };
    case 'payroll.PaymentPaid':
      return { ...base, kind: 'PAYROLL_PAID', n: num(s.people) };
    case 'hr.StaffOnLeaveChanged':
      return { ...base, kind: 'STAFF_ON_LEAVE', branchCode: null, docNo: null, n: num(s.pct) };
    case 'inventory.StockPosted':
      // A POS receipt posts its stock once: one customer served.
      return e.aggregate.type === 'POS' && s.movementType === 'POS' ? { ...base, kind: 'STORE_SALE', n: 1 } : null;
    default:
      return null;
  }
}

/** The smallest uuidv7 of a millisecond — a cursor floor for "everything since time t". */
export function uuidv7Floor(ms: number): string {
  const hex = Math.max(0, Math.floor(ms)).toString(16).padStart(12, '0').slice(-12);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7000-8000-000000000000`;
}
