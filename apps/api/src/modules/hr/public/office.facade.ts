import { Injectable } from '@nestjs/common';
import { clock, uuidv7 } from '@vantor/domain-kit';
import { makeEvent, type DomainEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';

/** A calendar date (YYYY-MM-DD) as a UTC midnight Date, as stored in `@db.Date` columns. */
const day = (s: string) => new Date(`${s}T00:00:00Z`);

/** HR outbox events (ADR-038 §1). Summaries carry counts only — no names (OF-R03, AI-R03). */
export const HrEvents = {
  AttendanceTapped: 'hr.AttendanceTapped',
  LeaveApproved: 'hr.LeaveApproved',
  SchedulePublished: 'hr.SchedulePublished',
  PeriodClosed: 'hr.PeriodClosed',
  StaffOnLeaveChanged: 'hr.StaffOnLeaveChanged',
  /** A kasbon/loan or deferral request finished its supervisor/HR steps (payload: requestId, kind, status, loanId). */
  PayrollRequestDecided: 'hr.PayrollRequestDecided',
} as const;

export type PayrollRequestDecidedPayload = { requestId: string; kind: 'PINJAMAN' | 'TUNDA'; status: 'DISETUJUI' | 'DITOLAK' | 'DIBATALKAN'; loanId: string; months?: number; fromMonth?: string; note?: string | null };

/** Events raised by the server itself (machines, hourly jobs): no person behind them. */
export function systemEvent(companyId: string, type: string, o: { branchId?: string | null; aggregate: DomainEvent['aggregate']; summary: DomainEvent['summary'] }): DomainEvent {
  const id = uuidv7();
  return { id, type, occurredAt: clock.now().toISOString(), companyId, branchId: o.branchId ?? null, actor: { userId: null, roles: [] }, aggregate: o.aggregate, summary: o.summary, correlationId: id, payload: {} };
}

export function hrEvent(actor: Actor, type: string, o: { branchId?: string | null; aggregate: DomainEvent['aggregate']; summary: DomainEvent['summary']; payload?: Record<string, unknown> }): DomainEvent {
  return makeEvent(actor, { type, branchId: o.branchId ?? null, aggregate: o.aggregate, summary: o.summary, payload: o.payload ?? {} });
}

/**
 * What Kantor 3D may know about HR (public facade): the share of active staff on approved leave on
 * a date, as a whole percent. Null when HRD is switched off or there are no employees.
 */
@Injectable()
export class HrOfficeFacade {
  constructor(private readonly prisma: PrismaService) {}

  async onLeavePct(companyId: string, date: string, db: Tx | PrismaService = this.prisma): Promise<number | null> {
    if (await db.companyModule.findFirst({ where: { companyId, module: 'hrd', enabled: false } })) return null;
    const total = await db.hrEmployee.count({ where: { companyId, active: true } });
    if (!total) return null;
    const away = await db.hrRequest.findMany({ where: { companyId, kind: 'CUTI', status: 'DISETUJUI', dateFrom: { lte: day(date) }, dateTo: { gte: day(date) } }, select: { employeeId: true }, distinct: ['employeeId'] });
    return Math.round((100 * away.length) / total);
  }
}
