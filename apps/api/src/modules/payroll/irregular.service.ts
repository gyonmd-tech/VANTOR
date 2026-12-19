import { Injectable } from '@nestjs/common';
import { clock, DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import { P, RELIGION_LABEL, type BonusPreviewDto, type BonusPreviewInput, type BonusRuleDto, type BonusRuleInput, type PayCheck, type PayrollSettings, type Religion, type RunMetaDto, type ThrProposalDto } from '@vantor/contracts';
import { attendanceBonus, averageMonthly, bpjs, irregularSlip, multipleBonus, PTKP_STATUSES, salesIncentive, tenureMonths, thrAmount, type Payslip, type PtkpStatus, type Tariffs } from '@vantor/payroll-core';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { HrPayrollFacade, type PayrollEmployee } from '../hr/public/payroll.facade.js';
import { SalesFacade } from '../sales/public/sales.facade.js';
import { PosFacade } from '../pos/public/pos.facade.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollSettingsService, type EffectiveProfile, type GradeWithComponents } from './settings.service.js';
import { PayrollLoansService, type DueInstallment } from './loans.service.js';

type Db = Tx | PrismaService;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => ymd(new Date(day(s).getTime() + n * 86_400_000));
const today = () => ymd(new Date(clock.now().getTime() + 7 * 3_600_000));
const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return ymd(new Date(Date.UTC(y, m, 0)));
};

/** Meta stored on a THR/BONUS run (targets sealed: TB-R03). */
export type IrregularMeta = NonNullable<RunMetaDto> & { targetsEnc?: string };
/** One computed line of a THR/BONUS run. */
export type IrregularLine = { e: PayrollEmployee; p: Payslip; checks: PayCheck[]; installments: DueInstallment[]; basis: string };

/**
 * THR & bonus (v0.12.3, spec T2–T8): THR proposals from the HR holiday calendar, bonus rules and their
 * preview, and the lines of THR/BONUS runs — taxed as the difference of TER (Q7), loans of people leaving
 * taken in full (T8). Runs, approval, payments and slips are the salary-run machinery.
 */
@Injectable()
export class PayrollIrregularService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly settings: PayrollSettingsService,
    private readonly loans: PayrollLoansService,
    private readonly sales: SalesFacade,
    private readonly pos: PosFacade,
  ) {}

  // ── Bonus rules (T5) ──
  private ruleDto(r: Prisma.PayBonusRuleGetPayload<object>): BonusRuleDto {
    return { id: r.id, kind: r.kind, name: r.name, config: r.config, active: r.active, createdAt: r.createdAt.toISOString() } as BonusRuleDto;
  }

  async rules(actor: Actor): Promise<BonusRuleDto[]> {
    const rows = await this.prisma.payBonusRule.findMany({ where: { companyId: actor.companyId, active: true }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => this.ruleDto(r));
  }

  async saveRule(actor: Actor, id: string | null, input: BonusRuleInput): Promise<BonusRuleDto> {
    return this.prisma.tx(async (tx) => {
      const data = { kind: input.kind, name: input.name, config: input.config as Prisma.InputJsonValue };
      let row;
      if (id) {
        if (!(await tx.payBonusRule.findFirst({ where: { id, companyId: actor.companyId } }))) throw new DomainError('PAYROLL_BONUS_RULE_NOT_FOUND', 'Aturan bonus tidak ditemukan.');
        row = await tx.payBonusRule.update({ where: { id }, data });
      } else row = await tx.payBonusRule.create({ data: { id: uuidv7(), companyId: actor.companyId, createdBy: actor.userId, ...data } });
      await this.audit.record(tx, actor, { action: id ? 'UPDATE' : 'CREATE', entity: 'payroll.bonus_rule', entityId: row.id, after: { kind: input.kind, name: input.name } });
      return this.ruleDto(row);
    });
  }

  async archiveRule(actor: Actor, id: string): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const n = await tx.payBonusRule.updateMany({ where: { id, companyId: actor.companyId }, data: { active: false } });
      if (!n.count) throw new DomainError('PAYROLL_BONUS_RULE_NOT_FOUND', 'Aturan bonus tidak ditemukan.');
      await this.audit.record(tx, actor, { action: 'ARCHIVE', entity: 'payroll.bonus_rule', entityId: id });
    });
  }

  async rule(db: Db, companyId: string, id: string): Promise<BonusRuleDto> {
    const r = await db.payBonusRule.findFirst({ where: { id, companyId } });
    if (!r) throw new DomainError('PAYROLL_BONUS_RULE_NOT_FOUND', 'Aturan bonus tidak ditemukan.');
    return this.ruleDto(r);
  }

  // ── THR proposals (T3) ──
  /** Religions whose THR falls on a holiday, from its name (T2 keywords). */
  religionsFor(rules: PayrollSettings['thr'], holidayName: string): Religion[] {
    const n = holidayName.toLowerCase();
    return [...new Set(rules.holidays.filter((h) => n.includes(h.keyword.toLowerCase())).map((h) => h.religion))];
  }

  async thrProposals(actor: Actor): Promise<ThrProposalDto[]> {
    const s = await this.settings.settings(actor.companyId);
    const from = today();
    const holidays = await this.hr.holidays(actor.companyId, from, addDays(from, s.thr.proposeDaysAhead));
    const people = (await this.hr.employees(actor.companyId, from, addDays(from, s.thr.proposeDaysAhead))).filter((e) => e.active);
    const runs = await this.prisma.payRun.findMany({ where: { companyId: actor.companyId, kind: 'THR', periodFrom: { in: holidays.map((h) => day(h.date)) } }, select: { id: true, periodFrom: true } });
    const out: ThrProposalDto[] = [];
    const seen = new Set<string>();
    for (const h of holidays) {
      const religions = this.religionsFor(s.thr, h.name);
      if (!religions.length || seen.has(h.date)) continue;
      seen.add(h.date);
      out.push({
        holidayDate: h.date,
        holidayName: h.name,
        religions,
        payDate: addDays(h.date, -s.thr.payDaysBefore),
        people: people.filter((e) => e.religion && religions.includes(e.religion as Religion)).length,
        missingReligion: people.filter((e) => !e.religion).length,
        runId: runs.find((r) => ymd(r.periodFrom) === h.date)?.id ?? null,
      });
    }
    return out;
  }

  // ── Bonus amounts (T5, T6) ──
  async bonusRows(db: Db, companyId: string, rule: BonusRuleDto, from: string, to: string, targets: { employeeId: string; amount: string }[]): Promise<{ rows: { e: PayrollEmployee; amount: Money; basis: string }[]; skipped: { name: string; reason: string }[] }> {
    const people = (await this.hr.employees(companyId, from, to, db)).filter((e) => e.active || (e.leftOn && e.leftOn >= from));
    const profiles = await this.settings.currentProfiles(db, companyId, to, people.map((e) => e.id));
    const grades = await this.settings.gradeMap(companyId, db);
    const rows: { e: PayrollEmployee; amount: Money; basis: string }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    const fmt = (m: Money | string) => Money.of(m.toString()).format();
    if (rule.kind === 'MULTIPLE') {
      for (const e of people) {
        const p = profiles.get(e.id);
        const g = p ? grades.get(p.gradeId) : undefined;
        const mult = g ? (rule.config.multiples[g.code] ?? 0) : 0;
        const basic = Money.of(p?.amounts.basic ?? 0);
        const tenure = tenureMonths(e.joinDate, to);
        const a = multipleBonus({ basic: basic.toString(), multiple: mult, tenureMonths: tenure, minTenureMonths: rule.config.minTenureMonths });
        if (a.greaterThan(0)) rows.push({ e, amount: a, basis: `${String(mult).replace('.', ',')} × gaji pokok ${fmt(basic)} (Gol. ${g!.code})` });
        else if (mult > 0) skipped.push({ name: e.name, reason: tenure < rule.config.minTenureMonths ? `masa kerja ${tenure} bln < ${rule.config.minTenureMonths}` : 'gaji pokok belum ada' });
      }
    } else if (rule.kind === 'ATTENDANCE') {
      const s = await this.settings.settings(companyId, db);
      const sum = await this.hr.summary(companyId, people, from, to, s.workWeek);
      for (const e of people) {
        const x = sum.get(e.id)!;
        const a = attendanceBonus({ absent: x.absent, lateMinutes: x.lateMinutes, amount: rule.config.amount, noLate: rule.config.noLate, workdays: x.scheduled ? x.workdays : 0 });
        if (a.greaterThan(0)) rows.push({ e, amount: a, basis: `tanpa alpa${rule.config.noLate ? ' & telat' : ''} (${x.present} hari hadir)` });
        else if (!x.scheduled) skipped.push({ name: e.name, reason: 'tidak ada jadwal/absen di periode' });
      }
    } else if (rule.kind === 'TARGET') {
      const byId = new Map(people.map((e) => [e.id, e]));
      for (const t of targets) {
        const e = byId.get(t.employeeId);
        if (!e) skipped.push({ name: t.employeeId, reason: 'bukan karyawan aktif' });
        else if (Money.of(t.amount).greaterThan(0)) rows.push({ e, amount: Money.of(t.amount).round(), basis: 'nilai target diisi HR' });
      }
    } else {
      const revenue = rule.config.group === 'SALESMAN' ? await this.sales.revenueBySalesman(db, companyId, from, to) : await this.pos.revenueByCashier(db, companyId, from, to);
      for (const e of people) {
        if (!e.userId) continue; // TB-R04
        const r = revenue.get(e.userId);
        if (!r) continue;
        const a = salesIncentive({ revenue: r, tiers: rule.config.tiers });
        if (a.greaterThan(0)) rows.push({ e, amount: a, basis: `omzet ${fmt(r)} (${rule.config.group === 'SALESMAN' ? 'faktur − retur' : 'struk kasir − retur'})` });
      }
    }
    return { rows, skipped };
  }

  async preview(actor: Actor, input: BonusPreviewInput): Promise<BonusPreviewDto> {
    const rule = await this.rule(this.prisma, actor.companyId, input.ruleId);
    const { rows, skipped } = await this.bonusRows(this.prisma, actor.companyId, rule, input.from, input.to, input.targets);
    const amounts = actor.permissions.has(P.payroll.amounts);
    return {
      rule,
      rows: rows.map((r) => ({ employeeId: r.e.id, name: r.e.name, branchCode: r.e.branchCode, basis: amounts ? r.basis : r.basis.replace(/Rp[\s\d.,]+/g, '•••'), amount: amounts ? r.amount.toString() : null })),
      total: amounts ? Money.sum(rows.map((r) => r.amount)).toString() : null,
      skipped,
    };
  }

  // ── Run lines (T4, T6–T8) ──
  /** The month's regular taxable gross for the TER difference (Q7): the monthly run's line if there is one, else an estimate from the profile. */
  private async regularTaxable(tx: Tx, companyId: string, month: string, people: PayrollEmployee[], profiles: Map<string, EffectiveProfile>, grades: Map<string, GradeWithComponents>, tariffs: Tariffs): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const run = await tx.payRun.findFirst({ where: { companyId, kind: 'BULANAN', periodFrom: day(`${month}-01`) } });
    if (run) for (const l of await tx.payRunLine.findMany({ where: { runId: run.id, employeeId: { in: people.map((e) => e.id) } } })) out.set(l.employeeId, this.crypto.open<{ payslip: Payslip }>(l.dataEnc).payslip.taxableGross);
    for (const e of people) {
      if (out.has(e.id)) continue;
      const p = profiles.get(e.id);
      if (!p) continue;
      const fixed = this.monthlyWage(p, grades.get(p.gradeId) ?? null, 6, tariffs);
      const b = bpjs(fixed, p.bpjs, p.bpjs.risk, tariffs);
      out.set(e.id, fixed.plus(b.taxableBenefit).toString());
    }
    return out;
  }

  /** Basic + fixed allowances (monthly), or daily wage × days per month (weekly). */
  private monthlyWage(p: EffectiveProfile, g: GradeWithComponents | null, workWeek: 5 | 6, t: Tariffs): Money {
    if (p.frequency === 'WEEKLY') return Money.of(p.amounts.dailyWage ?? 0).times(t.overtime.dailyToMonthly[workWeek]).round();
    let total = Money.of(p.amounts.basic ?? 0);
    for (const c of g?.components ?? []) if (c.kind === 'FIXED' && c.code !== 'POKOK') total = total.plus(p.amounts.overrides[c.code] ?? c.amount.toFixed(2));
    return total.round();
  }

  /** Average monthly earnings of a daily worker from approved weekly runs in the 12 months before `before`. */
  private async dailyAverage(tx: Tx, companyId: string, ids: string[], before: string): Promise<Map<string, Money>> {
    const runs = await tx.payRun.findMany({ where: { companyId, kind: 'MINGGUAN', status: { in: ['DISETUJUI', 'DIBAYAR_SEBAGIAN', 'DIBAYAR', 'DITUTUP'] }, periodFrom: { gte: day(addDays(before, -365)), lt: day(before) } }, select: { id: true, periodFrom: true } });
    const month = new Map(runs.map((r) => [r.id, ymd(r.periodFrom).slice(0, 7)]));
    const totals = new Map<string, Map<string, Money>>();
    for (const l of runs.length ? await tx.payRunLine.findMany({ where: { runId: { in: runs.map((r) => r.id) }, employeeId: { in: ids } } }) : []) {
      const p = this.crypto.open<{ payslip: Payslip }>(l.dataEnc).payslip;
      const per = totals.get(l.employeeId) ?? new Map<string, Money>();
      const m = month.get(l.runId)!;
      per.set(m, (per.get(m) ?? Money.zero()).plus(p.earnings));
      totals.set(l.employeeId, per);
    }
    return new Map([...totals.entries()].map(([id, per]) => [id, averageMonthly([...per.entries()].sort().map(([, v]) => v.toString()))]));
  }

  /** Computes the lines of a THR or BONUS run. */
  async lines(tx: Tx, companyId: string, run: { id: string; kind: string; periodFrom: Date; periodTo: Date; meta: Prisma.JsonValue }, tariffs: Tariffs): Promise<IrregularLine[]> {
    const meta = run.meta as IrregularMeta;
    const payDate = ymd(run.periodTo);
    const month = payDate.slice(0, 7);
    const s = await this.settings.settings(companyId, tx);
    const grades = await this.settings.gradeMap(companyId, tx);
    let items: { e: PayrollEmployee; code: string; label: string; amount: Money; basis: string }[];
    if (run.kind === 'THR') {
      const all = await this.hr.employees(companyId, payDate, payDate, tx);
      const religions = meta.religions ?? [];
      const people = all.filter((e) => e.active && e.religion && religions.includes(e.religion as Religion));
      const profiles = await this.settings.currentProfiles(tx, companyId, payDate, people.map((e) => e.id));
      const daily = await this.dailyAverage(tx, companyId, people.filter((e) => profiles.get(e.id)?.frequency === 'WEEKLY').map((e) => e.id), payDate);
      items = people.map((e) => {
        const p = profiles.get(e.id);
        const tenure = tenureMonths(e.joinDate, payDate);
        const weekly = p?.frequency === 'WEEKLY';
        const avg = weekly ? daily.get(e.id) : undefined;
        const wage = !p ? Money.zero() : weekly && avg && avg.greaterThan(0) ? avg : this.monthlyWage(p, grades.get(p.gradeId) ?? null, s.workWeek, tariffs);
        const amount = thrAmount({ tenureMonths: tenure, monthlyWage: wage.toString() });
        const basis = tenure < 1 ? 'masa kerja < 1 bulan' : tenure >= 12 ? `1 × upah ${wage.format()}` : `${tenure}/12 × upah ${wage.format()}`;
        return { e, code: 'THR', label: `THR ${meta.holidayName ?? ''}`.trim(), amount, basis: weekly ? `${basis} (rata-rata ${avg && avg.greaterThan(0) ? '12 bln' : 'upah harian × hari kerja'})` : basis };
      });
    } else {
      const rule = await this.rule(tx, companyId, meta.ruleId!);
      const targets = meta.targetsEnc ? this.crypto.open<{ employeeId: string; amount: string }[]>(meta.targetsEnc) : [];
      const { rows } = await this.bonusRows(tx, companyId, rule, meta.from!, meta.to!, targets);
      items = rows.map((r) => ({ e: r.e, code: 'BONUS', label: rule.name, amount: r.amount, basis: r.basis }));
    }
    const people = items.map((i) => i.e);
    const profiles = await this.settings.currentProfiles(tx, companyId, payDate, people.map((e) => e.id));
    const regular = await this.regularTaxable(tx, companyId, month, people, profiles, grades, tariffs);
    const leaving = new Set(people.filter((e) => e.leftOn && e.leftOn >= `${month}-01` && e.leftOn <= monthEnd(month)).map((e) => e.id));
    const due = leaving.size ? await this.loans.dueFor(tx, companyId, [...leaving], month, leaving) : new Map<string, DueInstallment[]>();
    return items.map((i) => {
      const p = profiles.get(i.e.id);
      const ptkp = PTKP_STATUSES.includes(i.e.ptkp as PtkpStatus) ? (i.e.ptkp as PtkpStatus) : 'TK/0';
      const inst = due.get(i.e.id) ?? [];
      const slip = irregularSlip({ items: [{ code: i.code, label: i.label, amount: i.amount.toString(), note: i.basis }], regularTaxable: regular.get(i.e.id) ?? '0', tax: { method: p?.taxMethod ?? 'GROSS', ptkp, hasNpwp: i.e.hasNpwp }, installments: inst.map((d) => ({ ref: d.ref, label: d.label, amount: d.amount })), tariffs });
      if (!regular.has(i.e.id)) slip.warnings.push('Gaji bulan ini belum ada — PPh dihitung dari selisih TER atas nol.');
      const checks: PayCheck[] = [];
      if (!i.e.bankAccount) checks.push('REKENING_KOSONG');
      if (leaving.has(i.e.id)) checks.push('KARYAWAN_KELUAR');
      if (slip.deferred.length) checks.push('CICILAN_DITUNDA');
      return { e: i.e, p: slip, checks, installments: inst, basis: i.basis };
    });
  }

  static thrTitle(holidayName: string, religions: Religion[]): string {
    return `THR ${holidayName} (${religions.map((r) => RELIGION_LABEL[r]).join(', ')})`;
  }
}
