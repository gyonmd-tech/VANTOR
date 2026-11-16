import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7, clock } from '@vantor/domain-kit';
import {
  APPROVAL_DOC_TYPES,
  P,
  type ApprovalDocType,
  type ApprovalListQuery,
  type ApprovalRequestDto,
  type ApprovalRuleDto,
  type ApprovalRuleInputDto,
  type DecideApprovalDto,
  type Paginated,
  type TestApprovalDto,
} from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { NumberingFacade } from '../../numbering/public/numbering.facade.js';
import { cannotDecideReason, decide, type RequestState } from '../domain/approval.js';
import { ApprovalFacade } from '../public/approval.facade.js';
import { ApprovalEvents, type ApprovalEventPayload } from '../public/events.js';

const requestInclude = {
  steps: { orderBy: { level: 'asc' }, include: { approverRole: { select: { code: true, name: true } } } },
} satisfies Prisma.ApprovalRequestInclude;
type RequestRow = Prisma.ApprovalRequestGetPayload<{ include: typeof requestInclude }>;

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly facade: ApprovalFacade,
    private readonly numbering: NumberingFacade,
  ) {}

  // ─── Inbox ────────────────────────────────────────────────────────────

  /** "Waiting for me": pending, my role on the active step, my branch, not my own request. */
  private mineWhere(actor: Actor): Prisma.ApprovalRequestWhereInput {
    return {
      companyId: actor.companyId,
      status: 'PENDING',
      requesterId: { not: actor.userId },
      OR: [{ branchId: null }, { branchId: { in: actor.branchIds } }],
      steps: { some: { status: 'PENDING', approverRoleId: { in: actor.roleIds } } },
    };
  }

  async list(actor: Actor, q: ApprovalListQuery): Promise<Paginated<ApprovalRequestDto>> {
    let where: Prisma.ApprovalRequestWhereInput;
    if (q.box === 'mine') where = this.mineWhere(actor);
    else if (q.box === 'requested') where = { companyId: actor.companyId, requesterId: actor.userId };
    else {
      if (!actor.permissions.has(P.approvalRule.manage)) {
        throw new DomainError('AUTH_PERMISSION_FORBIDDEN', 'Hanya pengelola aturan approval yang bisa melihat semua permintaan.');
      }
      where = { companyId: actor.companyId };
    }
    if (q.status && q.box !== 'mine') where = { ...where, status: q.status };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.approvalRequest.findMany({
        where,
        include: requestInclude,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.approvalRequest.count({ where }),
    ]);
    return { data: await this.toDtos(actor, rows), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  countMine(actor: Actor): Promise<number> {
    return this.prisma.approvalRequest.count({ where: this.mineWhere(actor) });
  }

  async get(actor: Actor, id: string): Promise<ApprovalRequestDto> {
    const row = await this.prisma.approvalRequest.findFirst({ where: { id, companyId: actor.companyId }, include: requestInclude });
    if (!row) throw new DomainError('CORE_APPROVAL_NOT_FOUND', 'Permintaan approval tidak ditemukan.');
    const dto = (await this.toDtos(actor, [row]))[0]!;
    const involved =
      row.requesterId === actor.userId ||
      dto.canDecide ||
      row.steps.some((s) => s.decidedBy === actor.userId) ||
      actor.permissions.has(P.approvalRule.manage);
    if (!involved) throw new DomainError('CORE_APPROVAL_NOT_FOUND', 'Permintaan approval tidak ditemukan.');
    return dto;
  }

  decide(actor: Actor, id: string, dto: DecideApprovalDto): Promise<ApprovalRequestDto> {
    return this.prisma.tx(async (tx) => {
      // Lock the request so two approvers clicking at once cannot both decide the same step.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM core.approval_requests WHERE id = ${id}::uuid AND company_id = ${actor.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new DomainError('CORE_APPROVAL_NOT_FOUND', 'Permintaan approval tidak ditemukan.');
      const row = await tx.approvalRequest.findUniqueOrThrow({ where: { id }, include: requestInclude });

      const result = decide(toState(row), actor, dto.decision);
      const now = clock.now();
      const decided = row.steps.find((s) => s.level === result.decidedLevel)!;
      await tx.approvalStep.update({
        where: { id: decided.id },
        data: { status: dto.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', decidedBy: actor.userId, decidedAt: now, note: dto.note ?? null },
      });
      for (const s of result.steps) {
        const original = row.steps.find((o) => o.level === s.level)!;
        if (s.level !== result.decidedLevel && s.status !== original.status) {
          await tx.approvalStep.update({ where: { id: original.id }, data: { status: s.status } });
        }
      }
      await tx.approvalRequest.update({
        where: { id },
        data: { status: result.status, currentLevel: result.currentLevel, decidedAt: result.final ? now : null },
      });

      if (result.final) {
        await this.outbox.add(
          tx,
          makeEvent<ApprovalEventPayload>(actor, {
            type: result.status === 'APPROVED' ? ApprovalEvents.Approved : ApprovalEvents.Rejected,
            branchId: row.branchId,
            aggregate: { type: 'ApprovalRequest', id, documentNo: row.docNo },
            summary: { docType: row.docType, amount: row.amount?.toFixed(2) ?? null },
            payload: { requestId: id, docType: row.docType, docId: row.docId, docNo: row.docNo, decidedBy: actor.userId, note: dto.note ?? null },
          }),
        );
      }
      await this.audit.record(tx, actor, {
        action: dto.decision,
        entity: 'core.approval_request',
        entityId: id,
        after: { level: result.decidedLevel, status: result.status, note: dto.note ?? null },
      });

      const fresh = await tx.approvalRequest.findUniqueOrThrow({ where: { id }, include: requestInclude });
      return (await this.toDtos(actor, [fresh], tx))[0]!;
    });
  }

  /** Requester withdraws their own pending request. */
  cancelOwn(actor: Actor, id: string) {
    return this.prisma.tx(async (tx) => {
      const row = await tx.approvalRequest.findFirst({ where: { id, companyId: actor.companyId } });
      if (!row) throw new DomainError('CORE_APPROVAL_NOT_FOUND', 'Permintaan approval tidak ditemukan.');
      if (row.requesterId !== actor.userId) throw new DomainError('CORE_APPROVAL_CANCEL_FORBIDDEN', 'Hanya pengaju yang bisa menarik permintaan.');
      if (!(await this.facade.cancel(tx, actor, row.docType, row.docId))) {
        throw new DomainError('CORE_APPROVAL_NOT_PENDING_CONFLICT', 'Permintaan sudah tidak menunggu.');
      }
      await this.audit.record(tx, actor, { action: 'CANCEL', entity: 'core.approval_request', entityId: id });
    });
  }

  /** Admin "uji aturan": a real TEST request so approvers can try the flow end to end. */
  submitTest(actor: Actor, dto: TestApprovalDto) {
    return this.prisma.tx(async (tx) => {
      if (dto.branchId && !actor.branchIds.includes(dto.branchId)) {
        throw new DomainError('CORE_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke cabang ini.');
      }
      const docId = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'TEST', branchId: dto.branchId, date: clock.now() });
      const r = await this.facade.submit(tx, actor, {
        docType: 'TEST',
        docId,
        docNo,
        amount: dto.amount,
        branchId: dto.branchId,
        summary: {
          title: dto.description,
          lines: [
            { label: 'Jenis', value: 'Uji aturan approval' },
            { label: 'Diajukan oleh', value: actor.fullName },
          ],
        },
      });
      await this.audit.record(tx, actor, { action: 'SUBMIT_TEST', entity: 'core.approval_request', entityId: r.requestId, after: { docNo, ...r } });
      return { ...r, docNo };
    });
  }

  // ─── Rules ────────────────────────────────────────────────────────────

  async listRules(actor: Actor): Promise<ApprovalRuleDto[]> {
    const rows = await this.prisma.approvalRule.findMany({
      where: { companyId: actor.companyId },
      include: { approverRole: { select: { id: true, code: true, name: true } } },
      orderBy: [{ docType: 'asc' }, { level: 'asc' }, { minAmount: 'asc' }],
    });
    const branches = await this.branchMap(this.prisma, actor, rows.map((r) => r.branchId));
    return rows.map((r) => ({
      id: r.id,
      docType: r.docType as ApprovalDocType,
      level: r.level,
      approverRole: r.approverRole,
      minAmount: r.minAmount?.toFixed(2) ?? null,
      branch: r.branchId ? (branches.get(r.branchId) ?? null) : null,
      isActive: r.isActive,
    }));
  }

  createRule(actor: Actor, dto: ApprovalRuleInputDto) {
    return this.prisma.tx(async (tx) => {
      await this.assertRuleRefs(tx, actor, dto);
      const row = await tx.approvalRule.create({ data: { id: uuidv7(), companyId: actor.companyId, ...toRuleData(dto) } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'core.approval_rule', entityId: row.id, after: dto });
      return { id: row.id };
    });
  }

  updateRule(actor: Actor, id: string, dto: ApprovalRuleInputDto) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.approvalRule.findFirst({ where: { id, companyId: actor.companyId } });
      if (!before) throw new DomainError('CORE_APPROVAL_RULE_NOT_FOUND', 'Aturan tidak ditemukan.');
      await this.assertRuleRefs(tx, actor, dto);
      await tx.approvalRule.update({ where: { id }, data: toRuleData(dto) });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.approval_rule', entityId: id, before, after: dto });
      return { id };
    });
  }

  deleteRule(actor: Actor, id: string) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.approvalRule.findFirst({ where: { id, companyId: actor.companyId } });
      if (!before) throw new DomainError('CORE_APPROVAL_RULE_NOT_FOUND', 'Aturan tidak ditemukan.');
      // Pending requests keep their already-planned steps, so deleting a rule is safe.
      await tx.approvalRule.delete({ where: { id } });
      await this.audit.record(tx, actor, { action: 'DELETE', entity: 'core.approval_rule', entityId: id, before });
    });
  }

  // ─── helpers ──────────────────────────────────────────────────────────

  private async assertRuleRefs(tx: Tx, actor: Actor, dto: ApprovalRuleInputDto) {
    if (!(await tx.role.count({ where: { id: dto.approverRoleId } }))) {
      throw new DomainError('CORE_ROLE_NOT_FOUND', 'Peran penyetuju tidak ditemukan.');
    }
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, companyId: actor.companyId } }))) {
      throw new DomainError('CORE_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    }
  }

  private async branchMap(db: Tx | PrismaService, actor: Actor, ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    const rows = list.length ? await db.branch.findMany({ where: { companyId: actor.companyId, id: { in: list } }, select: { id: true, code: true, name: true } }) : [];
    return new Map(rows.map((b) => [b.id, b]));
  }

  private async toDtos(actor: Actor, rows: RequestRow[], db: Tx | PrismaService = this.prisma): Promise<ApprovalRequestDto[]> {
    const userIds = [...new Set(rows.flatMap((r) => [r.requesterId, ...r.steps.map((s) => s.decidedBy).filter((x): x is string => !!x)]))];
    const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : [];
    const names = new Map(users.map((u) => [u.id, u.fullName]));
    const branches = await this.branchMap(db, actor, rows.map((r) => r.branchId));

    return rows.map((r) => ({
      id: r.id,
      docType: r.docType as ApprovalDocType,
      docTypeLabel: APPROVAL_DOC_TYPES[r.docType as ApprovalDocType] ?? r.docType,
      docId: r.docId,
      docNo: r.docNo,
      amount: r.amount?.toFixed(2) ?? null,
      branch: r.branchId ? (branches.get(r.branchId) ?? null) : null,
      requester: { id: r.requesterId, fullName: names.get(r.requesterId) ?? '—' },
      status: r.status as ApprovalRequestDto['status'],
      currentLevel: r.currentLevel,
      summary: r.summary as ApprovalRequestDto['summary'],
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      steps: r.steps.map((s) => ({
        level: s.level,
        approverRole: s.approverRole,
        status: s.status as ApprovalRequestDto['steps'][number]['status'],
        decidedBy: s.decidedBy ? (names.get(s.decidedBy) ?? '—') : null,
        decidedAt: s.decidedAt?.toISOString() ?? null,
        note: s.note,
      })),
      canDecide: actor.permissions.has(P.approval.decide) && cannotDecideReason(toState(r), actor) === null,
    }));
  }
}

function toState(r: RequestRow): RequestState {
  return {
    status: r.status as RequestState['status'],
    requesterId: r.requesterId,
    branchId: r.branchId,
    currentLevel: r.currentLevel,
    steps: r.steps.map((s) => ({ level: s.level, approverRoleId: s.approverRoleId, status: s.status as RequestState['steps'][number]['status'] })),
  };
}

function toRuleData(dto: ApprovalRuleInputDto) {
  return {
    docType: dto.docType,
    level: dto.level,
    approverRoleId: dto.approverRoleId,
    minAmount: dto.minAmount === null ? null : new Prisma.Decimal(dto.minAmount),
    branchId: dto.branchId,
    isActive: dto.isActive,
  };
}
