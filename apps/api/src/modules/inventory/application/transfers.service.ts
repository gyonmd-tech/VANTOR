import { Injectable } from '@nestjs/common';
import { DomainError, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import {
  P,
  type ApproveTransferDto,
  type CreateTransferDto,
  type DocListQuery,
  type Paginated,
  type ReceiveTransferDto,
  type TransferDto,
  type TransferStatus,
  type TransferSummaryDto,
  type VersionNoteDto,
} from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import type { WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { UsersFacade } from '../../core/users/public/users.facade.js';
import { assertTransferAction, receiveOutcome, type TransferAction } from '../domain/documents.js';
import { jakartaToday, nearestExpiry, pickDefaultLocation } from '../domain/stock.js';
import { AdjustmentsService } from './adjustments.service.js';
import { StockEngine, type PostLine } from './stock-engine.js';
import { InventoryScope, isoDate, toProductBrief, toWarehouseBrief } from './support.js';

type TransferRow = Prisma.StockTransferGetPayload<{ include: { lines: true } }>;

/**
 * Stock transfers (spec C5, INV-R06). A store requests (REQUESTED) or the DC pushes (APPROVED);
 * shipping moves stock FEFO from the origin into the destination's TRANSIT location; receiving
 * moves it onto a rack; a shortfall becomes an ADJ adjustment on TRANSIT (ADR-014).
 */
@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly engine: StockEngine,
    private readonly adjustments: AdjustmentsService,
    private readonly scope: InventoryScope,
    private readonly users: UsersFacade,
  ) {}

  /** A store (or any destination) asks for stock: needs access to the destination. */
  request(actor: Actor, dto: CreateTransferDto): Promise<TransferDto> {
    return this.createDoc(actor, dto, 'REQUEST');
  }

  /** The origin sends stock without a request: needs transfer.manage + access to the origin. */
  push(actor: Actor, dto: CreateTransferDto): Promise<TransferDto> {
    return this.createDoc(actor, dto, 'PUSH');
  }

  approve(actor: Actor, id: string, dto: ApproveTransferDto): Promise<TransferDto> {
    return this.act(actor, id, dto.version, 'approve', 'from', async (tx, t) => {
      const byLine = new Map(dto.lines.map((l) => [l.lineId, l.qtyApproved]));
      for (const lineId of byLine.keys()) {
        if (!t.lines.some((l) => l.id === lineId)) throw new DomainError('INV_TRANSFER_LINE_NOT_FOUND', 'Baris transfer tidak ditemukan');
      }
      let any = false;
      for (const l of t.lines) {
        const qty = Quantity.of(byLine.get(l.id) ?? l.qtyRequested.toString());
        if (qty.greaterThan(l.qtyRequested.toString())) {
          throw new DomainError('INV_APPROVE_EXCEEDS_REQUEST', `Baris ${l.lineNo}: disetujui melebihi permintaan`);
        }
        if (qty.isPositive()) any = true;
        await tx.stockTransferLine.update({ where: { id: l.id }, data: { qtyApproved: qty.toString() } });
      }
      if (!any) throw new DomainError('INV_APPROVE_NOTHING', 'Semua qty 0 — tolak permintaan ini saja');
      return { status: 'APPROVED', approvedBy: actor.userId, approvedAt: clock.now() };
    });
  }

  reject(actor: Actor, id: string, dto: VersionNoteDto): Promise<TransferDto> {
    return this.act(actor, id, dto.version, 'reject', 'from', async () => ({ status: 'REJECTED', receiveNotes: dto.note }));
  }

  cancel(actor: Actor, id: string, dto: VersionNoteDto): Promise<TransferDto> {
    return this.act(actor, id, dto.version, 'cancel', 'either', async (_tx, t) => {
      const mine = t.requestedBy === actor.userId && actor.permissions.has(P.transfer.request);
      if (!mine && !actor.permissions.has(P.transfer.manage)) {
        throw new DomainError('INV_TRANSFER_FORBIDDEN', 'Hanya peminta atau pengelola transfer yang bisa membatalkan');
      }
      return { status: 'CANCELLED', receiveNotes: dto.note };
    });
  }

  /** SHIPPED: FEFO out of the origin into the destination's TRANSIT (stock "in transit"). */
  ship(actor: Actor, id: string, dto: VersionNoteDto): Promise<TransferDto> {
    return this.prisma.tx((tx) => this.shipTx(tx, actor, id, dto.version));
  }

  /** Same as `ship`, inside the caller's transaction (M6: a trip departs with its transfers). */
  shipTx(tx: Tx, actor: Actor, id: string, version: number | null): Promise<TransferDto> {
    return this.actTx(tx, actor, id, version, 'ship', 'from', async (tx, t, from, to) => {
      const lines = t.lines.filter((l) => l.qtyApproved && Quantity.of(l.qtyApproved.toString()).isPositive());
      const items = lines.map((l) => ({ productId: l.productId, qtyBase: Quantity.of(l.qtyApproved!.toString()).toBase(l.factor.toString()).toString() }));
      const picks = await this.engine.allocate(tx, actor, { warehouseId: from.id, items, today: jakartaToday() });
      const transit = await this.scope.org.ensureTransitLocation(tx, to.id);

      const out: PostLine[] = [];
      const into: PostLine[] = [];
      for (const [productId, ps] of picks) {
        for (const p of ps) {
          out.push({ productId, locationId: p.locationId, batchId: p.batchId, qtyBase: Quantity.of(p.qty).negate().toString() });
          into.push({ productId, locationId: transit.id, batchId: p.batchId, qtyBase: p.qty });
        }
      }
      const source = { sourceType: 'TRANSFER', sourceId: t.id, sourceNo: t.docNo };
      const posted = await this.engine.post(tx, actor, { ...source, movementType: 'TRF_OUT', lines: out, branchId: from.branchId });
      await this.engine.post(tx, actor, { ...source, movementType: 'TRF_IN', lines: into, branchId: to.branchId });

      const costByProduct = new Map(posted.lines.map((l) => [l.productId, l.unitCost]));
      for (const [i, l] of lines.entries()) {
        await tx.stockTransferLine.update({
          where: { id: l.id },
          data: { qtyShipped: items[i]!.qtyBase, unitCost: costByProduct.get(l.productId) ?? '0', nearestExpiry: toDate(nearestExpiry(picks.get(l.productId) ?? [])) },
        });
      }
      return { status: 'SHIPPED', shippedBy: actor.userId, shippedAt: clock.now() };
    });
  }

  /** RECEIVED(_WITH_VARIANCE): TRANSIT → a rack of the destination; the shortfall becomes an adjustment. */
  receive(actor: Actor, id: string, dto: ReceiveTransferDto): Promise<TransferDto> {
    return this.act(actor, id, dto.version, 'receive', 'to', async (tx, t, _from, to) => {
      const shippedLines = t.lines.filter((l) => l.qtyShipped && Quantity.of(l.qtyShipped.toString()).isPositive());
      const byLine = new Map(dto.lines.map((l) => [l.lineId, l.qtyReceived]));
      const products = await this.scope.products.byIds(tx, actor.companyId, shippedLines.map((l) => l.productId));
      const outcome = receiveOutcome(
        shippedLines.map((l) => ({
          lineNo: l.lineNo,
          productCode: products.get(l.productId)?.code ?? '?',
          shipped: l.qtyShipped!.toString(),
          received: byLine.get(l.id) ?? l.qtyShipped!.toString(),
        })),
        dto.notes,
      );

      const locs = await this.scope.org.locationsOf(tx, actor.companyId, [to.id]);
      const target = dto.locationId ? locs.find((l) => l.id === dto.locationId) : pickDefaultLocation(locs, ['STAGING', 'STORAGE', 'DISPLAY']);
      if (!target || target.type === 'TRANSIT' || !target.isActive) throw new DomainError('INV_LOCATION_NOT_FOUND', `Rak penerima tidak valid di ${to.code}`);
      const transit = await this.scope.org.ensureTransitLocation(tx, to.id);

      // What this transfer put into TRANSIT, per product & batch (from the ledger), nearest expiry first.
      const inTransit = await tx.$queryRaw<{ product_id: string; batch_id: string; qty: Prisma.Decimal; expiry_date: Date | null }[]>`
        SELECT m.product_id, m.batch_id, SUM(m.qty_base) AS qty, MIN(b.expiry_date) AS expiry_date
        FROM inventory.stock_movements m LEFT JOIN inventory.batches b ON b.id = m.batch_id
        WHERE m.source_type = 'TRANSFER' AND m.source_id = ${t.id}::uuid AND m.location_id = ${transit.id}::uuid AND m.movement_type = 'TRF_IN'
        GROUP BY m.product_id, m.batch_id
        ORDER BY m.product_id, MIN(b.expiry_date) NULLS LAST, m.batch_id`;

      const moves: PostLine[] = [];
      const variance: { productId: string; locationId: string; batchId: string; qtyBase: string }[] = [];
      for (const l of shippedLines) {
        let toReceive = Quantity.of(byLine.get(l.id) ?? l.qtyShipped!.toString());
        for (const b of inTransit.filter((r) => r.product_id === l.productId)) {
          const available = Quantity.of(b.qty.toString());
          const take = Quantity.min(toReceive, available);
          if (take.isPositive()) {
            moves.push({ productId: l.productId, locationId: transit.id, batchId: b.batch_id, qtyBase: take.negate().toString() });
            moves.push({ productId: l.productId, locationId: target.id, batchId: b.batch_id, qtyBase: take.toString() });
            toReceive = toReceive.minus(take);
          }
          const left = available.minus(take);
          if (left.isPositive()) variance.push({ productId: l.productId, locationId: transit.id, batchId: b.batch_id, qtyBase: left.negate().toString() });
        }
        await tx.stockTransferLine.update({ where: { id: l.id }, data: { qtyReceived: Quantity.of(byLine.get(l.id) ?? l.qtyShipped!.toString()).toString() } });
      }
      if (moves.length > 0) {
        await this.engine.post(tx, actor, { movementType: 'MOVE', sourceType: 'TRANSFER', sourceId: t.id, sourceNo: t.docNo, lines: moves });
      }
      let varianceAdjId: string | null = null;
      if (variance.length > 0) {
        const adj = await this.adjustments.createInternal(tx, actor, {
          warehouseId: to.id,
          reason: 'SELISIH',
          sourceType: 'TRANSFER',
          sourceId: t.id,
          notes: `Selisih terima ${t.docNo}: ${dto.notes ?? ''}`.trim(),
          lines: variance,
        });
        varianceAdjId = adj.id;
      }
      return { status: outcome.status, receivedBy: actor.userId, receivedAt: clock.now(), receiveNotes: dto.notes, varianceAdjId };
    });
  }

  async list(actor: Actor, q: DocListQuery): Promise<Paginated<TransferSummaryDto>> {
    const whs = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const ids = [...whs.keys()];
    const where: Prisma.StockTransferWhereInput = {
      companyId: actor.companyId,
      OR: [{ fromWarehouseId: { in: ids } }, { toWarehouseId: { in: ids } }],
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.stockTransfer.count({ where }),
      this.prisma.stockTransfer.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { lines: true } }),
    ]);
    const all = await this.scope.org.warehouses(this.prisma, actor.companyId, rows.flatMap((r) => [r.fromWarehouseId, r.toWarehouseId]));
    const names = await this.users.names(this.prisma, actor.companyId, rows.map((r) => r.requestedBy));
    return {
      data: rows.map((r) => {
        const { lines, receiveNotes, ...rest } = this.toDto(r, all, names, new Map());
        void lines;
        void receiveNotes;
        return { ...rest, lineCount: r.lines.length };
      }),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  async get(actor: Actor, id: string): Promise<TransferDto> {
    return this.load(this.prisma, actor, id);
  }

  // ── internals ────────────────────────────────────────────────────────────
  private createDoc(actor: Actor, dto: CreateTransferDto, origin: 'REQUEST' | 'PUSH'): Promise<TransferDto> {
    return this.prisma.tx(async (tx) => {
      const whs = await this.scope.org.warehouses(tx, actor.companyId, [dto.fromWarehouseId, dto.toWarehouseId]);
      const from = whs.get(dto.fromWarehouseId);
      const to = whs.get(dto.toWarehouseId);
      if (!from || !to) throw new DomainError('INV_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
      if (!from.isActive || !to.isActive) throw new DomainError('INV_WAREHOUSE_INACTIVE', 'Gudang tidak aktif');
      const mustAccess = origin === 'REQUEST' ? to : from;
      if (!canAccessBranch(actor, mustAccess.branchId)) {
        throw new DomainError('INV_WAREHOUSE_FORBIDDEN', `Anda tidak punya akses ke gudang ${mustAccess.code}`);
      }

      const products = await this.scope.products.stockInfo(tx, actor.companyId, dto.lines.map((l) => l.productId));
      const seen = new Set<string>();
      const lines = dto.lines.map((l, i) => {
        const p = products.get(l.productId);
        if (!p || !p.isActive) throw new DomainError('INV_PRODUCT_NOT_FOUND', `Baris ${i + 1}: produk tidak ditemukan atau nonaktif`);
        if (seen.has(p.id)) throw new DomainError('INV_DUPLICATE_LINE', `Baris ${i + 1}: produk ${p.code} sudah ada di baris lain`);
        seen.add(p.id);
        const factor = p.factors.get(l.uomCode);
        if (!factor) throw new DomainError('INV_UOM_NOT_FOUND', `Baris ${i + 1}: satuan ${l.uomCode} tidak ada untuk ${p.code}`);
        return { id: uuidv7(), lineNo: i + 1, productId: p.id, uomCode: l.uomCode, factor, qtyRequested: l.qty, qtyApproved: origin === 'PUSH' ? l.qty : null };
      });

      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'TRF', branchId: from.branchId, date: clock.now() });
      const now = clock.now();
      await tx.stockTransfer.create({
        data: {
          id,
          companyId: actor.companyId,
          docNo,
          origin,
          status: origin === 'PUSH' ? 'APPROVED' : 'REQUESTED',
          fromWarehouseId: from.id,
          toWarehouseId: to.id,
          notes: dto.notes,
          requestedBy: actor.userId,
          ...(origin === 'PUSH' ? { approvedBy: actor.userId, approvedAt: now } : {}),
          lines: { create: lines },
        },
      });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'inventory.stock_transfer', entityId: id, after: { docNo, origin, from: from.code, to: to.code, lines: lines.length } });
      return this.load(tx, actor, id);
    });
  }

  /** Lock, check version + state + branch side, apply, bump version, audit, reload. */
  private act(
    actor: Actor,
    id: string,
    version: number,
    action: TransferAction,
    side: 'from' | 'to' | 'either',
    apply: (tx: Tx, t: TransferRow, from: WarehouseInfo, to: WarehouseInfo) => Promise<Prisma.StockTransferUpdateInput>,
  ): Promise<TransferDto> {
    return this.prisma.tx((tx) => this.actTx(tx, actor, id, version, action, side, apply));
  }

  private async actTx(
    tx: Tx,
    actor: Actor,
    id: string,
    version: number | null,
    action: TransferAction,
    side: 'from' | 'to' | 'either',
    apply: (tx: Tx, t: TransferRow, from: WarehouseInfo, to: WarehouseInfo) => Promise<Prisma.StockTransferUpdateInput>,
  ): Promise<TransferDto> {
    {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM inventory.stock_transfers WHERE id = ${id}::uuid AND company_id = ${actor.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new DomainError('INV_TRANSFER_NOT_FOUND', 'Transfer tidak ditemukan');
      const t = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
      const whs = await this.scope.org.warehouses(tx, actor.companyId, [t.fromWarehouseId, t.toWarehouseId]);
      const from = whs.get(t.fromWarehouseId)!;
      const to = whs.get(t.toWarehouseId)!;
      const allowed =
        side === 'from' ? canAccessBranch(actor, from.branchId) : side === 'to' ? canAccessBranch(actor, to.branchId) : canAccessBranch(actor, from.branchId) || canAccessBranch(actor, to.branchId);
      if (!allowed) throw new DomainError('INV_TRANSFER_FORBIDDEN', `Anda tidak punya akses ke gudang ${side === 'to' ? to.code : from.code}`);
      if (version !== null && t.version !== version) throw new DomainError('INV_TRANSFER_VERSION_CONFLICT', 'Transfer sudah diubah orang lain. Muat ulang halaman.');
      assertTransferAction(t.status as TransferStatus, action);

      const data = await apply(tx, t, from, to);
      await tx.stockTransfer.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      await this.audit.record(tx, actor, { action: action.toUpperCase(), entity: 'inventory.stock_transfer', entityId: id, before: { status: t.status }, after: { docNo: t.docNo, status: data.status } });
      return this.load(tx, actor, id);
    }
  }

  private async load(db: Tx | PrismaService, actor: Actor, id: string): Promise<TransferDto> {
    const r = await db.stockTransfer.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('INV_TRANSFER_NOT_FOUND', 'Transfer tidak ditemukan');
    const whs = await this.scope.org.warehouses(db, actor.companyId, [r.fromWarehouseId, r.toWarehouseId]);
    if (!canAccessBranch(actor, whs.get(r.fromWarehouseId)!.branchId) && !canAccessBranch(actor, whs.get(r.toWarehouseId)!.branchId)) {
      throw new DomainError('INV_TRANSFER_NOT_FOUND', 'Transfer tidak ditemukan');
    }
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    return this.toDto(r, whs, await this.users.names(db, actor.companyId, [r.requestedBy]), products);
  }

  private toDto(r: TransferRow, whs: Map<string, WarehouseInfo>, names: Map<string, string>, products: Map<string, { id: string; code: string; name: string; baseUom: string }>): TransferDto {
    const dec = (v: Prisma.Decimal | null) => (v === null ? null : v.toFixed(4));
    return {
      id: r.id,
      docNo: r.docNo,
      origin: r.origin as TransferDto['origin'],
      status: r.status as TransferStatus,
      from: toWarehouseBrief(whs.get(r.fromWarehouseId)!),
      to: toWarehouseBrief(whs.get(r.toWarehouseId)!),
      notes: r.notes,
      receiveNotes: r.receiveNotes,
      varianceAdjId: r.varianceAdjId,
      createdAt: r.createdAt.toISOString(),
      approvedAt: r.approvedAt?.toISOString() ?? null,
      shippedAt: r.shippedAt?.toISOString() ?? null,
      receivedAt: r.receivedAt?.toISOString() ?? null,
      requestedBy: names.get(r.requestedBy) ?? '?',
      version: r.version,
      lines: r.lines.map((l) => ({
        id: l.id,
        lineNo: l.lineNo,
        product: toProductBrief(products.get(l.productId), l.productId),
        uomCode: l.uomCode,
        factor: l.factor.toFixed(4),
        qtyRequested: l.qtyRequested.toFixed(4),
        qtyApproved: dec(l.qtyApproved),
        qtyShipped: dec(l.qtyShipped),
        qtyReceived: dec(l.qtyReceived),
        nearestExpiry: isoDate(l.nearestExpiry),
      })),
    };
  }
}

const toDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
