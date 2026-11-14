import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import { PRICE_TOLERANCE_PCT, type InvoiceDto, type InvoiceInputDto, type InvoiceStatus, type InvoiceSummaryDto, type Paginated, type PurchasingListQuery } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { assertInvoicePending } from '../domain/documents.js';
import { documentTotals, dueDate, invoiceable, lineAmount, matchLine } from '../domain/pricing.js';
import { PurchasingEvents, type PurchasingEventPayload } from '../public/events.js';
import { AccountingFacade } from '../../accounting/public/accounting.facade.js';
import { PurchasingScope, dateOnly, productRef, supplierRef, toDate } from './support.js';

/**
 * Supplier invoices (spec C9, ADR-016): many GRs/POs of one supplier, 3-way match per line,
 * approval (docType PI) only when a line does not match; due date from the supplier's term.
 */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly scope: PurchasingScope,
    private readonly periods: AccountingFacade,
  ) {}

  create(actor: Actor, dto: InvoiceInputDto): Promise<InvoiceDto> {
    return this.prisma.tx(
      async (tx) => {
        const supplier = await this.scope.supplier(tx, actor, dto.supplierId);
        await this.periods.assertPeriodOpen(tx, actor.companyId, dto.invoiceDate);
        const dup = await tx.supplierInvoice.findUnique({ where: { supplierId_supplierInvoiceNo: { supplierId: supplier.id, supplierInvoiceNo: dto.supplierInvoiceNo } } });
        if (dup) throw new DomainError('PUR_DUPLICATE_INVOICE_NO', `Tagihan ${dto.supplierInvoiceNo} dari ${supplier.code} sudah dicatat (${dup.docNo})`);
        const ids = [...new Set(dto.lines.map((l) => l.receiptLineId))];
        if (ids.length !== dto.lines.length) throw new DomainError('PUR_DUPLICATE_LINE', 'Satu baris penerimaan hanya sekali per tagihan');
        // Lock the GR lines so two invoices cannot bill the same qty.
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT l.id FROM purchasing.goods_receipt_lines l JOIN purchasing.goods_receipts r ON r.id = l.receipt_id
          WHERE l.id = ANY(${ids}::uuid[]) AND r.company_id = ${actor.companyId}::uuid AND r.supplier_id = ${supplier.id}::uuid
          ORDER BY l.id FOR UPDATE OF l`;
        if (locked.length !== ids.length) throw new DomainError('PUR_RECEIPT_LINE_NOT_FOUND', 'Baris penerimaan tidak ditemukan untuk supplier ini');
        const grLines = await tx.goodsReceiptLine.findMany({ where: { id: { in: ids } }, include: { receipt: { select: { warehouseId: true } } } });
        const whIds = await this.scope.accessibleWarehouseIds(tx, actor);
        if (grLines.some((g) => !whIds.includes(g.receipt.warehouseId))) throw new DomainError('PUR_WAREHOUSE_FORBIDDEN', 'Ada penerimaan di gudang yang tidak bisa Anda akses');
        const vat = await this.scope.vatPolicy(tx, actor.companyId);

        let mismatches = 0;
        const lines = dto.lines.map((l, i) => {
          const g = grLines.find((x) => x.id === l.receiptLineId)!;
          const open = invoiceable({ qtyAccepted: g.qtyAccepted.toString(), qtyQuarantine: g.qtyQuarantine.toString(), qtyReturned: g.qtyReturned.toString(), qtyInvoiced: g.qtyInvoiced.toString() });
          const mismatch = matchLine({ invoiceNet: l.netPrice, poNet: g.netPrice.toString(), qty: l.qty, invoiceable: open, tolerancePct: PRICE_TOLERANCE_PCT });
          if (mismatch) mismatches++;
          return {
            id: uuidv7(),
            lineNo: i + 1,
            receiptLineId: g.id,
            productId: g.productId,
            uomCode: g.uomCode,
            qty: Quantity.of(l.qty).toString(),
            netPrice: Money.of(l.netPrice).raw.toDecimalPlaces(4).toFixed(4),
            amount: lineAmount(l.netPrice, l.qty),
            poNetPrice: g.netPrice,
            mismatch,
          };
        });
        for (const l of lines) {
          const g = grLines.find((x) => x.id === l.receiptLineId)!;
          await tx.goodsReceiptLine.update({ where: { id: g.id }, data: { qtyInvoiced: Quantity.of(g.qtyInvoiced.toString()).plus(l.qty).toString() } });
        }
        // Supplier invoices are DPP-based; VAT added at the company rate (input VAT, ADR-015).
        const totals = documentTotals(lines.map((l) => l.amount), { vatRate: vat.vatRate, pricesIncludeVat: false });
        const id = uuidv7();
        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PI', branchId: null, date: clock.now() });
        const due = dto.dueDate ?? dueDate(dto.invoiceDate, supplier.paymentTermDays);
        await tx.supplierInvoice.create({
          data: {
            id,
            companyId: actor.companyId,
            docNo,
            supplierId: supplier.id,
            supplierInvoiceNo: dto.supplierInvoiceNo,
            taxInvoiceNo: dto.taxInvoiceNo,
            invoiceDate: toDate(dto.invoiceDate),
            dueDate: toDate(due),
            status: mismatches ? 'PENDING_APPROVAL' : 'READY',
            vatRate: vat.vatRate,
            ...totals,
            mismatchCount: mismatches,
            notes: dto.notes,
            createdBy: actor.userId,
            decidedAt: mismatches ? null : clock.now(),
            lines: { create: lines },
          },
        });
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'purchasing.invoice', entityId: id, after: { docNo, supplier: supplier.code, supplierInvoiceNo: dto.supplierInvoiceNo, total: totals.total, mismatches } });
        if (mismatches) {
          const r = await this.approvals.submit(tx, actor, {
            docType: 'PI',
            docId: id,
            docNo,
            amount: totals.total,
            branchId: null,
            summary: {
              title: `Tagihan ${supplier.code} ${dto.supplierInvoiceNo} — ${mismatches} baris tidak cocok`,
              lines: [
                { label: 'Total', value: Money.of(totals.total).format() },
                ...lines.filter((l) => l.mismatch).slice(0, 5).map((l) => ({ label: `Baris ${l.lineNo}`, value: l.mismatch! })),
              ],
            },
          });
          if (r.status === 'AUTO_APPROVED') await this.decided(tx, actor, id, true);
        } else {
          await this.ready(tx, actor, id);
        }
        return this.load(tx, actor, id);
      },
      { timeoutMs: 30_000 },
    );
  }

  /** Approval outcome for a mismatching invoice. Idempotent. */
  async decided(tx: Tx, actor: Actor, id: string, approved: boolean): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM purchasing.supplier_invoices WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return;
    const inv = await tx.supplierInvoice.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    if (inv.status !== 'PENDING_APPROVAL') return;
    assertInvoicePending(inv.status as InvoiceStatus);
    if (approved) {
      await tx.supplierInvoice.update({ where: { id }, data: { status: 'READY', decidedAt: clock.now() } });
      await this.ready(tx, actor, id);
    } else {
      for (const l of inv.lines) {
        const g = await tx.goodsReceiptLine.findUniqueOrThrow({ where: { id: l.receiptLineId } });
        const next = Quantity.of(g.qtyInvoiced.toString()).minus(l.qty.toString());
        await tx.goodsReceiptLine.update({ where: { id: g.id }, data: { qtyInvoiced: next.isNegative() ? '0' : next.toString() } });
      }
      await tx.supplierInvoice.update({ where: { id }, data: { status: 'REJECTED', decidedAt: clock.now() } });
    }
    await this.audit.record(tx, actor, { action: approved ? 'APPROVE' : 'REJECT', entity: 'purchasing.invoice', entityId: id, after: { docNo: inv.docNo } });
  }

  async list(actor: Actor, q: PurchasingListQuery): Promise<Paginated<InvoiceSummaryDto>> {
    const where: Prisma.SupplierInvoiceWhereInput = {
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { supplierInvoiceNo: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.supplierInvoice.count({ where }),
      this.prisma.supplierInvoice.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { lines: true } } } }),
    ]);
    const sups = await this.scope.partners.suppliers(this.prisma, actor.companyId, rows.map((r) => r.supplierId));
    const names = await this.scope.users.names(this.prisma, actor.companyId, rows.map((r) => r.createdBy));
    return {
      data: rows.map((r) => ({ ...this.header(r, sups, names), lineCount: r._count.lines })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<InvoiceDto> {
    return this.load(this.prisma, actor, id);
  }

  // ── internals ────────────────────────────────────────────────────────────
  private async ready(tx: Tx, actor: Actor, id: string) {
    const inv = await tx.supplierInvoice.findUniqueOrThrow({ where: { id } });
    await this.outbox.add(
      tx,
      makeEvent<PurchasingEventPayload>(actor, {
        type: PurchasingEvents.SupplierInvoiceReady,
        aggregate: { type: 'SupplierInvoice', id, documentNo: inv.docNo },
        summary: { total: inv.total.toFixed(2), dueDate: dateOnly(inv.dueDate) },
        payload: {
          documentId: id,
          docNo: inv.docNo,
          supplierId: inv.supplierId,
          value: inv.subtotal.toFixed(2),
          vatAmount: inv.vatAmount.toFixed(2),
          total: inv.total.toFixed(2),
          dueDate: dateOnly(inv.dueDate)!,
        },
      }),
    );
  }

  private header(r: Prisma.SupplierInvoiceGetPayload<object>, sups: Map<string, { id: string; code: string; name: string }>, names: Map<string, string>): Omit<InvoiceDto, 'lines'> {
    return {
      id: r.id,
      docNo: r.docNo,
      status: r.status as InvoiceStatus,
      supplier: supplierRef(sups.get(r.supplierId) as never, r.supplierId),
      supplierInvoiceNo: r.supplierInvoiceNo,
      taxInvoiceNo: r.taxInvoiceNo,
      invoiceDate: dateOnly(r.invoiceDate)!,
      dueDate: dateOnly(r.dueDate)!,
      vatRate: r.vatRate.toString(),
      subtotal: r.subtotal.toFixed(2),
      vatAmount: r.vatAmount.toFixed(2),
      total: r.total.toFixed(2),
      mismatchCount: r.mismatchCount,
      notes: r.notes,
      createdBy: names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
    };
  }

  private async load(db: Tx | PrismaService, actor: Actor, id: string): Promise<InvoiceDto> {
    const r = await db.supplierInvoice.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('PUR_INVOICE_NOT_FOUND', 'Tagihan tidak ditemukan');
    const sups = await this.scope.partners.suppliers(db, actor.companyId, [r.supplierId]);
    const names = await this.scope.users.names(db, actor.companyId, [r.createdBy]);
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const grLines = await db.goodsReceiptLine.findMany({
      where: { id: { in: r.lines.map((l) => l.receiptLineId) } },
      select: { id: true, receipt: { select: { docNo: true, orderId: true } } },
    });
    const orders = await db.purchaseOrder.findMany({ where: { id: { in: grLines.map((g) => g.receipt.orderId) } }, select: { id: true, docNo: true } });
    return {
      ...this.header(r, sups, names),
      lines: r.lines.map((l) => {
        const g = grLines.find((x) => x.id === l.receiptLineId);
        return {
          lineNo: l.lineNo,
          receiptLineId: l.receiptLineId,
          receiptDocNo: g?.receipt.docNo ?? '?',
          orderDocNo: orders.find((o) => o.id === g?.receipt.orderId)?.docNo ?? '?',
          product: productRef(products.get(l.productId), l.productId),
          uomCode: l.uomCode,
          qty: l.qty.toFixed(4),
          netPrice: l.netPrice.toFixed(4),
          amount: l.amount.toFixed(2),
          poNetPrice: l.poNetPrice.toFixed(4),
          mismatch: l.mismatch,
        };
      }),
    };
  }
}

