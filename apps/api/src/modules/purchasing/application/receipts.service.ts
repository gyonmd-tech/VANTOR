import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { OpenReceiptLineDto, Paginated, PurchasingListQuery, ReceiptDto, ReceiptInputDto, ReceiptSummaryDto } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { InventoryFacade } from '../../inventory/public/inventory.facade.js';
import { assertOrderAction, orderStatusAfterReceipt } from '../domain/documents.js';
import { assertWithin, invoiceable, receiveLimit, returnable, unitCostBase } from '../domain/pricing.js';
import { PurchasingEvents, type PurchasingEventPayload } from '../public/events.js';
import { PurchasingScope, dateOnly, productRef, supplierRef, toDate, whRef } from './support.js';

const PREFER_RECEIVE = ['STAGING', 'STORAGE', 'DISPLAY'];

/** Goods receipts (spec C6, ADR-016): partial, bonus at cost 0, rejected, quarantine, batch/ED. */
@Injectable()
export class ReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbering: NumberingFacade,
    private readonly inventory: InventoryFacade,
    private readonly scope: PurchasingScope,
  ) {}

  create(actor: Actor, dto: ReceiptInputDto): Promise<ReceiptDto> {
    return this.prisma.tx(
      async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM purchasing.purchase_orders WHERE id = ${dto.orderId}::uuid AND company_id = ${actor.companyId}::uuid FOR UPDATE`;
        if (locked.length === 0) throw new DomainError('PUR_ORDER_NOT_FOUND', 'PO tidak ditemukan');
        const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: dto.orderId }, include: { lines: true } });
        assertOrderAction(order.status as never, 'receive');
        const wh = await this.scope.warehouse(tx, actor, order.warehouseId);
        const supplier = (await this.scope.partners.suppliers(tx, actor.companyId, [order.supplierId])).get(order.supplierId)!;
        const vat = { vatRate: order.vatRate.toString(), pricesIncludeVat: order.pricesIncludeVat, isPkp: order.isPkp };

        const locs = await this.scope.org.locationsOf(tx, actor.companyId, [wh.id]);
        const rack = dto.locationId
          ? locs.find((l) => l.id === dto.locationId && l.isActive && l.type !== 'TRANSIT' && l.type !== 'QUARANTINE')
          : PREFER_RECEIVE.map((t) => locs.filter((l) => l.isActive && l.type === t).sort((a, b) => (a.code < b.code ? -1 : 1))[0]).find(Boolean);
        if (!rack) throw new DomainError('PUR_LOCATION_NOT_FOUND', `Rak penerimaan tidak valid di ${wh.code}`);
        const quarantine = locs.filter((l) => l.isActive && l.type === 'QUARANTINE').sort((a, b) => (a.code < b.code ? -1 : 1))[0];

        const seen = new Set<string>();
        const grLines: Prisma.GoodsReceiptLineCreateManyInput[] = [];
        const moves: { productId: string; qtyBase: string; unitCost: string; batchNo: string | null; expiryDate: string | null; locationId: string; grIndex: number }[] = [];
        const products = await this.scope.products.stockInfo(tx, actor.companyId, order.lines.map((l) => l.productId));
        let value = Money.zero();
        const receiptId = uuidv7();

        for (const [i, l] of dto.lines.entries()) {
          const ol = order.lines.find((x) => x.id === l.orderLineId);
          if (!ol) throw new DomainError('PUR_ORDER_LINE_NOT_FOUND', `Baris ${i + 1}: bukan baris PO ini`);
          if (seen.has(ol.id)) throw new DomainError('PUR_DUPLICATE_LINE', `Baris ${i + 1}: baris PO sudah ada`);
          seen.add(ol.id);
          const p = products.get(ol.productId)!;
          const paid = Quantity.of(l.qtyAccepted).plus(l.qtyQuarantine);
          const label = `Baris ${ol.lineNo} (${p.code})`;
          // PUR-R03: rejected goods do not count against the order; accepted + quarantine do.
          assertWithin(paid.toString(), receiveLimit(ol.qty.toString(), ol.qtyReceived.toString(), supplier.overReceiptPct), label);
          assertWithin(l.bonusQty, receiveLimit(ol.bonusQty.toString(), ol.bonusReceived.toString(), supplier.overReceiptPct), `${label} bonus`);
          if (Quantity.of(l.qtyQuarantine).isPositive() && !quarantine) {
            throw new DomainError('PUR_NO_QUARANTINE', `Gudang ${wh.code} belum punya rak karantina`);
          }
          if (paid.isZero() && Quantity.of(l.bonusQty).isZero() && Quantity.of(l.qtyRejected).isZero()) continue;

          const cost = unitCostBase(ol.netPrice.toString(), ol.factor.toString(), vat);
          const factor = ol.factor.toString();
          const grIndex = grLines.length;
          const batch = { batchNo: l.batchNo, expiryDate: l.expiryDate };
          if (Quantity.of(l.qtyAccepted).isPositive()) moves.push({ productId: p.id, qtyBase: Quantity.of(l.qtyAccepted).toBase(factor).toString(), unitCost: cost, ...batch, locationId: rack.id, grIndex });
          if (Quantity.of(l.qtyQuarantine).isPositive()) moves.push({ productId: p.id, qtyBase: Quantity.of(l.qtyQuarantine).toBase(factor).toString(), unitCost: cost, ...batch, locationId: quarantine!.id, grIndex });
          // Q1 / ADR-015: bonus enters stock at cost 0 (lowers the moving average).
          if (Quantity.of(l.bonusQty).isPositive()) moves.push({ productId: p.id, qtyBase: Quantity.of(l.bonusQty).toBase(factor).toString(), unitCost: '0', ...batch, locationId: rack.id, grIndex });
          value = value.plus(Money.of(paid.toBase(factor).toString()).times(cost));

          grLines.push({
            id: uuidv7(),
            receiptId,
            lineNo: grIndex + 1,
            orderLineId: ol.id,
            productId: p.id,
            uomCode: ol.uomCode,
            factor,
            qtyAccepted: l.qtyAccepted,
            qtyQuarantine: l.qtyQuarantine,
            qtyRejected: l.qtyRejected,
            bonusQty: l.bonusQty,
            netPrice: ol.netPrice,
            unitCostBase: cost,
            batchNo: l.batchNo,
            expiryDate: l.expiryDate ? toDate(l.expiryDate) : null,
            locationId: rack.id,
          });
          await tx.purchaseOrderLine.update({
            where: { id: ol.id },
            data: { qtyReceived: Quantity.of(ol.qtyReceived.toString()).plus(paid).toString(), bonusReceived: Quantity.of(ol.bonusReceived.toString()).plus(l.bonusQty).toString() },
          });
        }
        if (grLines.length === 0) throw new DomainError('PUR_RECEIPT_EMPTY', 'Isi minimal satu qty yang diterima');

        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'GR', branchId: wh.branchId, date: clock.now() });
        await tx.goodsReceipt.create({
          data: { id: receiptId, companyId: actor.companyId, docNo, orderId: order.id, supplierId: order.supplierId, warehouseId: wh.id, deliveryNo: dto.deliveryNo, notes: dto.notes, value: value.round().toString(), createdBy: actor.userId },
        });
        await tx.goodsReceiptLine.createMany({ data: grLines });

        if (moves.length) {
          const posted = await this.inventory.receive(tx, actor, {
            warehouseId: wh.id,
            locationId: rack.id,
            movementType: 'GR',
            sourceType: 'GOODS_RECEIPT',
            sourceId: receiptId,
            sourceNo: docNo,
            lines: moves.map((m) => ({ productId: m.productId, qtyBase: m.qtyBase, unitCost: m.unitCost, batchNo: m.batchNo, expiryDate: m.expiryDate, locationId: m.locationId })),
          });
          // Remember the batch each GR line went into (returns take it from there).
          for (const [k, m] of moves.entries()) {
            const batchId = posted.lines[k]?.batchId;
            const line = grLines[m.grIndex]!;
            if (batchId && !line.batchId) {
              line.batchId = batchId;
              await tx.goodsReceiptLine.update({ where: { id: line.id! }, data: { batchId } });
            }
          }
        }

        const after = await tx.purchaseOrderLine.findMany({ where: { orderId: order.id } });
        const status = orderStatusAfterReceipt(after.map((x) => ({ qty: x.qty.toString(), qtyReceived: x.qtyReceived.toString() })));
        await tx.purchaseOrder.update({ where: { id: order.id }, data: { status, version: { increment: 1 } } });

        await this.outbox.add(
          tx,
          makeEvent<PurchasingEventPayload>(actor, {
            type: PurchasingEvents.GoodsReceived,
            branchId: wh.branchId,
            aggregate: { type: 'GoodsReceipt', id: receiptId, documentNo: docNo },
            summary: { supplier: supplier.code, value: value.round().toString(), lines: grLines.length },
            payload: { documentId: receiptId, docNo, supplierId: supplier.id, warehouseId: wh.id, value: value.round().toString() },
          }),
        );
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'purchasing.receipt', entityId: receiptId, after: { docNo, order: order.docNo, lines: grLines.length, value: value.round().toString() } });
        return this.load(tx, actor, receiptId);
      },
      { timeoutMs: 60_000 },
    );
  }

  async list(actor: Actor, q: PurchasingListQuery): Promise<Paginated<ReceiptSummaryDto>> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor, q.warehouseId);
    const where: Prisma.GoodsReceiptWhereInput = {
      companyId: actor.companyId,
      warehouseId: { in: whIds },
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.goodsReceipt.count({ where }),
      this.prisma.goodsReceipt.findMany({ where, orderBy: { receivedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { lines: true } } } }),
    ]);
    const orders = await this.prisma.purchaseOrder.findMany({ where: { id: { in: rows.map((r) => r.orderId) } }, select: { id: true, docNo: true } });
    const whs = await this.scope.org.warehouses(this.prisma, actor.companyId, rows.map((r) => r.warehouseId));
    const sups = await this.scope.partners.suppliers(this.prisma, actor.companyId, rows.map((r) => r.supplierId));
    const names = await this.scope.users.names(this.prisma, actor.companyId, rows.map((r) => r.createdBy));
    return {
      data: rows.map((r) => ({
        id: r.id,
        docNo: r.docNo,
        order: { id: r.orderId, docNo: orders.find((o) => o.id === r.orderId)?.docNo ?? '?' },
        supplier: supplierRef(sups.get(r.supplierId), r.supplierId),
        warehouse: whRef(whs.get(r.warehouseId), r.warehouseId),
        deliveryNo: r.deliveryNo,
        notes: r.notes,
        value: r.value.toFixed(2),
        createdBy: names.get(r.createdBy) ?? '?',
        receivedAt: r.receivedAt.toISOString(),
        lineCount: r._count.lines,
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<ReceiptDto> {
    return this.load(this.prisma, actor, id);
  }

  /** Received lines of a supplier that can still be invoiced or returned. */
  async openLines(actor: Actor, supplierId: string, purpose: 'invoice' | 'return'): Promise<OpenReceiptLineDto[]> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor);
    const receipts = await this.prisma.goodsReceipt.findMany({
      where: { companyId: actor.companyId, supplierId, warehouseId: { in: whIds } },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
      orderBy: { receivedAt: 'asc' },
    });
    const orders = await this.prisma.purchaseOrder.findMany({ where: { id: { in: receipts.map((r) => r.orderId) } }, select: { id: true, docNo: true } });
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, receipts.flatMap((r) => r.lines.map((l) => l.productId)));
    const locs = await this.scope.org.locationsOf(this.prisma, actor.companyId, [...new Set(receipts.map((r) => r.warehouseId))]);
    const out: OpenReceiptLineDto[] = [];
    for (const r of receipts) {
      const quarantine = locs.find((l) => l.warehouseId === r.warehouseId && l.type === 'QUARANTINE' && l.isActive);
      for (const l of r.lines) {
        const nums = { qtyAccepted: l.qtyAccepted.toString(), qtyQuarantine: l.qtyQuarantine.toString(), qtyReturned: l.qtyReturned.toString(), qtyInvoiced: l.qtyInvoiced.toString() };
        const inv = invoiceable(nums);
        const ret = returnable(nums);
        if (!Quantity.of(purpose === 'invoice' ? inv : ret).isPositive()) continue;
        const acc = locs.find((x) => x.id === l.locationId);
        out.push({
          ...this.lineDto(l, products),
          receiptId: r.id,
          receiptDocNo: r.docNo,
          orderDocNo: orders.find((o) => o.id === r.orderId)?.docNo ?? '?',
          receivedAt: r.receivedAt.toISOString(),
          invoiceable: inv,
          returnable: ret,
          quarantineLocation: Quantity.of(l.qtyQuarantine.toString()).isPositive() && quarantine ? { id: quarantine.id, code: quarantine.code } : null,
          acceptedLocation: acc ? { id: acc.id, code: acc.code } : null,
        });
      }
    }
    return out;
  }

  // ── internals ────────────────────────────────────────────────────────────
  private lineDto(l: Prisma.GoodsReceiptLineGetPayload<object>, products: Map<string, { id: string; code: string; name: string; baseUom: string }>) {
    return {
      id: l.id,
      lineNo: l.lineNo,
      orderLineId: l.orderLineId,
      product: productRef(products.get(l.productId), l.productId),
      uomCode: l.uomCode,
      factor: l.factor.toFixed(4),
      qtyAccepted: l.qtyAccepted.toFixed(4),
      qtyQuarantine: l.qtyQuarantine.toFixed(4),
      qtyRejected: l.qtyRejected.toFixed(4),
      bonusQty: l.bonusQty.toFixed(4),
      netPrice: l.netPrice.toFixed(4),
      batchNo: l.batchNo,
      expiryDate: dateOnly(l.expiryDate),
      qtyReturned: l.qtyReturned.toFixed(4),
      qtyInvoiced: l.qtyInvoiced.toFixed(4),
    };
  }

  private async load(db: Tx | PrismaService, actor: Actor, id: string): Promise<ReceiptDto> {
    const r = await db.goodsReceipt.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('PUR_RECEIPT_NOT_FOUND', 'Penerimaan tidak ditemukan');
    const wh = (await this.scope.org.warehouses(db, actor.companyId, [r.warehouseId])).get(r.warehouseId);
    if (!this.scope.canSee(actor, wh)) throw new DomainError('PUR_RECEIPT_NOT_FOUND', 'Penerimaan tidak ditemukan');
    const order = await db.purchaseOrder.findUnique({ where: { id: r.orderId }, select: { docNo: true } });
    const s = (await this.scope.partners.suppliers(db, actor.companyId, [r.supplierId])).get(r.supplierId);
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const names = await this.scope.users.names(db, actor.companyId, [r.createdBy]);
    return {
      id: r.id,
      docNo: r.docNo,
      order: { id: r.orderId, docNo: order?.docNo ?? '?' },
      supplier: supplierRef(s, r.supplierId),
      warehouse: whRef(wh, r.warehouseId),
      deliveryNo: r.deliveryNo,
      notes: r.notes,
      value: r.value.toFixed(2),
      createdBy: names.get(r.createdBy) ?? '?',
      receivedAt: r.receivedAt.toISOString(),
      lines: r.lines.map((l) => this.lineDto(l, products)),
    };
  }
}
