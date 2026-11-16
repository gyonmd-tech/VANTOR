import { Injectable } from '@nestjs/common';
import { DomainError, Quantity, clock } from '@vantor/domain-kit';
import type { MovementType } from '@vantor/contracts';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade } from '../../core/organization/public/organization.facade.js';
import { StockEngine, type PostLine, type PostResult, type ReservedPick } from '../application/stock-engine.js';
import { TransfersService } from '../application/transfers.service.js';
export type { ReservedPick } from '../application/stock-engine.js';
import { jakartaToday, pickDefaultLocation, warehouseKind } from '../domain/stock.js';

type Source = { movementType: MovementType; sourceType: string; sourceId: string; sourceNo: string };

export type ReceiveInput = Source & {
  warehouseId: string;
  /** Rack to put the goods; default staging → storage → display. */
  locationId?: string;
  /** `locationId` per line overrides the document rack (e.g. damaged goods to quarantine). */
  lines: { productId: string; qtyBase: string; unitCost: string | null; batchNo?: string | null; expiryDate?: string | null; locationId?: string }[];
};
export type IssueExactInput = Source & {
  /** Out of exactly this rack & batch (e.g. a purchase return from quarantine). */
  lines: { productId: string; locationId: string; batchId: string | null; qtyBase: string }[];
};
export type TransferBrief = { id: string; docNo: string; status: string; fromWarehouseId: string; toWarehouseId: string; createdAt: Date; lines: { productId: string; uomCode: string; factor: string; qty: string }[] };
export type IssueInput = Source & {
  warehouseId: string;
  /** Store: rack to take from (default display → storage). Warehouse: ignored, FEFO decides. */
  locationId?: string;
  lines: { productId: string; qtyBase: string }[];
};

/**
 * What other modules (Purchasing M3, Sales/Distribution M6, POS M7) may ask the inventory module.
 * Every method runs INSIDE the caller's transaction (ADR-004: synchronous facade) so the document
 * and its stock movements commit together.
 */
@Injectable()
export class InventoryFacade {
  constructor(
    private readonly engine: StockEngine,
    private readonly org: OrganizationFacade,
    private readonly transfers: TransfersService,
  ) {}

  /** Goods in (purchase receipt, sales return). Costed lines update the moving average. */
  async receive(tx: Tx, actor: Actor, input: ReceiveInput): Promise<PostResult> {
    const locationId = input.locationId ?? (await this.defaultLocation(tx, actor, input.warehouseId, ['STAGING', 'STORAGE', 'DISPLAY']));
    const lines: PostLine[] = [];
    for (const l of input.lines) {
      const batchId = l.batchNo ? await this.engine.ensureBatch(tx, actor.companyId, l.productId, l.batchNo, l.expiryDate ?? null) : null;
      lines.push({ productId: l.productId, locationId: l.locationId ?? locationId, batchId, qtyBase: Quantity.of(l.qtyBase).toString(), unitCost: l.unitCost });
    }
    return this.engine.post(tx, actor, { ...input, lines });
  }

  /**
   * Goods out (delivery, cashier sale). Warehouse: FEFO across racks, never negative (INV-R01).
   * Store: from one rack, may go negative (shown in Exceptions, ADR-013).
   */
  async issue(tx: Tx, actor: Actor, input: IssueInput): Promise<PostResult> {
    const wh = (await this.org.warehouses(tx, actor.companyId, [input.warehouseId])).get(input.warehouseId);
    if (!wh) throw new DomainError('INV_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    let lines: PostLine[];
    if (warehouseKind(wh.branchKind) === 'STORE') {
      const locationId = input.locationId ?? (await this.defaultLocation(tx, actor, wh.id, ['DISPLAY', 'STORAGE']));
      lines = input.lines.map((l) => ({ productId: l.productId, locationId, batchId: null, qtyBase: Quantity.of(l.qtyBase).negate().toString() }));
    } else {
      const picks = await this.engine.allocate(tx, actor, { warehouseId: wh.id, items: input.lines, today: jakartaToday() });
      lines = [...picks].flatMap(([productId, ps]) =>
        ps.map((p) => ({ productId, locationId: p.locationId, batchId: p.batchId, qtyBase: Quantity.of(p.qty).negate().toString() })),
      );
    }
    return this.engine.post(tx, actor, { ...input, lines });
  }

  /** Goods out of a given rack & batch; the warehouse rules (never negative) still apply. */
  async issueExact(tx: Tx, actor: Actor, input: IssueExactInput): Promise<PostResult> {
    return this.engine.post(tx, actor, {
      ...input,
      lines: input.lines.map((l) => ({ productId: l.productId, locationId: l.locationId, batchId: l.batchId, qtyBase: Quantity.of(l.qtyBase).negate().toString() })),
    });
  }

  /** ADR-019: reserve stock FEFO for an order (warehouse only). Returns the picks to keep. */
  async reserve(tx: Tx, actor: Actor, input: { warehouseId: string; items: { productId: string; qtyBase: string }[] }): Promise<ReservedPick[]> {
    const wh = (await this.org.warehouses(tx, actor.companyId, [input.warehouseId])).get(input.warehouseId);
    if (!wh) throw new DomainError('INV_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    if (warehouseKind(wh.branchKind) === 'STORE') throw new DomainError('INV_RESERVE_STORE', 'Reservasi stok hanya untuk gudang (bukan toko)');
    const items = input.items.filter((i) => Quantity.of(i.qtyBase).isPositive());
    if (items.length === 0) return [];
    return this.engine.reserve(tx, actor, { warehouseId: wh.id, items, today: jakartaToday() });
  }

  async release(tx: Tx, picks: ReservedPick[]): Promise<void> {
    await this.engine.release(tx, picks.filter((p) => Quantity.of(p.qtyBase).isPositive()));
  }

  /** Goods out of reserved racks & batches (delivery departure); returns what was posted with its cost. */
  async issueReserved(tx: Tx, actor: Actor, input: Source & { picks: ReservedPick[] }): Promise<PostResult> {
    return this.engine.post(tx, actor, {
      ...input,
      lines: input.picks.map((p) => ({ productId: p.productId, locationId: p.locationId, batchId: p.batchId, qtyBase: Quantity.of(p.qtyBase).negate().toString(), fromReserved: true })),
    });
  }

  /**
   * ADR-022: picked goods move rack → rack (STAGING) together with their reservation. Internal
   * movement at the current average (same value in and out → no journal).
   */
  async moveReserved(tx: Tx, actor: Actor, input: Omit<Source, 'movementType'> & { toLocationId: string; picks: ReservedPick[] }): Promise<PostResult> {
    const lines: PostLine[] = [];
    for (const p of input.picks) {
      if (!Quantity.of(p.qtyBase).isPositive() || p.locationId === input.toLocationId) continue;
      lines.push({ productId: p.productId, locationId: p.locationId, batchId: p.batchId, qtyBase: Quantity.of(p.qtyBase).negate().toString(), fromReserved: true });
      lines.push({ productId: p.productId, locationId: input.toLocationId, batchId: p.batchId, qtyBase: Quantity.of(p.qtyBase).toString(), fromReserved: true });
    }
    return this.engine.post(tx, actor, { movementType: 'PCK', sourceType: input.sourceType, sourceId: input.sourceId, sourceNo: input.sourceNo, lines });
  }

  /** ADR-022: the reservation moves to another rack/batch of the same product (no stock movement). */
  async swapReservation(tx: Tx, input: { productId: string; from: { locationId: string; batchId: string }; to: { locationId: string; batchId: string }; qtyBase: string }): Promise<void> {
    await this.engine.swapReservation(tx, input);
  }

  /** Free stock (on hand − reserved) of one product per rack & batch in a warehouse — substitution candidates (DST-R02). */
  async freeStock(db: Tx | PrismaService, companyId: string, warehouseId: string, productId: string): Promise<{ locationId: string; locationCode: string; locationType: string; locationActive: boolean; batchId: string; batchNo: string | null; expiryDate: string | null; availableBase: string }[]> {
    const locs = new Map((await this.org.locationsOf(db, companyId, [warehouseId])).map((l) => [l.id, l]));
    const rows = await db.$queryRaw<{ location_id: string; batch_id: string; free: string; batch_no: string | null; expiry_date: Date | null }[]>`
      SELECT b.location_id, b.batch_id, (b.qty_on_hand - b.qty_reserved)::text AS free, bt.batch_no, bt.expiry_date
      FROM inventory.stock_balances b LEFT JOIN inventory.batches bt ON bt.id = b.batch_id
      WHERE b.company_id = ${companyId}::uuid AND b.warehouse_id = ${warehouseId}::uuid AND b.product_id = ${productId}::uuid AND b.qty_on_hand > b.qty_reserved`;
    return rows
      .filter((r) => locs.has(r.location_id))
      .map((r) => {
        const l = locs.get(r.location_id)!;
        return { locationId: r.location_id, locationCode: l.code, locationType: l.type, locationActive: l.isActive, batchId: r.batch_id, batchNo: r.batch_no, expiryDate: r.expiry_date ? r.expiry_date.toISOString().slice(0, 10) : null, availableBase: Quantity.of(r.free).toString() };
      })
      .sort((a, b) => (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999') || a.locationCode.localeCompare(b.locationCode));
  }

  /** Batch numbers & expiry by id (documents of other modules show them). */
  async batches(db: Tx | PrismaService, ids: string[]): Promise<Map<string, { id: string; batchNo: string; expiryDate: string | null }>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.batch.findMany({ where: { id: { in: unique } }, select: { id: true, batchNo: true, expiryDate: true } });
    return new Map(rows.map((r) => [r.id, { id: r.id, batchNo: r.batchNo, expiryDate: r.expiryDate ? r.expiryDate.toISOString().slice(0, 10) : null }]));
  }

  /** The STAGING rack of a warehouse where picked goods wait for loading (ADR-022). */
  async stagingLocation(tx: Tx | PrismaService, companyId: string, warehouseId: string): Promise<string> {
    const locs = await this.org.locationsOf(tx, companyId, [warehouseId]);
    const loc = pickDefaultLocation(locs, ['STAGING']);
    if (!loc) throw new DomainError('INV_LOCATION_NOT_FOUND', 'Gudang belum punya rak STAGING untuk barang siap muat');
    return loc.id;
  }

  // ── M6: transfers carried by a trip ──
  /** Transfers by id, or the APPROVED ones leaving a warehouse (trip candidates). */
  async transferBriefs(db: Tx | PrismaService, companyId: string, filter: { ids?: string[]; fromWarehouseId?: string }): Promise<TransferBrief[]> {
    const rows = await db.stockTransfer.findMany({
      where: { companyId, ...(filter.ids ? { id: { in: filter.ids } } : { status: 'APPROVED', fromWarehouseId: filter.fromWarehouseId }) },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      docNo: r.docNo,
      status: r.status,
      fromWarehouseId: r.fromWarehouseId,
      toWarehouseId: r.toWarehouseId,
      createdAt: r.createdAt,
      lines: r.lines.map((l) => ({ productId: l.productId, uomCode: l.uomCode, factor: l.factor.toString(), qty: (l.qtyApproved ?? l.qtyRequested).toString() })),
    }));
  }

  /** APPROVED → SHIPPED inside the caller's transaction (the trip departs). */
  async shipTransfer(tx: Tx, actor: Actor, transferId: string): Promise<void> {
    await this.transfers.shipTx(tx, actor, transferId, null);
  }

  /** Goods back in at a known cost (rejected delivery, sales return) — keeps the average (cost = issue cost). */
  async receiveAtCost(tx: Tx, actor: Actor, input: Source & { lines: { productId: string; locationId: string; batchId: string | null; qtyBase: string; unitCost: string }[] }): Promise<PostResult> {
    return this.engine.post(tx, actor, { ...input, lines: input.lines.map((l) => ({ ...l, qtyBase: Quantity.of(l.qtyBase).toString() })) });
  }

  /** Default rack of a warehouse for goods coming back (staging → storage). */
  async returnLocation(tx: Tx, actor: Actor, warehouseId: string, kind: 'GOOD' | 'DAMAGED'): Promise<string> {
    if (kind === 'DAMAGED') {
      const locs = await this.org.locationsOf(tx, actor.companyId, [warehouseId]);
      const q = locs.find((l) => l.isActive && l.type === 'QUARANTINE');
      if (!q) throw new DomainError('INV_LOCATION_NOT_FOUND', 'Gudang belum punya rak karantina');
      return q.id;
    }
    return this.defaultLocation(tx, actor, warehouseId, ['STAGING', 'STORAGE', 'DISPLAY']);
  }

  /**
   * Stock-ledger value (Σ qty × unit cost) per warehouse up to a moment — the "nilai buku stok"
   * Accounting reconciles its Inventory account against (spec m4 C9).
   */
  async ledgerValueByWarehouse(db: Tx | PrismaService, companyId: string, upTo?: Date): Promise<Map<string, string>> {
    const rows = await db.$queryRaw<{ warehouse_id: string; value: string }[]>`
      SELECT warehouse_id, ROUND(SUM(qty_base * unit_cost), 2)::text AS value
      FROM inventory.stock_movements
      WHERE company_id = ${companyId}::uuid AND occurred_at <= ${upTo ?? clock.now()}
      GROUP BY warehouse_id`;
    return new Map(rows.map((r) => [r.warehouse_id, r.value]));
  }

  /** Signed value a document posted to the stock ledger (e.g. a purchase return, for its journal). */
  /** M7c: moving-average cost per base unit (0 when never received). */
  async avgCosts(db: Tx | PrismaService, companyId: string, productIds: string[]): Promise<Map<string, string>> {
    const rows = await db.productCost.findMany({ where: { companyId, productId: { in: [...new Set(productIds)] } }, select: { productId: true, avgCost: true } });
    return new Map(rows.map((r) => [r.productId, r.avgCost.toString()]));
  }

  async sourceValue(db: Tx | PrismaService, companyId: string, sourceType: string, sourceId: string): Promise<string> {
    const rows = await db.$queryRaw<{ value: string | null }[]>`
      SELECT ROUND(SUM(qty_base * unit_cost), 2)::text AS value FROM inventory.stock_movements
      WHERE company_id = ${companyId}::uuid AND source_type = ${sourceType} AND source_id = ${sourceId}::uuid`;
    return rows[0]?.value ?? '0.00';
  }

  private async defaultLocation(tx: Tx, actor: Actor, warehouseId: string, prefer: string[]): Promise<string> {
    const locs = await this.org.locationsOf(tx, actor.companyId, [warehouseId]);
    const loc = pickDefaultLocation(locs, prefer);
    if (!loc) throw new DomainError('INV_LOCATION_NOT_FOUND', 'Gudang belum punya rak yang bisa dipakai');
    return loc.id;
  }
}
