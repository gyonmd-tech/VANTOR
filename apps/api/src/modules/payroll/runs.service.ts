import { Injectable } from '@nestjs/common';
import { clock, DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import {
  addDays,
  P,
  PAYROLL_DOC_TYPE,
  RUN_STATUS_LABEL,
  type AdjustmentInput,
  type PayCheck,
  type PayRunKind,
  type PayRunStatus,
  type RunCreateInput,
  type RunDetailDto,
  type RunDto,
  type BonusToMonthlyInput,
  type RunLineDto,
  type RunMetaDto,
  type RunTotalsDto,
} from '@vantor/contracts';
import { payslip, PTKP_STATUSES, type Payslip, type PayslipInput, type PtkpStatus } from '@vantor/payroll-core';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../platform/outbox/domain-event.js';
import type { Actor } from '../../platform/auth/actor.js';
import { ApprovalFacade } from '../core/approvals/public/approval.facade.js';
import { HrPayrollFacade, type PayrollEmployee } from '../hr/public/payroll.facade.js';
import { PayrollEvents, type PayrollBranchAmounts, type PayrollRunApprovedPayload } from './public/events.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollSettingsService, type EffectiveProfile, type GradeWithComponents } from './settings.service.js';
import { ensureDefaultRules } from './setup.js';
import { PayrollLoansService, type DueInstallment } from './loans.service.js';
import { PayrollIrregularService, type IrregularMeta } from './irregular.service.js';
import { payMonth, PayrollTaxService } from './tax.service.js';

type Db = Tx | PrismaService;
type RunRow = Prisma.PayRunGetPayload<object>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** Sealed per-person result of one run (PY-R01); `installments` = loan instalments considered (v0.12.2). */
export type LineData = {
  payslip: Payslip;
  previousNet: string | null;
  installments?: DueInstallment[];
};
type Ytd = {
  months: number;
  gross: Money;
  pension: Money;
  withheld: Money;
  priorNeto: Money;
  priorWithheld: Money;
};
type Attendance = {
  present: number;
  absent: number;
  lateMinutes: number;
  overtimeHours: number;
  workdays: number;
  paidLeave: number;
};

/** Last day of a YYYY-MM month. */
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return ymd(new Date(Date.UTC(y, m, 0)));
}

export function runLabel(kind: string, from: string, to: string, meta?: unknown): string {
  const m = meta as { title?: string } | null | undefined;
  if ((kind === 'THR' || kind === 'BONUS') && m?.title) return m.title;
  if (kind === 'THR') return `THR ${from}`;
  if (kind === 'BONUS') return `Bonus ${to}`;
  if (kind === 'BULANAN') return `${MONTHS[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`;
  return `Minggu ${from.slice(8, 10)}/${from.slice(5, 7)}–${to.slice(8, 10)}/${to.slice(5, 7)}/${to.slice(0, 4)}`;
}

/** Journal amounts of one payslip, split by account (ADR-041 §6). Debits = credits by construction. */
export function journalAmounts(p: Payslip): Omit<PayrollBranchAmounts, 'branchId'> {
  let salary = Money.zero();
  let overtime = Money.zero();
  let bonus = Money.zero();
  let taxAllowance = Money.zero();
  let bpjsEmployer = Money.zero();
  let pph21 = Money.zero();
  let bpjsPayable = Money.zero();
  let receivable = Money.zero();
  for (const l of p.lines) {
    const a = Money.of(l.amount);
    if (l.kind === 'EMPLOYER') {
      bpjsEmployer = bpjsEmployer.plus(a);
      bpjsPayable = bpjsPayable.plus(a);
    } else if (l.kind === 'EARNING') {
      if (l.code === 'LEMBUR') overtime = overtime.plus(a);
      else if (l.code === 'THR' || l.code.startsWith('BONUS')) bonus = bonus.plus(a);
      else if (l.code === 'TUNJ_PPH21') taxAllowance = taxAllowance.plus(a);
      else if (l.code === 'PPH21_LEBIH') pph21 = pph21.minus(a);
      else salary = salary.plus(a);
    } else if (l.code === 'PPH21') pph21 = pph21.plus(a);
    else if (l.code.startsWith('BPJS_')) bpjsPayable = bpjsPayable.plus(a);
    else if (l.code.startsWith('CICIL:')) receivable = receivable.plus(a);
    else salary = salary.minus(a); // attendance cuts and deduction adjustments lower the expense
  }
  const s = (m: Money) => m.toString();
  return { salary: s(salary), overtime: s(overtime), bonus: s(bonus), taxAllowance: s(taxAllowance), bpjsEmployer: s(bpjsEmployer), pph21: s(pph21), bpjsPayable: s(bpjsPayable), receivable: s(receivable), net: p.net };
}

/**
 * Payroll runs (spec P5–P7, C3): create a monthly run once HR has closed the month (PY-R02) or a weekly
 * run for daily workers, calculate every payslip with @vantor/payroll-core, flag lines for review, and
 * submit to the approval engine (C4). Amounts per person are sealed; totals are aggregates.
 */
@Injectable()
export class PayrollRunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly approvals: ApprovalFacade,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly settings: PayrollSettingsService,
    private readonly loans: PayrollLoansService,
    private readonly irregular: PayrollIrregularService,
    private readonly tax: PayrollTaxService,
  ) {}

  // ── Read ──
  async list(actor: Actor): Promise<RunDto[]> {
    const rows = await this.prisma.payRun.findMany({ where: { companyId: actor.companyId }, orderBy: [{ periodFrom: 'desc' }, { kind: 'asc' }], take: 60 });
    return rows.map((r, i) => this.dto(r, rows.slice(i + 1).find((x) => x.kind === r.kind && x.status !== 'DRAF') ?? null));
  }

  async get(actor: Actor, id: string, db: Db = this.prisma): Promise<RunDetailDto> {
    const run = await this.load(db, actor.companyId, id);
    const prev = await this.previousRun(db, run);
    const [lines, people] = await Promise.all([db.payRunLine.findMany({ where: { runId: id } }), this.hr.employees(actor.companyId, ymd(run.periodFrom), ymd(run.periodTo), db)]);
    const who = new Map(people.map((p) => [p.id, p]));
    const amounts = actor.permissions.has(P.payroll.amounts);
    const out: RunLineDto[] = lines.map((l) => {
      const d = this.crypto.open<LineData>(l.dataEnc);
      const e = who.get(l.employeeId);
      const att = l.attendance as Attendance;
      return {
        employeeId: l.employeeId,
        name: e?.name ?? '—',
        job: e?.positionName ?? '—',
        branchCode: e?.branchCode ?? '—',
        departmentName: e?.departmentName ?? '—',
        checks: l.checks as PayCheck[],
        checked: l.checked,
        attendance: { present: att.present, absent: att.absent, lateMinutes: att.lateMinutes, overtimeHours: att.overtimeHours },
        amounts: amounts
          ? { earnings: Money.of(d.payslip.net).plus(d.payslip.deductions).toString(), pph21: d.payslip.pph21, bpjsEmployee: d.payslip.bpjsEmployee, bpjsEmployer: d.payslip.bpjsEmployer, deductions: d.payslip.deductions, net: d.payslip.net, previousNet: d.previousNet }
          : null,
        lines: amounts ? d.payslip.lines : null,
        warnings: d.payslip.warnings,
      };
    });
    out.sort(
      (a, b) =>
        Number(b.checks.length > 0) - Number(a.checks.length > 0) || a.name.localeCompare(b.name),
    );
    if (run.status === 'DRAF' && db === this.prisma)
      await this.prisma.tx((tx) => ensureDefaultRules(tx, actor.companyId));
    const gaps = ['DRAF', 'MENUNGGU_PERSETUJUAN'].includes(run.status)
      ? await this.approvals.unstaffedLevels(
          db,
          actor.companyId,
          PAYROLL_DOC_TYPE,
          (run.totals as RunTotalsDto).net ?? null,
          null,
        )
      : [];
    const needsRecalc = await this.annualStale(db, run);
    return {
      ...this.dto(run, prev),
      lines: out,
      amountsVisible: amounts,
      approverGaps: gaps.map((g) => `Tahap ${g.level}: ${g.roleName}`),
      needsRecalc,
    };
  }

  private dto(r: RunRow, prev: RunRow | null): RunDto {
    return {
      id: r.id,
      no: r.no,
      kind: r.kind as PayRunKind,
      periodFrom: ymd(r.periodFrom),
      periodTo: ymd(r.periodTo),
      status: r.status as PayRunStatus,
      tariffVersion: r.tariffVersion,
      totals: r.totals as RunTotalsDto,
      previousNet: prev ? (prev.totals as RunTotalsDto).net : null,
      createdAt: r.createdAt.toISOString(),
      submittedAt: r.submittedAt?.toISOString() ?? null,
      approvedAt: r.approvedAt?.toISOString() ?? null,
      paidAt: r.paidAt?.toISOString() ?? null,
      rejectNote: r.rejectNote,
      meta:
        r.meta && r.kind !== 'BULANAN'
          ? (({ targetsEnc: _t, ...m }) => m as RunMetaDto)(r.meta as IrregularMeta)
          : null,
    };
  }

  async load(db: Db, companyId: string, id: string): Promise<RunRow> {
    const r = await db.payRun.findFirst({ where: { id, companyId } });
    if (!r) throw new DomainError('PAYROLL_RUN_NOT_FOUND', 'Siklus gaji tidak ditemukan.');
    return r;
  }

  private previousRun(db: Db, run: RunRow): Promise<RunRow | null> {
    return db.payRun.findFirst({ where: { companyId: run.companyId, kind: run.kind, periodFrom: { lt: run.periodFrom }, status: { not: 'DRAF' } }, orderBy: { periodFrom: 'desc' } });
  }

  private async lock(tx: Tx, companyId: string, id: string): Promise<RunRow> {
    await tx.$queryRaw`SELECT id FROM payroll.runs WHERE id = ${id}::uuid FOR UPDATE`;
    return this.load(tx, companyId, id);
  }

  private assertDraft(r: RunRow): void {
    if (r.status !== 'DRAF') throw new DomainError('PAYROLL_RUN_LOCKED_CONFLICT', `Siklus ${r.no} sudah ${RUN_STATUS_LABEL[r.status as PayRunStatus].toLowerCase()} — tidak bisa diubah.`);
  }

  // ── Create & calculate ──
  async create(actor: Actor, input: RunCreateInput): Promise<RunDetailDto> {
    if (input.kind === 'THR' || input.kind === 'BONUS') return this.createIrregular(actor, input);
    const from = input.kind === 'BULANAN' ? `${input.month}-01` : input.weekStart;
    const to = input.kind === 'BULANAN' ? monthEnd(input.month) : addDays(input.weekStart, 6);
    if (input.kind === 'BULANAN' && !(await this.hr.monthClosed(actor.companyId, input.month))) {
      throw new DomainError('PAYROLL_PERIOD_OPEN_CONFLICT', `Periode absensi ${runLabel('BULANAN', from, to)} belum ditutup HRD. Tutup periode dulu agar kehadiran final.`);
    }
    const no = input.kind === 'BULANAN' ? `GJ-${input.month}` : `GM-${from}`;
    const id = await this.prisma.tx(
      async (tx) => {
        if (await tx.payRun.findFirst({ where: { companyId: actor.companyId, kind: input.kind, periodFrom: day(from) } })) throw new DomainError('PAYROLL_RUN_DUPLICATE_PERIOD', `Siklus ${no} sudah ada.`);
        const runId = uuidv7();
        const tariffs = await this.settings.tariffsAt(actor.companyId, to, tx);
        await tx.payRun.create({ data: { id: runId, companyId: actor.companyId, no, kind: input.kind, periodFrom: day(from), periodTo: day(to), status: 'DRAF', tariffVersion: tariffs.version, totals: {}, createdBy: actor.userId } });
        await this.calculate(tx, actor.companyId, runId);
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'payroll.run', entityId: runId, after: { no } });
        return runId;
      },
      { timeoutMs: 60_000 },
    );
    return this.get(actor, id);
  }

  /** THR for one holiday (TB-R01: one per holiday) or a BONUS run from a rule (T4, T6). */
  private async createIrregular(actor: Actor, input: Extract<RunCreateInput, { kind: 'THR' | 'BONUS' }>): Promise<RunDetailDto> {
    const s = await this.settings.settings(actor.companyId);
    let meta: IrregularMeta;
    let periodFrom: string;
    let no: string;
    if (input.kind === 'THR') {
      const h = (await this.hr.holidays(actor.companyId, input.holidayDate, input.holidayDate))[0];
      if (!h) throw new DomainError('PAYROLL_THR_HOLIDAY_NOT_FOUND', 'Tanggal itu tidak ada di kalender libur HRD.');
      const religions = this.irregular.religionsFor(s.thr, h.name);
      if (!religions.length) throw new DomainError('PAYROLL_THR_HOLIDAY_UNKNOWN', `"${h.name}" bukan hari raya THR di pengaturan (kata kunci: ${s.thr.holidays.map((x) => x.keyword).join(', ')}).`);
      meta = { title: PayrollIrregularService.thrTitle(h.name, religions), holidayName: h.name, religions, payDate: input.payDate };
      periodFrom = input.holidayDate;
      no = `THR-${input.holidayDate}`;
    } else {
      if (input.to < input.from) throw new DomainError('PAYROLL_PERIOD_INVALID', 'Periode bonus tidak valid.');
      const rule = await this.irregular.rule(this.prisma, actor.companyId, input.ruleId);
      if (rule.kind === 'TARGET' && !input.targets.length) throw new DomainError('PAYROLL_BONUS_TARGETS_REQUIRED', 'Isi nilai target per orang.');
      meta = { title: `${rule.name} · ${input.from} – ${input.to}`, ruleId: rule.id, ruleName: rule.name, payDate: input.payDate, from: input.from, to: input.to, ...(input.targets.length ? { targetsEnc: this.crypto.seal(input.targets) } : {}) };
      periodFrom = input.payDate;
      const n = await this.prisma.payRun.count({ where: { companyId: actor.companyId, kind: 'BONUS', periodFrom: day(input.payDate) } });
      no = `BNS-${input.payDate}${n ? `-${n + 1}` : ''}`;
    }
    const id = await this.prisma.tx(
      async (tx) => {
        if (input.kind === 'THR' && (await tx.payRun.findFirst({ where: { companyId: actor.companyId, kind: 'THR', periodFrom: day(periodFrom) } }))) throw new DomainError('PAYROLL_RUN_DUPLICATE_PERIOD', `Siklus ${no} sudah ada.`);
        const runId = uuidv7();
        const tariffs = await this.settings.tariffsAt(actor.companyId, input.payDate, tx);
        await tx.payRun.create({ data: { id: runId, companyId: actor.companyId, no, kind: input.kind, periodFrom: day(periodFrom), periodTo: day(input.payDate), status: 'DRAF', tariffVersion: tariffs.version, totals: {}, meta: meta as Prisma.InputJsonValue, createdBy: actor.userId } });
        await this.calculate(tx, actor.companyId, runId);
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'payroll.run', entityId: runId, after: { no, kind: input.kind } });
        return runId;
      },
      { timeoutMs: 60_000 },
    );
    return this.get(actor, id);
  }

  /** T6: put a bonus rule's amounts into a draft monthly run as taxable adjustments (one recalculation). */
  async bonusToMonthly(actor: Actor, input: BonusToMonthlyInput): Promise<RunDetailDto> {
    await this.prisma.tx(
      async (tx) => {
        const r = await this.lock(tx, actor.companyId, input.runId);
        this.assertDraft(r);
        if (r.kind !== 'BULANAN') throw new DomainError('PAYROLL_RUN_KIND_CONFLICT', 'Bonus hanya bisa dimasukkan ke siklus bulanan.');
        const rule = await this.irregular.rule(tx, actor.companyId, input.ruleId);
        const { rows } = await this.irregular.bonusRows(tx, actor.companyId, rule, input.from, input.to, input.targets);
        const inRun = new Set((await tx.payRunLine.findMany({ where: { runId: r.id }, select: { employeeId: true } })).map((l) => l.employeeId));
        const take = rows.filter((x) => inRun.has(x.e.id));
        if (!take.length) throw new DomainError('PAYROLL_BONUS_EMPTY', 'Tidak ada karyawan di siklus ini yang mendapat bonus dari aturan tersebut.');
        await tx.payAdjustment.createMany({ data: take.map((x) => ({ id: uuidv7(), runId: r.id, employeeId: x.e.id, code: 'BONUS', label: rule.name.slice(0, 80), amountEnc: this.crypto.seal(x.amount.toString()), taxable: true, reason: `Bonus ${rule.name}: ${x.basis}`.slice(0, 200), createdBy: actor.userId })) });
        await this.calculate(tx, actor.companyId, r.id);
        await this.audit.record(tx, actor, { action: 'BONUS_TO_RUN', entity: 'payroll.run', entityId: r.id, after: { ruleId: rule.id, people: take.length } });
      },
      { timeoutMs: 60_000 },
    );
    return this.get(actor, input.runId);
  }

  async recalculate(actor: Actor, id: string): Promise<RunDetailDto> {
    await this.prisma.tx(
      async (tx) => {
        const r = await this.lock(tx, actor.companyId, id);
        this.assertDraft(r);
        await this.calculate(tx, actor.companyId, id);
        await this.audit.record(tx, actor, { action: 'RECALCULATE', entity: 'payroll.run', entityId: id, after: { no: r.no } });
      },
      { timeoutMs: 60_000 },
    );
    return this.get(actor, id);
  }

  /** (Re)computes every line of a draft run. Keeps a reviewer's tick when the flags did not change. */
  private async calculate(tx: Tx, companyId: string, runId: string): Promise<void> {
    const run = await this.load(tx, companyId, runId);
    if (run.kind === 'THR' || run.kind === 'BONUS') return this.calculateIrregular(tx, companyId, run);
    const from = ymd(run.periodFrom);
    const to = ymd(run.periodTo);
    const weekly = run.kind === 'MINGGUAN';
    const [rules, tariffs, grades, all] = await Promise.all([this.settings.settings(companyId, tx), this.settings.tariffsAt(companyId, to, tx), this.settings.gradeMap(companyId, tx), this.hr.employees(companyId, from, to, tx)]);
    const profiles = await this.settings.currentProfiles(tx, companyId, to, all.map((e) => e.id));
    const people = all.filter((e) => {
      const p = profiles.get(e.id);
      return p ? (p.frequency === 'WEEKLY') === weekly : (e.employmentType === 'HARIAN') === weekly;
    });
    const summary = await this.hr.summary(companyId, people, from, to, rules.workWeek);
    const adjustments = await tx.payAdjustment.findMany({ where: { runId } });
    const prev = await this.previousRun(tx, run);
    const prevNet = new Map<string, string>();
    if (prev)
      for (const l of await tx.payRunLine.findMany({ where: { runId: prev.id } }))
        prevNet.set(l.employeeId, this.crypto.open<LineData>(l.dataEnc).payslip.net);
    const { ytd, runIds: annualRuns } = !weekly
      ? await this.yearToDate(tx, companyId, run, people)
      : { ytd: new Map<string, Ytd>(), runIds: [] as string[] };
    const old = new Map(
      (await tx.payRunLine.findMany({ where: { runId } })).map((l) => [l.employeeId, l]),
    );
    await tx.payRunLine.deleteMany({ where: { runId } });

    const december = from.slice(5, 7) === '12';
    const leavingIds = new Set(people.filter((e) => !!e.leftOn && e.leftOn >= from && e.leftOn <= to).map((e) => e.id));
    // Loan instalments (v0.12.2): monthly runs, or the month's first weekly run for daily workers.
    const due = !weekly || Number(from.slice(8, 10)) <= 7 ? await this.loans.dueFor(tx, companyId, people.map((e) => e.id), to.slice(0, 7), leavingIds) : new Map<string, DueInstallment[]>();
    const chargeWeeklyBpjs = weekly && Number(from.slice(8, 10)) <= 7; // weekly workers: BPJS once a month, in the month's first week
    const rows: Prisma.PayRunLineCreateManyInput[] = [];
    const slips: { e: PayrollEmployee; p: Payslip; checks: PayCheck[] }[] = [];
    for (const e of people) {
      const s = summary.get(e.id)!;
      const profile = profiles.get(e.id) ?? null;
      const grade = profile ? (grades.get(profile.gradeId) ?? null) : null;
      const leaving = !!e.leftOn && e.leftOn >= from && e.leftOn <= to;
      const y = ytd.get(e.id);
      const input: PayslipInput = {
        frequency: weekly ? 'WEEKLY' : 'MONTHLY',
        workdays: s.workdays,
        employedWorkdays: s.employedWorkdays,
        ...this.components(profile, grade),
        attendance: { present: !weekly && !s.scheduled && rules.fullDaysWhenUnscheduled ? Math.max(0, s.employedWorkdays - s.absent - s.paidLeave) : s.present, absent: s.absent, lateMinutes: s.lateMinutes, overtime: s.overtime.map((o) => ({ hours: o.hours, kind: o.restDay ? 'REST_DAY' : 'WORKDAY' })) },
        // Someone leaving settles everything: no net floor for their last pay (L8).
        rules: {
          workWeek: rules.workWeek,
          absentDivisor: rules.absentDivisor,
          latePerMinute: Number(rules.latePerMinute),
          netFloorPct: leaving ? 0 : rules.netFloorPct,
        },
        tax: {
          method: profile?.taxMethod ?? 'GROSS',
          ptkp: PTKP_STATUSES.includes(e.ptkp as PtkpStatus) ? (e.ptkp as PtkpStatus) : 'TK/0',
          hasNpwp: e.hasNpwp,
        },
        bpjs: {
          enrol: profile?.bpjs,
          risk: profile?.bpjs.risk,
          charge: weekly ? chargeWeeklyBpjs : true,
        },
        adjustments: adjustments
          .filter((a) => a.employeeId === e.id)
          .map((a) => ({
            code: a.code,
            label: a.label,
            amount: this.crypto.open<string>(a.amountEnc),
            taxable: a.taxable,
          })),
        installments: (due.get(e.id) ?? []).map((d) => ({
          ref: d.ref,
          label: d.label,
          amount: d.amount,
        })),
        annual:
          !weekly && (december || leaving) && y
            ? {
                months: y.months,
                grossBefore: y.gross.toString(),
                pensionBefore: y.pension.toString(),
                withheldBefore: y.withheld.toString(),
                priorNeto: y.priorNeto.toString(),
                priorWithheld: y.priorWithheld.toString(),
              }
            : undefined,
        tariffs,
      };
      const p = payslip(input);
      if (!profile) p.warnings.unshift('Profil gaji belum diisi — gaji dihitung nol.');
      if (!e.ptkp) p.warnings.push('Status PTKP belum diisi — dihitung TK/0.');
      if (!weekly && !s.scheduled && rules.fullDaysWhenUnscheduled && profile) p.warnings.push('Tanpa jadwal di periode ini: tunjangan harian dihitung dari hari kerja kalender.');
      const previousNet = prevNet.get(e.id) ?? null;
      const checks = this.checks(e, p, profile, previousNet, from, to, rules.varianceAlertPct, rules.netFloorPct);
      const before = old.get(e.id);
      rows.push({
        runId,
        employeeId: e.id,
        branchId: e.branchId,
        departmentId: e.departmentId,
        dataEnc: this.crypto.seal<LineData>({ payslip: p, previousNet, installments: due.get(e.id) ?? [] }),
        attendance: { present: s.present, absent: s.absent, lateMinutes: s.lateMinutes, overtimeHours: s.overtime.reduce((a, o) => a + o.hours, 0), workdays: s.workdays, paidLeave: s.paidLeave } satisfies Attendance,
        checks,
        checked: !!before && before.checked && before.checks.join() === checks.join(),
      });
      slips.push({ e, p, checks });
    }
    if (rows.length) await tx.payRunLine.createMany({ data: rows });
    // TX-R04: remember which earlier runs the annual settlement used, to spot THR/bonus approved later.
    const settles = !weekly && (december || leavingIds.size > 0);
    await tx.payRun.update({
      where: { id: runId },
      data: {
        totals: this.totals(slips) as unknown as Prisma.InputJsonValue,
        calculatedAt: clock.now(),
        tariffVersion: tariffs.version,
        meta: (settles ? { annualRuns } : {}) as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * TX-R04: a December / leaving-month run is stale when the approved runs of the year that its annual
   * settlement should include differ from those it used (e.g. THR Natal approved after it was calculated).
   */
  async annualStale(db: Db, run: RunRow): Promise<string | null> {
    if (run.kind !== 'BULANAN') return null;
    const used = (run.meta as { annualRuns?: string[] } | null)?.annualRuns;
    if (!used) return null;
    const month = payMonth(run);
    const now = (
      await this.tax.yearRuns(db, run.companyId, Number(month.slice(0, 4)), month)
    ).filter((r) => r.id !== run.id && (r.kind !== 'BULANAN' || payMonth(r) < month));
    const added = now.filter((r) => !used.includes(r.id));
    const gone = used.filter((id) => !now.some((r) => r.id === id));
    if (!added.length && !gone.length) return null;
    const names = added.map((r) => runLabel(r.kind, ymd(r.periodFrom), ymd(r.periodTo), r.meta));
    return added.length
      ? `${names.join(', ')} disetujui sesudah siklus ini dihitung — hitung ulang agar pajak setahun lengkap.`
      : 'Ada siklus tahun ini yang berubah sesudah siklus ini dihitung — hitung ulang agar pajak setahun lengkap.';
  }

  private async calculateIrregular(tx: Tx, companyId: string, run: RunRow): Promise<void> {
    const tariffs = await this.settings.tariffsAt(companyId, ymd(run.periodTo), tx);
    const lines = await this.irregular.lines(tx, companyId, run, tariffs);
    const old = new Map((await tx.payRunLine.findMany({ where: { runId: run.id } })).map((l) => [l.employeeId, l]));
    await tx.payRunLine.deleteMany({ where: { runId: run.id } });
    if (lines.length)
      await tx.payRunLine.createMany({
        data: lines.map((x) => {
          const before = old.get(x.e.id);
          return { runId: run.id, employeeId: x.e.id, branchId: x.e.branchId, departmentId: x.e.departmentId, dataEnc: this.crypto.seal<LineData>({ payslip: x.p, previousNet: null, installments: x.installments }), attendance: { present: 0, absent: 0, lateMinutes: 0, overtimeHours: 0, workdays: 0, paidLeave: 0 }, checks: x.checks, checked: !!before && before.checked && before.checks.join() === x.checks.join() };
        }),
      });
    await tx.payRun.update({ where: { id: run.id }, data: { totals: this.totals(lines.map((x) => ({ e: x.e, p: x.p, checks: x.checks }))) as unknown as Prisma.InputJsonValue, calculatedAt: clock.now(), tariffVersion: tariffs.version } });
  }

  private components(profile: EffectiveProfile | null, grade: GradeWithComponents | null): Pick<PayslipInput, 'fixed' | 'perDay' | 'dailyWage'> {
    if (!profile || !grade) return { fixed: [], perDay: [] };
    const value = (code: string, base: string) => profile.amounts.overrides[code] ?? base;
    const fixed = grade.components
      .filter((c) => c.kind === 'FIXED')
      .map((c) => ({ code: c.code, label: c.label, amount: c.code === 'POKOK' ? (profile.amounts.basic ?? c.amount.toFixed(2)) : value(c.code, c.amount.toFixed(2)) }));
    if (profile.frequency === 'MONTHLY' && !fixed.some((c) => c.code === 'POKOK') && profile.amounts.basic) fixed.unshift({ code: 'POKOK', label: 'Gaji pokok', amount: profile.amounts.basic });
    const perDay = grade.components.filter((c) => c.kind === 'PER_DAY').map((c) => ({ code: c.code, label: c.label, perDay: value(c.code, c.amount.toFixed(2)) }));
    return { fixed: profile.frequency === 'WEEKLY' ? [] : fixed, perDay, dailyWage: profile.amounts.dailyWage ?? undefined };
  }

  private checks(e: PayrollEmployee, p: Payslip, profile: EffectiveProfile | null, previousNet: string | null, from: string, to: string, variancePct: number, floorPct: number): PayCheck[] {
    const out: PayCheck[] = [];
    const net = Money.of(p.net);
    if (previousNet && !Money.of(previousNet).isZero()) {
      const prev = Money.of(previousNet);
      const pct = net.minus(prev).raw.dividedBy(prev.raw).times(100).toNumber();
      if (pct > variancePct) out.push('SELISIH_NAIK');
      if (pct < -variancePct) out.push('SELISIH_TURUN');
    }
    if (!e.bankAccount) out.push('REKENING_KOSONG');
    const gross = net.plus(p.deductions);
    if (net.isNegative() || (!gross.isZero() && net.raw.lessThan(gross.percent(floorPct).raw))) out.push('BERSIH_RENDAH');
    if (e.joinDate >= from && e.joinDate <= to) out.push('KARYAWAN_BARU');
    if (e.leftOn && e.leftOn >= from && e.leftOn <= to) out.push('KARYAWAN_KELUAR');
    if (!profile) out.push('PROFIL_KOSONG');
    if (p.deferred.length) out.push('CICILAN_DITUNDA');
    return out;
  }

  /**
   * Taxable gross, pension and PPh 21 withheld earlier this year, plus earlier employers (annual settlement).
   * Counts salary runs of earlier months and THR/bonus paid up to this month (v0.12.4 R5, TD-82).
   */
  private async yearToDate(
    tx: Tx,
    companyId: string,
    run: RunRow,
    people: PayrollEmployee[],
  ): Promise<{ ytd: Map<string, Ytd>; runIds: string[] }> {
    const month = payMonth(run);
    const year = Number(month.slice(0, 4));
    const m = Number(month.slice(5, 7));
    const runs = (await this.tax.yearRuns(tx, companyId, year, month)).filter(
      (r) => r.id !== run.id && (r.kind !== 'BULANAN' || payMonth(r) < month),
    );
    const ids = people.map((p) => p.id);
    const [lines, prior] = await Promise.all([
      runs.length
        ? tx.payRunLine.findMany({
            where: { runId: { in: runs.map((r) => r.id) }, employeeId: { in: ids } },
          })
        : Promise.resolve([]),
      this.tax.priorFor(tx, companyId, ids, year),
    ]);
    const out = new Map<string, Ytd>();
    for (const e of people) {
      const joinMonth =
        e.joinDate.slice(0, 4) === String(year) ? Number(e.joinDate.slice(5, 7)) : 1;
      const p = prior.get(e.id) ?? [];
      out.set(e.id, {
        months: Math.max(1, m - joinMonth + 1),
        gross: Money.zero(),
        pension: Money.zero(),
        withheld: Money.zero(),
        priorNeto: Money.sum(p.map((x) => Money.of(x.neto))),
        priorWithheld: Money.sum(p.map((x) => Money.of(x.withheld))),
      });
    }
    for (const l of lines) {
      const y = out.get(l.employeeId)!;
      const p = this.crypto.open<LineData>(l.dataEnc).payslip;
      y.gross = y.gross.plus(p.taxableGross);
      y.pension = y.pension.plus(p.pensionContribution);
      y.withheld = y.withheld.plus(p.pph21);
    }
    return { ytd: out, runIds: runs.map((r) => r.id).sort() };
  }

  private totals(slips: { e: PayrollEmployee; p: Payslip; checks: PayCheck[] }[]): RunTotalsDto {
    const sum = (f: (p: Payslip) => string) => Money.sum(slips.map((s) => Money.of(f(s.p)))).toString();
    const gross = (p: Payslip) => Money.of(p.net).plus(p.deductions).toString();
    const byBranch = new Map<string, { branchId: string; branchCode: string; people: number; gross: Money; employerCost: Money }>();
    for (const s of slips) {
      const b = byBranch.get(s.e.branchId) ?? { branchId: s.e.branchId, branchCode: s.e.branchCode, people: 0, gross: Money.zero(), employerCost: Money.zero() };
      b.people += 1;
      b.gross = b.gross.plus(gross(s.p));
      b.employerCost = b.employerCost.plus(s.p.employerCost);
      byBranch.set(s.e.branchId, b);
    }
    return {
      people: slips.length,
      gross: sum(gross),
      net: sum((p) => p.net),
      pph21: sum((p) => p.pph21),
      bpjsEmployee: sum((p) => p.bpjsEmployee),
      bpjsEmployer: sum((p) => p.bpjsEmployer),
      overtime: sum((p) => p.lines.find((l) => l.code === 'LEMBUR')?.amount ?? '0'),
      employerCost: sum((p) => p.employerCost),
      flagged: slips.filter((s) => s.checks.length).length,
      byBranch: [...byBranch.values()].sort((a, b) => a.branchCode.localeCompare(b.branchCode)).map((b) => ({ ...b, gross: b.gross.toString(), employerCost: b.employerCost.toString() })),
    };
  }

  // ── Review ──
  async addAdjustment(actor: Actor, runId: string, input: AdjustmentInput): Promise<RunDetailDto> {
    await this.prisma.tx(
      async (tx) => {
        const r = await this.lock(tx, actor.companyId, runId);
        this.assertDraft(r);
        if (!(await tx.payRunLine.findUnique({ where: { runId_employeeId: { runId, employeeId: input.employeeId } } }))) throw new DomainError('PAYROLL_LINE_NOT_FOUND', 'Karyawan ini tidak ada di siklus.');
        if (Money.of(input.amount).isZero()) throw new DomainError('PAYROLL_ADJUSTMENT_ZERO', 'Jumlah tidak boleh nol.');
        const id = uuidv7();
        await tx.payAdjustment.create({ data: { id, runId, employeeId: input.employeeId, code: input.code, label: input.label, amountEnc: this.crypto.seal(input.amount), taxable: input.taxable, reason: input.reason, createdBy: actor.userId } });
        await this.calculate(tx, actor.companyId, runId);
        await this.audit.record(tx, actor, { action: 'ADJUST', entity: 'payroll.run', entityId: runId, after: { adjustmentId: id, employeeId: input.employeeId, code: input.code, taxable: input.taxable, reason: input.reason } });
      },
      { timeoutMs: 60_000 },
    );
    return this.get(actor, runId);
  }

  async removeAdjustment(actor: Actor, runId: string, adjustmentId: string): Promise<RunDetailDto> {
    await this.prisma.tx(
      async (tx) => {
        const r = await this.lock(tx, actor.companyId, runId);
        this.assertDraft(r);
        const n = await tx.payAdjustment.deleteMany({ where: { id: adjustmentId, runId } });
        if (!n.count) throw new DomainError('PAYROLL_ADJUSTMENT_NOT_FOUND', 'Penyesuaian tidak ditemukan.');
        await this.calculate(tx, actor.companyId, runId);
        await this.audit.record(tx, actor, { action: 'ADJUST_REMOVE', entity: 'payroll.run', entityId: runId, after: { adjustmentId } });
      },
      { timeoutMs: 60_000 },
    );
    return this.get(actor, runId);
  }

  async adjustments(actor: Actor, runId: string): Promise<{ id: string; employeeId: string; code: string; label: string; amount: string | null; taxable: boolean; reason: string; createdAt: string }[]> {
    await this.load(this.prisma, actor.companyId, runId);
    const rows = await this.prisma.payAdjustment.findMany({ where: { runId }, orderBy: { createdAt: 'asc' } });
    const amounts = actor.permissions.has(P.payroll.amounts);
    return rows.map((a) => ({ id: a.id, employeeId: a.employeeId, code: a.code, label: a.label, amount: amounts ? this.crypto.open<string>(a.amountEnc) : null, taxable: a.taxable, reason: a.reason, createdAt: a.createdAt.toISOString() }));
  }

  /** A reviewer ticks a flagged line as checked (PY-R03: flagged lines must be checked before submit). */
  async check(actor: Actor, runId: string, employeeId: string, checked: boolean): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const r = await this.lock(tx, actor.companyId, runId);
      this.assertDraft(r);
      const n = await tx.payRunLine.updateMany({ where: { runId, employeeId }, data: { checked } });
      if (!n.count) throw new DomainError('PAYROLL_LINE_NOT_FOUND', 'Karyawan ini tidak ada di siklus.');
      await this.audit.record(tx, actor, { action: checked ? 'CHECK' : 'UNCHECK', entity: 'payroll.run_line', entityId: runId, after: { employeeId } });
    });
  }

  async remove(actor: Actor, runId: string): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const r = await this.lock(tx, actor.companyId, runId);
      this.assertDraft(r);
      await tx.payRun.delete({ where: { id: runId } });
      await this.audit.record(tx, actor, { action: 'DELETE', entity: 'payroll.run', entityId: runId, before: { no: r.no } });
    });
  }

  // ── Approval (C4, ADR-010) ──
  async submit(actor: Actor, runId: string): Promise<RunDetailDto> {
    await this.prisma.tx(async (tx) => {
      const r = await this.lock(tx, actor.companyId, runId);
      this.assertDraft(r);
      const lines = await tx.payRunLine.findMany({ where: { runId }, select: { checks: true, checked: true } });
      if (!lines.length) throw new DomainError('PAYROLL_RUN_EMPTY', 'Siklus ini tidak punya karyawan.');
      const open = lines.filter((l) => l.checks.length && !l.checked).length;
      if (open)
        throw new DomainError(
          'PAYROLL_RUN_UNCHECKED_CONFLICT',
          `${open} baris bertanda belum dicek. Cek semua baris bertanda sebelum mengajukan.`,
        );
      const stale = await this.annualStale(tx, r);
      if (stale) throw new DomainError('PAYROLL_RUN_STALE_CONFLICT', stale);
      const t = r.totals as RunTotalsDto;
      await ensureDefaultRules(tx, actor.companyId); // a level whose role appeared after setup (fresh installs)
      await tx.payRun.update({ where: { id: runId }, data: { status: 'MENUNGGU_PERSETUJUAN', submittedBy: actor.userId, submittedAt: clock.now(), rejectNote: null } });
      const res = await this.approvals.submit(tx, actor, {
        docType: PAYROLL_DOC_TYPE,
        docId: runId,
        docNo: r.no,
        amount: t.net,
        branchId: null,
        summary: {
          title: r.kind === 'THR' || r.kind === 'BONUS' ? runLabel(r.kind, ymd(r.periodFrom), ymd(r.periodTo), r.meta) : `Gaji ${runLabel(r.kind, ymd(r.periodFrom), ymd(r.periodTo))}`,
          lines: [
            { label: 'Karyawan', value: String(t.people) },
            { label: 'Gaji bersih', value: Money.of(t.net).format() },
            { label: 'Biaya perusahaan', value: Money.of(t.employerCost).format() },
          ],
        },
      });
      await this.audit.record(tx, actor, { action: 'SUBMIT', entity: 'payroll.run', entityId: runId, after: { no: r.no, approval: res.status } });
      if (res.status === 'AUTO_APPROVED') await this.approve(tx, actor, runId);
    });
    return this.get(actor, runId);
  }

  /** Approved: the run is locked and the accrual journal is published. Idempotent. */
  async approve(tx: Tx, actor: Actor, runId: string): Promise<void> {
    const r = await this.lock(tx, actor.companyId, runId);
    if (r.status !== 'MENUNGGU_PERSETUJUAN') return;
    await tx.payRun.update({ where: { id: runId }, data: { status: 'DISETUJUI', approvedAt: clock.now() } });
    const lines = await tx.payRunLine.findMany({ where: { runId } });
    // Loan instalments taken by this run (LN-R04).
    for (const l of lines) {
      const d = this.crypto.open<LineData>(l.dataEnc);
      if (!d.installments?.length) continue;
      const taken = d.payslip.lines.filter((x) => x.code.startsWith('CICIL:')).map((x) => ({ ref: x.code.slice(6), amount: x.amount }));
      await this.loans.recordTaken(tx, runId, ymd(r.periodTo).slice(0, 7), taken, d.installments);
    }
    const deptNames = new Map((await this.hr.employees(actor.companyId, ymd(r.periodFrom), ymd(r.periodTo), tx)).map((e) => [e.departmentId, e.departmentName]));
    const byKey = new Map<string, PayrollBranchAmounts>();
    for (const l of lines) {
      const a = journalAmounts(this.crypto.open<LineData>(l.dataEnc).payslip);
      const key = `${l.branchId}|${l.departmentId}`;
      const b = byKey.get(key);
      const sum = b ? (Object.fromEntries(Object.keys(a).map((k) => [k, Money.of(b[k as keyof typeof a] as string).plus(a[k as keyof typeof a] as string).toString()])) as typeof a) : a;
      byKey.set(key, { branchId: l.branchId, departmentName: deptNames.get(l.departmentId) ?? '—', ...sum });
    }
    await this.outbox.add(
      tx,
      makeEvent<PayrollRunApprovedPayload>(actor, {
        type: PayrollEvents.RunApproved,
        aggregate: { type: 'PayRun', id: runId, documentNo: r.no },
        summary: { people: (r.totals as RunTotalsDto).people },
        payload: { runId, runNo: r.no, date: ymd(r.periodTo), byBranch: [...byKey.values()] },
      }),
    );
    await this.audit.record(tx, actor, { action: 'APPROVE', entity: 'payroll.run', entityId: runId, after: { no: r.no } });
  }

  async reject(tx: Tx, actor: Actor, runId: string, note: string | null): Promise<void> {
    const n = await tx.payRun.updateMany({ where: { id: runId, companyId: actor.companyId, status: 'MENUNGGU_PERSETUJUAN' }, data: { status: 'DRAF', rejectNote: note?.slice(0, 300) ?? 'Ditolak' } });
    if (n.count) await this.audit.record(tx, actor, { action: 'REJECT', entity: 'payroll.run', entityId: runId, after: { note } });
  }

  /** The request was withdrawn in the shared Approval inbox: the run is a draft again. Idempotent. */
  async backToDraft(tx: Tx, actor: Actor, runId: string): Promise<void> {
    const n = await tx.payRun.updateMany({ where: { id: runId, companyId: actor.companyId, status: 'MENUNGGU_PERSETUJUAN' }, data: { status: 'DRAF', submittedAt: null, submittedBy: null } });
    if (n.count) await this.audit.record(tx, actor, { action: 'WITHDRAW', entity: 'payroll.run', entityId: runId, after: { via: 'approvals' } });
  }

  /** The preparer pulls a run back from approval (also repairs a run whose request was cancelled in the inbox). */
  async withdraw(actor: Actor, runId: string): Promise<RunDetailDto> {
    await this.prisma.tx(async (tx) => {
      const r = await this.lock(tx, actor.companyId, runId);
      if (r.status !== 'MENUNGGU_PERSETUJUAN') throw new DomainError('PAYROLL_RUN_NOT_PENDING_CONFLICT', 'Siklus ini tidak sedang menunggu persetujuan.');
      await this.approvals.cancel(tx, actor, PAYROLL_DOC_TYPE, runId);
      await tx.payRun.update({ where: { id: runId }, data: { status: 'DRAF', submittedAt: null, submittedBy: null } });
      await this.audit.record(tx, actor, { action: 'WITHDRAW', entity: 'payroll.run', entityId: runId, after: { no: r.no } });
    });
    return this.get(actor, runId);
  }

  async close(actor: Actor, runId: string): Promise<RunDetailDto> {
    await this.prisma.tx(async (tx) => {
      const r = await this.lock(tx, actor.companyId, runId);
      if (r.status !== 'DIBAYAR') throw new DomainError('PAYROLL_RUN_NOT_PAID_CONFLICT', 'Siklus baru bisa ditutup setelah semua gaji dibayar.');
      await tx.payRun.update({ where: { id: runId }, data: { status: 'DITUTUP', closedAt: clock.now() } });
      await this.audit.record(tx, actor, { action: 'CLOSE', entity: 'payroll.run', entityId: runId, after: { no: r.no } });
    });
    return this.get(actor, runId);
  }
}
