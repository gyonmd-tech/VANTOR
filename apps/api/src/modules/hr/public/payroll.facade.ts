import { Injectable } from '@nestjs/common';
import { addDays, type HrDayStatus } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { HrAttendanceService } from '../attendance.service.js';
import { HrCrypto } from '../sensitive.js';
import { selfEmployee } from '../self.js';
import { HrRequestsService } from '../requests.service.js';
import type { Actor } from '../../../platform/auth/actor.js';

/** One employee as payroll needs them (ADR-041 §4). Bank details are decrypted only here, server-side. */
export type PayrollEmployee = {
  id: string;
  code: string;
  name: string;
  branchId: string;
  branchCode: string;
  departmentId: string;
  departmentName: string;
  positionName: string;
  employmentType: string;
  /** v0.12.3: THR per holiday; sales incentive by account. */
  religion: string | null;
  userId: string | null;
  joinDate: string;
  leftOn: string | null;
  active: boolean;
  ptkp: string | null;
  hasNpwp: boolean;
  bankName: string | null;
  bankAccount: string | null;
};

export type OvertimeDayRef = { date: string; hours: number; restDay: boolean };

/** What payroll reads from a period's attendance for one person. */
export type AttendanceSummary = {
  /** Days with a scheduled shift (not a holiday) in the period. */
  workdays: number;
  /** Of those, days inside the employment (from join date, until the day they left). */
  employedWorkdays: number;
  present: number;
  absent: number;
  paidLeave: number;
  lateMinutes: number;
  overtime: OvertimeDayRef[];
  /** False when the person had no shift at all in the period (e.g. office staff who do not clock in). */
  scheduled: boolean;
};

const PRESENT: HrDayStatus[] = ['HADIR', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG', 'BERLANGSUNG'];
const LEAVE: HrDayStatus[] = ['CUTI', 'SAKIT', 'IZIN'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * What the Penggajian module may read from HRD (public facade): employees with PTKP and bank details,
 * whether a month is closed, and a period's attendance summarised per person.
 */
@Injectable()
export class HrPayrollFacade {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: HrAttendanceService,
    private readonly crypto: HrCrypto,
    private readonly requests: HrRequestsService,
  ) {}

  /** Files a kasbon/loan or deferral request into the supervisor → HR flow (v0.12.2); returns the request id. */
  submitRequest(tx: Tx, actor: Actor, a: { employeeId: string; kind: 'PINJAMAN' | 'TUNDA'; payload: { loan?: object; deferral?: object }; reason: string }): Promise<string> {
    return this.requests.submitPayrollRequest(tx, actor, a);
  }

  /** Employees who worked at some point in [from, to] (active, or left inside the period). */
  async employees(companyId: string, from: string, to: string, db: Tx | PrismaService = this.prisma): Promise<PayrollEmployee[]> {
    const rows = await db.hrEmployee.findMany({
      where: { companyId, joinDate: { lte: new Date(`${to}T00:00:00Z`) }, OR: [{ active: true }, { leftOn: { gte: new Date(`${from}T00:00:00Z`) } }] },
      orderBy: { name: 'asc' },
    });
    const [sens, branches, depts, positions] = await Promise.all([
      db.hrEmployeeSensitive.findMany({ where: { companyId, employeeId: { in: rows.map((r) => r.id) } } }),
      db.branch.findMany({ where: { companyId }, select: { id: true, code: true } }),
      db.hrDepartment.findMany({ where: { companyId }, select: { id: true, name: true } }),
      db.hrPosition.findMany({ where: { companyId }, select: { id: true, name: true } }),
    ]);
    const s = new Map(sens.map((x) => [x.employeeId, x]));
    return rows.map((e) => {
      const x = s.get(e.id);
      const account = x?.bankAccountEnc ? this.crypto.open(x.bankAccountEnc).trim() : '';
      return {
        id: e.id,
        code: e.code,
        name: e.name,
        branchId: e.branchId,
        branchCode: branches.find((b) => b.id === e.branchId)?.code ?? '—',
        departmentId: e.departmentId,
        departmentName: depts.find((d) => d.id === e.departmentId)?.name ?? '—',
        positionName: positions.find((p) => p.id === e.positionId)?.name ?? '—',
        employmentType: e.employmentType,
        religion: e.religion ?? null,
        userId: e.userId ?? null,
        joinDate: ymd(e.joinDate),
        leftOn: e.leftOn ? ymd(e.leftOn) : null,
        active: e.active,
        ptkp: x?.ptkp ?? null,
        hasNpwp: !!x?.npwpEnc,
        bankName: x?.bankName?.trim() || null,
        bankAccount: account || null,
      };
    });
  }

  /**
   * v0.12.4: identity for tax files and 1721-A1 (NIK, NPWP, address, gender), decrypted server-side only.
   * Callers must restrict who sees it (TX-R05) and log per-person downloads.
   */
  async taxIdentities(
    companyId: string,
    ids: string[],
    db: Tx | PrismaService = this.prisma,
  ): Promise<
    Map<string, { nik: string | null; npwp: string | null; address: string; gender: 'L' | 'P' }>
  > {
    if (!ids.length) return new Map();
    const [rows, sens] = await Promise.all([
      db.hrEmployee.findMany({
        where: { companyId, id: { in: ids } },
        select: { id: true, gender: true },
      }),
      db.hrEmployeeSensitive.findMany({ where: { companyId, employeeId: { in: ids } } }),
    ]);
    const s = new Map(sens.map((x) => [x.employeeId, x]));
    return new Map(
      rows.map((e) => {
        const x = s.get(e.id);
        const nik = x?.nikEnc ? this.crypto.open(x.nikEnc).trim() : '';
        const npwp = x?.npwpEnc ? this.crypto.open(x.npwpEnc).trim() : '';
        return [
          e.id,
          {
            nik: nik || null,
            npwp: npwp || null,
            address: x?.addressEnc ? this.crypto.open(x.addressEnc).trim() : '',
            gender: e.gender === 'P' ? 'P' : 'L',
          },
        ];
      }),
    );
  }

  /** The employee behind the signed-in account, for their own payslips (bank shown masked by the caller). */
  async self(actor: Actor): Promise<{ id: string; name: string; positionName: string; bankName: string | null; bankAccount: string | null; joinDate: string; branchId: string }> {
    const e = await selfEmployee(this.prisma, actor);
    const [pos, sens] = await Promise.all([this.prisma.hrPosition.findUnique({ where: { id: e.positionId }, select: { name: true } }), this.prisma.hrEmployeeSensitive.findUnique({ where: { employeeId: e.id } })]);
    const account = sens?.bankAccountEnc ? this.crypto.open(sens.bankAccountEnc).trim() : '';
    return { id: e.id, name: e.name, positionName: pos?.name ?? '—', bankName: sens?.bankName?.trim() || null, bankAccount: account || null, joinDate: ymd(e.joinDate), branchId: e.branchId };
  }

  /** Holidays in [from, to] from the HR calendar (THR proposals, v0.12.3). */
  async holidays(companyId: string, from: string, to: string): Promise<{ date: string; name: string }[]> {
    const rows = await this.prisma.hrHoliday.findMany({ where: { companyId, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, orderBy: { date: 'asc' } });
    return rows.map((h) => ({ date: ymd(h.date), name: h.name }));
  }

  /** True when HR has closed the month (attendance final, PY-R02). */
  async monthClosed(companyId: string, month: string, db: Tx | PrismaService = this.prisma): Promise<boolean> {
    const p = await db.hrPeriod.findUnique({ where: { companyId_month: { companyId, month } } });
    return !!p?.closedAt;
  }

  /** Attendance of a period summarised per employee. */
  async summary(companyId: string, people: { id: string; joinDate: string; leftOn: string | null }[], from: string, to: string, workWeek: 5 | 6): Promise<Map<string, AttendanceSummary>> {
    const { days, holidays, minOvertime, overtime } = await this.attendance.periodDays(
      companyId,
      people.map((p) => p.id),
      from,
      to,
    );
    // Overtime counts only when approved (HR rule "lembur harus diajukan"), up to the approved minutes and the daily cap.
    const approved = new Map<string, number>();
    if (overtime.requireRequest) {
      const reqs = await this.prisma.hrRequest.findMany({ where: { companyId, kind: 'LEMBUR', status: 'DISETUJUI', employeeId: { in: people.map((p) => p.id) }, dateFrom: { lte: new Date(`${to}T00:00:00Z`) }, dateTo: { gte: new Date(`${from}T00:00:00Z`) } }, select: { employeeId: true, payload: true } });
      for (const r of reqs) {
        const o = (r.payload as { overtime?: { date: string; minutes: number } } | null)?.overtime;
        if (o) approved.set(`${r.employeeId}|${o.date}`, (approved.get(`${r.employeeId}|${o.date}`) ?? 0) + o.minutes);
      }
    }
    const counted = (id: string, d: { date: string; overtimeMinutes: number }) => Math.min(d.overtimeMinutes, overtime.requireRequest ? (approved.get(`${id}|${d.date}`) ?? 0) : Infinity, overtime.maxPerDay * 60);
    const out = new Map<string, AttendanceSummary>();
    for (const p of people) {
      const list = days.get(p.id) ?? [];
      const scheduled = list.filter((d) => d.shiftId && !holidays.has(d.date));
      // No schedule at all (e.g. office staff on a fixed pattern): fall back to the calendar work week.
      const workdayDates = scheduled.length ? scheduled.map((d) => d.date) : fallbackWorkdays(from, to, workWeek, holidays);
      const inEmployment = (d: string) => d >= p.joinDate && (!p.leftOn || d <= p.leftOn);
      out.set(p.id, {
        workdays: workdayDates.length,
        employedWorkdays: workdayDates.filter(inEmployment).length,
        present: list.filter((d) => PRESENT.includes(d.status)).length,
        absent: list.filter((d) => d.status === 'ALPA').length,
        paidLeave: list.filter((d) => LEAVE.includes(d.status)).length,
        lateMinutes: list.reduce((a, d) => a + d.lateMinutes, 0),
        overtime: list
          .map((d) => ({ d, m: counted(p.id, d) }))
          .filter(({ m }) => m >= minOvertime && m > 0)
          .map(({ d, m }) => ({ date: d.date, hours: Math.floor(m / 30) / 2, restDay: !d.shiftId || holidays.has(d.date) })),
        scheduled: list.some((d) => d.shiftId),
      });
    }
    return out;
  }
}

/** Mon–Sat (6-day week) or Mon–Fri (5-day week) in [from, to], minus holidays. */
export function fallbackWorkdays(from: string, to: string, workWeek: 5 | 6, holidays: Set<string>): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 = Sunday
    if (wd === 0 || (workWeek === 5 && wd === 6) || holidays.has(d)) continue;
    out.push(d);
  }
  return out;
}
