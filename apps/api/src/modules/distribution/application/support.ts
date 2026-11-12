import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade, type EmployeeInfo, type WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade } from '../../core/products/public/products.facade.js';
import { PartnersFacade } from '../../core/partners/public/partners.facade.js';
import { UsersFacade } from '../../core/users/public/users.facade.js';
import { SettingsService } from '../../core/settings/public/index.js';
import { AccountingFacade } from '../../accounting/public/accounting.facade.js';
import { InventoryFacade } from '../../inventory/public/inventory.facade.js';
import { SalesFacade } from '../../sales/public/sales.facade.js';
import { PurchasingFacade } from '../../purchasing/public/purchasing.facade.js';

export type Db = Tx | PrismaService;
export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const jakartaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
export const ref = (r: { id: string; code: string; name: string } | undefined, id: string) => (r ? { id: r.id, code: r.code, name: r.name } : { id, code: '?', name: '?' });

/** Lookups & checks shared by the distribution services — other modules only through their facades (ADR-001). */
@Injectable()
export class DistributionScope {
  constructor(
    readonly org: OrganizationFacade,
    readonly products: ProductsFacade,
    readonly partners: PartnersFacade,
    readonly users: UsersFacade,
    readonly accounting: AccountingFacade,
    readonly inventory: InventoryFacade,
    readonly sales: SalesFacade,
    readonly purchasing: PurchasingFacade,
    private readonly settings: SettingsService,
  ) {}

  async warehouse(db: Db, actor: Actor, id: string): Promise<WarehouseInfo> {
    const w = (await this.org.warehouses(db, actor.companyId, [id])).get(id);
    if (!w) throw new DomainError('DST_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    if (!canAccessBranch(actor, w.branchId)) throw new DomainError('DST_WAREHOUSE_FORBIDDEN', `Anda tidak punya akses ke gudang ${w.code}`);
    if (w.branchKind === 'STORE') throw new DomainError('DST_WAREHOUSE_STORE', 'Pick list & trip berangkat dari gudang (bukan toko)');
    return w;
  }

  /** Warehouses (not stores) in the actor's branches. */
  async warehouseIds(db: Db, actor: Actor, only?: string): Promise<string[]> {
    if (only) return [(await this.warehouse(db, actor, only)).id];
    const all = await this.org.warehouses(db, actor.companyId);
    return [...all.values()].filter((w) => w.branchKind !== 'STORE' && canAccessBranch(actor, w.branchId)).map((w) => w.id);
  }

  async expenseApprovalMin(db: Db, companyId: string): Promise<number> {
    return (await this.settings.get(companyId, 'distribution', db)).value.expenseApprovalMin;
  }

  /** DST-R08: the driver behind this login, or 403 when the account is not linked to a crew member. */
  async driverOf(db: Db, actor: Actor): Promise<EmployeeInfo> {
    const e = await this.org.employeeOfUser(db, actor.companyId, actor.userId);
    if (!e) throw new DomainError('DST_DRIVER_FORBIDDEN', 'Akun Anda belum dihubungkan ke data sopir');
    return e;
  }

  async names(db: Db, companyId: string, ids: (string | null)[]): Promise<Map<string, string>> {
    return this.users.names(db, companyId, ids.filter((x): x is string => !!x));
  }
}
