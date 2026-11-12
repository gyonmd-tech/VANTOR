import { Injectable } from '@nestjs/common';
import { uuidv7 } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

/** Code of the system-managed in-transit location, one per warehouse (INV-R09). */
export const TRANSIT_CODE = 'TRANSIT';

export type WarehouseInfo = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  branchId: string;
  branchCode: string;
  /** OFFICE | WAREHOUSE | STORE — decides the stock rules (ADR-013). */
  branchKind: string;
};
export type LocationInfo = { id: string; code: string; type: string; isActive: boolean; warehouseId: string };
export type VehicleInfo = { id: string; code: string; plateNo: string; kind: string; branchId: string; capacityCartons: string; capacityKg: string; isActive: boolean };
export type EmployeeInfo = { id: string; code: string; name: string; phone: string | null; position: string; branchId: string; userId: string | null; isActive: boolean };

const WAREHOUSE_SELECT = {
  id: true,
  code: true,
  name: true,
  isActive: true,
  branchId: true,
  branch: { select: { code: true, kind: true } },
} as const;
const toWarehouseInfo = (w: { id: string; code: string; name: string; isActive: boolean; branchId: string; branch: { code: string; kind: string } }): WarehouseInfo => ({
  id: w.id,
  code: w.code,
  name: w.name,
  isActive: w.isActive,
  branchId: w.branchId,
  branchCode: w.branch.code,
  branchKind: w.branch.kind,
});

/** What other modules may ask the organization module (ADR-001: only through public/). */
@Injectable()
export class OrganizationFacade {
  /** Branch code for document numbers, or null if the branch does not belong to the company. */
  async branchCode(tx: Db, companyId: string, branchId: string): Promise<string | null> {
    const b = await tx.branch.findFirst({ where: { id: branchId, companyId }, select: { code: true } });
    return b?.code ?? null;
  }

  async branchSummary(tx: Db, companyId: string, branchIds: string[]) {
    if (branchIds.length === 0) return new Map<string, { id: string; code: string; name: string }>();
    const rows = await tx.branch.findMany({
      where: { companyId, id: { in: branchIds } },
      select: { id: true, code: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Address & phone of branches (M6: where a transfer is dropped). */
  async branchContacts(tx: Db, companyId: string, branchIds: string[]): Promise<Map<string, { id: string; code: string; name: string; address: string | null; phone: string | null }>> {
    if (branchIds.length === 0) return new Map();
    const rows = await tx.branch.findMany({ where: { companyId, id: { in: [...new Set(branchIds)] } }, select: { id: true, code: true, name: true, address: true, phone: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** True when every id is a branch of this company (used to validate user branch access). */
  async allBelong(tx: Db, companyId: string, branchIds: string[]): Promise<boolean> {
    if (branchIds.length === 0) return true;
    const n = await tx.branch.count({ where: { companyId, id: { in: branchIds } } });
    return n === new Set(branchIds).size;
  }

  /** Branch ids by code (upper-cased), for imports. */
  async branchIdsByCode(db: Db, companyId: string): Promise<Map<string, string>> {
    const rows = await db.branch.findMany({ where: { companyId }, select: { id: true, code: true } });
    return new Map(rows.map((r) => [r.code.toUpperCase(), r.id]));
  }

  /** Warehouses of the company (all, or the given ids) with their branch kind. */
  async warehouses(db: Db, companyId: string, ids?: string[]): Promise<Map<string, WarehouseInfo>> {
    const rows = await db.warehouse.findMany({
      where: { companyId, ...(ids ? { id: { in: [...new Set(ids)] } } : {}) },
      select: WAREHOUSE_SELECT,
      orderBy: { code: 'asc' },
    });
    return new Map(rows.map((w) => [w.id, toWarehouseInfo(w)]));
  }

  /** Warehouse ids by code (upper-cased), for imports. */
  async warehouseIdsByCode(db: Db, companyId: string): Promise<Map<string, string>> {
    const rows = await db.warehouse.findMany({ where: { companyId }, select: { id: true, code: true } });
    return new Map(rows.map((r) => [r.code.toUpperCase(), r.id]));
  }

  /** Locations by id, restricted to the company. */
  async locations(db: Db, companyId: string, ids: string[]): Promise<Map<string, LocationInfo>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.location.findMany({
      where: { id: { in: unique }, warehouse: { companyId } },
      select: { id: true, code: true, type: true, isActive: true, warehouseId: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** All locations of the given warehouses (of this company), ordered by code. */
  async locationsOf(db: Db, companyId: string, warehouseIds: string[]): Promise<LocationInfo[]> {
    if (warehouseIds.length === 0) return [];
    return db.location.findMany({
      where: { warehouseId: { in: [...new Set(warehouseIds)] }, warehouse: { companyId } },
      select: { id: true, code: true, type: true, isActive: true, warehouseId: true },
      orderBy: [{ warehouseId: 'asc' }, { code: 'asc' }],
    });
  }

  /** M6: vehicles by id (trip planning, reports). */
  async vehicles(db: Db, companyId: string, ids: string[]): Promise<Map<string, VehicleInfo>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.vehicle.findMany({ where: { companyId, id: { in: unique } } });
    return new Map(rows.map((r) => [r.id, { id: r.id, code: r.code, plateNo: r.plateNo, kind: r.kind, branchId: r.branchId, capacityCartons: r.capacityCartons.toFixed(2), capacityKg: r.capacityKg.toFixed(2), isActive: r.isActive }]));
  }

  /** M6: crew by id. */
  async employees(db: Db, companyId: string, ids: (string | null)[]): Promise<Map<string, EmployeeInfo>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (unique.length === 0) return new Map();
    const rows = await db.employee.findMany({ where: { companyId, id: { in: unique } } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** DST-R08: the employee record behind a login (a driver only works his own trips). */
  async employeeOfUser(db: Db, companyId: string, userId: string): Promise<EmployeeInfo | null> {
    return db.employee.findFirst({ where: { companyId, userId, isActive: true } });
  }

  /** The system TRANSIT location of a warehouse, created on first use (INV-R09). */
  async ensureTransitLocation(tx: Tx, warehouseId: string): Promise<LocationInfo> {
    return tx.location.upsert({
      where: { warehouseId_code: { warehouseId, code: TRANSIT_CODE } },
      create: { id: uuidv7(), warehouseId, code: TRANSIT_CODE, name: 'Barang dalam perjalanan', type: 'TRANSIT' },
      update: {},
      select: { id: true, code: true, type: true, isActive: true, warehouseId: true },
    });
  }
}
