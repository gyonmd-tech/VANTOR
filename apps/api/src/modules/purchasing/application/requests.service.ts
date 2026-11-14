import { Injectable } from '@nestjs/common';
import { DomainError, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { OpenRequestLineDto, Paginated, PurchasingListQuery, RequestDto, RequestInputDto, RequestStatus, RequestSummaryDto } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { assertRequestAction, type RequestAction } from '../domain/documents.js';
import { PurchasingScope, productRef, whRef } from './support.js';

type RequestRow = Prisma.PurchaseRequestGetPayload<{ include: { lines: true } }>;

/** Purchase requests (spec C2): drafted by the warehouse head, then grouped into POs (Q2). */
@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly scope: PurchasingScope,
  ) {}

  create(actor: Actor, dto: RequestInputDto): Promise<RequestDto> {
    return this.prisma.tx(async (tx) => {
      const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
      const lines = await this.buildLines(tx, actor, dto);
      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PR', branchId: wh.branchId, date: clock.now() });
      await tx.purchaseRequest.create({
        data: { id, companyId: actor.companyId, docNo, warehouseId: wh.id, status: 'DRAFT', notes: dto.notes, createdBy: actor.userId, lines: { create: lines } },
      });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'purchasing.request', entityId: id, after: { docNo, warehouse: wh.code, lines: lines.length } });
      return this.load(tx, actor, id);
    });
  }

  update(actor: Actor, id: string, version: number, dto: RequestInputDto): Promise<RequestDto> {
    return this.act(actor, id, version, 'edit', async (tx, r) => {
      if (dto.warehouseId !== r.warehouseId) await this.scope.warehouse(tx, actor, dto.warehouseId);
      const lines = await this.buildLines(tx, actor, dto);
      await tx.purchaseRequestLine.deleteMany({ where: { requestId: id } });
      await tx.purchaseRequestLine.createMany({ data: lines.map((l) => ({ ...l, requestId: id })) });
      return { warehouseId: dto.warehouseId, notes: dto.notes };
    });
  }

  submit(actor: Actor, id: string, version: number): Promise<RequestDto> {
    return this.act(actor, id, version, 'submit', async () => ({ status: 'SUBMITTED', submittedAt: clock.now() }));
  }

  cancel(actor: Actor, id: string, version: number): Promise<RequestDto> {
    return this.act(actor, id, version, 'cancel', async (_tx, r) => {
      if (r.lines.some((l) => Quantity.of(l.qtyOrdered.toString()).isPositive())) {
        throw new DomainError('PUR_REQUEST_ALREADY_ORDERED', 'Sebagian permintaan sudah masuk PO; tidak bisa dibatalkan');
      }
      return { status: 'CANCELLED' };
    });
  }

  async list(actor: Actor, q: PurchasingListQuery): Promise<Paginated<RequestSummaryDto>> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor, q.warehouseId);
    const where: Prisma.PurchaseRequestWhereInput = {
      companyId: actor.companyId,
      warehouseId: { in: whIds },
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.purchaseRequest.count({ where }),
      this.prisma.purchaseRequest.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { lines: true } } } }),
    ]);
    const whs = await this.scope.org.warehouses(this.prisma, actor.companyId, rows.map((r) => r.warehouseId));
    const names = await this.scope.users.names(this.prisma, actor.companyId, rows.map((r) => r.createdBy));
    return {
      data: rows.map((r) => ({
        id: r.id,
        docNo: r.docNo,
        status: r.status as RequestStatus,
        warehouse: whRef(whs.get(r.warehouseId), r.warehouseId),
        notes: r.notes,
        createdBy: names.get(r.createdBy) ?? '?',
        createdAt: r.createdAt.toISOString(),
        submittedAt: r.submittedAt?.toISOString() ?? null,
        version: r.version,
        lineCount: r._count.lines,
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<RequestDto> {
    return this.load(this.prisma, actor, id);
  }

  /** Submitted request lines not fully in a PO yet (for "Gabung PR"). */
  async openLines(actor: Actor, warehouseId?: string): Promise<OpenRequestLineDto[]> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor, warehouseId);
    const reqs = await this.prisma.purchaseRequest.findMany({
      where: { companyId: actor.companyId, warehouseId: { in: whIds }, status: { in: ['SUBMITTED', 'PARTIAL'] } },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
      orderBy: { submittedAt: 'asc' },
    });
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, reqs.flatMap((r) => r.lines.map((l) => l.productId)));
    const whs = await this.scope.org.warehouses(this.prisma, actor.companyId, reqs.map((r) => r.warehouseId));
    return reqs.flatMap((r) =>
      r.lines
        .map((l) => ({ l, remaining: Quantity.of(l.qty.toString()).minus(l.qtyOrdered.toString()) }))
        .filter((x) => x.remaining.isPositive())
        .map(({ l, remaining }) => ({
          id: l.id,
          lineNo: l.lineNo,
          product: productRef(products.get(l.productId), l.productId),
          uomCode: l.uomCode,
          factor: l.factor.toFixed(4),
          qty: l.qty.toFixed(4),
          qtyOrdered: l.qtyOrdered.toFixed(4),
          note: l.note,
          requestId: r.id,
          docNo: r.docNo,
          warehouse: whRef(whs.get(r.warehouseId), r.warehouseId),
          remaining: remaining.toString(),
        })),
    );
  }

  // ── internals ────────────────────────────────────────────────────────────
  private async buildLines(tx: Tx, actor: Actor, dto: RequestInputDto) {
    const products = await this.scope.products.stockInfo(tx, actor.companyId, dto.lines.map((l) => l.productId));
    const seen = new Set<string>();
    return dto.lines.map((l, i) => {
      const p = products.get(l.productId);
      if (!p || !p.isActive) throw new DomainError('PUR_PRODUCT_NOT_FOUND', `Baris ${i + 1}: produk tidak ditemukan atau nonaktif`);
      if (seen.has(p.id)) throw new DomainError('PUR_DUPLICATE_LINE', `Baris ${i + 1}: ${p.code} sudah ada di baris lain`);
      seen.add(p.id);
      const factor = p.factors.get(l.uomCode);
      if (!factor) throw new DomainError('PUR_UOM_UNKNOWN', `Baris ${i + 1}: ${p.code} tidak punya satuan ${l.uomCode}`);
      return { id: uuidv7(), lineNo: i + 1, productId: p.id, uomCode: l.uomCode, factor, qty: l.qty, note: l.note };
    });
  }

  private act(
    actor: Actor,
    id: string,
    version: number,
    action: RequestAction,
    apply: (tx: Tx, r: RequestRow) => Promise<Prisma.PurchaseRequestUpdateInput>,
  ): Promise<RequestDto> {
    return this.prisma.tx(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM purchasing.purchase_requests WHERE id = ${id}::uuid AND company_id = ${actor.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new DomainError('PUR_REQUEST_NOT_FOUND', 'Permintaan tidak ditemukan');
      const r = await tx.purchaseRequest.findUniqueOrThrow({ where: { id }, include: { lines: true } });
      await this.scope.warehouse(tx, actor, r.warehouseId);
      if (r.version !== version) throw new DomainError('PUR_REQUEST_VERSION_CONFLICT', 'Permintaan sudah diubah orang lain. Muat ulang halaman.');
      assertRequestAction(r.status as RequestStatus, action);
      const data = await apply(tx, r);
      await tx.purchaseRequest.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      await this.audit.record(tx, actor, { action: action.toUpperCase(), entity: 'purchasing.request', entityId: id, before: { status: r.status }, after: { docNo: r.docNo, status: data.status ?? r.status } });
      return this.load(tx, actor, id);
    });
  }

  private async load(db: Tx | PrismaService, actor: Actor, id: string): Promise<RequestDto> {
    const r = await db.purchaseRequest.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('PUR_REQUEST_NOT_FOUND', 'Permintaan tidak ditemukan');
    const wh = (await this.scope.org.warehouses(db, actor.companyId, [r.warehouseId])).get(r.warehouseId);
    if (!this.scope.canSee(actor, wh)) throw new DomainError('PUR_REQUEST_NOT_FOUND', 'Permintaan tidak ditemukan');
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const names = await this.scope.users.names(db, actor.companyId, [r.createdBy]);
    return {
      id: r.id,
      docNo: r.docNo,
      status: r.status as RequestStatus,
      warehouse: whRef(wh, r.warehouseId),
      notes: r.notes,
      createdBy: names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      submittedAt: r.submittedAt?.toISOString() ?? null,
      version: r.version,
      lines: r.lines.map((l) => ({
        id: l.id,
        lineNo: l.lineNo,
        product: productRef(products.get(l.productId), l.productId),
        uomCode: l.uomCode,
        factor: l.factor.toFixed(4),
        qty: l.qty.toFixed(4),
        qtyOrdered: l.qtyOrdered.toFixed(4),
        note: l.note,
      })),
    };
  }
}
