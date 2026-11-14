import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7, clock } from '@vantor/domain-kit';
import type { AccountingListQuery, CashAccountDto, CashAccountInput, CashBookDto, CashVoucherDto, CashVoucherInput, Paginated } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { AccountingFacade } from '../public/accounting.facade.js';
import { cashVoucherJournal } from '../domain/posting.js';
import { LedgerService } from './ledger.service.js';
import { AccountingScope, type Db, dateOnly, refOf, toDate } from './support.js';

const PARENT_CODE = { CASH: '1-1100', BANK: '1-1200' } as const;

/** Cash & bank accounts, vouchers (Q5 B) and the cash book (spec C7). */
@Injectable()
export class CashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly periods: AccountingFacade,
    private readonly ledger: LedgerService,
    private readonly scope: AccountingScope,
  ) {}

  // ── Accounts ──
  async accounts(actor: Actor, db: Db = this.prisma): Promise<CashAccountDto[]> {
    const rows = await db.cashAccount.findMany({ where: { companyId: actor.companyId }, orderBy: [{ kind: 'desc' }, { code: 'asc' }] });
    const accs = await db.account.findMany({ where: { id: { in: rows.map((r) => r.accountId) } } });
    const branches = await this.scope.branches(db, actor.companyId, rows.map((r) => r.branchId));
    const bal = await db.$queryRaw<{ account_id: string; v: string }[]>`
      SELECT account_id, SUM(debit - credit)::text AS v FROM accounting.journal_lines
      WHERE company_id = ${actor.companyId}::uuid AND account_id = ANY(${rows.map((r) => r.accountId)}::uuid[]) GROUP BY account_id`;
    return rows.map((r) => {
      const b = branches.get(r.branchId);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        kind: r.kind as CashAccountDto['kind'],
        branch: b ? { id: b.id, code: b.code, name: b.name } : { id: r.branchId, code: '?', name: '?' },
        bankName: r.bankName,
        accountNo: r.accountNo,
        isActive: r.isActive,
        account: refOf(accs.find((a) => a.id === r.accountId), r.accountId),
        balance: Money.of(bal.find((x) => x.account_id === r.accountId)?.v ?? '0').toString(),
      };
    });
  }

  /** A new cash/bank account gets its own leaf GL account under Kas (1-1100) or Bank (1-1200). */
  createAccount(actor: Actor, dto: CashAccountInput & { kind: 'CASH' | 'BANK'; isActive: boolean }): Promise<CashAccountDto> {
    return this.prisma.tx(async (tx) => {
      if (!(await this.scope.org.allBelong(tx, actor.companyId, [dto.branchId]))) throw new DomainError('ACC_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      if (await tx.cashAccount.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: dto.code } } })) throw new DomainError('ACC_DUPLICATE_CASH_ACCOUNT', `Kode ${dto.code} sudah dipakai`);
      const parent = await tx.account.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: PARENT_CODE[dto.kind] } } });
      if (!parent) throw new DomainError('ACC_ACCOUNT_NOT_FOUND', `Akun induk ${PARENT_CODE[dto.kind]} tidak ada`);
      const siblings = await tx.account.findMany({ where: { companyId: actor.companyId, code: { startsWith: `${parent.code}.` } }, select: { code: true } });
      const next = Math.max(0, ...siblings.map((s) => Number(s.code.split('.')[1]) || 0)) + 1;
      const accountId = uuidv7();
      await tx.account.create({ data: { id: accountId, companyId: actor.companyId, code: `${parent.code}.${String(next).padStart(2, '0')}`, name: dto.name, type: 'ASSET', reportGroup: 'CURRENT_ASSET', parentId: parent.id, isPostable: true } });
      const id = uuidv7();
      await tx.cashAccount.create({ data: { id, companyId: actor.companyId, code: dto.code, name: dto.name, kind: dto.kind, accountId, branchId: dto.branchId, bankName: dto.bankName ?? null, accountNo: dto.accountNo ?? null, isActive: dto.isActive } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'accounting.cash_account', entityId: id, after: { code: dto.code, name: dto.name } });
      return (await this.accounts(actor, tx)).find((a) => a.id === id)!;
    });
  }

  updateAccount(actor: Actor, id: string, dto: CashAccountInput & { isActive: boolean }): Promise<CashAccountDto> {
    return this.prisma.tx(async (tx) => {
      const r = await tx.cashAccount.findFirst({ where: { id, companyId: actor.companyId } });
      if (!r) throw new DomainError('ACC_CASH_ACCOUNT_NOT_FOUND', 'Rekening tidak ditemukan');
      if (!(await this.scope.org.allBelong(tx, actor.companyId, [dto.branchId]))) throw new DomainError('ACC_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      await tx.cashAccount.update({ where: { id }, data: { name: dto.name, branchId: dto.branchId, bankName: dto.bankName ?? null, accountNo: dto.accountNo ?? null, isActive: dto.isActive } });
      await tx.account.update({ where: { id: r.accountId }, data: { name: dto.name } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'accounting.cash_account', entityId: id, after: { name: dto.name, isActive: dto.isActive } });
      return (await this.accounts(actor, tx)).find((a) => a.id === id)!;
    });
  }

  // ── Vouchers ──
  createVoucher(actor: Actor, dto: CashVoucherInput & { kind: 'OUT' | 'IN' | 'TRANSFER'; lines: { accountId: string; branchId: string; amount: string; memo: string | null }[] }): Promise<CashVoucherDto> {
    return this.prisma.tx(async (tx) => {
      const cash = await this.activeCash(tx, actor, dto.cashAccountId);
      this.scope.assertBranch(actor, cash.branchId, `rekening ${cash.code}`);
      const to = dto.kind === 'TRANSFER' ? await this.activeCash(tx, actor, dto.toCashAccountId!) : null;
      await this.periods.assertPeriodOpen(tx, actor.companyId, dto.voucherDate);
      const lines = dto.kind === 'TRANSFER' ? [] : dto.lines;
      if (lines.length) {
        const accs = await tx.account.findMany({ where: { companyId: actor.companyId, id: { in: lines.map((l) => l.accountId) } } });
        const bad = lines.find((l) => {
          const a = accs.find((x) => x.id === l.accountId);
          return !a || !a.isPostable || !a.isActive;
        });
        if (bad) throw new DomainError('ACC_ACCOUNT_NOT_POSTABLE', 'Pilih akun rinci (bukan akun induk) yang aktif');
        if (!(await this.scope.org.allBelong(tx, actor.companyId, lines.map((l) => l.branchId)))) throw new DomainError('ACC_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      }
      const amount = dto.kind === 'TRANSFER' ? Money.of(dto.amount!).round() : Money.sum(lines.map((l) => Money.of(l.amount))).round();
      const id = uuidv7();
      const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'CB', branchId: cash.branchId, date: toDate(dto.voucherDate) });
      await tx.cashVoucher.create({
        data: {
          id,
          companyId: actor.companyId,
          docNo,
          kind: dto.kind,
          cashAccountId: cash.id,
          toCashAccountId: to?.id ?? null,
          voucherDate: toDate(dto.voucherDate),
          amount: amount.toString(),
          partyName: dto.partyName ?? null,
          reference: dto.reference ?? null,
          description: dto.description,
          status: 'PENDING_APPROVAL',
          createdBy: actor.userId,
          lines: { create: lines.map((l, i) => ({ id: uuidv7(), lineNo: i + 1, accountId: l.accountId, branchId: l.branchId, amount: Money.of(l.amount).round().toString(), memo: l.memo })) },
        },
      });
      const label = { OUT: 'Kas keluar', IN: 'Kas masuk', TRANSFER: 'Transfer' }[dto.kind];
      const r = await this.approvals.submit(tx, actor, {
        docType: 'CB',
        docId: id,
        docNo,
        amount: amount.toString(),
        branchId: cash.branchId,
        summary: { title: `${label} — ${dto.description}`, lines: [{ label: 'Rekening', value: to ? `${cash.code} → ${to.code}` : cash.name }] },
      });
      if (r.status === 'AUTO_APPROVED') await this.postVoucher(tx, actor, id);
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'accounting.cash_voucher', entityId: id, after: { docNo, kind: dto.kind, amount: amount.toString() } });
      return this.loadVoucher(tx, actor, id);
    });
  }

  private async activeCash(db: Db, actor: Actor, id: string) {
    const c = await db.cashAccount.findFirst({ where: { id, companyId: actor.companyId, isActive: true } });
    if (!c) throw new DomainError('ACC_CASH_ACCOUNT_NOT_FOUND', 'Rekening tidak ditemukan atau tidak aktif');
    return c;
  }

  async postVoucher(tx: Tx, actor: Actor, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM accounting.cash_vouchers WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return;
    const v = await tx.cashVoucher.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (v.status !== 'PENDING_APPROVAL') return;
    const cash = await tx.cashAccount.findUniqueOrThrow({ where: { id: v.cashAccountId } });
    const to = v.toCashAccountId ? await tx.cashAccount.findUniqueOrThrow({ where: { id: v.toCashAccountId } }) : null;
    const j = await this.ledger.post(
      tx,
      v.companyId,
      cashVoucherJournal({
        voucherId: v.id,
        docNo: v.docNo,
        kind: v.kind as 'OUT' | 'IN' | 'TRANSFER',
        date: dateOnly(v.voucherDate),
        description: v.description,
        cashAccountId: cash.accountId,
        cashBranchId: cash.branchId,
        toCashAccountId: to?.accountId ?? null,
        toCashBranchId: to?.branchId ?? null,
        amount: v.amount.toFixed(2),
        lines: v.lines.map((l) => ({ accountId: l.accountId, branchId: l.branchId, amount: l.amount.toFixed(2), memo: l.memo })),
      }),
      { createdBy: v.createdBy },
    );
    await tx.cashVoucher.update({ where: { id }, data: { status: 'POSTED', journalId: j?.id ?? null, decidedAt: clock.now() } });
    await this.audit.record(tx, actor, { action: 'POST', entity: 'accounting.cash_voucher', entityId: id, after: { docNo: v.docNo, journal: j?.entryNo } });
  }

  async rejectVoucher(tx: Tx, actor: Actor, id: string): Promise<void> {
    const n = await tx.cashVoucher.updateMany({ where: { id, status: 'PENDING_APPROVAL' }, data: { status: 'REJECTED', decidedAt: clock.now() } });
    if (n.count) await this.audit.record(tx, actor, { action: 'REJECT', entity: 'accounting.cash_voucher', entityId: id });
  }

  async vouchers(actor: Actor, q: AccountingListQuery): Promise<Paginated<CashVoucherDto>> {
    const where: Prisma.CashVoucherWhereInput = {
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.cashAccountId ? { OR: [{ cashAccountId: q.cashAccountId }, { toCashAccountId: q.cashAccountId }] } : {}),
      ...(q.q ? { AND: [{ OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { description: { contains: q.q, mode: 'insensitive' } }, { partyName: { contains: q.q, mode: 'insensitive' } }] }] } : {}),
      ...(q.from || q.to ? { voucherDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
    };
    const total = await this.prisma.cashVoucher.count({ where });
    const rows = await this.prisma.cashVoucher.findMany({ where, orderBy: [{ voucherDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    const ctx = await this.voucherContext(this.prisma, actor, rows);
    return { data: rows.map((r) => this.voucherDto(r, ctx)), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  getVoucher(actor: Actor, id: string): Promise<CashVoucherDto> {
    return this.loadVoucher(this.prisma, actor, id);
  }

  private async loadVoucher(db: Db, actor: Actor, id: string): Promise<CashVoucherDto> {
    const r = await db.cashVoucher.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('ACC_VOUCHER_NOT_FOUND', 'Bukti kas/bank tidak ditemukan');
    return this.voucherDto(r, await this.voucherContext(db, actor, [r]));
  }

  private async voucherContext(db: Db, actor: Actor, rows: Prisma.CashVoucherGetPayload<{ include: { lines: true } }>[]) {
    const cashIds = [...new Set(rows.flatMap((r) => [r.cashAccountId, r.toCashAccountId].filter((x): x is string => !!x)))];
    const cash = new Map((await db.cashAccount.findMany({ where: { id: { in: cashIds } } })).map((c) => [c.id, c]));
    const accs = new Map((await db.account.findMany({ where: { id: { in: rows.flatMap((r) => r.lines.map((l) => l.accountId)) } } })).map((a) => [a.id, a]));
    const branches = await this.scope.branches(db, actor.companyId, rows.flatMap((r) => r.lines.map((l) => l.branchId)));
    const names = await this.scope.users.names(db, actor.companyId, rows.map((r) => r.createdBy));
    return { cash, accs, branches, names };
  }

  private voucherDto(r: Prisma.CashVoucherGetPayload<{ include: { lines: true } }>, ctx: Awaited<ReturnType<CashService['voucherContext']>>): CashVoucherDto {
    const c = (id: string) => {
      const x = ctx.cash.get(id);
      return { id, code: x?.code ?? '?', name: x?.name ?? '?' };
    };
    return {
      id: r.id,
      docNo: r.docNo,
      kind: r.kind as CashVoucherDto['kind'],
      cashAccount: c(r.cashAccountId),
      toCashAccount: r.toCashAccountId ? c(r.toCashAccountId) : null,
      voucherDate: dateOnly(r.voucherDate),
      amount: r.amount.toFixed(2),
      partyName: r.partyName,
      reference: r.reference,
      description: r.description,
      status: r.status as CashVoucherDto['status'],
      journalId: r.journalId,
      createdBy: ctx.names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      lines: r.lines.map((l) => ({
        lineNo: l.lineNo,
        account: refOf(ctx.accs.get(l.accountId), l.accountId),
        branch: { id: l.branchId, code: ctx.branches.get(l.branchId)?.code ?? '?' },
        amount: l.amount.toFixed(2),
        memo: l.memo,
      })),
    };
  }

  // ── Cash book ──
  async cashBook(actor: Actor, q: { cashAccountId: string; from: string; to: string }): Promise<CashBookDto> {
    const account = (await this.accounts(actor)).find((a) => a.id === q.cashAccountId);
    if (!account) throw new DomainError('ACC_CASH_ACCOUNT_NOT_FOUND', 'Rekening tidak ditemukan');
    const accId = account.account.id;
    const open = await this.prisma.$queryRaw<{ v: string | null }[]>`
      SELECT SUM(debit - credit)::text AS v FROM accounting.journal_lines WHERE company_id = ${actor.companyId}::uuid AND account_id = ${accId}::uuid AND entry_date < ${toDate(q.from)}`;
    const rows = await this.prisma.$queryRaw<{ entry_id: string; entry_no: string; entry_date: Date; source_type: string; source_no: string | null; description: string; d: string; c: string }[]>`
      SELECT e.id AS entry_id, e.entry_no, e.entry_date, e.source_type, e.source_no, e.description, SUM(l.debit)::text AS d, SUM(l.credit)::text AS c
      FROM accounting.journal_lines l JOIN accounting.journal_entries e ON e.id = l.entry_id
      WHERE l.company_id = ${actor.companyId}::uuid AND l.account_id = ${accId}::uuid AND l.entry_date BETWEEN ${toDate(q.from)} AND ${toDate(q.to)}
      GROUP BY e.id ORDER BY e.entry_date, e.entry_no`;
    let bal = Money.of(open[0]?.v ?? '0');
    const opening = bal;
    let tin = Money.zero();
    let tout = Money.zero();
    return {
      account,
      from: q.from,
      to: q.to,
      opening: opening.toString(),
      rows: rows.map((r) => {
        tin = tin.plus(r.d);
        tout = tout.plus(r.c);
        bal = bal.plus(r.d).minus(r.c);
        return { date: dateOnly(r.entry_date), entryId: r.entry_id, entryNo: r.entry_no, sourceType: r.source_type, sourceNo: r.source_no, description: r.description, in: Money.of(r.d).toString(), out: Money.of(r.c).toString(), balance: bal.toString() };
      }),
      totalIn: tin.toString(),
      totalOut: tout.toString(),
      closing: bal.toString(),
    };
  }
}
