import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import { approvalSteps, P, type ApprovalStep, type CorrectionRequestInput, type DecisionInput, type HrRequestDto, type HrRequestKind, type HrRequestStatus, type SwapRequestInput } from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { todayWib } from './org.service.js';
import { addDays, day } from './schedule.service.js';
import { HrAttendanceService } from './attendance.service.js';
import { HrSettingsService } from './settings.service.js';
import { selfEmployee, toRequest, type ReqRow } from './self.js';

export { toRequest } from './self.js';
type SwapPayload = { swap: NonNullable<HrRequestDto['swap']> };
const waiting = (steps: ApprovalStep[]) => steps.find((s) => s.decision === null) ?? null;

/**
 * Absensi requests and their approval chain (H6–H8): "tukar shift" (B4: colleague, then supervisor)
 * and "koreksi absen" (B5: supervisor, HR when the rule asks); leave, overtime and data changes join in B6.
 */
@Injectable()
export class HrRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly attendance: HrAttendanceService,
    private readonly settings: HrSettingsService,
  ) {}

  me(actor: Actor, tx: Tx | PrismaService = this.prisma) {
    return selfEmployee(tx, actor);
  }

  /** Rows with who asked (name, job), for lists. */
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
        data: { id: uuidv7(), companyId: actor.companyId, kind: 'KOREKSI', employeeId: me.id, status: first ? 'MENUNGGU' : 'DISETUJUI', reason: b.why, payload, steps: steps as unknown as Prisma.InputJsonValue, waitingRole: first?.role ?? null, waitingApproverId: first?.approverId ?? null, closedAt: first ? null : new Date() },
      });
      if (!first) await this.apply(tx, actor, toRequest(row));
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'KOREKSI', ...payload } });
      return toRequest(row);
    });
  }

  async submitSwap(actor: Actor, b: SwapRequestInput): Promise<HrRequestDto> {
    return this.prisma.tx(async (tx) => {
      const me = await this.me(actor, tx);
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
        data: { id: uuidv7(), companyId: actor.companyId, kind: 'TUKAR', employeeId: me.id, status: 'MENUNGGU', reason: b.reason || null, payload, steps: steps as unknown as Prisma.InputJsonValue, waitingRole: 'REKAN', waitingApproverId: other.id },
      });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.request', entityId: row.id, after: { kind: 'TUKAR', ...payload } });
      return toRequest(row);
    });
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
      if (status === 'DISETUJUI') await this.apply(tx, actor, toRequest({ ...q, steps: steps as unknown as Prisma.JsonValue }));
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
      await this.audit.record(tx, actor, { action: 'CANCEL', entity: 'hr.request', entityId: id });
      return toRequest(row);
    });
  }

  /** What an approved request changes. Tukar shift: the two published shifts trade places. */
  private async apply(tx: Tx, actor: Actor, q: HrRequestDto): Promise<void> {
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
