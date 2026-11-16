import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { Paginated, SalesListQuery, SalesReturnDto, SalesReturnInput, SalesReturnReceiveInput, SalesReturnStatus } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { lineAmount, totals } from '../domain/sales.js';
import { SalesEvents, type SalesMoneyPayload } from '../public/events.js';
import { ReceivablesService } from './receivables.service.js';
import { SalesScope, type Db, jakartaToday, ref, toDate } from './support.js';

type Pick = { batchId: string; qtyBase: string };

/** Sales returns (Q4 B): from an invoice → sales manager → warehouse checks → stock in + credit note. */
@Injectable()
export class SalesReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly receivables: ReceivablesService,
    private readonly scope: SalesScope,
  ) {}

  create(actor: Actor, dto: SalesReturnInput & { lines: { invoiceLineId: string; qty: string }[] }): Promise<SalesReturnDto> {
    return this.prisma.tx(async (tx) => {
      const inv = await tx.salesInvoice.findFirst({ where: { id: dto.invoiceId, companyId: actor.companyId }, include: { lines: true } });
      if (!inv) throw new DomainError('SAL_INVOICE_NOT_FOUND', 'Faktur tidak ditemukan');
      const c = await this.scope.customer(tx, actor, inv.customerId);
      await tx.$queryRaw`SELECT id FROM sales.sales_invoice_lines WHERE invoice_id = ${inv.id}::uuid ORDER BY id FOR UPDATE`;
      const so = await tx.salesOrder.findUniqueOrThrow({ where: { id: inv.orderId }, select: { warehouseId: true, pricesIncludeVat: true } });
      const lines = dto.lines.map((l, i) => {
        const il = inv.lines.find((x) => x.id === l.invoiceLineId);
        if (!il) throw new DomainError('SAL_INVOICE_LINE_NOT_FOUND', 'Baris faktur tidak ditemukan');
        const left = Quantity.of(il.qty.toString()).minus(il.qtyReturned.toString());
        if (Quantity.of(l.qty).greaterThan(left)) throw new DomainError('SAL_OVER_RETURN', `Baris ${il.lineNo}: maksimal ${left.toString()} ${il.uomCode}`);
        return { id: uuidv7(), lineNo: i + 1, invoiceLineId: il.id, productId: il.productId, uomCode: il.uomCode, factor: il.factor, qty: Quantity.of(l.qty).toString(), netPrice: il.netPrice, amount: lineAmount(il.netPrice.toString(), String(l.qty)), unitCostBase: il.unitCostBase };
      });
      for (const l of lines) {
        const il = inv.lines.find((x) => x.id === l.invoiceLineId)!;
        await tx.salesInvoiceLine.update({ where: { id: il.id }, data: { qtyReturned: Quantity.of(il.qtyReturned.toString()).plus(l.qty).toString() } });
        il.qtyReturned = Quantity.of(il.qtyReturned.toString()).plus(l.qty).toString() as never;
      }
      const t = totals(lines.map((l) => l.amount), { vatRate: inv.vatRate.toString(), pricesIncludeVat: so.pricesIncludeVat });
      const cost = lines.reduce((s, l) => s.plus(Money.of(Quantity.of(l.qty).toBase(l.factor.toString()).toString()).times(l.unitCostBase.toString())), Money.zero()).round();
      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'SRT', branchId: inv.branchId, date: toDate(jakartaToday()) });
      await tx.salesReturn.create({ data: { id, companyId: actor.companyId, docNo, customerId: c.id, invoiceId: inv.id, warehouseId: so.warehouseId, status: 'PENDING_APPROVAL', reason: dto.reason, notes: dto.notes ?? null, ...t, costAmount: cost.toString(), createdBy: actor.userId, lines: { create: lines } } });
      const r = await this.approvals.submit(tx, actor, { docType: 'SRT', docId: id, docNo, amount: t.total, branchId: inv.branchId, summary: { title: `Retur ${c.code} — ${c.name}`, lines: [{ label: 'Faktur', value: inv.docNo }, { label: 'Alasan', value: dto.reason }] } });
      if (r.status === 'AUTO_APPROVED') await tx.salesReturn.update({ where: { id }, data: { status: 'APPROVED' } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'sales.return', entityId: id, after: { docNo, invoice: inv.docNo, total: t.total } });
      return this.load(tx, actor, id);
    });
  }

  /** Approval outcome: approved → wait for the goods; rejected → the invoice lines can be returned again. */
  async decided(tx: Tx, actor: Actor, id: string, approved: boolean): Promise<void> {
    await tx.$queryRaw`SELECT id FROM sales.sales_returns WHERE id = ${id}::uuid FOR UPDATE`;
    const r = await tx.salesReturn.findUnique({ where: { id }, include: { lines: true } });
    if (!r || r.status !== 'PENDING_APPROVAL') return;
    if (approved) {
      await tx.salesReturn.update({ where: { id }, data: { status: 'APPROVED' } });
      return;
    }
    for (const l of r.lines) {
      const il = await tx.salesInvoiceLine.findUniqueOrThrow({ where: { id: l.invoiceLineId } });
      const next = Quantity.of(il.qtyReturned.toString()).minus(l.qty.toString());
      await tx.salesInvoiceLine.update({ where: { id: il.id }, data: { qtyReturned: next.isNegative() ? '0' : next.toString() } });
    }
    await tx.salesReturn.update({ where: { id }, data: { status: 'REJECTED' } });
  }

  /** Warehouse receives & checks: good → staging, damaged → quarantine; credit note; journals via events. */
  receive(actor: Actor, id: string, dto: SalesReturnReceiveInput & { lines: { lineId: string; qtyGood: string; qtyDamaged: string }[] }): Promise<SalesReturnDto> {
    return this.prisma.tx(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM sales.sales_returns WHERE id = ${id}::uuid FOR UPDATE`;
        const r = await tx.salesReturn.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
        if (!r) throw new DomainError('SAL_RETURN_NOT_FOUND', 'Retur tidak ditemukan');
        if (r.status !== 'APPROVED') throw new DomainError('SAL_RETURN_STATE_CONFLICT', r.status === 'PENDING_APPROVAL' ? 'Retur belum disetujui Manajer Penjualan' : 'Retur sudah diproses');
        await this.scope.warehouse(tx, actor, r.warehouseId);
        const today = jakartaToday();
        await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, today);
        const inv = await tx.salesInvoice.findUniqueOrThrow({ where: { id: r.invoiceId } });
        const good = await this.scope.inventory.returnLocation(tx, actor, r.warehouseId, 'GOOD');
        const bad = await this.scope.inventory.returnLocation(tx, actor, r.warehouseId, 'DAMAGED');
        const stock: { productId: string; locationId: string; batchId: string | null; qtyBase: string; unitCost: string }[] = [];
        for (const l of r.lines) {
          const d = dto.lines.find((x) => x.lineId === l.id);
          const g = Quantity.of(String(d?.qtyGood ?? 0));
          const dmg = Quantity.of(String(d?.qtyDamaged ?? 0));
          if (!g.plus(dmg).equals(l.qty.toString())) throw new DomainError('SAL_RETURN_QTY_MISMATCH', `Baris ${l.lineNo}: baik + rusak harus ${Quantity.of(l.qty.toString()).toString()} ${l.uomCode}`);
          await tx.salesReturnLine.update({ where: { id: l.id }, data: { qtyGood: g.toString(), qtyDamaged: dmg.toString() } });
          // Same batch as it left (the delivery's first pick of that product).
          const il = await tx.salesInvoiceLine.findUniqueOrThrow({ where: { id: l.invoiceLineId } });
          const dl = await tx.deliveryLine.findFirst({ where: { deliveryId: inv.deliveryId, orderLineId: il.orderLineId } });
          const batchId = ((dl?.picks as Pick[] | null) ?? [])[0]?.batchId ?? null;
          for (const [q, loc] of [[g, good], [dmg, bad]] as const) {
            if (q.isPositive()) stock.push({ productId: l.productId, locationId: loc, batchId, qtyBase: q.toBase(l.factor.toString()).toString(), unitCost: l.unitCostBase.toString() });
          }
        }
        if (stock.length) await this.scope.inventory.receiveAtCost(tx, actor, { movementType: 'SRT', sourceType: 'SALES_RETURN', sourceId: r.id, sourceNo: r.docNo, lines: stock });
        // Credit note: offsets its invoice while open, else stays as the customer's credit balance.
        const c = await this.scope.customer(tx, actor, r.customerId);
        const cnId = uuidv7();
        await tx.arItem.create({ data: { id: cnId, companyId: actor.companyId, customerId: c.id, kind: 'CREDIT_NOTE', sourceId: r.id, docNo: r.docNo, docDate: toDate(today), dueDate: toDate(today), amount: Money.zero().minus(r.total.toString()).toString(), branchId: inv.branchId, salesmanId: inv.salesmanId } });
        await this.receivables.offsetCreditNote(tx, cnId, inv.id);
        await tx.salesReturn.update({ where: { id }, data: { status: 'RECEIVED', receivedAt: clock.now(), receivedBy: actor.userId } });
        await this.outbox.add(
          tx,
          makeEvent<SalesMoneyPayload>(actor, {
            type: SalesEvents.ReturnReceived,
            branchId: inv.branchId,
            aggregate: { type: 'SalesReturn', id: r.id, documentNo: r.docNo },
            summary: { customer: c.code, total: r.total.toFixed(2) },
            payload: { documentId: r.id, docNo: r.docNo, customerId: c.id, customerName: c.name, branchId: inv.branchId, date: today, subtotal: r.subtotal.toFixed(2), vatAmount: r.vatAmount.toFixed(2), total: r.total.toFixed(2) },
          }),
        );
        await this.audit.record(tx, actor, { action: 'RECEIVE', entity: 'sales.return', entityId: id, after: { docNo: r.docNo } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  async list(actor: Actor, q: SalesListQuery): Promise<Paginated<SalesReturnDto>> {
    const own = await this.scope.customerFilter(this.prisma, actor);
    const where: Prisma.SalesReturnWhereInput = {
      companyId: actor.companyId,
      ...(own ? { customerId: { in: own } } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const total = await this.prisma.salesReturn.count({ where });
    const rows = await this.prisma.salesReturn.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, select: { id: true } });
    const out: SalesReturnDto[] = [];
    for (const r of rows) out.push(await this.load(this.prisma, actor, r.id));
    return { data: out, meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  get(actor: Actor, id: string): Promise<SalesReturnDto> {
    return this.load(this.prisma, actor, id);
  }

  private async load(db: Db, actor: Actor, id: string): Promise<SalesReturnDto> {
    const r = await db.salesReturn.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('SAL_RETURN_NOT_FOUND', 'Retur tidak ditemukan');
    const c = await this.scope.customer(db, actor, r.customerId);
    const inv = await db.salesInvoice.findUnique({ where: { id: r.invoiceId }, select: { id: true, docNo: true } });
    const w = (await this.scope.org.warehouses(db, actor.companyId, [r.warehouseId])).get(r.warehouseId);
    const prods = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const names = await this.scope.names(db, actor.companyId, [r.createdBy]);
    return {
      id: r.id,
      docNo: r.docNo,
      customer: ref(c, c.id),
      invoice: inv ?? { id: r.invoiceId, docNo: '?' },
      warehouse: w ? { id: w.id, code: w.code, name: w.name } : { id: r.warehouseId, code: '?', name: '?' },
      status: r.status as SalesReturnStatus,
      reason: r.reason,
      notes: r.notes,
      subtotal: r.subtotal.toFixed(2),
      vatAmount: r.vatAmount.toFixed(2),
      total: r.total.toFixed(2),
      createdBy: names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      receivedAt: r.receivedAt?.toISOString() ?? null,
      lines: r.lines.map((l) => ({ id: l.id, lineNo: l.lineNo, product: ref(prods.get(l.productId), l.productId), uomCode: l.uomCode, qty: l.qty.toString(), netPrice: l.netPrice.toString(), amount: l.amount.toFixed(2), qtyGood: l.qtyGood.toString(), qtyDamaged: l.qtyDamaged.toString() })),
    };
  }
}

