import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7, clock } from '@vantor/domain-kit';
import { Prisma } from '../../../../generated/prisma/client.js';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { planSteps, type Rule } from '../domain/approval.js';
import { ApprovalEvents, type ApprovalEventPayload } from './events.js';

export type SubmitApprovalInput = {
  docType: string;
  docId: string;
  docNo: string;
  amount: string | null;
  branchId: string | null;
  summary: { title: string; lines?: { label: string; value: string }[] };
};

export type SubmitApprovalResult = { requestId: string; status: 'PENDING' | 'AUTO_APPROVED'; levels: number };

/**
 * Called by document-owning modules INSIDE their own transaction (ADR-010):
 * `const r = await approvals.submit(tx, actor, {...}); if (r.status === 'AUTO_APPROVED') ...`.
 * The final decision arrives later as an outbox event (ApprovalEvents.Approved / Rejected).
 */
@Injectable()
export class ApprovalFacade {
  constructor(private readonly outbox: OutboxService) {}

  async submit(tx: Tx, actor: Actor, input: SubmitApprovalInput): Promise<SubmitApprovalResult> {
    const open = await tx.approvalRequest.count({
      where: { companyId: actor.companyId, docType: input.docType, docId: input.docId, status: 'PENDING' },
    });
    if (open > 0) throw new DomainError('CORE_APPROVAL_ALREADY_PENDING_CONFLICT', 'Dokumen ini sudah menunggu approval.');

    const rules = await tx.approvalRule.findMany({ where: { companyId: actor.companyId, docType: input.docType, isActive: true } });
    const plan = planSteps(rules.map(toRule), input);
    const id = uuidv7();
    const status = plan.length === 0 ? 'AUTO_APPROVED' : 'PENDING';

    await tx.approvalRequest.create({
      data: {
        id,
        companyId: actor.companyId,
        docType: input.docType,
        docId: input.docId,
        docNo: input.docNo,
        amount: input.amount === null ? null : new Prisma.Decimal(input.amount),
        branchId: input.branchId,
        requesterId: actor.userId,
        status,
        currentLevel: plan[0]?.level ?? null,
        summary: input.summary as Prisma.InputJsonValue,
        decidedAt: status === 'AUTO_APPROVED' ? clock.now() : null,
        steps: {
          create: plan.map((s, i) => ({
            id: uuidv7(),
            level: s.level,
            approverRoleId: s.approverRoleId,
            status: i === 0 ? 'PENDING' : 'WAITING',
          })),
        },
      },
    });

    if (status === 'PENDING') {
      await this.outbox.add(
        tx,
        makeEvent<ApprovalEventPayload>(actor, {
          type: ApprovalEvents.Requested,
          branchId: input.branchId,
          aggregate: { type: 'ApprovalRequest', id, documentNo: input.docNo },
          summary: { docType: input.docType, amount: input.amount, levels: plan.length },
          payload: { requestId: id, docType: input.docType, docId: input.docId, docNo: input.docNo },
        }),
      );
    }
    return { requestId: id, status, levels: plan.length };
  }

  /** The owning module withdraws a pending request (e.g. its document was cancelled). */
  /** Decisions made by a user since a date: count and average hours from request to decision. */
  async decisionStats(db: Tx | PrismaService, companyId: string, userId: string, since: Date): Promise<{ count: number; avgHours: number | null }> {
    const rows = await db.$queryRaw<{ n: bigint; avg_h: number | null }[]>`
      SELECT COUNT(*) AS n, AVG(EXTRACT(EPOCH FROM (s.decided_at - r.created_at)) / 3600)::float8 AS avg_h
      FROM core.approval_steps s JOIN core.approval_requests r ON r.id = s.request_id
      WHERE r.company_id = ${companyId}::uuid AND s.decided_by = ${userId}::uuid AND s.decided_at >= ${since}`;
    return { count: Number(rows[0]?.n ?? 0), avgHours: rows[0]?.avg_h ?? null };
  }

  async cancel(tx: Tx, actor: Actor, docType: string, docId: string): Promise<boolean> {
    const open = await tx.approvalRequest.findMany({ where: { companyId: actor.companyId, docType, docId, status: 'PENDING' }, select: { id: true, docNo: true, branchId: true } });
    if (!open.length) return false;
    await tx.approvalRequest.updateMany({ where: { id: { in: open.map((r) => r.id) } }, data: { status: 'CANCELLED', currentLevel: null, decidedAt: clock.now() } });
    // The owning module learns about it, also when the requester withdrew from the shared inbox (TD-76).
    for (const r of open) {
      await this.outbox.add(
        tx,
        makeEvent<ApprovalEventPayload>(actor, {
          type: ApprovalEvents.Cancelled,
          branchId: r.branchId,
          aggregate: { type: 'ApprovalRequest', id: r.id, documentNo: r.docNo },
          summary: { docType },
          payload: { requestId: r.id, docType, docId, docNo: r.docNo, decidedBy: actor.userId },
        }),
      );
    }
    return true;
  }

  /** Approval levels that would apply to a document but whose approver role has no active user (TD-75). */
  async unstaffedLevels(db: Tx | PrismaService, companyId: string, docType: string, amount: string | null, branchId: string | null): Promise<{ level: number; roleName: string }[]> {
    const rules = await db.approvalRule.findMany({ where: { companyId, docType, isActive: true } });
    const plan = planSteps(rules.map(toRule), { docType, amount, branchId });
    const out: { level: number; roleName: string }[] = [];
    for (const s of plan) {
      const users = await db.userRole.count({ where: { roleId: s.approverRoleId, user: { companyId, isActive: true } } });
      if (!users) out.push({ level: s.level, roleName: (await db.role.findUnique({ where: { id: s.approverRoleId }, select: { name: true } }))?.name ?? '?' });
    }
    return out;
  }
}

export function toRule(r: {
  id: string;
  docType: string;
  level: number;
  approverRoleId: string;
  minAmount: Prisma.Decimal | null;
  branchId: string | null;
  isActive: boolean;
}): Rule {
  return { ...r, minAmount: r.minAmount === null ? null : r.minAmount.toFixed(2) };
}
