import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { EmployeeDto, EmployeePosition, VehicleDto, VehicleKind } from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';

type VehicleData = { code: string; plateNo: string; kind: string; branchId: string; capacityCartons: string; capacityKg: string; isActive: boolean };
type EmployeeData = { code: string; name: string; phone: string | null; position: string; branchId: string; userId: string | null; isActive: boolean };

/** Fleet & crew master data (spec m6 D1): vehicles, drivers and helpers. */
@Injectable()
export class FleetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async branches(db: Tx | PrismaService, companyId: string, ids: string[]) {
    const rows = await db.branch.findMany({ where: { companyId, id: { in: [...new Set(ids)] } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((b) => [b.id, b]));
  }

  private async assertBranch(tx: Tx, companyId: string, branchId: string) {
    if (!(await this.branches(tx, companyId, [branchId])).has(branchId)) throw new DomainError('CORE_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
  }

  // ── Vehicles ──
  async listVehicles(actor: Actor): Promise<VehicleDto[]> {
    const rows = await this.prisma.vehicle.findMany({ where: { companyId: actor.companyId }, orderBy: { code: 'asc' } });
    const br = await this.branches(this.prisma, actor.companyId, rows.map((r) => r.branchId));
    return rows.map((r) => this.vehicleDto(r, br));
  }

  private vehicleDto(r: Prisma.VehicleGetPayload<object>, br: Map<string, { id: string; code: string; name: string }>): VehicleDto {
    return { id: r.id, code: r.code, plateNo: r.plateNo, kind: r.kind as VehicleKind, branch: br.get(r.branchId) ?? { id: r.branchId, code: '?', name: '?' }, capacityCartons: r.capacityCartons.toFixed(2), capacityKg: r.capacityKg.toFixed(2), isActive: r.isActive };
  }

  saveVehicle(actor: Actor, id: string | null, dto: VehicleData): Promise<VehicleDto> {
    return this.prisma.tx(async (tx) => {
      await this.assertBranch(tx, actor.companyId, dto.branchId);
      const row = await unique(async () => {
        if (id === null) return tx.vehicle.create({ data: { id: uuidv7(), companyId: actor.companyId, ...dto } });
        if (!(await tx.vehicle.findFirst({ where: { id, companyId: actor.companyId } }))) throw new DomainError('CORE_VEHICLE_NOT_FOUND', 'Armada tidak ditemukan.');
        return tx.vehicle.update({ where: { id }, data: dto });
      }, 'CORE_DUPLICATE_VEHICLE_CODE', 'Kode armada sudah dipakai.');
      await this.audit.record(tx, actor, { action: id ? 'UPDATE' : 'CREATE', entity: 'core.vehicle', entityId: row.id, after: { code: row.code, plateNo: row.plateNo, isActive: row.isActive } });
      return this.vehicleDto(row, await this.branches(tx, actor.companyId, [row.branchId]));
    });
  }

  // ── Employees ──
  async listEmployees(actor: Actor, position?: string): Promise<EmployeeDto[]> {
    const rows = await this.prisma.employee.findMany({ where: { companyId: actor.companyId, ...(position ? { position } : {}) }, orderBy: { code: 'asc' } });
    return this.employeeDtos(this.prisma, actor.companyId, rows);
  }

  private async employeeDtos(db: Tx | PrismaService, companyId: string, rows: Prisma.EmployeeGetPayload<object>[]): Promise<EmployeeDto[]> {
    const br = await this.branches(db, companyId, rows.map((r) => r.branchId));
    const users = await db.user.findMany({ where: { companyId, id: { in: rows.map((r) => r.userId).filter((x): x is string => !!x) } }, select: { id: true, username: true } });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      phone: r.phone,
      position: r.position as EmployeePosition,
      branch: br.get(r.branchId) ?? { id: r.branchId, code: '?', name: '?' },
      user: users.find((u) => u.id === r.userId) ?? null,
      isActive: r.isActive,
    }));
  }

  saveEmployee(actor: Actor, id: string | null, dto: EmployeeData): Promise<EmployeeDto> {
    return this.prisma.tx(async (tx) => {
      await this.assertBranch(tx, actor.companyId, dto.branchId);
      if (dto.userId) {
        const u = await tx.user.findFirst({ where: { id: dto.userId, companyId: actor.companyId }, select: { id: true } });
        if (!u) throw new DomainError('CORE_USER_NOT_FOUND', 'Akun pengguna tidak ditemukan.');
        const taken = await tx.employee.findFirst({ where: { userId: dto.userId, ...(id ? { id: { not: id } } : {}) }, select: { code: true } });
        if (taken) throw new DomainError('CORE_DUPLICATE_EMPLOYEE_USER', `Akun ini sudah dipakai karyawan ${taken.code}.`);
      }
      const row = await unique(async () => {
        if (id === null) return tx.employee.create({ data: { id: uuidv7(), companyId: actor.companyId, ...dto } });
        if (!(await tx.employee.findFirst({ where: { id, companyId: actor.companyId } }))) throw new DomainError('CORE_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
        return tx.employee.update({ where: { id }, data: dto });
      }, 'CORE_DUPLICATE_EMPLOYEE_CODE', 'Kode karyawan sudah dipakai.');
      await this.audit.record(tx, actor, { action: id ? 'UPDATE' : 'CREATE', entity: 'core.employee', entityId: row.id, after: { code: row.code, name: row.name, position: row.position, userId: row.userId, isActive: row.isActive } });
      return (await this.employeeDtos(tx, actor.companyId, [row]))[0]!;
    });
  }

  /** Users that can be linked to a driver: active accounts holding the Sopir role. */
  async driverUsers(actor: Actor): Promise<{ id: string; username: string; fullName: string }[]> {
    return this.prisma.user.findMany({ where: { companyId: actor.companyId, isActive: true, roles: { some: { role: { code: 'DRIVER' } } } }, select: { id: true, username: true, fullName: true }, orderBy: { username: 'asc' } });
  }
}

async function unique<T>(fn: () => Promise<T>, code: string, message: string): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new DomainError(code, message);
    throw e;
  }
}
