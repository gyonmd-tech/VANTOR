import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import { Prisma } from '../../../generated/prisma/client.js';
import type { Paginated, SettlementDto, SettlementPreviewDto, StoreDepositDto } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { mdrAmount, settlementResult } from '../domain/pos.js';
import { PosScope, dateOnly, toDate, type Db } from './support.js';

export type DepositIn = { branchId: string; bankCashAccountId: string; depositDate: string; amountTaken: string; amountReceived: string; reference: string | null; reason: string | null };
export type SettlementIn = { providerId: string; dateFrom: string; dateTo: string; bankCashAccountId: string; settleDate: string; receivedAmount: string; reason: string | null };

/** Store cash to the bank (ADR-026 §7) and card/QRIS payouts with MDR (ADR-026 §6, POS-R15). */
@Injectable()
export class PosMoneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly scope: PosScope,
  ) {}

  // ── Store deposits ──
  async safeBalance(actor: Actor, branchId: string): Promise<{ account: { id: string; code: string; name: string }; balance: string }> {
    await this.scope.storeBranchIds(this.prisma, actor, branchId);
    const safe = await this.scope.accounting.storeSafeAccount(this.prisma, actor.companyId, branchId);
    const rows = await this.prisma.$queryRaw<{ v: string | null }[]>`SELECT SUM(debit - credit)::text AS v FROM accounting.journal_lines WHERE company_id = ${actor.companyId}::uuid AND account_id = ${safe.accountId}::uuid`;
    return { account: { id: safe.id, code: safe.code, name: safe.name }, balance: Money.of(rows[0]?.v ?? '0').toString() };
  }

  deposit(actor: Actor, dto: DepositIn): Promise<StoreDepositDto> {
    return this.prisma
      .tx(async (tx) => {
        await this.scope.storeBranchIds(tx, actor, dto.branchId);
        await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, dto.depositDate);
        const safe = await this.scope.accounting.storeSafeAccount(tx, actor.companyId, dto.branchId);
        const bank = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.bankCashAccountId);
        if (bank.kind !== 'BANK' || !bank.isActive) throw new DomainError('POS_BANK_INVALID', 'Pilih rekening bank yang aktif');
        const taken = Money.of(dto.amountTaken).round();
        const received = Money.of(dto.amountReceived).round();
        const diff = received.minus(taken).round();
        if (!diff.isZero() && !dto.reason) throw new DomainError('POS_DEPOSIT_REASON_REQUIRED', 'Selisih setoran wajib diberi alasan');
        const id = uuidv7();
        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'SDP', branchId: dto.branchId, date: toDate(dto.depositDate) });
        const b = dto.branchId;
        const lines = [
          ...(received.greaterThan(0) ? [{ accountId: bank.accountId, branchId: bank.branchId, debit: received.toString(), credit: '0.00', memo: dto.reference }] : []),
          ...(diff.isNegative() ? [{ key: 'CASH_VARIANCE' as const, branchId: b, debit: Money.zero().minus(diff).toString(), credit: '0.00', memo: dto.reason }] : []),
          ...(diff.greaterThan(0) ? [{ key: 'CASH_VARIANCE' as const, branchId: b, debit: '0.00', credit: diff.toString(), memo: dto.reason }] : []),
          { accountId: safe.accountId, branchId: b, debit: '0.00', credit: taken.toString(), memo: 'Setoran toko ke bank' },
        ];
        const j = await this.scope.accounting.postDocument(tx, actor.companyId, { date: dto.depositDate, sourceType: 'POS_DEPOSIT', sourceId: id, sourceNo: docNo, description: `Setoran toko ${docNo}`, lines }, actor.userId);
        await tx.posStoreDeposit.create({ data: { id, companyId: actor.companyId, docNo, branchId: b, storeCashAccountId: safe.id, bankCashAccountId: bank.id, depositDate: toDate(dto.depositDate), amountTaken: taken.toString(), amountReceived: received.toString(), difference: diff.toString(), reference: dto.reference, reason: dto.reason, journalId: j?.id ?? null, createdBy: actor.userId } });
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'pos.deposit', entityId: id, after: { docNo, taken: taken.toString(), received: received.toString() } });
        return id;
      })
      .then(async (id) => (await this.deposits(actor, { page: 1, pageSize: 1, id })).data[0]!);
  }

  async deposits(actor: Actor, q: { branchId?: string; page: number; pageSize: number; id?: string }): Promise<Paginated<StoreDepositDto>> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const where: Prisma.PosStoreDepositWhereInput = { companyId: actor.companyId, branchId: { in: branches }, ...(q.id ? { id: q.id } : {}) };
    const total = await this.prisma.posStoreDeposit.count({ where });
    const rows = await this.prisma.posStoreDeposit.findMany({ where, orderBy: [{ depositDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const banks = await this.prisma.cashAccount.findMany({ where: { id: { in: rows.map((r) => r.bankCashAccountId) } }, select: { id: true, code: true, name: true } });
    const branchRefs = await this.scope.org.branchContacts(this.prisma, actor.companyId, rows.map((r) => r.branchId));
    const names = await this.scope.names(this.prisma, actor.companyId, rows.map((r) => r.createdBy));
    return {
      data: rows.map((r) => {
        const b = branchRefs.get(r.branchId);
        return { id: r.id, docNo: r.docNo, branch: { id: r.branchId, code: b?.code ?? '?', name: b?.name ?? '?' }, bank: banks.find((x) => x.id === r.bankCashAccountId) ?? { id: r.bankCashAccountId, code: '?', name: '?' }, depositDate: dateOnly(r.depositDate), amountTaken: r.amountTaken.toFixed(2), amountReceived: r.amountReceived.toFixed(2), difference: r.difference.toFixed(2), reference: r.reference, reason: r.reason, createdBy: names.get(r.createdBy) ?? '?', createdAt: r.createdAt.toISOString() };
      }),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  // ── Provider settlements ──
  private async open(db: Db, companyId: string, providerId: string, from: string, to: string) {
    // Only receipts of closed sessions: their card receivable is journaled (ADR-026 §2).
    const closed = (await db.posDrawerSession.findMany({ where: { companyId, status: { not: 'OPEN' } }, select: { id: true } })).map((s) => s.id);
    const payments = await db.posSalePayment.findMany({ where: { providerId, settlementId: null, sale: { companyId, sessionId: { in: closed }, saleDate: { gte: toDate(from), lte: toDate(to) } } }, select: { id: true, amount: true } });
    const refunds = await db.posReturn.findMany({ where: { companyId, sessionId: { in: closed }, refundMethod: 'ORIGINAL', refundProviderId: providerId, settlementId: null, returnDate: { gte: toDate(from), lte: toDate(to) } }, select: { id: true, refundAmount: true } });
    const gross = Money.sum(payments.map((p) => Money.of(p.amount.toString()))).minus(Money.sum(refunds.map((r) => Money.of(r.refundAmount.toString())))).round();
    return { payments, refunds, gross };
  }

  async preview(actor: Actor, q: { providerId: string; dateFrom: string; dateTo: string }): Promise<SettlementPreviewDto> {
    const p = await this.provider(this.prisma, actor, q.providerId);
    const o = await this.open(this.prisma, actor.companyId, p.id, q.dateFrom, q.dateTo);
    const mdr = mdrAmount(o.gross.toString(), p.mdrPct.toString());
    return { provider: { id: p.id, code: p.code, name: p.name, mdrPct: p.mdrPct.toFixed(4) }, dateFrom: q.dateFrom, dateTo: q.dateTo, payments: o.payments.length, refunds: o.refunds.length, grossAmount: o.gross.toString(), mdrAmount: mdr, expectedNet: o.gross.minus(mdr).round().toString() };
  }

  settle(actor: Actor, dto: SettlementIn): Promise<SettlementDto> {
    return this.prisma
      .tx(async (tx) => {
        const p = await this.provider(tx, actor, dto.providerId);
        await tx.$queryRaw`SELECT id FROM pos.payment_providers WHERE id = ${p.id}::uuid FOR UPDATE`;
        await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, dto.settleDate);
        const bank = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.bankCashAccountId);
        if (bank.kind !== 'BANK' || !bank.isActive) throw new DomainError('POS_BANK_INVALID', 'Pilih rekening bank yang aktif');
        const o = await this.open(tx, actor.companyId, p.id, dto.dateFrom, dto.dateTo);
        if (o.payments.length === 0 && o.refunds.length === 0) throw new DomainError('POS_SETTLEMENT_EMPTY', 'Tidak ada transaksi yang belum dicairkan di rentang ini');
        const r = settlementResult(o.gross.toString(), p.mdrPct.toString(), dto.receivedAmount, dto.reason);
        const id = uuidv7();
        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'EDC', branchId: bank.branchId, date: toDate(dto.settleDate) });
        // POS-R15: the money in the bank + MDR (+ any shortfall, explained) clears the card/QRIS receivable.
        const shortfall = Money.of(r.difference).isNegative() ? Money.zero().minus(r.difference) : Money.zero();
        const extra = Money.of(r.difference).greaterThan(0) ? Money.of(r.difference) : Money.zero();
        const lines = [
          ...(Money.of(dto.receivedAmount).greaterThan(0) ? [{ accountId: bank.accountId, branchId: bank.branchId, debit: Money.of(dto.receivedAmount).round().toString(), credit: '0.00', memo: p.name }] : []),
          { key: 'MDR_FEE' as const, branchId: bank.branchId, debit: Money.of(r.mdr).plus(shortfall).round().toString(), credit: '0.00', memo: shortfall.greaterThan(0) ? `MDR + selisih: ${dto.reason}` : `MDR ${p.mdrPct.toFixed(2)}%` },
          ...(extra.greaterThan(0) ? [{ key: 'OTHER_INCOME' as const, branchId: bank.branchId, debit: '0.00', credit: extra.toString(), memo: dto.reason }] : []),
          { key: 'CARD_RECEIVABLE' as const, branchId: bank.branchId, debit: '0.00', credit: o.gross.toString(), memo: `${p.name} ${dto.dateFrom}–${dto.dateTo}` },
        ].filter((l) => !(Money.of(l.debit).isZero() && Money.of(l.credit).isZero()));
        const j = await this.scope.accounting.postDocument(tx, actor.companyId, { date: dto.settleDate, sourceType: 'POS_SETTLEMENT', sourceId: id, sourceNo: docNo, description: `Pencairan ${p.name} ${docNo}`, lines }, actor.userId);
        await tx.posProviderSettlement.create({ data: { id, companyId: actor.companyId, docNo, providerId: p.id, bankCashAccountId: bank.id, settleDate: toDate(dto.settleDate), dateFrom: toDate(dto.dateFrom), dateTo: toDate(dto.dateTo), grossAmount: o.gross.toString(), mdrAmount: r.mdr, expectedNet: r.expectedNet, receivedAmount: Money.of(dto.receivedAmount).round().toString(), difference: r.difference, reason: dto.reason, journalId: j?.id ?? null, createdBy: actor.userId } });
        await tx.posSalePayment.updateMany({ where: { id: { in: o.payments.map((x) => x.id) } }, data: { settlementId: id } });
        await tx.posReturn.updateMany({ where: { id: { in: o.refunds.map((x) => x.id) } }, data: { settlementId: id } });
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'pos.settlement', entityId: id, after: { docNo, provider: p.code, gross: o.gross.toString(), mdr: r.mdr, received: dto.receivedAmount, difference: r.difference } });
        return id;
      })
      .then(async (id) => (await this.settlements(actor, { page: 1, pageSize: 1, id })).data[0]!);
  }

  async settlements(actor: Actor, q: { providerId?: string; page: number; pageSize: number; id?: string }): Promise<Paginated<SettlementDto>> {
    const where: Prisma.PosProviderSettlementWhereInput = { companyId: actor.companyId, ...(q.providerId ? { providerId: q.providerId } : {}), ...(q.id ? { id: q.id } : {}) };
    const total = await this.prisma.posProviderSettlement.count({ where });
    const rows = await this.prisma.posProviderSettlement.findMany({ where, orderBy: [{ settleDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const provs = await this.prisma.posPaymentProvider.findMany({ where: { id: { in: rows.map((r) => r.providerId) } } });
    const banks = await this.prisma.cashAccount.findMany({ where: { id: { in: rows.map((r) => r.bankCashAccountId) } }, select: { id: true, code: true, name: true } });
    const counts = await this.prisma.posSalePayment.groupBy({ by: ['settlementId'], where: { settlementId: { in: rows.map((r) => r.id) } }, _count: true });
    const rcounts = await this.prisma.posReturn.groupBy({ by: ['settlementId'], where: { settlementId: { in: rows.map((r) => r.id) } }, _count: true });
    return {
      data: rows.map((r) => {
        const p = provs.find((x) => x.id === r.providerId)!;
        return {
          id: r.id,
          docNo: r.docNo,
          provider: { id: p.id, code: p.code, name: p.name, mdrPct: p.mdrPct.toFixed(4) },
          dateFrom: dateOnly(r.dateFrom),
          dateTo: dateOnly(r.dateTo),
          payments: counts.find((c) => c.settlementId === r.id)?._count ?? 0,
          refunds: rcounts.find((c) => c.settlementId === r.id)?._count ?? 0,
          grossAmount: r.grossAmount.toFixed(2),
          mdrAmount: r.mdrAmount.toFixed(2),
          expectedNet: r.expectedNet.toFixed(2),
          bank: banks.find((b) => b.id === r.bankCashAccountId) ?? { id: r.bankCashAccountId, code: '?', name: '?' },
          settleDate: dateOnly(r.settleDate),
          receivedAmount: r.receivedAmount.toFixed(2),
          difference: r.difference.toFixed(2),
          reason: r.reason,
          createdAt: r.createdAt.toISOString(),
        };
      }),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  private async provider(db: Db, actor: Actor, id: string) {
    const p = await db.posPaymentProvider.findFirst({ where: { id, companyId: actor.companyId } });
    if (!p) throw new DomainError('POS_PROVIDER_NOT_FOUND', 'Penyedia tidak ditemukan');
    return p;
  }

  /** Accounts a deposit/settlement may go to. */
  banks(actor: Actor) {
    return this.prisma.cashAccount.findMany({ where: { companyId: actor.companyId, kind: 'BANK', isActive: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
  }

  /** Branch guard for single records. */
  assertBranch(actor: Actor, branchId: string): void {
    if (!canAccessBranch(actor, branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko ini');
  }
}

export type { Tx };
