import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import {
  ADJUSTMENT_REASONS,
  P,
  type AdjustmentDto,
  type AdjustmentReason,
  type AdjustmentStatus,
  type AdjustmentSummaryDto,
  type CreateAdjustmentDto,
  type DocListQuery,
  type Paginated,
} from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { assertAdjustmentPending } from '../domain/documents.js';
import { NIL_BATCH, stockValue, warehouseKind } from '../domain/stock.js';
import { StockEngine } from './stock-engine.js';
import { InventoryScope, toProductBrief, toWarehouseBrief } from './support.js';

export type InternalAdjustment = {
  warehouseId: string;
  reason: AdjustmentReason;
  sourceType: 'MANUAL' | 'COUNT' | 'TRANSFER';
  sourceId: string | null;
  notes: string | null;
  lines: { productId: string; locationId: string; batchId: string; qtyBase: string }[];
};

/**
 * Stock adjustments: the single correction path (ADR-014). Created manually or by a count / transfer
 * variance, approved through docType 'ADJ' (INV-R07), posted by the approval event handler
 * (or immediately when auto-approved).
 */
@Injectable()
export class AdjustmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly engine: StockEngine,
    private readonly scope: InventoryScope,
  ) {}

  create(actor: Actor, dto: CreateAdjustmentDto): Promise<AdjustmentDto> {
    return this.prisma.tx(async (tx) => {
      const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
      const products = await this.scope.products.stockInfo(tx, actor.companyId, dto.lines.map((l) => l.productId));
      const locations = await this.scope.org.locations(tx, actor.companyId, dto.lines.map((l) => l.locationId));
      const lines: InternalAdjustment['lines'] = [];
      for (const [i, l] of dto.lines.entries()) {
        const p = products.get(l.productId);
        if (!p) throw new DomainError('INV_PRODUCT_NOT_FOUND', `Baris ${i + 1}: produk tidak ditemukan`);
        const loc = locations.get(l.locationId);
        if (!loc || loc.warehouseId !== wh.id) throw new DomainError('INV_LOCATION_NOT_FOUND', `Baris ${i + 1}: rak bukan milik gudang ${wh.code}`);
        if (loc.type === 'TRANSIT') throw new DomainError('INV_TRANSIT_MANAGED', `Baris ${i + 1}: rak TRANSIT dikelola sistem`);
        let batchId = NIL_BATCH;
        if (warehouseKind(wh.branchKind) === 'WAREHOUSE' && p.trackBatch) {
          if (!l.batchNo) throw new DomainError('INV_BATCH_REQUIRED', `Baris ${i + 1}: produk ${p.code} dilacak per batch, isi nomor batch`);
          if (Quantity.of(l.qtyBase).isNegative()) {
            const b = await tx.batch.findUnique({ where: { productId_batchNo: { productId: p.id, batchNo: l.batchNo } } });
            if (!b) throw new DomainError('INV_BATCH_UNKNOWN', `Baris ${i + 1}: batch ${l.batchNo} tidak ada untuk ${p.code}`);
            batchId = b.id;
          } else {
            batchId = await this.engine.ensureBatch(tx, actor.companyId, p.id, l.batchNo, l.expiryDate);
          }
        }
        lines.push({ productId: p.id, locationId: loc.id, batchId, qtyBase: Quantity.of(l.qtyBase).toString() });
      }
      const created = await this.createInternal(tx, actor, {
        warehouseId: wh.id,
        reason: dto.reason,
        sourceType: 'MANUAL',
        sourceId: null,
        notes: dto.notes,
        lines,
      });
      return this.toDto(tx, actor, created.id);
    });
  }

  /** Create + submit for approval inside the caller's transaction; posts at once when auto-approved. */
  async createInternal(tx: Tx, actor: Actor, input: InternalAdjustment): Promise<{ id: string; docNo: string; status: AdjustmentStatus }> {
    const wh = (await this.scope.org.warehouses(tx, actor.companyId, [input.warehouseId])).get(input.warehouseId)!;
    const costs = await this.engine.averageCosts(tx, [...new Set(input.lines.map((l) => l.productId))]);
    const values = input.lines.map((l) => stockValue(l.qtyBase, costs.get(l.productId)!));
    const net = Money.sum(values.map((v) => Money.of(v)));
    const gross = Money.sum(values.map((v) => (Money.of(v).raw.isNegative() ? Money.of(v).times(-1) : Money.of(v))));

    const id = uuidv7();
    const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'ADJ', branchId: wh.branchId, date: clock.now() });
    await tx.stockAdjustment.create({
      data: {
        id,
        companyId: actor.companyId,
        docNo,
        warehouseId: wh.id,
        reason: input.reason,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        status: 'PENDING_APPROVAL',
        totalValue: net.toString(),
        notes: input.notes,
        createdBy: actor.userId,
        lines: {
          create: input.lines.map((l, i) => ({
            id: uuidv7(),
            lineNo: i + 1,
            productId: l.productId,
            locationId: l.locationId,
            batchId: l.batchId,
            qtyBase: l.qtyBase,
            unitCost: costs.get(l.productId)!,
          })),
        },
      },
    });
    await this.audit.record(tx, actor, {
      action: 'CREATE',
      entity: 'inventory.stock_adjustment',
      entityId: id,
      after: { docNo, warehouse: wh.code, reason: input.reason, sourceType: input.sourceType, lines: input.lines.length, value: net.toString() },
    });

    // INV-R07: the approval amount is the gross value (a loss is not hidden by a gain on another line).
    const r = await this.approvals.submit(tx, actor, {
      docType: 'ADJ',
      docId: id,
      docNo,
      amount: gross.round().toString(),
      branchId: wh.branchId,
      summary: {
        title: `Penyesuaian stok ${wh.code} — ${ADJUSTMENT_REASONS[input.reason]}`,
        lines: [
          { label: 'Sumber', value: input.sourceType === 'MANUAL' ? 'Manual' : input.sourceType === 'COUNT' ? 'Stock opname' : 'Selisih transfer' },
          { label: 'Jumlah baris', value: String(input.lines.length) },
          { label: 'Nilai bersih', value: net.format() },
          ...(input.notes ? [{ label: 'Catatan', value: input.notes }] : []),
        ],
      },
    });
    if (r.status === 'AUTO_APPROVED') {
      await this.post(tx, actor, id);
      return { id, docNo, status: 'POSTED' };
    }
    return { id, docNo, status: 'PENDING_APPROVAL' };
  }

  /** Approved: move the stock (idempotent on status). Called by the approval handler or auto-approval. */
  async post(tx: Tx, actor: Actor, id: string): Promise<boolean> {
    const adj = await this.lock(tx, id);
    if (!adj || adj.status !== 'PENDING_APPROVAL') return false;
    assertAdjustmentPending(adj.status as AdjustmentStatus);
    const lines = await tx.stockAdjustmentLine.findMany({ where: { adjustmentId: id }, orderBy: { lineNo: 'asc' } });
    const result = await this.engine.post(tx, actor, {
      movementType: 'ADJ',
      sourceType: 'ADJUSTMENT',
      sourceId: id,
      sourceNo: adj.docNo,
      lines: lines.map((l) => ({ productId: l.productId, locationId: l.locationId, batchId: l.batchId, qtyBase: l.qtyBase.toString() })),
      ignoreLocksOfCount: adj.sourceType === 'COUNT' ? (adj.sourceId ?? undefined) : undefined,
    });
    // Keep the cost actually used (the average may have moved since the request).
    for (const [i, l] of lines.entries()) {
      await tx.stockAdjustmentLine.update({ where: { id: l.id }, data: { unitCost: result.lines[i]!.unitCost } });
    }
    await tx.stockAdjustment.update({ where: { id }, data: { status: 'POSTED', postedAt: clock.now(), totalValue: result.value } });
    if (adj.sourceType === 'COUNT' && adj.sourceId) {
      await tx.stockCount.update({ where: { id: adj.sourceId }, data: { status: 'POSTED', postedAt: clock.now() } });
      await tx.locationLock.deleteMany({ where: { countId: adj.sourceId } });
    }
    await this.audit.record(tx, actor, { action: 'POST', entity: 'inventory.stock_adjustment', entityId: id, after: { docNo: adj.docNo, value: result.value } });
    return true;
  }

  /** Rejected: nothing moves. A count goes back to counting (ADR-014); a transfer variance stays in TRANSIT. */
  async reject(tx: Tx, actor: Actor, id: string, note: string | null): Promise<boolean> {
    const adj = await this.lock(tx, id);
    if (!adj || adj.status !== 'PENDING_APPROVAL') return false;
    await tx.stockAdjustment.update({ where: { id }, data: { status: 'REJECTED' } });
    if (adj.sourceType === 'COUNT' && adj.sourceId) {
      await tx.stockCount.update({ where: { id: adj.sourceId }, data: { status: 'COUNTING', adjId: null, submittedAt: null } });
    }
    await this.audit.record(tx, actor, { action: 'REJECT', entity: 'inventory.stock_adjustment', entityId: id, after: { docNo: adj.docNo, note } });
    return true;
  }

  async list(actor: Actor, q: DocListQuery): Promise<Paginated<AdjustmentSummaryDto>> {
    const whs = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const where: Prisma.StockAdjustmentWhereInput = {
      companyId: actor.companyId,
      warehouseId: { in: [...whs.keys()] },
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.stockAdjustment.count({ where }),
      this.prisma.stockAdjustment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { _count: { select: { lines: true } } },
      }),
    ]);
    const cost = actor.permissions.has(P.stock.viewCost);
    return {
      data: rows.map((r) => ({
        ...this.header(r, whs.get(r.warehouseId)!, cost),
        lineCount: r._count.lines,
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  async get(actor: Actor, id: string): Promise<AdjustmentDto> {
    return this.toDto(this.prisma, actor, id);
  }

  // ── internals ────────────────────────────────────────────────────────────
  private async lock(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM inventory.stock_adjustments WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return null;
    return tx.stockAdjustment.findUniqueOrThrow({ where: { id } });
  }

  private header(
    r: { id: string; docNo: string; reason: string; sourceType: string; sourceId: string | null; status: string; totalValue: Prisma.Decimal; notes: string | null; createdAt: Date; postedAt: Date | null },
    wh: Parameters<typeof toWarehouseBrief>[0],
    cost: boolean,
  ): Omit<AdjustmentDto, 'lines'> {
    return {
      id: r.id,
      docNo: r.docNo,
      warehouse: toWarehouseBrief(wh),
      reason: r.reason as AdjustmentReason,
      sourceType: r.sourceType as AdjustmentDto['sourceType'],
      sourceId: r.sourceId,
      status: r.status as AdjustmentStatus,
      ...(cost ? { totalValue: r.totalValue.toFixed(2) } : {}),
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
      postedAt: r.postedAt?.toISOString() ?? null,
    };
  }

  private async toDto(db: Tx | PrismaService, actor: Actor, id: string): Promise<AdjustmentDto> {
    const r = await db.stockAdjustment.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('INV_ADJUSTMENT_NOT_FOUND', 'Penyesuaian tidak ditemukan');
    const wh = (await this.scope.org.warehouses(db, actor.companyId, [r.warehouseId])).get(r.warehouseId)!;
    if (!this.scope.canView(actor, wh)) throw new DomainError('INV_ADJUSTMENT_NOT_FOUND', 'Penyesuaian tidak ditemukan');
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const locs = await this.scope.org.locations(db, actor.companyId, r.lines.map((l) => l.locationId));
    const batches = await db.batch.findMany({ where: { id: { in: r.lines.map((l) => l.batchId) } }, select: { id: true, batchNo: true } });
    const batchNo = new Map(batches.map((b) => [b.id, b.batchNo]));
    const cost = actor.permissions.has(P.stock.viewCost);
    return {
      ...this.header(r, wh, cost),
      lines: r.lines.map((l) => ({
        lineNo: l.lineNo,
        product: toProductBrief(products.get(l.productId), l.productId),
        location: { id: l.locationId, code: locs.get(l.locationId)?.code ?? '?' },
        batchNo: batchNo.get(l.batchId) ?? null,
        qtyBase: l.qtyBase.toFixed(4),
        ...(cost ? { unitCost: l.unitCost.toFixed(4) } : {}),
      })),
    };
  }
}

