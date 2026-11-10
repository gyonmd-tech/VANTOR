import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { Ref } from '@vantor/contracts';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade } from '../../core/organization/public/organization.facade.js';
import { PartnersFacade, type SupplierRef } from '../../core/partners/public/partners.facade.js';
import { UsersFacade } from '../../core/users/public/users.facade.js';

export type Db = Tx | PrismaService;

export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const refOf = (r: { id: string; code: string; name: string } | undefined, id: string): Ref => (r ? { id: r.id, code: r.code, name: r.name } : { id, code: '?', name: '?' });

/** System actor for work triggered by events (approval outcomes, postings). */
export function systemActor(companyId: string, userId: string | null, requestId: string, roles: string[] = []): Actor {
  return { userId: userId ?? '', companyId, username: 'system', fullName: 'Sistem', roles, roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId, ip: null };
}

/** Lookups shared by the accounting services (facades only, ADR-001). */
@Injectable()
export class AccountingScope {
  constructor(
    readonly org: OrganizationFacade,
    readonly partners: PartnersFacade,
    readonly users: UsersFacade,
  ) {}

  async branches(db: Db, companyId: string, ids: (string | null)[]) {
    return this.org.branchSummary(db, companyId, [...new Set(ids.filter((x): x is string => !!x))]);
  }

  async allBranches(db: Db, companyId: string) {
    const byCode = await this.org.branchIdsByCode(db, companyId);
    const sum = await this.org.branchSummary(db, companyId, [...byCode.values()]);
    return [...sum.values()].sort((a, b) => a.code.localeCompare(b.code));
  }

  /** Head office branch: carries company-level lines with no warehouse. */
  async headOffice(db: Db, companyId: string): Promise<string> {
    const byCode = await this.org.branchIdsByCode(db, companyId);
    const ho = byCode.get('HO') ?? [...byCode.values()][0];
    if (!ho) throw new DomainError('ACC_BRANCH_NOT_FOUND', 'Perusahaan belum punya cabang');
    return ho;
  }

  async warehouseBranches(db: Db, companyId: string): Promise<Map<string, string>> {
    const whs = await this.org.warehouses(db, companyId);
    return new Map([...whs.values()].map((w) => [w.id, w.branchId]));
  }

  async supplier(db: Db, companyId: string, id: string): Promise<SupplierRef> {
    const s = (await this.partners.suppliers(db, companyId, [id])).get(id);
    if (!s || !s.isSupplier) throw new DomainError('ACC_SUPPLIER_NOT_FOUND', 'Supplier tidak ditemukan');
    return s;
  }

  async suppliers(db: Db, companyId: string, ids: string[]) {
    return this.partners.suppliers(db, companyId, ids);
  }

  /** The actor may work on documents of this branch (null = company-wide). */
  assertBranch(actor: Actor, branchId: string, what = 'cabang ini'): void {
    if (!actor.branchIds.includes(branchId)) throw new DomainError('ACC_BRANCH_FORBIDDEN', `Anda tidak punya akses ke ${what}`);
  }
}
