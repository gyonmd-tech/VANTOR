import { Injectable } from '@nestjs/common';
import { Money, Quantity } from '@vantor/domain-kit';
import type { OutstandingRowDto, PurchasingSummaryDto } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { PurchasingScope, dateOnly, productRef, supplierRef, whRef } from './support.js';

const OPEN = ['APPROVED', 'PARTIAL'];
const jakartaToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Read side of purchasing (spec C10). */
@Injectable()
export class PurchasingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: PurchasingScope,
  ) {}

  /** Open PO lines with what is still to come; late = expected date passed. */
  async outstanding(actor: Actor, opts: { warehouseId?: string; supplierId?: string }): Promise<OutstandingRowDto[]> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor, opts.warehouseId);
    const orders = await this.prisma.purchaseOrder.findMany({
      where: { companyId: actor.companyId, warehouseId: { in: whIds }, status: { in: OPEN }, ...(opts.supplierId ? { supplierId: opts.supplierId } : {}) },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
      orderBy: [{ expectedDate: 'asc' }, { orderDate: 'asc' }],
      take: 500,
    });
    const today = jakartaToday();
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, orders.flatMap((o) => o.lines.map((l) => l.productId)));
    const whs = await this.scope.org.warehouses(this.prisma, actor.companyId, orders.map((o) => o.warehouseId));
    const sups = await this.scope.partners.suppliers(this.prisma, actor.companyId, orders.map((o) => o.supplierId));
    return orders.flatMap((o) =>
      o.lines
        .map((l) => ({ l, remaining: Quantity.of(l.qty.toString()).minus(l.qtyReceived.toString()) }))
        .filter((x) => x.remaining.isPositive())
        .map(({ l, remaining }) => ({
          orderId: o.id,
          docNo: o.docNo,
          supplier: supplierRef(sups.get(o.supplierId), o.supplierId),
          warehouse: whRef(whs.get(o.warehouseId), o.warehouseId),
          orderDate: dateOnly(o.orderDate)!,
          expectedDate: dateOnly(o.expectedDate),
          product: productRef(products.get(l.productId), l.productId),
          uomCode: l.uomCode,
          qty: l.qty.toFixed(4),
          qtyReceived: l.qtyReceived.toFixed(4),
          remaining: remaining.toString(),
          value: Money.of(l.netPrice.toString()).times(remaining.toString()).round().toString(),
          late: !!o.expectedDate && dateOnly(o.expectedDate)! < today,
        })),
    );
  }

  /** Purchasing widgets for the role dashboard. */
  async summary(actor: Actor): Promise<PurchasingSummaryDto> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor);
    const today = jakartaToday();
    const in7 = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000);
    const base = { companyId: actor.companyId, warehouseId: { in: whIds } };
    const [pendingApproval, open, receivedToday, late, due, invoicesPending, submittedRequests] = [
      await this.prisma.purchaseOrder.count({ where: { ...base, status: 'PENDING_APPROVAL' } }),
      await this.prisma.purchaseOrder.findMany({ where: { ...base, status: { in: OPEN } }, select: { total: true } }),
      await this.prisma.goodsReceipt.count({ where: { ...base, receivedAt: { gte: new Date(`${today}T00:00:00+07:00`) } } }),
      await this.prisma.purchaseOrder.count({ where: { ...base, status: { in: OPEN }, expectedDate: { lt: new Date(`${today}T00:00:00Z`) } } }),
      await this.prisma.supplierInvoice.findMany({ where: { companyId: actor.companyId, status: 'READY', dueDate: { lte: in7 } }, select: { total: true } }),
      await this.prisma.supplierInvoice.count({ where: { companyId: actor.companyId, status: 'PENDING_APPROVAL' } }),
      await this.prisma.purchaseRequest.count({ where: { ...base, status: { in: ['SUBMITTED', 'PARTIAL'] } } }),
    ];
    return {
      pendingApproval,
      openOrders: open.length,
      openValue: Money.sum(open.map((o) => Money.of(o.total.toString()))).toString(),
      receivedToday,
      lateOrders: late,
      invoicesDue7: due.length,
      invoicesDue7Value: Money.sum(due.map((d) => Money.of(d.total.toString()))).toString(),
      invoicesPending,
      submittedRequests,
    };
  }
}
