import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

export type InvoiceForPosting = {
  invoiceId: string;
  docNo: string;
  supplierId: string;
  supplierInvoiceNo: string;
  invoiceDate: string;
  dueDate: string;
  isPkp: boolean;
  vatAmount: string;
  total: string;
  /** GR value (cost basis at receipt) of the invoiced quantities, per warehouse. */
  grValueByWarehouse: { warehouseId: string; value: string }[];
};

export type ReturnForPosting = {
  returnId: string;
  docNo: string;
  supplierId: string;
  warehouseId: string;
  postedAt: Date;
  isPkp: boolean;
  vatRate: string;
  /** GR value of the returned qty that had not been invoiced → GRNI. */
  uninvoicedGrValue: string;
  /** Price (DPP) of the returned qty that had already been invoiced → debit note. */
  invoicedDpp: string;
};

export type PickupOrder = { id: string; docNo: string; status: string; supplierId: string; warehouseId: string; pickupByFleet: boolean; orderDate: string; lines: { productId: string; uomCode: string; factor: string; qty: string }[] };

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

/**
 * What other modules (Accounting, M4) may ask the purchasing module. Read-only except the invoice
 * payment status, which Accounting drives from supplier payments (spec m4 C6).
 */
@Injectable()
export class PurchasingFacade {
  async invoiceForPosting(db: Db, companyId: string, invoiceId: string): Promise<InvoiceForPosting> {
    const inv = await db.supplierInvoice.findFirst({ where: { id: invoiceId, companyId }, include: { lines: true } });
    if (!inv) throw new DomainError('PUR_INVOICE_NOT_FOUND', 'Tagihan tidak ditemukan');
    const grLines = await db.goodsReceiptLine.findMany({ where: { id: { in: inv.lines.map((l) => l.receiptLineId) } }, include: { receipt: { select: { warehouseId: true, orderId: true } } } });
    const byId = new Map(grLines.map((g) => [g.id, g]));
    const orderIds = [...new Set(grLines.map((g) => g.receipt.orderId))];
    const orders = await db.purchaseOrder.findMany({ where: { id: { in: orderIds } }, select: { isPkp: true } });
    const byWh = new Map<string, Money>();
    for (const l of inv.lines) {
      const g = byId.get(l.receiptLineId)!;
      const v = Money.of(Quantity.of(l.qty.toString()).toBase(g.factor.toString()).toString()).times(g.unitCostBase.toString());
      byWh.set(g.receipt.warehouseId, (byWh.get(g.receipt.warehouseId) ?? Money.zero()).plus(v));
    }
    return {
      invoiceId: inv.id,
      docNo: inv.docNo,
      supplierId: inv.supplierId,
      supplierInvoiceNo: inv.supplierInvoiceNo,
      invoiceDate: dateOnly(inv.invoiceDate),
      dueDate: dateOnly(inv.dueDate),
      isPkp: orders.length === 0 ? true : orders.some((o) => o.isPkp),
      vatAmount: inv.vatAmount.toFixed(2),
      total: inv.total.toFixed(2),
      grValueByWarehouse: [...byWh.entries()].map(([warehouseId, v]) => ({ warehouseId, value: v.round().toString() })),
    };
  }

  async returnForPosting(db: Db, companyId: string, returnId: string): Promise<ReturnForPosting> {
    const r = await db.purchaseReturn.findFirst({ where: { id: returnId, companyId }, include: { lines: true } });
    if (!r) throw new DomainError('PUR_RETURN_NOT_FOUND', 'Retur tidak ditemukan');
    const grLines = await db.goodsReceiptLine.findMany({ where: { id: { in: r.lines.map((l) => l.receiptLineId) } }, include: { receipt: { select: { orderId: true } } } });
    const byId = new Map(grLines.map((g) => [g.id, g]));
    const order = grLines[0] ? await db.purchaseOrder.findUnique({ where: { id: grLines[0].receipt.orderId }, select: { isPkp: true, vatRate: true } }) : null;
    let grni = Money.zero();
    let dpp = Money.zero();
    for (const l of r.lines) {
      const g = byId.get(l.receiptLineId)!;
      const uninvoiced = Quantity.of(l.qty.toString()).minus(l.qtyInvoicedPart.toString());
      grni = grni.plus(Money.of(uninvoiced.toBase(l.factor.toString()).toString()).times(g.unitCostBase.toString()));
      dpp = dpp.plus(Money.of(l.qtyInvoicedPart.toString()).times(l.netPrice.toString()));
    }
    return {
      returnId: r.id,
      docNo: r.docNo,
      supplierId: r.supplierId,
      warehouseId: r.warehouseId,
      postedAt: r.postedAt ?? r.createdAt,
      isPkp: order?.isPkp ?? true,
      vatRate: order?.vatRate.toString() ?? '0',
      uninvoicedGrValue: grni.round().toString(),
      invoicedDpp: dpp.round().toString(),
    };
  }

  /** M6: POs our own truck collects — by id, or the open ones flagged "dijemput armada" for a warehouse. */
  async pickupOrders(db: Db, companyId: string, filter: { ids?: string[]; warehouseId?: string }): Promise<PickupOrder[]> {
    const rows = await db.purchaseOrder.findMany({
      where: { companyId, ...(filter.ids ? { id: { in: filter.ids } } : { warehouseId: filter.warehouseId, pickupByFleet: true, status: { in: ['APPROVED', 'PARTIAL'] } }) },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
      orderBy: { orderDate: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      docNo: r.docNo,
      status: r.status,
      supplierId: r.supplierId,
      warehouseId: r.warehouseId,
      pickupByFleet: r.pickupByFleet,
      orderDate: dateOnly(r.orderDate),
      lines: r.lines.map((l) => {
        const open = Quantity.of(l.qty.toString()).plus(l.bonusQty.toString()).minus(l.qtyReceived.toString()).minus(l.bonusReceived.toString());
        return { productId: l.productId, uomCode: l.uomCode, factor: l.factor.toString(), qty: open.isNegative() ? '0.0000' : open.toString() };
      }),
    }));
  }

  /** Accounting marks an invoice PAID when its AP item is fully settled (and back to READY on reversal). */
  async setInvoicePaid(tx: Tx, companyId: string, invoiceId: string, paid: boolean): Promise<void> {
    await tx.supplierInvoice.updateMany({ where: { id: invoiceId, companyId, status: paid ? 'READY' : 'PAID' }, data: { status: paid ? 'PAID' : 'READY' } });
  }
}
