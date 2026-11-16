import { Injectable } from '@nestjs/common';
import { DomainError, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { DistListQuery, Paginated, PickAlternativeDto, PickLineStatus, PickListDto, PickListSummaryDto, PickStatus, PickableDeliveryDto } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { pickListStatus, sortPickLines, splitShort, validateSwap } from '../domain/distribution.js';
import { DistributionScope, type Db, dateOnly, jakartaToday, ref, toDate } from './support.js';

type Row = Prisma.PickListGetPayload<{ include: { lines: true } }>;
type Line = Row['lines'][number];

/**
 * Pick lists (spec m6 D2, ADR-022): stock goes rack → STAGING together with its reservation; the
 * picker may substitute a batch/rack (DST-R02) or mark a line short.
 */
@Injectable()
export class PickListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly scope: DistributionScope,
  ) {}

  /** DST-R01: DRAFT deliveries of the warehouse not on an active pick list. */
  async pickable(actor: Actor, warehouseId: string): Promise<PickableDeliveryDto[]> {
    const wh = await this.scope.warehouse(this.prisma, actor, warehouseId);
    const rows = await this.scope.sales.deliveryBriefs(this.prisma, actor.companyId, { warehouseId: wh.id, state: 'PICKABLE' });
    const customers = await this.scope.partners.customers(this.prisma, actor.companyId, rows.map((r) => r.customerId));
    return rows.map((r) => ({ id: r.id, docNo: r.docNo, customer: ref(customers.get(r.customerId), r.customerId), deliveryDate: r.deliveryDate, lineCount: r.lines.length, order: r.order }));
  }

  create(actor: Actor, dto: { warehouseId: string; deliveryIds: string[]; notes: string | null }): Promise<PickListDto> {
    return this.prisma.tx(
      async (tx) => {
        const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
        await this.scope.inventory.stagingLocation(tx, actor.companyId, wh.id); // must exist before anything is planned
        const id = uuidv7();
        const plan = await this.scope.sales.planPick(tx, actor, { warehouseId: wh.id, deliveryIds: dto.deliveryIds, pickListId: id });
        if (plan.length === 0) throw new DomainError('DST_PICK_EMPTY', 'Tidak ada barang yang perlu diambil');
        const prods = await this.scope.products.byIds(tx, actor.companyId, plan.map((p) => p.productId));
        const locs = await this.scope.org.locations(tx, actor.companyId, plan.map((p) => p.locationId));
        const batches = await this.scope.inventory.batches(tx, plan.map((p) => p.batchId));
        const sorted = sortPickLines(plan.map((p) => ({ ...p, locationCode: locs.get(p.locationId)?.code ?? '', productCode: prods.get(p.productId)?.code ?? '', batchNo: batches.get(p.batchId)?.batchNo ?? null })));
        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PCK', branchId: wh.branchId, date: toDate(jakartaToday()) });
        await tx.pickList.create({
          data: {
            id,
            companyId: actor.companyId,
            docNo,
            warehouseId: wh.id,
            status: 'OPEN',
            notes: dto.notes,
            createdBy: actor.userId,
            lines: { create: sorted.map((p, i) => ({ id: uuidv7(), lineNo: i + 1, deliveryId: p.deliveryId, deliveryLineId: p.deliveryLineId, productId: p.productId, locationId: p.locationId, batchId: p.batchId, qtyBase: p.qtyBase, status: 'PENDING' })) },
          },
        });
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'distribution.pick_list', entityId: id, after: { docNo, deliveries: dto.deliveryIds.length, lines: sorted.length } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  /** Diambil: the whole line goes rack → STAGING (reservation follows). */
  pick(actor: Actor, id: string, lineId: string): Promise<PickListDto> {
    return this.onLine(actor, id, lineId, 'PICK', async (tx, pl, line, staging) => {
      await this.toStaging(tx, actor, pl, line, staging, line.qtyBase.toString());
      return { status: 'PICKED', pickedQtyBase: line.qtyBase.toString() };
    });
  }

  /** Ganti batch/rak (DST-R02): the reservation moves to another rack/batch; the line stays to be picked there. */
  swap(actor: Actor, id: string, lineId: string, dto: { locationId: string; batchId: string; reason: string }): Promise<PickListDto> {
    return this.onLine(actor, id, lineId, 'SWAP', async (tx, pl, line) => {
      if (dto.locationId === line.locationId && dto.batchId === line.batchId) throw new DomainError('DST_SWAP_INVALID', 'Pilih rak/batch yang berbeda');
      const delivery = (await this.scope.sales.deliveryBriefs(tx, actor.companyId, { ids: [line.deliveryId] }))[0]!;
      const candidates = await this.scope.inventory.freeStock(tx, actor.companyId, pl.warehouseId, line.productId);
      const c = candidates.find((x) => x.locationId === dto.locationId && x.batchId === dto.batchId);
      const loc = (await this.scope.org.locations(tx, actor.companyId, [dto.locationId])).get(dto.locationId);
      const batch = (await this.scope.inventory.batches(tx, [dto.batchId])).get(dto.batchId);
      validateSwap({
        sameProduct: true, // candidates are looked up by this line's product
        sameWarehouse: !!loc && loc.warehouseId === pl.warehouseId,
        locationType: loc?.type ?? 'TRANSIT',
        locationActive: loc?.isActive ?? false,
        expiryDate: c?.expiryDate ?? batch?.expiryDate ?? null,
        deliveryDate: delivery.deliveryDate,
        availableBase: c?.availableBase ?? '0',
        qtyBase: line.qtyBase.toString(),
        reason: dto.reason,
      });
      const from = { locationId: line.locationId, batchId: line.batchId };
      const to = { locationId: dto.locationId, batchId: dto.batchId };
      await this.scope.inventory.swapReservation(tx, { productId: line.productId, from, to, qtyBase: line.qtyBase.toString() });
      await this.scope.sales.movePick(tx, { deliveryLineId: line.deliveryLineId, from, to, qtyBase: line.qtyBase.toString() });
      return { status: 'PENDING', locationId: to.locationId, batchId: to.batchId, replacedFrom: (line.replacedFrom as object | null) ?? from, reason: dto.reason };
    });
  }

  /** Kurang: take what is there (0..<qty); the delivery line shrinks and the missing reservation is released. */
  short(actor: Actor, id: string, lineId: string, dto: { pickedQtyBase: string; reason: string }): Promise<PickListDto> {
    return this.onLine(actor, id, lineId, 'SHORT', async (tx, pl, line, staging) => {
      const s = splitShort(line.qtyBase.toString(), dto.pickedQtyBase);
      await this.scope.sales.reduceDeliveryLine(tx, actor, { deliveryLineId: line.deliveryLineId, locationId: line.locationId, batchId: line.batchId, shortBase: s.short });
      if (Quantity.of(s.picked).isPositive()) await this.toStaging(tx, actor, pl, line, staging, s.picked);
      return { status: 'SHORT', pickedQtyBase: s.picked, shortQtyBase: s.short, reason: dto.reason };
    });
  }

  private async toStaging(tx: Tx, actor: Actor, pl: Row, line: Line, staging: string, qtyBase: string) {
    const from = { locationId: line.locationId, batchId: line.batchId };
    await this.scope.inventory.moveReserved(tx, actor, { sourceType: 'PICK_LIST', sourceId: pl.id, sourceNo: pl.docNo, toLocationId: staging, picks: [{ productId: line.productId, ...from, qtyBase }] });
    await this.scope.sales.movePick(tx, { deliveryLineId: line.deliveryLineId, from, to: { locationId: staging, batchId: line.batchId }, qtyBase });
  }

  /** Lock the list, apply one line action, recompute the status; all lines done → deliveries are ready to load. */
  private onLine(actor: Actor, id: string, lineId: string, action: string, apply: (tx: Tx, pl: Row, line: Line, staging: string) => Promise<Prisma.PickListLineUpdateInput>): Promise<PickListDto> {
    return this.prisma.tx(
      async (tx) => {
        const pl = await this.lock(tx, actor, id);
        if (pl.status !== 'OPEN' && pl.status !== 'PICKING') throw new DomainError('DST_PICK_STATE_CONFLICT', 'Pick list sudah selesai atau dibatalkan');
        const line = pl.lines.find((l) => l.id === lineId);
        if (!line) throw new DomainError('DST_PICK_LINE_NOT_FOUND', 'Baris pick list tidak ditemukan');
        if (line.status !== 'PENDING') throw new DomainError('DST_PICK_STATE_CONFLICT', 'Baris ini sudah diproses');
        const staging = await this.scope.inventory.stagingLocation(tx, actor.companyId, pl.warehouseId);
        const data = await apply(tx, pl, line, staging);
        const done = data.status !== 'PENDING';
        await tx.pickListLine.update({ where: { id: line.id }, data: { ...data, ...(done ? { pickedBy: actor.userId, pickedAt: clock.now() } : {}) } });
        const status = pickListStatus(pl.lines.map((l) => ({ status: (l.id === line.id ? data.status : l.status) as PickLineStatus })));
        await tx.pickList.update({ where: { id }, data: { status, version: { increment: 1 }, ...(status === 'PICKED' ? { pickedAt: clock.now() } : {}) } });
        if (status === 'PICKED') await this.scope.sales.markPicked(tx, [...new Set(pl.lines.map((l) => l.deliveryId))]);
        await this.audit.record(tx, actor, { action, entity: 'distribution.pick_list', entityId: id, after: { docNo: pl.docNo, line: line.lineNo, status: data.status, reason: data.reason ?? null } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 30_000 },
    );
  }

  /** Batal: staged goods go back to their racks; the deliveries can be picked again. */
  cancel(actor: Actor, id: string): Promise<PickListDto> {
    return this.prisma.tx(
      async (tx) => {
        const pl = await this.lock(tx, actor, id);
        if (pl.status === 'CANCELLED') throw new DomainError('DST_PICK_STATE_CONFLICT', 'Pick list sudah dibatalkan');
        const deliveryIds = [...new Set(pl.lines.map((l) => l.deliveryId))];
        const staging = await this.scope.inventory.stagingLocation(tx, actor.companyId, pl.warehouseId);
        // Deliveries must still be DRAFT and off any trip — checked (and locked out) before stock moves.
        const briefs = await this.scope.sales.deliveryBriefs(tx, actor.companyId, { ids: deliveryIds });
        const busy = briefs.find((d) => d.tripId || (d.status !== 'DRAFT' && d.status !== 'CANCELLED'));
        if (busy) throw new DomainError('DST_PICK_STATE_CONFLICT', `Surat jalan ${busy.docNo} sudah masuk trip atau sudah berangkat`);
        const live = new Set(briefs.filter((d) => d.status === 'DRAFT').map((d) => d.id));
        for (const l of pl.lines.filter((x) => live.has(x.deliveryId) && Quantity.of(x.pickedQtyBase.toString()).isPositive() && x.locationId !== staging)) {
          const qtyBase = l.pickedQtyBase.toString();
          await this.scope.inventory.moveReserved(tx, actor, { sourceType: 'PICK_LIST', sourceId: pl.id, sourceNo: pl.docNo, toLocationId: l.locationId, picks: [{ productId: l.productId, locationId: staging, batchId: l.batchId, qtyBase }] });
          await this.scope.sales.movePick(tx, { deliveryLineId: l.deliveryLineId, from: { locationId: staging, batchId: l.batchId }, to: { locationId: l.locationId, batchId: l.batchId }, qtyBase });
        }
        await this.scope.sales.releasePick(tx, [...live]);
        await tx.pickList.update({ where: { id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
        await this.audit.record(tx, actor, { action: 'CANCEL', entity: 'distribution.pick_list', entityId: id, after: { docNo: pl.docNo } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  /** Substitution candidates for a pending line (free stock of the same product, FEFO order). */
  async alternatives(actor: Actor, id: string, lineId: string): Promise<PickAlternativeDto[]> {
    const pl = await this.prisma.pickList.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { where: { id: lineId } } } });
    const line = pl?.lines[0];
    if (!pl || !line) throw new DomainError('DST_PICK_LINE_NOT_FOUND', 'Baris pick list tidak ditemukan');
    await this.scope.warehouse(this.prisma, actor, pl.warehouseId);
    const today = jakartaToday();
    return (await this.scope.inventory.freeStock(this.prisma, actor.companyId, pl.warehouseId, line.productId))
      .filter((c) => c.locationActive && !['TRANSIT', 'QUARANTINE', 'STAGING'].includes(c.locationType) && !(c.locationId === line.locationId && c.batchId === line.batchId) && (c.expiryDate === null || c.expiryDate >= today))
      .map((c) => ({ locationId: c.locationId, locationCode: c.locationCode, batchId: c.batchId, batchNo: c.batchNo, expiryDate: c.expiryDate, availableBase: c.availableBase }));
  }

  private async lock(tx: Tx, actor: Actor, id: string): Promise<Row> {
    await tx.$queryRaw`SELECT id FROM distribution.pick_lists WHERE id = ${id}::uuid FOR UPDATE`;
    const pl = await tx.pickList.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!pl) throw new DomainError('DST_PICK_NOT_FOUND', 'Pick list tidak ditemukan');
    await this.scope.warehouse(tx, actor, pl.warehouseId);
    return pl;
  }

  // ── Queries ──
  async list(actor: Actor, q: DistListQuery): Promise<Paginated<PickListSummaryDto>> {
    const whIds = await this.scope.warehouseIds(this.prisma, actor, q.warehouseId);
    const where: Prisma.PickListWhereInput = { companyId: actor.companyId, warehouseId: { in: whIds }, ...(q.status ? { status: q.status } : {}), ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}) };
    const total = await this.prisma.pickList.count({ where });
    const rows = await this.prisma.pickList.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { lines: { select: { status: true, deliveryId: true } } } });
    const whs = await this.scope.org.warehouses(this.prisma, actor.companyId, rows.map((r) => r.warehouseId));
    const names = await this.scope.names(this.prisma, actor.companyId, rows.map((r) => r.createdBy));
    return {
      data: rows.map((r) => ({
        id: r.id,
        docNo: r.docNo,
        warehouse: ref(whs.get(r.warehouseId), r.warehouseId),
        status: r.status as PickStatus,
        notes: r.notes,
        createdBy: names.get(r.createdBy) ?? '?',
        createdAt: r.createdAt.toISOString(),
        pickedAt: r.pickedAt?.toISOString() ?? null,
        version: r.version,
        deliveryCount: new Set(r.lines.map((l) => l.deliveryId)).size,
        lineCount: r.lines.length,
        doneCount: r.lines.filter((l) => l.status !== 'PENDING').length,
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<PickListDto> {
    return this.load(this.prisma, actor, id);
  }

  private async load(db: Db, actor: Actor, id: string): Promise<PickListDto> {
    const r = await db.pickList.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('DST_PICK_NOT_FOUND', 'Pick list tidak ditemukan');
    const wh = await this.scope.warehouse(db, actor, r.warehouseId);
    const prods = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const locs = await this.scope.org.locations(db, actor.companyId, r.lines.map((l) => l.locationId));
    const batches = await this.scope.inventory.batches(db, r.lines.map((l) => l.batchId));
    const dels = await this.scope.sales.deliveryBriefs(db, actor.companyId, { ids: [...new Set(r.lines.map((l) => l.deliveryId))] });
    const customers = await this.scope.partners.customers(db, actor.companyId, dels.map((d) => d.customerId));
    const names = await this.scope.names(db, actor.companyId, [r.createdBy]);
    return {
      id: r.id,
      docNo: r.docNo,
      warehouse: { id: wh.id, code: wh.code, name: wh.name },
      status: r.status as PickStatus,
      notes: r.notes,
      createdBy: names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      pickedAt: r.pickedAt?.toISOString() ?? null,
      version: r.version,
      deliveries: dels.map((d) => ({ id: d.id, docNo: d.docNo, customer: ref(customers.get(d.customerId), d.customerId) })),
      lines: r.lines.map((l) => {
        const p = prods.get(l.productId);
        const b = batches.get(l.batchId);
        return {
          id: l.id,
          lineNo: l.lineNo,
          delivery: { id: l.deliveryId, docNo: dels.find((d) => d.id === l.deliveryId)?.docNo ?? '?' },
          product: p ? { id: p.id, code: p.code, name: p.name, baseUom: p.baseUom } : { id: l.productId, code: '?', name: '?', baseUom: '' },
          location: { id: l.locationId, code: locs.get(l.locationId)?.code ?? '?' },
          batch: { id: l.batchId, batchNo: b?.batchNo ?? null, expiryDate: b?.expiryDate ?? null },
          qtyBase: l.qtyBase.toFixed(4),
          pickedQtyBase: l.pickedQtyBase.toFixed(4),
          shortQtyBase: l.shortQtyBase.toFixed(4),
          status: l.status as PickLineStatus,
          reason: l.reason,
          replaced: l.replacedFrom !== null,
        };
      }),
    };
  }
}

export { dateOnly };
