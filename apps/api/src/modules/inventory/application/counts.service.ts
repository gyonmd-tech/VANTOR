import { Injectable } from '@nestjs/common';
import { DomainError, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { CountDto, CountEntriesDto, CountStatus, CountSummaryDto, CreateCountDto, DocListQuery, Paginated } from '@vantor/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import type { WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { assertCountAction, countVariances, type CountAction } from '../domain/documents.js';
import { NIL_BATCH, resolveBatch, warehouseKind } from '../domain/stock.js';
import { AdjustmentsService } from './adjustments.service.js';
import { InventoryScope, isoDate, toProductBrief, toWarehouseBrief } from './support.js';

type CountRow = Prisma.StockCountGetPayload<{ include: { lines: true } }>;

/**
 * Stock counts (spec C6, ADR-014): lock the racks, snapshot the system qty, count (scan), submit →
 * the differences become an ADJ adjustment; approved → POSTED and racks unlocked; rejected → recount.
 */
@Injectable()
export class CountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly adjustments: AdjustmentsService,
    private readonly scope: InventoryScope,
  ) {}

  create(actor: Actor, dto: CreateCountDto): Promise<CountDto> {
    return this.prisma.tx(async (tx) => {
      const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
      const locs = await this.scope.org.locations(tx, actor.companyId, dto.locationIds);
      for (const id of dto.locationIds) {
        const l = locs.get(id);
        if (!l || l.warehouseId !== wh.id) throw new DomainError('INV_LOCATION_NOT_FOUND', `Rak bukan milik gudang ${wh.code}`);
        if (l.type === 'TRANSIT') throw new DomainError('INV_TRANSIT_MANAGED', 'Rak TRANSIT tidak di-opname (dikelola sistem)');
      }
      const id = uuidv7();
      const locationIds = [...new Set(dto.locationIds)];
      // ADR-014: the PK on location_id makes a second concurrent count of the same rack fail.
      const taken = await tx.$queryRaw<{ location_id: string }[]>`
        INSERT INTO inventory.location_locks (location_id, count_id)
        SELECT l, ${id}::uuid FROM unnest(${locationIds}::uuid[]) AS l
        ON CONFLICT (location_id) DO NOTHING
        RETURNING location_id`;
      if (taken.length !== locationIds.length) {
        const free = new Set(taken.map((t) => t.location_id));
        const busy = locationIds.filter((l) => !free.has(l)).map((l) => locs.get(l)!.code);
        throw new DomainError('INV_LOCATION_COUNT_CONFLICT', `Rak ${busy.join(', ')} sedang di-opname sesi lain`, { locations: busy });
      }

      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'CNT', branchId: wh.branchId, date: clock.now() });
      const snapshot = await tx.stockBalance.findMany({
        where: { locationId: { in: locationIds }, NOT: { qtyOnHand: 0 } },
        select: { locationId: true, productId: true, batchId: true, qtyOnHand: true },
      });
      await tx.stockCount.create({
        data: {
          id,
          companyId: actor.companyId,
          docNo,
          warehouseId: wh.id,
          status: 'COUNTING',
          notes: dto.notes,
          createdBy: actor.userId,
          lines: {
            create: snapshot.map((s) => ({ id: uuidv7(), locationId: s.locationId, productId: s.productId, batchId: s.batchId, systemQty: s.qtyOnHand })),
          },
        },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'inventory.stock_count',
        entityId: id,
        after: { docNo, warehouse: wh.code, locations: locationIds.map((l) => locs.get(l)!.code), lines: snapshot.length },
      });
      return this.load(tx, actor, id);
    });
  }

  /** Record counted quantities (scan or type). A product not in the snapshot gets a new line. */
  enter(actor: Actor, id: string, dto: CountEntriesDto): Promise<CountDto> {
    return this.act(actor, id, 'count', async (tx, c, wh) => {
      const lockedLocs = new Set((await tx.locationLock.findMany({ where: { countId: c.id } })).map((l) => l.locationId));
      const products = await this.scope.products.stockInfo(tx, actor.companyId, dto.entries.map((e) => e.productId));
      const now = clock.now();
      for (const [i, e] of dto.entries.entries()) {
        if (!lockedLocs.has(e.locationId)) throw new DomainError('INV_LOCATION_NOT_IN_COUNT', `Baris ${i + 1}: rak ini bukan bagian opname ${c.docNo}`);
        const p = products.get(e.productId);
        if (!p) throw new DomainError('INV_PRODUCT_NOT_FOUND', `Baris ${i + 1}: produk tidak ditemukan`);
        const batchId = resolveBatch({ kind: warehouseKind(wh.branchKind), trackBatch: p.trackBatch, batchId: e.batchId, productCode: p.code });
        if (batchId !== NIL_BATCH && !(await tx.batch.findFirst({ where: { id: batchId, productId: p.id } }))) {
          throw new DomainError('INV_BATCH_UNKNOWN', `Baris ${i + 1}: batch tidak ditemukan`);
        }
        const existing = c.lines.find((l) => l.locationId === e.locationId && l.productId === p.id && l.batchId === batchId);
        if (existing) {
          await tx.stockCountLine.update({ where: { id: existing.id }, data: { countedQty: e.countedQty, countedBy: actor.userId, countedAt: now } });
        } else {
          const bal = await tx.stockBalance.findUnique({ where: { productId_locationId_batchId: { productId: p.id, locationId: e.locationId, batchId } } });
          const line = await tx.stockCountLine.create({
            data: { id: uuidv7(), countId: c.id, locationId: e.locationId, productId: p.id, batchId, systemQty: bal?.qtyOnHand ?? 0, countedQty: e.countedQty, countedBy: actor.userId, countedAt: now },
          });
          c.lines.push(line);
        }
      }
      return {};
    });
  }

  /** All lines counted → differences go to approval as one adjustment; no difference → POSTED at once. */
  submit(actor: Actor, id: string): Promise<CountDto> {
    return this.act(actor, id, 'submit', async (tx, c, wh) => {
      const variances = countVariances(
        c.lines.map((l) => ({ locationId: l.locationId, productId: l.productId, batchId: l.batchId, systemQty: l.systemQty.toString(), countedQty: l.countedQty?.toString() ?? null })),
      );
      const now = clock.now();
      if (variances.length === 0) {
        await tx.locationLock.deleteMany({ where: { countId: c.id } });
        return { status: 'POSTED', submittedAt: now, postedAt: now };
      }
      // Status first: an auto-approved adjustment posts immediately and marks the count POSTED itself.
      await tx.stockCount.update({ where: { id: c.id }, data: { status: 'PENDING_APPROVAL', submittedAt: now } });
      const adj = await this.adjustments.createInternal(tx, actor, {
        warehouseId: wh.id,
        reason: 'SELISIH',
        sourceType: 'COUNT',
        sourceId: c.id,
        notes: `Selisih opname ${c.docNo}${c.notes ? ` — ${c.notes}` : ''}`,
        lines: variances.map((v) => ({ productId: v.productId, locationId: v.locationId, batchId: v.batchId, qtyBase: Quantity.of(v.diff).toString() })),
      });
      return { adjId: adj.id };
    });
  }

  cancel(actor: Actor, id: string): Promise<CountDto> {
    return this.act(actor, id, 'cancel', async (tx, c) => {
      await tx.locationLock.deleteMany({ where: { countId: c.id } });
      return { status: 'CANCELLED' };
    });
  }

  async list(actor: Actor, q: DocListQuery): Promise<Paginated<CountSummaryDto>> {
    const whs = await this.scope.accessible(this.prisma, actor, q.warehouseId);
    const where: Prisma.StockCountWhereInput = {
      companyId: actor.companyId,
      warehouseId: { in: [...whs.keys()] },
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.stockCount.count({ where }),
      this.prisma.stockCount.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const stats = rows.length
      ? await this.prisma.$queryRaw<{ count_id: string; total: bigint; counted: bigint }[]>`
          SELECT count_id, COUNT(*) AS total, COUNT(counted_qty) AS counted FROM inventory.stock_count_lines
          WHERE count_id = ANY(${rows.map((r) => r.id)}::uuid[]) GROUP BY count_id`
      : [];
    const byId = new Map(stats.map((s) => [s.count_id, s]));
    const locks = await this.locationsByCount(this.prisma, actor, rows);
    return {
      data: rows.map((r) => ({
        ...this.header(r, whs.get(r.warehouseId)!, locks.get(r.id) ?? []),
        lineCount: Number(byId.get(r.id)?.total ?? 0),
        countedCount: Number(byId.get(r.id)?.counted ?? 0),
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<CountDto> {
    return this.load(this.prisma, actor, id);
  }

  // ── internals ────────────────────────────────────────────────────────────
  private act(
    actor: Actor,
    id: string,
    action: CountAction,
    apply: (tx: Tx, c: CountRow, wh: WarehouseInfo) => Promise<Prisma.StockCountUpdateInput>,
  ): Promise<CountDto> {
    return this.prisma.tx(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM inventory.stock_counts WHERE id = ${id}::uuid AND company_id = ${actor.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new DomainError('INV_COUNT_NOT_FOUND', 'Opname tidak ditemukan');
      const c = await tx.stockCount.findUniqueOrThrow({ where: { id }, include: { lines: true } });
      const wh = await this.scope.warehouse(tx, actor, c.warehouseId);
      assertCountAction(c.status as CountStatus, action);
      const data = await apply(tx, c, wh);
      if (Object.keys(data).length > 0) await tx.stockCount.update({ where: { id }, data });
      if (action !== 'count') {
        await this.audit.record(tx, actor, { action: action.toUpperCase(), entity: 'inventory.stock_count', entityId: id, before: { status: c.status }, after: { docNo: c.docNo, ...data } });
      }
      return this.load(tx, actor, id);
    }, { timeoutMs: 30_000 });
  }

  /** Racks of each count: from its locks while open, else from its lines. */
  private async locationsByCount(db: Tx | PrismaService, actor: Actor, rows: { id: string }[]): Promise<Map<string, string[]>> {
    const ids = rows.map((r) => r.id);
    // Sequential: `db` may be a transaction (one connection) — parallel queries on it are not allowed.
    const locks = await db.locationLock.findMany({ where: { countId: { in: ids } } });
    const lines = await db.stockCountLine.findMany({ where: { countId: { in: ids } }, select: { countId: true, locationId: true }, distinct: ['countId', 'locationId'] });
    const m = new Map<string, Set<string>>();
    for (const r of [...locks.map((l) => ({ countId: l.countId, locationId: l.locationId })), ...lines]) {
      const s = m.get(r.countId) ?? new Set<string>();
      s.add(r.locationId);
      m.set(r.countId, s);
    }
    return new Map([...m].map(([k, v]) => [k, [...v]]));
  }

  private header(
    r: { id: string; docNo: string; status: string; notes: string | null; adjId: string | null; createdAt: Date; submittedAt: Date | null; postedAt: Date | null },
    wh: WarehouseInfo,
    locationIds: string[],
    codes?: Map<string, string>,
  ): Omit<CountDto, 'lines'> {
    return {
      id: r.id,
      docNo: r.docNo,
      warehouse: toWarehouseBrief(wh),
      status: r.status as CountStatus,
      notes: r.notes,
      adjId: r.adjId,
      createdAt: r.createdAt.toISOString(),
      submittedAt: r.submittedAt?.toISOString() ?? null,
      postedAt: r.postedAt?.toISOString() ?? null,
      locations: locationIds.map((id) => ({ id, code: codes?.get(id) ?? '' })),
    };
  }

  private async load(db: Tx | PrismaService, actor: Actor, id: string): Promise<CountDto> {
    const c = await db.stockCount.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: true } });
    if (!c) throw new DomainError('INV_COUNT_NOT_FOUND', 'Opname tidak ditemukan');
    const wh = (await this.scope.org.warehouses(db, actor.companyId, [c.warehouseId])).get(c.warehouseId)!;
    if (!this.scope.canView(actor, wh)) throw new DomainError('INV_COUNT_NOT_FOUND', 'Opname tidak ditemukan');
    const locIds = (await this.locationsByCount(db, actor, [c])).get(c.id) ?? [];
    const locs = await this.scope.org.locations(db, actor.companyId, locIds);
    const codes = new Map([...locs].map(([k, v]) => [k, v.code]));
    const products = await this.scope.products.byIds(db, actor.companyId, c.lines.map((l) => l.productId));
    const batches = await db.batch.findMany({ where: { id: { in: c.lines.map((l) => l.batchId) } } });
    const batchById = new Map(batches.map((b) => [b.id, b]));
    const lines = [...c.lines].sort((a, b) => {
      const la = codes.get(a.locationId) ?? '';
      const lb = codes.get(b.locationId) ?? '';
      if (la !== lb) return la < lb ? -1 : 1;
      const pa = products.get(a.productId)?.code ?? '';
      const pb = products.get(b.productId)?.code ?? '';
      return pa < pb ? -1 : pa > pb ? 1 : 0;
    });
    return {
      ...this.header(c, wh, [...locIds].sort((a, b) => ((codes.get(a) ?? '') < (codes.get(b) ?? '') ? -1 : 1)), codes),
      lines: lines.map((l) => {
        const b = batchById.get(l.batchId);
        return {
          id: l.id,
          location: { id: l.locationId, code: codes.get(l.locationId) ?? '?' },
          product: toProductBrief(products.get(l.productId), l.productId),
          batch: b ? { id: b.id, batchNo: b.batchNo, expiryDate: isoDate(b.expiryDate) } : null,
          systemQty: l.systemQty.toFixed(4),
          countedQty: l.countedQty?.toFixed(4) ?? null,
          countedAt: l.countedAt?.toISOString() ?? null,
        };
      }),
    };
  }
}
