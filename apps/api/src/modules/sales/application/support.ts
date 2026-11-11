import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade, type WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade } from '../../core/products/public/products.facade.js';
import { PartnersFacade, type CustomerRef } from '../../core/partners/public/partners.facade.js';
import { UsersFacade } from '../../core/users/public/users.facade.js';
import { PricingFacade } from '../../core/pricing/public/pricing.facade.js';
import { SettingsService } from '../../core/settings/public/index.js';
import { AccountingFacade } from '../../accounting/public/accounting.facade.js';
import { InventoryFacade } from '../../inventory/public/inventory.facade.js';

export type Db = Tx | PrismaService;
export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const jakartaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
export const ref = (r: { id: string; code: string; name: string } | undefined, id: string) => (r ? { id: r.id, code: r.code, name: r.name } : { id, code: '?', name: '?' });

const SALES_SUPERVISORS = ['SALES_ADMIN', 'SALES_MANAGER', 'ADMIN'];

/** Lookups & checks shared by the sales services (facades only, ADR-001). */
@Injectable()
export class SalesScope {
  constructor(
    readonly org: OrganizationFacade,
    readonly products: ProductsFacade,
    readonly partners: PartnersFacade,
    readonly users: UsersFacade,
    readonly pricing: PricingFacade,
    readonly accounting: AccountingFacade,
    readonly inventory: InventoryFacade,
    private readonly settings: SettingsService,
  ) {}

  /** SAL-R09: a field salesman (not admin/manager) only works with his own customers. */
  isFieldSalesman(actor: Actor): boolean {
    return actor.roles.includes('SALESMAN') && !actor.roles.some((r) => SALES_SUPERVISORS.includes(r));
  }

  /** Customer ids the actor may see, or null for all. */
  async customerFilter(db: Db, actor: Actor): Promise<string[] | null> {
    return this.isFieldSalesman(actor) ? this.partners.customerIdsOfSalesman(db, actor.companyId, actor.userId) : null;
  }

  async customer(db: Db, actor: Actor, id: string, opts: { forOrder?: boolean } = {}): Promise<CustomerRef> {
    const c = (await this.partners.customers(db, actor.companyId, [id])).get(id);
    if (!c || !c.isCustomer) throw new DomainError('SAL_CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan');
    if (this.isFieldSalesman(actor) && c.salesmanId !== actor.userId) throw new DomainError('SAL_CUSTOMER_FORBIDDEN', `${c.code} bukan pelanggan Anda`);
    if (opts.forOrder) {
      if (!c.isActive) throw new DomainError('SAL_CUSTOMER_INACTIVE', `Pelanggan ${c.code} tidak aktif`);
      if (!c.priceListId) throw new DomainError('SAL_CUSTOMER_NO_PRICE_LIST', `Pelanggan ${c.code} belum punya daftar harga`);
    }
    return c;
  }

  async warehouse(db: Db, actor: Actor, id: string): Promise<WarehouseInfo> {
    const w = (await this.org.warehouses(db, actor.companyId, [id])).get(id);
    if (!w) throw new DomainError('SAL_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    if (!canAccessBranch(actor, w.branchId)) throw new DomainError('SAL_WAREHOUSE_FORBIDDEN', `Anda tidak punya akses ke gudang ${w.code}`);
    if (w.branchKind === 'STORE') throw new DomainError('SAL_WAREHOUSE_STORE', 'Sales order grosir dikirim dari gudang (bukan toko) — ADR-019');
    return w;
  }

  async taxPolicy(db: Db, companyId: string) {
    const tax = (await this.settings.get(companyId, 'tax', db)).value;
    return { vatRate: tax.vatRate, pricesIncludeVat: tax.pricesIncludeVat };
  }

  async salesPolicy(db: Db, companyId: string) {
    return (await this.settings.get(companyId, 'sales', db)).value;
  }

  /** SAL-R04: manual discount authority of the actor (managers unlimited). */
  async maxDiscount(db: Db, actor: Actor): Promise<number> {
    if (actor.roles.includes('SALES_MANAGER') || actor.roles.includes('ADMIN')) return 100;
    const p = await this.salesPolicy(db, actor.companyId);
    if (actor.roles.includes('SALES_ADMIN')) return p.maxDiscountAdmin;
    if (actor.roles.includes('SALESMAN')) return p.maxDiscountSalesman;
    return 0;
  }

  async names(db: Db, companyId: string, ids: (string | null)[]): Promise<Map<string, string>> {
    return this.users.names(db, companyId, ids.filter((x): x is string => !!x));
  }
}
