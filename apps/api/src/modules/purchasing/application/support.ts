import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { WarehouseRef } from '@vantor/contracts';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade, type WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade, type StockProductRef } from '../../core/products/public/products.facade.js';
import { PartnersFacade, type SupplierRef } from '../../core/partners/public/partners.facade.js';
import { UsersFacade } from '../../core/users/public/users.facade.js';
import { SettingsService } from '../../core/settings/public/index.js';
import type { VatPolicy } from '../domain/pricing.js';

type Db = Tx | PrismaService;

export const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const whRef = (w: WarehouseInfo | undefined, id: string): WarehouseRef => (w ? { id: w.id, code: w.code, name: w.name } : { id, code: '?', name: '?' });
export const productRef = (p: Pick<StockProductRef, 'id' | 'code' | 'name' | 'baseUom'> | undefined, id: string) =>
  p ? { id: p.id, code: p.code, name: p.name, baseUom: p.baseUom } : { id, code: '?', name: '(produk tidak ditemukan)', baseUom: '' };
export const supplierRef = (s: SupplierRef | undefined, id: string) => (s ? { id: s.id, code: s.code, name: s.name } : { id, code: '?', name: '?' });

/** Lookups & checks shared by the purchasing services (facades only, ADR-001). */
@Injectable()
export class PurchasingScope {
  constructor(
    readonly org: OrganizationFacade,
    readonly products: ProductsFacade,
    readonly partners: PartnersFacade,
    readonly users: UsersFacade,
    private readonly settings: SettingsService,
  ) {}

  /** A warehouse of the company in the actor's branches. */
  async warehouse(db: Db, actor: Actor, id: string): Promise<WarehouseInfo> {
    const w = (await this.org.warehouses(db, actor.companyId, [id])).get(id);
    if (!w) throw new DomainError('PUR_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    if (!canAccessBranch(actor, w.branchId)) throw new DomainError('PUR_WAREHOUSE_FORBIDDEN', `Anda tidak punya akses ke gudang ${w.code}`);
    return w;
  }

  async accessibleWarehouseIds(db: Db, actor: Actor, only?: string): Promise<string[]> {
    if (only) return [(await this.warehouse(db, actor, only)).id];
    const all = await this.org.warehouses(db, actor.companyId);
    return [...all.values()].filter((w) => canAccessBranch(actor, w.branchId)).map((w) => w.id);
  }

  canSee(actor: Actor, w: WarehouseInfo | undefined): boolean {
    return !!w && canAccessBranch(actor, w.branchId);
  }

  /** An active supplier (PUR-R01). */
  async supplier(db: Db, actor: Actor, id: string): Promise<SupplierRef> {
    const s = (await this.partners.suppliers(db, actor.companyId, [id])).get(id);
    if (!s || !s.isSupplier) throw new DomainError('PUR_SUPPLIER_NOT_FOUND', 'Supplier tidak ditemukan');
    if (!s.isActive) throw new DomainError('PUR_SUPPLIER_INACTIVE', `Supplier ${s.code} tidak aktif`);
    return s;
  }

  /** VAT policy from the company tax settings (ADR-009, ADR-015). */
  async vatPolicy(db: Db, companyId: string): Promise<VatPolicy> {
    const tax = (await this.settings.get(companyId, 'tax', db)).value;
    return { vatRate: tax.vatRate, pricesIncludeVat: tax.pricesIncludeVat, isPkp: tax.isPkp };
  }
}
