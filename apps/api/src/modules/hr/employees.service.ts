import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  createAccountSchema,
  employeeCreateSchema,
  employeeUpdateSchema,
  hrRoleFromCodes,
  sensitiveAccess,
  type AccountCreatedDto,
  type CreateAccountInput,
  type CustomFieldDto,
  type EmployeeCreateInput,
  type EmployeeSensitive,
  type EmployeeUpdateInput,
  type HrEmployeeRowDto,
  type NikMatchDto,
} from '@vantor/contracts';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { UsersFacade } from '../core/users/public/users.facade.js';
import { HrLeaveService } from './leave.service.js';
import { HrSensitiveService } from './sensitive.js';
import { toCustomField, todayWib } from './org.service.js';

type EmpRow = Awaited<ReturnType<PrismaService['hrEmployee']['findMany']>>[number];
type CustomValue = string | number | boolean | null;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const EMPTY_SENSITIVE: EmployeeSensitive = { nik: '', npwp: null, bankName: '', bankAccount: '', address: '', ptkp: 'TK/0' };

function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number) as [number, number, number];
  const [y2, m2, d2] = to.split('-').map(Number) as [number, number, number];
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}
const addMonthsIso = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

/** Checks custom values against the company's field definitions (H2: required, types, positions). */
export function checkCustom(fields: CustomFieldDto[], positionId: string, values: Record<string, CustomValue>, mode: 'create' | 'update'): string[] {
  const errors: string[] = [];
  const applies = fields.filter((f) => !f.archived && (!f.positionIds.length || f.positionIds.includes(positionId)));
  for (const key of Object.keys(values)) if (!fields.some((f) => f.key === key)) errors.push(`Kolom "${key}" tidak dikenal.`);
  for (const f of applies) {
    const v = values[f.key];
    const empty = v === undefined || v === null || v === '';
    if (empty) {
      if (f.required && mode === 'create') errors.push(`${f.label} wajib diisi.`);
      continue;
    }
    if (f.type === 'NUMBER' && !(typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)))) errors.push(`${f.label} harus angka.`);
    if (f.type === 'DATE' && !(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))) errors.push(`${f.label} harus tanggal (YYYY-MM-DD).`);
    if (f.type === 'BOOL' && typeof v !== 'boolean') errors.push(`${f.label} harus ya/tidak.`);
    if (f.type === 'CHOICE' && !f.options.includes(String(v))) errors.push(`${f.label} harus salah satu: ${f.options.join(', ')}.`);
  }
  return errors;
}

/** HRD › Karyawan (H2): list, detail, create, edit, re-hire check, and "Buatkan akun". */
@Injectable()
export class HrEmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sensitive: HrSensitiveService,
    private readonly users: UsersFacade,
    private readonly leave: HrLeaveService,
  ) {}

  private async rows(actor: Actor, list: EmpRow[]): Promise<HrEmployeeRowDto[]> {
    if (!list.length) return [];
    const [deps, poss, branches, fields, masked, supers] = await Promise.all([
      this.prisma.hrDepartment.findMany({ where: { companyId: actor.companyId } }),
      this.prisma.hrPosition.findMany({ where: { companyId: actor.companyId } }),
      this.prisma.branch.findMany({ where: { companyId: actor.companyId }, select: { id: true, code: true } }),
      this.prisma.hrCustomField.findMany({ where: { companyId: actor.companyId, sensitive: true } }),
      this.sensitive.maskedMany(actor.companyId, list.map((e) => e.id)),
      this.prisma.hrEmployee.findMany({ where: { id: { in: [...new Set(list.map((e) => e.supervisorId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
    ]);
    const openCustom = sensitiveAccess(hrRoleFromCodes(actor.roles), 'KOLOM') === 'OPEN';
    const hidden = new Set(openCustom ? [] : fields.map((f) => f.key));
    const today = todayWib();
    return list.map((e) => {
      const pos = poss.find((p) => p.id === e.positionId);
      const custom = Object.fromEntries(Object.entries((e.custom ?? {}) as Record<string, CustomValue>).map(([k, v]) => [k, hidden.has(k) && v !== null && v !== '' ? '••••' : v]));
      const joinDate = iso(e.joinDate)!;
      return {
        id: e.id,
        code: e.code,
        name: e.name,
        gender: e.gender as 'L' | 'P',
        birthDate: iso(e.birthDate)!,
        phone: e.phone,
        email: e.email,
        branchId: e.branchId,
        departmentId: e.departmentId,
        positionId: e.positionId,
        supervisorId: e.supervisorId,
        employmentType: e.employmentType as HrEmployeeRowDto['employmentType'],
        religion: (e.religion ?? null) as HrEmployeeRowDto['religion'],
        joinDate,
        contract: e.contractEnd ? { no: e.contractNo ?? 1, start: iso(e.contractStart) ?? joinDate, end: iso(e.contractEnd)! } : null,
        probationEnd: iso(e.probationEnd),
        active: e.active,
        userId: e.userId,
        methods: e.methods as HrEmployeeRowDto['methods'],
        machinePin: e.machinePin,
        workPatternId: e.workPatternId,
        sensitive: masked.get(e.id) ?? EMPTY_SENSITIVE,
        custom,
        positionName: pos?.name ?? '—',
        level: pos?.level ?? '—',
        departmentName: deps.find((d) => d.id === e.departmentId)?.name ?? '—',
        branchCode: branches.find((b) => b.id === e.branchId)?.code ?? '—',
        supervisorName: supers.find((s) => s.id === e.supervisorId)?.name ?? null,
        tenureMonths: monthsBetween(joinDate, today),
        attendancePct: null,
        annualLeft: null,
        hasAccount: !!e.userId,
      };
    });
  }

  async list(actor: Actor): Promise<HrEmployeeRowDto[]> {
    const list = await this.prisma.hrEmployee.findMany({ where: { companyId: actor.companyId }, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
    return this.rows(actor, list);
  }

  async rowsFor(actor: Actor, ids: string[]): Promise<HrEmployeeRowDto[]> {
    if (!ids.length) return [];
    return this.rows(actor, await this.prisma.hrEmployee.findMany({ where: { companyId: actor.companyId, id: { in: ids } }, orderBy: { name: 'asc' } }));
  }

  /**
   * Rekan (Absensi): active people in my branch for picking a swap partner — name and job only;
   * contact details, birth date, sensitive and custom data are left out.
   */
  async colleagues(actor: Actor, branchId: string): Promise<HrEmployeeRowDto[]> {
    const list = await this.prisma.hrEmployee.findMany({ where: { companyId: actor.companyId, branchId, active: true }, orderBy: { name: 'asc' } });
    return (await this.rows(actor, list)).map((r) => ({ ...r, phone: '', email: null, birthDate: '', joinDate: '', tenureMonths: 0, sensitive: EMPTY_SENSITIVE, custom: {}, machinePin: null, contract: null, probationEnd: null, userId: null, methods: [], workPatternId: '', annualLeft: null, attendancePct: null }));
  }

  /** Data saya: my own row; I always see my own address (NIK and account stay masked on the phone). */
  async self(actor: Actor, id: string): Promise<HrEmployeeRowDto> {
    const row = await this.get(actor, id);
    const address = await this.sensitive.ownAddress(actor.companyId, id);
    return address === null ? row : { ...row, sensitive: { ...row.sensitive, address } };
  }

  async get(actor: Actor, id: string): Promise<HrEmployeeRowDto> {
    const e = await this.prisma.hrEmployee.findFirst({ where: { id, companyId: actor.companyId } });
    if (!e) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
    const row = (await this.rows(actor, [e]))[0]!;
    // One person: the annual balance from the ledger (lists leave it empty — it is per-person work).
    const annual = await this.leave.annualType(this.prisma, actor.companyId);
    return annual ? { ...row, annualLeft: (await this.leave.balance(actor.companyId, id, annual.id)).afterPending } : row;
  }

  private async assertRefs(tx: Tx, companyId: string, r: { branchId?: string; departmentId?: string; positionId?: string; supervisorId?: string | null }, selfId?: string): Promise<void> {
    if (r.branchId && !(await tx.branch.findFirst({ where: { id: r.branchId, companyId } }))) throw new DomainError('HR_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    if (r.departmentId && !(await tx.hrDepartment.findFirst({ where: { id: r.departmentId, companyId } }))) throw new DomainError('HR_DEPARTMENT_NOT_FOUND', 'Departemen tidak ditemukan.');
    if (r.positionId) {
      const p = await tx.hrPosition.findFirst({ where: { id: r.positionId, companyId } });
      if (!p) throw new DomainError('HR_POSITION_NOT_FOUND', 'Jabatan tidak ditemukan.');
      if (r.departmentId && p.departmentId !== r.departmentId) throw new DomainError('HR_POSITION_INVALID', 'Jabatan itu bukan bagian dari departemen yang dipilih.');
    }
    if (r.supervisorId) {
      if (r.supervisorId === selfId) throw new DomainError('HR_SUPERVISOR_INVALID', 'Karyawan tidak bisa menjadi atasan dirinya sendiri.');
      if (!(await tx.hrEmployee.findFirst({ where: { id: r.supervisorId, companyId, active: true } }))) throw new DomainError('HR_SUPERVISOR_NOT_FOUND', 'Atasan tidak ditemukan atau tidak aktif.');
    }
  }

  private async fields(db: Tx | PrismaService, companyId: string): Promise<CustomFieldDto[]> {
    return (await db.hrCustomField.findMany({ where: { companyId } })).map(toCustomField);
  }

  private async nextCode(tx: Tx, companyId: string): Promise<string> {
    const codes = (await tx.hrEmployee.findMany({ where: { companyId, code: { startsWith: 'EMP-' } }, select: { code: true } })).map((r) => Number(r.code.slice(4)) || 0);
    return `EMP-${String(Math.max(0, ...codes) + 1).padStart(4, '0')}`;
  }

  create(actor: Actor, input: EmployeeCreateInput): Promise<HrEmployeeRowDto> {
    const b = employeeCreateSchema.parse(input);
    return this.prisma
      .tx(async (tx) => {
        await this.assertRefs(tx, actor.companyId, { branchId: b.branchId, departmentId: b.departmentId, positionId: b.positionId, supervisorId: b.supervisorId });
        const errors = checkCustom(await this.fields(tx, actor.companyId), b.positionId, b.custom, 'create');
        if (errors.length) throw new DomainError('HR_CUSTOM_INVALID', errors.join(' '));
        const same = await this.sensitive.findByNik(actor.companyId, b.nik);
        if (same.length && (await tx.hrEmployee.count({ where: { id: { in: same }, active: true } }))) throw new DomainError('HR_DUPLICATE_NIK', 'NIK KTP ini sudah dipakai karyawan aktif.');
        if (b.employmentType === 'PKWT' && !b.contractEnd) throw new DomainError('HR_CONTRACT_INVALID', 'Karyawan kontrak (PKWT) butuh tanggal akhir kontrak.');
        const id = uuidv7();
        const code = await this.nextCode(tx, actor.companyId);
        await tx.hrEmployee.create({
          data: {
            id,
            companyId: actor.companyId,
            code,
            name: b.name,
            gender: b.gender,
            birthDate: new Date(b.birthDate),
            phone: b.phone,
            email: b.email || null,
            branchId: b.branchId,
            departmentId: b.departmentId,
            positionId: b.positionId,
            supervisorId: b.supervisorId,
            employmentType: b.employmentType,
            religion: b.religion ?? null,
            joinDate: new Date(b.joinDate),
            contractNo: b.employmentType === 'PKWT' ? 1 : null,
            contractStart: b.employmentType === 'PKWT' ? new Date(b.joinDate) : null,
            contractEnd: b.employmentType === 'PKWT' && b.contractEnd ? new Date(b.contractEnd) : null,
            probationEnd: b.employmentType === 'PKWTT' ? new Date(addMonthsIso(b.joinDate, 3)) : null,
            methods: b.methods,
            machinePin: b.machinePin ?? null,
            custom: b.custom,
          },
        });
        await this.sensitive.write(tx, actor.companyId, id, { nik: b.nik, npwp: b.npwp || null, bankName: b.bankName, bankAccount: b.bankAccount, address: b.address, ptkp: b.ptkp });
        // The audit trail never holds sensitive values (ADR-040).
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.employee', entityId: id, after: { code, name: b.name, branchId: b.branchId, departmentId: b.departmentId, positionId: b.positionId, employmentType: b.employmentType, joinDate: b.joinDate } });
        return id;
      })
      .then((id) => this.get(actor, id));
  }

  update(actor: Actor, id: string, input: EmployeeUpdateInput): Promise<HrEmployeeRowDto> {
    const b = employeeUpdateSchema.parse(input);
    return this.prisma
      .tx(async (tx) => {
        const before = await tx.hrEmployee.findFirst({ where: { id, companyId: actor.companyId } });
        if (!before) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
        await this.assertRefs(tx, actor.companyId, { branchId: b.branchId, departmentId: b.departmentId ?? (b.positionId ? before.departmentId : undefined), positionId: b.positionId, supervisorId: b.supervisorId }, id);
        if (b.custom) {
          const errors = checkCustom(await this.fields(tx, actor.companyId), b.positionId ?? before.positionId, b.custom, 'update');
          if (errors.length) throw new DomainError('HR_CUSTOM_INVALID', errors.join(' '));
        }
        const leaving = b.active === false && before.active;
        await tx.hrEmployee.update({
          where: { id },
          data: {
            ...(b.name !== undefined ? { name: b.name } : {}),
            ...(b.phone !== undefined ? { phone: b.phone } : {}),
            ...(b.email !== undefined ? { email: b.email || null } : {}),
            ...(b.branchId ? { branchId: b.branchId } : {}),
            ...(b.departmentId ? { departmentId: b.departmentId } : {}),
            ...(b.positionId ? { positionId: b.positionId } : {}),
            ...(b.supervisorId !== undefined ? { supervisorId: b.supervisorId } : {}),
            ...(b.employmentType ? { employmentType: b.employmentType } : {}),
            ...(b.religion !== undefined ? { religion: b.religion } : {}),
            ...(b.contractEnd !== undefined ? { contractEnd: b.contractEnd ? new Date(b.contractEnd) : null } : {}),
            ...(b.probationEnd !== undefined ? { probationEnd: b.probationEnd ? new Date(b.probationEnd) : null } : {}),
            ...(b.methods ? { methods: b.methods } : {}),
            ...(b.machinePin !== undefined ? { machinePin: b.machinePin } : {}),
            ...(b.active !== undefined ? { active: b.active } : {}),
            ...(b.leftOn !== undefined ? { leftOn: b.leftOn ? new Date(b.leftOn) : null } : leaving ? { leftOn: new Date(todayWib()) } : b.active ? { leftOn: null } : {}),
            ...(b.custom ? { custom: { ...((before.custom ?? {}) as Record<string, CustomValue>), ...b.custom } } : {}),
            updatedAt: new Date(),
          },
        });
        const changed = Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'custom'));
        await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.employee', entityId: id, before: Object.fromEntries(Object.keys(changed).map((k) => [k, (before as Record<string, unknown>)[k] ?? null])), after: changed });
        return id;
      })
      .then((x) => this.get(actor, x));
  }

  async findByNik(actor: Actor, nik: string): Promise<NikMatchDto | null> {
    if (!/^\d{16}$/.test(nik)) return null;
    const ids = await this.sensitive.findByNik(actor.companyId, nik);
    if (!ids.length) return null;
    const emps = await this.prisma.hrEmployee.findMany({ where: { id: { in: ids } }, orderBy: { joinDate: 'desc' } });
    const e = emps[0]!;
    const [pos, branch] = await Promise.all([this.prisma.hrPosition.findUnique({ where: { id: e.positionId } }), this.prisma.branch.findUnique({ where: { id: e.branchId }, select: { code: true } })]);
    return { id: e.id, name: e.name, positionName: pos?.name ?? '—', branchCode: branch?.code ?? '—', active: e.active, leftOn: iso(e.leftOn) };
  }

  createAccount(actor: Actor, id: string, input: CreateAccountInput): Promise<AccountCreatedDto> {
    const body = createAccountSchema.parse(input);
    return this.prisma.tx(async (tx) => {
      const e = await tx.hrEmployee.findFirst({ where: { id, companyId: actor.companyId } });
      if (!e) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
      if (e.userId) throw new DomainError('HR_ACCOUNT_CONFLICT', `${e.name} sudah punya akun.`);
      let result: AccountCreatedDto;
      if ('userId' in body) {
        const u = await this.users.findInCompany(tx, actor.companyId, body.userId);
        if (!u) throw new DomainError('HR_USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
        if (await tx.hrEmployee.findFirst({ where: { userId: u.id } })) throw new DomainError('HR_ACCOUNT_CONFLICT', `${u.fullName} sudah tertaut ke karyawan lain.`);
        result = { userId: u.id, username: u.username, temporaryPassword: null };
      } else {
        // Shown once to HR, who hands it over; the employee changes it after the first login.
        const temporaryPassword = `Vt${randomBytes(6).toString('hex')}7`;
        const leads = await tx.hrEmployee.count({ where: { supervisorId: e.id, active: true } });
        const userId = await this.users.createForEmployee(tx, { companyId: actor.companyId, username: body.username, fullName: e.name, password: temporaryPassword, roleCodes: leads ? ['KARYAWAN', 'ATASAN'] : ['KARYAWAN'], branchIds: [e.branchId] });
        result = { userId, username: body.username, temporaryPassword };
      }
      await tx.hrEmployee.update({ where: { id }, data: { userId: result.userId, updatedAt: new Date() } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.employee', entityId: id, before: { userId: null }, after: { userId: result.userId, account: 'username' in body ? 'NEW' : 'LINKED' } });
      return result;
    });
  }
}
