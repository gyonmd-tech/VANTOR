import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { periodLabel, periodOf } from '../domain/periods.js';
import type { JournalDraft } from '../domain/posting.js';
import { LedgerService, type PostedJournal } from '../application/ledger.service.js';

type Db = Tx | PrismaService;
export type { JournalDraft } from '../domain/posting.js';
export type CashAccountRef = { id: string; code: string; name: string; kind: string; accountId: string; branchId: string; isActive: boolean; ownerUserId: string | null; ownerEmployeeId: string | null };

/**
 * What other modules may ask Accounting: is a period open (ADR-018), post a document's journal
 * (ADR-020: customer receipts, salesman deposits), and the cash accounts money goes to.
 */
@Injectable()
export class AccountingFacade {
  constructor(private readonly ledger: LedgerService) {}

  async assertPeriodOpen(db: Db, companyId: string, date: string): Promise<void> {
    const p = periodOf(date);
    const row = await db.fiscalPeriod.findUnique({ where: { companyId_year_month: { companyId, year: p.year, month: p.month } }, select: { status: true } });
    if (row?.status === 'CLOSED') {
      throw new DomainError('ACC_PERIOD_CLOSED', `Periode ${periodLabel(p)} sudah ditutup. Pakai tanggal di periode yang masih terbuka.`);
    }
  }

  /** Post a balanced journal for a document (keys resolve through the account mappings). */
  postDocument(tx: Tx, companyId: string, draft: JournalDraft, createdBy: string | null): Promise<PostedJournal | null> {
    return this.ledger.post(tx, companyId, draft, { createdBy });
  }

  async cashAccount(db: Db, companyId: string, id: string): Promise<CashAccountRef> {
    const c = await db.cashAccount.findFirst({ where: { id, companyId } });
    if (!c) throw new DomainError('ACC_CASH_ACCOUNT_NOT_FOUND', 'Rekening tidak ditemukan');
    return c;
  }

  /** Active office cash & bank accounts (M6: where a trip advance comes from / a deposit goes to). */
  async officeCashAccounts(db: Db, companyId: string): Promise<{ id: string; code: string; name: string; kind: string }[]> {
    return db.cashAccount.findMany({ where: { companyId, isActive: true, kind: { in: ['CASH', 'BANK'] } }, select: { id: true, code: true, name: true, kind: true }, orderBy: { code: 'asc' } });
  }

  /** M7 (ADR-026): the store's cash account (KAS-<toko>) — the safe drawers are emptied into. */
  async storeSafeAccount(db: Db, companyId: string, branchId: string): Promise<CashAccountRef> {
    const c = await db.cashAccount.findFirst({ where: { companyId, branchId, kind: 'CASH', isActive: true }, orderBy: { code: 'asc' } });
    if (!c) throw new DomainError('ACC_CASH_ACCOUNT_NOT_FOUND', 'Toko ini belum punya rekening kas (brankas toko) — buat di Keuangan › Kas & bank');
    return c;
  }

  /** The system account for received giros not cleared yet (1-1250). */
  async giroAccount(db: Db, companyId: string): Promise<CashAccountRef> {
    const c = await db.cashAccount.findFirst({ where: { companyId, kind: 'GIRO' } });
    if (!c) throw new DomainError('ACC_CASH_ACCOUNT_NOT_FOUND', 'Rekening Giro Diterima belum ada (jalankan seed)');
    return c;
  }

  /** A salesman's own cash account (1-1160.nn), created the first time money is collected. */
  async salesmanAccount(tx: Tx, companyId: string, user: { id: string; name: string }, branchId: string): Promise<CashAccountRef> {
    const found = await tx.cashAccount.findFirst({ where: { companyId, kind: 'SALESMAN', ownerUserId: user.id } });
    if (found) return found;
    const parent = await tx.account.findUnique({ where: { companyId_code: { companyId, code: '1-1160' } } });
    if (!parent) throw new DomainError('ACC_ACCOUNT_NOT_FOUND', 'Akun induk Kas Salesman (1-1160) belum ada');
    const siblings = await tx.account.findMany({ where: { companyId, code: { startsWith: '1-1160.' } }, select: { code: true } });
    const n = Math.max(0, ...siblings.map((s) => Number(s.code.split('.')[1]) || 0)) + 1;
    const accountId = uuidv7();
    await tx.account.create({ data: { id: accountId, companyId, code: `1-1160.${String(n).padStart(2, '0')}`, name: `Kas Salesman ${user.name}`, type: 'ASSET', reportGroup: 'CURRENT_ASSET', parentId: parent.id, isPostable: true } });
    const id = uuidv7();
    await tx.cashAccount.create({ data: { id, companyId, code: `SLS-${String(n).padStart(2, '0')}`, name: `Kas ${user.name}`, kind: 'SALESMAN', ownerUserId: user.id, accountId, branchId } });
    return tx.cashAccount.findUniqueOrThrow({ where: { id } });
  }

  /** ADR-024: a driver's own cash account (1-1170.nn "Kas Sopir — nama"), created on his first trip. */
  async driverAccount(tx: Tx, companyId: string, employee: { id: string; name: string }, branchId: string): Promise<CashAccountRef> {
    const found = await tx.cashAccount.findFirst({ where: { companyId, kind: 'DRIVER', ownerEmployeeId: employee.id } });
    if (found) return found;
    const parent = await tx.account.findUnique({ where: { companyId_code: { companyId, code: '1-1170' } } });
    if (!parent) throw new DomainError('ACC_ACCOUNT_NOT_FOUND', 'Akun induk Kas Sopir (1-1170) belum ada (jalankan seed)');
    // Serialise numbering of the child accounts.
    await tx.$queryRaw`SELECT id FROM accounting.accounts WHERE id = ${parent.id}::uuid FOR UPDATE`;
    const siblings = await tx.account.findMany({ where: { companyId, code: { startsWith: '1-1170.' } }, select: { code: true } });
    const n = Math.max(0, ...siblings.map((s) => Number(s.code.split('.')[1]) || 0)) + 1;
    const accountId = uuidv7();
    await tx.account.create({ data: { id: accountId, companyId, code: `1-1170.${String(n).padStart(2, '0')}`, name: `Kas Sopir — ${employee.name}`.slice(0, 120), type: 'ASSET', reportGroup: 'CURRENT_ASSET', parentId: parent.id, isPostable: true } });
    const id = uuidv7();
    await tx.cashAccount.create({ data: { id, companyId, code: `SPR-${String(n).padStart(2, '0')}`, name: `Kas Sopir ${employee.name}`.slice(0, 100), kind: 'DRIVER', ownerEmployeeId: employee.id, accountId, branchId } });
    return tx.cashAccount.findUniqueOrThrow({ where: { id } });
  }

  /** DST-R12: ledger balance (debit − credit) of all Kas Sopir accounts up to a date. */
  async driverCashBalance(db: Db, companyId: string, asOf: string): Promise<string> {
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT SUM(l.debit - l.credit)::text AS v FROM accounting.journal_lines l
      JOIN accounting.cash_accounts c ON c.account_id = l.account_id
      WHERE l.company_id = ${companyId}::uuid AND c.kind = 'DRIVER' AND l.entry_date <= ${new Date(`${asOf}T00:00:00Z`)}`;
    return rows[0]?.v ?? '0';
  }
}
