import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { Paginated, SalesListQuery, SoApprovalReason, SoDto, SoInput, SoPreviewDto, SoStatus, SoSummaryDto } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import type { CustomerRef } from '../../core/partners/public/partners.facade.js';
import { applyPromotions } from '../../core/pricing/public/pricing.facade.js';
import { approvalReasons, lineAmount, netPrice, totals } from '../domain/sales.js';
import { SalesScope, type Db, dateOnly, jakartaToday, ref, toDate } from './support.js';

type SoRow = Prisma.SalesOrderGetPayload<{ include: { lines: { include: { reservations: true } } } }>;
type InLine = { productId: string; uomCode: string; qty: string; discPct: string };
export type PricedLine = {
  productId: string;
  uomCode: string;
  factor: string;
  qty: string;
  listPrice: string;
  promoPct: string;
  discPct: string;
  netPrice: string;
  amount: string;
  promotionId: string | null;
  promotion: { code: string; name: string } | null;
  isBonus: boolean;
  label: string;
};

const OPEN_SO: SoStatus[] = ['CONFIRMED', 'PARTIAL'];

/** Sales orders (spec m5 C2–C4): prices, promotions, credit control, stock reservation. */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly scope: SalesScope,
  ) {}

  // ── Pricing ──
  async price(db: Db, actor: Actor, c: CustomerRef, branchId: string, date: string, input: InLine[]): Promise<PricedLine[]> {
    const priceListId = c.priceListId!;
    const products = await this.scope.products.saleInfo(db, actor.companyId, input.map((l) => l.productId));
    const factorOf = (productId: string, uom: string) => {
      const p = products.get(productId);
      if (!p) throw new DomainError('SAL_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
      if (!p.isActive) throw new DomainError('SAL_PRODUCT_INACTIVE', `Produk ${p.code} tidak aktif`);
      const f = uom === p.baseUom ? '1' : p.factors.get(uom);
      if (!f) throw new DomainError('SAL_UOM_INVALID', `${p.code} tidak punya satuan ${uom}`);
      return f;
    };
    const resolve = async (productId: string, uomCode: string, qty: string) =>
      (await this.scope.pricing.resolve(db, { companyId: actor.companyId, priceListId, productId, uomCode, branchId, qty, date }))?.price ?? null;

    const base = [];
    for (const [i, l] of input.entries()) {
      const factor = factorOf(l.productId, l.uomCode);
      const listPrice = await resolve(l.productId, l.uomCode, l.qty);
      if (listPrice === null) throw new DomainError('SAL_PRICE_MISSING', `Harga ${products.get(l.productId)!.code} (${l.uomCode}) belum ada di daftar harga pelanggan`);
      base.push({ key: String(i), ...l, factor, listPrice, categoryId: products.get(l.productId)!.categoryId });
    }
    const promos = await this.scope.pricing.promotions(db, { companyId: actor.companyId, priceListId, date });
    // Prices of possible free goods, to compare a BONUS against a DISCOUNT on the same line.
    const freePrices = new Map<string, string | null>();
    for (const p of promos.filter((x) => x.kind === 'BONUS')) {
      const pid = p.freeProductId ?? p.productId!;
      const uom = p.freeUom ?? p.buyUom!;
      if (!freePrices.has(`${pid}|${uom}`) && products.has(pid)) freePrices.set(`${pid}|${uom}`, await resolve(pid, uom, '1'));
    }
    const applied = applyPromotions(
      base.map((b) => ({ key: b.key, productId: b.productId, categoryId: b.categoryId, uomCode: b.uomCode, qty: b.qty, listPrice: b.listPrice })),
      promos,
      (pid, uom) => freePrices.get(`${pid}|${uom}`) ?? null,
    );
    const out: PricedLine[] = [];
    for (const b of base) {
      const a = applied.lines.get(b.key);
      const promoPct = a && a.promo.kind === 'DISCOUNT' ? a.promoPct : '0';
      const net = netPrice(b.listPrice, promoPct, b.discPct);
      out.push({
        productId: b.productId,
        uomCode: b.uomCode,
        factor: b.factor,
        qty: Quantity.of(b.qty).toString(),
        listPrice: Money.of(b.listPrice).toString(),
        promoPct: Money.of(promoPct).toString(),
        discPct: Money.of(b.discPct).toString(),
        netPrice: net,
        amount: lineAmount(net, b.qty),
        promotionId: a ? a.promo.id : null,
        promotion: a ? { code: a.promo.code, name: a.promo.name } : null,
        isBonus: false,
        label: products.get(b.productId)!.code,
      });
    }
    // Free goods become their own lines at price 0 (ADR-021 §4).
    const extra = await this.scope.products.saleInfo(db, actor.companyId, applied.bonus.map((x) => x.productId));
    for (const x of applied.bonus) {
      const p = extra.get(x.productId);
      if (!p) continue;
      const factor = x.uomCode === p.baseUom ? '1' : p.factors.get(x.uomCode);
      if (!factor) continue;
      out.push({
        productId: x.productId,
        uomCode: x.uomCode,
        factor,
        qty: x.qty,
        listPrice: Money.of(freePrices.get(`${x.productId}|${x.uomCode}`) ?? '0').toString(),
        promoPct: '100.00',
        discPct: '0.00',
        netPrice: '0.0000',
        amount: '0.00',
        promotionId: x.promo.id,
        promotion: { code: x.promo.code, name: x.promo.name },
        isBonus: true,
        label: p.code,
      });
    }
    return out;
  }

  /** Exposure (SAL-R02) and the oldest overdue invoice (SAL-R03) of a customer. */
  async credit(db: Db, companyId: string, customerId: string, excludeOrderId?: string): Promise<{ exposure: string; overdueDays: number }> {
    const ar = await db.arItem.findMany({ where: { companyId, customerId, status: 'OPEN' }, select: { amount: true, paid: true, dueDate: true, kind: true } });
    let exposure = Money.sum(ar.map((a) => Money.of(a.amount.toString()).minus(a.paid.toString())));
    const orders = await db.salesOrder.findMany({ where: { companyId, customerId, status: { in: OPEN_SO }, ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}) }, select: { id: true, total: true } });
    if (orders.length) {
      const inv = await db.salesInvoice.groupBy({ by: ['orderId'], where: { orderId: { in: orders.map((o) => o.id) } }, _sum: { total: true } });
      for (const o of orders) {
        const invoiced = inv.find((i) => i.orderId === o.id)?._sum.total?.toString() ?? '0';
        const open = Money.of(o.total.toString()).minus(invoiced);
        if (open.greaterThan(0)) exposure = exposure.plus(open);
      }
    }
    const today = jakartaToday();
    const overdue = ar.filter((a) => a.kind === 'INVOICE' && dateOnly(a.dueDate) < today && Money.of(a.amount.toString()).greaterThan(a.paid.toString()));
    const oldest = overdue.map((a) => dateOnly(a.dueDate)).sort()[0];
    const days = oldest ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / 86_400_000) : 0;
    return { exposure: exposure.round().toString(), overdueDays: days };
  }

  private async reasons(db: Db, actor: Actor, c: CustomerRef, lines: PricedLine[], orderTotal: string, excludeOrderId?: string) {
    const cr = await this.credit(db, actor.companyId, c.id, excludeOrderId);
    const policy = await this.scope.salesPolicy(db, actor.companyId);
    const reasons = approvalReasons({
      creditLimit: c.creditLimit,
      cod: c.cod,
      termDays: c.paymentTermDays,
      exposure: cr.exposure,
      orderTotal,
      oldestOverdueDays: cr.overdueDays,
      overdueThreshold: policy.overdueDays,
      maxDiscountPct: await this.scope.maxDiscount(db, actor),
      discounts: lines.filter((l) => !l.isBonus && Number(l.discPct) > 0).map((l) => ({ label: l.label, pct: l.discPct })),
    });
    return { reasons, credit: cr };
  }

  async preview(actor: Actor, dto: SoInput & { lines: InLine[] }): Promise<SoPreviewDto> {
    const c = await this.scope.customer(this.prisma, actor, dto.customerId, { forOrder: true });
    const wh = await this.scope.warehouse(this.prisma, actor, dto.warehouseId);
    const lines = await this.price(this.prisma, actor, c, wh.branchId, dto.orderDate, dto.lines);
    const t = totals(lines.map((l) => l.amount), await this.scope.taxPolicy(this.prisma, actor.companyId));
    const { reasons, credit } = await this.reasons(this.prisma, actor, c, lines, t.total);
    const list = await this.prisma.priceList.findUniqueOrThrow({ where: { id: c.priceListId! } });
    return {
      priceList: { id: list.id, code: list.code, name: list.name },
      lines: lines.map((l) => ({ productId: l.productId, uomCode: l.uomCode, qty: l.qty, listPrice: l.listPrice, promoPct: l.promoPct, discPct: l.discPct, netPrice: l.netPrice, amount: l.amount, promotion: l.promotion, isBonus: l.isBonus, error: null })),
      ...t,
      credit: { limit: c.creditLimit, exposure: credit.exposure, overdueDays: credit.overdueDays, termDays: c.paymentTermDays },
      approvalReasons: reasons,
    };
  }

  // ── Commands ──
  create(actor: Actor, dto: SoInput & { lines: InLine[] }): Promise<SoDto> {
    return this.prisma.tx(async (tx) => {
      const id = uuidv7();
      const c = await this.scope.customer(tx, actor, dto.customerId, { forOrder: true });
      const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'SO', branchId: wh.branchId, date: toDate(dto.orderDate) });
      await this.write(tx, actor, id, docNo, c, wh, dto, true);
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'sales.order', entityId: id, after: { docNo, customer: c.code } });
      return this.load(tx, actor, id);
    });
  }

  update(actor: Actor, id: string, version: number, dto: SoInput & { lines: InLine[] }): Promise<SoDto> {
    return this.prisma.tx(async (tx) => {
      const so = await this.lock(tx, actor, id, version);
      if (so.status !== 'DRAFT') throw new DomainError('SAL_ORDER_STATE_CONFLICT', 'Hanya SO draf yang bisa diubah');
      const c = await this.scope.customer(tx, actor, dto.customerId, { forOrder: true });
      const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
      await tx.salesOrderLine.deleteMany({ where: { orderId: id } });
      await this.write(tx, actor, id, so.docNo, c, wh, dto, false);
      return this.load(tx, actor, id);
    });
  }

  private async write(tx: Tx, actor: Actor, id: string, docNo: string, c: CustomerRef, wh: { id: string; branchId: string }, dto: SoInput & { lines: InLine[] }, create: boolean) {
    const lines = await this.price(tx, actor, c, wh.branchId, dto.orderDate, dto.lines);
    const tax = await this.scope.taxPolicy(tx, actor.companyId);
    const t = totals(lines.map((l) => l.amount), tax);
    const gross = Money.sum(lines.filter((l) => !l.isBonus).map((l) => Money.of(l.listPrice).times(l.qty))).round().toString();
    const data = {
      customerId: c.id,
      warehouseId: wh.id,
      branchId: wh.branchId,
      salesmanId: this.scope.isFieldSalesman(actor) ? actor.userId : c.salesmanId,
      priceListId: c.priceListId!,
      orderDate: toDate(dto.orderDate),
      deliveryDate: dto.deliveryDate ? toDate(dto.deliveryDate) : null,
      vatRate: tax.vatRate,
      pricesIncludeVat: tax.pricesIncludeVat,
      grossAmount: gross,
      ...t,
      notes: dto.notes ?? null,
      approvalReasons: [] as Prisma.InputJsonValue,
    };
    const lineData = lines.map((l, i) => ({ id: uuidv7(), lineNo: i + 1, productId: l.productId, uomCode: l.uomCode, factor: l.factor, qty: l.qty, listPrice: l.listPrice, promoPct: l.promoPct, discPct: l.discPct, netPrice: l.netPrice, amount: l.amount, promotionId: l.promotionId, isBonus: l.isBonus }));
    if (create) await tx.salesOrder.create({ data: { id, companyId: actor.companyId, docNo, status: 'DRAFT', createdBy: actor.userId, ...data, lines: { create: lineData } } });
    else await tx.salesOrder.update({ where: { id }, data: { ...data, version: { increment: 1 }, lines: { create: lineData } } });
  }

  /** Submit: re-price, check credit & discounts; no reason → confirmed & reserved now, else to the sales manager. */
  submit(actor: Actor, id: string, version: number): Promise<SoDto> {
    return this.prisma.tx(
      async (tx) => {
        const so = await this.lock(tx, actor, id, version);
        if (so.status !== 'DRAFT') throw new DomainError('SAL_ORDER_STATE_CONFLICT', 'SO ini sudah diajukan');
        const c = await this.scope.customer(tx, actor, so.customerId, { forOrder: true });
        const lines = so.lines.map((l) => ({ label: l.productId, discPct: l.discPct.toString(), isBonus: l.isBonus })) as unknown as PricedLine[];
        const prods = await this.scope.products.byIds(tx, actor.companyId, so.lines.map((l) => l.productId));
        for (const l of lines) l.label = prods.get(l.label)?.code ?? l.label;
        const { reasons } = await this.reasons(tx, actor, c, lines, so.total.toString(), so.id);
        if (reasons.length === 0) {
          await this.confirm(tx, actor, so);
        } else {
          await this.approvals.submit(tx, actor, {
            docType: 'SO',
            docId: so.id,
            docNo: so.docNo,
            amount: so.total.toString(),
            branchId: so.branchId,
            summary: { title: `${c.code} — ${c.name}`, lines: reasons.map((r) => ({ label: reasonLabel(r.code), value: r.detail })) },
          });
          await tx.salesOrder.update({ where: { id }, data: { status: 'PENDING_APPROVAL', approvalReasons: reasons as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
        }
        await this.audit.record(tx, actor, { action: 'SUBMIT', entity: 'sales.order', entityId: id, after: { docNo: so.docNo, reasons: reasons.map((r) => r.code) } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  /** CONFIRMED + FEFO reservation per line (ADR-019). Throws INV_INSUFFICIENT_STOCK. */
  private async confirm(tx: Tx, actor: Actor, so: SoRow): Promise<void> {
    for (const l of so.lines) {
      const qtyBase = Quantity.of(l.qty.toString()).toBase(l.factor.toString()).toString();
      const picks = await this.scope.inventory.reserve(tx, actor, { warehouseId: so.warehouseId, items: [{ productId: l.productId, qtyBase }] });
      if (picks.length) await tx.soReservation.createMany({ data: picks.map((p) => ({ id: uuidv7(), orderLineId: l.id, locationId: p.locationId, batchId: p.batchId, qtyBase: p.qtyBase })) });
    }
    await tx.salesOrder.update({ where: { id: so.id }, data: { status: 'CONFIRMED', confirmedAt: clock.now(), version: { increment: 1 } } });
  }

  /** Approval outcome (handler). Out of stock at approval → back to draft with a note. Idempotent. */
  async decided(tx: Tx, actor: Actor, id: string, approved: boolean): Promise<void> {
    await tx.$queryRaw`SELECT id FROM sales.sales_orders WHERE id = ${id}::uuid FOR UPDATE`;
    const so = await tx.salesOrder.findUnique({ where: { id }, include: { lines: { include: { reservations: true } } } });
    if (!so || so.status !== 'PENDING_APPROVAL') return;
    if (!approved) {
      await tx.salesOrder.update({ where: { id }, data: { status: 'DRAFT', version: { increment: 1 } } });
      return;
    }
    await tx.$executeRawUnsafe('SAVEPOINT so_confirm');
    try {
      await this.confirm(tx, actor, so);
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT so_confirm');
    } catch (err) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT so_confirm');
      const msg = err instanceof Error ? err.message : String(err);
      await tx.salesOrder.update({ where: { id }, data: { status: 'DRAFT', notes: `Disetujui, tetapi gagal memesan stok: ${msg}`.slice(0, 500), version: { increment: 1 } } });
    }
  }

  close(actor: Actor, id: string, version: number, reason: string): Promise<SoDto> {
    return this.prisma.tx(async (tx) => {
      const so = await this.lock(tx, actor, id, version);
      if (!OPEN_SO.includes(so.status as SoStatus)) throw new DomainError('SAL_ORDER_STATE_CONFLICT', 'Hanya SO terkonfirmasi yang bisa ditutup');
      const open = await tx.delivery.count({ where: { orderId: id, status: { in: ['DRAFT', 'IN_TRANSIT'] } } });
      if (open) throw new DomainError('SAL_ORDER_STATE_CONFLICT', 'Masih ada surat jalan draf/dalam perjalanan untuk SO ini');
      await this.releaseAll(tx, so);
      await tx.salesOrder.update({ where: { id }, data: { status: 'CLOSED', closeReason: reason, version: { increment: 1 } } });
      await this.audit.record(tx, actor, { action: 'CLOSE', entity: 'sales.order', entityId: id, after: { docNo: so.docNo, reason } });
      return this.load(tx, actor, id);
    });
  }

  cancel(actor: Actor, id: string, version: number): Promise<SoDto> {
    return this.prisma.tx(async (tx) => {
      const so = await this.lock(tx, actor, id, version);
      if (so.status !== 'DRAFT' && so.status !== 'PENDING_APPROVAL') throw new DomainError('SAL_ORDER_STATE_CONFLICT', 'SO terkonfirmasi ditutup, bukan dibatalkan');
      if (so.status === 'PENDING_APPROVAL') await this.approvals.cancel(tx, actor, 'SO', id);
      await tx.salesOrder.update({ where: { id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      await this.audit.record(tx, actor, { action: 'CANCEL', entity: 'sales.order', entityId: id, after: { docNo: so.docNo } });
      return this.load(tx, actor, id);
    });
  }

  async releaseAll(tx: Tx, so: SoRow): Promise<void> {
    const picks = so.lines.flatMap((l) => l.reservations.map((r) => ({ productId: l.productId, locationId: r.locationId, batchId: r.batchId, qtyBase: r.qtyBase.toString() })));
    await this.scope.inventory.release(tx, picks);
    await tx.soReservation.deleteMany({ where: { orderLineId: { in: so.lines.map((l) => l.id) } } });
  }

  async lock(tx: Tx, actor: Actor, id: string, version?: number): Promise<SoRow> {
    await tx.$queryRaw`SELECT id FROM sales.sales_orders WHERE id = ${id}::uuid FOR UPDATE`;
    const so = await tx.salesOrder.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' }, include: { reservations: true } } } });
    if (!so) throw new DomainError('SAL_ORDER_NOT_FOUND', 'Sales order tidak ditemukan');
    await this.scope.customer(tx, actor, so.customerId); // SAL-R09
    if (version !== undefined && so.version !== version) throw new DomainError('SAL_ORDER_VERSION_CONFLICT', 'SO sudah diubah orang lain. Muat ulang.');
    return so;
  }

  // ── Queries ──
  async list(actor: Actor, q: SalesListQuery): Promise<Paginated<SoSummaryDto>> {
    const own = await this.scope.customerFilter(this.prisma, actor);
    const where: Prisma.SalesOrderWhereInput = {
      companyId: actor.companyId,
      ...(own ? { customerId: { in: own } } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.salesmanId ? { salesmanId: q.salesmanId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
      ...(q.from || q.to ? { orderDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
    };
    const total = await this.prisma.salesOrder.count({ where });
    const rows = await this.prisma.salesOrder.findMany({ where, orderBy: [{ orderDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { lines: { select: { qty: true, qtyShipped: true } } } });
    const ctx = await this.context(this.prisma, actor, rows);
    return {
      data: rows.map((r) => {
        const qty = r.lines.reduce((s, l) => s + Number(l.qty), 0);
        const shipped = r.lines.reduce((s, l) => s + Number(l.qtyShipped), 0);
        return { ...this.header(r, ctx), lineCount: r.lines.length, shippedPct: qty ? Math.round((shipped / qty) * 100) : 0 };
      }),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  get(actor: Actor, id: string): Promise<SoDto> {
    return this.load(this.prisma, actor, id);
  }

  private async context(db: Db, actor: Actor, rows: { customerId: string; warehouseId: string; salesmanId: string | null; priceListId: string; createdBy: string }[]) {
    const customers = await this.scope.partners.customers(db, actor.companyId, rows.map((r) => r.customerId));
    const whs = await this.scope.org.warehouses(db, actor.companyId, rows.map((r) => r.warehouseId));
    const names = await this.scope.names(db, actor.companyId, rows.flatMap((r) => [r.salesmanId, r.createdBy]));
    const lists = await db.priceList.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.priceListId))] } }, select: { id: true, code: true, name: true } });
    return { customers, whs, names, lists };
  }

  private header(r: Prisma.SalesOrderGetPayload<object>, ctx: Awaited<ReturnType<OrdersService['context']>>): Omit<SoDto, 'lines'> {
    const w = ctx.whs.get(r.warehouseId);
    return {
      id: r.id,
      docNo: r.docNo,
      customer: ref(ctx.customers.get(r.customerId), r.customerId),
      warehouse: w ? { id: w.id, code: w.code, name: w.name } : { id: r.warehouseId, code: '?', name: '?' },
      salesman: r.salesmanId ? { id: r.salesmanId, name: ctx.names.get(r.salesmanId) ?? '?' } : null,
      priceList: ref(ctx.lists.find((l) => l.id === r.priceListId), r.priceListId),
      orderDate: dateOnly(r.orderDate),
      deliveryDate: r.deliveryDate ? dateOnly(r.deliveryDate) : null,
      status: r.status as SoStatus,
      vatRate: r.vatRate.toString(),
      grossAmount: r.grossAmount.toFixed(2),
      subtotal: r.subtotal.toFixed(2),
      vatAmount: r.vatAmount.toFixed(2),
      total: r.total.toFixed(2),
      approvalReasons: (r.approvalReasons as { code: SoApprovalReason; detail: string }[] | null) ?? [],
      notes: r.notes,
      closeReason: r.closeReason,
      version: r.version,
      createdBy: ctx.names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
    };
  }

  async load(db: Db, actor: Actor, id: string): Promise<SoDto> {
    const r = await db.salesOrder.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' }, include: { reservations: true } } } });
    if (!r) throw new DomainError('SAL_ORDER_NOT_FOUND', 'Sales order tidak ditemukan');
    await this.scope.customer(db, actor, r.customerId);
    const ctx = await this.context(db, actor, [r]);
    const prods = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const promos = await db.promotion.findMany({ where: { id: { in: r.lines.map((l) => l.promotionId).filter((x): x is string => !!x) } }, select: { id: true, code: true, name: true } });
    return {
      ...this.header(r, ctx),
      lines: r.lines.map((l) => {
        const p = prods.get(l.productId);
        return {
          id: l.id,
          lineNo: l.lineNo,
          product: p ? { id: p.id, code: p.code, name: p.name, baseUom: p.baseUom } : { id: l.productId, code: '?', name: '?', baseUom: '' },
          uomCode: l.uomCode,
          factor: l.factor.toString(),
          qty: l.qty.toString(),
          listPrice: l.listPrice.toFixed(2),
          promoPct: l.promoPct.toString(),
          discPct: l.discPct.toString(),
          netPrice: l.netPrice.toString(),
          amount: l.amount.toFixed(2),
          promotion: promos.find((x) => x.id === l.promotionId) ?? null,
          isBonus: l.isBonus,
          qtyShipped: l.qtyShipped.toString(),
          qtyAccepted: l.qtyAccepted.toString(),
          reservedBase: l.reservations.reduce((s, x) => s.plus(x.qtyBase.toString()), Quantity.zero()).toString(),
        };
      }),
    };
  }
}

const reasonLabel = (c: SoApprovalReason) => ({ CREDIT_LIMIT: 'Limit kredit', OVERDUE: 'Tunggakan', DISCOUNT: 'Diskon' })[c];
