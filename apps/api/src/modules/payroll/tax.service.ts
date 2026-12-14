import { Injectable } from '@nestjs/common';
import { clock, DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import {
  A1_FIELDS,
  P,
  type A1DetailDto,
  type A1FormDto,
  type A1ListDto,
  type A1SlipDto,
  type MyTaxSlipDto,
  type Pph21MonthDto,
  type Pph21RowDto,
  type PriorIncomeDto,
  type PriorIncomeInput,
  type TaxIssuesDto,
  type TaxSettingsDto,
  type TaxSettingsInput,
} from '@vantor/contracts';
import {
  a1Gross,
  addA1Gross,
  defaultSlipPrefix,
  emptyA1Gross,
  form1721A1,
  monthsInYear,
  PTKP_STATUSES,
  slipNumber,
  TAX_ISSUE_LABEL,
  taxIssues,
  terCategory,
  type A1Form,
  type PriorEmployer,
  type PtkpStatus,
} from '@vantor/payroll-core';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { HrPayrollFacade, type PayrollEmployee } from '../hr/public/payroll.facade.js';
import { OrganizationFacade } from '../core/organization/public/organization.facade.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollSettingsService } from './settings.service.js';
import type { Payslip } from '@vantor/payroll-core';

/** Sealed per-person run line (same shape as runs.service LineData; local to avoid a cycle). */
type LineData = { payslip: Payslip };

type Db = Tx | PrismaService;
type RunRow = Prisma.PayRunGetPayload<object>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
/** Runs whose amounts count (TX-R01): approved or later. */
export const APPROVED = ['DISETUJUI', 'DIBAYAR_SEBAGIAN', 'DIBAYAR', 'DITUTUP'];
/** Kinds that belong to the tax files of permanent staff (pegawai tetap). Weekly/daily workers use BP21 (out of scope). */
const TAX_KINDS = ['BULANAN', 'THR', 'BONUS'];

/** The month a run's money reaches people: THR/BONUS on their pay date (periodTo), salary in its own month. */
export const payMonth = (r: { kind: string; periodFrom: Date; periodTo: Date }) =>
  ymd(r.kind === 'THR' || r.kind === 'BONUS' ? r.periodTo : r.periodFrom).slice(0, 7);

type Signer = { name: string; id: string; title: string };
type PriorData = {
  employer: string;
  npwp: string | null;
  fromMonth: number;
  toMonth: number;
  neto: string;
  withheld: string;
  slipNo: string | null;
};
type SlipData = {
  form: A1Form;
  months: { from: number; to: number };
  employee: A1DetailDto['employee'] & { code: string; branchCode: string };
  withholder: A1DetailDto['withholder'];
};

/**
 * v0.12.4 tax side of Penggajian: the withholder identity (R1), the completeness check (R2, TX-R03), PPh 21
 * masa (R3), 1721-A1 issue/revision (R4, TX-R02), earlier employers (R6). Amounts and identities are
 * sealed (TX-R05); per-person reads by HR are written to the audit log.
 */
@Injectable()
export class PayrollTaxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly org: OrganizationFacade,
    private readonly settings: PayrollSettingsService,
  ) {}

  private amounts(actor: Actor): boolean {
    return actor.permissions.has(P.payroll.amounts);
  }
  private needAmounts(actor: Actor): void {
    if (!this.amounts(actor))
      throw new DomainError(
        'PAYROLL_AMOUNTS_FORBIDDEN',
        'Peran Anda tidak boleh melihat nominal gaji dan pajak.',
      );
  }

  // ─── R1 withholder ───

  private async branches(
    db: Db,
    companyId: string,
  ): Promise<{ id: string; code: string; name: string }[]> {
    const ids = await this.org.branchIdsByCode(db, companyId);
    const contacts = await this.org.branchContacts(db, companyId, [...ids.values()]);
    return [...contacts.values()]
      .map((b) => ({ id: b.id, code: b.code, name: b.name }))
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  async getSettings(actor: Actor, db: Db = this.prisma): Promise<TaxSettingsDto> {
    const year = Number(clock.now().toISOString().slice(0, 4));
    const [row, nitku, branches, numbering] = await Promise.all([
      db.payTaxSetting.findUnique({ where: { companyId: actor.companyId } }),
      db.payTaxBranch.findMany({ where: { companyId: actor.companyId } }),
      this.branches(db, actor.companyId),
      db.payTaxNumbering.findUnique({
        where: { companyId_year: { companyId: actor.companyId, year } },
      }),
    ]);
    const n = numbering ?? { year, prefix: defaultSlipPrefix(year), lastSeq: 0 };
    return {
      npwp: row?.npwp ?? null,
      signer: row?.signerEnc ? this.crypto.open<Signer>(row.signerEnc) : null,
      branches: branches.map((b) => ({
        branchId: b.id,
        code: b.code,
        name: b.name,
        nitku: nitku.find((x) => x.branchId === b.id)?.nitku ?? null,
      })),
      numbering: {
        year: n.year,
        prefix: n.prefix,
        lastSeq: n.lastSeq,
        next: slipNumber(n.prefix, n.lastSeq + 1),
      },
    };
  }

  async putSettings(actor: Actor, input: TaxSettingsInput): Promise<TaxSettingsDto> {
    return this.prisma.tx(async (tx) => {
      const known = new Set((await this.branches(tx, actor.companyId)).map((b) => b.id));
      if (input.branches.some((b) => !known.has(b.branchId)))
        throw new DomainError('PAYROLL_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
      const signerEnc = input.signer
        ? this.crypto.seal<Signer>({
            name: input.signer.name,
            id: input.signer.id,
            title: input.signer.title ?? '',
          })
        : null;
      await tx.payTaxSetting.upsert({
        where: { companyId: actor.companyId },
        create: { companyId: actor.companyId, npwp: input.npwp, signerEnc },
        update: { npwp: input.npwp, signerEnc, updatedAt: clock.now() },
      });
      for (const b of input.branches) {
        if (b.nitku)
          await tx.payTaxBranch.upsert({
            where: { branchId: b.branchId },
            create: { branchId: b.branchId, companyId: actor.companyId, nitku: b.nitku },
            update: { nitku: b.nitku },
          });
        else
          await tx.payTaxBranch.deleteMany({
            where: { branchId: b.branchId, companyId: actor.companyId },
          });
      }
      if (input.numbering) {
        const { year, prefix, lastSeq } = input.numbering;
        const cur = await tx.payTaxNumbering.findUnique({
          where: { companyId_year: { companyId: actor.companyId, year } },
        });
        if (cur && lastSeq < cur.lastSeq)
          throw new DomainError(
            'PAYROLL_TAX_NUMBER_BACKWARDS_CONFLICT',
            `Nomor urut tidak boleh mundur (sudah terpakai sampai ${cur.lastSeq}).`,
          );
        if (
          cur &&
          prefix !== cur.prefix &&
          (await tx.payTaxSlip.count({ where: { companyId: actor.companyId, year } }))
        )
          throw new DomainError(
            'PAYROLL_TAX_PREFIX_LOCKED_CONFLICT',
            'Awalan nomor tidak bisa diubah setelah bukti potong tahun ini terbit.',
          );
        await tx.payTaxNumbering.upsert({
          where: { companyId_year: { companyId: actor.companyId, year } },
          create: { companyId: actor.companyId, year, prefix, lastSeq },
          update: { prefix, lastSeq },
        });
      }
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'payroll.tax_settings',
        entityId: actor.companyId,
        after: {
          npwp: !!input.npwp,
          signer: !!input.signer,
          branches: input.branches.filter((b) => b.nitku).length,
          numbering: input.numbering ?? null,
        },
      });
      return this.getSettings(actor, tx);
    });
  }

  // ─── R6 earlier employers ───

  async priorList(actor: Actor, employeeId: string, year: number): Promise<PriorIncomeDto[]> {
    const rows = await this.prisma.payPriorIncome.findMany({
      where: { companyId: actor.companyId, employeeId, year },
      orderBy: { createdAt: 'asc' },
    });
    const show = this.amounts(actor);
    return rows.map((r) => {
      const d = this.crypto.open<PriorData>(r.dataEnc);
      return {
        id: r.id,
        employeeId: r.employeeId,
        year: r.year,
        employer: d.employer,
        npwp: d.npwp,
        fromMonth: d.fromMonth,
        toMonth: d.toMonth,
        slipNo: d.slipNo,
        neto: show ? d.neto : null,
        withheld: show ? d.withheld : null,
      };
    });
  }

  async priorAdd(actor: Actor, input: PriorIncomeInput): Promise<PriorIncomeDto[]> {
    this.needAmounts(actor);
    const emp = (
      await this.hr.employees(actor.companyId, `${input.year}-01-01`, `${input.year}-12-31`)
    ).find((e) => e.id === input.employeeId);
    if (!emp)
      throw new DomainError('PAYROLL_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan di tahun itu.');
    const join = monthsInYear(input.year, emp.joinDate, emp.leftOn);
    if (input.toMonth >= join.from && emp.joinDate.slice(0, 4) === String(input.year))
      throw new DomainError(
        'PAYROLL_PRIOR_OVERLAP_CONFLICT',
        `Masa di pemberi kerja sebelumnya harus sebelum bulan masuk (${join.from}).`,
      );
    await this.prisma.tx(async (tx) => {
      const id = uuidv7();
      const data: PriorData = {
        employer: input.employer,
        npwp: input.npwp,
        fromMonth: input.fromMonth,
        toMonth: input.toMonth,
        neto: input.neto,
        withheld: input.withheld,
        slipNo: input.slipNo,
      };
      await tx.payPriorIncome.create({
        data: {
          id,
          companyId: actor.companyId,
          employeeId: input.employeeId,
          year: input.year,
          dataEnc: this.crypto.seal(data),
          createdBy: actor.userId,
        },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'payroll.prior_income',
        entityId: id,
        after: { employeeId: input.employeeId, year: input.year },
      });
    });
    return this.priorList(actor, input.employeeId, input.year);
  }

  async priorDelete(actor: Actor, id: string): Promise<void> {
    this.needAmounts(actor);
    await this.prisma.tx(async (tx) => {
      const r = await tx.payPriorIncome.findFirst({ where: { id, companyId: actor.companyId } });
      if (!r) throw new DomainError('PAYROLL_PRIOR_NOT_FOUND', 'Data tidak ditemukan.');
      await tx.payPriorIncome.delete({ where: { id } });
      await this.audit.record(tx, actor, {
        action: 'DELETE',
        entity: 'payroll.prior_income',
        entityId: id,
        before: { employeeId: r.employeeId, year: r.year },
      });
    });
  }

  /** Earlier employers per employee for the final-month settlement and 1721-A1. */
  async priorFor(
    db: Db,
    companyId: string,
    ids: string[],
    year: number,
  ): Promise<Map<string, PriorEmployer[]>> {
    const out = new Map<string, PriorEmployer[]>();
    if (!ids.length) return out;
    for (const r of await db.payPriorIncome.findMany({
      where: { companyId, year, employeeId: { in: ids } },
    })) {
      const d = this.crypto.open<PriorData>(r.dataEnc);
      out.set(r.employeeId, [
        ...(out.get(r.employeeId) ?? []),
        { neto: d.neto, withheld: d.withheld },
      ]);
    }
    return out;
  }

  // ─── year runs ───

  /** Approved salary/THR/bonus runs whose pay month is in `year` (and ≤ `uptoMonth` when given). */
  async yearRuns(db: Db, companyId: string, year: number, uptoMonth?: string): Promise<RunRow[]> {
    const runs = await db.payRun.findMany({
      where: {
        companyId,
        kind: { in: TAX_KINDS },
        status: { in: APPROVED },
        OR: [
          { periodFrom: { gte: day(`${year}-01-01`), lte: day(`${year}-12-31`) } },
          { periodTo: { gte: day(`${year}-01-01`), lte: day(`${year}-12-31`) } },
        ],
      },
      orderBy: { periodFrom: 'asc' },
    });
    return runs.filter(
      (r) => payMonth(r).startsWith(`${year}-`) && (!uptoMonth || payMonth(r) <= uptoMonth),
    );
  }

  // ─── R2 completeness ───

  async issues(
    actor: Actor,
    year: number,
    month?: string,
    branchId?: string,
  ): Promise<TaxIssuesDto> {
    const runs = await this.yearRuns(this.prisma, actor.companyId, year, month);
    const inScope = month ? runs.filter((r) => payMonth(r) === month) : runs;
    const ids = [
      ...new Set(
        (
          await this.prisma.payRunLine.findMany({
            where: { runId: { in: inScope.map((r) => r.id) }, ...(branchId ? { branchId } : {}) },
            select: { employeeId: true },
          })
        ).map((l) => l.employeeId),
      ),
    ];
    return this.issuesFor(this.prisma, actor.companyId, year, ids);
  }

  private async issuesFor(
    db: Db,
    companyId: string,
    year: number,
    ids: string[],
  ): Promise<TaxIssuesDto> {
    const [setting, nitku, branches, employees, idents] = await Promise.all([
      db.payTaxSetting.findUnique({ where: { companyId } }),
      db.payTaxBranch.findMany({ where: { companyId } }),
      this.branches(db, companyId),
      this.hr.employees(companyId, `${year}-01-01`, `${year}-12-31`, db),
      this.hr.taxIdentities(companyId, ids, db),
    ]);
    const signer = setting?.signerEnc ? this.crypto.open<Signer>(setting.signerEnc) : null;
    const people = employees.filter((e) => ids.includes(e.id));
    const list = taxIssues({
      withholder: {
        npwp: setting?.npwp ?? null,
        signerName: signer?.name ?? null,
        signerId: signer?.id ?? null,
      },
      branches: branches.map((b) => ({
        id: b.id,
        nitku: nitku.find((x) => x.branchId === b.id)?.nitku ?? null,
      })),
      employees: people.map((e) => ({
        id: e.id,
        branchId: e.branchId,
        nik: idents.get(e.id)?.nik ?? null,
        ptkp: e.ptkp,
        joinDate: e.joinDate,
      })),
    });
    return {
      ready: list.length === 0,
      issues: list.map((i) => {
        const e = i.employeeId ? people.find((p) => p.id === i.employeeId) : undefined;
        return {
          code: i.code,
          label: TAX_ISSUE_LABEL[i.code],
          employeeId: i.employeeId,
          employeeName: e?.name ?? null,
          branchCode: i.branchId ? (branches.find((b) => b.id === i.branchId)?.code ?? null) : null,
        };
      }),
    };
  }

  async assertReady(db: Db, companyId: string, year: number, ids: string[]): Promise<void> {
    const r = await this.issuesFor(db, companyId, year, ids);
    if (!r.ready)
      throw new DomainError(
        'PAYROLL_TAX_DATA_INCOMPLETE',
        `Data pajak belum lengkap (${r.issues.length}): ${r.issues
          .slice(0, 3)
          .map((i) => (i.employeeName ? `${i.employeeName} — ${i.label}` : i.label))
          .join('; ')}${r.issues.length > 3 ? '; …' : ''}.`,
      );
  }

  // ─── R3 PPh 21 masa ───

  /** `branchId`: one branch (NITKU) only — a file per place of business. */
  async pph21Month(actor: Actor, month: string, branchId?: string): Promise<Pph21MonthDto> {
    const year = Number(month.slice(0, 4));
    const runs = (await this.yearRuns(this.prisma, actor.companyId, year, month)).filter(
      (r) => payMonth(r) === month,
    );
    const [lines, employees, profiles, nitku, branches] = await Promise.all([
      this.prisma.payRunLine.findMany({
        where: { runId: { in: runs.map((r) => r.id) }, ...(branchId ? { branchId } : {}) },
      }),
      this.hr.employees(actor.companyId, `${month}-01`, `${month}-28`),
      this.settings.currentProfiles(this.prisma, actor.companyId, `${month}-28`),
      this.prisma.payTaxBranch.findMany({ where: { companyId: actor.companyId } }),
      this.branches(this.prisma, actor.companyId),
    ]);
    const show = this.amounts(actor);
    const byEmp = new Map<
      string,
      { gross: Money; pph: Money; annual: boolean; rate: number | null; branchId: string }
    >();
    for (const l of lines) {
      const run = runs.find((r) => r.id === l.runId)!;
      const p = this.crypto.open<LineData>(l.dataEnc).payslip;
      const x = byEmp.get(l.employeeId) ?? {
        gross: Money.zero(),
        pph: Money.zero(),
        annual: false,
        rate: null,
        branchId: l.branchId,
      };
      x.gross = x.gross.plus(p.taxableGross);
      x.pph = x.pph.plus(p.pph21);
      if (run.kind === 'BULANAN') {
        x.annual = p.pph21Rate === null;
        x.rate = p.pph21Rate;
      }
      byEmp.set(l.employeeId, x);
    }
    const allEmp = employees.length
      ? employees
      : await this.hr.employees(actor.companyId, `${year}-01-01`, `${year}-12-31`);
    const rows: Pph21RowDto[] = [...byEmp.entries()]
      .map(([id, x]) => {
        const e = allEmp.find((p) => p.id === id);
        const ptkp = e?.ptkp ?? 'TK/0';
        const cat = PTKP_STATUSES.includes(ptkp as PtkpStatus)
          ? terCategory(ptkp as PtkpStatus)
          : 'A';
        return {
          employeeId: id,
          code: e?.code ?? '—',
          name: e?.name ?? '—',
          branchCode: e?.branchCode ?? '—',
          ptkp,
          method: profiles.get(id)?.taxMethod ?? 'GROSS',
          gross: show ? x.gross.toString() : null,
          pph21: show ? x.pph.toString() : null,
          rate: x.annual
            ? 'Pasal 17 (setahun)'
            : x.rate === null
              ? 'Selisih TER'
              : `TER ${cat} ${String(x.rate).replace('.', ',')}%`,
          annual: x.annual,
        } satisfies Pph21RowDto;
      })
      .sort((a, b) => a.branchCode.localeCompare(b.branchCode) || a.name.localeCompare(b.name));
    const byBranch = new Map<string, { people: number; pph: Money }>();
    for (const x of byEmp.values()) {
      const b = byBranch.get(x.branchId) ?? { people: 0, pph: Money.zero() };
      b.people += 1;
      b.pph = b.pph.plus(x.pph);
      byBranch.set(x.branchId, b);
    }
    const total = Money.sum([...byEmp.values()].map((x) => x.pph));
    return {
      month,
      rows,
      totals: {
        people: rows.length,
        gross: show ? Money.sum([...byEmp.values()].map((x) => x.gross)).toString() : null,
        pph21: show ? total.toString() : null,
      },
      byBranch: [...byBranch.entries()].map(([id, b]) => ({
        branchCode: branches.find((x) => x.id === id)?.code ?? '—',
        nitku: nitku.find((x) => x.branchId === id)?.nitku ?? null,
        people: b.people,
        pph21: show ? b.pph.toString() : null,
      })),
      runs: runs.map((r) => r.no),
      amountsVisible: show,
    };
  }

  /** Rows for the Coretax BPMP template (one per employee for the month). Requires clean data (TX-R03). */
  async bpmpRows(actor: Actor, month: string, branchId?: string) {
    this.needAmounts(actor);
    const m = await this.pph21Month(actor, month, branchId);
    if (!m.rows.length)
      throw new DomainError('PAYROLL_TAX_NOTHING', 'Tidak ada PPh 21 yang disetujui di bulan ini.');
    const year = Number(month.slice(0, 4));
    await this.assertReady(
      this.prisma,
      actor.companyId,
      year,
      m.rows.map((r) => r.employeeId),
    );
    const [idents, setting, nitku, employees] = await Promise.all([
      this.hr.taxIdentities(
        actor.companyId,
        m.rows.map((r) => r.employeeId),
      ),
      this.prisma.payTaxSetting.findUnique({ where: { companyId: actor.companyId } }),
      this.prisma.payTaxBranch.findMany({ where: { companyId: actor.companyId } }),
      this.hr.employees(actor.companyId, `${month}-01`, `${month}-28`),
    ]);
    await this.audit.record(this.prisma, actor, {
      action: 'EXPORT',
      entity: 'payroll.bpmp',
      entityId: actor.companyId,
      after: { month, people: m.rows.length },
    });
    return {
      npwp: setting!.npwp!,
      rows: m.rows.map((r) => {
        const e = employees.find((x) => x.id === r.employeeId);
        return {
          ...r,
          nik: idents.get(r.employeeId)!.nik!,
          position: e?.positionName ?? '',
          nitku: nitku.find((x) => x.branchId === e?.branchId)?.nitku ?? '',
        };
      }),
    };
  }

  // ─── R4 1721-A1 ───

  /** Year totals per employee from approved runs (optionally only some employees). */
  private async yearTotals(db: Db, companyId: string, year: number, ids?: string[]) {
    const runs = await this.yearRuns(db, companyId, year);
    const lines = runs.length
      ? await db.payRunLine.findMany({
          where: {
            runId: { in: runs.map((r) => r.id) },
            ...(ids ? { employeeId: { in: ids } } : {}),
          },
        })
      : [];
    const out = new Map<
      string,
      { gross: ReturnType<typeof emptyA1Gross>; pension: Money; withheld: Money; lastRunId: string }
    >();
    for (const r of runs) {
      for (const l of lines.filter((x) => x.runId === r.id)) {
        const p = this.crypto.open<LineData>(l.dataEnc).payslip;
        const t = out.get(l.employeeId) ?? {
          gross: emptyA1Gross(),
          pension: Money.zero(),
          withheld: Money.zero(),
          lastRunId: r.id,
        };
        t.gross = addA1Gross(t.gross, a1Gross(p));
        t.pension = t.pension.plus(p.pensionContribution);
        t.withheld = t.withheld.plus(p.pph21);
        t.lastRunId = r.id;
        out.set(l.employeeId, t);
      }
    }
    return { runs, totals: out };
  }

  /** Who should have a 1721-A1 for `year`: December salary approved, or left in the year with a final salary run. */
  private dueFor(
    runs: RunRow[],
    employees: PayrollEmployee[],
    linesByRun: Map<string, Set<string>>,
    year: number,
  ): Map<string, string> {
    const due = new Map<string, string>(); // employeeId → reason
    const dec = runs.find((r) => r.kind === 'BULANAN' && payMonth(r) === `${year}-12`);
    for (const e of employees) {
      const left = e.leftOn && e.leftOn.startsWith(`${year}-`);
      if (left) {
        const finalRun = runs.find(
          (r) =>
            r.kind === 'BULANAN' &&
            payMonth(r) === e.leftOn!.slice(0, 7) &&
            linesByRun.get(r.id)?.has(e.id),
        );
        if (finalRun) due.set(e.id, 'keluar');
      } else if (dec && linesByRun.get(dec.id)?.has(e.id)) due.set(e.id, 'desember');
    }
    return due;
  }

  /**
   * Issues or revises 1721-A1 for `employeeIds` (or everyone due) in `year`. Only for people whose final run
   * has been PAID; an unchanged form is not re-issued (TX-R02). Returns how many were issued/revised.
   */
  async issue(
    tx: Tx,
    actor: Actor,
    year: number,
    employeeIds?: string[],
    opts: { requireReady?: boolean } = {},
  ): Promise<{ issued: number; revised: number; skipped: string[] }> {
    const employees = await this.hr.employees(
      actor.companyId,
      `${year}-01-01`,
      `${year}-12-31`,
      tx,
    );
    const { runs, totals } = await this.yearTotals(tx, actor.companyId, year);
    const lineRows = runs.length
      ? await tx.payRunLine.findMany({
          where: { runId: { in: runs.map((r) => r.id) } },
          select: { runId: true, employeeId: true },
        })
      : [];
    const linesByRun = new Map<string, Set<string>>();
    for (const l of lineRows)
      linesByRun.set(l.runId, (linesByRun.get(l.runId) ?? new Set()).add(l.employeeId));
    const existing = await tx.payTaxSlip.findMany({
      where: { companyId: actor.companyId, year },
      orderBy: { revision: 'desc' },
    });
    const latest = new Map<string, (typeof existing)[number]>();
    for (const s of existing) if (!latest.has(s.employeeId)) latest.set(s.employeeId, s);
    const due = this.dueFor(runs, employees, linesByRun, year);
    for (const id of latest.keys()) if (!due.has(id)) due.set(id, 'revisi');
    // Final salary must be paid to the person before their slip is issued.
    const paid = new Set(
      (
        await tx.payPaymentItem.findMany({
          where: {
            status: 'DIBAYAR',
            payment: { runId: { in: runs.filter((r) => r.kind === 'BULANAN').map((r) => r.id) } },
          },
          select: { employeeId: true, payment: { select: { runId: true } } },
        })
      ).map((p) => `${p.payment.runId}|${p.employeeId}`),
    );
    const finalRun = (e: PayrollEmployee) =>
      runs.find(
        (r) =>
          r.kind === 'BULANAN' &&
          payMonth(r) ===
            (e.leftOn?.startsWith(`${year}-`) ? e.leftOn.slice(0, 7) : `${year}-12`) &&
          linesByRun.get(r.id)?.has(e.id),
      );
    const want = [...due.keys()].filter((id) => !employeeIds || employeeIds.includes(id));
    const skipped: string[] = [];
    const ready = want.filter((id) => {
      const e = employees.find((x) => x.id === id);
      const f = e ? finalRun(e) : undefined;
      const ok = !!e && !!f && paid.has(`${f.id}|${id}`) && totals.has(id);
      if (!ok) skipped.push(id);
      return ok;
    });
    if (!ready.length) return { issued: 0, revised: 0, skipped };
    // TX-R03 per person: company-level gaps block everyone, a branch without NITKU blocks its people.
    const check = await this.issuesFor(tx, actor.companyId, year, ready);
    const companyGap = check.issues.some((i) => !i.employeeId && !i.branchCode);
    const badBranches = new Set(
      check.issues.filter((i) => i.code === 'NITKU').map((i) => i.branchCode),
    );
    const badPeople = new Set(check.issues.map((i) => i.employeeId).filter(Boolean));
    const ok = ready.filter(
      (id) =>
        !companyGap &&
        !badPeople.has(id) &&
        !badBranches.has(employees.find((e) => e.id === id)?.branchCode ?? ''),
    );
    skipped.push(...ready.filter((id) => !ok.includes(id)));
    if (!ok.length) {
      if (opts.requireReady && !check.ready)
        await this.assertReady(tx, actor.companyId, year, ready);
      return { issued: 0, revised: 0, skipped };
    }
    ready.splice(0, ready.length, ...ok);
    const [idents, setting, nitku, prior, company] = await Promise.all([
      this.hr.taxIdentities(actor.companyId, ready, tx),
      tx.payTaxSetting.findUniqueOrThrow({ where: { companyId: actor.companyId } }),
      tx.payTaxBranch.findMany({ where: { companyId: actor.companyId } }),
      this.priorFor(tx, actor.companyId, ready, year),
      tx.company.findUnique({ where: { id: actor.companyId }, select: { name: true } }),
    ]);
    const tariffs = await this.settings.tariffsAt(actor.companyId, `${year}-12-31`, tx);
    const signer = this.crypto.open<Signer>(setting.signerEnc!);
    let issued = 0;
    let revised = 0;
    for (const id of ready) {
      const e = employees.find((x) => x.id === id)!;
      const t = totals.get(id)!;
      const months = monthsInYear(year, e.joinDate, e.leftOn);
      const ptkp = (PTKP_STATUSES.includes(e.ptkp as PtkpStatus) ? e.ptkp : 'TK/0') as PtkpStatus;
      const form = form1721A1({
        gross: t.gross,
        pension: t.pension,
        months: months.months,
        ptkp,
        prior: prior.get(id),
        withheld: t.withheld,
        tariffs,
      });
      const ident = idents.get(id)!;
      const data: SlipData = {
        form,
        months: { from: months.from, to: months.to },
        employee: {
          nik: ident.nik!,
          npwp: ident.npwp,
          name: e.name,
          address: ident.address,
          gender: ident.gender,
          ptkp,
          position: e.positionName,
          code: e.code,
          branchCode: e.branchCode,
        },
        withholder: {
          name: company?.name ?? '',
          npwp: setting.npwp!,
          nitku: nitku.find((x) => x.branchId === e.branchId)?.nitku ?? '',
          signer,
        },
      };
      const prev = latest.get(id);
      if (prev) {
        const old = this.crypto.open<SlipData>(prev.dataEnc);
        if (
          A1_FIELDS.every((k) => old.form[k] === form[k]) &&
          old.months.from === months.from &&
          old.months.to === months.to
        )
          continue;
        await tx.payTaxSlip.create({
          data: {
            id: uuidv7(),
            companyId: actor.companyId,
            employeeId: id,
            year,
            revision: prev.revision + 1,
            no: prev.no,
            runId: t.lastRunId,
            dataEnc: this.crypto.seal(data),
          },
        });
        revised += 1;
      } else {
        const n = await tx.payTaxNumbering.upsert({
          where: { companyId_year: { companyId: actor.companyId, year } },
          create: { companyId: actor.companyId, year, prefix: defaultSlipPrefix(year), lastSeq: 1 },
          update: { lastSeq: { increment: 1 } },
        });
        await tx.payTaxSlip.create({
          data: {
            id: uuidv7(),
            companyId: actor.companyId,
            employeeId: id,
            year,
            revision: 0,
            no: slipNumber(n.prefix, n.lastSeq),
            runId: t.lastRunId,
            dataEnc: this.crypto.seal(data),
          },
        });
        issued += 1;
      }
    }
    if (issued || revised)
      await this.audit.record(tx, actor, {
        action: 'ISSUE',
        entity: 'payroll.tax_slip',
        entityId: actor.companyId,
        after: { year, issued, revised },
      });
    return { issued, revised, skipped };
  }

  /** Called when people are marked paid: issue/revise their 1721-A1 when due and the data is complete. */
  async onPaid(
    tx: Tx,
    actor: Actor,
    run: { kind: string; periodFrom: Date; periodTo: Date },
    employeeIds: string[],
  ): Promise<void> {
    if (!TAX_KINDS.includes(run.kind)) return;
    await this.issue(tx, actor, Number(payMonth(run).slice(0, 4)), employeeIds);
  }

  async issueAll(
    actor: Actor,
    year: number,
  ): Promise<{ issued: number; revised: number; skipped: number }> {
    this.needAmounts(actor);
    const r = await this.prisma.tx((tx) =>
      this.issue(tx, actor, year, undefined, { requireReady: true }),
    );
    return { issued: r.issued, revised: r.revised, skipped: r.skipped.length };
  }

  private slipDto(
    s: {
      id: string;
      employeeId: string;
      year: number;
      no: string;
      revision: number;
      issuedAt: Date;
    },
    d: SlipData,
    show: boolean,
  ): A1SlipDto {
    return {
      id: s.id,
      employeeId: s.employeeId,
      code: d.employee.code,
      name: d.employee.name,
      branchCode: d.employee.branchCode,
      year: s.year,
      no: s.no,
      revision: s.revision,
      issuedAt: s.issuedAt.toISOString(),
      months: d.months,
      form: show ? (d.form as A1FormDto) : null,
    };
  }

  async a1List(actor: Actor, year: number): Promise<A1ListDto> {
    const show = this.amounts(actor);
    const rows = await this.prisma.payTaxSlip.findMany({
      where: { companyId: actor.companyId, year },
      orderBy: [{ employeeId: 'asc' }, { revision: 'desc' }],
    });
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!latest.has(r.employeeId)) latest.set(r.employeeId, r);
    const slips = [...latest.values()]
      .map((s) => this.slipDto(s, this.crypto.open<SlipData>(s.dataEnc), show))
      .sort((a, b) => a.branchCode.localeCompare(b.branchCode) || a.name.localeCompare(b.name));
    // Who is due but has no slip yet, and why.
    const employees = await this.hr.employees(actor.companyId, `${year}-01-01`, `${year}-12-31`);
    const runs = await this.yearRuns(this.prisma, actor.companyId, year);
    const lineRows = runs.length
      ? await this.prisma.payRunLine.findMany({
          where: { runId: { in: runs.map((r) => r.id) } },
          select: { runId: true, employeeId: true },
        })
      : [];
    const linesByRun = new Map<string, Set<string>>();
    for (const l of lineRows)
      linesByRun.set(l.runId, (linesByRun.get(l.runId) ?? new Set()).add(l.employeeId));
    const due = this.dueFor(runs, employees, linesByRun, year);
    const missing = [...due.keys()].filter((id) => !latest.has(id));
    const check = missing.length
      ? await this.issuesFor(this.prisma, actor.companyId, year, missing)
      : { ready: true, issues: [] };
    const pending = missing.map((id) => {
      const e = employees.find((x) => x.id === id)!;
      const own = check.issues.filter((i) => i.employeeId === id || i.employeeId === null);
      return {
        employeeId: id,
        name: e.name,
        branchCode: e.branchCode,
        reason: own.length ? own.map((i) => i.label).join(', ') : 'Menunggu gaji terakhir dibayar',
      };
    });
    return { year, slips, pending, amountsVisible: show };
  }

  /** One slip with identity, for HR (amounts permission) or the employee themself; logged (TX-R05). */
  async a1Detail(actor: Actor, id: string, own?: { employeeId: string }): Promise<A1DetailDto> {
    if (!own) this.needAmounts(actor);
    const s = await this.prisma.payTaxSlip.findFirst({
      where: { id, companyId: actor.companyId, ...(own ? { employeeId: own.employeeId } : {}) },
    });
    if (!s) throw new DomainError('PAYROLL_TAX_SLIP_NOT_FOUND', 'Bukti potong tidak ditemukan.');
    const d = this.crypto.open<SlipData>(s.dataEnc);
    if (own && !s.viewedAt)
      await this.prisma.payTaxSlip.update({ where: { id }, data: { viewedAt: clock.now() } });
    if (!own)
      await this.audit.record(this.prisma, actor, {
        action: 'VIEW',
        entity: 'payroll.tax_slip',
        entityId: id,
        after: { employeeId: s.employeeId, year: s.year },
      });
    return {
      ...this.slipDto(s, d, true),
      form: d.form as A1FormDto,
      employee: {
        nik: d.employee.nik,
        npwp: d.employee.npwp,
        name: d.employee.name,
        address: d.employee.address,
        gender: d.employee.gender,
        ptkp: d.employee.ptkp,
        position: d.employee.position,
      },
      withholder: d.withholder,
    };
  }

  /** All latest slips of a year with identity (BPA1 template, ZIP). Requires clean data; logged. */
  async a1All(actor: Actor, year: number): Promise<A1DetailDto[]> {
    this.needAmounts(actor);
    const rows = await this.prisma.payTaxSlip.findMany({
      where: { companyId: actor.companyId, year },
      orderBy: [{ employeeId: 'asc' }, { revision: 'desc' }],
    });
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!latest.has(r.employeeId)) latest.set(r.employeeId, r);
    if (!latest.size)
      throw new DomainError(
        'PAYROLL_TAX_SLIP_NOT_FOUND',
        `Belum ada bukti potong 1721-A1 tahun ${year}.`,
      );
    await this.audit.record(this.prisma, actor, {
      action: 'EXPORT',
      entity: 'payroll.tax_slip',
      entityId: actor.companyId,
      after: { year, people: latest.size },
    });
    return [...latest.values()].map((s) => {
      const d = this.crypto.open<SlipData>(s.dataEnc);
      return {
        ...this.slipDto(s, d, true),
        form: d.form as A1FormDto,
        employee: {
          nik: d.employee.nik,
          npwp: d.employee.npwp,
          name: d.employee.name,
          address: d.employee.address,
          gender: d.employee.gender,
          ptkp: d.employee.ptkp,
          position: d.employee.position,
        },
        withholder: d.withholder,
      };
    });
  }

  /** The employee's own 1721-A1 list (latest revision per year). */
  async mine(companyId: string, employeeId: string): Promise<MyTaxSlipDto[]> {
    const rows = await this.prisma.payTaxSlip.findMany({
      where: { companyId, employeeId },
      orderBy: [{ year: 'desc' }, { revision: 'desc' }],
    });
    const seen = new Set<number>();
    return rows
      .filter((r) => (seen.has(r.year) ? false : (seen.add(r.year), true)))
      .map((r) => ({
        id: r.id,
        year: r.year,
        no: r.no,
        revision: r.revision,
        issuedAt: r.issuedAt.toISOString(),
        isNew: !r.viewedAt,
      }));
  }
}
