import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  customFieldInputSchema,
  departmentInputSchema,
  departmentUpdateSchema,
  positionInputSchema,
  positionUpdateSchema,
  type CustomFieldDto,
  type CustomFieldInput,
  type DepartmentDto,
  type DepartmentInput,
  type HrBranchDto,
  type HrOrgLookupsDto,
  type PositionDto,
  type PositionInput,
} from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { toHoliday, toShift } from './schedule.service.js';

type DepRow = { id: string; name: string; parentId: string | null; color: string; headEmployeeId: string | null };
type PosRow = { id: string; name: string; level: string; departmentId: string; seats: number };
type FieldRow = { id: string; key: string; label: string; description: string; type: string; options: Prisma.JsonValue; section: string; required: boolean; sensitive: boolean; selfService: boolean; positionIds: string[]; remindDays: number | null; archived: boolean };

export const toDepartment = (d: DepRow): DepartmentDto => ({ id: d.id, name: d.name, parentId: d.parentId, color: d.color, headEmployeeId: d.headEmployeeId });
export const toPosition = (p: PosRow): PositionDto => ({ id: p.id, name: p.name, level: p.level, departmentId: p.departmentId, seats: p.seats });
export const toCustomField = (f: FieldRow): CustomFieldDto => ({
  id: f.id,
  key: f.key,
  label: f.label,
  description: f.description,
  type: f.type as CustomFieldDto['type'],
  options: Array.isArray(f.options) ? (f.options as string[]) : [],
  section: f.section as CustomFieldDto['section'],
  required: f.required,
  sensitive: f.sensitive,
  selfService: f.selfService,
  positionIds: f.positionIds,
  remindDays: f.remindDays,
  archived: f.archived,
});
/** Today's date in WIB (the company's working day). */
export const todayWib = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

const slug = (label: string) =>
  label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'kolom';

/** HRD › Organisasi & custom fields (H3, H2). */
@Injectable()
export class HrOrgService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async lookups(actor: Actor): Promise<HrOrgLookupsDto> {
    const year = Number(todayWib().slice(0, 4));
    const [branches, departments, positions, fields, shifts, holidays] = await Promise.all([
      this.prisma.branch.findMany({ where: { companyId: actor.companyId, isActive: true }, orderBy: { code: 'asc' } }),
      this.prisma.hrDepartment.findMany({ where: { companyId: actor.companyId }, orderBy: { code: 'asc' } }),
      this.prisma.hrPosition.findMany({ where: { companyId: actor.companyId }, orderBy: { name: 'asc' } }),
      this.prisma.hrCustomField.findMany({ where: { companyId: actor.companyId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.hrShift.findMany({ where: { companyId: actor.companyId }, orderBy: { code: 'asc' } }),
      // Last, this and next year — enough for every calendar the pages show.
      this.prisma.hrHoliday.findMany({ where: { companyId: actor.companyId, date: { gte: new Date(`${year - 1}-01-01`), lte: new Date(`${year + 1}-12-31`) } }, orderBy: { date: 'asc' } }),
    ]);
    // Location & methods per branch arrive with attendance (B5); until then: defaults.
    const toBranch = (b: { id: string; code: string; name: string }): HrBranchDto => ({ id: b.id, code: b.code, name: b.name, lat: 0, lng: 0, radiusM: 100, methods: ['HP', 'MESIN'] });
    return { today: todayWib(), branches: branches.map(toBranch), departments: departments.map(toDepartment), positions: positions.map(toPosition), customFields: fields.map(toCustomField), shifts: shifts.map(toShift), holidays: holidays.map(toHoliday) };
  }

  private async assertParent(tx: Tx, companyId: string, id: string | null, parentId: string | null): Promise<void> {
    if (!parentId) return;
    const all = await tx.hrDepartment.findMany({ where: { companyId }, select: { id: true, parentId: true } });
    if (!all.some((d) => d.id === parentId)) throw new DomainError('HR_DEPARTMENT_NOT_FOUND', 'Departemen induk tidak ditemukan.');
    // Walking up from the new parent must never reach the department itself.
    for (let cur: string | null = parentId, n = 0; cur && n < 50; n += 1) {
      if (cur === id) throw new DomainError('HR_DEPARTMENT_CYCLE_CONFLICT', 'Departemen tidak bisa menjadi bawahan dirinya sendiri.');
      cur = all.find((d) => d.id === cur)?.parentId ?? null;
    }
  }

  createDepartment(actor: Actor, input: DepartmentInput): Promise<DepartmentDto> {
    const body = departmentInputSchema.parse(input);
    return this.prisma.tx(async (tx) => {
      await this.assertParent(tx, actor.companyId, null, body.parentId);
      const id = uuidv7();
      try {
        const d = await tx.hrDepartment.create({ data: { id, companyId: actor.companyId, code: body.code.toUpperCase(), name: body.name, parentId: body.parentId, color: body.color, headEmployeeId: body.headEmployeeId } });
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.department', entityId: id, after: toDepartment(d) });
        return toDepartment(d);
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new DomainError('HR_DUPLICATE_DEPARTMENT_CODE', `Kode departemen ${body.code.toUpperCase()} sudah dipakai.`);
        throw e;
      }
    });
  }

  updateDepartment(actor: Actor, id: string, input: Partial<DepartmentInput>): Promise<DepartmentDto> {
    const body = departmentUpdateSchema.parse(input);
    return this.prisma.tx(async (tx) => {
      const before = await tx.hrDepartment.findFirst({ where: { id, companyId: actor.companyId } });
      if (!before) throw new DomainError('HR_DEPARTMENT_NOT_FOUND', 'Departemen tidak ditemukan.');
      if (body.parentId !== undefined) await this.assertParent(tx, actor.companyId, id, body.parentId);
      const d = await tx.hrDepartment.update({ where: { id }, data: { ...body, ...(body.code ? { code: body.code.toUpperCase() } : {}) } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.department', entityId: id, before: toDepartment(before), after: toDepartment(d) });
      return toDepartment(d);
    });
  }

  createPosition(actor: Actor, input: PositionInput): Promise<PositionDto> {
    const body = positionInputSchema.parse(input);
    return this.prisma.tx(async (tx) => {
      if (!(await tx.hrDepartment.findFirst({ where: { id: body.departmentId, companyId: actor.companyId } }))) throw new DomainError('HR_DEPARTMENT_NOT_FOUND', 'Departemen tidak ditemukan.');
      const id = uuidv7();
      const p = await tx.hrPosition.create({ data: { id, companyId: actor.companyId, ...body } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.position', entityId: id, after: toPosition(p) });
      return toPosition(p);
    });
  }

  updatePosition(actor: Actor, id: string, input: Partial<PositionInput>): Promise<PositionDto> {
    const body = positionUpdateSchema.parse(input);
    return this.prisma.tx(async (tx) => {
      const before = await tx.hrPosition.findFirst({ where: { id, companyId: actor.companyId } });
      if (!before) throw new DomainError('HR_POSITION_NOT_FOUND', 'Jabatan tidak ditemukan.');
      if (body.departmentId && !(await tx.hrDepartment.findFirst({ where: { id: body.departmentId, companyId: actor.companyId } }))) throw new DomainError('HR_DEPARTMENT_NOT_FOUND', 'Departemen tidak ditemukan.');
      const p = await tx.hrPosition.update({ where: { id }, data: body });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.position', entityId: id, before: toPosition(before), after: toPosition(p) });
      return toPosition(p);
    });
  }

  createCustomField(actor: Actor, input: CustomFieldInput): Promise<CustomFieldDto> {
    const body = customFieldInputSchema.parse(input);
    return this.prisma.tx(async (tx) => {
      const base = slug(body.label);
      const taken = new Set((await tx.hrCustomField.findMany({ where: { companyId: actor.companyId, key: { startsWith: base } }, select: { key: true } })).map((r) => r.key));
      if ((await tx.hrCustomField.findMany({ where: { companyId: actor.companyId, label: { equals: body.label, mode: 'insensitive' } } })).length) throw new DomainError('HR_DUPLICATE_CUSTOM_FIELD', 'Kolom dengan nama itu sudah ada.');
      let key = base;
      for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
      const id = uuidv7();
      const f = await tx.hrCustomField.create({ data: { id, companyId: actor.companyId, key, label: body.label, description: body.description, type: body.type, options: body.options, section: body.section, required: body.required, sensitive: body.sensitive, selfService: body.selfService, positionIds: body.positionIds, remindDays: body.remindDays } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.custom_field', entityId: id, after: toCustomField(f) });
      return toCustomField(f);
    });
  }

  archiveCustomField(actor: Actor, id: string, archived: boolean): Promise<CustomFieldDto> {
    return this.prisma.tx(async (tx) => {
      const before = await tx.hrCustomField.findFirst({ where: { id, companyId: actor.companyId } });
      if (!before) throw new DomainError('HR_CUSTOM_FIELD_NOT_FOUND', 'Kolom tidak ditemukan.');
      const f = await tx.hrCustomField.update({ where: { id }, data: { archived } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.custom_field', entityId: id, before: { archived: before.archived }, after: { archived } });
      return toCustomField(f);
    });
  }
}
