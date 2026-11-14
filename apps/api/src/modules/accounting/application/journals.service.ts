import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7, clock } from '@vantor/domain-kit';
import type { AccountingListQuery, JournalDto, JournalListQuery, JournalSummaryDto, ManualJournalDto, ManualJournalInput, Paginated } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import { AccountingFacade } from '../public/accounting.facade.js';
import { assertBalanced, reversalLines } from '../domain/posting.js';
import { LedgerService } from './ledger.service.js';
import { AccountingScope, type Db, dateOnly, refOf, toDate } from './support.js';

type EntryRow = Prisma.JournalEntryGetPayload<{ include: { lines: true } }>;
type ManualLine = { accountId: string; branchId: string | null; debit: string; credit: string; memo: string | null };

/** Journal views, manual journals with approval (ACC-R07) and reversals (spec C8). */
@Injectable()
export class JournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly periods: AccountingFacade,
    private readonly ledger: LedgerService,
    private readonly scope: AccountingScope,
  ) {}

  async list(actor: Actor, q: JournalListQuery): Promise<Paginated<JournalSummaryDto>> {
    const where: Prisma.JournalEntryWhereInput = {
      companyId: actor.companyId,
      ...(q.sourceType ? { sourceType: q.sourceType } : {}),
      ...(q.redirected ? { redirectedFrom: { not: null } } : {}),
      ...(q.q ? { OR: [{ entryNo: { contains: q.q, mode: 'insensitive' } }, { sourceNo: { contains: q.q, mode: 'insensitive' } }, { description: { contains: q.q, mode: 'insensitive' } }] } : {}),
      ...(q.from || q.to ? { entryDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
      ...(q.accountId || q.branchId ? { lines: { some: { ...(q.accountId ? { accountId: q.accountId } : {}), ...(q.branchId ? { branchId: q.branchId } : {}) } } } : {}),
    };
    const total = await this.prisma.journalEntry.count({ where });
    const rows = await this.prisma.journalEntry.findMany({ where, orderBy: [{ entryDate: 'desc' }, { entryNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    return { data: rows.map((r) => this.header(r)), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async get(actor: Actor, id: string): Promise<JournalDto> {
    const r = await this.prisma.journalEntry.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('ACC_JOURNAL_NOT_FOUND', 'Jurnal tidak ditemukan');
    return this.full(this.prisma, actor, r);
  }

  private header(r: Prisma.JournalEntryGetPayload<object>): JournalSummaryDto {
    return {
      id: r.id,
      entryNo: r.entryNo,
      entryDate: dateOnly(r.entryDate),
      kind: r.kind as 'AUTO' | 'MANUAL',
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      sourceNo: r.sourceNo,
      description: r.description,
      total: r.total.toFixed(2),
      status: r.status as 'POSTED' | 'REVERSED',
      reversalOfId: r.reversalOfId,
      redirectedFrom: r.redirectedFrom,
      createdAt: r.createdAt.toISOString(),
    };
  }

  private async full(db: Db, actor: Actor, r: EntryRow): Promise<JournalDto> {
    const accs = new Map((await db.account.findMany({ where: { id: { in: r.lines.map((l) => l.accountId) } } })).map((a) => [a.id, a]));
    const branches = await this.scope.branches(db, actor.companyId, r.lines.map((l) => l.branchId));
    const partners = await this.scope.suppliers(db, actor.companyId, r.lines.map((l) => l.partnerId).filter((x): x is string => !!x));
    return {
      ...this.header(r),
      lines: r.lines.map((l) => ({
        lineNo: l.lineNo,
        account: refOf(accs.get(l.accountId), l.accountId),
        branch: l.branchId ? { id: l.branchId, code: branches.get(l.branchId)?.code ?? '?' } : null,
        partner: l.partnerId ? refOf(partners.get(l.partnerId), l.partnerId) : null,
        debit: l.debit.toFixed(2),
        credit: l.credit.toFixed(2),
        memo: l.memo,
      })),
    };
  }

  // ── Manual journals ──
  create(actor: Actor, dto: ManualJournalInput & { lines: ManualLine[] }): Promise<ManualJournalDto> {
    return this.prisma.tx(async (tx) => this.createIn(tx, actor, dto, null));
  }

  /** Reversal of a posted manual journal: same accounts, sides swapped, through the same approval. */
  reverse(actor: Actor, entryId: string, dto: { entryDate: string; description: string | null }): Promise<ManualJournalDto> {
    return this.prisma.tx(async (tx) => {
      const e = await tx.journalEntry.findFirst({ where: { id: entryId, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
      if (!e) throw new DomainError('ACC_JOURNAL_NOT_FOUND', 'Jurnal tidak ditemukan');
      if (e.kind !== 'MANUAL') throw new DomainError('ACC_AUTO_JOURNAL_LOCKED', 'Jurnal otomatis dikoreksi lewat dokumen sumbernya atau jurnal manual baru (ACC-R02)');
      if (e.status === 'REVERSED') throw new DomainError('ACC_JOURNAL_STATE_CONFLICT', 'Jurnal ini sudah dibalik');
      const pending = await tx.manualJournal.count({ where: { reversalOfId: e.id, status: 'PENDING_APPROVAL' } });
      if (pending) throw new DomainError('ACC_JOURNAL_STATE_CONFLICT', 'Pembalikan jurnal ini sudah menunggu approval');
      const lines = reversalLines(e.lines.map((l) => ({ accountId: l.accountId, branchId: l.branchId, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2), memo: l.memo })));
      return this.createIn(tx, actor, { entryDate: dto.entryDate, description: dto.description ?? `Pembalik ${e.entryNo}: ${e.description}`.slice(0, 300), lines }, e.id);
    });
  }

  private async createIn(tx: Tx, actor: Actor, dto: { entryDate: string; description: string; lines: ManualLine[] }, reversalOfId: string | null): Promise<ManualJournalDto> {
    await this.periods.assertPeriodOpen(tx, actor.companyId, dto.entryDate);
    const total = assertBalanced(dto.lines.map((l) => ({ accountId: l.accountId, branchId: l.branchId, debit: Money.of(l.debit).round().toString(), credit: Money.of(l.credit).round().toString() })));
    const accs = await tx.account.findMany({ where: { companyId: actor.companyId, id: { in: dto.lines.map((l) => l.accountId) } } });
    if (dto.lines.some((l) => !accs.find((a) => a.id === l.accountId && a.isPostable && a.isActive))) throw new DomainError('ACC_ACCOUNT_NOT_POSTABLE', 'Pilih akun rinci (bukan akun induk) yang aktif');
    const branchIds = dto.lines.map((l) => l.branchId).filter((x): x is string => !!x);
    if (!(await this.scope.org.allBelong(tx, actor.companyId, branchIds))) throw new DomainError('ACC_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
    const id = uuidv7();
    const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'JV', branchId: null, date: toDate(dto.entryDate) });
    await tx.manualJournal.create({
      data: {
        id,
        companyId: actor.companyId,
        docNo,
        entryDate: toDate(dto.entryDate),
        description: dto.description,
        status: 'PENDING_APPROVAL',
        total: total.toString(),
        reversalOfId,
        createdBy: actor.userId,
        lines: { create: dto.lines.map((l, i) => ({ id: uuidv7(), lineNo: i + 1, accountId: l.accountId, branchId: l.branchId, debit: Money.of(l.debit).round().toString(), credit: Money.of(l.credit).round().toString(), memo: l.memo })) },
      },
    });
    const r = await this.approvals.submit(tx, actor, { docType: 'JV', docId: id, docNo, amount: total.toString(), branchId: null, summary: { title: dto.description, lines: [{ label: 'Total', value: total.toString() }] } });
    if (r.status === 'AUTO_APPROVED') await this.post(tx, actor, id);
    await this.audit.record(tx, actor, { action: 'CREATE', entity: 'accounting.manual_journal', entityId: id, after: { docNo, total: total.toString(), reversalOfId } });
    return this.loadManual(tx, actor, id);
  }

  async post(tx: Tx, actor: Actor, id: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM accounting.manual_journals WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) return;
    const m = await tx.manualJournal.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (m.status !== 'PENDING_APPROVAL') return;
    const j = await this.ledger.post(
      tx,
      m.companyId,
      {
        date: dateOnly(m.entryDate),
        sourceType: 'MANUAL',
        sourceId: m.id,
        sourceNo: m.docNo,
        description: `${m.docNo} — ${m.description}`,
        lines: m.lines.map((l) => ({ accountId: l.accountId, branchId: l.branchId, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2), memo: l.memo })),
      },
      { kind: 'MANUAL', createdBy: m.createdBy, reversalOfId: m.reversalOfId },
    );
    if (m.reversalOfId) await tx.journalEntry.update({ where: { id: m.reversalOfId }, data: { status: 'REVERSED' } });
    await tx.manualJournal.update({ where: { id }, data: { status: 'POSTED', journalId: j?.id ?? null, decidedAt: clock.now() } });
    await this.audit.record(tx, actor, { action: 'POST', entity: 'accounting.manual_journal', entityId: id, after: { docNo: m.docNo, journal: j?.entryNo } });
  }

  async reject(tx: Tx, actor: Actor, id: string): Promise<void> {
    const n = await tx.manualJournal.updateMany({ where: { id, status: 'PENDING_APPROVAL' }, data: { status: 'REJECTED', decidedAt: clock.now() } });
    if (n.count) await this.audit.record(tx, actor, { action: 'REJECT', entity: 'accounting.manual_journal', entityId: id });
  }

  async manualList(actor: Actor, q: AccountingListQuery): Promise<Paginated<ManualJournalDto>> {
    const where: Prisma.ManualJournalWhereInput = {
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { description: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const total = await this.prisma.manualJournal.count({ where });
    const rows = await this.prisma.manualJournal.findMany({ where, orderBy: [{ entryDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    const out: ManualJournalDto[] = [];
    for (const r of rows) out.push(await this.manualDto(this.prisma, actor, r));
    return { data: out, meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  getManual(actor: Actor, id: string): Promise<ManualJournalDto> {
    return this.loadManual(this.prisma, actor, id);
  }

  private async loadManual(db: Db, actor: Actor, id: string): Promise<ManualJournalDto> {
    const r = await db.manualJournal.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('ACC_MANUAL_JOURNAL_NOT_FOUND', 'Jurnal manual tidak ditemukan');
    return this.manualDto(db, actor, r);
  }

  private async manualDto(db: Db, actor: Actor, r: Prisma.ManualJournalGetPayload<{ include: { lines: true } }>): Promise<ManualJournalDto> {
    const accs = new Map((await db.account.findMany({ where: { id: { in: r.lines.map((l) => l.accountId) } } })).map((a) => [a.id, a]));
    const branches = await this.scope.branches(db, actor.companyId, r.lines.map((l) => l.branchId));
    const names = await this.scope.users.names(db, actor.companyId, [r.createdBy]);
    const rev = r.reversalOfId ? await db.journalEntry.findUnique({ where: { id: r.reversalOfId }, select: { id: true, entryNo: true } }) : null;
    return {
      id: r.id,
      docNo: r.docNo,
      entryDate: dateOnly(r.entryDate),
      description: r.description,
      status: r.status as ManualJournalDto['status'],
      total: r.total.toFixed(2),
      reversalOf: rev,
      journalId: r.journalId,
      createdBy: names.get(r.createdBy) ?? '?',
      createdAt: r.createdAt.toISOString(),
      lines: r.lines.map((l) => ({ lineNo: l.lineNo, account: refOf(accs.get(l.accountId), l.accountId), branch: l.branchId ? { id: l.branchId, code: branches.get(l.branchId)?.code ?? '?' } : null, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2), memo: l.memo })),
    };
  }
}
