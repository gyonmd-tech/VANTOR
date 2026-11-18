import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import { P, type ApprovalStep, type DecisionInput, type HrRequestDto, type HrRequestKind, type HrRequestStatus, type SwapRequestInput } from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { todayWib } from './org.service.js';
import { day } from './schedule.service.js';

type ReqRow = { id: string; kind: string; employeeId: string; status: string; reason: string | null; payload: Prisma.JsonValue; steps: Prisma.JsonValue; createdAt: Date };
type SwapPayload = { swap: NonNullable<HrRequestDto['swap']> };

export const toRequest = (r: ReqRow): HrRequestDto => ({
  id: r.id,
  kind: r.kind as HrRequestKind,
  employeeId: r.employeeId,
  createdAt: r.createdAt.toISOString(),
  status: r.status as HrRequestStatus,
  steps: r.steps as unknown as ApprovalStep[],
  reason: r.reason,
  ...(r.payload as object),
});

const waiting = (steps: ApprovalStep[]) => steps.find((s) => s.decision === null) ?? null;

/**
 * Absensi requests and their approval chain (H6–H8). B4 serves "tukar shift" (colleague, then
 * supervisor); leave, overtime, corrections and data changes join the same table in B5–B6.
 */
@Injectable()
export class HrRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The employee record behind the signed-in account (Absensi works on "me"). */
  async me(actor: Actor, tx: Tx | PrismaService = this.prisma) {
    const e = await tx.hrEmployee.findFirst({ where: { companyId: actor.companyId, userId: actor.userId, active: true } });
    if (!e) throw new DomainError('HR_SELF_NOT_LINKED_FORBIDDEN', 'Akunmu belum tersambung ke data karyawan. Hubungi HR.');
    return e;
  }

  async mine(actor: Actor): Promise<HrRequestDto[]> {
    const me = await this.me(actor);
    return (await this.prisma.hrRequest.findMany({ where: { employeeId: me.id }, orderBy: { createdAt: 'desc' }, take: 100 })).map(toRequest);
  }

  /** Requests whose open step is mine (as colleague or supervisor). */
  async waitingForMe(actor: Actor): Promise<HrRequestDto[]> {
    const me = await this.me(actor);
    return (await this.prisma.hrRequest.findMany({ where: { companyId: actor.companyId, status: 'MENUNGGU', waitingApproverId: me.id }, orderBy: { createdAt: 'asc' }, take: 200 })).map(toRequest);
  }

  async list(actor: Actor, f: { status?: HrRequestStatus; kind?: HrRequestKind }): Promise<HrRequestDto[]> {
    return (await this.prisma.hrRequest.findMany({ where: { companyId: actor.companyId, status: f.status, kind: f.kind }, orderBy: { createdAt: 'desc' }, take: 500 })).map(toRequest);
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
