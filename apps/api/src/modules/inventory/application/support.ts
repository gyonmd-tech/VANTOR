import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { ProductBrief, WarehouseBrief } from '@vantor/contracts';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade, type WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade, type ProductRef } from '../../core/products/public/products.facade.js';

type Db = Tx | PrismaService;

export const toWarehouseBrief = (w: WarehouseInfo): WarehouseBrief => ({
  id: w.id,
  code: w.code,
  name: w.name,
  branchCode: w.branchCode,
  isStore: w.branchKind === 'STORE',
});
export const toProductBrief = (p: Pick<ProductRef, 'id' | 'code' | 'name' | 'baseUom'> | undefined, id: string): ProductBrief =>
  p ? { id: p.id, code: p.code, name: p.name, baseUom: p.baseUom } : { id, code: '?', name: '(produk tidak ditemukan)', baseUom: '' };
export const isoDate = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Warehouse lookups with branch-scope checks (docs/foundation/08 §1), shared by the inventory services. */
@Injectable()
export class InventoryScope {
  constructor(
    readonly org: OrganizationFacade,
    readonly products: ProductsFacade,
  ) {}

  /** A warehouse of the company the actor may access, or 404/403. */
  async warehouse(db: Db, actor: Actor, warehouseId: string): Promise<WarehouseInfo> {
    const wh = (await this.org.warehouses(db, actor.companyId, [warehouseId])).get(warehouseId);
    if (!wh) throw new DomainError('INV_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    if (!canAccessBranch(actor, wh.branchId)) throw new DomainError('INV_WAREHOUSE_FORBIDDEN', `Anda tidak punya akses ke gudang ${wh.code}`);
    return wh;
  }

  /** Warehouses in the actor's branches (optionally narrowed to one). */
  async accessible(db: Db, actor: Actor, only?: string): Promise<Map<string, WarehouseInfo>> {
    if (only) {
      const wh = await this.warehouse(db, actor, only);
      return new Map([[wh.id, wh]]);
    }
    const all = await this.org.warehouses(db, actor.companyId);
    return new Map([...all].filter(([, w]) => canAccessBranch(actor, w.branchId)));
  }

  canView(actor: Actor, wh: WarehouseInfo): boolean {
    return canAccessBranch(actor, wh.branchId);
  }
}
