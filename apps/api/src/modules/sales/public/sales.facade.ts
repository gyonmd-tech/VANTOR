import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import type { ReceiptMethod } from '@vantor/contracts';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { DeliveriesService, type PickPlanLine } from '../application/deliveries.service.js';
import { ReceivablesService } from '../application/receivables.service.js';
import { OrdersService } from '../application/orders.service.js';
import { dueDate } from '../domain/sales.js';

type Db = Tx | PrismaService;
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

export type { PickPlanLine } from '../application/deliveries.service.js';
export type DeliveryBrief = {
  id: string;
  docNo: string;
  status: string;
  order: { id: string; docNo: string };
  customerId: string;
  warehouseId: string;
  branchId: string;
  deliveryDate: string;
  pickedAt: Date | null;
  pickListId: string | null;
  tripId: string | null;
  invoiceId: string | null;
  vatRate: string;
  pricesIncludeVat: boolean;
  lines: { id: string; lineNo: number; productId: string; uomCode: string; factor: string; qty: string; qtyAccepted: string; netPrice: string; isBonus: boolean }[];
};
export type ReturnBrief = { id: string; docNo: string; status: string; customerId: string; warehouseId: string; createdAt: Date; lines: { productId: string; uomCode: string; factor: string; qty: string }[] };
export type DriverReceiptInput = {
  customerId: string;
  method: Extract<ReceiptMethod, 'CASH' | 'GIRO'>;
  amount: string;
  receiptDate: string;
  /** Pay exactly this invoice (COD); otherwise the oldest open invoices first. */
  invoiceId?: string | null;
  giroNo?: string | null;
  giroBank?: string | null;
  giroDueDate?: string | null;
  notes?: string | null;
  driver: { employeeId: string; name: string; cashAccountId: string };
};

/**
 * What other modules may ask the sales module: Accounting (AR reconciliation at close) and
 * Distribution (M6, ADR-022/024: picking, trips, proof of delivery, driver collections).
 * Commands run INSIDE the caller's transaction.
 */
@Injectable()
export class SalesFacade {
  constructor(
    private readonly deliveries: DeliveriesService,
    private readonly receivables: ReceivablesService,
    private readonly orders: OrdersService,
  ) {}

  // ── POS bon (M7, ADR-026 §3) ──
  /** Exposure (open AR + confirmed SOs not invoiced) and the oldest overdue days — SAL-R02/R03. */
  creditExposure(db: Db, companyId: string, customerId: string): Promise<{ exposure: string; overdueDays: number }> {
    return this.orders.credit(db, companyId, customerId);
  }

  /** The unpaid part of a register sale becomes an AR invoice item (journal comes with the session summary). */
  async recordPosCredit(tx: Tx, input: { companyId: string; customerId: string; saleId: string; docNo: string; date: string; termDays: number; amount: string; branchId: string; salesmanId: string | null }): Promise<{ dueDate: string }> {
    const due = dueDate(input.date, input.termDays);
    await tx.arItem.create({ data: { id: uuidv7(), companyId: input.companyId, customerId: input.customerId, kind: 'INVOICE', sourceId: input.saleId, docNo: input.docNo, docDate: new Date(`${input.date}T00:00:00Z`), dueDate: new Date(`${due}T00:00:00Z`), amount: Money.of(input.amount).round().toString(), branchId: input.branchId, salesmanId: input.salesmanId } });
    return { dueDate: due };
  }

  /** A return of goods taken on bon reduces the customer's AR (credit note, ADR-020). */
  async recordPosCreditNote(tx: Tx, input: { companyId: string; customerId: string; returnId: string; docNo: string; date: string; amount: string; branchId: string }): Promise<void> {
    const d = new Date(`${input.date}T00:00:00Z`);
    await tx.arItem.create({ data: { id: uuidv7(), companyId: input.companyId, customerId: input.customerId, kind: 'CREDIT_NOTE', sourceId: input.returnId, docNo: input.docNo, docDate: d, dueDate: d, amount: Money.zero().minus(Money.of(input.amount).round()).toString(), branchId: input.branchId } });
  }

  /** AR sub-ledger outstanding as of a date: Σ AR items dated ≤ asOf − Σ receipts dated ≤ asOf. */
  /** M11 v0.12.3 (Q8): invoiced revenue excl. VAT per salesman (user id) in [from, to], less returns received in the period. */
  async revenueBySalesman(db: Db, companyId: string, from: string, to: string): Promise<Map<string, string>> {
    const rows = await db.$queryRaw<{ user_id: string; v: string }[]>`
      SELECT user_id::text, SUM(v)::text AS v FROM (
        SELECT salesman_id AS user_id, subtotal AS v FROM sales.sales_invoices
        WHERE company_id = ${companyId}::uuid AND salesman_id IS NOT NULL AND invoice_date BETWEEN ${from}::date AND ${to}::date
        UNION ALL
        SELECT i.salesman_id, -r.subtotal FROM sales.sales_returns r JOIN sales.sales_invoices i ON i.id = r.invoice_id
        WHERE r.company_id = ${companyId}::uuid AND r.status = 'RECEIVED' AND i.salesman_id IS NOT NULL
          AND (r.received_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN ${from}::date AND ${to}::date
      ) x GROUP BY user_id`;
    return new Map(rows.map((r) => [r.user_id, r.v]));
  }

  async arOutstanding(db: Db, companyId: string, asOf: string): Promise<string> {
    const d = new Date(`${asOf}T00:00:00Z`);
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT (COALESCE((SELECT SUM(amount) FROM sales.ar_items WHERE company_id = ${companyId}::uuid AND doc_date <= ${d}), 0)
            - COALESCE((SELECT SUM(a.amount) FROM sales.receipt_allocations a JOIN sales.customer_receipts r ON r.id = a.receipt_id
                        WHERE r.company_id = ${companyId}::uuid AND r.receipt_date <= ${d}), 0))::text AS v`;
    return Money.of(rows[0]?.v ?? '0').toString();
  }

  // ── Picking (ADR-022) ──
  planPick(tx: Tx, actor: Actor, input: { warehouseId: string; deliveryIds: string[]; pickListId: string }): Promise<PickPlanLine[]> {
    return this.deliveries.planPickTx(tx, actor, input);
  }

  movePick(tx: Tx, input: { deliveryLineId: string; from: { locationId: string; batchId: string }; to: { locationId: string; batchId: string }; qtyBase: string }): Promise<void> {
    return this.deliveries.movePickTx(tx, input);
  }

  reduceDeliveryLine(tx: Tx, actor: Actor, input: { deliveryLineId: string; locationId: string; batchId: string; shortBase: string }): Promise<void> {
    return this.deliveries.reduceLineTx(tx, actor, input);
  }

  markPicked(tx: Tx, deliveryIds: string[]): Promise<void> {
    return this.deliveries.markPickedTx(tx, deliveryIds);
  }

  releasePick(tx: Tx, deliveryIds: string[]): Promise<void> {
    return this.deliveries.releasePickTx(tx, deliveryIds);
  }

  // ── Trips ──
  setTrip(tx: Tx, actor: Actor, deliveryIds: string[], tripId: string | null): Promise<void> {
    return this.deliveries.setTripTx(tx, actor, deliveryIds, tripId);
  }

  async departDelivery(tx: Tx, actor: Actor, deliveryId: string): Promise<void> {
    await this.deliveries.departTx(tx, actor, deliveryId, { viaTrip: true });
  }

  /** Proof of delivery → invoice from the accepted qty. Rejected goods stay on the truck until `returnToWarehouse`. */
  async confirmDelivery(tx: Tx, actor: Actor, deliveryId: string, dto: { receiverName: string; notes?: string | null; lines: { deliveryLineId: string; qtyAccepted: string }[] }): Promise<{ status: string; invoice: { id: string; docNo: string; total: string } | null }> {
    const d = await this.deliveries.confirmTx(tx, actor, deliveryId, dto, { viaTrip: true });
    if (!d.invoice) return { status: d.status, invoice: null };
    const inv = await tx.salesInvoice.findUniqueOrThrow({ where: { id: d.invoice.id }, select: { id: true, docNo: true, total: true } });
    return { status: d.status, invoice: { id: inv.id, docNo: inv.docNo, total: inv.total.toFixed(2) } };
  }

  returnToWarehouse(tx: Tx, actor: Actor, deliveryId: string): Promise<void> {
    return this.deliveries.returnToWarehouseTx(tx, actor, deliveryId);
  }

  /** Deliveries by id, or DRAFT ones of a warehouse that can be picked / are ready to load. */
  async deliveryBriefs(db: Db, companyId: string, filter: { ids: string[] } | { warehouseId: string; state: 'PICKABLE' | 'READY' }): Promise<DeliveryBrief[]> {
    const where =
      'ids' in filter
        ? { id: { in: filter.ids } }
        : filter.state === 'PICKABLE'
          ? { warehouseId: filter.warehouseId, status: 'DRAFT', pickListId: null }
          : { warehouseId: filter.warehouseId, status: 'DRAFT', pickedAt: { not: null }, tripId: null };
    const rows = await db.delivery.findMany({ where: { companyId, ...where }, include: { lines: { orderBy: { lineNo: 'asc' } } }, orderBy: [{ deliveryDate: 'asc' }, { docNo: 'asc' }] });
    const orders = await db.salesOrder.findMany({ where: { id: { in: rows.map((r) => r.orderId) } }, select: { id: true, docNo: true, branchId: true, vatRate: true, pricesIncludeVat: true, lines: { select: { id: true, netPrice: true, isBonus: true } } } });
    const byOrder = new Map(orders.map((o) => [o.id, o]));
    return rows.map((r) => {
      const o = byOrder.get(r.orderId)!;
      const ol = new Map(o.lines.map((l) => [l.id, l]));
      return {
        id: r.id,
        docNo: r.docNo,
        status: r.status,
        order: { id: o.id, docNo: o.docNo },
        customerId: r.customerId,
        warehouseId: r.warehouseId,
        branchId: o.branchId,
        deliveryDate: dateOnly(r.deliveryDate),
        pickedAt: r.pickedAt,
        pickListId: r.pickListId,
        tripId: r.tripId,
        invoiceId: r.invoiceId,
        vatRate: o.vatRate.toString(),
        pricesIncludeVat: o.pricesIncludeVat,
        lines: r.lines.map((l) => ({ id: l.id, lineNo: l.lineNo, productId: l.productId, uomCode: l.uomCode, factor: l.factor.toString(), qty: l.qty.toString(), qtyAccepted: l.qtyAccepted.toString(), netPrice: ol.get(l.orderLineId)?.netPrice.toString() ?? '0', isBonus: ol.get(l.orderLineId)?.isBonus ?? false })),
      };
    });
  }

  async invoices(db: Db, ids: string[]): Promise<Map<string, { id: string; docNo: string; total: string }>> {
    if (ids.length === 0) return new Map();
    const rows = await db.salesInvoice.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, docNo: true, total: true } });
    return new Map(rows.map((r) => [r.id, { id: r.id, docNo: r.docNo, total: r.total.toFixed(2) }]));
  }

  /** Open invoices per customer, oldest due first — what a driver may collect at the drop (D6). */
  async openInvoices(db: Db, companyId: string, customerIds: string[]): Promise<Map<string, { docNo: string; dueDate: string; outstanding: string }[]>> {
    const out = new Map<string, { docNo: string; dueDate: string; outstanding: string }[]>();
    if (customerIds.length === 0) return out;
    const rows = await db.arItem.findMany({ where: { companyId, customerId: { in: [...new Set(customerIds)] }, status: 'OPEN', kind: 'INVOICE' }, orderBy: [{ dueDate: 'asc' }, { docNo: 'asc' }] });
    for (const r of rows) {
      const list = out.get(r.customerId) ?? [];
      list.push({ docNo: r.docNo, dueDate: dateOnly(r.dueDate), outstanding: Money.of(r.amount.toString()).minus(r.paid.toString()).toString() });
      out.set(r.customerId, list);
    }
    return out;
  }

  // ── Driver collections (ADR-024) ──
  /** A receipt collected by a driver: cash → his Kas Sopir, giro → Giro Diterima; Dr account / Cr AR at once. */
  async recordDriverReceipt(tx: Tx, actor: Actor, input: DriverReceiptInput): Promise<{ id: string; docNo: string; amount: string }> {
    let allocations: { arItemId: string; amount: string }[] = [];
    if (input.invoiceId) {
      const ar = await tx.arItem.findUnique({ where: { kind_sourceId: { kind: 'INVOICE', sourceId: input.invoiceId } } });
      if (!ar) throw new DomainError('SAL_AR_ITEM_NOT_FOUND', 'Faktur tidak ditemukan');
      allocations = [{ arItemId: ar.id, amount: input.amount }];
    }
    const r = await this.receivables.recordTx(
      tx,
      actor,
      { customerId: input.customerId, method: input.method, amount: input.amount, receiptDate: input.receiptDate, allocations, giroNo: input.giroNo ?? null, giroBank: input.giroBank ?? null, giroDueDate: input.giroDueDate ?? null, notes: input.notes ?? null },
      true,
      input.driver,
    );
    return { id: r.id, docNo: r.docNo, amount: r.amount };
  }

  // ── Sales returns picked up by a trip ──
  async returnBriefs(db: Db, companyId: string, filter: { ids?: string[]; warehouseId?: string }): Promise<ReturnBrief[]> {
    const rows = await db.salesReturn.findMany({
      where: { companyId, ...(filter.ids ? { id: { in: filter.ids } } : { warehouseId: filter.warehouseId, status: 'APPROVED' }) },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ id: r.id, docNo: r.docNo, status: r.status, customerId: r.customerId, warehouseId: r.warehouseId, createdAt: r.createdAt, lines: r.lines.map((l) => ({ productId: l.productId, uomCode: l.uomCode, factor: l.factor.toString(), qty: l.qty.toString() })) }));
  }
}
