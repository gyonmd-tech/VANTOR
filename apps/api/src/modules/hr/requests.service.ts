import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  approvalSteps,
  hm,
  maskTail,
  P,
  type ApprovalStep,
  type CorrectionRequestInput,
  type DataChangeInput,
  type DecisionInput,
  type HrRequestDto,
  type HrRequestKind,
  type HrRequestStatus,
  type LeaveRequestInput,
  type OvertimeRequestInput,
  type RecordLeaveInput,
  type SwapRequestInput,
} from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { todayWib } from './org.service.js';
import { addDays, day } from './schedule.service.js';
import { HrAttendanceService } from './attendance.service.js';
import { HrSettingsService } from './settings.service.js';
import { selfEmployee, toRequest, type ReqRow } from './self.js';
import { HrLeaveService } from './leave.service.js';
import { HrSensitiveService } from './sensitive.js';
import { UsersFacade } from '../core/users/public/users.facade.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { HrEvents, HrOfficeFacade, hrEvent, systemEvent, type PayrollRequestDecidedPayload } from './public/office.facade.js';

export { toRequest } from './self.js';
type SwapPayload = { swap: NonNullable<HrRequestDto['swap']> };
const waiting = (steps: ApprovalStep[]) => steps.find((s) => s.decision === null) ?? null;

/**
 * Absensi requests and their approval chain (H6–H8): "tukar shift" (B4: colleague, then supervisor)
 * and "koreksi absen" (B5: supervisor, HR when the rule asks); leave, overtime and data changes join in B6.
 */
@Injectable()
export class HrRequestsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('HrRequests');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly attendance: HrAttendanceService,
    private readonly settings: HrSettingsService,
    private readonly leave: HrLeaveService,
    private readonly sensitive: HrSensitiveService,
    private readonly users: UsersFacade,
    private readonly outbox: OutboxService,
    private readonly office: HrOfficeFacade,
  ) {}

  /** Last share on leave told to Kantor 3D, per company (only changes are sent). */
  private readonly lastPct = new Map<string, number>();

  /** Leave approved: Kantor 3D hears it, and how many desks stay empty when it covers today. */
  private async leaveEvents(tx: Tx, actor: Actor, q: { id: string; employeeId: string; days: number; from: string; to: string }): Promise<void> {
    const e = await tx.hrEmployee.findUnique({ where: { id: q.employeeId }, select: { branchId: true } });
    await this.outbox.add(tx, hrEvent(actor, HrEvents.LeaveApproved, { branchId: e?.branchId ?? null, aggregate: { type: 'HrRequest', id: q.id }, summary: { days: q.days } }));
    const today = todayWib();
    if (q.from <= today && q.to >= today) await this.staffOnLeave(tx, actor.companyId, actor);
  }

  private async staffOnLeave(db: Tx | PrismaService, companyId: string, actor?: Actor): Promise<void> {
    const pct = await this.office.onLeavePct(companyId, todayWib(), db);
    if (pct === null || this.lastPct.get(companyId) === pct) return;
    this.lastPct.set(companyId, pct);
    const ev = { aggregate: { type: 'HrCompany', id: companyId }, summary: { pct } };
    await this.outbox.add(db as Tx, actor ? hrEvent(actor, HrEvents.StaffOnLeaveChanged, ev) : systemEvent(companyId, HrEvents.StaffOnLeaveChanged, ev));
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    // Leave starting or ending today flips the profile status without anyone touching the request.
    this.timer = setInterval(() => void this.syncLeaveStatus().catch((e: unknown) => this.logger.warn(`leave status: ${String(e)}`)), 3_600_000);
    this.timer.unref();
  }
  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Profile "Cuti" (H11): on while approved leave covers today, back to "Bertugas" after. Runs for
   * one employee after a decision, or for everyone hourly.
   */
  async syncLeaveStatus(db: Tx | PrismaService = this.prisma, employeeId?: string): Promise<void> {
    const today = day(todayWib());
    const covering = await db.hrRequest.findMany({ where: { kind: 'CUTI', status: 'DISETUJUI', dateFrom: { lte: today }, dateTo: { gte: today }, employeeId }, select: { employeeId: true, dateTo: true } });
    const until = new Map<string, Date>();
    for (const r of covering) if (r.dateTo && (!until.has(r.employeeId) || r.dateTo > until.get(r.employeeId)!)) until.set(r.employeeId, r.dateTo);
    const people = await db.hrEmployee.findMany({ where: { userId: { not: null }, ...(employeeId ? { id: employeeId } : { OR: [{ id: { in: [...until.keys()] } }, { userId: { in: (await db.userProfile.findMany({ where: { workStatus: 'LEAVE' }, select: { userId: true } })).map((x) => x.userId) } }] }) }, select: { id: true, userId: true } });
    for (const e of people) {
      const u = until.get(e.id);
      await this.users.setLeaveStatus(db, e.userId!, u ? u.toISOString().slice(0, 10) : null);
    }
    if (!employeeId) {
      const companies = await db.hrEmployee.findMany({ distinct: ['companyId'], select: { companyId: true } });
      for (const c of companies) await this.prisma.tx((tx) => this.staffOnLeave(tx, c.companyId));
    }
  }

  private async steps(db: Tx, companyId: string, kind: 'CUTI' | 'LEMBUR' | 'DATA' | 'PINJAMAN' | 'TUNDA', supervisorId: string | null, days?: number): Promise<ApprovalStep[]> {
    const rule = (await this.settings.get(companyId)).approval;
    void db;
    // The HR step belongs to nobody in particular: anyone with hr.request.decide may take it.
    return approvalSteps(kind, { days, rule }).map((role) => ({ role, approverId: role === 'ATASAN' ? supervisorId : null, decision: null, at: null, note: null }));
  }

  private async create(tx: Tx, actor: Actor, a: { kind: HrRequestKind; employeeId: string; steps: ApprovalStep[]; reason: string | null; payload: object; from: string; to: string }) {
    const first = a.steps[0] ?? null;
    const row = await tx.hrRequest.create({
      data: { id: uuidv7(), companyId: actor.companyId, kind: a.kind, employeeId: a.employeeId, status: first ? 'MENUNGGU' : 'DISETUJUI', reason: a.reason, payload: a.payload as Prisma.InputJsonValue, steps: a.steps as unknown as Prisma.InputJsonValue, waitingRole: first?.role ?? null, waitingApproverId: first?.approverId ?? null, dateFrom: day(a.from), dateTo: day(a.to), closedAt: first ? null : new Date() },
    });
    return { row, first };
  }

  me(actor: Actor, tx: Tx | PrismaService = this.prisma) {
    return selfEmployee(tx, actor);
  }

  /**
   * Requests of one employee are checked one at a time (overlap, balance, one-per-date), so two
   * submissions sent together cannot both pass. Held until the transaction ends.
   */
  private async lock(tx: Tx, employeeId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`hr-request:${employeeId}`}, 0))`;
  }

  /** Rows with who asked (name, job), for lists. */
  /** M11 v0.12.2: Penggajian files a kasbon/loan or deferral request for the employee (via hr/public). */
  async submitPayrollRequest(tx: Tx, actor: Actor, a: { employeeId: string; kind: 'PINJAMAN' | 'TUNDA'; payload: { loan?: object; deferral?: object }; reason: string }): Promise<string> {
    await this.lock(tx, a.employeeId);
    const e = await tx.hrEmployee.findUniqueOrThrow({ where: { id: a.employeeId }, select: { supervisorId: true } });
    const today = new Date().toISOString().slice(0, 10);
    const { row } = await this.create(tx, actor, { kind: a.kind, employeeId: a.employeeId, steps: await this.steps(tx, actor.companyId, a.kind, e.supervisorId), reason: a.reason, payload: a.payload, from: today, to: today });
    await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: a.kind } });
    return row.id;
  }

  /** Tells Penggajian how a kasbon/loan or deferral request ended. */
  private async payrollDecided(tx: Tx, actor: Actor, q: { id: string; kind: string; payload: Prisma.JsonValue }, status: 'DISETUJUI' | 'DITOLAK' | 'DIBATALKAN', note: string | null): Promise<void> {
    if (q.kind !== 'PINJAMAN' && q.kind !== 'TUNDA') return;
    const p = (q.payload ?? {}) as { loan?: { loanId: string }; deferral?: { loanId: string; months: number; fromMonth: string } };
    const payload: PayrollRequestDecidedPayload = { requestId: q.id, kind: q.kind, status, loanId: p.loan?.loanId ?? p.deferral?.loanId ?? '', months: p.deferral?.months, fromMonth: p.deferral?.fromMonth, note };
    await this.outbox.add(tx, hrEvent(actor, HrEvents.PayrollRequestDecided, { aggregate: { type: 'HrRequest', id: q.id }, summary: { kind: q.kind, status }, payload }));
  }

  async named(rows: ReqRow[]): Promise<HrRequestDto[]> {
    const emps = await this.prisma.hrEmployee.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.employeeId))] } }, select: { id: true, name: true, positionId: true } });
    const pos = await this.prisma.hrPosition.findMany({ where: { id: { in: [...new Set(emps.map((e) => e.positionId))] } }, select: { id: true, name: true } });
    return rows.map((r) => {
      const e = emps.find((x) => x.id === r.employeeId);
      return toRequest(r, e ? { name: e.name, job: pos.find((p) => p.id === e.positionId)?.name ?? '—' } : undefined);
    });
  }

  async mine(actor: Actor): Promise<HrRequestDto[]> {
    const me = await this.me(actor);
    return this.named(await this.prisma.hrRequest.findMany({ where: { employeeId: me.id }, orderBy: { createdAt: 'desc' }, take: 100 }));
  }

  /** Requests whose open step is mine (as colleague or supervisor). */
  async waitingForMe(actor: Actor): Promise<HrRequestDto[]> {
    const me = await this.me(actor);
    return this.named(await this.prisma.hrRequest.findMany({ where: { companyId: actor.companyId, status: 'MENUNGGU', waitingApproverId: me.id }, orderBy: { createdAt: 'asc' }, take: 200 }));
  }

  async list(actor: Actor, f: { status?: HrRequestStatus; kind?: HrRequestKind }): Promise<HrRequestDto[]> {
    return this.named(await this.prisma.hrRequest.findMany({ where: { companyId: actor.companyId, status: f.status, kind: f.kind }, orderBy: { createdAt: 'desc' }, take: 500 }));
  }

  /** "Koreksi absen": a missing tap; the supervisor approves (and HR when the rule says so). */
  async submitCorrection(actor: Actor, b: CorrectionRequestInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      const me = await this.me(actor, tx);
      await this.lock(tx, me.id);
      const today = todayWib();
      if (b.date > today) throw new DomainError('HR_CORRECTION_INVALID', 'Tanggalnya belum terjadi.');
      if (b.date < addDays(today, -31)) throw new DomainError('HR_CORRECTION_INVALID', 'Koreksi paling lama 31 hari ke belakang.');
      await this.attendance.assertOpen(tx, actor.companyId, b.date);
      const open = await tx.hrRequest.findFirst({
        where: { employeeId: me.id, kind: 'KOREKSI', status: 'MENUNGGU', AND: [{ payload: { path: ['correction', 'date'], equals: b.date } }, { payload: { path: ['correction', 'kind'], equals: b.kind } }] },
      });
      if (open) throw new DomainError('HR_CORRECTION_CONFLICT', 'Koreksi untuk hari itu sudah diajukan.');
      const rule = (await this.settings.get(actor.companyId)).approval;
      // The HR step belongs to nobody in particular: anyone with hr.request.decide may take it.
      const steps: ApprovalStep[] = approvalSteps('KOREKSI', { rule }).map((role) => ({ role, approverId: role === 'ATASAN' ? me.supervisorId : null, decision: null, at: null, note: null }));
      const first = steps[0] ?? null;
      const payload = { correction: { date: b.date, kind: b.kind, time: b.time, why: b.why } };
      const row = await tx.hrRequest.create({
        data: { id: uuidv7(), companyId: actor.companyId, kind: 'KOREKSI', employeeId: me.id, status: first ? 'MENUNGGU' : 'DISETUJUI', reason: b.why, payload, steps: steps as unknown as Prisma.InputJsonValue, waitingRole: first?.role ?? null, waitingApproverId: first?.approverId ?? null, dateFrom: day(b.date), dateTo: day(b.date), closedAt: first ? null : new Date() },
      });
      if (!first) await this.apply(tx, actor, toRequest(row));
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'KOREKSI', ...payload } });
      return toRequest(row);
    });
  }

  async submitSwap(actor: Actor, b: SwapRequestInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      const me = await this.me(actor, tx);
      await this.lock(tx, me.id);
      if (b.date < todayWib()) throw new DomainError('HR_SWAP_INVALID', 'Tanggalnya sudah lewat.');
      const other = await tx.hrEmployee.findFirst({ where: { id: b.withEmployeeId, companyId: actor.companyId, active: true } });
      if (!other || other.id === me.id) throw new DomainError('HR_SWAP_INVALID', 'Pilih rekan yang masih aktif.');
      if (other.branchId !== me.branchId) throw new DomainError('HR_SWAP_INVALID', 'Tukar shift hanya dengan rekan di cabang yang sama.');
      const cells = await tx.hrScheduleEntry.findMany({ where: { employeeId: { in: [me.id, other.id] }, date: day(b.date) } });
      const mine = cells.find((c) => c.employeeId === me.id)?.shiftId ?? null;
      const theirs = cells.find((c) => c.employeeId === other.id)?.shiftId ?? null;
      if (mine === theirs) throw new DomainError('HR_SWAP_INVALID', mine ? 'Shift kalian di tanggal itu sama.' : 'Kalian berdua libur di tanggal itu.');
      const open = await tx.hrRequest.findFirst({ where: { employeeId: me.id, kind: 'TUKAR', status: 'MENUNGGU', payload: { path: ['swap', 'date'], equals: b.date } } });
      if (open) throw new DomainError('HR_SWAP_CONFLICT', 'Kamu sudah mengajukan tukar shift untuk tanggal itu.');
      const steps: ApprovalStep[] = [
        { role: 'REKAN', approverId: other.id, decision: null, at: null, note: null },
        { role: 'ATASAN', approverId: me.supervisorId, decision: null, at: null, note: null },
      ];
      const payload: SwapPayload = { swap: { date: b.date, withEmployeeId: other.id, myShiftId: mine, theirShiftId: theirs } };
      const row = await tx.hrRequest.create({
        data: { id: uuidv7(), companyId: actor.companyId, kind: 'TUKAR', employeeId: me.id, status: 'MENUNGGU', reason: b.reason || null, payload, steps: steps as unknown as Prisma.InputJsonValue, waitingRole: 'REKAN', waitingApproverId: other.id, dateFrom: day(b.date), dateTo: day(b.date) },
      });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'TUKAR', ...payload } });
      return toRequest(row);
    });
  }

  /** Cuti & izin from Absensi: rules of the type, balance (held as PENDING), supervisor → HR by rule. */
  async submitLeave(actor: Actor, b: LeaveRequestInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      const me = await this.me(actor, tx);
      await this.lock(tx, me.id);
      for (const m of new Set([b.from.slice(0, 7), b.to.slice(0, 7)])) await this.attendance.assertOpen(tx, actor.companyId, `${m}-01`);
      const { type, days } = await this.leave.check(tx, actor.companyId, me.id, b, { byHr: false });
      const steps = await this.steps(tx, actor.companyId, 'CUTI', me.supervisorId, days);
      const payload = { leave: { leaveTypeId: type.id, from: b.from, to: b.to, days, halfDay: b.halfDay ?? false, attachment: null } };
      const { row, first } = await this.create(tx, actor, { kind: 'CUTI', employeeId: me.id, steps, reason: b.reason || null, payload, from: b.from, to: b.to });
      if (first) await this.leave.hold(tx, actor, me.id, row.id, type, b.from, b.to, days, me.name);
      else await this.apply(tx, actor, toRequest(row));
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'CUTI', ...payload } });
      return toRequest(row);
    });
  }

  /** Pengajuan lembur (HRD-1 records and approves it; pay comes with payroll in HRD-2). */
  async submitOvertime(actor: Actor, b: OvertimeRequestInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      const me = await this.me(actor, tx);
      await this.lock(tx, me.id);
      const today = todayWib();
      if (b.date < addDays(today, -7) || b.date > addDays(today, 31)) throw new DomainError('HR_OVERTIME_INVALID', 'Tanggal lembur paling lama 7 hari ke belakang atau 31 hari ke depan.');
      await this.attendance.assertOpen(tx, actor.companyId, b.date);
      let minutes = hm(b.end) - hm(b.start);
      if (minutes <= 0) minutes += 1440;
      const rules = (await this.settings.get(actor.companyId)).overtime;
      if (minutes > rules.maxPerDay * 60) throw new DomainError('HR_OVERTIME_INVALID', `Lembur paling lama ${rules.maxPerDay} jam sehari.`);
      const open = await tx.hrRequest.findFirst({ where: { employeeId: me.id, kind: 'LEMBUR', status: { in: ['MENUNGGU', 'DISETUJUI'] }, dateFrom: day(b.date) } });
      if (open) throw new DomainError('HR_OVERTIME_CONFLICT', 'Sudah ada pengajuan lembur di tanggal itu.');
      const steps = await this.steps(tx, actor.companyId, 'LEMBUR', me.supervisorId);
      const payload = { overtime: { date: b.date, start: b.start, end: b.end, minutes } };
      const { row } = await this.create(tx, actor, { kind: 'LEMBUR', employeeId: me.id, steps, reason: b.reason, payload, from: b.date, to: b.date });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'LEMBUR', ...payload } });
      return toRequest(row);
    });
  }

  /**
   * Ubah data diri (HR-R03): phone & email in the clear; address and salary account are sealed in the
   * request until HR approves, and shown masked meanwhile.
   */
  async submitDataChange(actor: Actor, b: DataChangeInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      const me = await this.me(actor, tx);
      await this.lock(tx, me.id);
      const sensitive = b.field === 'Alamat' || b.field === 'Rekening gaji';
      const to = b.field === 'Rekening gaji' ? b.to.replace(/\D/g, '') : b.to;
      if (b.field === 'Rekening gaji' && !/^\d{6,20}$/.test(to)) throw new DomainError('HR_DATA_INVALID', 'Nomor rekening 6–20 angka.');
      if (b.field === 'Email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new DomainError('HR_DATA_INVALID', 'Alamat email belum benar.');
      if (b.field === 'Nomor HP' && !/^\+?\d[\d\s-]{7,18}$/.test(to)) throw new DomainError('HR_DATA_INVALID', 'Nomor HP belum benar.');
      const open = await tx.hrRequest.findFirst({ where: { employeeId: me.id, kind: 'DATA', status: 'MENUNGGU', payload: { path: ['data', 'field'], equals: b.field } } });
      if (open) throw new DomainError('HR_DATA_CONFLICT', `Perubahan ${b.field.toLowerCase()} masih menunggu HR.`);
      const shown = sensitive ? (b.field === 'Alamat' ? `${to.split(',').pop()?.trim() ?? ''} (disamarkan)` : maskTail(to)) : to;
      const payload = { data: { field: b.field, from: sensitive ? '(disamarkan)' : (b.from ?? ''), to: shown }, ...(sensitive ? { sealed: this.sensitive.sealValue(to) } : { plain: to }) };
      const steps = await this.steps(tx, actor.companyId, 'DATA', me.supervisorId);
      const today = todayWib();
      const { row, first } = await this.create(tx, actor, { kind: 'DATA', employeeId: me.id, steps, reason: null, payload, from: today, to: today });
      if (!first) await this.apply(tx, actor, toRequest(row), row.payload);
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'DATA', field: b.field } });
      return toRequest(row);
    });
  }

  /** HR records leave for someone (sick leave phoned in); approved at once, posted to the ledger. */
  async recordLeave(actor: Actor, b: RecordLeaveInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      await this.lock(tx, b.employeeId);
      for (const m of new Set([b.from.slice(0, 7), b.to.slice(0, 7)])) await this.attendance.assertOpen(tx, actor.companyId, `${m}-01`);
      const { type, days } = await this.leave.check(tx, actor.companyId, b.employeeId, b, { byHr: true });
      const at = new Date().toISOString();
      const steps: ApprovalStep[] = [{ role: 'HR', approverId: null, decision: 'SETUJU', at, note: `dicatat HR (${actor.fullName})` }];
      const payload = { leave: { leaveTypeId: type.id, from: b.from, to: b.to, days, halfDay: b.halfDay ?? false, attachment: null } };
      const row = await tx.hrRequest.create({
        data: { id: uuidv7(), companyId: actor.companyId, kind: 'CUTI', employeeId: b.employeeId, status: 'DISETUJUI', reason: b.reason || null, payload, steps: steps as unknown as Prisma.InputJsonValue, dateFrom: day(b.from), dateTo: day(b.to), closedAt: new Date() },
      });
      await this.leave.post(tx, actor, b.employeeId, row.id, type, b.from, b.to, days, `${type.name} ${b.from} – ${b.to} (dicatat HR)`);
      await this.syncLeaveStatus(tx, b.employeeId);
      await this.leaveEvents(tx, actor, { id: row.id, employeeId: b.employeeId, days, from: b.from, to: b.to });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'CUTI', recordedByHr: true, ...payload } });
      return (await this.named([row]))[0]!;
    });
  }

  /** Reminder to the supervisor of a request waiting at their step (recorded; delivery follows notifications). */
  async remind(actor: Actor, id: string): Promise<void> {
    const q = await this.prisma.hrRequest.findFirst({ where: { id, companyId: actor.companyId } });
    if (!q) throw new DomainError('HR_REQUEST_NOT_FOUND', 'Pengajuan tidak ditemukan.');
    if (q.status !== 'MENUNGGU' || q.waitingRole !== 'ATASAN') throw new DomainError('HR_REQUEST_CONFLICT', 'Pengajuan ini tidak sedang menunggu atasan.');
    await this.prisma.tx((tx) => this.audit.record(tx, actor, { action: 'REMIND', entity: 'hr.request', entityId: id, after: { approverId: q.waitingApproverId } }));
  }

  /**
   * One decision on the open step. Colleague and supervisor steps belong to that person's account;
   * the HR step — or a supervisor step with nobody assigned — needs hr.request.decide.
   */
  async decide(actor: Actor, id: string, input: DecisionInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "hr"."requests" WHERE id = ${id}::uuid FOR UPDATE`;
      const q = await tx.hrRequest.findFirst({ where: { id, companyId: actor.companyId } });
      if (!q) throw new DomainError('HR_REQUEST_NOT_FOUND', 'Pengajuan tidak ditemukan.');
      if (q.status !== 'MENUNGGU') throw new DomainError('HR_REQUEST_CONFLICT', 'Pengajuan ini sudah selesai.');
      const steps = q.steps as unknown as ApprovalStep[];
      const step = waiting(steps)!;
      const self = await tx.hrEmployee.findFirst({ where: { companyId: actor.companyId, userId: actor.userId }, select: { id: true } });
      if (self?.id === q.employeeId) throw new DomainError('HR_REQUEST_FORBIDDEN', 'Pengajuanmu sendiri tidak bisa kamu putuskan.');
      const asHr = actor.permissions.has(P.hr.decide);
      const allowed = step.approverId ? self?.id === step.approverId : step.role !== 'REKAN' && asHr;
      if (!allowed) throw new DomainError('HR_REQUEST_FORBIDDEN', 'Bukan giliranmu memutuskan pengajuan ini.');

      Object.assign(step, { decision: input.decision, at: new Date().toISOString(), note: input.note || null });
      const next = input.decision === 'SETUJU' ? waiting(steps) : null;
      const status: HrRequestStatus = input.decision === 'TOLAK' ? 'DITOLAK' : next ? 'MENUNGGU' : 'DISETUJUI';
      if (status === 'DISETUJUI') await this.apply(tx, actor, toRequest({ ...q, steps: steps as unknown as Prisma.JsonValue }), q.payload);
      if (status === 'DITOLAK') await this.leave.release(tx, id);
      if (status !== 'MENUNGGU') await this.payrollDecided(tx, actor, q, status, step.note);
      const row = await tx.hrRequest.update({
        where: { id },
        data: { steps: steps as unknown as Prisma.InputJsonValue, status, waitingRole: next?.role ?? null, waitingApproverId: next?.approverId ?? null, closedAt: status === 'MENUNGGU' ? null : new Date() },
      });
      await this.audit.record(tx, actor, { action: input.decision === 'SETUJU' ? 'APPROVE' : 'REJECT', entity: 'hr.request', entityId: id, after: { step: step.role, status, note: step.note } });
      return toRequest(row);
    });
  }

  async cancel(actor: Actor, id: string): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      const me = await this.me(actor, tx);
      const q = await tx.hrRequest.findFirst({ where: { id, employeeId: me.id } });
      if (!q) throw new DomainError('HR_REQUEST_NOT_FOUND', 'Pengajuan tidak ditemukan.');
      if (q.status !== 'MENUNGGU') throw new DomainError('HR_REQUEST_CONFLICT', 'Pengajuan ini sudah selesai.');
      const row = await tx.hrRequest.update({ where: { id }, data: { status: 'DIBATALKAN', waitingRole: null, waitingApproverId: null, closedAt: new Date() } });
      await this.leave.release(tx, id);
      await this.payrollDecided(tx, actor, q, 'DIBATALKAN', null);
      await this.audit.record(tx, actor, { action: 'CANCEL', entity: 'hr.request', entityId: id });
      return toRequest(row);
    });
  }

  /**
   * What an approved request changes: leave → ledger USE + profile status; correction → a KOREKSI tap;
   * data change → the employee record; swap → the two published shifts trade places; overtime → nothing
   * yet (payroll reads approved overtime in HRD-2).
   */
  private async apply(tx: Tx, actor: Actor, q: HrRequestDto, payload?: Prisma.JsonValue): Promise<void> {
    if (q.loan || q.deferral) return; // Penggajian acts on hr.PayrollRequestDecided
    if (q.leave) {
      const l = q.leave;
      const t = await this.leave.type(tx, actor.companyId, l.leaveTypeId);
      await this.leave.post(tx, actor, q.employeeId, q.id, t, l.from, l.to, l.days);
      await this.syncLeaveStatus(tx, q.employeeId);
      await this.leaveEvents(tx, actor, { id: q.id, employeeId: q.employeeId, days: l.days, from: l.from, to: l.to });
      return;
    }
    if (q.data) {
      const raw = (payload ?? {}) as { sealed?: string; plain?: string };
      if (q.data.field === 'Nomor HP') await tx.hrEmployee.update({ where: { id: q.employeeId }, data: { phone: raw.plain!, updatedAt: new Date() } });
      else if (q.data.field === 'Email') await tx.hrEmployee.update({ where: { id: q.employeeId }, data: { email: raw.plain!, updatedAt: new Date() } });
      else await this.sensitive.updateField(tx, q.employeeId, q.data.field === 'Alamat' ? 'address' : 'bankAccount', this.sensitive.openValue(raw.sealed!));
      return;
    }
    if (q.overtime) return;
    if (q.correction) {
      const c = q.correction;
      await this.attendance.addCorrection(tx, actor, q.employeeId, c.date, c.kind, c.time, `Koreksi disetujui: ${c.why}`.slice(0, 200));
      return;
    }
    if (!q.swap) return;
    const { date, withEmployeeId, myShiftId, theirShiftId } = q.swap;
    const cells = await tx.hrScheduleEntry.findMany({ where: { employeeId: { in: [q.employeeId, withEmployeeId] }, date: day(date) } });
    const now = (id: string) => cells.find((c) => c.employeeId === id)?.shiftId ?? null;
    if (now(q.employeeId) !== myShiftId || now(withEmployeeId) !== theirShiftId) throw new DomainError('HR_SWAP_CONFLICT', 'Jadwal sudah berubah sejak diajukan — minta rekan mengajukan ulang.');
    for (const [employeeId, shiftId] of [
      [q.employeeId, theirShiftId],
      [withEmployeeId, myShiftId],
    ] as const) {
      const row = cells.find((c) => c.employeeId === employeeId);
      // An HR draft that already says the same thing stops being a change.
      const clearDraft = !!row?.draft && row.draftShiftId === shiftId;
      if (row) await tx.hrScheduleEntry.update({ where: { employeeId_date: { employeeId, date: day(date) } }, data: { shiftId, updatedBy: actor.userId, updatedAt: new Date(), ...(clearDraft ? { draft: false, draftShiftId: null } : {}) } });
      else await tx.hrScheduleEntry.create({ data: { employeeId, date: day(date), companyId: actor.companyId, shiftId, updatedBy: actor.userId } });
    }
  }
}
