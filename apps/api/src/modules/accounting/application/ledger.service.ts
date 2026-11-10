import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { assertBalanced, type JournalDraft } from '../domain/posting.js';
import { landingDate, periodOf, type Ym } from '../domain/periods.js';
import { toDate } from './support.js';

export type PostOptions = {
  kind?: 'AUTO' | 'MANUAL';
  /** Event that produced the journal (ACC-R03: at most one journal per event). */
  eventId?: string | null;
  createdBy?: string | null;
  reversalOfId?: string | null;
};
export type PostedJournal = { id: string; entryNo: string; entryDate: string; redirectedFrom: string | null };

/**
 * The single writer of the general ledger (ADR-017). Resolves posting keys to accounts, moves a
 * journal out of a closed period (ADR-018), numbers it (JU) and inserts it. The DB trigger checks
 * the balance again at commit.
 */
@Injectable()
export class LedgerService {
  constructor(private readonly numbering: NumberingFacade) {}

  async ensurePeriod(tx: Tx, companyId: string, p: Ym): Promise<{ id: string; status: string }> {
    const found = await tx.fiscalPeriod.findUnique({ where: { companyId_year_month: { companyId, year: p.year, month: p.month } }, select: { id: true, status: true } });
    if (found) return found;
    await tx.$executeRaw`
      INSERT INTO accounting.fiscal_periods (id, company_id, year, month, status)
      VALUES (${uuidv7()}::uuid, ${companyId}::uuid, ${p.year}, ${p.month}, 'OPEN')
      ON CONFLICT (company_id, year, month) DO NOTHING`;
    return tx.fiscalPeriod.findUniqueOrThrow({ where: { companyId_year_month: { companyId, year: p.year, month: p.month } }, select: { id: true, status: true } });
  }

  /** Read-only view of a period (not created): status OPEN when it has never been used. */
  async ensurePeriodRead(db: Tx | PrismaService, companyId: string, p: Ym): Promise<{ id: string; year: number; month: number; status: 'OPEN' | 'CLOSED' }> {
    const found = await db.fiscalPeriod.findUnique({ where: { companyId_year_month: { companyId, year: p.year, month: p.month } } });
    return { id: found?.id ?? '', year: p.year, month: p.month, status: (found?.status ?? 'OPEN') as 'OPEN' | 'CLOSED' };
  }

  async alreadyPosted(tx: Tx, eventId: string): Promise<boolean> {
    return (await tx.journalEntry.count({ where: { sourceEventId: eventId } })) > 0;
  }

  async post(tx: Tx, companyId: string, draft: JournalDraft, opts: PostOptions = {}): Promise<PostedJournal | null> {
    if (opts.eventId && (await this.alreadyPosted(tx, opts.eventId))) return null;
    const total = assertBalanced(draft.lines);

    // Resolve posting keys and check every account is an active leaf (ACC-R06).
    const keys = [...new Set(draft.lines.map((l) => l.key).filter((k): k is NonNullable<typeof k> => !!k))];
    const maps = keys.length ? await tx.accountMapping.findMany({ where: { companyId, key: { in: keys } } }) : [];
    const byKey = new Map(maps.map((m) => [m.key, m.accountId]));
    const missing = keys.filter((k) => !byKey.has(k));
    if (missing.length) throw new DomainError('ACC_MAPPING_MISSING', `Pemetaan akun belum diisi: ${missing.join(', ')}`);
    const lines = draft.lines.map((l) => ({ ...l, accountId: l.accountId ?? byKey.get(l.key!)! }));
    const accIds = [...new Set(lines.map((l) => l.accountId))];
    const accounts = await tx.account.findMany({ where: { companyId, id: { in: accIds } }, select: { id: true, code: true, isPostable: true, isActive: true } });
    const bad = accIds.filter((id) => {
      const a = accounts.find((x) => x.id === id);
      return !a || !a.isPostable || !a.isActive;
    });
    if (bad.length) throw new DomainError('ACC_ACCOUNT_NOT_POSTABLE', `Akun tidak bisa menerima jurnal: ${bad.map((id) => accounts.find((a) => a.id === id)?.code ?? id).join(', ')}`);

    // ADR-018: a journal for a closed period lands on the first day of the next open one.
    const closed = new Set(
      (await tx.fiscalPeriod.findMany({ where: { companyId, status: 'CLOSED' }, select: { year: true, month: true } })).map((p) => `${p.year}-${p.month}`),
    );
    const landing = landingDate(draft.date, (p) => closed.has(`${p.year}-${p.month}`));
    const period = await this.ensurePeriod(tx, companyId, periodOf(landing.date));

    const id = uuidv7();
    const entryDate = toDate(landing.date);
    const entryNo = await this.numbering.next(tx, { companyId, docType: 'JU', branchId: null, date: entryDate });
    await tx.journalEntry.create({
      data: {
        id,
        companyId,
        entryNo,
        entryDate,
        periodId: period.id,
        kind: opts.kind ?? 'AUTO',
        sourceType: draft.sourceType,
        sourceId: draft.sourceId,
        sourceNo: draft.sourceNo,
        sourceEventId: opts.eventId ?? null,
        description: draft.description.slice(0, 300),
        total: total.toString(),
        reversalOfId: opts.reversalOfId ?? null,
        redirectedFrom: landing.redirectedFrom,
        createdBy: opts.createdBy || null,
        lines: {
          create: lines.map((l, i) => ({
            id: uuidv7(),
            companyId,
            entryDate,
            lineNo: i + 1,
            accountId: l.accountId,
            branchId: l.branchId,
            partnerId: l.partnerId ?? null,
            debit: l.debit,
            credit: l.credit,
            memo: l.memo ? l.memo.slice(0, 200) : null,
          })),
        },
      },
    });
    return { id, entryNo, entryDate: landing.date, redirectedFrom: landing.redirectedFrom };
  }
}
