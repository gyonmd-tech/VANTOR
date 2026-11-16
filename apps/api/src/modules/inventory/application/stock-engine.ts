import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { MovementType } from '@vantor/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade, type LocationInfo, type WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade, type StockProductRef } from '../../core/products/public/products.facade.js';
import {
  NIL_BATCH,
  allocateFefo,
  assertBalanceAllowed,
  movingAverage,
  resolveBatch,
  warehouseKind,
  type FefoCandidate,
  type FefoPick,
} from '../domain/stock.js';
import { InventoryEvents, type StockPostedPayload } from '../public/events.js';

export type PostLine = {
  productId: string;
  locationId: string;
  /** Real batch for batch-tracked products in a warehouse; ignored (→ nil) elsewhere (ADR-013). */
  batchId: string | null;
  /** Signed qty in base units. */
  qtyBase: string;
  /** Cost per base unit of a costed inbound line (opening stock, purchase receipt) → moves the average. */
  unitCost?: string | null;
  /** ADR-019: an outbound line that consumes stock reserved for this document (reserved goes down too). */
  fromReserved?: boolean;
};

export type PostInput = {
  movementType: MovementType;
  sourceType: string;
  sourceId: string;
  sourceNo: string;
  lines: PostLine[];
  /** The count being posted may move stock on the racks it locked itself (ADR-014). */
  ignoreLocksOfCount?: string;
  /** Branch for the event (defaults to the first line's branch). */
  branchId?: string | null;
};

export type PostedLine = PostLine & { batchId: string; unitCost: string; warehouseId: string };
export type PostResult = { lines: PostedLine[]; value: string };

type BalanceRow = { id: string; product_id: string; location_id: string; batch_id: string; qty_on_hand: Prisma.Decimal; qty_reserved: Prisma.Decimal };
/** A reservation of stock on one rack & batch (ADR-019). */
export type ReservedPick = { productId: string; locationId: string; batchId: string; qtyBase: string };
const key = (p: string, l: string, b: string) => `${p}|${l}|${b}`;

/**
 * The ONLY writer of stock_movements, stock_balances and product_costs (ADR-004, architect decision).
 * Always runs inside the caller's transaction. Lock order, to stay deadlock-free:
 *   1. product_costs rows, ordered by product_id;
 *   2. stock_balances rows, ordered by (product_id, location_id, batch_id).
 * Invariants kept here: I2 balance = Σ movements, I3 warehouse balances ≥ 0 (INV-R01).
 */
@Injectable()
export class StockEngine {
  constructor(
    private readonly org: OrganizationFacade,
    private readonly products: ProductsFacade,
    private readonly outbox: OutboxService,
  ) {}

  async post(tx: Tx, actor: Actor, input: PostInput): Promise<PostResult> {
    if (input.lines.length === 0) return { lines: [], value: '0.00' };
    for (const l of input.lines) {
      if (Quantity.of(l.qtyBase).isZero()) throw new DomainError('INV_INVALID_QTY', 'Qty pergerakan tidak boleh 0');
    }

    const ctx = await this.context(tx, actor.companyId, input.lines);
    await this.assertUnlocked(tx, [...ctx.locations.keys()], input.ignoreLocksOfCount);

    // Resolve the batch of every line (ADR-013) before taking locks.
    const lines = input.lines.map((l) => {
      const loc = ctx.locations.get(l.locationId)!;
      const wh = ctx.warehouses.get(loc.warehouseId)!;
      const product = ctx.products.get(l.productId)!;
      const batchId = resolveBatch({ kind: warehouseKind(wh.branchKind), trackBatch: product.trackBatch, batchId: l.batchId, productCode: product.code });
      return { ...l, batchId, warehouseId: wh.id };
    });

    const productIds = [...new Set(lines.map((l) => l.productId))].sort();
    const costs = await this.lockCosts(tx, actor.companyId, productIds);

    // Ensure balance rows exist, then lock them in key order.
    const keys = new Map<string, { productId: string; locationId: string; batchId: string; warehouseId: string; delta: Quantity; reservedDelta: Quantity }>();
    for (const l of lines) {
      const k = key(l.productId, l.locationId, l.batchId);
      const rd = l.fromReserved ? Quantity.of(l.qtyBase) : Quantity.zero(); // negative qty → reserved goes down
      const cur = keys.get(k);
      if (cur) {
        cur.delta = cur.delta.plus(l.qtyBase);
        cur.reservedDelta = cur.reservedDelta.plus(rd);
      } else keys.set(k, { productId: l.productId, locationId: l.locationId, batchId: l.batchId, warehouseId: l.warehouseId, delta: Quantity.of(l.qtyBase), reservedDelta: rd });
    }
    const entries = [...keys.values()];
    await tx.$executeRaw`
      INSERT INTO inventory.stock_balances (id, company_id, product_id, location_id, warehouse_id, batch_id)
      SELECT v.id, ${actor.companyId}::uuid, v.product_id, v.location_id, v.warehouse_id, v.batch_id
      FROM unnest(${entries.map(() => uuidv7())}::uuid[], ${entries.map((e) => e.productId)}::uuid[], ${entries.map((e) => e.locationId)}::uuid[],
                  ${entries.map((e) => e.warehouseId)}::uuid[], ${entries.map((e) => e.batchId)}::uuid[]) AS v(id, product_id, location_id, warehouse_id, batch_id)
      ON CONFLICT (product_id, location_id, batch_id) DO NOTHING`;
    const locked = await tx.$queryRaw<BalanceRow[]>`
      SELECT b.id, b.product_id, b.location_id, b.batch_id, b.qty_on_hand, b.qty_reserved
      FROM inventory.stock_balances b
      JOIN unnest(${entries.map((e) => e.productId)}::uuid[], ${entries.map((e) => e.locationId)}::uuid[], ${entries.map((e) => e.batchId)}::uuid[])
        AS k(product_id, location_id, batch_id)
        ON b.product_id = k.product_id AND b.location_id = k.location_id AND b.batch_id = k.batch_id
      ORDER BY b.product_id, b.location_id, b.batch_id
      FOR UPDATE OF b`;
    const balances = new Map(locked.map((r) => [key(r.product_id, r.location_id, r.batch_id), r]));

    // INV-R01: check every balance that goes down.
    const updates: { id: string; qty: string; reserved: string }[] = [];
    for (const e of entries) {
      const row = balances.get(key(e.productId, e.locationId, e.batchId))!;
      const next = Quantity.of(row.qty_on_hand.toString()).plus(e.delta);
      const reserved = Quantity.of(row.qty_reserved.toString()).plus(e.reservedDelta);
      if (reserved.isNegative()) throw new DomainError('INV_RESERVATION_MISMATCH', 'Stok yang dipesan untuk dokumen ini sudah tidak ada');
      // ADR-019: stock reserved for orders cannot be taken by other documents.
      if (e.delta.isNegative() && reserved.isPositive() && next.raw.lessThan(reserved.raw)) {
        const loc = ctx.locations.get(e.locationId)!;
        throw new DomainError('INV_RESERVED_STOCK', `Stok ${ctx.products.get(e.productId)!.code} di ${loc.code} sudah dipesan sales order; tersedia ${Quantity.of(row.qty_on_hand.toString()).minus(reserved).toString()}`);
      }
      if (e.delta.isNegative()) {
        const loc = ctx.locations.get(e.locationId)!;
        assertBalanceAllowed({
          kind: warehouseKind(ctx.warehouses.get(e.warehouseId)!.branchKind),
          locationType: loc.type,
          newQty: next.toString(),
          productCode: ctx.products.get(e.productId)!.code,
          locationCode: loc.code,
        });
      }
      updates.push({ id: row.id, qty: next.toString(), reserved: reserved.toString() });
    }

    // INV-R03: costed inbound lines move the moving average; everything else uses the current average.
    const costedProducts = [...new Set(lines.filter((l) => l.unitCost != null && Quantity.of(l.qtyBase).isPositive()).map((l) => l.productId))];
    const onHand = await this.companyQty(tx, costedProducts);
    const newAvg = new Map<string, string>();
    const posted: PostedLine[] = lines.map((l) => {
      const current = newAvg.get(l.productId) ?? costs.get(l.productId)!;
      if (l.unitCost != null && Quantity.of(l.qtyBase).isPositive()) {
        const before = onHand.get(l.productId) ?? '0';
        newAvg.set(l.productId, movingAverage(before, current, l.qtyBase, l.unitCost));
        onHand.set(l.productId, Quantity.of(before).plus(l.qtyBase).toString());
        return { ...l, unitCost: Money.of(l.unitCost).raw.toDecimalPlaces(4).toFixed(4) };
      }
      return { ...l, unitCost: current };
    });

    await tx.$executeRaw`
      UPDATE inventory.stock_balances b SET qty_on_hand = v.qty, qty_reserved = v.reserved, updated_at = now()
      FROM unnest(${updates.map((u) => u.id)}::uuid[], ${updates.map((u) => u.qty)}::numeric[], ${updates.map((u) => u.reserved)}::numeric[]) AS v(id, qty, reserved)
      WHERE b.id = v.id`;
    const now = clock.now();
    await tx.stockMovement.createMany({
      data: posted.map((l) => ({
        id: uuidv7(),
        companyId: actor.companyId,
        productId: l.productId,
        locationId: l.locationId,
        warehouseId: l.warehouseId,
        batchId: l.batchId,
        qtyBase: l.qtyBase,
        unitCost: l.unitCost,
        movementType: input.movementType,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceNo: input.sourceNo,
        occurredAt: now,
        createdBy: actor.userId,
      })),
    });
    for (const [productId, avg] of newAvg) {
      await tx.productCost.update({ where: { productId }, data: { avgCost: avg, updatedAt: now } });
    }

    // Rounded once per document, like the stock book (`ledgerValueByWarehouse`/`sourceValue`):
    // rounding each line first drifts the journals away from the stock book over a year.
    const value = Money.sum(posted.map((l) => Money.of(l.qtyBase).times(l.unitCost))).round().toString();
    const firstWh = ctx.warehouses.get(posted[0]!.warehouseId)!;
    await this.outbox.add(
      tx,
      makeEvent<StockPostedPayload>(actor, {
        type: InventoryEvents.StockPosted,
        branchId: input.branchId === undefined ? firstWh.branchId : input.branchId,
        aggregate: { type: input.sourceType, id: input.sourceId, documentNo: input.sourceNo },
        summary: { movementType: input.movementType, value, lines: posted.length },
        payload: {
          movementType: input.movementType,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          sourceNo: input.sourceNo,
          value,
          lines: posted.map((l) => ({ productId: l.productId, warehouseId: l.warehouseId, qtyBase: l.qtyBase, unitCost: l.unitCost })),
        },
      }),
    );
    return { lines: posted, value };
  }

  /**
   * FEFO allocation in a warehouse (INV-R04): locks the involved product costs and the candidate
   * balances, then picks per item. Excludes TRANSIT/QUARANTINE, inactive and locked racks, and
   * expired batches. Throws INV_INSUFFICIENT_STOCK when an item cannot be covered.
   */
  async allocate(
    tx: Tx,
    actor: Actor,
    input: { warehouseId: string; items: { productId: string; qtyBase: string }[]; today: string },
  ): Promise<Map<string, FefoPick[]>> {
    const productIds = [...new Set(input.items.map((i) => i.productId))].sort();
    await this.lockCosts(tx, actor.companyId, productIds);
    const products = await this.products.stockInfo(tx, actor.companyId, productIds);
    const lockedLocs = new Set((await tx.locationLock.findMany({ select: { locationId: true } })).map((l) => l.locationId));
    const locs = (await this.org.locationsOf(tx, actor.companyId, [input.warehouseId])).filter(
      (l) => l.isActive && l.type !== 'TRANSIT' && l.type !== 'QUARANTINE' && !lockedLocs.has(l.id),
    );
    const locCode = new Map(locs.map((l) => [l.id, l.code]));
    const rows = await tx.$queryRaw<(BalanceRow & { batch_no: string | null; expiry_date: Date | null })[]>`
      SELECT b.id, b.product_id, b.location_id, b.batch_id, b.qty_on_hand, b.qty_reserved, bt.batch_no, bt.expiry_date
      FROM inventory.stock_balances b
      LEFT JOIN inventory.batches bt ON bt.id = b.batch_id
      WHERE b.product_id = ANY(${productIds}::uuid[]) AND b.location_id = ANY(${locs.map((l) => l.id)}::uuid[]) AND b.qty_on_hand > b.qty_reserved
      ORDER BY b.product_id, b.location_id, b.batch_id
      FOR UPDATE OF b`;

    const byProduct = new Map<string, FefoCandidate[]>();
    for (const r of rows) {
      const list = byProduct.get(r.product_id) ?? [];
      list.push({
        locationId: r.location_id,
        locationCode: locCode.get(r.location_id)!,
        batchId: r.batch_id,
        batchNo: r.batch_no,
        expiryDate: r.expiry_date ? r.expiry_date.toISOString().slice(0, 10) : null,
        // ADR-019: only what is not reserved can be allocated.
        qtyOnHand: Quantity.of(r.qty_on_hand.toString()).minus(r.qty_reserved.toString()).toString(),
      });
      byProduct.set(r.product_id, list);
    }

    // Several lines may ask for the same product: allocate per product on the summed qty.
    const need = new Map<string, Quantity>();
    for (const i of input.items) need.set(i.productId, (need.get(i.productId) ?? Quantity.zero()).plus(i.qtyBase));
    const result = new Map<string, FefoPick[]>();
    const short: { product: string; shortage: string }[] = [];
    for (const [productId, qty] of need) {
      const r = allocateFefo(byProduct.get(productId) ?? [], qty.toString(), input.today);
      if (Quantity.of(r.shortage).isPositive()) short.push({ product: products.get(productId)?.code ?? productId, shortage: r.shortage });
      result.set(productId, r.picks);
    }
    if (short.length > 0) {
      throw new DomainError(
        'INV_INSUFFICIENT_STOCK',
        `Stok tidak cukup: ${short.map((s) => `${s.product} kurang ${Quantity.of(s.shortage).toString()}`).join(', ')}`,
        { shortages: short },
      );
    }
    return result;
  }

  /**
   * ADR-019: reserve stock FEFO (same allocation as an issue) without moving it. Throws
   * INV_INSUFFICIENT_STOCK when the available (on hand − reserved) stock is short.
   */
  async reserve(tx: Tx, actor: Actor, input: { warehouseId: string; items: { productId: string; qtyBase: string }[]; today: string }): Promise<ReservedPick[]> {
    const picks = await this.allocate(tx, actor, input);
    const out: ReservedPick[] = [...picks].flatMap(([productId, ps]) => ps.map((p) => ({ productId, locationId: p.locationId, batchId: p.batchId, qtyBase: p.qty })));
    for (const p of out) {
      await tx.$executeRaw`
        UPDATE inventory.stock_balances SET qty_reserved = qty_reserved + ${p.qtyBase}::numeric, updated_at = now()
        WHERE product_id = ${p.productId}::uuid AND location_id = ${p.locationId}::uuid AND batch_id = ${p.batchId}::uuid`;
    }
    return out;
  }

  /** Give reserved stock back (order closed, line changed). Missing reservations are ignored. */
  async release(tx: Tx, picks: ReservedPick[]): Promise<void> {
    const sorted = [...picks].sort((a, b) => key(a.productId, a.locationId, a.batchId).localeCompare(key(b.productId, b.locationId, b.batchId)));
    for (const p of sorted) {
      await tx.$executeRaw`
        UPDATE inventory.stock_balances SET qty_reserved = GREATEST(qty_reserved - ${p.qtyBase}::numeric, 0), updated_at = now()
        WHERE product_id = ${p.productId}::uuid AND location_id = ${p.locationId}::uuid AND batch_id = ${p.batchId}::uuid`;
    }
  }

  /**
   * ADR-022: a reservation changes rack/batch (the picker takes another batch). No stock moves; the
   * new rack must have enough free stock. Balances are locked in key order.
   */
  async swapReservation(tx: Tx, input: { productId: string; from: { locationId: string; batchId: string }; to: { locationId: string; batchId: string }; qtyBase: string }): Promise<void> {
    const rows = await tx.$queryRaw<BalanceRow[]>`
      SELECT id, product_id, location_id, batch_id, qty_on_hand, qty_reserved FROM inventory.stock_balances
      WHERE product_id = ${input.productId}::uuid
        AND ((location_id = ${input.from.locationId}::uuid AND batch_id = ${input.from.batchId}::uuid)
          OR (location_id = ${input.to.locationId}::uuid AND batch_id = ${input.to.batchId}::uuid))
      ORDER BY product_id, location_id, batch_id
      FOR UPDATE`;
    const from = rows.find((r) => r.location_id === input.from.locationId && r.batch_id === input.from.batchId);
    const to = rows.find((r) => r.location_id === input.to.locationId && r.batch_id === input.to.batchId);
    if (!from || Quantity.of(from.qty_reserved.toString()).lessThan(input.qtyBase)) throw new DomainError('INV_RESERVATION_MISMATCH', 'Stok yang dipesan untuk dokumen ini sudah tidak ada');
    const free = to ? Quantity.of(to.qty_on_hand.toString()).minus(to.qty_reserved.toString()) : Quantity.zero();
    if (!to || free.lessThan(input.qtyBase)) throw new DomainError('INV_INSUFFICIENT_STOCK', `Stok tersedia di rak pengganti ${free.toString()}, perlu ${Quantity.of(input.qtyBase).toString()}`);
    await tx.$executeRaw`UPDATE inventory.stock_balances SET qty_reserved = qty_reserved - ${input.qtyBase}::numeric, updated_at = now() WHERE id = ${from.id}::uuid`;
    await tx.$executeRaw`UPDATE inventory.stock_balances SET qty_reserved = qty_reserved + ${input.qtyBase}::numeric, updated_at = now() WHERE id = ${to.id}::uuid`;
  }

  /** Find or create a batch; an existing batch keeps its expiry (a different one is an error). */
  async ensureBatch(tx: Tx, companyId: string, productId: string, batchNo: string, expiryDate: string | null): Promise<string> {
    const existing = await tx.batch.findUnique({ where: { productId_batchNo: { productId, batchNo } } });
    if (existing) {
      const ed = existing.expiryDate ? existing.expiryDate.toISOString().slice(0, 10) : null;
      if (expiryDate !== null && ed !== expiryDate) {
        throw new DomainError('INV_BATCH_EXPIRY_MISMATCH', `Batch ${batchNo} sudah tercatat dengan ED ${ed ?? '-'}`, { batchNo, expiryDate: ed });
      }
      return existing.id;
    }
    const id = uuidv7();
    await tx.batch.create({ data: { id, companyId, productId, batchNo, expiryDate: expiryDate ? new Date(`${expiryDate}T00:00:00Z`) : null } });
    return id;
  }

  /** Current average cost per base unit (0 when never costed). */
  async averageCosts(tx: Tx | Prisma.TransactionClient, productIds: string[]): Promise<Map<string, string>> {
    const rows = await tx.productCost.findMany({ where: { productId: { in: productIds } }, select: { productId: true, avgCost: true } });
    const m = new Map(rows.map((r) => [r.productId, r.avgCost.toFixed(4)]));
    for (const id of productIds) if (!m.has(id)) m.set(id, '0.0000');
    return m;
  }

  // ── internals ────────────────────────────────────────────────────────────
  private async context(tx: Tx, companyId: string, lines: PostLine[]) {
    const products = await this.products.stockInfo(tx, companyId, lines.map((l) => l.productId));
    const missingProduct = lines.find((l) => !products.has(l.productId));
    if (missingProduct) throw new DomainError('INV_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
    const locations = await this.org.locations(tx, companyId, lines.map((l) => l.locationId));
    const missingLoc = lines.find((l) => !locations.has(l.locationId));
    if (missingLoc) throw new DomainError('INV_LOCATION_NOT_FOUND', 'Lokasi rak tidak ditemukan');
    const warehouses = await this.org.warehouses(tx, companyId, [...locations.values()].map((l) => l.warehouseId));
    return { products, locations, warehouses } as {
      products: Map<string, StockProductRef>;
      locations: Map<string, LocationInfo>;
      warehouses: Map<string, WarehouseInfo>;
    };
  }

  /** INV-R05: a rack under count accepts no movement (except the posting of that count). */
  private async assertUnlocked(tx: Tx, locationIds: string[], exceptCount?: string) {
    const locks = await tx.locationLock.findMany({ where: { locationId: { in: locationIds } } });
    const blocking = locks.filter((l) => l.countId !== exceptCount);
    if (blocking.length > 0) {
      throw new DomainError('INV_LOCATION_LOCKED', 'Rak sedang di-stock opname; pergerakan stok ditahan sampai opname selesai.', {
        locationIds: blocking.map((l) => l.locationId),
      });
    }
  }

  /** Lock (creating if needed) the average-cost rows, ordered by product id. Returns avg per product. */
  private async lockCosts(tx: Tx, companyId: string, productIds: string[]): Promise<Map<string, string>> {
    if (productIds.length === 0) return new Map();
    await tx.$executeRaw`
      INSERT INTO inventory.product_costs (product_id, company_id)
      SELECT p, ${companyId}::uuid FROM unnest(${productIds}::uuid[]) AS p
      ON CONFLICT (product_id) DO NOTHING`;
    const rows = await tx.$queryRaw<{ product_id: string; avg_cost: Prisma.Decimal }[]>`
      SELECT product_id, avg_cost FROM inventory.product_costs
      WHERE product_id = ANY(${productIds}::uuid[])
      ORDER BY product_id
      FOR UPDATE`;
    return new Map(rows.map((r) => [r.product_id, r.avg_cost.toFixed(4)]));
  }

  /** Company-wide qty per product (all warehouses, incl. TRANSIT and negative stores), for the average. */
  private async companyQty(tx: Tx, productIds: string[]): Promise<Map<string, string>> {
    if (productIds.length === 0) return new Map();
    const rows = await tx.$queryRaw<{ product_id: string; qty: Prisma.Decimal }[]>`
      SELECT product_id, COALESCE(SUM(qty_on_hand), 0) AS qty FROM inventory.stock_balances
      WHERE product_id = ANY(${productIds}::uuid[]) GROUP BY product_id`;
    return new Map(rows.map((r) => [r.product_id, r.qty.toString()]));
  }
}

export { NIL_BATCH };
