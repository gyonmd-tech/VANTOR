import { Injectable } from '@nestjs/common';
import { DomainError, clock } from '@vantor/domain-kit';
import type { Paginated, SyncIssueDto, SyncIssueKind } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { PosScope } from './support.js';

/** "Perlu dicek" (POS-R18): what the store head looks at after offline events were accepted. */
@Injectable()
export class PosIssuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: PosScope,
  ) {}

  async list(actor: Actor, q: { branchId?: string; status?: 'OPEN' | 'RESOLVED'; page: number; pageSize: number }): Promise<Paginated<SyncIssueDto>> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const where = { companyId: actor.companyId, branchId: { in: branches }, ...(q.status ? { status: q.status } : {}) };
    const total = await this.prisma.posSyncIssue.count({ where });
    const rows = await this.prisma.posSyncIssue.findMany({ where, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const terminals = new Map((await this.prisma.posTerminal.findMany({ where: { id: { in: rows.map((r) => r.terminalId) } }, select: { id: true, code: true } })).map((t) => [t.id, t]));
    const contacts = await this.scope.org.branchContacts(this.prisma, actor.companyId, [...new Set(rows.map((r) => r.branchId))]);
    const names = await this.scope.names(this.prisma, actor.companyId, [...rows.map((r) => r.cashierId), ...rows.map((r) => r.resolvedBy)]);
    // Offline receipts are stored under their own ids; issues point at the register's clientId.
    const sales = new Map((await this.prisma.posSale.findMany({ where: { clientId: { in: rows.map((r) => r.entityId).filter((x): x is string => !!x) } }, select: { id: true, clientId: true } })).map((s) => [s.clientId, s.id]));
    const data = rows.map((r): SyncIssueDto => {
      const b = contacts.get(r.branchId);
      return {
        id: r.id,
        kind: r.kind as SyncIssueKind,
        terminal: { id: r.terminalId, code: terminals.get(r.terminalId)?.code ?? '?' },
        branch: { id: r.branchId, code: b?.code ?? '?', name: b?.name ?? '?' },
        cashier: r.cashierId ? names.get(r.cashierId) ?? null : null,
        docNo: r.docNo,
        entityType: r.entityType,
        entityId: r.entityType === 'SALE' && r.entityId ? sales.get(r.entityId) ?? null : r.entityId,
        terminalValue: r.terminalValue,
        serverValue: r.serverValue,
        detail: (r.detail as Record<string, unknown> | null) ?? null,
        status: r.status as 'OPEN' | 'RESOLVED',
        note: r.note,
        resolvedBy: r.resolvedBy ? names.get(r.resolvedBy) ?? null : null,
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      };
    });
    return { data, meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async resolve(actor: Actor, id: string, note: string): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const r = await tx.posSyncIssue.findFirst({ where: { id, companyId: actor.companyId } });
      if (!r || !canAccessBranch(actor, r.branchId)) throw new DomainError('POS_ISSUE_NOT_FOUND', 'Catatan tidak ditemukan');
      if (r.status !== 'OPEN') throw new DomainError('POS_ISSUE_STATE_CONFLICT', 'Sudah diselesaikan');
      await tx.posSyncIssue.update({ where: { id }, data: { status: 'RESOLVED', note, resolvedBy: actor.userId, resolvedAt: clock.now() } });
      await this.audit.record(tx, actor, { action: 'RESOLVE_SYNC_ISSUE', entity: 'pos.sync_issue', entityId: id, after: { kind: r.kind, docNo: r.docNo, note } });
    });
  }
}
