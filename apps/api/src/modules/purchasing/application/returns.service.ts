import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import { RETURN_REASONS, type Paginated, type PurchaseReturnStatus, type PurchasingListQuery, type ReturnDto, type ReturnInputDto, type ReturnReason, type ReturnSummaryDto } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { InventoryFacade } from '../../inventory/public/inventory.facade.js';
import { assertReturnPending } from '../domain/documents.js';
import { lineAmount, returnable } from '../domain/pricing.js';
import { PurchasingEvents, type PurchasingEventPayload } from '../public/events.js';
import { PurchasingScope, productRef, supplierRef, whRef } from './support.js';

/**
 * Purchase returns (spec C8): from GR lines (usually quarantine). The qty is reserved on the GR line
 * at creation (no double return/invoice); stock leaves when approved (docType PRT, auto without rules).
 */
@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly inventory: InventoryFacade,
    private readonly scope: PurchasingScope,
  ) {}

  create(actor: Actor, dto: ReturnInputDto): Promise<ReturnDto> {
    return this.prisma.tx(
      async (tx) => {
        const ids = [...new Set(dto.lines.map((l) => l.receiptLineId))];
        if (ids.length !== dto.lines.length) throw new DomainError('PUR_DUPLICATE_LINE', 'Satu baris penerimaan hanya sekali per retur');
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT l.id FROM purchasing.goods_receipt_lines l JOIN purchasing.goods_receipts r ON r.id = l.receipt_id
          WHERE l.id = ANY(${ids}::uuid[]) AND r.company_id = ${actor.companyId}::uuid ORDER BY l.id FOR UPDATE OF l`;
        if (locked.length !== ids.length) throw new DomainError('PUR_RECEIPT_LINE_NOT_FOUND', 'Baris penerimaan tidak ditemukan');
        const grLines = await tx.goodsReceiptLine.findMany({ where: { id: { in: ids } }, include: { receipt: { select: { supplierId: true, warehouseId: true, docNo: true } } } });
        const supplierId = grLines[0]!.receipt.supplierId;
        const warehouseId = grLines[0]!.receipt.warehouseId;
        if (grLines.some((l) => l.receipt.supplierId !== supplierId || l.receipt.warehouseId !== warehouseId)) {
          throw new DomainError('PUR_RETURN_MIXED', 'Satu retur hanya untuk satu supplier dan satu gudang');
        }
        const wh = await this.scope.warehouse(tx, actor, warehouseId);
        const locs = await this.scope.org.locations(tx, actor.companyId, dto.lines.map((l) => l.locationId));
        let value = Money.zero();
        const lines = dto.lines.map((l, i) => {
          const g = grLines.find((x) => x.id === l.receiptLineId)!;
          const loc = locs.get(l.locationId);
          if (!loc || loc.warehouseId !== wh.id) throw new DomainError('PUR_LOCATION_NOT_FOUND', `Baris ${i + 1}: rak bukan milik gudang ${wh.code}`);
          const left = returnable({ qtyAccepted: g.qtyAccepted.toString(), qtyQuarantine: g.qtyQuarantine.toString(), qtyReturned: g.qtyReturned.toString() });
          if (Quantity.of(l.qty).greaterThan(left)) throw new DomainError('PUR_RETURN_EXCEEDS', `Baris ${i + 1}: maksimal ${Quantity.of(left).toString()} ${g.uomCode} bisa diretur`);
          const amount = lineAmount(g.netPrice.toString(), l.qty);
          value = value.plus(amount);
          return { id: uuidv7(), lineNo: i + 1, receiptLineId: g.id, productId: g.productId, locationId: loc.id, batchId: g.batchId, uomCode: g.uomCode, factor: g.factor, qty: l.qty, netPrice: g.netPrice, amount };
        });
        for (const l of lines) {
          const g = grLines.find((x) => x.id === l.receiptLineId)!;
          await tx.goodsReceiptLine.update({ where: { id: g.id }, data: { qtyReturned: Quantity.of(g.qtyReturned.toString()).plus(l.qty).toString() } });
        }
        const id = uuidv7();
        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PRT', branchId: wh.branchId, date: clock.now() });
        await tx.purchaseReturn.create({
          data: { id, companyId: actor.companyId, docNo, supplierId, warehouseId: wh.id, status: 'PENDING_APPROVAL', reason: dto.reason, notes: dto.notes, value: value.round().toString(), createdBy: actor.userId, lines: { create: lines } },
        });
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'purchasing.return', entityId: id, after: { docNo, lines: lines.length, value: value.round().toString() } });
        const supplier = (await this.scope.partners.suppliers(tx, actor.companyId, [supplierId])).get(supplierId)!;
        const r = await this.approvals.submit(tx, actor, {
          docType: 'PRT',
          docId: id,
          docNo,
          amount: value.round().toString(),
          branchId: wh.branchId,
          summary: { title: `Retur ke ${supplier.code} — ${RETURN_REASONS[dto.reason]}`, lines: [{ label: 'Nilai', value: value.round().format() }, { label: 'Jumlah baris', value: String(lines.length) }] },
        });
        if (r.status === 'AUTO_APPROVED') await this.post(tx, actor, id);
        return this.load(tx, actor, id);
      },
      { timeoutMs: 30_000 },
    );
  }

  /** Approved: stock leaves the chosen rack & batch. Idempotent. */
  async post(tx: Tx, actor: Actor, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM purchasing.purchase_returns WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return;
    const r = await tx.purchaseReturn.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    if (r.status !== 'PENDING_APPROVAL') return;
    assertReturnPending(r.status as PurchaseReturnStatus);
    const posted = await this.inventory.issueExact(tx, actor, {
      movementType: 'RET',
      sourceType: 'PURCHASE_RETURN',
      sourceId: r.id,
      sourceNo: r.docNo,
      lines: r.lines.map((l) => ({ productId: l.productId, locationId: l.locationId, batchId: l.batchId, qtyBase: Quantity.of(l.qty.toString()).toBase(l.factor.toString()).toString() })),
    });
    // ADR-017: remember which part had already been invoiced (→ debit note) at the moment of posting.
    for (const l of r.lines) {
      const g = await tx.goodsReceiptLine.findUniqueOrThrow({ where: { id: l.receiptLineId } });
      const uninvoicedBefore = Quantity.of(g.qtyAccepted.toString()).plus(g.qtyQuarantine.toString()).minus(g.qtyInvoiced.toString()).minus(Quantity.of(g.qtyReturned.toString()).minus(l.qty.toString()));
      const free = uninvoicedBefore.isNegative() ? Quantity.of('0') : uninvoicedBefore;
      const part = Quantity.of(l.qty.toString()).minus(free);
      if (part.isPositive()) await tx.purchaseReturnLine.update({ where: { id: l.id }, data: { qtyInvoicedPart: part.toString() } });
    }
    await tx.purchaseReturn.update({ where: { id }, data: { status: 'POSTED', postedAt: clock.now() } });
    await this.outbox.add(
      tx,
      makeEvent<PurchasingEventPayload>(actor, {
        type: PurchasingEvents.PurchaseReturned,
        aggregate: { type: 'PurchaseReturn', id, documentNo: r.docNo },
        summary: { value: r.value.toFixed(2), stockValue: posted.value },
        payload: { documentId: id, docNo: r.docNo, supplierId: r.supplierId, warehouseId: r.warehouseId, value: r.value.toFixed(2) },
      }),
    );
    await this.audit.record(tx, actor, { action: 'POST', entity: 'purchasing.return', entityId: id, after: { docNo: r.docNo } });
  }

  /** Rejected: nothing moves; the reserved qty goes back to the GR lines. */
  async reject(tx: Tx, actor: Actor, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM purchasing.purchase_returns WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return;
    const r = await tx.purchaseReturn.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    if (r.status !== 'PENDING_APPROVAL') return;
    for (const l of r.lines) {
      const g = await tx.goodsReceiptLine.findUniqueOrThrow({ where: { id: l.receiptLineId } });
      const next = Quantity.of(g.qtyReturned.toString()).minus(l.qty.toString());
      await tx.goodsReceiptLine.update({ where: { id: g.id }, data: { qtyReturned: next.isNegative() ? '0' : next.toString() } });
    }
    await tx.purchaseReturn.update({ where: { id }, data: { status: 'REJECTED' } });
    await this.audit.record(tx, actor, { action: 'REJECT', entity: 'purchasing.return', entityId: id, after: { docNo: r.docNo } });
  }

  async list(actor: Actor, q: PurchasingListQuery): Promise<Paginated<ReturnSummaryDto>> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor, q.warehouseId);
    const where: Prisma.PurchaseReturnWhereInput = {
      companyId: actor.companyId,
      warehouseId: { in: whIds },
      ...(q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.purchaseReturn.count({ where }),
      this.prisma.purchaseReturn.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { lines: true } } } }),
    ]);
    const whs = await this.scope.org.warehouses(this.prisma, actor.companyId, rows.map((r) => r.warehouseId));
    const sups = await this.scope.partners.suppliers(this.prisma, actor.companyId, rows.map((r) => r.supplierId));
    const names = await this.scope.users.names(this.prisma, actor.companyId, rows.map((r) => r.createdBy));
    return {
      data: rows.map((r) => ({ ...this.header(r, whs, sups, names), lineCount: r._count.lines })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<ReturnDto> {
    return this.load(this.prisma, actor, id);
  }

  private header(
    r: Prisma.PurchaseReturnGetPayload<object>,
    whs: Map<string, { id: string; code: string; name: string }>,
    sups: Map<string, { id: string; code: string; name: string }>,
    names: Map<string, string>,
  ): Omit<ReturnDto, 'lines'> {
    return {
      id: r.id,
      docNo: r.docNo,
      status: r.status as PurchaseReturnStatus,
      supplier: supplierRef(sups.get(r.supplierId) as never, r.supplierId),
      warehouse: whRef(whs.get(r.warehouseId) as never, r.warehouseId),
      reason: r.reason as ReturnReason,
      notes: r.notes,
      value: r.value.toFixed(2),
      createdBy: names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      postedAt: r.postedAt?.toISOString() ?? null,
    };
  }

  private async load(db: Tx | PrismaService, actor: Actor, id: string): Promise<ReturnDto> {
    const r = await db.purchaseReturn.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('PUR_RETURN_NOT_FOUND', 'Retur tidak ditemukan');
    const whs = await this.scope.org.warehouses(db, actor.companyId, [r.warehouseId]);
    if (!this.scope.canSee(actor, whs.get(r.warehouseId))) throw new DomainError('PUR_RETURN_NOT_FOUND', 'Retur tidak ditemukan');
    const sups = await this.scope.partners.suppliers(db, actor.companyId, [r.supplierId]);
    const names = await this.scope.users.names(db, actor.companyId, [r.createdBy]);
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const locs = await this.scope.org.locations(db, actor.companyId, r.lines.map((l) => l.locationId));
    const grLines = await db.goodsReceiptLine.findMany({ where: { id: { in: r.lines.map((l) => l.receiptLineId) } }, select: { id: true, batchNo: true } });
    return {
      ...this.header(r, whs, sups, names),
      lines: r.lines.map((l) => ({
        lineNo: l.lineNo,
        receiptLineId: l.receiptLineId,
        product: productRef(products.get(l.productId), l.productId),
        location: { id: l.locationId, code: locs.get(l.locationId)?.code ?? '?' },
        batchNo: grLines.find((g) => g.id === l.receiptLineId)?.batchNo ?? null,
        uomCode: l.uomCode,
        qty: l.qty.toFixed(4),
        netPrice: l.netPrice.toFixed(4),
        amount: l.amount.toFixed(2),
      })),
    };
  }
}
