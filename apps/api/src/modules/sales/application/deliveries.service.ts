import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7 } from '@vantor/domain-kit';
import type { DeliveryConfirmInput, DeliveryDto, DeliveryInput, DeliveryStatus, DeliverySummaryDto, Paginated, SalesListQuery } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import type { ReservedPick } from '../../inventory/public/inventory.facade.js';
import { deliveryOutcome, dueDate, lineAmount, remainingToShip, soStatusAfterDelivery, totals } from '../domain/sales.js';
import { SalesEvents, type SalesMoneyPayload } from '../public/events.js';
import { OrdersService } from './orders.service.js';
import { SalesScope, type Db, dateOnly, jakartaToday, ref, toDate } from './support.js';

type Pick = { productId: string; locationId: string; batchId: string; qtyBase: string; unitCost: string };

/** Delivery notes before M6 (ADR-019): depart = stock out of the reservation; confirm = accepted/rejected → invoice. */
@Injectable()
export class DeliveriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbering: NumberingFacade,
    private readonly orders: OrdersService,
    private readonly scope: SalesScope,
  ) {}

  create(actor: Actor, dto: DeliveryInput & { lines: { orderLineId: string; qty: string }[] }): Promise<DeliveryDto> {
    return this.prisma.tx(async (tx) => {
      const so = await this.orders.lock(tx, actor, dto.orderId);
      if (so.status !== 'CONFIRMED' && so.status !== 'PARTIAL') throw new DomainError('SAL_ORDER_STATE_CONFLICT', 'Surat jalan hanya dari SO terkonfirmasi');
      await this.scope.warehouse(tx, actor, so.warehouseId);
      // Quantities already on other drafts count as taken (SAL-R08).
      const drafts = await tx.deliveryLine.findMany({ where: { delivery: { orderId: so.id, status: 'DRAFT' } }, select: { orderLineId: true, qty: true } });
      const lines = dto.lines.map((l, i) => {
        const ol = so.lines.find((x) => x.id === l.orderLineId);
        if (!ol) throw new DomainError('SAL_ORDER_LINE_NOT_FOUND', 'Baris SO tidak ditemukan');
        const onDraft = drafts.filter((d) => d.orderLineId === ol.id).reduce((s, d) => s.plus(d.qty.toString()), Quantity.zero());
        const left = Quantity.of(remainingToShip({ qty: ol.qty.toString(), qtyShipped: ol.qtyShipped.toString() })).minus(onDraft);
        if (Quantity.of(l.qty).greaterThan(left)) throw new DomainError('SAL_OVER_DELIVERY', `Baris ${ol.lineNo}: sisa yang bisa dikirim ${left.toString()} ${ol.uomCode}`);
        return { id: uuidv7(), lineNo: i + 1, orderLineId: ol.id, productId: ol.productId, uomCode: ol.uomCode, factor: ol.factor, qty: Quantity.of(l.qty).toString() };
      });
      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'DO', branchId: so.branchId, date: toDate(dto.deliveryDate) });
      await tx.delivery.create({ data: { id, companyId: actor.companyId, docNo, orderId: so.id, customerId: so.customerId, warehouseId: so.warehouseId, status: 'DRAFT', deliveryDate: toDate(dto.deliveryDate), notes: dto.notes ?? null, createdBy: actor.userId, lines: { create: lines } } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'sales.delivery', entityId: id, after: { docNo, order: so.docNo } });
      return this.load(tx, actor, id);
    });
  }

  /** Departure: goods leave the reserved racks & batches (top up the reservation if a rejection freed it). */
  depart(actor: Actor, id: string): Promise<DeliveryDto> {
    return this.prisma.tx(
      async (tx) => {
        const d = await this.lockDelivery(tx, actor, id);
        if (d.status !== 'DRAFT') throw new DomainError('SAL_DELIVERY_STATE_CONFLICT', 'Surat jalan sudah berangkat');
        const so = await this.orders.lock(tx, actor, d.orderId);
        await this.scope.warehouse(tx, actor, so.warehouseId);
        const issue: (ReservedPick & { deliveryLineId: string })[] = [];
        for (const dl of d.lines) {
          const ol = so.lines.find((x) => x.id === dl.orderLineId)!;
          let need = Quantity.of(dl.qty.toString()).toBase(dl.factor.toString());
          const reserved = ol.reservations.reduce((s, r) => s.plus(r.qtyBase.toString()), Quantity.zero());
          if (reserved.lessThan(need)) {
            const extra = await this.scope.inventory.reserve(tx, actor, { warehouseId: so.warehouseId, items: [{ productId: ol.productId, qtyBase: need.minus(reserved).toString() }] });
            for (const p of extra) {
              const r = await tx.soReservation.create({ data: { id: uuidv7(), orderLineId: ol.id, locationId: p.locationId, batchId: p.batchId, qtyBase: p.qtyBase } });
              ol.reservations.push(r);
            }
          }
          for (const r of ol.reservations) {
            if (!need.isPositive()) break;
            const take = Quantity.min(need, Quantity.of(r.qtyBase.toString()));
            if (!take.isPositive()) continue;
            issue.push({ deliveryLineId: dl.id, productId: ol.productId, locationId: r.locationId, batchId: r.batchId, qtyBase: take.toString() });
            const left = Quantity.of(r.qtyBase.toString()).minus(take);
            if (left.isPositive()) await tx.soReservation.update({ where: { id: r.id }, data: { qtyBase: left.toString() } });
            else await tx.soReservation.delete({ where: { id: r.id } });
            need = need.minus(take);
          }
          await tx.salesOrderLine.update({ where: { id: ol.id }, data: { qtyShipped: Quantity.of(ol.qtyShipped.toString()).plus(dl.qty.toString()).toString() } });
          ol.qtyShipped = Quantity.of(ol.qtyShipped.toString()).plus(dl.qty.toString()).toString() as never;
        }
        const posted = await this.scope.inventory.issueReserved(tx, actor, { movementType: 'DO', sourceType: 'DELIVERY', sourceId: d.id, sourceNo: d.docNo, picks: issue });
        // Remember what left from where at which cost (rejections come back the same way).
        for (const dl of d.lines) {
          const mine = issue.map((p, i) => ({ p, posted: posted.lines[i]! })).filter((x) => x.p.deliveryLineId === dl.id);
          const picks: Pick[] = mine.map((x) => ({ productId: x.p.productId, locationId: x.p.locationId, batchId: x.posted.batchId, qtyBase: x.p.qtyBase, unitCost: x.posted.unitCost }));
          const qtyBase = picks.reduce((s, p) => s.plus(p.qtyBase), Quantity.zero());
          const cost = picks.reduce((s, p) => s.plus(Money.of(p.qtyBase).times(p.unitCost)), Money.zero());
          await tx.deliveryLine.update({ where: { id: dl.id }, data: { picks: picks as unknown as Prisma.InputJsonValue, unitCostBase: qtyBase.isPositive() ? cost.dividedBy(qtyBase.toString()).raw.toDecimalPlaces(4).toFixed(4) : '0' } });
        }
        await tx.delivery.update({ where: { id }, data: { status: 'IN_TRANSIT', departedAt: new Date() } });
        await tx.salesOrder.update({ where: { id: so.id }, data: { status: soStatusAfterDelivery(so.lines.map((l) => ({ qty: l.qty.toString(), qtyShipped: l.qtyShipped.toString() }))), version: { increment: 1 } } });
        await this.audit.record(tx, actor, { action: 'DEPART', entity: 'sales.delivery', entityId: id, after: { docNo: d.docNo, value: posted.value } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  /** Customer received (part of) it: rejected goods come back to staging; the invoice is made from what was accepted. */
  confirm(actor: Actor, id: string, dto: DeliveryConfirmInput & { lines: { deliveryLineId: string; qtyAccepted: string }[] }): Promise<DeliveryDto> {
    return this.prisma.tx(
      async (tx) => {
        const d = await this.lockDelivery(tx, actor, id);
        if (d.status !== 'IN_TRANSIT') throw new DomainError('SAL_DELIVERY_STATE_CONFLICT', 'Surat jalan belum berangkat atau sudah dikonfirmasi');
        const so = await this.orders.lock(tx, actor, d.orderId);
        const today = jakartaToday();
        await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, today);
        const accepted = new Map(dto.lines.map((l) => [l.deliveryLineId, Quantity.of(String(l.qtyAccepted ?? 0))]));
        const back: { productId: string; locationId: string; batchId: string | null; qtyBase: string; unitCost: string }[] = [];
        const rtwLoc = await this.scope.inventory.returnLocation(tx, actor, so.warehouseId, 'GOOD');
        for (const dl of d.lines) {
          const acc = accepted.get(dl.id) ?? Quantity.of(dl.qty.toString());
          if (acc.isNegative() || acc.greaterThan(dl.qty.toString())) throw new DomainError('SAL_ACCEPTED_INVALID', `Baris ${dl.lineNo}: diterima 0 – ${Quantity.of(dl.qty.toString()).toString()}`);
          const rejected = Quantity.of(dl.qty.toString()).minus(acc);
          await tx.deliveryLine.update({ where: { id: dl.id }, data: { qtyAccepted: acc.toString(), qtyRejected: rejected.toString() } });
          const ol = so.lines.find((x) => x.id === dl.orderLineId)!;
          // Rejected qty can be shipped again later; accepted qty is final.
          await tx.salesOrderLine.update({ where: { id: ol.id }, data: { qtyAccepted: Quantity.of(ol.qtyAccepted.toString()).plus(acc).toString(), qtyShipped: Quantity.of(ol.qtyShipped.toString()).minus(rejected).toString() } });
          ol.qtyShipped = Quantity.of(ol.qtyShipped.toString()).minus(rejected).toString() as never;
          // Give back the last picks first (same batch, same cost).
          let rest = rejected.toBase(dl.factor.toString());
          for (const p of [...((dl.picks as Pick[] | null) ?? [])].reverse()) {
            if (!rest.isPositive()) break;
            const take = Quantity.min(rest, Quantity.of(p.qtyBase));
            back.push({ productId: p.productId, locationId: rtwLoc, batchId: p.batchId, qtyBase: take.toString(), unitCost: p.unitCost });
            rest = rest.minus(take);
          }
        }
        if (back.length) await this.scope.inventory.receiveAtCost(tx, actor, { movementType: 'RTW', sourceType: 'DELIVERY', sourceId: d.id, sourceNo: d.docNo, lines: back });

        const fresh = await tx.deliveryLine.findMany({ where: { deliveryId: id }, orderBy: { lineNo: 'asc' } });
        const outcome = deliveryOutcome(fresh.map((l) => ({ qty: l.qty.toString(), qtyAccepted: l.qtyAccepted.toString() })));
        let invoiceId: string | null = null;
        if (outcome !== 'REJECTED') invoiceId = await this.invoice(tx, actor, d.id, d.docNo, so, fresh, today);
        await tx.delivery.update({ where: { id }, data: { status: outcome, receivedAt: new Date(), receiverName: dto.receiverName, notes: dto.notes ?? d.notes, invoiceId } });
        await tx.salesOrder.update({ where: { id: so.id }, data: { status: soStatusAfterDelivery(so.lines.map((l) => ({ qty: l.qty.toString(), qtyShipped: l.qtyShipped.toString() }))), version: { increment: 1 } } });
        await this.audit.record(tx, actor, { action: 'CONFIRM', entity: 'sales.delivery', entityId: id, after: { docNo: d.docNo, outcome } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  /** SAL-R05: invoice from accepted qty; due = invoice date + customer term. */
  private async invoice(tx: Tx, actor: Actor, deliveryId: string, deliveryNo: string, so: Awaited<ReturnType<OrdersService['lock']>>, dls: Prisma.DeliveryLineGetPayload<object>[], date: string): Promise<string> {
    const c = await this.scope.customer(tx, actor, so.customerId);
    const lines = dls
      .filter((l) => Quantity.of(l.qtyAccepted.toString()).isPositive())
      .map((l, i) => {
        const ol = so.lines.find((x) => x.id === l.orderLineId)!;
        return {
          id: uuidv7(),
          lineNo: i + 1,
          orderLineId: ol.id,
          productId: l.productId,
          uomCode: l.uomCode,
          factor: l.factor,
          qty: l.qtyAccepted.toString(),
          netPrice: ol.netPrice.toString(),
          amount: lineAmount(ol.netPrice.toString(), l.qtyAccepted.toString()),
          isBonus: ol.isBonus,
          unitCostBase: l.unitCostBase.toString(),
        };
      });
    const t = totals(lines.map((l) => l.amount), { vatRate: so.vatRate.toString(), pricesIncludeVat: so.pricesIncludeVat });
    const cost = lines.reduce((s, l) => s.plus(Money.of(Quantity.of(l.qty).toBase(l.factor.toString()).toString()).times(l.unitCostBase)), Money.zero()).round();
    const id = uuidv7();
    const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'SI', branchId: so.branchId, date: toDate(date) });
    const due = dueDate(date, c.paymentTermDays);
    await tx.salesInvoice.create({
      data: { id, companyId: actor.companyId, docNo, customerId: c.id, orderId: so.id, deliveryId, branchId: so.branchId, salesmanId: so.salesmanId, invoiceDate: toDate(date), dueDate: toDate(due), vatRate: so.vatRate, ...t, costAmount: cost.toString(), createdBy: actor.userId, lines: { create: lines } },
    });
    await tx.arItem.create({ data: { id: uuidv7(), companyId: actor.companyId, customerId: c.id, kind: 'INVOICE', sourceId: id, docNo, docDate: toDate(date), dueDate: toDate(due), amount: t.total, branchId: so.branchId, salesmanId: so.salesmanId } });
    await this.outbox.add(
      tx,
      makeEvent<SalesMoneyPayload>(actor, {
        type: SalesEvents.InvoicePosted,
        branchId: so.branchId,
        aggregate: { type: 'SalesInvoice', id, documentNo: docNo },
        summary: { customer: c.code, total: t.total, delivery: deliveryNo },
        payload: { documentId: id, docNo, customerId: c.id, customerName: c.name, branchId: so.branchId, date, subtotal: t.subtotal, vatAmount: t.vatAmount, total: t.total },
      }),
    );
    return id;
  }

  async cancel(actor: Actor, id: string): Promise<DeliveryDto> {
    return this.prisma.tx(async (tx) => {
      const d = await this.lockDelivery(tx, actor, id);
      if (d.status !== 'DRAFT') throw new DomainError('SAL_DELIVERY_STATE_CONFLICT', 'Hanya surat jalan draf yang bisa dibatalkan');
      await tx.delivery.update({ where: { id }, data: { status: 'CANCELLED' } });
      return this.load(tx, actor, id);
    });
  }

  private async lockDelivery(tx: Tx, actor: Actor, id: string) {
    await tx.$queryRaw`SELECT id FROM sales.deliveries WHERE id = ${id}::uuid FOR UPDATE`;
    const d = await tx.delivery.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!d) throw new DomainError('SAL_DELIVERY_NOT_FOUND', 'Surat jalan tidak ditemukan');
    await this.scope.customer(tx, actor, d.customerId);
    return d;
  }

  // ── Queries ──
  async list(actor: Actor, q: SalesListQuery & { orderId?: string }): Promise<Paginated<DeliverySummaryDto>> {
    const own = await this.scope.customerFilter(this.prisma, actor);
    const where: Prisma.DeliveryWhereInput = {
      companyId: actor.companyId,
      ...(own ? { customerId: { in: own } } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.orderId ? { orderId: q.orderId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const total = await this.prisma.delivery.count({ where });
    const rows = await this.prisma.delivery.findMany({ where, orderBy: [{ deliveryDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { lines: true } } } });
    const ctx = await this.context(this.prisma, actor, rows);
    return { data: rows.map((r) => ({ ...this.header(r, ctx), lineCount: r._count.lines })), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  get(actor: Actor, id: string): Promise<DeliveryDto> {
    return this.load(this.prisma, actor, id);
  }

  private async context(db: Db, actor: Actor, rows: { orderId: string; customerId: string; warehouseId: string; createdBy: string; invoiceId: string | null }[]) {
    const customers = await this.scope.partners.customers(db, actor.companyId, rows.map((r) => r.customerId));
    const whs = await this.scope.org.warehouses(db, actor.companyId, rows.map((r) => r.warehouseId));
    const names = await this.scope.names(db, actor.companyId, rows.map((r) => r.createdBy));
    const orders = await db.salesOrder.findMany({ where: { id: { in: rows.map((r) => r.orderId) } }, select: { id: true, docNo: true } });
    const invoices = await db.salesInvoice.findMany({ where: { id: { in: rows.map((r) => r.invoiceId).filter((x): x is string => !!x) } }, select: { id: true, docNo: true } });
    return { customers, whs, names, orders, invoices };
  }

  private header(r: Prisma.DeliveryGetPayload<object>, ctx: Awaited<ReturnType<DeliveriesService['context']>>): Omit<DeliveryDto, 'lines'> {
    const w = ctx.whs.get(r.warehouseId);
    return {
      id: r.id,
      docNo: r.docNo,
      order: ctx.orders.find((o) => o.id === r.orderId) ?? { id: r.orderId, docNo: '?' },
      customer: ref(ctx.customers.get(r.customerId), r.customerId),
      warehouse: w ? { id: w.id, code: w.code, name: w.name } : { id: r.warehouseId, code: '?', name: '?' },
      status: r.status as DeliveryStatus,
      deliveryDate: dateOnly(r.deliveryDate),
      departedAt: r.departedAt?.toISOString() ?? null,
      receivedAt: r.receivedAt?.toISOString() ?? null,
      receiverName: r.receiverName,
      notes: r.notes,
      invoice: ctx.invoices.find((i) => i.id === r.invoiceId) ?? null,
      createdBy: ctx.names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
    };
  }

  private async load(db: Db, actor: Actor, id: string): Promise<DeliveryDto> {
    const r = await db.delivery.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('SAL_DELIVERY_NOT_FOUND', 'Surat jalan tidak ditemukan');
    await this.scope.customer(db, actor, r.customerId);
    const ctx = await this.context(db, actor, [r]);
    const prods = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const ols = await db.salesOrderLine.findMany({ where: { id: { in: r.lines.map((l) => l.orderLineId) } }, select: { id: true, isBonus: true } });
    const picks = r.lines.flatMap((l) => ((l.picks as Pick[] | null) ?? []).map((p) => p));
    const locs = await this.scope.org.locations(db, actor.companyId, picks.map((p) => p.locationId));
    const batches = await db.batch.findMany({ where: { id: { in: picks.map((p) => p.batchId) } }, select: { id: true, batchNo: true, expiryDate: true } });
    return {
      ...this.header(r, ctx),
      lines: r.lines.map((l) => {
        const p = prods.get(l.productId);
        return {
          id: l.id,
          lineNo: l.lineNo,
          product: p ? { id: p.id, code: p.code, name: p.name, baseUom: p.baseUom } : { id: l.productId, code: '?', name: '?', baseUom: '' },
          uomCode: l.uomCode,
          qty: l.qty.toString(),
          qtyAccepted: l.qtyAccepted.toString(),
          qtyRejected: l.qtyRejected.toString(),
          isBonus: ols.find((o) => o.id === l.orderLineId)?.isBonus ?? false,
          picks: ((l.picks as Pick[] | null) ?? []).map((x) => {
            const b = batches.find((y) => y.id === x.batchId);
            return { location: locs.get(x.locationId)?.code ?? '?', batchNo: b?.batchNo ?? null, expiryDate: b?.expiryDate ? dateOnly(b.expiryDate) : null, qtyBase: x.qtyBase };
          }),
        };
      }),
    };
  }
}
