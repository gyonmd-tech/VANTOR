import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7 } from '@vantor/domain-kit';
import type {
  CloseOrderDto,
  FromRequestsDto,
  LastPriceDto,
  OrderDto,
  OrderInputDto,
  OrderStatus,
  OrderSummaryDto,
  Paginated,
  PurchasingListQuery,
  RequestStatus,
} from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { assertOrderAction, requestStatus, type OrderAction } from '../domain/documents.js';
import { documentTotals, lineAmount, netPrice } from '../domain/pricing.js';
import { PurchasingScope, dateOnly, productRef, supplierRef, toDate, whRef } from './support.js';

type OrderRow = Prisma.PurchaseOrderGetPayload<{ include: { lines: true } }>;
const PRICED_STATUSES = ['APPROVED', 'PARTIAL', 'RECEIVED', 'CLOSED'];

/** Purchase orders (spec C3–C5, C7): tiered discounts & bonus (ADR-015), approval docType PO. */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly scope: PurchasingScope,
  ) {}

  create(actor: Actor, dto: OrderInputDto): Promise<OrderDto> {
    return this.prisma.tx(async (tx) => {
      const id = await this.createInTx(tx, actor, dto);
      return this.load(tx, actor, id);
    });
  }

  /** "Gabung PR": the open qty of the chosen request lines, priced from the last purchase. */
  fromRequests(actor: Actor, dto: FromRequestsDto): Promise<OrderDto> {
    return this.prisma.tx(async (tx) => {
      const lines = await tx.purchaseRequestLine.findMany({
        where: { id: { in: dto.prLineIds }, request: { companyId: actor.companyId, status: { in: ['SUBMITTED', 'PARTIAL'] } } },
        include: { request: { select: { warehouseId: true, docNo: true } } },
        orderBy: [{ requestId: 'asc' }, { lineNo: 'asc' }],
      });
      if (lines.length !== new Set(dto.prLineIds).size) throw new DomainError('PUR_REQUEST_LINE_NOT_FOUND', 'Sebagian baris permintaan tidak ditemukan atau sudah selesai');
      if (lines.some((l) => l.request.warehouseId !== dto.warehouseId)) {
        throw new DomainError('PUR_REQUEST_WAREHOUSE_MISMATCH', 'Semua baris permintaan harus untuk gudang yang sama dengan PO');
      }
      // Several PR lines of the same product & unit become one PO line.
      const merged = new Map<string, { productId: string; uomCode: string; qty: Quantity; prLineId: string }>();
      for (const l of lines) {
        const open = Quantity.of(l.qty.toString()).minus(l.qtyOrdered.toString());
        if (!open.isPositive()) continue;
        const k = `${l.productId}|${l.uomCode}`;
        const cur = merged.get(k);
        if (cur) cur.qty = cur.qty.plus(open);
        else merged.set(k, { productId: l.productId, uomCode: l.uomCode, qty: open, prLineId: l.id });
      }
      if (merged.size === 0) throw new DomainError('PUR_REQUEST_NOTHING_OPEN', 'Tidak ada sisa permintaan untuk di-PO');
      const last = await this.lastPricesTx(tx, actor, dto.supplierId, [...merged.values()].map((m) => m.productId));
      const id = await this.createInTx(tx, actor, {
        supplierId: dto.supplierId,
        warehouseId: dto.warehouseId,
        orderDate: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10),
        expectedDate: null,
        notes: `Dari permintaan ${[...new Set(lines.map((l) => l.request.docNo))].join(', ')}`.slice(0, 500),
        lines: [...merged.values()].map((m) => {
          const lp = last.find((x) => x.productId === m.productId && x.uomCode === m.uomCode);
          return { productId: m.productId, uomCode: m.uomCode, qty: m.qty.toString(), bonusQty: '0', price: lp?.price ?? '0', disc1: lp?.disc1 ?? '0', disc2: lp?.disc2 ?? '0', disc3: lp?.disc3 ?? '0', prLineId: m.prLineId };
        }),
      }, lines.map((l) => l.id));
      return this.load(tx, actor, id);
    });
  }

  update(actor: Actor, id: string, version: number, dto: OrderInputDto): Promise<OrderDto> {
    return this.act(actor, id, version, 'edit', async (tx, o) => {
      await this.releaseRequestQty(tx, o.lines);
      await tx.purchaseOrderLine.deleteMany({ where: { orderId: id } });
      const { lines, totals, supplier, warehouse } = await this.buildLines(tx, actor, dto);
      await tx.purchaseOrderLine.createMany({ data: lines.map((l) => ({ ...l, orderId: id })) });
      await this.takeRequestQty(tx, lines);
      return {
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        orderDate: toDate(dto.orderDate),
        expectedDate: dto.expectedDate ? toDate(dto.expectedDate) : null,
        notes: dto.notes,
        ...totals,
      };
    });
  }

  /** DRAFT → approval (PUR-R02); auto-approved when no rule applies. */
  submit(actor: Actor, id: string, version: number): Promise<OrderDto> {
    return this.act(actor, id, version, 'submit', async (tx, o) => {
      if (o.lines.length === 0) throw new DomainError('PUR_ORDER_EMPTY', 'PO belum punya baris');
      if (o.lines.some((l) => Number(l.price) <= 0)) throw new DomainError('PUR_ORDER_PRICE_MISSING', 'Isi harga semua baris sebelum mengajukan');
      await this.scope.supplier(tx, actor, o.supplierId);
      const wh = (await this.scope.org.warehouses(tx, actor.companyId, [o.warehouseId])).get(o.warehouseId)!;
      const supplier = (await this.scope.partners.suppliers(tx, actor.companyId, [o.supplierId])).get(o.supplierId)!;
      const r = await this.approvals.submit(tx, actor, {
        docType: 'PO',
        docId: o.id,
        docNo: o.docNo,
        amount: o.subtotal.toFixed(2),
        branchId: wh.branchId,
        summary: {
          title: `PO ${supplier.code} — ${supplier.name}`,
          lines: [
            { label: 'Gudang', value: wh.code },
            { label: 'Jumlah baris', value: String(o.lines.length) },
            { label: 'Subtotal (DPP)', value: Money.of(o.subtotal.toString()).format() },
            { label: 'Total + PPN', value: Money.of(o.total.toString()).format() },
          ],
        },
      });
      const now = new Date();
      return r.status === 'AUTO_APPROVED' ? { status: 'APPROVED', submittedAt: now, approvedAt: now } : { status: 'PENDING_APPROVAL', submittedAt: now };
    });
  }

  /** Approval outcome (event handler, ADR-014 pattern). Idempotent. */
  async decided(tx: Tx, actor: Actor, id: string, approved: boolean): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM purchasing.purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return;
    const o = await tx.purchaseOrder.findUniqueOrThrow({ where: { id } });
    if (o.status !== 'PENDING_APPROVAL') return;
    await tx.purchaseOrder.update({
      where: { id },
      data: approved ? { status: 'APPROVED', approvedAt: new Date(), version: { increment: 1 } } : { status: 'DRAFT', submittedAt: null, version: { increment: 1 } },
    });
    await this.audit.record(tx, actor, { action: approved ? 'APPROVE' : 'REJECT', entity: 'purchasing.order', entityId: id, after: { docNo: o.docNo } });
  }

  /** PUR-R06: close with a reason; the rest is cancelled. */
  close(actor: Actor, id: string, dto: CloseOrderDto): Promise<OrderDto> {
    return this.act(actor, id, dto.version, 'close', async () => ({ status: 'CLOSED', closeReason: dto.reason, closedAt: new Date() }));
  }

  cancel(actor: Actor, id: string, version: number): Promise<OrderDto> {
    return this.act(actor, id, version, 'cancel', async (tx, o) => {
      await this.releaseRequestQty(tx, o.lines);
      return { status: 'CANCELLED', closedAt: new Date() };
    });
  }

  /** M6: mark a PO as "dijemput armada" so the Dispatcher can put it on a trip (stock still comes in by GR). */
  setPickup(actor: Actor, id: string, pickup: boolean): Promise<OrderDto> {
    return this.prisma.tx(async (tx) => {
      const o = await tx.purchaseOrder.findFirst({ where: { id, companyId: actor.companyId }, select: { id: true, docNo: true, status: true, warehouseId: true } });
      if (!o) throw new DomainError('PUR_ORDER_NOT_FOUND', 'PO tidak ditemukan');
      await this.scope.warehouse(tx, actor, o.warehouseId);
      if (['RECEIVED', 'CLOSED', 'CANCELLED'].includes(o.status)) throw new DomainError('PUR_ORDER_STATE_CONFLICT', 'PO sudah selesai');
      await tx.purchaseOrder.update({ where: { id }, data: { pickupByFleet: pickup } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'purchasing.order', entityId: id, after: { docNo: o.docNo, pickupByFleet: pickup } });
      return this.load(tx, actor, id);
    });
  }

  /** PUR-R01: last price & discounts per product from this supplier's approved POs. */
  lastPrices(actor: Actor, supplierId: string, productIds: string[]): Promise<LastPriceDto[]> {
    return this.lastPricesTx(this.prisma, actor, supplierId, productIds);
  }

  async list(actor: Actor, q: PurchasingListQuery): Promise<Paginated<OrderSummaryDto>> {
    const whIds = await this.scope.accessibleWarehouseIds(this.prisma, actor, q.warehouseId);
    const where: Prisma.PurchaseOrderWhereInput = {
      companyId: actor.companyId,
      warehouseId: { in: whIds },
      ...(q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.purchaseOrder.count({ where }),
      this.prisma.purchaseOrder.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { lines: { select: { qty: true, qtyReceived: true } } } }),
    ]);
    const whs = await this.scope.org.warehouses(this.prisma, actor.companyId, rows.map((r) => r.warehouseId));
    const sups = await this.scope.partners.suppliers(this.prisma, actor.companyId, rows.map((r) => r.supplierId));
    return {
      data: rows.map((r) => {
        const ordered = r.lines.reduce((s, l) => s + Number(l.qty), 0);
        const received = r.lines.reduce((s, l) => s + Math.min(Number(l.qtyReceived), Number(l.qty)), 0);
        const s = sups.get(r.supplierId);
        return {
          id: r.id,
          docNo: r.docNo,
          status: r.status as OrderStatus,
          supplier: { ...supplierRef(s, r.supplierId), paymentTermDays: s?.paymentTermDays ?? 0, overReceiptPct: s?.overReceiptPct ?? '0' },
          warehouse: whRef(whs.get(r.warehouseId), r.warehouseId),
          orderDate: dateOnly(r.orderDate)!,
          expectedDate: dateOnly(r.expectedDate),
          total: r.total.toFixed(2),
          createdAt: r.createdAt.toISOString(),
          version: r.version,
          lineCount: r.lines.length,
          receivedPct: ordered > 0 ? Math.round((received / ordered) * 100) : 0,
        };
      }),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<OrderDto> {
    return this.load(this.prisma, actor, id);
  }

  // ── internals ────────────────────────────────────────────────────────────
  private async createInTx(tx: Tx, actor: Actor, dto: OrderInputDto, allowedPrLines?: string[]): Promise<string> {
    const { lines, totals, supplier, warehouse, vat } = await this.buildLines(tx, actor, dto, allowedPrLines);
    const id = uuidv7();
    const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PO', branchId: warehouse.branchId, date: new Date() });
    await tx.purchaseOrder.create({
      data: {
        id,
        companyId: actor.companyId,
        docNo,
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        status: 'DRAFT',
        orderDate: toDate(dto.orderDate),
        expectedDate: dto.expectedDate ? toDate(dto.expectedDate) : null,
        notes: dto.notes,
        vatRate: vat.vatRate,
        pricesIncludeVat: vat.pricesIncludeVat,
        isPkp: vat.isPkp,
        ...totals,
        createdBy: actor.userId,
        lines: { create: lines },
      },
    });
    await this.takeRequestQty(tx, lines);
    await this.audit.record(tx, actor, { action: 'CREATE', entity: 'purchasing.order', entityId: id, after: { docNo, supplier: supplier.code, warehouse: warehouse.code, lines: lines.length, total: totals.total } });
    return id;
  }

  private async buildLines(tx: Tx, actor: Actor, dto: OrderInputDto, allowedPrLines?: string[]) {
    const supplier = await this.scope.supplier(tx, actor, dto.supplierId);
    const warehouse = await this.scope.warehouse(tx, actor, dto.warehouseId);
    const vat = await this.scope.vatPolicy(tx, actor.companyId);
    const products = await this.scope.products.stockInfo(tx, actor.companyId, dto.lines.map((l) => l.productId));
    const prIds = dto.lines.map((l) => l.prLineId).filter((x): x is string => !!x);
    const prLines = prIds.length
      ? await tx.purchaseRequestLine.findMany({ where: { id: { in: prIds } }, include: { request: { select: { companyId: true, warehouseId: true, status: true } } } })
      : [];
    const lines = dto.lines.map((l, i) => {
      const p = products.get(l.productId);
      if (!p || !p.isActive) throw new DomainError('PUR_PRODUCT_NOT_FOUND', `Baris ${i + 1}: produk tidak ditemukan atau nonaktif`);
      const factor = p.factors.get(l.uomCode);
      if (!factor) throw new DomainError('PUR_UOM_UNKNOWN', `Baris ${i + 1}: ${p.code} tidak punya satuan ${l.uomCode}`);
      if (l.prLineId) {
        const pr = prLines.find((x) => x.id === l.prLineId);
        const okStatus = pr && (['SUBMITTED', 'PARTIAL'].includes(pr.request.status) || allowedPrLines?.includes(pr.id));
        if (!pr || pr.request.companyId !== actor.companyId || !okStatus) throw new DomainError('PUR_REQUEST_LINE_NOT_FOUND', `Baris ${i + 1}: baris permintaan tidak ditemukan`);
        if (pr.productId !== p.id) throw new DomainError('PUR_REQUEST_LINE_MISMATCH', `Baris ${i + 1}: produk berbeda dengan permintaannya`);
        if (pr.request.warehouseId !== warehouse.id) throw new DomainError('PUR_REQUEST_WAREHOUSE_MISMATCH', `Baris ${i + 1}: permintaan untuk gudang lain`);
      }
      const net = netPrice(l.price, l.disc1, l.disc2, l.disc3);
      return {
        id: uuidv7(),
        lineNo: i + 1,
        productId: p.id,
        uomCode: l.uomCode,
        factor,
        qty: Quantity.of(l.qty).toString(),
        bonusQty: Quantity.of(l.bonusQty).toString(),
        price: Money.of(l.price).raw.toDecimalPlaces(4).toFixed(4),
        disc1: l.disc1,
        disc2: l.disc2,
        disc3: l.disc3,
        netPrice: net,
        amount: lineAmount(net, l.qty),
        prLineId: l.prLineId,
      };
    });
    const totals = documentTotals(lines.map((l) => l.amount), vat);
    return { lines, totals, supplier, warehouse, vat };
  }

  /** Lines linked to PR lines move those lines' "ordered" qty (in the PR line's unit when equal). */
  private async takeRequestQty(tx: Tx, lines: { prLineId: string | null; qty: string; factor: string }[]) {
    await this.adjustRequestQty(tx, lines, 1);
  }
  private async releaseRequestQty(tx: Tx, lines: { prLineId: string | null; qty: Prisma.Decimal | string; factor: Prisma.Decimal | string }[]) {
    await this.adjustRequestQty(tx, lines.map((l) => ({ prLineId: l.prLineId, qty: l.qty.toString(), factor: l.factor.toString() })), -1);
  }
  private async adjustRequestQty(tx: Tx, lines: { prLineId: string | null; qty: string; factor: string }[], sign: 1 | -1) {
    const linked = lines.filter((l) => l.prLineId);
    if (linked.length === 0) return;
    const prLines = await tx.purchaseRequestLine.findMany({ where: { id: { in: linked.map((l) => l.prLineId!) } } });
    const touched = new Set<string>();
    for (const l of linked) {
      const pr = prLines.find((x) => x.id === l.prLineId)!;
      // Convert via base units so a PO in DUS can fulfil a PR in PCS.
      const inPrUom = Quantity.of(l.qty).toBase(l.factor).fromBase(pr.factor.toString());
      const next = Quantity.of(pr.qtyOrdered.toString()).plus(sign === 1 ? inPrUom : inPrUom.negate());
      await tx.purchaseRequestLine.update({ where: { id: pr.id }, data: { qtyOrdered: next.isNegative() ? '0' : next.toString() } });
      pr.qtyOrdered = (next.isNegative() ? '0' : next.toString()) as unknown as Prisma.Decimal;
      touched.add(pr.requestId);
    }
    for (const requestId of touched) {
      const all = await tx.purchaseRequestLine.findMany({ where: { requestId } });
      const status = requestStatus(all.map((x) => ({ qty: x.qty.toString(), qtyOrdered: x.qtyOrdered.toString() })));
      await tx.purchaseRequest.updateMany({ where: { id: requestId, status: { in: ['SUBMITTED', 'PARTIAL', 'DONE'] } }, data: { status: status as RequestStatus } });
    }
  }

  private async lastPricesTx(db: Tx | PrismaService, actor: Actor, supplierId: string, productIds: string[]): Promise<LastPriceDto[]> {
    if (productIds.length === 0) return [];
    const rows = await db.purchaseOrderLine.findMany({
      where: { productId: { in: productIds }, order: { companyId: actor.companyId, supplierId, status: { in: PRICED_STATUSES } } },
      include: { order: { select: { docNo: true, approvedAt: true, createdAt: true } } },
      orderBy: [{ order: { approvedAt: 'desc' } }],
      take: 2000,
    });
    const seen = new Set<string>();
    const out: LastPriceDto[] = [];
    for (const r of rows) {
      const k = `${r.productId}|${r.uomCode}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        productId: r.productId,
        uomCode: r.uomCode,
        price: r.price.toFixed(4),
        disc1: r.disc1.toString(),
        disc2: r.disc2.toString(),
        disc3: r.disc3.toString(),
        netPrice: r.netPrice.toFixed(4),
        from: r.order.docNo,
        at: (r.order.approvedAt ?? r.order.createdAt).toISOString(),
      });
    }
    return out;
  }

  private act(
    actor: Actor,
    id: string,
    version: number,
    action: OrderAction,
    apply: (tx: Tx, o: OrderRow) => Promise<Prisma.PurchaseOrderUncheckedUpdateInput>,
  ): Promise<OrderDto> {
    return this.prisma.tx(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM purchasing.purchase_orders WHERE id = ${id}::uuid AND company_id = ${actor.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new DomainError('PUR_ORDER_NOT_FOUND', 'PO tidak ditemukan');
      const o = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
      await this.scope.warehouse(tx, actor, o.warehouseId);
      if (o.version !== version) throw new DomainError('PUR_ORDER_VERSION_CONFLICT', 'PO sudah diubah orang lain. Muat ulang halaman.');
      assertOrderAction(o.status as OrderStatus, action);
      const data = await apply(tx, o);
      await tx.purchaseOrder.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      await this.audit.record(tx, actor, { action: action.toUpperCase(), entity: 'purchasing.order', entityId: id, before: { status: o.status }, after: { docNo: o.docNo, status: data.status ?? o.status } });
      return this.load(tx, actor, id);
    }, { timeoutMs: 30_000 });
  }

  async load(db: Tx | PrismaService, actor: Actor, id: string): Promise<OrderDto> {
    const o = await db.purchaseOrder.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!o) throw new DomainError('PUR_ORDER_NOT_FOUND', 'PO tidak ditemukan');
    const wh = (await this.scope.org.warehouses(db, actor.companyId, [o.warehouseId])).get(o.warehouseId);
    if (!this.scope.canSee(actor, wh)) throw new DomainError('PUR_ORDER_NOT_FOUND', 'PO tidak ditemukan');
    const s = (await this.scope.partners.suppliers(db, actor.companyId, [o.supplierId])).get(o.supplierId);
    const products = await this.scope.products.byIds(db, actor.companyId, o.lines.map((l) => l.productId));
    const prIds = o.lines.map((l) => l.prLineId).filter((x): x is string => !!x);
    const prs = prIds.length ? await db.purchaseRequestLine.findMany({ where: { id: { in: prIds } }, include: { request: { select: { docNo: true } } } }) : [];
    const receipts = await db.goodsReceipt.findMany({ where: { orderId: id }, orderBy: { receivedAt: 'asc' }, select: { id: true, docNo: true, receivedAt: true, value: true } });
    const names = await this.scope.users.names(db, actor.companyId, [o.createdBy]);
    return {
      id: o.id,
      docNo: o.docNo,
      status: o.status as OrderStatus,
      supplier: { ...supplierRef(s, o.supplierId), paymentTermDays: s?.paymentTermDays ?? 0, overReceiptPct: s?.overReceiptPct ?? '0' },
      warehouse: whRef(wh, o.warehouseId),
      orderDate: dateOnly(o.orderDate)!,
      expectedDate: dateOnly(o.expectedDate),
      notes: o.notes,
      vatRate: o.vatRate.toString(),
      pricesIncludeVat: o.pricesIncludeVat,
      isPkp: o.isPkp,
      pickupByFleet: o.pickupByFleet,
      subtotal: o.subtotal.toFixed(2),
      vatAmount: o.vatAmount.toFixed(2),
      total: o.total.toFixed(2),
      closeReason: o.closeReason,
      createdBy: names.get(o.createdBy) ?? '?',
      createdAt: o.createdAt.toISOString(),
      approvedAt: o.approvedAt?.toISOString() ?? null,
      closedAt: o.closedAt?.toISOString() ?? null,
      version: o.version,
      lines: o.lines.map((l) => ({
        id: l.id,
        lineNo: l.lineNo,
        product: productRef(products.get(l.productId), l.productId),
        uomCode: l.uomCode,
        factor: l.factor.toFixed(4),
        qty: l.qty.toFixed(4),
        bonusQty: l.bonusQty.toFixed(4),
        price: l.price.toFixed(4),
        disc1: l.disc1.toString(),
        disc2: l.disc2.toString(),
        disc3: l.disc3.toString(),
        netPrice: l.netPrice.toFixed(4),
        amount: l.amount.toFixed(2),
        qtyReceived: l.qtyReceived.toFixed(4),
        bonusReceived: l.bonusReceived.toFixed(4),
        prLineId: l.prLineId,
        prDocNo: prs.find((p) => p.id === l.prLineId)?.request.docNo ?? null,
      })),
      receipts: receipts.map((r) => ({ id: r.id, docNo: r.docNo, receivedAt: r.receivedAt.toISOString(), value: r.value.toFixed(2) })),
    };
  }
}
