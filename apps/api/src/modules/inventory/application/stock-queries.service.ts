import { Injectable } from '@nestjs/common';
import { DomainError, Quantity, uuidv7 } from '@vantor/domain-kit';
import {
  P,
  type MovementType,
  type NearExpiryDto,
  type NearExpiryQuery,
  type Paginated,
  type ReorderRowDto,
  type ReorderRuleInputDto,
  type StockCardDto,
  type StockCardQuery,
  type StockExceptionDto,
  type StockQuery,
  type StockRowDto,
  type WarehouseBrief,
} from '@vantor/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import type { WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { NIL_BATCH, daysUntil, jakartaToday, reorderSuggestion, stockValue } from '../domain/stock.js';
import { InventoryScope, isoDate, toProductBrief, toWarehouseBrief } from './support.js';

type Dec = Prisma.Decimal;

/** Read side of inventory (spec C8, C9): stock, stock card, exceptions, near expiry, reorder. */
@Injectable()
export class StockQueriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: InventoryScope,
  ) {}

  /**
   * All active warehouses (a store must pick the DC it requests from) with `accessible` = in the
   * actor's branches; racks are listed only for accessible ones.
   */
  async warehouses(actor: Actor): Promise<(WarehouseBrief & { accessible: boolean; locations: { id: string; code: string; type: string }[] })[]> {
    const all = await this.scope.org.warehouses(this.prisma, actor.companyId);
    const mine = [...all.values()].filter((w) => this.scope.canView(actor, w)).map((w) => w.id);
    const locs = await this.scope.org.locationsOf(this.prisma, actor.companyId, mine);
    return [...all.values()]
      .filter((w) => w.isActive)
      .map((w) => ({
        ...toWarehouseBrief(w),
        accessible: mine.includes(w.id),
        locations: locs.filter((l) => l.warehouseId === w.id && l.isActive).map((l) => ({ id: l.id, code: l.code, type: l.type })),
      }));
  }

  async stock(actor: Actor, q: StockQuery): Promise<Paginated<StockRowDto>> {
    const whs = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const whIds = [...whs.keys()];
    const index = await this.scope.products.index(this.prisma, actor.companyId, q.q);
    if (whIds.length === 0 || index.length === 0) return { data: [], meta: { page: q.page, pageSize: q.pageSize, total: 0 } };
    const cost = actor.permissions.has(P.stock.viewCost);
    const ids = index.map((p) => p.id);
    const ord = index.map((_, i) => i);
    const locFilter = q.locationId ? Prisma.sql`AND b.location_id = ${q.locationId}::uuid` : Prisma.empty;
    const offset = (q.page - 1) * q.pageSize;

    if (q.groupBy === 'product') {
      const having = q.includeZero ? Prisma.empty : Prisma.sql`HAVING SUM(b.qty_on_hand) <> 0`;
      const base = Prisma.sql`
        FROM inventory.stock_balances b
        JOIN unnest(${ids}::uuid[], ${ord}::int[]) AS p(id, ord) ON p.id = b.product_id
        WHERE b.warehouse_id = ANY(${whIds}::uuid[]) ${locFilter}
        GROUP BY b.product_id, b.warehouse_id, p.ord ${having}`;
      const [counted] = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM (SELECT 1 ${base}) x`;
      const rows = await this.prisma.$queryRaw<{ product_id: string; warehouse_id: string; qty: Dec }[]>`
        SELECT b.product_id, b.warehouse_id, SUM(b.qty_on_hand) AS qty ${base}
        ORDER BY p.ord, b.warehouse_id LIMIT ${q.pageSize} OFFSET ${offset}`;
      const products = await this.scope.products.byIds(this.prisma, actor.companyId, rows.map((r) => r.product_id));
      const avg = cost ? await this.avg(rows.map((r) => r.product_id)) : new Map<string, string>();
      return {
        data: rows.map((r) => ({
          product: toProductBrief(products.get(r.product_id), r.product_id),
          warehouse: toWarehouseBrief(whs.get(r.warehouse_id)!),
          location: null,
          batch: null,
          qtyOnHand: r.qty.toFixed(4),
          ...(cost ? { avgCost: avg.get(r.product_id) ?? '0.0000', value: stockValue(r.qty.toString(), avg.get(r.product_id) ?? '0') } : {}),
        })),
        meta: { page: q.page, pageSize: q.pageSize, total: Number(counted?.n ?? 0) },
      };
    }

    const zero = q.includeZero ? Prisma.empty : Prisma.sql`AND b.qty_on_hand <> 0`;
    const base = Prisma.sql`
      FROM inventory.stock_balances b
      JOIN unnest(${ids}::uuid[], ${ord}::int[]) AS p(id, ord) ON p.id = b.product_id
      LEFT JOIN inventory.batches bt ON bt.id = b.batch_id
      WHERE b.warehouse_id = ANY(${whIds}::uuid[]) ${locFilter} ${zero}`;
    const [counted] = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n ${base}`;
    const rows = await this.prisma.$queryRaw<
      { product_id: string; warehouse_id: string; location_id: string; batch_id: string; batch_no: string | null; expiry_date: Date | null; qty: Dec }[]
    >`
      SELECT b.product_id, b.warehouse_id, b.location_id, b.batch_id, bt.batch_no, bt.expiry_date, b.qty_on_hand AS qty ${base}
      ORDER BY p.ord, b.warehouse_id, b.location_id, bt.expiry_date NULLS LAST LIMIT ${q.pageSize} OFFSET ${offset}`;
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, rows.map((r) => r.product_id));
    const locs = await this.scope.org.locations(this.prisma, actor.companyId, rows.map((r) => r.location_id));
    const avg = cost ? await this.avg(rows.map((r) => r.product_id)) : new Map<string, string>();
    return {
      data: rows.map((r) => {
        const loc = locs.get(r.location_id);
        return {
          product: toProductBrief(products.get(r.product_id), r.product_id),
          warehouse: toWarehouseBrief(whs.get(r.warehouse_id)!),
          location: { id: r.location_id, code: loc?.code ?? '?', type: loc?.type ?? '' },
          batch: r.batch_id === NIL_BATCH || !r.batch_no ? null : { id: r.batch_id, batchNo: r.batch_no, expiryDate: isoDate(r.expiry_date) },
          qtyOnHand: r.qty.toFixed(4),
          ...(cost ? { avgCost: avg.get(r.product_id) ?? '0.0000', value: stockValue(r.qty.toString(), avg.get(r.product_id) ?? '0') } : {}),
        };
      }),
      meta: { page: q.page, pageSize: q.pageSize, total: Number(counted?.n ?? 0) },
    };
  }

  /** Stock card: every movement of a product (in the actor's warehouses) with the running balance. */
  async stockCard(actor: Actor, q: StockCardQuery): Promise<StockCardDto> {
    const product = (await this.scope.products.byIds(this.prisma, actor.companyId, [q.productId])).get(q.productId);
    if (!product) throw new DomainError('INV_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
    const whs = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const whIds = [...whs.keys()];
    const from = q.from ? new Date(`${q.from}T00:00:00+07:00`) : new Date('2000-01-01T00:00:00Z');
    const to = q.to ? new Date(new Date(`${q.to}T00:00:00+07:00`).getTime() + 86_400_000) : new Date('2999-01-01T00:00:00Z');
    const scopeSql = Prisma.sql`m.product_id = ${q.productId}::uuid AND m.warehouse_id = ANY(${whIds}::uuid[])`;

    const [opening] = await this.prisma.$queryRaw<{ qty: Dec | null }[]>`
      SELECT SUM(m.qty_base) AS qty FROM inventory.stock_movements m WHERE ${scopeSql} AND m.occurred_at < ${from}`;
    const [closing] = await this.prisma.$queryRaw<{ qty: Dec | null }[]>`
      SELECT SUM(m.qty_base) AS qty FROM inventory.stock_movements m WHERE ${scopeSql} AND m.occurred_at < ${to}`;
    const [counted] = await this.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM inventory.stock_movements m WHERE ${scopeSql} AND m.occurred_at >= ${from} AND m.occurred_at < ${to}`;
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        occurred_at: Date;
        movement_type: string;
        source_type: string;
        source_id: string;
        source_no: string;
        warehouse_id: string;
        location_id: string;
        batch_no: string | null;
        qty_base: Dec;
        unit_cost: Dec;
        running: Dec;
      }[]
    >`
      SELECT * FROM (
        SELECT m.id, m.occurred_at, m.movement_type, m.source_type, m.source_id, m.source_no, m.warehouse_id, m.location_id,
               bt.batch_no, m.qty_base, m.unit_cost,
               SUM(m.qty_base) OVER (ORDER BY m.occurred_at, m.id) AS running
        FROM inventory.stock_movements m LEFT JOIN inventory.batches bt ON bt.id = m.batch_id
        WHERE ${scopeSql} AND m.occurred_at >= ${from} AND m.occurred_at < ${to}
      ) x ORDER BY occurred_at, id LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;
    const locs = await this.scope.org.locations(this.prisma, actor.companyId, rows.map((r) => r.location_id));
    const open = Quantity.of(opening?.qty?.toString() ?? '0');
    const cost = actor.permissions.has(P.stock.viewCost);
    return {
      product: toProductBrief(product, product.id),
      openingQty: open.toString(),
      closingQty: Quantity.of(closing?.qty?.toString() ?? '0').toString(),
      movements: rows.map((r) => ({
        id: r.id,
        occurredAt: r.occurred_at.toISOString(),
        movementType: r.movement_type as MovementType,
        sourceType: r.source_type,
        sourceId: r.source_id,
        sourceNo: r.source_no,
        warehouseCode: whs.get(r.warehouse_id)?.code ?? '?',
        locationCode: locs.get(r.location_id)?.code ?? '?',
        batchNo: r.batch_no,
        qtyBase: r.qty_base.toFixed(4),
        balanceAfter: open.plus(r.running.toString()).toString(),
        ...(cost ? { unitCost: r.unit_cost.toFixed(4) } : {}),
      })),
      meta: { page: q.page, pageSize: q.pageSize, total: Number(counted?.n ?? 0) },
    };
  }

  /** INV-R01 / ADR-013: negative store stock and expired batches still on hand. */
  async exceptions(actor: Actor, warehouseId?: string): Promise<StockExceptionDto[]> {
    const whs = await this.scope.accessible(this.prisma, actor, warehouseId);
    const today = jakartaToday();
    const rows = await this.prisma.$queryRaw<
      { product_id: string; warehouse_id: string; location_id: string; batch_no: string | null; expiry_date: Date | null; qty: Dec; kind: 'NEGATIVE' | 'EXPIRED' }[]
    >`
      SELECT b.product_id, b.warehouse_id, b.location_id, bt.batch_no, bt.expiry_date, b.qty_on_hand AS qty,
             CASE WHEN b.qty_on_hand < 0 THEN 'NEGATIVE' ELSE 'EXPIRED' END AS kind
      FROM inventory.stock_balances b LEFT JOIN inventory.batches bt ON bt.id = b.batch_id
      WHERE b.warehouse_id = ANY(${[...whs.keys()]}::uuid[])
        AND (b.qty_on_hand < 0 OR (b.qty_on_hand > 0 AND bt.expiry_date < ${today}::date))
      ORDER BY kind DESC, b.warehouse_id, bt.expiry_date NULLS LAST
      LIMIT 1000`;
    return this.decorate(actor, whs, rows, (r, p, w, l) => ({
      kind: r.kind,
      product: p,
      warehouse: w,
      location: l,
      batch: r.batch_no ? { batchNo: r.batch_no, expiryDate: isoDate(r.expiry_date) } : null,
      qtyOnHand: r.qty.toFixed(4),
    }));
  }

  async nearExpiry(actor: Actor, q: NearExpiryQuery): Promise<NearExpiryDto[]> {
    const whs = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const today = jakartaToday();
    const rows = await this.prisma.$queryRaw<{ product_id: string; warehouse_id: string; location_id: string; batch_no: string; expiry_date: Date; qty: Dec }[]>`
      SELECT b.product_id, b.warehouse_id, b.location_id, bt.batch_no, bt.expiry_date, b.qty_on_hand AS qty
      FROM inventory.stock_balances b JOIN inventory.batches bt ON bt.id = b.batch_id
      WHERE b.warehouse_id = ANY(${[...whs.keys()]}::uuid[]) AND b.qty_on_hand > 0
        AND bt.expiry_date >= ${today}::date AND bt.expiry_date <= ${today}::date + ${q.days}::int
      ORDER BY bt.expiry_date, b.warehouse_id
      LIMIT 1000`;
    return this.decorate(actor, whs, rows, (r, p, w, l) => {
      const ed = isoDate(r.expiry_date)!;
      return { product: p, warehouse: w, location: l, batch: { batchNo: r.batch_no, expiryDate: ed }, daysLeft: daysUntil(ed, today), qtyOnHand: r.qty.toFixed(4) };
    });
  }

  /** Scan: barcode (or product code) → product, unit and factor (for count & transfer screens). */
  async scan(actor: Actor, code: string) {
    const hit = await this.scope.products.byBarcode(this.prisma, actor.companyId, code);
    if (!hit) throw new DomainError('INV_BARCODE_NOT_FOUND', `Barcode ${code} tidak dikenal`);
    const p = (await this.scope.products.stockInfo(this.prisma, actor.companyId, [hit.productId])).get(hit.productId)!;
    return {
      product: toProductBrief(p, p.id),
      uomCode: hit.uomCode,
      factor: p.factors.get(hit.uomCode) ?? '1.0000',
      trackBatch: p.trackBatch,
      uoms: [...p.factors].map(([uomCode, factor]) => ({ uomCode, factor })),
    };
  }

  /** Batches of a product with their stock in a warehouse (for count & adjustment forms). */
  async batches(actor: Actor, productId: string, warehouseId: string) {
    await this.scope.warehouse(this.prisma, actor, warehouseId);
    const rows = await this.prisma.$queryRaw<{ id: string; batch_no: string; expiry_date: Date | null; location_id: string | null; qty: Dec | null }[]>`
      SELECT bt.id, bt.batch_no, bt.expiry_date, b.location_id, b.qty_on_hand AS qty
      FROM inventory.batches bt LEFT JOIN inventory.stock_balances b ON b.batch_id = bt.id AND b.warehouse_id = ${warehouseId}::uuid
      WHERE bt.product_id = ${productId}::uuid
      ORDER BY bt.expiry_date NULLS LAST, bt.batch_no`;
    return rows.map((r) => ({ id: r.id, batchNo: r.batch_no, expiryDate: isoDate(r.expiry_date), locationId: r.location_id, qtyOnHand: r.qty?.toFixed(4) ?? '0.0000' }));
  }

  // ── Reorder (C9) ─────────────────────────────────────────────────────────
  async reorder(actor: Actor, opts: { warehouseId?: string; onlyNeeded: boolean }): Promise<ReorderRowDto[]> {
    const whs = await this.scope.accessible(this.prisma, actor, opts.warehouseId);
    const whIds = [...whs.keys()];
    const rules = await this.prisma.reorderRule.findMany({ where: { companyId: actor.companyId, warehouseId: { in: whIds } } });
    if (rules.length === 0) return [];
    const transitIds = (await this.scope.org.locationsOf(this.prisma, actor.companyId, whIds)).filter((l) => l.type === 'TRANSIT').map((l) => l.id);
    const sums = await this.prisma.$queryRaw<{ product_id: string; warehouse_id: string; on_hand: Dec; in_transit: Dec }[]>`
      SELECT b.product_id, b.warehouse_id,
             SUM(CASE WHEN b.location_id = ANY(${transitIds}::uuid[]) THEN 0 ELSE b.qty_on_hand END) AS on_hand,
             SUM(CASE WHEN b.location_id = ANY(${transitIds}::uuid[]) THEN b.qty_on_hand ELSE 0 END) AS in_transit
      FROM inventory.stock_balances b
      JOIN unnest(${rules.map((r) => r.productId)}::uuid[], ${rules.map((r) => r.warehouseId)}::uuid[]) AS k(product_id, warehouse_id)
        ON k.product_id = b.product_id AND k.warehouse_id = b.warehouse_id
      GROUP BY b.product_id, b.warehouse_id`;
    const byKey = new Map(sums.map((s) => [`${s.product_id}|${s.warehouse_id}`, s]));
    const index = await this.scope.products.index(this.prisma, actor.companyId);
    const order = new Map(index.map((p, i) => [p.id, i]));
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, rules.map((r) => r.productId));
    const rows = rules.map((r) => {
      const s = byKey.get(`${r.productId}|${r.warehouseId}`);
      const onHand = s?.on_hand.toString() ?? '0';
      const inTransit = s?.in_transit.toString() ?? '0';
      return {
        ruleId: r.id,
        product: toProductBrief(products.get(r.productId), r.productId),
        warehouse: toWarehouseBrief(whs.get(r.warehouseId)!),
        minQty: r.minQty.toFixed(4),
        maxQty: r.maxQty.toFixed(4),
        onHand: Quantity.of(onHand).toString(),
        inTransit: Quantity.of(inTransit).toString(),
        suggestedQty: reorderSuggestion({ onHand, inTransit, minQty: r.minQty.toString(), maxQty: r.maxQty.toString() }),
      };
    });
    return rows
      .filter((r) => !opts.onlyNeeded || Quantity.of(r.suggestedQty).isPositive())
      .sort((a, b) => (order.get(a.product.id) ?? 0) - (order.get(b.product.id) ?? 0) || (a.warehouse.code < b.warehouse.code ? -1 : 1));
  }

  async setRule(actor: Actor, dto: ReorderRuleInputDto): Promise<{ id: string }> {
    return this.prisma.tx(async (tx) => {
      const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
      const p = (await this.scope.products.byIds(tx, actor.companyId, [dto.productId])).get(dto.productId);
      if (!p) throw new DomainError('INV_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
      const where = { productId_warehouseId: { productId: p.id, warehouseId: wh.id } };
      const before = await tx.reorderRule.findUnique({ where });
      const row = await tx.reorderRule.upsert({
        where,
        create: { id: uuidv7(), companyId: actor.companyId, productId: p.id, warehouseId: wh.id, minQty: dto.minQty, maxQty: dto.maxQty },
        update: { minQty: dto.minQty, maxQty: dto.maxQty },
      });
      await this.audit.record(tx, actor, {
        action: before ? 'UPDATE' : 'CREATE',
        entity: 'inventory.reorder_rule',
        entityId: row.id,
        before: before ? { min: before.minQty.toString(), max: before.maxQty.toString() } : undefined,
        after: { product: p.code, warehouse: wh.code, min: dto.minQty, max: dto.maxQty },
      });
      return { id: row.id };
    });
  }

  async removeRule(actor: Actor, id: string): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const r = await tx.reorderRule.findFirst({ where: { id, companyId: actor.companyId } });
      if (!r) throw new DomainError('INV_REORDER_RULE_NOT_FOUND', 'Aturan tidak ditemukan');
      await this.scope.warehouse(tx, actor, r.warehouseId);
      await tx.reorderRule.delete({ where: { id } });
      await this.audit.record(tx, actor, { action: 'DELETE', entity: 'inventory.reorder_rule', entityId: id, before: { min: r.minQty.toString(), max: r.maxQty.toString() } });
    });
  }

  // ── internals ────────────────────────────────────────────────────────────
  private async avg(productIds: string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.productCost.findMany({ where: { productId: { in: [...new Set(productIds)] } } });
    return new Map(rows.map((r) => [r.productId, r.avgCost.toFixed(4)]));
  }

  private async decorate<R extends { product_id: string; warehouse_id: string; location_id: string }, T>(
    actor: Actor,
    whs: Map<string, WarehouseInfo>,
    rows: R[],
    map: (r: R, p: StockRowDto['product'], w: WarehouseBrief, l: { id: string; code: string }) => T,
  ): Promise<T[]> {
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, rows.map((r) => r.product_id));
    const locs = await this.scope.org.locations(this.prisma, actor.companyId, rows.map((r) => r.location_id));
    return rows.map((r) =>
      map(r, toProductBrief(products.get(r.product_id), r.product_id), toWarehouseBrief(whs.get(r.warehouse_id)!), { id: r.location_id, code: locs.get(r.location_id)?.code ?? '?' }),
    );
  }
}
