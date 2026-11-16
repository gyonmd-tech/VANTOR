import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7, clock } from '@vantor/domain-kit';
import type { ApAgingRowDto, ApItemDto, ApListQuery, ApSummaryDto, AccountingListQuery, Paginated, PaymentDto, PaymentInput, PaymentSummaryDto } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { PurchasingFacade } from '../../purchasing/public/purchasing.facade.js';
import { AccountingFacade } from '../public/accounting.facade.js';
import { paymentJournal } from '../domain/posting.js';
import { agingColumn, apBucket, checkAllocation, daysBetween } from '../domain/periods.js';
import { jakartaDate } from '../domain/posting.js';
import { LedgerService } from './ledger.service.js';
import { AccountingScope, type Db, dateOnly, refOf, toDate } from './support.js';

type ApRow = Prisma.ApItemGetPayload<object>;
const today = () => jakartaDate(clock.now());

/** AP sub-ledger views and supplier payments (Q2 B, spec C5–C6). */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly purchasing: PurchasingFacade,
    private readonly periods: AccountingFacade,
    private readonly ledger: LedgerService,
    private readonly scope: AccountingScope,
  ) {}

  // ── AP ──
  private apDto(r: ApRow, sups: Map<string, { id: string; code: string; name: string }>, now: string): ApItemDto {
    const outstanding = Money.of(r.amount.toString()).minus(r.paid.toString());
    const due = dateOnly(r.dueDate);
    const open = r.status === 'OPEN';
    return {
      id: r.id,
      kind: r.kind as ApItemDto['kind'],
      supplier: refOf(sups.get(r.supplierId), r.supplierId),
      sourceId: r.sourceId,
      docNo: r.docNo,
      supplierInvoiceNo: r.supplierInvoiceNo,
      docDate: dateOnly(r.docDate),
      dueDate: due,
      amount: r.amount.toFixed(2),
      paid: r.paid.toFixed(2),
      outstanding: outstanding.toString(),
      daysOverdue: daysBetween(due, now),
      bucket: open ? apBucket(due, now) : null,
      status: r.status as ApItemDto['status'],
    };
  }

  async apList(actor: Actor, q: ApListQuery): Promise<Paginated<ApItemDto>> {
    const now = today();
    const where: Prisma.ApItemWhereInput = {
      companyId: actor.companyId,
      ...(q.status === 'ALL' ? {} : { status: q.status }),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { supplierInvoiceNo: { contains: q.q, mode: 'insensitive' } }] } : {}),
      ...(q.bucket ? { dueDate: bucketRange(q.bucket, now) } : {}),
    };
    const total = await this.prisma.apItem.count({ where });
    const rows = await this.prisma.apItem.findMany({ where, orderBy: [{ dueDate: 'asc' }, { docNo: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const sups = await this.scope.suppliers(this.prisma, actor.companyId, rows.map((r) => r.supplierId));
    return { data: rows.map((r) => this.apDto(r, sups, now)), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async apSummary(actor: Actor): Promise<ApSummaryDto> {
    const now = today();
    const rows = await this.prisma.apItem.findMany({ where: { companyId: actor.companyId, status: 'OPEN' }, select: { amount: true, paid: true, dueDate: true } });
    const sum = { OVERDUE: Money.zero(), WEEK: Money.zero(), MONTH: Money.zero(), LATER: Money.zero() };
    for (const r of rows) {
      const b = apBucket(dateOnly(r.dueDate), now);
      sum[b] = sum[b].plus(Money.of(r.amount.toString()).minus(r.paid.toString()));
    }
    return { overdue: sum.OVERDUE.toString(), week: sum.WEEK.toString(), month: sum.MONTH.toString(), later: sum.LATER.toString(), total: Money.sum(Object.values(sum)).toString(), openCount: rows.length, asOf: now };
  }

  async apAging(actor: Actor): Promise<ApAgingRowDto[]> {
    const now = today();
    const rows = await this.prisma.apItem.findMany({ where: { companyId: actor.companyId, status: 'OPEN' } });
    const sups = await this.scope.suppliers(this.prisma, actor.companyId, rows.map((r) => r.supplierId));
    const by = new Map<string, Record<'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'over90', Money>>();
    for (const r of rows) {
      const cols = by.get(r.supplierId) ?? { current: Money.zero(), d1_30: Money.zero(), d31_60: Money.zero(), d61_90: Money.zero(), over90: Money.zero() };
      const c = agingColumn(daysBetween(dateOnly(r.dueDate), now));
      cols[c] = cols[c].plus(Money.of(r.amount.toString()).minus(r.paid.toString()));
      by.set(r.supplierId, cols);
    }
    return [...by.entries()]
      .map(([sid, c]) => ({
        supplier: refOf(sups.get(sid), sid),
        current: c.current.toString(),
        d1_30: c.d1_30.toString(),
        d31_60: c.d31_60.toString(),
        d61_90: c.d61_90.toString(),
        over90: c.over90.toString(),
        total: Money.sum(Object.values(c)).toString(),
      }))
      .sort((a, b) => Number(b.total) - Number(a.total));
  }

  // ── Payments ──
  create(actor: Actor, dto: PaymentInput & { bankFee: string; discount: string }): Promise<PaymentDto> {
    return this.prisma.tx(async (tx) => {
      const sup = await this.scope.supplier(tx, actor.companyId, dto.supplierId);
      const cash = await tx.cashAccount.findFirst({ where: { id: dto.cashAccountId, companyId: actor.companyId, isActive: true } });
      if (!cash) throw new DomainError('ACC_CASH_ACCOUNT_NOT_FOUND', 'Rekening tidak ditemukan atau tidak aktif');
      this.scope.assertBranch(actor, cash.branchId, `rekening ${cash.code}`);
      await this.periods.assertPeriodOpen(tx, actor.companyId, dto.paymentDate);
      const ids = dto.allocations.map((a) => a.apItemId);
      if (new Set(ids).size !== ids.length) throw new DomainError('ACC_DUPLICATE_ALLOCATION', 'Satu tagihan hanya sekali per pembayaran');
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM accounting.ap_items WHERE id = ANY(${ids}::uuid[]) AND company_id = ${actor.companyId}::uuid AND supplier_id = ${sup.id}::uuid AND status = 'OPEN'
        ORDER BY id FOR UPDATE`;
      if (locked.length !== ids.length) throw new DomainError('ACC_AP_ITEM_NOT_FOUND', 'Ada tagihan yang tidak ditemukan, sudah lunas, atau bukan milik supplier ini');
      const items = await tx.apItem.findMany({ where: { id: { in: ids } } });
      const reserved = await this.reserved(tx, ids);
      let allocated = Money.zero();
      for (const a of dto.allocations) {
        const it = items.find((x) => x.id === a.apItemId)!;
        const available = Money.of(it.amount.toString()).minus(it.paid.toString()).minus(reserved.get(it.id) ?? '0');
        const err = checkAllocation(available.toString(), String(a.amount));
        if (err) throw new DomainError('ACC_OVER_ALLOCATION', `${it.docNo}: ${err}`);
        allocated = allocated.plus(a.amount);
      }
      const amount = allocated.plus(dto.bankFee).minus(dto.discount);
      if (!amount.greaterThan(0)) throw new DomainError('ACC_PAYMENT_NEGATIVE', 'Total yang dibayar harus lebih dari 0');

      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PAY', branchId: cash.branchId, date: toDate(dto.paymentDate) });
      await tx.supplierPayment.create({
        data: {
          id,
          companyId: actor.companyId,
          docNo,
          supplierId: sup.id,
          cashAccountId: cash.id,
          paymentDate: toDate(dto.paymentDate),
          reference: dto.reference ?? null,
          status: 'PENDING_APPROVAL',
          allocated: allocated.toString(),
          bankFee: dto.bankFee,
          discount: dto.discount,
          amount: amount.toString(),
          notes: dto.notes ?? null,
          createdBy: actor.userId,
          allocations: { create: dto.allocations.map((a) => ({ id: uuidv7(), apItemId: a.apItemId, amount: Money.of(a.amount).round().toString() })) },
        },
      });
      const r = await this.approvals.submit(tx, actor, {
        docType: 'PAY',
        docId: id,
        docNo,
        amount: amount.toString(),
        branchId: cash.branchId,
        summary: { title: `Bayar ${sup.code} — ${sup.name}`, lines: [{ label: 'Rekening', value: cash.name }, { label: 'Tagihan', value: items.map((i) => i.supplierInvoiceNo ?? i.docNo).join(', ') }] },
      });
      if (r.status === 'AUTO_APPROVED') await this.post(tx, actor, id);
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'accounting.payment', entityId: id, after: { docNo, amount: amount.toString() } });
      return this.load(tx, actor, id);
    });
  }

  /** Amounts held by payments still waiting for approval (they cannot be allocated twice). */
  private async reserved(tx: Tx, apItemIds: string[]): Promise<Map<string, string>> {
    const rows = await tx.$queryRaw<{ ap_item_id: string; v: string }[]>`
      SELECT a.ap_item_id, SUM(a.amount)::text AS v FROM accounting.payment_allocations a
      JOIN accounting.supplier_payments p ON p.id = a.payment_id
      WHERE p.status = 'PENDING_APPROVAL' AND a.ap_item_id = ANY(${apItemIds}::uuid[]) GROUP BY a.ap_item_id`;
    return new Map(rows.map((r) => [r.ap_item_id, r.v]));
  }

  /** Approved: AP items are settled, invoices become PAID, the journal is posted. Idempotent. */
  async post(tx: Tx, actor: Actor, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM accounting.supplier_payments WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return;
    const p = await tx.supplierPayment.findUniqueOrThrow({ where: { id }, include: { allocations: true } });
    if (p.status !== 'PENDING_APPROVAL') return;
    for (const a of p.allocations) {
      await tx.$queryRaw`SELECT id FROM accounting.ap_items WHERE id = ${a.apItemId}::uuid FOR UPDATE`;
      const it = await tx.apItem.findUniqueOrThrow({ where: { id: a.apItemId } });
      const paid = Money.of(it.paid.toString()).plus(a.amount.toString());
      const settled = paid.equals(it.amount.toString());
      await tx.apItem.update({ where: { id: it.id }, data: { paid: paid.toString(), status: settled ? 'PAID' : 'OPEN' } });
      if (settled && it.kind === 'INVOICE') await this.purchasing.setInvoicePaid(tx, p.companyId, it.sourceId, true);
    }
    const sup = await this.scope.supplier(tx, p.companyId, p.supplierId);
    const cash = await tx.cashAccount.findUniqueOrThrow({ where: { id: p.cashAccountId } });
    const j = await this.ledger.post(
      tx,
      p.companyId,
      paymentJournal({ paymentId: p.id, docNo: p.docNo, date: dateOnly(p.paymentDate), supplierId: sup.id, supplierName: sup.name, cashAccountId: cash.accountId, cashBranchId: cash.branchId, allocated: p.allocated.toFixed(2), bankFee: p.bankFee.toFixed(2), discount: p.discount.toFixed(2), reference: p.reference }),
      { createdBy: p.createdBy },
    );
    await tx.supplierPayment.update({ where: { id }, data: { status: 'POSTED', journalId: j?.id ?? null, decidedAt: clock.now() } });
    await this.audit.record(tx, actor, { action: 'POST', entity: 'accounting.payment', entityId: id, after: { docNo: p.docNo, journal: j?.entryNo } });
  }

  async reject(tx: Tx, actor: Actor, id: string): Promise<void> {
    const n = await tx.supplierPayment.updateMany({ where: { id, status: 'PENDING_APPROVAL' }, data: { status: 'REJECTED', decidedAt: clock.now() } });
    if (n.count) await this.audit.record(tx, actor, { action: 'REJECT', entity: 'accounting.payment', entityId: id });
  }

  async list(actor: Actor, q: AccountingListQuery): Promise<Paginated<PaymentSummaryDto>> {
    const where: Prisma.SupplierPaymentWhereInput = {
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.cashAccountId ? { cashAccountId: q.cashAccountId } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { reference: { contains: q.q, mode: 'insensitive' } }] } : {}),
      ...(q.from || q.to ? { paymentDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
    };
    const total = await this.prisma.supplierPayment.count({ where });
    const rows = await this.prisma.supplierPayment.findMany({ where, orderBy: [{ paymentDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { _count: { select: { allocations: true } } } });
    const ctx = await this.context(this.prisma, actor, rows);
    return { data: rows.map((r) => ({ ...this.header(r, ctx), allocationCount: r._count.allocations })), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  get(actor: Actor, id: string): Promise<PaymentDto> {
    return this.load(this.prisma, actor, id);
  }

  private async context(db: Db, actor: Actor, rows: { supplierId: string; cashAccountId: string; createdBy: string }[]) {
    const sups = await this.scope.suppliers(db, actor.companyId, rows.map((r) => r.supplierId));
    const cash = await db.cashAccount.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.cashAccountId))] } } });
    const names = await this.scope.users.names(db, actor.companyId, rows.map((r) => r.createdBy));
    return { sups, cash: new Map(cash.map((c) => [c.id, c])), names };
  }

  private header(r: Prisma.SupplierPaymentGetPayload<object>, ctx: Awaited<ReturnType<PaymentsService['context']>>): Omit<PaymentDto, 'allocations'> {
    const c = ctx.cash.get(r.cashAccountId);
    return {
      id: r.id,
      docNo: r.docNo,
      supplier: refOf(ctx.sups.get(r.supplierId), r.supplierId),
      cashAccount: { id: r.cashAccountId, code: c?.code ?? '?', name: c?.name ?? '?' },
      paymentDate: dateOnly(r.paymentDate),
      reference: r.reference,
      status: r.status as PaymentDto['status'],
      allocated: r.allocated.toFixed(2),
      bankFee: r.bankFee.toFixed(2),
      discount: r.discount.toFixed(2),
      amount: r.amount.toFixed(2),
      notes: r.notes,
      journalId: r.journalId,
      createdBy: ctx.names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
    };
  }

  private async load(db: Db, actor: Actor, id: string): Promise<PaymentDto> {
    const r = await db.supplierPayment.findFirst({ where: { id, companyId: actor.companyId }, include: { allocations: true } });
    if (!r) throw new DomainError('ACC_PAYMENT_NOT_FOUND', 'Pembayaran tidak ditemukan');
    const ctx = await this.context(db, actor, [r]);
    const items = await db.apItem.findMany({ where: { id: { in: r.allocations.map((a) => a.apItemId) } } });
    const now = today();
    return {
      ...this.header(r, ctx),
      allocations: r.allocations.map((a) => ({ apItem: this.apDto(items.find((i) => i.id === a.apItemId)!, ctx.sups, now), amount: a.amount.toFixed(2) })),
    };
  }
}

function bucketRange(b: 'OVERDUE' | 'WEEK' | 'MONTH' | 'LATER', now: string): Prisma.DateTimeFilter {
  const d = (days: number) => toDate(new Date(Date.parse(`${now}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10));
  if (b === 'OVERDUE') return { lt: d(0) };
  if (b === 'WEEK') return { gte: d(0), lte: d(7) };
  if (b === 'MONTH') return { gt: d(7), lte: d(30) };
  return { gt: d(30) };
}
