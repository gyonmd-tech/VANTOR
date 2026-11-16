import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7, clock } from '@vantor/domain-kit';
import type {
  ArAgingRowDto,
  ArItemDto,
  ArListQuery,
  ArSummaryDto,
  CollectorBalanceDto,
  CustomerReceiptDto,
  CustomerReceiptInput,
  DepositInput,
  Paginated,
  ReceiptMethod,
  SalesInvoiceDto,
  SalesInvoiceSummaryDto,
  SalesListQuery,
  SalesmanDepositDto,
} from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { allocateOldestFirst, checkAllocations, depositShortage } from '../domain/sales.js';
import { SalesScope, type Db, dateOnly, jakartaToday, ref, toDate } from './support.js';

type ArRow = Prisma.ArItemGetPayload<object>;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const bucketOf = (due: string, today: string) => {
  const d = daysBetween(today, due);
  return d < 0 ? 'OVERDUE' : d <= 7 ? 'WEEK' : d <= 30 ? 'MONTH' : 'LATER';
};

/** Invoices, AR, customer receipts (office, giro, field) and salesman deposits (ADR-020). */
@Injectable()
export class ReceivablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly scope: SalesScope,
  ) {}

  // ── Invoices ──
  async invoices(actor: Actor, q: SalesListQuery): Promise<Paginated<SalesInvoiceSummaryDto>> {
    const own = await this.scope.customerFilter(this.prisma, actor);
    const where: Prisma.SalesInvoiceWhereInput = {
      companyId: actor.companyId,
      ...(own ? { customerId: { in: own } } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.salesmanId ? { salesmanId: q.salesmanId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
      ...(q.from || q.to ? { invoiceDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
    };
    const total = await this.prisma.salesInvoice.count({ where });
    const rows = await this.prisma.salesInvoice.findMany({ where, orderBy: [{ invoiceDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const ctx = await this.invoiceContext(this.prisma, actor, rows);
    return { data: rows.map((r) => this.invoiceHeader(r, ctx)), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async invoice(actor: Actor, id: string): Promise<SalesInvoiceDto> {
    const r = await this.prisma.salesInvoice.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('SAL_INVOICE_NOT_FOUND', 'Faktur tidak ditemukan');
    await this.scope.customer(this.prisma, actor, r.customerId);
    const ctx = await this.invoiceContext(this.prisma, actor, [r]);
    const prods = await this.scope.products.byIds(this.prisma, actor.companyId, r.lines.map((l) => l.productId));
    return {
      ...this.invoiceHeader(r, ctx),
      lines: r.lines.map((l) => ({ id: l.id, lineNo: l.lineNo, product: ref(prods.get(l.productId), l.productId), uomCode: l.uomCode, qty: l.qty.toString(), netPrice: l.netPrice.toString(), amount: l.amount.toFixed(2), isBonus: l.isBonus, qtyReturned: l.qtyReturned.toString() })),
    };
  }

  private async invoiceContext(db: Db, actor: Actor, rows: { id: string; customerId: string; orderId: string; deliveryId: string; salesmanId: string | null }[]) {
    const customers = await this.scope.partners.customers(db, actor.companyId, rows.map((r) => r.customerId));
    const names = await this.scope.names(db, actor.companyId, rows.map((r) => r.salesmanId));
    const orders = await db.salesOrder.findMany({ where: { id: { in: rows.map((r) => r.orderId) } }, select: { id: true, docNo: true } });
    const dos = await db.delivery.findMany({ where: { id: { in: rows.map((r) => r.deliveryId) } }, select: { id: true, docNo: true } });
    const ar = await db.arItem.findMany({ where: { kind: 'INVOICE', sourceId: { in: rows.map((r) => r.id) } } });
    return { customers, names, orders, dos, ar };
  }

  private invoiceHeader(r: Prisma.SalesInvoiceGetPayload<object>, ctx: Awaited<ReturnType<ReceivablesService['invoiceContext']>>): SalesInvoiceSummaryDto {
    const c = ctx.customers.get(r.customerId);
    const a = ctx.ar.find((x) => x.sourceId === r.id);
    const paid = a ? a.paid.toFixed(2) : '0.00';
    return {
      id: r.id,
      docNo: r.docNo,
      customer: { ...ref(c, r.customerId), address: c?.address ?? null },
      order: ctx.orders.find((o) => o.id === r.orderId) ?? { id: r.orderId, docNo: '?' },
      delivery: ctx.dos.find((o) => o.id === r.deliveryId) ?? { id: r.deliveryId, docNo: '?' },
      salesman: r.salesmanId ? { id: r.salesmanId, name: ctx.names.get(r.salesmanId) ?? '?' } : null,
      invoiceDate: dateOnly(r.invoiceDate),
      dueDate: dateOnly(r.dueDate),
      vatRate: r.vatRate.toString(),
      subtotal: r.subtotal.toFixed(2),
      vatAmount: r.vatAmount.toFixed(2),
      total: r.total.toFixed(2),
      paid,
      outstanding: Money.of(r.total.toString()).minus(paid).toString(),
      status: (a?.status ?? 'OPEN') as 'OPEN' | 'PAID',
    };
  }

  // ── AR ──
  private arDto(r: ArRow, customers: Map<string, { id: string; code: string; name: string }>, names: Map<string, string>, today: string): ArItemDto {
    const due = dateOnly(r.dueDate);
    return {
      id: r.id,
      kind: r.kind as ArItemDto['kind'],
      customer: ref(customers.get(r.customerId), r.customerId),
      sourceId: r.sourceId,
      docNo: r.docNo,
      docDate: dateOnly(r.docDate),
      dueDate: due,
      amount: r.amount.toFixed(2),
      paid: r.paid.toFixed(2),
      outstanding: Money.of(r.amount.toString()).minus(r.paid.toString()).toString(),
      daysOverdue: daysBetween(due, today),
      bucket: r.status === 'OPEN' && r.kind === 'INVOICE' ? bucketOf(due, today) : null,
      salesman: r.salesmanId ? { id: r.salesmanId, name: names.get(r.salesmanId) ?? '?' } : null,
      status: r.status as ArItemDto['status'],
    };
  }

  async arList(actor: Actor, q: ArListQuery): Promise<Paginated<ArItemDto>> {
    const today = jakartaToday();
    const own = await this.scope.customerFilter(this.prisma, actor);
    const d = (n: number) => toDate(new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10));
    const range = { OVERDUE: { lt: d(0) }, WEEK: { gte: d(0), lte: d(7) }, MONTH: { gt: d(7), lte: d(30) }, LATER: { gt: d(30) } };
    const where: Prisma.ArItemWhereInput = {
      companyId: actor.companyId,
      ...(own ? { customerId: { in: own } } : {}),
      ...(q.status === 'ALL' ? {} : { status: q.status }),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.salesmanId ? { salesmanId: q.salesmanId } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
      ...(q.bucket ? { kind: 'INVOICE', dueDate: range[q.bucket] } : {}),
    };
    const total = await this.prisma.arItem.count({ where });
    const rows = await this.prisma.arItem.findMany({ where, orderBy: [{ dueDate: 'asc' }, { docNo: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const customers = await this.scope.partners.customers(this.prisma, actor.companyId, rows.map((r) => r.customerId));
    const names = await this.scope.names(this.prisma, actor.companyId, rows.map((r) => r.salesmanId));
    return { data: rows.map((r) => this.arDto(r, customers, names, today)), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async arSummary(actor: Actor): Promise<ArSummaryDto> {
    const today = jakartaToday();
    const own = await this.scope.customerFilter(this.prisma, actor);
    const rows = await this.prisma.arItem.findMany({ where: { companyId: actor.companyId, status: 'OPEN', ...(own ? { customerId: { in: own } } : {}) } });
    const sum = { OVERDUE: Money.zero(), WEEK: Money.zero(), MONTH: Money.zero(), LATER: Money.zero() };
    for (const r of rows) {
      const out = Money.of(r.amount.toString()).minus(r.paid.toString());
      const b = r.kind === 'INVOICE' ? bucketOf(dateOnly(r.dueDate), today) : 'LATER';
      sum[b] = sum[b].plus(out);
    }
    return { overdue: sum.OVERDUE.toString(), week: sum.WEEK.toString(), month: sum.MONTH.toString(), later: sum.LATER.toString(), total: Money.sum(Object.values(sum)).toString(), openCount: rows.length, asOf: today };
  }

  async arAging(actor: Actor): Promise<ArAgingRowDto[]> {
    const today = jakartaToday();
    const own = await this.scope.customerFilter(this.prisma, actor);
    const rows = await this.prisma.arItem.findMany({ where: { companyId: actor.companyId, status: 'OPEN', ...(own ? { customerId: { in: own } } : {}) } });
    const customers = await this.scope.partners.customers(this.prisma, actor.companyId, rows.map((r) => r.customerId));
    type Cols = Record<'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'over90', Money>;
    const by = new Map<string, Cols>();
    for (const r of rows) {
      const cols: Cols = by.get(r.customerId) ?? { current: Money.zero(), d1_30: Money.zero(), d31_60: Money.zero(), d61_90: Money.zero(), over90: Money.zero() };
      const late = daysBetween(dateOnly(r.dueDate), today);
      const k = late <= 0 ? 'current' : late <= 30 ? 'd1_30' : late <= 60 ? 'd31_60' : late <= 90 ? 'd61_90' : 'over90';
      cols[k] = cols[k].plus(Money.of(r.amount.toString()).minus(r.paid.toString()));
      by.set(r.customerId, cols);
    }
    return [...by.entries()]
      .map(([id, c]) => ({ customer: ref(customers.get(id), id), current: c.current.toString(), d1_30: c.d1_30.toString(), d31_60: c.d31_60.toString(), d61_90: c.d61_90.toString(), over90: c.over90.toString(), total: Money.sum(Object.values(c)).toString() }))
      .sort((a, b) => Number(b.total) - Number(a.total));
  }

  // ── Receipts ──
  /**
   * Office (TRANSFER/CASH → chosen cash/bank account, GIRO → Giro Diterima) or field collection by
   * the salesman (CASH/GIRO → his Kas Salesman). Posted at once: Dr account / Cr AR.
   */
  record(actor: Actor, dto: CustomerReceiptInput & { method: ReceiptMethod; amount: string; allocations: { arItemId: string; amount: string }[] }, field: boolean): Promise<CustomerReceiptDto> {
    return this.prisma.tx((tx) => this.recordTx(tx, actor, dto, field, null));
  }

  /**
   * M6 (ADR-024): `driver` = collected by a driver during a trip — cash to his Kas Sopir account,
   * a giro straight to Giro Diterima. Runs inside the caller's transaction.
   */
  async recordTx(
    tx: Tx,
    actor: Actor,
    dto: { customerId: string; method: ReceiptMethod; amount: string; receiptDate: string; allocations: { arItemId: string; amount: string }[]; cashAccountId?: string | null; reference?: string | null; giroNo?: string | null; giroBank?: string | null; giroDueDate?: string | null; notes?: string | null },
    field: boolean,
    driver: { employeeId: string; name: string; cashAccountId: string } | null,
  ): Promise<CustomerReceiptDto> {
    {
      const c = await this.scope.customer(tx, actor, dto.customerId);
      await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, dto.receiptDate);
      let account;
      if (driver) {
        if (dto.method === 'TRANSFER') throw new DomainError('SAL_FIELD_METHOD', 'Transfer dicatat oleh kantor, bukan sopir');
        account = dto.method === 'GIRO' ? await this.scope.accounting.giroAccount(tx, actor.companyId) : await this.scope.accounting.cashAccount(tx, actor.companyId, driver.cashAccountId);
      } else if (field) {
        if (dto.method === 'TRANSFER') throw new DomainError('SAL_FIELD_METHOD', 'Transfer dicatat oleh kantor, bukan salesman');
        if (c.salesmanId !== actor.userId) throw new DomainError('SAL_CUSTOMER_FORBIDDEN', `${c.code} bukan pelanggan Anda`);
        const ho = (await this.scope.org.branchIdsByCode(tx, actor.companyId)).get('HO') ?? actor.branchIds[0]!;
        account = await this.scope.accounting.salesmanAccount(tx, actor.companyId, { id: actor.userId, name: actor.fullName }, ho);
      } else if (dto.method === 'GIRO') {
        account = await this.scope.accounting.giroAccount(tx, actor.companyId);
      } else {
        if (!dto.cashAccountId) throw new DomainError('SAL_CASH_ACCOUNT_REQUIRED', 'Pilih rekening penerima');
        account = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.cashAccountId);
        if (!account.isActive || (account.kind !== 'CASH' && account.kind !== 'BANK')) throw new DomainError('SAL_CASH_ACCOUNT_INVALID', 'Pilih rekening kas/bank yang aktif');
      }
      const open = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM sales.ar_items WHERE company_id = ${actor.companyId}::uuid AND customer_id = ${c.id}::uuid AND status = 'OPEN' ORDER BY id FOR UPDATE`;
      const items = await tx.arItem.findMany({ where: { id: { in: open.map((o) => o.id) } } });
      const outstanding = new Map(items.map((i) => [i.id, Money.of(i.amount.toString()).minus(i.paid.toString()).toString()]));
      const allocs = dto.allocations.length
        ? dto.allocations.map((a) => ({ arItemId: a.arItemId, amount: Money.of(a.amount).round().toString() }))
        : allocateOldestFirst(items.map((i) => ({ id: i.id, outstanding: outstanding.get(i.id)!, dueDate: dateOnly(i.dueDate), docDate: dateOnly(i.docDate) })), dto.amount).map((a) => ({ arItemId: a.id, amount: a.amount }));
      checkAllocations(outstanding, allocs, dto.amount);
      for (const a of allocs) {
        const it = items.find((i) => i.id === a.arItemId)!;
        const paid = Money.of(it.paid.toString()).plus(a.amount);
        await tx.arItem.update({ where: { id: it.id }, data: { paid: paid.toString(), status: paid.equals(it.amount.toString()) ? 'PAID' : 'OPEN' } });
      }
      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'RCV', branchId: account.branchId, date: toDate(dto.receiptDate) });
      const j = await this.scope.accounting.postDocument(
        tx,
        actor.companyId,
        {
          date: dto.receiptDate,
          sourceType: 'CUSTOMER_RECEIPT',
          sourceId: id,
          sourceNo: docNo,
          description: `Pelunasan ${docNo} — ${c.name}${driver ? ` (ditagih sopir ${driver.name})` : field ? ` (ditagih ${actor.fullName})` : ''}`,
          lines: [
            { accountId: account.accountId, branchId: account.branchId, debit: Money.of(dto.amount).round().toString(), credit: '0.00', memo: dto.method === 'GIRO' ? `Giro ${dto.giroNo}` : (dto.reference ?? null) },
            { key: 'AR', branchId: account.branchId, partnerId: c.id, debit: '0.00', credit: Money.of(dto.amount).round().toString() },
          ],
        },
        actor.userId,
      );
      await tx.customerReceipt.create({
        data: {
          id,
          companyId: actor.companyId,
          docNo,
          customerId: c.id,
          method: dto.method,
          collectorId: field && !driver ? actor.userId : null,
          collectorEmployeeId: driver?.employeeId ?? null,
          cashAccountId: account.id,
          receiptDate: toDate(dto.receiptDate),
          amount: Money.of(dto.amount).round().toString(),
          reference: dto.reference ?? null,
          giroNo: dto.giroNo ?? null,
          giroBank: dto.giroBank ?? null,
          giroDueDate: dto.giroDueDate ? toDate(dto.giroDueDate) : null,
          journalId: j?.id ?? null,
          notes: dto.notes ?? null,
          createdBy: actor.userId,
          allocations: { create: allocs.map((a) => ({ id: uuidv7(), arItemId: a.arItemId, amount: a.amount })) },
        },
      });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'sales.receipt', entityId: id, after: { docNo, amount: dto.amount, method: dto.method, field, driver: driver?.employeeId ?? null } });
      return this.loadReceipt(tx, actor, id);
    }
  }

  /** A giro in the Giro Diterima account is cleared into a bank account (ADR-020 §4). */
  clearGiro(actor: Actor, id: string, dto: { cashAccountId: string; date: string }): Promise<CustomerReceiptDto> {
    return this.prisma.tx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales.customer_receipts WHERE id = ${id}::uuid FOR UPDATE`;
      const r = await tx.customerReceipt.findFirst({ where: { id, companyId: actor.companyId } });
      if (!r || r.method !== 'GIRO') throw new DomainError('SAL_RECEIPT_NOT_FOUND', 'Giro tidak ditemukan');
      if (r.giroClearedAt) throw new DomainError('SAL_GIRO_STATE_CONFLICT', 'Giro ini sudah dicairkan');
      if (r.collectorId && !r.depositId) throw new DomainError('SAL_GIRO_STATE_CONFLICT', 'Giro masih dibawa salesman — setor dulu');
      await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, dto.date);
      const giro = await this.scope.accounting.giroAccount(tx, actor.companyId);
      const bank = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.cashAccountId);
      if (bank.kind !== 'BANK' || !bank.isActive) throw new DomainError('SAL_CASH_ACCOUNT_INVALID', 'Pilih rekening bank yang aktif');
      await this.scope.accounting.postDocument(
        tx,
        actor.companyId,
        {
          date: dto.date,
          sourceType: 'CUSTOMER_RECEIPT',
          sourceId: r.id,
          sourceNo: r.docNo,
          description: `Pencairan giro ${r.giroNo} (${r.docNo})`,
          lines: [
            { accountId: bank.accountId, branchId: bank.branchId, debit: r.amount.toFixed(2), credit: '0.00' },
            { accountId: giro.accountId, branchId: giro.branchId, debit: '0.00', credit: r.amount.toFixed(2) },
          ],
        },
        actor.userId,
      );
      await tx.customerReceipt.update({ where: { id }, data: { giroClearedAt: clock.now() } });
      await this.audit.record(tx, actor, { action: 'CLEAR_GIRO', entity: 'sales.receipt', entityId: id, after: { docNo: r.docNo, bank: bank.code } });
      return this.loadReceipt(tx, actor, id);
    });
  }

  async receipts(actor: Actor, q: SalesListQuery & { method?: string; giroOpen?: boolean; collectorId?: string; undeposited?: boolean }): Promise<Paginated<CustomerReceiptDto>> {
    const own = this.scope.isFieldSalesman(actor) ? actor.userId : null;
    const where: Prisma.CustomerReceiptWhereInput = {
      companyId: actor.companyId,
      ...(own ? { collectorId: own } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.method ? { method: q.method } : {}),
      ...(q.giroOpen ? { method: 'GIRO', giroClearedAt: null } : {}),
      ...(q.undeposited ? { collectorId: own ?? q.collectorId ?? { not: null }, depositId: null } : q.collectorId ? { collectorId: own ?? q.collectorId } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { giroNo: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const total = await this.prisma.customerReceipt.count({ where });
    const rows = await this.prisma.customerReceipt.findMany({ where, orderBy: q.giroOpen ? [{ giroDueDate: 'asc' }] : [{ receiptDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { allocations: true } });
    const out: CustomerReceiptDto[] = [];
    const ctx = await this.receiptContext(this.prisma, actor, rows);
    for (const r of rows) out.push(this.receiptDto(r, ctx));
    return { data: out, meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async receipt(actor: Actor, id: string): Promise<CustomerReceiptDto> {
    return this.loadReceipt(this.prisma, actor, id);
  }

  private async loadReceipt(db: Db, actor: Actor, id: string): Promise<CustomerReceiptDto> {
    const r = await db.customerReceipt.findFirst({ where: { id, companyId: actor.companyId }, include: { allocations: true } });
    if (!r) throw new DomainError('SAL_RECEIPT_NOT_FOUND', 'Pelunasan tidak ditemukan');
    if (this.scope.isFieldSalesman(actor) && r.collectorId !== actor.userId) await this.scope.customer(db, actor, r.customerId);
    return this.receiptDto(r, await this.receiptContext(db, actor, [r]));
  }

  private async receiptContext(db: Db, actor: Actor, rows: Prisma.CustomerReceiptGetPayload<{ include: { allocations: true } }>[]) {
    const customers = await this.scope.partners.customers(db, actor.companyId, rows.map((r) => r.customerId));
    const names = await this.scope.names(db, actor.companyId, rows.flatMap((r) => [r.collectorId, r.createdBy]));
    const cash = await db.cashAccount.findMany({ where: { id: { in: rows.map((r) => r.cashAccountId) } }, select: { id: true, code: true, name: true } });
    const ar = await db.arItem.findMany({ where: { id: { in: rows.flatMap((r) => r.allocations.map((a) => a.arItemId)) } }, select: { id: true, docNo: true, kind: true } });
    const deps = await db.salesmanDeposit.findMany({ where: { id: { in: rows.map((r) => r.depositId).filter((x): x is string => !!x) } }, select: { id: true, docNo: true } });
    return { customers, names, cash, ar, deps };
  }

  private receiptDto(r: Prisma.CustomerReceiptGetPayload<{ include: { allocations: true } }>, ctx: Awaited<ReturnType<ReceivablesService['receiptContext']>>): CustomerReceiptDto {
    return {
      id: r.id,
      docNo: r.docNo,
      customer: ref(ctx.customers.get(r.customerId), r.customerId),
      method: r.method as ReceiptMethod,
      collector: r.collectorId ? { id: r.collectorId, name: ctx.names.get(r.collectorId) ?? '?' } : null,
      cashAccount: ctx.cash.find((c) => c.id === r.cashAccountId) ?? { id: r.cashAccountId, code: '?', name: '?' },
      receiptDate: dateOnly(r.receiptDate),
      amount: r.amount.toFixed(2),
      reference: r.reference,
      giroNo: r.giroNo,
      giroBank: r.giroBank,
      giroDueDate: r.giroDueDate ? dateOnly(r.giroDueDate) : null,
      giroCleared: !!r.giroClearedAt,
      deposit: ctx.deps.find((d) => d.id === r.depositId) ?? null,
      notes: r.notes,
      createdBy: ctx.names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      allocations: r.allocations.map((a) => ({ arItem: ctx.ar.find((x) => x.id === a.arItemId) ?? { id: a.arItemId, docNo: '?', kind: '?' }, amount: a.amount.toFixed(2) })),
    };
  }

  // ── Salesmen & deposits ──
  async salesmen(actor: Actor) {
    return (await this.scope.users.withRole(this.prisma, actor.companyId, 'SALESMAN')).map((u) => ({ id: u.id, name: u.fullName, username: u.username }));
  }

  async collectorBalances(actor: Actor): Promise<CollectorBalanceDto[]> {
    const own = this.scope.isFieldSalesman(actor) ? actor.userId : null;
    const rows = await this.prisma.customerReceipt.findMany({ where: { companyId: actor.companyId, collectorId: own ?? { not: null }, depositId: null }, select: { collectorId: true, method: true, amount: true, receiptDate: true } });
    const names = await this.scope.names(this.prisma, actor.companyId, rows.map((r) => r.collectorId));
    const by = new Map<string, CollectorBalanceDto>();
    for (const r of rows) {
      const id = r.collectorId!;
      const cur = by.get(id) ?? { salesman: { id, name: names.get(id) ?? '?' }, cash: '0.00', giro: '0.00', count: 0, oldest: null };
      if (r.method === 'GIRO') cur.giro = Money.of(cur.giro).plus(r.amount.toString()).toString();
      else cur.cash = Money.of(cur.cash).plus(r.amount.toString()).toString();
      cur.count++;
      const d = dateOnly(r.receiptDate);
      if (!cur.oldest || d < cur.oldest) cur.oldest = d;
      by.set(id, cur);
    }
    return [...by.values()].sort((a, b) => (a.oldest ?? '').localeCompare(b.oldest ?? ''));
  }

  /** SAL-R10: cash to the office account, giros to Giro Diterima; a shortage goes to cash variance with a reason. */
  deposit(actor: Actor, dto: DepositInput & { receivedCash: string; receiptIds: string[] }): Promise<SalesmanDepositDto> {
    return this.prisma.tx(async (tx) => {
      await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, dto.depositDate);
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM sales.customer_receipts WHERE id = ANY(${dto.receiptIds}::uuid[]) AND company_id = ${actor.companyId}::uuid
          AND collector_id = ${dto.salesmanId}::uuid AND deposit_id IS NULL ORDER BY id FOR UPDATE`;
      if (locked.length !== new Set(dto.receiptIds).size) throw new DomainError('SAL_RECEIPT_NOT_FOUND', 'Ada tagihan yang tidak ditemukan, bukan milik salesman ini, atau sudah disetor');
      const recs = await tx.customerReceipt.findMany({ where: { id: { in: dto.receiptIds } } });
      const cashExpected = Money.sum(recs.filter((r) => r.method !== 'GIRO').map((r) => Money.of(r.amount.toString()))).round();
      const giroAmount = Money.sum(recs.filter((r) => r.method === 'GIRO').map((r) => Money.of(r.amount.toString()))).round();
      const shortage = depositShortage(cashExpected.toString(), dto.receivedCash);
      if (Money.of(shortage).greaterThan(0) && !dto.reason) throw new DomainError('SAL_DEPOSIT_REASON_REQUIRED', `Setoran kurang ${Money.of(shortage).format()} — tulis alasannya`);
      const office = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.cashAccountId);
      if (!office.isActive || (office.kind !== 'CASH' && office.kind !== 'BANK')) throw new DomainError('SAL_CASH_ACCOUNT_INVALID', 'Pilih rekening kas/bank kantor yang aktif');
      const names = await this.scope.names(tx, actor.companyId, [dto.salesmanId]);
      const salesmanAcc = await this.scope.accounting.salesmanAccount(tx, actor.companyId, { id: dto.salesmanId, name: names.get(dto.salesmanId) ?? 'Salesman' }, office.branchId);
      const giro = await this.scope.accounting.giroAccount(tx, actor.companyId);
      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'DEP', branchId: office.branchId, date: toDate(dto.depositDate) });
      const total = cashExpected.plus(giroAmount);
      const j = await this.scope.accounting.postDocument(
        tx,
        actor.companyId,
        {
          date: dto.depositDate,
          sourceType: 'SALESMAN_DEPOSIT',
          sourceId: id,
          sourceNo: docNo,
          description: `Setoran ${docNo} — ${names.get(dto.salesmanId) ?? ''}`,
          lines: [
            ...(Money.of(dto.receivedCash).greaterThan(0) ? [{ accountId: office.accountId, branchId: office.branchId, debit: Money.of(dto.receivedCash).round().toString(), credit: '0.00' }] : []),
            ...(Money.of(shortage).greaterThan(0) ? [{ key: 'CASH_VARIANCE' as const, branchId: office.branchId, debit: shortage, credit: '0.00', memo: dto.reason ?? null }] : []),
            ...(giroAmount.greaterThan(0) ? [{ accountId: giro.accountId, branchId: giro.branchId, debit: giroAmount.toString(), credit: '0.00' }] : []),
            { accountId: salesmanAcc.accountId, branchId: salesmanAcc.branchId, debit: '0.00', credit: total.toString() },
          ],
        },
        actor.userId,
      );
      await tx.salesmanDeposit.create({
        data: { id, companyId: actor.companyId, docNo, salesmanId: dto.salesmanId, cashAccountId: office.id, depositDate: toDate(dto.depositDate), expectedCash: cashExpected.toString(), receivedCash: Money.of(dto.receivedCash).round().toString(), giroAmount: giroAmount.toString(), shortage, reason: dto.reason ?? null, journalId: j?.id ?? null, createdBy: actor.userId },
      });
      await tx.customerReceipt.updateMany({ where: { id: { in: dto.receiptIds } }, data: { depositId: id } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'sales.deposit', entityId: id, after: { docNo, cash: dto.receivedCash, shortage } });
      return this.loadDeposit(tx, actor, id);
    });
  }

  async deposits(actor: Actor, q: SalesListQuery): Promise<Paginated<SalesmanDepositDto>> {
    const own = this.scope.isFieldSalesman(actor) ? actor.userId : null;
    const where: Prisma.SalesmanDepositWhereInput = { companyId: actor.companyId, ...(own ? { salesmanId: own } : q.salesmanId ? { salesmanId: q.salesmanId } : {}) };
    const total = await this.prisma.salesmanDeposit.count({ where });
    const rows = await this.prisma.salesmanDeposit.findMany({ where, orderBy: [{ depositDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const out: SalesmanDepositDto[] = [];
    for (const r of rows) out.push(await this.loadDeposit(this.prisma, actor, r.id));
    return { data: out, meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  private async loadDeposit(db: Db, actor: Actor, id: string): Promise<SalesmanDepositDto> {
    const r = await db.salesmanDeposit.findFirst({ where: { id, companyId: actor.companyId } });
    if (!r) throw new DomainError('SAL_DEPOSIT_NOT_FOUND', 'Setoran tidak ditemukan');
    const recs = await db.customerReceipt.findMany({ where: { depositId: id }, orderBy: { docNo: 'asc' } });
    const customers = await this.scope.partners.customers(db, actor.companyId, recs.map((x) => x.customerId));
    const names = await this.scope.names(db, actor.companyId, [r.salesmanId, r.createdBy]);
    const cash = await db.cashAccount.findUnique({ where: { id: r.cashAccountId }, select: { id: true, code: true, name: true } });
    return {
      id: r.id,
      docNo: r.docNo,
      salesman: { id: r.salesmanId, name: names.get(r.salesmanId) ?? '?' },
      cashAccount: cash ?? { id: r.cashAccountId, code: '?', name: '?' },
      depositDate: dateOnly(r.depositDate),
      expectedCash: r.expectedCash.toFixed(2),
      receivedCash: r.receivedCash.toFixed(2),
      giroAmount: r.giroAmount.toFixed(2),
      shortage: r.shortage.toFixed(2),
      reason: r.reason,
      createdBy: names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      receipts: recs.map((x) => ({ id: x.id, docNo: x.docNo, customer: ref(customers.get(x.customerId), x.customerId), method: x.method as ReceiptMethod, amount: x.amount.toFixed(2) })),
    };
  }

  /** Offset a credit note against its invoice while that invoice is still open (no cash moves). */
  async offsetCreditNote(tx: Tx, creditItemId: string, invoiceId: string): Promise<void> {
    const inv = await tx.arItem.findUnique({ where: { kind_sourceId: { kind: 'INVOICE', sourceId: invoiceId } } });
    const cn = await tx.arItem.findUnique({ where: { id: creditItemId } });
    if (!inv || !cn || inv.status !== 'OPEN') return;
    const invOpen = Money.of(inv.amount.toString()).minus(inv.paid.toString());
    const cnOpen = Money.zero().minus(Money.of(cn.amount.toString()).minus(cn.paid.toString()));
    const take = invOpen.lessThan(cnOpen.raw) ? invOpen : cnOpen;
    if (!take.greaterThan(0)) return;
    const invPaid = Money.of(inv.paid.toString()).plus(take);
    const cnPaid = Money.of(cn.paid.toString()).minus(take);
    await tx.arItem.update({ where: { id: inv.id }, data: { paid: invPaid.toString(), status: invPaid.equals(inv.amount.toString()) ? 'PAID' : 'OPEN' } });
    await tx.arItem.update({ where: { id: cn.id }, data: { paid: cnPaid.toString(), status: cnPaid.equals(cn.amount.toString()) ? 'PAID' : 'OPEN' } });
  }
}
