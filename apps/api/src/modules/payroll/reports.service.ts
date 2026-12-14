import { Injectable } from '@nestjs/common';
import { DomainError, Money } from '@vantor/domain-kit';
import {
  BPJS_PROGRAMS,
  COST_COMPONENT_LABEL,
  COST_COMPONENTS,
  P,
  type BpjsProgram,
  type BpjsReportDto,
  type BpjsRowDto,
  type CompareReportDto,
  type CompareRowDto,
  type CostComponent,
  type CostReportDto,
  type CostRowDto,
  type LaborCostCardDto,
  type PayReportGroup,
  type TrendReportDto,
} from '@vantor/contracts';
import { variance, type Payslip } from '@vantor/payroll-core';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { HrPayrollFacade } from '../hr/public/payroll.facade.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollSettingsService } from './settings.service.js';
import { APPROVED, payMonth } from './tax.service.js';

/** Sealed per-person run line (same shape as runs.service LineData; local to avoid a cycle). */
type LineData = { payslip: Payslip };

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

type Fact = {
  month: string;
  employeeId: string;
  branchId: string;
  departmentId: string;
  p: Payslip;
};
type Comp = Record<CostComponent, Money>;
const zero = (): Comp => Object.fromEntries(COST_COMPONENTS.map((c) => [c, Money.zero()])) as Comp;
const sumLines = (p: Payslip, pred: (code: string) => boolean, kind = 'EARNING') =>
  Money.sum(p.lines.filter((l) => l.kind === kind && pred(l.code)).map((l) => Money.of(l.amount)));

/** One payslip's company cost split into report components; `total` = employerCost, `allowances` takes the rest. */
export function costOf(p: Payslip): Comp {
  const c = zero();
  c.basic = sumLines(p, (k) => k === 'POKOK' || k === 'UPAH_HARIAN');
  c.overtime = sumLines(p, (k) => k === 'LEMBUR');
  c.bonusThr = sumLines(p, (k) => k === 'THR' || k.startsWith('BONUS'));
  c.taxAllowance = sumLines(p, (k) => k === 'TUNJ_PPH21');
  c.bpjsEmployer = Money.of(p.bpjsEmployer);
  c.total = Money.of(p.employerCost);
  c.allowances = c.total
    .minus(c.basic)
    .minus(c.overtime)
    .minus(c.bonusThr)
    .minus(c.taxAllowance)
    .minus(c.bpjsEmployer);
  return c;
}

const PROGRAM_CODES: Record<BpjsProgram, { er: string; ee: string | null }> = {
  KES: { er: 'ER_KES', ee: 'BPJS_KES' },
  JHT: { er: 'ER_JHT', ee: 'BPJS_JHT' },
  JP: { er: 'ER_JP', ee: 'BPJS_JP' },
  JKK: { er: 'ER_JKK', ee: null },
  JKM: { er: 'ER_JKM', ee: null },
};

/**
 * v0.12.4 R7/R8 reports from approved runs (TX-R01), by the month money was paid. Read on demand from the
 * sealed lines (decision TD-84: no plaintext summary table, so per-unit amounts are never stored unsealed).
 * Amounts need `payroll.amount.view` (PY-R01); without it only head counts are returned.
 */
@Injectable()
export class PayrollReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly settings: PayrollSettingsService,
  ) {}

  private show(actor: Actor) {
    return actor.permissions.has(P.payroll.amounts);
  }

  /** Lines of approved runs paid in [from, to] (YYYY-MM). */
  async facts(companyId: string, from: string, to: string): Promise<Fact[]> {
    if (from > to)
      throw new DomainError('PAYROLL_REPORT_RANGE', 'Bulan awal harus sebelum bulan akhir.');
    const runs = (
      await this.prisma.payRun.findMany({
        where: {
          companyId,
          status: { in: APPROVED },
          OR: [
            { periodFrom: { gte: day(`${from}-01`), lt: day(`${addMonths(to, 1)}-01`) } },
            { periodTo: { gte: day(`${from}-01`), lt: day(`${addMonths(to, 1)}-01`) } },
          ],
        },
      })
    ).filter((r) => payMonth(r) >= from && payMonth(r) <= to);
    if (!runs.length) return [];
    const lines = await this.prisma.payRunLine.findMany({
      where: { runId: { in: runs.map((r) => r.id) } },
    });
    const month = new Map(runs.map((r) => [r.id, payMonth(r)]));
    return lines.map((l) => ({
      month: month.get(l.runId)!,
      employeeId: l.employeeId,
      branchId: l.branchId,
      departmentId: l.departmentId,
      p: this.crypto.open<LineData>(l.dataEnc).payslip,
    }));
  }

  /** key → label for a grouping. */
  private async groupOf(
    companyId: string,
    group: PayReportGroup,
    facts: Fact[],
    to: string,
  ): Promise<{ key: (f: Fact) => string; label: (k: string) => string }> {
    const employees = await this.hr.employees(
      companyId,
      `${facts.map((f) => f.month).sort()[0] ?? to}-01`,
      `${to}-28`,
    );
    if (group === 'branch') {
      const codes = new Map(employees.map((e) => [e.branchId, e.branchCode]));
      return { key: (f) => f.branchId, label: (k) => codes.get(k) ?? '—' };
    }
    if (group === 'department') {
      const names = new Map(employees.map((e) => [e.departmentId, e.departmentName]));
      return { key: (f) => f.departmentId, label: (k) => names.get(k) ?? '—' };
    }
    const [profiles, grades] = await Promise.all([
      this.settings.currentProfiles(this.prisma, companyId, `${to}-28`),
      this.settings.gradeMap(companyId),
    ]);
    return {
      key: (f) => profiles.get(f.employeeId)?.gradeId ?? '-',
      label: (k) => (k === '-' ? 'Tanpa golongan' : (grades.get(k)?.name ?? '—')),
    };
  }

  private rows(
    facts: Fact[],
    key: (f: Fact) => string,
    label: (k: string) => string,
    show: boolean,
  ): {
    rows: CostRowDto[];
    total: CostRowDto;
    byKey: Map<string, { comp: Comp; people: Set<string> }>;
  } {
    const byKey = new Map<string, { comp: Comp; people: Set<string> }>();
    const all = { comp: zero(), people: new Set<string>() };
    for (const f of facts) {
      const k = key(f);
      const g = byKey.get(k) ?? { comp: zero(), people: new Set<string>() };
      const c = costOf(f.p);
      for (const x of COST_COMPONENTS) {
        g.comp[x] = g.comp[x].plus(c[x]);
        all.comp[x] = all.comp[x].plus(c[x]);
      }
      g.people.add(f.employeeId);
      all.people.add(f.employeeId);
      byKey.set(k, g);
    }
    const dto = (k: string, lbl: string, g: { comp: Comp; people: Set<string> }): CostRowDto => ({
      key: k,
      label: lbl,
      people: g.people.size,
      amounts: show
        ? (Object.fromEntries(COST_COMPONENTS.map((c) => [c, g.comp[c].toString()])) as Record<
            CostComponent,
            string
          >)
        : null,
      average:
        show && g.people.size ? g.comp.total.dividedBy(g.people.size).round(0).toString() : null,
    });
    return {
      rows: [...byKey.entries()]
        .map(([k, g]) => dto(k, label(k), g))
        .sort((a, b) => a.label.localeCompare(b.label)),
      total: dto('total', 'Total', all),
      byKey,
    };
  }

  async cost(
    actor: Actor,
    from: string,
    to: string,
    group: PayReportGroup,
  ): Promise<CostReportDto> {
    const facts = await this.facts(actor.companyId, from, to);
    const g = await this.groupOf(actor.companyId, group, facts, to);
    const show = this.show(actor);
    const r = this.rows(facts, g.key, g.label, show);
    return { from, to, group, rows: r.rows, total: r.total, amountsVisible: show };
  }

  async bpjs(actor: Actor, from: string, to: string): Promise<BpjsReportDto> {
    const facts = await this.facts(actor.companyId, from, to);
    const g = await this.groupOf(actor.companyId, 'branch', facts, to);
    const show = this.show(actor);
    type Acc = {
      people: Set<string>;
      er: Record<BpjsProgram, Money>;
      ee: Record<BpjsProgram, Money>;
    };
    const blank = (): Acc => ({
      people: new Set(),
      er: Object.fromEntries(BPJS_PROGRAMS.map((x) => [x, Money.zero()])) as Record<
        BpjsProgram,
        Money
      >,
      ee: Object.fromEntries(BPJS_PROGRAMS.map((x) => [x, Money.zero()])) as Record<
        BpjsProgram,
        Money
      >,
    });
    const byBranch = new Map<string, Acc>();
    const all = blank();
    for (const f of facts) {
      const a = byBranch.get(f.branchId) ?? blank();
      for (const prog of BPJS_PROGRAMS) {
        const codes = PROGRAM_CODES[prog];
        const er = sumLines(f.p, (k) => k === codes.er, 'EMPLOYER');
        const ee = codes.ee ? sumLines(f.p, (k) => k === codes.ee, 'DEDUCTION') : Money.zero();
        a.er[prog] = a.er[prog].plus(er);
        a.ee[prog] = a.ee[prog].plus(ee);
        all.er[prog] = all.er[prog].plus(er);
        all.ee[prog] = all.ee[prog].plus(ee);
      }
      a.people.add(f.employeeId);
      all.people.add(f.employeeId);
      byBranch.set(f.branchId, a);
    }
    const dto = (code: string, a: Acc): BpjsRowDto => ({
      branchCode: code,
      people: a.people.size,
      employer: show
        ? (Object.fromEntries(BPJS_PROGRAMS.map((x) => [x, a.er[x].toString()])) as Record<
            BpjsProgram,
            string
          >)
        : null,
      employee: show
        ? (Object.fromEntries(BPJS_PROGRAMS.map((x) => [x, a.ee[x].toString()])) as Record<
            BpjsProgram,
            string
          >)
        : null,
    });
    return {
      from,
      to,
      rows: [...byBranch.entries()]
        .map(([id, a]) => dto(g.label(id), a))
        .sort((a, b) => a.branchCode.localeCompare(b.branchCode)),
      total: dto('Total', all),
      amountsVisible: show,
    };
  }

  async compare(
    actor: Actor,
    month: string,
    against: 'prev' | 'yoy',
    group: PayReportGroup,
    opts: { pct?: number; minRp?: number } = {},
  ): Promise<CompareReportDto> {
    const other = against === 'prev' ? addMonths(month, -1) : addMonths(month, -12);
    const [cur, old] = await Promise.all([
      this.facts(actor.companyId, month, month),
      this.facts(actor.companyId, other, other),
    ]);
    const g = await this.groupOf(actor.companyId, group, [...cur, ...old], month);
    const show = this.show(actor);
    const a = this.rows(cur, g.key, g.label, true).byKey;
    const b = this.rows(old, g.key, g.label, true).byKey;
    const rows: CompareRowDto[] = [];
    for (const k of new Set([...a.keys(), ...b.keys()])) {
      for (const c of COST_COMPONENTS) {
        const x = a.get(k)?.comp[c] ?? Money.zero();
        const y = b.get(k)?.comp[c] ?? Money.zero();
        if (x.isZero() && y.isZero()) continue;
        const v = variance(x, y, opts);
        const pa = a.get(k)?.people.size ?? 0;
        const pb = b.get(k)?.people.size ?? 0;
        const cause = v.flagged
          ? `${COST_COMPONENT_LABEL[c]} ${v.pct === null ? 'baru' : `${v.pct > 0 ? '+' : ''}${String(v.pct).replace('.', ',')}%`} · ${pa} orang${pa !== pb ? ` (sebelumnya ${pb})` : ''}`
          : null;
        rows.push({
          key: k,
          label: g.label(k),
          component: c,
          current: show ? x.toString() : null,
          previous: show ? y.toString() : null,
          diff: show ? v.diff : null,
          pct: show ? v.pct : null,
          flagged: show && v.flagged,
          cause: show ? cause : null,
        });
      }
    }
    rows.sort(
      (p, q) =>
        p.label.localeCompare(q.label) ||
        COST_COMPONENTS.indexOf(p.component) - COST_COMPONENTS.indexOf(q.component),
    );
    const highlights = rows
      .filter((r) => r.flagged && r.component !== 'total')
      .sort((p, q) => Math.abs(Number(q.diff)) - Math.abs(Number(p.diff)))
      .slice(0, 8);
    return { month, against: other, group, rows, highlights, amountsVisible: show };
  }

  async trend(actor: Actor, to: string, months = 12): Promise<TrendReportDto> {
    const from = addMonths(to, -(months - 1));
    const facts = await this.facts(actor.companyId, from, to);
    const show = this.show(actor);
    const points = Array.from({ length: months }, (_, i) => addMonths(from, i)).map((m) => {
      const f = facts.filter((x) => x.month === m);
      const people = new Set(f.map((x) => x.employeeId)).size;
      const total = Money.sum(f.map((x) => Money.of(x.p.employerCost)));
      return {
        month: m,
        people,
        total: show ? total.toString() : null,
        perPerson: show && people ? total.dividedBy(people).round(0).toString() : null,
      };
    });
    return { to, points, amountsVisible: show };
  }

  /** R8 dashboard card: the latest month with approved pay, vs the month before. */
  async card(actor: Actor, today: string): Promise<LaborCostCardDto> {
    const to = today.slice(0, 7);
    const facts = await this.facts(actor.companyId, addMonths(to, -13), to);
    const show = this.show(actor);
    const months = [...new Set(facts.map((f) => f.month))].sort();
    const last = months.at(-1) ?? null;
    if (!last)
      return { month: null, total: null, people: 0, pctVsPrevious: null, amountsVisible: show };
    const sum = (m: string) =>
      Money.sum(facts.filter((f) => f.month === m).map((f) => Money.of(f.p.employerCost)));
    const prev = addMonths(last, -1);
    const v = variance(sum(last), sum(prev));
    return {
      month: last,
      total: show ? sum(last).toString() : null,
      people: new Set(facts.filter((f) => f.month === last).map((f) => f.employeeId)).size,
      pctVsPrevious: show && months.includes(prev) ? v.pct : null,
      amountsVisible: show,
    };
  }
}
