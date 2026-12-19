import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { clock, DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  computeAttendanceDay,
  distanceMeters,
  fmtHm,
  shiftWindow,
  type AttendanceDayDto,
  type AttendanceEventDto,
  type AttendancePointDto,
  type FixDayInput,
  type MonthRowDto,
  type PeriodStateDto,
  type ShiftDto,
  type TapInput,
  type TapResultDto,
} from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { addDays, day as dbDate, toShift, ymd } from './schedule.service.js';
import { HrSettingsService } from './settings.service.js';
import { selfEmployee } from './self.js';
import { dayStatusOf } from './leave.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { HrEvents, hrEvent } from './public/office.facade.js';

const WIB_MS = 7 * 3_600_000;
/** Date and minute-of-day in WIB for an instant. */
export const wib = (d: Date) => {
  const x = new Date(d.getTime() + WIB_MS);
  return { date: x.toISOString().slice(0, 10), minute: x.getUTCHours() * 60 + x.getUTCMinutes() };
};
/** The instant of `minute` (may exceed 1440) after midnight WIB of `date`. */
export const instant = (date: string, minute: number) => new Date(Date.parse(`${date}T00:00:00Z`) - WIB_MS + minute * 60_000);
const isoWib = (date: string, minute: number) => `${addDays(date, Math.floor(minute / 1440))}T${fmtHm(((minute % 1440) + 1440) % 1440).replace('.', ':')}:00+07:00`;
const lastOfMonth = (month: string) => addDays(`${addDays(`${month}-01`, 32).slice(0, 7)}-01`, -1);
const PRESENT = ['HADIR', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG', 'BERLANGSUNG'];
const LEAVE = ['CUTI', 'SAKIT', 'IZIN'];

type EventRow = { id: string; employeeId: string; at: Date; kind: string; source: string; deviceId: string | null; distanceM: number | null; faceScore: number | null; queued: boolean; outsideReason: string | null };
export const toEvent = (e: EventRow): AttendanceEventDto => {
  const w = wib(e.at);
  return { id: e.id, employeeId: e.employeeId, at: isoWib(w.date, w.minute), kind: e.kind as 'IN' | 'OUT', source: e.source as AttendanceEventDto['source'], deviceId: e.deviceId, distanceM: e.distanceM, faceScore: e.faceScore, queued: e.queued, outsideReason: e.outsideReason };
};

type Ctx = {
  shifts: Map<string, ShiftDto>;
  sched: Map<string, string | null>;
  holidays: Set<string>;
  events: Map<string, { ev: EventRow; date: string; minute: number }[]>;
  grace: number;
  /** `employeeId|date` → leave status from approved leave. */
  leave: Map<string, 'CUTI' | 'SAKIT' | 'IZIN'>;
  today: string;
  nowMinute: number;
};

/** HRD › Kehadiran & Absensi (H5): taps, daily status, recap, closing a period, HR fixes. */
@Injectable()
export class HrAttendanceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('HrAttendance');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: HrSettingsService,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.purgePhotos().catch((e: unknown) => this.logger.warn(`photo purge: ${String(e)}`)), 3_600_000);
    this.timer.unref();
  }
  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** UU PDP: selfies are deleted after each company's retention (default 90 days). */
  async purgePhotos(now = new Date()): Promise<number> {
    const companies = await this.prisma.hrAttendancePhoto.findMany({ distinct: ['companyId'], select: { companyId: true } });
    let n = 0;
    for (const { companyId } of companies) {
      const days = (await this.settings.get(companyId)).attendance.photoRetentionDays;
      n += (await this.prisma.hrAttendancePhoto.deleteMany({ where: { companyId, takenAt: { lt: new Date(now.getTime() - days * 86_400_000) } } })).count;
    }
    return n;
  }

  // ── Daily status ──────────────────────────────────────────────────────────────────────────
  private async ctx(companyId: string, employeeIds: string[], from: string, to: string): Promise<Ctx> {
    const [shifts, sched, holidays, events, settings, leaves, types] = await Promise.all([
      this.prisma.hrShift.findMany({ where: { companyId } }),
      this.prisma.hrScheduleEntry.findMany({ where: { companyId, employeeId: { in: employeeIds }, date: { gte: dbDate(addDays(from, -1)), lte: dbDate(to) } }, select: { employeeId: true, date: true, shiftId: true } }),
      this.prisma.hrHoliday.findMany({ where: { companyId, date: { gte: dbDate(from), lte: dbDate(to) } }, select: { date: true } }),
      this.prisma.hrAttendanceEvent.findMany({ where: { companyId, employeeId: { in: employeeIds }, at: { gte: instant(from, 0), lt: instant(addDays(to, 2), 0) } }, orderBy: { at: 'asc' } }),
      this.settings.get(companyId),
      this.prisma.hrRequest.findMany({ where: { companyId, kind: 'CUTI', status: 'DISETUJUI', employeeId: { in: employeeIds }, dateFrom: { lte: dbDate(to) }, dateTo: { gte: dbDate(from) } }, select: { employeeId: true, dateFrom: true, dateTo: true, payload: true } }),
      this.prisma.hrLeaveType.findMany({ where: { companyId }, select: { id: true, code: true, deductsAnnual: true } }),
    ]);
    const leave = new Map<string, 'CUTI' | 'SAKIT' | 'IZIN'>();
    for (const r of leaves) {
      const t = types.find((x) => x.id === (r.payload as { leave?: { leaveTypeId?: string } }).leave?.leaveTypeId);
      const status = t ? dayStatusOf(t) : 'IZIN';
      for (let d = ymd(r.dateFrom!); d <= ymd(r.dateTo!); d = addDays(d, 1)) if (d >= from && d <= to) leave.set(`${r.employeeId}|${d}`, status);
    }
    const evs = new Map<string, { ev: EventRow; date: string; minute: number }[]>();
    for (const ev of events) {
      const list = evs.get(ev.employeeId) ?? [];
      list.push({ ev, ...wib(ev.at) });
      evs.set(ev.employeeId, list);
    }
    const now = wib(clock.now());
    return {
      shifts: new Map(shifts.map((s) => [s.id, toShift(s)])),
      sched: new Map(sched.map((r) => [`${r.employeeId}|${ymd(r.date)}`, r.shiftId])),
      holidays: new Set(holidays.map((h) => ymd(h.date))),
      events: evs,
      grace: settings.attendance.graceMinutes,
      leave,
      today: now.date,
      nowMinute: now.minute,
    };
  }

  private shiftOf(c: Ctx, employeeId: string, date: string): ShiftDto | null {
    const id = c.sched.get(`${employeeId}|${date}`) ?? null;
    return id ? (c.shifts.get(id) ?? null) : null;
  }

  /** A clock-out early next morning belongs to the day before when that day's shift ends late. */
  private carryCutoff(c: Ctx, employeeId: string, date: string): number {
    const sh = this.shiftOf(c, employeeId, date);
    if (!sh) return 0;
    const end = shiftWindow(sh).end;
    if (end < 21 * 60) return 0;
    return end > 1440 ? 9 * 60 : 6 * 60;
  }

  private eventsFor(c: Ctx, employeeId: string, date: string) {
    const next = addDays(date, 1);
    const cutPrev = this.carryCutoff(c, employeeId, addDays(date, -1));
    const cutToday = this.carryCutoff(c, employeeId, date);
    const out: { kind: 'IN' | 'OUT'; minute: number; ev: EventRow }[] = [];
    for (const x of c.events.get(employeeId) ?? []) {
      const kind = x.ev.kind as 'IN' | 'OUT';
      if (x.date === date && !(kind === 'OUT' && x.minute < cutPrev)) out.push({ kind, minute: x.minute, ev: x.ev });
      else if (x.date === next && kind === 'OUT' && x.minute < cutToday) out.push({ kind, minute: x.minute + 1440, ev: x.ev });
    }
    return out;
  }

  private day(c: Ctx, employeeId: string, date: string): AttendanceDayDto {
    const shift = this.shiftOf(c, employeeId, date);
    const r = computeAttendanceDay({
      shift,
      events: this.eventsFor(c, employeeId, date),
      leave: c.leave.get(`${employeeId}|${date}`) ?? null,
      holiday: c.holidays.has(date),
      now: date === c.today ? c.nowMinute : date > c.today ? -1 : undefined,
      graceMinutes: c.grace,
    });
    const at = (m: number | null) => (m === null ? null : isoWib(date, m));
    return { employeeId, date, shiftId: shift?.id ?? null, status: r.status, inAt: at(r.inMinute), outAt: at(r.outMinute), lateMinutes: r.lateMinutes, earlyMinutes: r.earlyMinutes, workedMinutes: r.workedMinutes, overtimeMinutes: r.overtimeMinutes };
  }

  private async activeIds(companyId: string, ids?: string[]): Promise<string[]> {
    return (await this.prisma.hrEmployee.findMany({ where: { companyId, active: true, id: ids?.length ? { in: ids } : undefined }, select: { id: true }, orderBy: { name: 'asc' } })).map((e) => e.id);
  }

  async days(companyId: string, date: string, ids?: string[]): Promise<AttendanceDayDto[]> {
    const emp = await this.activeIds(companyId, ids);
    const c = await this.ctx(companyId, emp, date, date);
    return emp.map((id) => this.day(c, id, date));
  }

  async range(companyId: string, employeeId: string, from: string, to: string): Promise<AttendanceDayDto[]> {
    if (to < from || Date.parse(to) - Date.parse(from) > 92 * 86_400_000) throw new DomainError('HR_RANGE_INVALID', 'Rentang paling panjang 93 hari.');
    const c = await this.ctx(companyId, [employeeId], from, to);
    const out: AttendanceDayDto[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(this.day(c, employeeId, d));
    return out;
  }

  async events(companyId: string, date: string): Promise<AttendanceEventDto[]> {
    const rows = await this.prisma.hrAttendanceEvent.findMany({ where: { companyId, at: { gte: instant(date, 0), lt: instant(date, 1440) } }, orderBy: { at: 'asc' } });
    return rows.map(toEvent);
  }

  async series(companyId: string, from: string, to: string): Promise<AttendancePointDto[]> {
    if (to < from || Date.parse(to) - Date.parse(from) > 92 * 86_400_000) throw new DomainError('HR_RANGE_INVALID', 'Rentang paling panjang 93 hari.');
    const emp = await this.activeIds(companyId);
    const c = await this.ctx(companyId, emp, from, to);
    const out: AttendancePointDto[] = [];
    for (let d = from; d <= to && d <= c.today; d = addDays(d, 1)) {
      const p: AttendancePointDto = { date: d, scheduled: 0, onTime: 0, late: 0, absent: 0, leave: 0 };
      for (const id of emp) {
        const x = this.day(c, id, d);
        if (x.status === 'LIBUR' || x.status === 'BELUM_MULAI') continue;
        if (LEAVE.includes(x.status)) {
          p.leave += 1;
          continue;
        }
        p.scheduled += 1;
        if (x.status === 'ALPA' || x.status === 'BELUM_ABSEN') p.absent += 1;
        else if (x.lateMinutes > 0) p.late += 1;
        else p.onTime += 1;
      }
      out.push(p);
    }
    return out;
  }

  /** Every day of a period for some employees, with the period's holidays (payroll, via hr/public). */
  async periodDays(companyId: string, employeeIds: string[], from: string, to: string): Promise<{ days: Map<string, AttendanceDayDto[]>; holidays: Set<string>; minOvertime: number; overtime: { requireRequest: boolean; maxPerDay: number } }> {
    const c = await this.ctx(companyId, employeeIds, from, to);
    const settings = await this.settings.get(companyId);
    const days = new Map<string, AttendanceDayDto[]>();
    for (const id of employeeIds) {
      const list: AttendanceDayDto[] = [];
      for (let d = from; d <= to; d = addDays(d, 1)) list.push(this.day(c, id, d));
      days.set(id, list);
    }
    return { days, holidays: c.holidays, minOvertime: settings.overtime.minCounted, overtime: { requireRequest: settings.overtime.requireRequest, maxPerDay: settings.overtime.maxPerDay } };
  }

  async recap(companyId: string, month: string): Promise<MonthRowDto[]> {
    const first = `${month}-01`;
    const last = lastOfMonth(month);
    const [employees, positions, branches, settings] = await Promise.all([
      this.prisma.hrEmployee.findMany({ where: { companyId, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.hrPosition.findMany({ where: { companyId }, select: { id: true, name: true } }),
      this.prisma.branch.findMany({ where: { companyId }, select: { id: true, code: true } }),
      this.settings.get(companyId),
    ]);
    const c = await this.ctx(
      companyId,
      employees.map((e) => e.id),
      first,
      last,
    );
    const minOt = settings.overtime.minCounted;
    return employees.map((e) => {
      const days: AttendanceDayDto[] = [];
      for (let d = first; d <= last; d = addDays(d, 1)) days.push(this.day(c, e.id, d));
      const past = days.filter((d) => d.date <= c.today);
      return {
        employeeId: e.id,
        name: e.name,
        job: positions.find((p) => p.id === e.positionId)?.name ?? '—',
        branchId: e.branchId,
        branchCode: branches.find((b) => b.id === e.branchId)?.code ?? '—',
        days,
        totals: {
          present: past.filter((d) => PRESENT.includes(d.status)).length,
          lateCount: past.filter((d) => d.lateMinutes > 0).length,
          lateMinutes: past.reduce((a, d) => a + d.lateMinutes, 0),
          absent: past.filter((d) => d.status === 'ALPA').length,
          leave: past.filter((d) => LEAVE.includes(d.status)).length,
          overtimeMinutes: past.reduce((a, d) => a + (d.overtimeMinutes >= minOt ? d.overtimeMinutes : 0), 0),
          forgot: past.filter((d) => d.status === 'LUPA_PULANG').length,
        },
      };
    });
  }

  // ── Periods ───────────────────────────────────────────────────────────────────────────────
  /** Throws when the month holding `date` is closed (attendance there is final). */
  async assertOpen(db: Tx | PrismaService, companyId: string, date: string): Promise<void> {
    const p = await db.hrPeriod.findUnique({ where: { companyId_month: { companyId, month: date.slice(0, 7) } } });
    if (p?.closedAt) throw new DomainError('HR_PERIOD_CLOSED_CONFLICT', `Periode ${date.slice(0, 7)} sudah ditutup — absen di bulan itu tidak bisa diubah.`);
  }

  async period(companyId: string, month: string): Promise<PeriodStateDto> {
    const [p, employees, deps, branches] = await Promise.all([
      this.prisma.hrPeriod.findUnique({ where: { companyId_month: { companyId, month } } }),
      this.prisma.hrEmployee.findMany({ where: { companyId, active: true }, select: { id: true, name: true, supervisorId: true, departmentId: true, branchId: true } }),
      this.prisma.hrDepartment.findMany({ where: { companyId }, select: { id: true, name: true } }),
      this.prisma.branch.findMany({ where: { companyId }, select: { id: true, code: true } }),
    ]);
    const leadIds = new Set(employees.map((e) => e.supervisorId).filter((x): x is string => !!x));
    const checked = new Set(p?.leadsChecked ?? []);
    const leads = employees
      .filter((e) => leadIds.has(e.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ id: e.id, name: e.name, team: `${deps.find((d) => d.id === e.departmentId)?.name ?? '—'} · ${branches.find((b) => b.id === e.branchId)?.code ?? '—'}`, checked: checked.has(e.id) }));
    return { month, closed: !!p?.closedAt, closedAt: p?.closedAt?.toISOString() ?? null, leads, confirmedAbsent: p?.confirmedAbsent ?? [] };
  }

  private async openPeriod(tx: Tx, companyId: string, month: string) {
    const p = await tx.hrPeriod.upsert({ where: { companyId_month: { companyId, month } }, create: { companyId, month }, update: {} });
    if (p.closedAt) throw new DomainError('HR_PERIOD_CLOSED_CONFLICT', `Periode ${month} sudah ditutup.`);
    return p;
  }

  async setLeadChecked(actor: Actor, month: string, leadId: string, checked: boolean): Promise<PeriodStateDto> {
    await this.prisma.tx(async (tx) => {
      const p = await this.openPeriod(tx, actor.companyId, month);
      const set = new Set(p.leadsChecked);
      if (checked) set.add(leadId);
      else set.delete(leadId);
      await tx.hrPeriod.update({ where: { companyId_month: { companyId: actor.companyId, month } }, data: { leadsChecked: [...set] } });
    });
    return this.period(actor.companyId, month);
  }

  async confirmAbsent(actor: Actor, month: string, keys: string[]): Promise<PeriodStateDto> {
    if (keys.some((k) => !k.slice(37).startsWith(month))) throw new DomainError('HR_PERIOD_INVALID', 'Ada tanggal di luar periode ini.');
    await this.prisma.tx(async (tx) => {
      const p = await this.openPeriod(tx, actor.companyId, month);
      await tx.hrPeriod.update({ where: { companyId_month: { companyId: actor.companyId, month } }, data: { confirmedAbsent: [...new Set([...p.confirmedAbsent, ...keys])] } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.period', entityId: month, after: { confirmedAbsent: keys.length } });
    });
    return this.period(actor.companyId, month);
  }

  /** Closes a finished month: attendance there becomes final; the recap is kept for payroll (HRD-2). */
  async close(actor: Actor, month: string): Promise<PeriodStateDto> {
    if (month >= wib(clock.now()).date.slice(0, 7)) throw new DomainError('HR_PERIOD_INVALID', 'Bulan yang masih berjalan belum bisa ditutup.');
    const recap = await this.recap(actor.companyId, month);
    const snapshot = recap.map((r) => ({ employeeId: r.employeeId, totals: r.totals }));
    await this.prisma.tx(async (tx) => {
      await this.openPeriod(tx, actor.companyId, month);
      await tx.hrPeriod.update({ where: { companyId_month: { companyId: actor.companyId, month } }, data: { closedAt: new Date(), closedBy: actor.userId, snapshot: snapshot as unknown as Prisma.InputJsonValue } });
      await this.audit.record(tx, actor, { action: 'POST', entity: 'hr.period', entityId: month, after: { closed: true, employees: snapshot.length } });
      await this.outbox.add(tx, hrEvent(actor, HrEvents.PeriodClosed, { aggregate: { type: 'HrPeriod', id: uuidv7(), documentNo: month }, summary: { employees: snapshot.length } }));
    });
    return this.period(actor.companyId, month);
  }

  // ── HR fix & correction events ────────────────────────────────────────────────────────────
  /** The instant of a correction time on a schedule date (a night shift's clock-out lands the next morning). */
  async correctionInstant(db: Tx | PrismaService, companyId: string, employeeId: string, date: string, kind: 'IN' | 'OUT', time: string): Promise<Date> {
    const row = await db.hrScheduleEntry.findUnique({ where: { employeeId_date: { employeeId, date: dbDate(date) } } });
    const sh = row?.shiftId ? await db.hrShift.findFirst({ where: { id: row.shiftId, companyId } }) : null;
    const [h, m] = time.split(':').map(Number) as [number, number];
    const minute = h * 60 + m;
    const nextDay = !!sh && shiftWindow(sh).end > 1440 && kind === 'OUT' && minute < 12 * 60;
    return instant(date, minute + (nextDay ? 1440 : 0));
  }

  async addCorrection(tx: Tx, actor: Actor, employeeId: string, date: string, kind: 'IN' | 'OUT', time: string, reason: string): Promise<AttendanceEventDto> {
    await this.assertOpen(tx, actor.companyId, date);
    const at = await this.correctionInstant(tx, actor.companyId, employeeId, date, kind, time);
    const row = await tx.hrAttendanceEvent.create({ data: { id: uuidv7(), companyId: actor.companyId, employeeId, at, kind, source: 'KOREKSI', outsideReason: reason, createdBy: actor.userId } });
    return toEvent(row);
  }

  async fix(actor: Actor, b: FixDayInput): Promise<AttendanceEventDto> {
    return this.prisma.tx(async (tx) => {
      const e = await tx.hrEmployee.findFirst({ where: { id: b.employeeId, companyId: actor.companyId } });
      if (!e) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
      if (b.date > wib(clock.now()).date) throw new DomainError('HR_FIX_INVALID', 'Tanggalnya belum terjadi.');
      const ev = await this.addCorrection(tx, actor, b.employeeId, b.date, b.kind, b.time, b.reason);
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.attendance_event', entityId: ev.id, after: { employeeId: b.employeeId, date: b.date, kind: b.kind, time: b.time, reason: b.reason, source: 'KOREKSI' } });
      return ev;
    });
  }

  // ── Absensi (the signed-in employee) ─────────────────────────────────────────────────────
  async myToday(actor: Actor): Promise<{ day: AttendanceDayDto; events: AttendanceEventDto[]; shift: ShiftDto | null }> {
    const me = await selfEmployee(this.prisma, actor);
    const today = wib(clock.now()).date;
    const c = await this.ctx(actor.companyId, [me.id], today, today);
    return { day: this.day(c, me.id, today), events: this.eventsFor(c, me.id, today).map((x) => toEvent(x.ev)), shift: this.shiftOf(c, me.id, today) };
  }

  async myDays(actor: Actor, from: string, to: string): Promise<AttendanceDayDto[]> {
    const me = await selfEmployee(this.prisma, actor);
    return this.range(actor.companyId, me.id, from, to);
  }

  async tap(actor: Actor, b: TapInput): Promise<TapResultDto> {
    const me = await selfEmployee(this.prisma, actor);
    const rules = (await this.settings.get(actor.companyId)).attendance;
    const branch = await this.settings.branch(actor.companyId, me.branchId);
    if ((me.methods.length && !me.methods.includes('HP')) || !branch.methods.includes('HP')) throw new DomainError('HR_TAP_FORBIDDEN', 'Kamu absen lewat mesin absensi, bukan HP.');

    const now = clock.now();
    let at = now;
    const queued = !b.online || !!b.at;
    if (b.at) {
      at = new Date(b.at);
      if (at.getTime() > now.getTime() + 2 * 60_000) throw new DomainError('HR_TAP_INVALID', 'Jam di HP lebih cepat dari jam server — periksa pengaturan jam.');
      if (now.getTime() - at.getTime() > rules.offlineMaxHours * 3_600_000) throw new DomainError('HR_TAP_INVALID', `Absen tersimpan lebih dari ${rules.offlineMaxHours} jam — minta koreksi ke atasan.`);
    }

    const hasLocation = branch.lat !== 0 || branch.lng !== 0;
    const distanceM = b.position && hasLocation ? Math.round(distanceMeters(b.position, branch)) : null;
    if (distanceM !== null && distanceM > branch.radiusM) {
      if (!b.outsideReason) return { ok: false, problem: 'OUTSIDE', distanceM, branchName: branch.name, radiusM: branch.radiusM };
      if (!rules.allowOutside) throw new DomainError('HR_TAP_OUTSIDE', `Absen di luar lokasi tidak diizinkan. Kamu ${distanceM} m dari ${branch.name}.`);
    }
    // Three tries on the phone; the third is accepted and stays visible to HR with its low score.
    const attempt = b.attempt ?? 1;
    if (b.faceScore !== null && b.faceScore * 100 < rules.faceMin && attempt < 3) return { ok: false, problem: 'FACE', attempt: attempt + 1, maxAttempts: 3 };

    return this.prisma.tx(async (tx) => {
      await this.assertOpen(tx, actor.companyId, wib(at).date);
      // A double tap within a minute is the same tap.
      const recent = await tx.hrAttendanceEvent.findFirst({ where: { employeeId: me.id, kind: b.kind, at: { gte: new Date(at.getTime() - 60_000), lte: new Date(at.getTime() + 60_000) } } });
      if (recent) return { ok: true as const, event: toEvent(recent), queued };
      const id = uuidv7();
      const row = await tx.hrAttendanceEvent.create({
        data: { id, companyId: actor.companyId, employeeId: me.id, at, kind: b.kind, source: 'HP', distanceM, faceScore: b.faceScore, queued, outsideReason: distanceM !== null && distanceM > branch.radiusM ? (b.outsideReason ?? null) : null, hasPhoto: !!b.photo, createdBy: actor.userId },
      });
      await this.outbox.add(tx, hrEvent(actor, HrEvents.AttendanceTapped, { branchId: me.branchId, aggregate: { type: 'HrEmployee', id: me.id }, summary: { kind: b.kind, source: 'HP', taps: 1 } }));
      if (b.photo) await tx.hrAttendancePhoto.create({ data: { eventId: id, companyId: actor.companyId, data: Buffer.from(b.photo.slice(b.photo.indexOf(',') + 1), 'base64'), takenAt: at } });
      return { ok: true as const, event: toEvent(row), queued };
    });
  }

  /** Tim saya: the people I lead and their day today (requests waiting for me come from the requests service). */
  async team(actor: Actor): Promise<{ members: string[]; today: AttendanceDayDto[] }> {
    const me = await selfEmployee(this.prisma, actor);
    const members = (await this.prisma.hrEmployee.findMany({ where: { companyId: actor.companyId, supervisorId: me.id, active: true }, select: { id: true }, orderBy: { name: 'asc' } })).map((e) => e.id);
    const today = wib(clock.now()).date;
    return { members, today: members.length ? await this.days(actor.companyId, today, members) : [] };
  }

}
