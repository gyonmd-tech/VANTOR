import { Injectable } from '@nestjs/common';
import { clock, DomainError, uuidv7 } from '@vantor/domain-kit';
import type { Paginated, ReorderProposalBatch, ReorderProposalDto, ReorderProposalStatus } from '@vantor/contracts';
import type { Actor } from '../../../platform/auth/actor.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { InventoryScope, toProductBrief, toWarehouseBrief } from './support.js';

const TTL_MS = 14 * 86_400_000;

/**
 * Forecast-based min/max proposals (ADR-031, spec D8, DP-R04): the forecast service account sends
 * them, a person decides. A new proposal replaces the pending one for the same product & location;
 * proposals expire after 14 days; approving changes the active min/max with an audit trail.
 */
@Injectable()
export class ProposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: InventoryScope,
  ) {}

  private async expire(companyId: string): Promise<void> {
    await this.prisma.reorderProposal.updateMany({ where: { companyId, status: 'PENDING', expiresAt: { lt: clock.now() } }, data: { status: 'EXPIRED' } });
  }

  async propose(actor: Actor, dto: ReorderProposalBatch): Promise<{ created: number; superseded: number }> {
    return this.prisma.tx(
      async (tx) => {
        const accessible = await this.scope.accessible(tx, actor);
        const products = await this.scope.products.byIds(tx, actor.companyId, [...new Set(dto.proposals.map((p) => p.productId))]);
        const rules = await tx.reorderRule.findMany({ where: { companyId: actor.companyId, productId: { in: [...products.keys()] } } });
        const ruleOf = new Map(rules.map((r) => [`${r.productId}|${r.warehouseId}`, r]));
        let superseded = 0;
        const now = clock.now();
        const rows = [];
        for (const p of dto.proposals) {
          if (!accessible.has(p.warehouseId)) throw new DomainError('INV_WAREHOUSE_FORBIDDEN', 'Gudang di luar akses akun forecast');
          if (!products.has(p.productId)) throw new DomainError('INV_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
          if (Number(p.proposedMax) < Number(p.proposedMin)) throw new DomainError('INV_PROPOSAL_INVALID', 'Max usulan lebih kecil dari min');
          const r = ruleOf.get(`${p.productId}|${p.warehouseId}`);
          rows.push({
            id: uuidv7(),
            companyId: actor.companyId,
            runId: dto.runId,
            productId: p.productId,
            warehouseId: p.warehouseId,
            currentMin: r?.minQty ?? null,
            currentMax: r?.maxQty ?? null,
            proposedMin: p.proposedMin,
            proposedMax: p.proposedMax,
            dailyForecast: p.dailyForecast,
            leadTimeDays: p.leadTimeDays,
            abc: p.abc,
            xyz: p.xyz,
            reason: p.reason,
            createdAt: now,
            expiresAt: new Date(now.getTime() + TTL_MS),
            createdBy: actor.userId,
          });
        }
        for (const r of rows) {
          const n = await tx.reorderProposal.updateMany({ where: { companyId: actor.companyId, productId: r.productId, warehouseId: r.warehouseId, status: 'PENDING' }, data: { status: 'SUPERSEDED' } });
          superseded += n.count;
        }
        await tx.reorderProposal.createMany({ data: rows });
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'inventory.reorder_proposal', entityId: dto.runId, after: { run: dto.runId, proposals: rows.length, superseded } });
        return { created: rows.length, superseded };
      },
      { timeoutMs: 60_000 },
    );
  }

  async list(actor: Actor, q: { status: ReorderProposalStatus; warehouseId?: string; page: number; pageSize: number }): Promise<Paginated<ReorderProposalDto>> {
    await this.expire(actor.companyId);
    const accessible = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const where = { companyId: actor.companyId, status: q.status, warehouseId: { in: [...accessible.keys()] } };
    const [total, rows] = await Promise.all([
      this.prisma.reorderProposal.count({ where }),
      this.prisma.reorderProposal.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, [...new Set(rows.map((r) => r.productId))]);
    // Biggest changes first within the page: what most needs a person's eye.
    const change = (r: (typeof rows)[number]) => Math.abs(Number(r.proposedMin) - Number(r.currentMin ?? 0)) / Math.max(1, Number(r.currentMin ?? 1));
    return {
      data: rows
        .sort((a, b) => change(b) - change(a))
        .map((r) => ({
          id: r.id,
          product: toProductBrief(products.get(r.productId), r.productId),
          warehouse: toWarehouseBrief(accessible.get(r.warehouseId)!),
          currentMin: r.currentMin?.toString() ?? null,
          currentMax: r.currentMax?.toString() ?? null,
          proposedMin: r.proposedMin.toString(),
          proposedMax: r.proposedMax.toString(),
          dailyForecast: r.dailyForecast.toString(),
          leadTimeDays: r.leadTimeDays,
          abc: r.abc,
          xyz: r.xyz,
          reason: r.reason,
          status: r.status as ReorderProposalStatus,
          createdAt: r.createdAt.toISOString(),
          expiresAt: r.expiresAt.toISOString(),
          decidedAt: r.decidedAt?.toISOString() ?? null,
        })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  async decide(actor: Actor, dto: { ids: string[]; decision: 'APPROVE' | 'REJECT' }): Promise<{ approved: number; rejected: number; skipped: number }> {
    await this.expire(actor.companyId);
    return this.prisma.tx(
      async (tx) => {
        const accessible = await this.scope.accessible(tx, actor);
        const rows = await tx.reorderProposal.findMany({ where: { companyId: actor.companyId, id: { in: dto.ids } } });
        let approved = 0;
        let rejected = 0;
        let skipped = dto.ids.length - rows.length;
        const now = clock.now();
        for (const r of rows) {
          // Already decided, replaced or expired; or a location outside the person's branches.
          if (r.status !== 'PENDING' || !accessible.has(r.warehouseId)) {
            skipped++;
            continue;
          }
          if (dto.decision === 'REJECT') {
            await tx.reorderProposal.update({ where: { id: r.id }, data: { status: 'REJECTED', decidedBy: actor.userId, decidedAt: now } });
            rejected++;
            continue;
          }
          const where = { productId_warehouseId: { productId: r.productId, warehouseId: r.warehouseId } };
          const before = await tx.reorderRule.findUnique({ where });
          const rule = await tx.reorderRule.upsert({
            where,
            create: { id: uuidv7(), companyId: actor.companyId, productId: r.productId, warehouseId: r.warehouseId, minQty: r.proposedMin, maxQty: r.proposedMax },
            update: { minQty: r.proposedMin, maxQty: r.proposedMax },
          });
          await tx.reorderProposal.update({ where: { id: r.id }, data: { status: 'APPROVED', decidedBy: actor.userId, decidedAt: now } });
          await this.audit.record(tx, actor, {
            action: before ? 'UPDATE' : 'CREATE',
            entity: 'inventory.reorder_rule',
            entityId: rule.id,
            before: before ? { min: before.minQty.toString(), max: before.maxQty.toString() } : undefined,
            after: { min: r.proposedMin.toString(), max: r.proposedMax.toString(), source: 'forecast', proposal: r.id },
          });
          approved++;
        }
        return { approved, rejected, skipped };
      },
      { timeoutMs: 60_000 },
    );
  }
}
