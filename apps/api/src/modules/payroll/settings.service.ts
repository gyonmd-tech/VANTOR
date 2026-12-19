import { Injectable } from '@nestjs/common';
import { clock, DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  DEFAULT_PAYROLL_SETTINGS,
  P,
  payrollSettingsSchema,
  type BpjsEnrolmentInput,
  type GradeDto,
  type GradeInput,
  type PayFrequency,
  type PayProfileDto,
  type PayProfileInput,
  type PayrollSettings,
  type PayTaxMethod,
  type Religion,
  type TaxTableDto,
} from '@vantor/contracts';
import type { Tariffs } from '@vantor/payroll-core';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { HrPayrollFacade } from '../hr/public/payroll.facade.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollSetupService } from './setup.js';

type Db = Tx | PrismaService;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

/** Sealed part of a salary profile. */
export type ProfileAmounts = { basic: string | null; dailyWage: string | null; overrides: Record<string, string> };

/** A profile as the run calculation needs it (decrypted, server-side only). */
export type EffectiveProfile = {
  id: string;
  employeeId: string;
  effectiveFrom: string;
  gradeId: string;
  frequency: PayFrequency;
  taxMethod: PayTaxMethod;
  amounts: ProfileAmounts;
  bpjs: BpjsEnrolmentInput;
};

export type GradeWithComponents = Prisma.PayGradeGetPayload<{ include: { components: true } }>;

/** Settings, salary structure (grades & components), statutory tariffs and salary profiles (spec P2–P4). */
@Injectable()
export class PayrollSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly setup: PayrollSetupService,
  ) {}

  // ── Aturan ──
  async settings(companyId: string, db: Db = this.prisma): Promise<PayrollSettings> {
    const row = await db.paySettings.findUnique({ where: { companyId } });
    const parsed = payrollSettingsSchema.safeParse({ ...DEFAULT_PAYROLL_SETTINGS, ...((row?.data as object | null) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_PAYROLL_SETTINGS;
  }

  async saveSettings(actor: Actor, input: PayrollSettings): Promise<PayrollSettings> {
    return this.prisma.tx(async (tx) => {
      const before = await this.settings(actor.companyId, tx);
      const data = input as unknown as Prisma.InputJsonValue;
      await tx.paySettings.upsert({ where: { companyId: actor.companyId }, create: { companyId: actor.companyId, data, updatedBy: actor.userId }, update: { data, updatedBy: actor.userId, updatedAt: new Date() } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'payroll.settings', entityId: actor.companyId, before, after: input });
      return input;
    });
  }

  // ── Struktur gaji ──
  async grades(actor: Actor): Promise<GradeDto[]> {
    const rows = await this.prisma.payGrade.findMany({ where: { companyId: actor.companyId, active: true }, include: { components: { orderBy: { sortOrder: 'asc' } } }, orderBy: { code: 'asc' } });
    const current = await this.currentProfiles(this.prisma, actor.companyId);
    const people = new Map<string, number>();
    for (const p of current.values()) people.set(p.gradeId, (people.get(p.gradeId) ?? 0) + 1);
    const amounts = actor.permissions.has(P.payroll.amounts) || actor.permissions.has(P.payroll.settings);
    return rows.map((g) => ({
      id: g.id,
      code: g.code,
      name: g.name,
      frequency: g.frequency as PayFrequency,
      taxMethod: g.taxMethod as PayTaxMethod,
      components: g.components.map((c) => ({ code: c.code, label: c.label, kind: c.kind as 'FIXED' | 'PER_DAY', amount: amounts ? c.amount.toFixed(2) : '0.00' })),
      people: people.get(g.id) ?? 0,
    }));
  }

  async saveGrade(actor: Actor, id: string | null, input: GradeInput): Promise<GradeDto> {
    const codes = input.components.map((c) => c.code);
    if (new Set(codes).size !== codes.length) throw new DomainError('PAYROLL_COMPONENT_DUPLICATE_CODE', 'Kode komponen tidak boleh dobel dalam satu golongan.');
    if (input.frequency === 'MONTHLY' && !codes.includes('POKOK')) throw new DomainError('PAYROLL_GRADE_NO_BASIC', 'Golongan bulanan harus punya komponen POKOK (gaji pokok).');
    await this.prisma.tx(async (tx) => {
      const clash = await tx.payGrade.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: input.code } } });
      if (clash && clash.id !== id) throw new DomainError('PAYROLL_GRADE_DUPLICATE_CODE', `Kode golongan ${input.code} sudah dipakai.`);
      const gradeId = id ?? uuidv7();
      if (id) {
        const g = await tx.payGrade.findFirst({ where: { id, companyId: actor.companyId } });
        if (!g) throw new DomainError('PAYROLL_GRADE_NOT_FOUND', 'Golongan tidak ditemukan.');
        await tx.payGrade.update({ where: { id }, data: { code: input.code, name: input.name, frequency: input.frequency, taxMethod: input.taxMethod } });
        await tx.payComponent.deleteMany({ where: { gradeId: id } });
      } else {
        await tx.payGrade.create({ data: { id: gradeId, companyId: actor.companyId, code: input.code, name: input.name, frequency: input.frequency, taxMethod: input.taxMethod } });
      }
      await tx.payComponent.createMany({ data: input.components.map((c, i) => ({ id: uuidv7(), gradeId, code: c.code, label: c.label, kind: c.kind, amount: c.amount, sortOrder: i })) });
      await this.audit.record(tx, actor, { action: id ? 'UPDATE' : 'CREATE', entity: 'payroll.grade', entityId: gradeId, after: { code: input.code, components: codes } });
    });
    return (await this.grades(actor)).find((g) => g.code === input.code)!;
  }

  async gradeMap(companyId: string, db: Db = this.prisma): Promise<Map<string, GradeWithComponents>> {
    const rows = await db.payGrade.findMany({ where: { companyId }, include: { components: { orderBy: { sortOrder: 'asc' } } } });
    return new Map(rows.map((g) => [g.id, g]));
  }

  // ── Tarif (PY-R04) ──
  async taxTables(actor: Actor): Promise<TaxTableDto[]> {
    await this.setup.setupCompany(actor.companyId);
    const rows = await this.prisma.payTaxTable.findMany({ where: { companyId: actor.companyId }, orderBy: { effectiveFrom: 'desc' } });
    return rows.map((r) => ({ version: r.version, effectiveFrom: ymd(r.effectiveFrom), active: r.active, createdAt: r.createdAt.toISOString(), data: r.data }));
  }

  /** The active tariffs that apply on a date (latest effective on or before it). */
  async tariffsAt(companyId: string, date: string, db: Db = this.prisma): Promise<Tariffs> {
    let row = await db.payTaxTable.findFirst({ where: { companyId, active: true, effectiveFrom: { lte: day(date) } }, orderBy: { effectiveFrom: 'desc' } });
    if (!row) {
      await this.setup.setupCompany(companyId);
      row = await db.payTaxTable.findFirst({ where: { companyId, active: true }, orderBy: { effectiveFrom: 'asc' } });
    }
    if (!row) throw new DomainError('PAYROLL_TARIFF_MISSING', 'Tabel tarif PPh 21/BPJS belum ada.');
    return row.data as unknown as Tariffs;
  }

  // ── Profil gaji ──
  private toEffective(r: Prisma.PayProfileGetPayload<object>): EffectiveProfile {
    return {
      id: r.id,
      employeeId: r.employeeId,
      effectiveFrom: ymd(r.effectiveFrom),
      gradeId: r.gradeId,
      frequency: r.frequency as PayFrequency,
      taxMethod: r.taxMethod as PayTaxMethod,
      amounts: this.crypto.open<ProfileAmounts>(r.amountsEnc),
      bpjs: r.bpjs as BpjsEnrolmentInput,
    };
  }

  /** Each employee's profile in force on `date` (default: today). */
  async currentProfiles(db: Db, companyId: string, date?: string, employeeIds?: string[]): Promise<Map<string, EffectiveProfile>> {
    const rows = await db.payProfile.findMany({
      where: { companyId, ...(date ? { effectiveFrom: { lte: day(date) } } : {}), ...(employeeIds ? { employeeId: { in: employeeIds } } : {}) },
      orderBy: [{ employeeId: 'asc' }, { effectiveFrom: 'desc' }],
    });
    const out = new Map<string, EffectiveProfile>();
    for (const r of rows) if (!out.has(r.employeeId)) out.set(r.employeeId, this.toEffective(r));
    return out;
  }

  private dto(p: EffectiveProfile, row: { reason: string; createdAt: Date }, gradeCode: string, amounts: boolean): PayProfileDto {
    return {
      id: p.id,
      employeeId: p.employeeId,
      effectiveFrom: p.effectiveFrom,
      gradeId: p.gradeId,
      gradeCode,
      frequency: p.frequency,
      taxMethod: p.taxMethod,
      basic: amounts ? p.amounts.basic : null,
      dailyWage: amounts ? p.amounts.dailyWage : null,
      overrides: amounts ? p.amounts.overrides : null,
      bpjs: p.bpjs,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private canSeeAmounts(actor: Actor): boolean {
    return actor.permissions.has(P.payroll.amounts) || actor.permissions.has(P.payroll.settings);
  }

  /** Every employee active today with their current profile (null = not set up yet). */
  async profiles(actor: Actor): Promise<{ employeeId: string; code: string; name: string; branchCode: string; departmentName: string; positionName: string; employmentType: string; religion: Religion | null; profile: PayProfileDto | null }[]> {
    const today = ymd(clock.now());
    const [people, grades] = await Promise.all([this.hr.employees(actor.companyId, today, today), this.gradeMap(actor.companyId)]);
    const rows = await this.prisma.payProfile.findMany({ where: { companyId: actor.companyId, effectiveFrom: { lte: day(today) } }, orderBy: [{ employeeId: 'asc' }, { effectiveFrom: 'desc' }] });
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!latest.has(r.employeeId)) latest.set(r.employeeId, r);
    const amounts = this.canSeeAmounts(actor);
    return people
      .filter((e) => e.active)
      .map((e) => {
        const r = latest.get(e.id);
        return {
          employeeId: e.id,
          code: e.code,
          name: e.name,
          branchCode: e.branchCode,
          departmentName: e.departmentName,
          positionName: e.positionName,
          employmentType: e.employmentType,
          religion: (e.religion ?? null) as Religion | null,
          profile: r ? this.dto(this.toEffective(r), r, grades.get(r.gradeId)?.code ?? '?', amounts) : null,
        };
      });
  }

  async profileHistory(actor: Actor, employeeId: string): Promise<PayProfileDto[]> {
    const [rows, grades] = await Promise.all([this.prisma.payProfile.findMany({ where: { companyId: actor.companyId, employeeId }, orderBy: { effectiveFrom: 'desc' } }), this.gradeMap(actor.companyId)]);
    const amounts = this.canSeeAmounts(actor);
    return rows.map((r) => this.dto(this.toEffective(r), r, grades.get(r.gradeId)?.code ?? '?', amounts));
  }

  async saveProfile(actor: Actor, input: PayProfileInput): Promise<PayProfileDto> {
    return this.prisma.tx(async (tx) => {
      const grade = await tx.payGrade.findFirst({ where: { id: input.gradeId, companyId: actor.companyId } });
      if (!grade) throw new DomainError('PAYROLL_GRADE_NOT_FOUND', 'Golongan tidak ditemukan.');
      const emp = (await this.hr.employees(actor.companyId, input.effectiveFrom, input.effectiveFrom, tx)).find((e) => e.id === input.employeeId);
      if (!emp) throw new DomainError('PAYROLL_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan atau belum bekerja pada tanggal itu.');
      const sealed: ProfileAmounts = { basic: input.basic, dailyWage: input.dailyWage, overrides: input.overrides };
      const data = { gradeId: grade.id, frequency: input.frequency, taxMethod: input.taxMethod, amountsEnc: this.crypto.seal(sealed), bpjs: input.bpjs as unknown as Prisma.InputJsonValue, reason: input.reason, createdBy: actor.userId };
      const row = await tx.payProfile.upsert({
        where: { employeeId_effectiveFrom: { employeeId: input.employeeId, effectiveFrom: day(input.effectiveFrom) } },
        create: { id: uuidv7(), companyId: actor.companyId, employeeId: input.employeeId, effectiveFrom: day(input.effectiveFrom), ...data },
        update: data,
      });
      // Amounts never go to the audit trail in plain text (PY-R01).
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'payroll.profile', entityId: row.id, after: { employeeId: input.employeeId, effectiveFrom: input.effectiveFrom, grade: grade.code, frequency: input.frequency, taxMethod: input.taxMethod, reason: input.reason } });
      return this.dto(this.toEffective(row), row, grade.code, this.canSeeAmounts(actor));
    });
  }
}
