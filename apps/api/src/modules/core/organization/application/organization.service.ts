import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type {
  BranchDto,
  BranchInputDto,
  LocationDto,
  LocationInputDto,
  WarehouseInputDto,
} from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { TRANSIT_CODE } from '../public/organization.facade.js';

/** Cabang → gudang → lokasi rak (docs/foundation/02 §2, CORE-R08). */
@Injectable()
export class OrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listBranches(actor: Actor): Promise<BranchDto[]> {
    const rows = await this.prisma.branch.findMany({
      where: { companyId: actor.companyId },
      orderBy: { code: 'asc' },
      include: {
        warehouses: { orderBy: { code: 'asc' }, include: { _count: { select: { locations: true } } } },
      },
    });
    return rows.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      kind: b.kind as BranchDto['kind'],
      address: b.address,
      phone: b.phone,
      isActive: b.isActive,
      warehouses: b.warehouses.map((w) => ({
        id: w.id,
        branchId: w.branchId,
        code: w.code,
        name: w.name,
        isActive: w.isActive,
        locationCount: w._count.locations,
      })),
    }));
  }

  createBranch(actor: Actor, dto: BranchInputDto) {
    return this.prisma.tx(async (tx) => {
      const row = await unique(() =>
        tx.branch.create({ data: { id: uuidv7(), companyId: actor.companyId, ...dto } }),
        'CORE_DUPLICATE_BRANCH_CODE',
        'Kode cabang sudah dipakai.',
      );
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'core.branch', entityId: row.id, after: row });
      // The creator gets access to the new branch so it is immediately usable.
      await tx.userBranchAccess.create({ data: { userId: actor.userId, branchId: row.id } });
      return row;
    });
  }

  updateBranch(actor: Actor, id: string, dto: BranchInputDto) {
    return this.prisma.tx(async (tx) => {
      const before = await this.mustGetBranch(tx, actor, id);
      const row = await unique(
        () => tx.branch.update({ where: { id }, data: { ...dto, updatedAt: new Date() } }),
        'CORE_DUPLICATE_BRANCH_CODE',
        'Kode cabang sudah dipakai.',
      );
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.branch', entityId: id, before, after: row });
      return row;
    });
  }

  createWarehouse(actor: Actor, dto: WarehouseInputDto) {
    return this.prisma.tx(async (tx) => {
      await this.mustGetBranch(tx, actor, dto.branchId);
      const row = await unique(
        () => tx.warehouse.create({ data: { id: uuidv7(), companyId: actor.companyId, ...dto } }),
        'CORE_DUPLICATE_WAREHOUSE_CODE',
        'Kode gudang sudah dipakai.',
      );
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'core.warehouse', entityId: row.id, after: row });
      return row;
    });
  }

  updateWarehouse(actor: Actor, id: string, dto: WarehouseInputDto) {
    return this.prisma.tx(async (tx) => {
      const before = await this.mustGetWarehouse(tx, actor, id);
      await this.mustGetBranch(tx, actor, dto.branchId);
      const row = await unique(
        () => tx.warehouse.update({ where: { id }, data: dto }),
        'CORE_DUPLICATE_WAREHOUSE_CODE',
        'Kode gudang sudah dipakai.',
      );
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.warehouse', entityId: id, before, after: row });
      return row;
    });
  }

  async listLocations(actor: Actor, warehouseId: string): Promise<LocationDto[]> {
    await this.mustGetWarehouse(this.prisma, actor, warehouseId);
    const rows = await this.prisma.location.findMany({ where: { warehouseId }, orderBy: { code: 'asc' } });
    return rows.map(toLocationDto);
  }

  createLocation(actor: Actor, warehouseId: string, dto: LocationInputDto) {
    return this.prisma.tx(async (tx) => {
      await this.mustGetWarehouse(tx, actor, warehouseId);
      assertNotReserved(dto.code);
      const row = await unique(
        () => tx.location.create({ data: { id: uuidv7(), warehouseId, ...dto } }),
        'CORE_DUPLICATE_LOCATION_CODE',
        'Kode lokasi sudah dipakai di gudang ini.',
      );
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'core.location', entityId: row.id, after: row });
      return toLocationDto(row);
    });
  }

  updateLocation(actor: Actor, id: string, dto: LocationInputDto) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.location.findFirst({
        where: { id, warehouse: { companyId: actor.companyId } },
      });
      if (!before) throw new DomainError('CORE_LOCATION_NOT_FOUND', 'Lokasi tidak ditemukan.');
      // INV-R09: the TRANSIT location is managed by the system.
      if (before.type === 'TRANSIT') throw new DomainError('CORE_LOCATION_SYSTEM_MANAGED', 'Lokasi TRANSIT dikelola sistem dan tidak bisa diubah.');
      assertNotReserved(dto.code);
      const row = await unique(
        () => tx.location.update({ where: { id }, data: dto }),
        'CORE_DUPLICATE_LOCATION_CODE',
        'Kode lokasi sudah dipakai di gudang ini.',
      );
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.location', entityId: id, before, after: row });
      return toLocationDto(row);
    });
  }

  private async mustGetBranch(db: Tx | PrismaService, actor: Actor, id: string) {
    const b = await db.branch.findFirst({ where: { id, companyId: actor.companyId } });
    if (!b) throw new DomainError('CORE_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    return b;
  }

  private async mustGetWarehouse(db: Tx | PrismaService, actor: Actor, id: string) {
    const w = await db.warehouse.findFirst({ where: { id, companyId: actor.companyId } });
    if (!w) throw new DomainError('CORE_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan.');
    return w;
  }
}

function assertNotReserved(code: string) {
  if (code === TRANSIT_CODE) throw new DomainError('CORE_LOCATION_RESERVED', `Kode ${TRANSIT_CODE} dipakai sistem untuk barang dalam perjalanan.`);
}

function toLocationDto(r: { id: string; warehouseId: string; code: string; name: string; type: string; isActive: boolean }): LocationDto {
  return { id: r.id, warehouseId: r.warehouseId, code: r.code, name: r.name, type: r.type as LocationDto['type'], isActive: r.isActive };
}

/** Turn a unique-constraint violation into a stable domain error (409). */
async function unique<T>(fn: () => Promise<T>, code: string, message: string): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new DomainError(code, message);
    }
    throw e;
  }
}
