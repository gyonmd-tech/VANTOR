import { Injectable } from '@nestjs/common';
import { DomainError, Money, clock } from '@vantor/domain-kit';
import {
  REPORT_GROUPS,
  type AccountType,
  type AccountingSummaryDto,
  type BalanceSheetDto,
  type CashFlowDto,
  type LedgerDto,
  type ProfitLossDto,
  type ReportColumn,
  type ReportGroup,
  type ReportSection,
  type TrialBalanceDto,
} from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { normalBalance } from '../domain/periods.js';
import { jakartaDate } from '../domain/posting.js';
import { PaymentsService } from './payments.service.js';
import { AccountingScope, dateOnly, toDate } from './support.js';

type Acc = { id: string; code: string; name: string; type: AccountType; reportGroup: ReportGroup };
type Sum = { account_id: string; branch_id: string | null; d: string; c: string };

const PL_GROUPS: ReportGroup[] = ['REVENUE', 'COGS', 'OPEX', 'OTHER_INCOME', 'OTHER_EXPENSE'];
const ASSET_GROUPS: ReportGroup[] = ['CURRENT_ASSET', 'FIXED_ASSET'];
const LIAB_GROUPS: ReportGroup[] = ['CURRENT_LIABILITY', 'LONG_LIABILITY'];

/** Financial reports straight from journal lines (spec C10), per branch on request (Q3 B). */
@Injectable()
export class AccountingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: AccountingScope,
    private readonly payments: PaymentsService,
  ) {}

  private async accounts(companyId: string): Promise<Map<string, Acc>> {
    const rows = await this.prisma.account.findMany({ where: { companyId }, orderBy: { code: 'asc' } });
    return new Map(rows.map((r) => [r.id, { id: r.id, code: r.code, name: r.name, type: r.type as AccountType, reportGroup: r.reportGroup as ReportGroup }]));
  }

  /** Σ debit / Σ credit per account × branch between two dates (inclusive; open ends allowed). */
  private async sums(companyId: string, from: string | null, to: string, branchId?: string): Promise<Sum[]> {
    return this.prisma.$queryRaw<Sum[]>`
      SELECT account_id, branch_id, SUM(debit)::text AS d, SUM(credit)::text AS c FROM accounting.journal_lines
      WHERE company_id = ${companyId}::uuid
        AND entry_date <= ${toDate(to)}
        AND (${from}::date IS NULL OR entry_date >= ${from}::date)
        AND (${branchId ?? null}::uuid IS NULL OR branch_id = ${branchId ?? null}::uuid)
      GROUP BY account_id, branch_id`;
  }

  /** One column per branch that has amounts (plus Total), or just Total. */
  private async columns(companyId: string, byBranch: boolean, branchId: string | undefined, sums: Sum[]): Promise<{ cols: ReportColumn[]; colOf: (branch: string | null) => number[] }> {
    if (!byBranch) return { cols: [{ key: 'total', label: 'Total' }], colOf: () => [0] };
    const present = new Set(sums.filter((s) => !Money.of(s.d).minus(s.c).isZero()).map((s) => s.branch_id));
    const branches = (await this.scope.allBranches(this.prisma, companyId)).filter((b) => (!branchId || b.id === branchId) && present.has(b.id));
    const cols: ReportColumn[] = [...branches.map((b) => ({ key: b.id, label: b.code })), { key: 'total', label: 'Total' }];
    const idx = new Map(branches.map((b, i) => [b.id, i]));
    const total = branches.length;
    return { cols, colOf: (b) => (b && idx.has(b) ? [idx.get(b)!, total] : [total]) };
  }

  private sections(groups: ReportGroup[], accs: Map<string, Acc>, sums: Sum[], ncols: number, colOf: (b: string | null) => number[]): ReportSection[] {
    const per = new Map<string, Money[]>();
    for (const s of sums) {
      const a = accs.get(s.account_id);
      if (!a || !groups.includes(a.reportGroup)) continue;
      const v = normalBalance(a.type, s.d, s.c);
      const row = per.get(a.id) ?? Array.from({ length: ncols }, () => Money.zero());
      for (const i of colOf(s.branch_id)) row[i] = row[i]!.plus(v);
      per.set(a.id, row);
    }
    return groups.map((g) => {
      const rows = [...per.entries()]
        .map(([id, vals]) => ({ a: accs.get(id)!, vals }))
        .filter((x) => x.a.reportGroup === g && x.vals.some((v) => !v.isZero()))
        .sort((x, y) => x.a.code.localeCompare(y.a.code));
      const totals = Array.from({ length: ncols }, (_, i) => Money.sum(rows.map((r) => r.vals[i]!)));
      return { group: g, label: REPORT_GROUPS[g].label, rows: rows.map((r) => ({ account: { id: r.a.id, code: r.a.code, name: r.a.name }, values: r.vals.map((v) => v.toString()) })), totals: totals.map((t) => t.toString()) };
    });
  }

  async trialBalance(actor: Actor, q: { from: string; to: string; branchId?: string }): Promise<TrialBalanceDto> {
    const accs = await this.accounts(actor.companyId);
    const before = await this.sums(actor.companyId, null, prevDay(q.from), q.branchId);
    const during = await this.sums(actor.companyId, q.from, q.to, q.branchId);
    const agg = new Map<string, { od: Money; oc: Money; d: Money; c: Money }>();
    const get = (id: string) => agg.get(id) ?? { od: Money.zero(), oc: Money.zero(), d: Money.zero(), c: Money.zero() };
    for (const s of before) {
      const x = get(s.account_id);
      agg.set(s.account_id, { ...x, od: x.od.plus(s.d), oc: x.oc.plus(s.c) });
    }
    for (const s of during) {
      const x = get(s.account_id);
      agg.set(s.account_id, { ...x, d: x.d.plus(s.d), c: x.c.plus(s.c) });
    }
    const t = { debit: Money.zero(), credit: Money.zero(), openingDebit: Money.zero(), openingCredit: Money.zero(), closingDebit: Money.zero(), closingCredit: Money.zero() };
    const rows = [...agg.entries()]
      .map(([id, x]) => ({ a: accs.get(id)!, x }))
      .filter((r) => r.a)
      .sort((p, r) => p.a.code.localeCompare(r.a.code))
      .map(({ a, x }) => {
        const opening = x.od.minus(x.oc);
        const closing = opening.plus(x.d).minus(x.c);
        t.debit = t.debit.plus(x.d);
        t.credit = t.credit.plus(x.c);
        if (opening.isNegative()) t.openingCredit = t.openingCredit.minus(opening);
        else t.openingDebit = t.openingDebit.plus(opening);
        if (closing.isNegative()) t.closingCredit = t.closingCredit.minus(closing);
        else t.closingDebit = t.closingDebit.plus(closing);
        return { account: { id: a.id, code: a.code, name: a.name, type: a.type, reportGroup: a.reportGroup }, opening: opening.toString(), debit: x.d.toString(), credit: x.c.toString(), closing: closing.toString() };
      })
      .filter((r) => !(Money.of(r.opening).isZero() && Money.of(r.debit).isZero() && Money.of(r.credit).isZero()));
    return {
      from: q.from,
      to: q.to,
      rows,
      totals: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.toString()])) as TrialBalanceDto['totals'],
      balanced: t.debit.equals(t.credit) && t.closingDebit.equals(t.closingCredit),
    };
  }

  async profitLoss(actor: Actor, q: { from: string; to: string; branchId?: string; byBranch: boolean }): Promise<ProfitLossDto> {
    const accs = await this.accounts(actor.companyId);
    const sums = await this.sums(actor.companyId, q.from, q.to, q.branchId);
    const { cols, colOf } = await this.columns(actor.companyId, q.byBranch, q.branchId, sums.filter((x) => PL_GROUPS.includes(accs.get(x.account_id)?.reportGroup as ReportGroup)));
    const sections = this.sections(PL_GROUPS, accs, sums, cols.length, colOf);
    const tot = (g: ReportGroup) => sections.find((s) => s.group === g)!.totals.map((v) => Money.of(v));
    const gross = tot('REVENUE').map((r, i) => r.minus(tot('COGS')[i]!));
    const operating = gross.map((g, i) => g.minus(tot('OPEX')[i]!));
    const net = operating.map((o, i) => o.plus(tot('OTHER_INCOME')[i]!).minus(tot('OTHER_EXPENSE')[i]!));
    const s = (xs: Money[]) => xs.map((x) => x.toString());
    return { from: q.from, to: q.to, columns: cols, sections, grossProfit: s(gross), operatingIncome: s(operating), netIncome: s(net) };
  }

  async balanceSheet(actor: Actor, q: { to: string; branchId?: string; byBranch: boolean }): Promise<BalanceSheetDto> {
    const accs = await this.accounts(actor.companyId);
    const sums = await this.sums(actor.companyId, null, q.to, q.branchId);
    const { cols, colOf } = await this.columns(actor.companyId, q.byBranch, q.branchId, sums);
    const n = cols.length;
    const assets = this.sections(ASSET_GROUPS, accs, sums, n, colOf);
    const liabilities = this.sections(LIAB_GROUPS, accs, sums, n, colOf);
    const equity = this.sections(['EQUITY'], accs, sums, n, colOf);
    const pl = this.sections(PL_GROUPS, accs, sums, n, colOf);
    const plTot = (g: ReportGroup) => pl.find((s) => s.group === g)!.totals.map((v) => Money.of(v));
    // No year-end closing entries yet: all-time profit up to the date is shown as current earnings.
    const earnings = Array.from({ length: n }, (_, i) => plTot('REVENUE')[i]!.plus(plTot('OTHER_INCOME')[i]!).minus(plTot('COGS')[i]!).minus(plTot('OPEX')[i]!).minus(plTot('OTHER_EXPENSE')[i]!));
    const sumSecs = (secs: ReportSection[]) => Array.from({ length: n }, (_, i) => Money.sum(secs.map((s) => Money.of(s.totals[i]!))));
    const ta = sumSecs(assets);
    const tle = sumSecs([...liabilities, ...equity]).map((v, i) => v.plus(earnings[i]!));
    return {
      asOf: q.to,
      columns: cols,
      assets,
      liabilities,
      equity,
      currentEarnings: earnings.map((x) => x.toString()),
      totalAssets: ta.map((x) => x.toString()),
      totalLiabilitiesEquity: tle.map((x) => x.toString()),
      balanced: ta[n - 1]!.equals(tle[n - 1]!),
    };
  }

  async ledger(actor: Actor, q: { accountId: string; from: string; to: string; branchId?: string }): Promise<LedgerDto> {
    const a = (await this.accounts(actor.companyId)).get(q.accountId);
    if (!a) throw new DomainError('ACC_ACCOUNT_NOT_FOUND', 'Akun tidak ditemukan');
    const b = q.branchId ?? null;
    const open = await this.prisma.$queryRaw<{ d: string | null; c: string | null }[]>`
      SELECT SUM(debit)::text AS d, SUM(credit)::text AS c FROM accounting.journal_lines
      WHERE company_id = ${actor.companyId}::uuid AND account_id = ${a.id}::uuid AND entry_date < ${toDate(q.from)}
        AND (${b}::uuid IS NULL OR branch_id = ${b}::uuid)`;
    const rows = await this.prisma.$queryRaw<{ entry_id: string; entry_no: string; entry_date: Date; source_type: string; source_no: string | null; description: string; branch_id: string | null; debit: string; credit: string }[]>`
      SELECT e.id AS entry_id, e.entry_no, e.entry_date, e.source_type, e.source_no, e.description, l.branch_id, l.debit::text, l.credit::text
      FROM accounting.journal_lines l JOIN accounting.journal_entries e ON e.id = l.entry_id
      WHERE l.company_id = ${actor.companyId}::uuid AND l.account_id = ${a.id}::uuid AND l.entry_date BETWEEN ${toDate(q.from)} AND ${toDate(q.to)}
        AND (${b}::uuid IS NULL OR l.branch_id = ${b}::uuid)
      ORDER BY e.entry_date, e.entry_no, l.line_no LIMIT 5000`;
    const branches = await this.scope.branches(this.prisma, actor.companyId, rows.map((r) => r.branch_id));
    let bal = normalBalance(a.type, open[0]?.d ?? '0', open[0]?.c ?? '0');
    const opening = bal;
    let td = Money.zero();
    let tc = Money.zero();
    return {
      account: { id: a.id, code: a.code, name: a.name, type: a.type },
      from: q.from,
      to: q.to,
      opening: opening.toString(),
      rows: rows.map((r) => {
        td = td.plus(r.debit);
        tc = tc.plus(r.credit);
        bal = bal.plus(normalBalance(a.type, r.debit, r.credit));
        return { date: dateOnly(r.entry_date), entryId: r.entry_id, entryNo: r.entry_no, sourceType: r.source_type, sourceNo: r.source_no, description: r.description, branch: r.branch_id ? (branches.get(r.branch_id)?.code ?? '?') : null, debit: Money.of(r.debit).toString(), credit: Money.of(r.credit).toString(), balance: bal.toString() };
      }),
      totalDebit: td.toString(),
      totalCredit: tc.toString(),
      closing: bal.toString(),
    };
  }

  /**
   * Direct-method cash flow from the cash/bank accounts: each counter line of a cash journal is a
   * source or use of cash, classified by the counter account (fixed assets → investing, equity &
   * long-term debt → financing, transfers between cash accounts → internal, the rest → operating).
   */
  async cashFlow(actor: Actor, q: { from: string; to: string; branchId?: string }): Promise<CashFlowDto> {
    const cashAccs = await this.prisma.cashAccount.findMany({ where: { companyId: actor.companyId }, select: { accountId: true } });
    const cashIds = cashAccs.map((c) => c.accountId);
    const accs = await this.accounts(actor.companyId);
    const b = q.branchId ?? null;
    const open = await this.prisma.$queryRaw<{ v: string | null }[]>`
      SELECT SUM(debit - credit)::text AS v FROM accounting.journal_lines
      WHERE company_id = ${actor.companyId}::uuid AND account_id = ANY(${cashIds}::uuid[]) AND entry_date < ${toDate(q.from)}
        AND (${b}::uuid IS NULL OR branch_id = ${b}::uuid)`;
    const lines = await this.prisma.$queryRaw<{ entry_id: string; account_id: string; branch_id: string | null; debit: string; credit: string }[]>`
      SELECT l.entry_id, l.account_id, l.branch_id, l.debit::text, l.credit::text FROM accounting.journal_lines l
      WHERE l.entry_id IN (
        SELECT DISTINCT entry_id FROM accounting.journal_lines
        WHERE company_id = ${actor.companyId}::uuid AND account_id = ANY(${cashIds}::uuid[]) AND entry_date BETWEEN ${toDate(q.from)} AND ${toDate(q.to)}
          AND (${b}::uuid IS NULL OR branch_id = ${b}::uuid))`;
    const cash = new Set(cashIds);
    const byEntry = new Map<string, typeof lines>();
    for (const l of lines) byEntry.set(l.entry_id, [...(byEntry.get(l.entry_id) ?? []), l]);
    type Key = 'OPERATING' | 'INVESTING' | 'FINANCING' | 'INTERNAL';
    const agg: Record<Key, Map<string, Money>> = { OPERATING: new Map(), INVESTING: new Map(), FINANCING: new Map(), INTERNAL: new Map() };
    let net = Money.zero();
    for (const ls of byEntry.values()) {
      const cashLines = ls.filter((l) => cash.has(l.account_id) && (!b || l.branch_id === b));
      const delta = Money.sum(cashLines.map((l) => Money.of(l.debit).minus(l.credit)));
      if (delta.isZero()) continue;
      net = net.plus(delta);
      const counter = ls.filter((l) => !cash.has(l.account_id));
      if (counter.length === 0) {
        agg.INTERNAL.set('Transfer antar rekening', (agg.INTERNAL.get('Transfer antar rekening') ?? Money.zero()).plus(delta));
        continue;
      }
      const counterTotal = Money.sum(counter.map((l) => Money.of(l.credit).minus(l.debit)));
      for (const l of counter) {
        const a = accs.get(l.account_id)!;
        const key: Key = a.reportGroup === 'FIXED_ASSET' ? 'INVESTING' : a.reportGroup === 'EQUITY' || a.reportGroup === 'LONG_LIABILITY' ? 'FINANCING' : 'OPERATING';
        // Share of this entry's cash movement carried by this counter line.
        const share = counterTotal.isZero() ? Money.zero() : Money.of(l.credit).minus(l.debit).times(delta.raw).dividedBy(counterTotal.raw);
        const label = `${a.code} ${a.name}`;
        agg[key].set(label, (agg[key].get(label) ?? Money.zero()).plus(share));
      }
    }
    const LABELS: Record<Key, string> = { OPERATING: 'Arus kas operasi', INVESTING: 'Arus kas investasi', FINANCING: 'Arus kas pendanaan', INTERNAL: 'Antar rekening' };
    const opening = Money.of(open[0]?.v ?? '0');
    return {
      from: q.from,
      to: q.to,
      opening: opening.toString(),
      sections: (Object.keys(agg) as Key[]).map((k) => {
        const rows = [...agg[k].entries()].map(([label, v]) => ({ label, amount: v.round().toString() })).filter((r) => !Money.of(r.amount).isZero()).sort((x, y) => x.label.localeCompare(y.label));
        return { key: k, label: LABELS[k], rows, total: Money.sum(rows.map((r) => Money.of(r.amount))).toString() };
      }),
      netChange: net.toString(),
      closing: opening.plus(net).toString(),
    };
  }

  async summary(actor: Actor): Promise<AccountingSummaryDto> {
    const now = jakartaDate(clock.now());
    const monthStart = `${now.slice(0, 8)}01`;
    const cashAccs = await this.prisma.cashAccount.findMany({ where: { companyId: actor.companyId }, select: { accountId: true } });
    const cash = await this.prisma.$queryRaw<{ v: string | null }[]>`
      SELECT SUM(debit - credit)::text AS v FROM accounting.journal_lines WHERE company_id = ${actor.companyId}::uuid AND account_id = ANY(${cashAccs.map((c) => c.accountId)}::uuid[])`;
    const pl = await this.profitLoss(actor, { from: monthStart, to: now, byBranch: false });
    const pendingApprovals =
      (await this.prisma.supplierPayment.count({ where: { companyId: actor.companyId, status: 'PENDING_APPROVAL' } })) +
      (await this.prisma.cashVoucher.count({ where: { companyId: actor.companyId, status: 'PENDING_APPROVAL' } })) +
      (await this.prisma.manualJournal.count({ where: { companyId: actor.companyId, status: 'PENDING_APPROVAL' } }));
    const failedEvents = await this.prisma.outboxEvent.count({ where: { companyId: actor.companyId, status: 'FAILED' } });
    const redirectedOpen = await this.prisma.journalEntry.count({ where: { companyId: actor.companyId, redirectedFrom: { not: null }, entryDate: { gte: toDate(monthStart) } } });
    return { cashBalance: Money.of(cash[0]?.v ?? '0').toString(), ap: await this.payments.apSummary(actor), netIncomeMonth: pl.netIncome[0]!, pendingApprovals, failedEvents, redirectedOpen };
  }
}

function prevDay(d: string): string {
  return new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}
