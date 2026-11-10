import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import { P, type InventorySummaryDto, type SummaryQuery, type TransferStatus } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { StockQueriesService } from './stock-queries.service.js';
import { InventoryScope, toProductBrief, toWarehouseBrief } from './support.js';

const TOP = 3;

/**
 * One call for the role dashboards (design system v1): KPIs, transfer flow, open work and the top
 * items of each exception list, all scoped to the warehouses in the actor's branches.
 */
@Injectable()
export class SummaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: InventoryScope,
    private readonly queries: StockQueriesService,
  ) {}

  async summary(actor: Actor, q: SummaryQuery): Promise<InventorySummaryDto> {
    const whs = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const ids = [...whs.keys()];
    const transitIds = (await this.scope.org.locationsOf(this.prisma, actor.companyId, ids)).filter((l) => l.type === 'TRANSIT').map((l) => l.id);

    const [sku] = await this.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(DISTINCT product_id) AS n FROM inventory.stock_balances
      WHERE warehouse_id = ANY(${ids}::uuid[]) AND qty_on_hand > 0 AND NOT (location_id = ANY(${transitIds}::uuid[]))`;

    let value: string | undefined;
    let valueByWarehouse: InventorySummaryDto['valueByWarehouse'];
    if (actor.permissions.has(P.stock.viewCost)) {
      const rows = await this.prisma.$queryRaw<{ warehouse_id: string; value: Prisma.Decimal | null }[]>`
        SELECT b.warehouse_id, SUM(b.qty_on_hand * c.avg_cost) AS value
        FROM inventory.stock_balances b JOIN inventory.product_costs c ON c.product_id = b.product_id
        WHERE b.warehouse_id = ANY(${ids}::uuid[])
        GROUP BY b.warehouse_id`;
      valueByWarehouse = rows
        .map((r) => ({ warehouse: toWarehouseBrief(whs.get(r.warehouse_id)!), value: Money.of(r.value?.toString() ?? '0').round().toString() }))
        .sort((a, b) => Number(b.value) - Number(a.value));
      value = Money.sum(valueByWarehouse.map((v) => Money.of(v.value))).toString();
    }

    const reorder = await this.queries.reorder(actor, { warehouseId: q.warehouseId, onlyNeeded: true });
    const near = await this.queries.nearExpiry(actor, { days: 30, warehouseId: q.warehouseId });
    const exceptions = await this.queries.exceptions(actor, q.warehouseId);
    const negatives = exceptions.filter((e) => e.kind === 'NEGATIVE');

    // Transfer flow over the period: how far each document got.
    const since = new Date(Date.now() - q.days * 86_400_000);
    const touching: Prisma.StockTransferWhereInput = { companyId: actor.companyId, OR: [{ fromWarehouseId: { in: ids } }, { toWarehouseId: { in: ids } }] };
    const period = await this.prisma.stockTransfer.findMany({
      where: { ...touching, createdAt: { gte: since } },
      select: { status: true, approvedAt: true, shippedAt: true, receivedAt: true },
    });
    const flow = {
      requested: period.length,
      approved: period.filter((t) => t.approvedAt).length,
      shipped: period.filter((t) => t.shippedAt).length,
      received: period.filter((t) => t.receivedAt).length,
      variance: period.filter((t) => t.status === 'RECEIVED_WITH_VARIANCE').length,
      days: q.days,
    };

    const inTransit = await this.prisma.stockTransfer.count({ where: { ...touching, status: 'SHIPPED' } });
    const open = await this.prisma.stockTransfer.findMany({
      where: { ...touching, status: { in: ['REQUESTED', 'APPROVED', 'SHIPPED'] } },
      orderBy: { createdAt: 'asc' },
      take: 6,
      include: { _count: { select: { lines: true } } },
    });
    const allWh = await this.scope.org.warehouses(this.prisma, actor.companyId, open.flatMap((t) => [t.fromWarehouseId, t.toWarehouseId]));

    const counts = await this.prisma.stockCount.findMany({ where: { companyId: actor.companyId, warehouseId: { in: ids }, status: 'COUNTING' }, orderBy: { createdAt: 'asc' }, take: 5 });
    const countStats = counts.length
      ? await this.prisma.$queryRaw<{ count_id: string; total: bigint; counted: bigint }[]>`
          SELECT count_id, COUNT(*) AS total, COUNT(counted_qty) AS counted FROM inventory.stock_count_lines
          WHERE count_id = ANY(${counts.map((c) => c.id)}::uuid[]) GROUP BY count_id`
      : [];
    const locks = counts.length ? await this.prisma.locationLock.findMany({ where: { countId: { in: counts.map((c) => c.id) } } }) : [];
    const lockLocs = await this.scope.org.locations(this.prisma, actor.companyId, locks.map((l) => l.locationId));

    return {
      warehouses: [...whs.values()].map(toWarehouseBrief),
      ...(value !== undefined ? { value, valueByWarehouse } : {}),
      skuInStock: Number(sku?.n ?? 0),
      reorderNeeded: reorder.length,
      nearExpiry30: near.length,
      expired: exceptions.length - negatives.length,
      negative: negatives.length,
      flow,
      inTransit,
      openTransfers: open.map((t) => ({
        id: t.id,
        docNo: t.docNo,
        status: t.status as TransferStatus,
        from: toWarehouseBrief(allWh.get(t.fromWarehouseId)!),
        to: toWarehouseBrief(allWh.get(t.toWarehouseId)!),
        createdAt: t.createdAt.toISOString(),
        lineCount: t._count.lines,
        incoming: whs.has(t.toWarehouseId),
      })),
      openCounts: counts.map((c) => {
        const s = countStats.find((x) => x.count_id === c.id);
        return {
          id: c.id,
          docNo: c.docNo,
          warehouse: toWarehouseBrief(whs.get(c.warehouseId)!),
          locations: locks.filter((l) => l.countId === c.id).map((l) => lockLocs.get(l.locationId)?.code ?? '?'),
          counted: Number(s?.counted ?? 0),
          total: Number(s?.total ?? 0),
        };
      }),
      topNearExpiry: near.slice(0, TOP).map((n) => ({ product: n.product, warehouseCode: n.warehouse.code, locationCode: n.location.code, daysLeft: n.daysLeft, qtyOnHand: n.qtyOnHand })),
      topReorder: reorder.slice(0, TOP).map((r) => ({ product: r.product, warehouseCode: r.warehouse.code, onHand: r.onHand, minQty: r.minQty })),
      topNegative: negatives.slice(0, TOP).map((n) => ({ product: toProductBrief(n.product, n.product.id), warehouseCode: n.warehouse.code, locationCode: n.location.code, qtyOnHand: n.qtyOnHand })),
    };
  }
}
