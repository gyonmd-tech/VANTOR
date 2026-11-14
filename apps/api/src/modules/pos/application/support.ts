import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { OverrideKind, PosContextDto, SaleDto, SettingValue } from '@vantor/contracts';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { OrganizationFacade, type WarehouseInfo } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade } from '../../core/products/public/products.facade.js';
import { PartnersFacade } from '../../core/partners/public/partners.facade.js';
import { UsersFacade } from '../../core/users/public/users.facade.js';
import { PricingFacade } from '../../core/pricing/public/pricing.facade.js';
import { SettingsService } from '../../core/settings/public/index.js';
import { AccountingFacade } from '../../accounting/public/accounting.facade.js';
import { InventoryFacade } from '../../inventory/public/inventory.facade.js';
import { SalesFacade } from '../../sales/public/sales.facade.js';

export type Db = Tx | PrismaService;
export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const jakartaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
/** Readable random code (no 0/O/1/I). */
export function randomCode(length: number): string {
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(length);
  let s = '';
  for (let i = 0; i < length; i++) s += ALPHABET[bytes[i]! % ALPHABET.length];
  return s;
}

export type TerminalRow = { id: string; companyId: string; code: string; name: string; branchId: string; warehouseId: string; locationId: string; receiptWidth: number; isActive: boolean; deviceTokenHash: string | null };
export type PosPolicy = SettingValue<'pos'>;
/** How long a store-head approval may be used for the action it was given for. */
const OVERRIDE_TTL_MS = 3 * 60_000;

/** Lookups & checks shared by the POS services — other modules only through their facades (ADR-001). */
@Injectable()
export class PosScope {
  constructor(
    readonly org: OrganizationFacade,
    readonly products: ProductsFacade,
    readonly partners: PartnersFacade,
    readonly users: UsersFacade,
    readonly pricing: PricingFacade,
    readonly accounting: AccountingFacade,
    readonly inventory: InventoryFacade,
    readonly sales: SalesFacade,
    private readonly settings: SettingsService,
  ) {}

  policy(db: Db, companyId: string): Promise<PosPolicy> {
    return this.settings.get(companyId, 'pos', db).then((s) => s.value);
  }

  async tax(db: Db, companyId: string): Promise<{ vatRate: string; pricesIncludeVat: boolean }> {
    const t = (await this.settings.get(companyId, 'tax', db)).value;
    return { vatRate: t.vatRate, pricesIncludeVat: t.pricesIncludeVat };
  }

  async overdueThreshold(db: Db, companyId: string): Promise<number> {
    return (await this.settings.get(companyId, 'sales', db)).value.overdueDays;
  }

  /** The store a register sale belongs to (name/address/phone/NPWP on the receipt). */
  async storeInfo(db: Db, companyId: string, branchId: string): Promise<SaleDto['store']> {
    const company = (await this.settings.get(companyId, 'company.profile', db)).value;
    const b = (await this.org.branchContacts(db, companyId, [branchId])).get(branchId);
    return { name: company.tradeName || company.legalName, address: b ? [b.name, b.address].filter(Boolean).join(' — ') : '', phone: b?.phone ?? company.phone, npwp: company.npwp };
  }

  /** A store warehouse the actor may work in. */
  async storeWarehouse(db: Db, actor: Actor, id: string): Promise<WarehouseInfo> {
    const w = (await this.org.warehouses(db, actor.companyId, [id])).get(id);
    if (!w) throw new DomainError('POS_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    if (w.branchKind !== 'STORE') throw new DomainError('POS_WAREHOUSE_NOT_STORE', 'Terminal kasir hanya untuk gudang toko');
    if (!canAccessBranch(actor, w.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', `Anda tidak punya akses ke toko ${w.code}`);
    return w;
  }

  /** Stores (branches of kind STORE) the actor may see — back-office lists. */
  async storeBranchIds(db: Db, actor: Actor, only?: string): Promise<string[]> {
    const all = await this.org.warehouses(db, actor.companyId);
    const ids = [...new Set([...all.values()].filter((w) => w.branchKind === 'STORE' && canAccessBranch(actor, w.branchId)).map((w) => w.branchId))];
    if (only) {
      if (!ids.includes(only)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko ini');
      return [only];
    }
    return ids;
  }

  /**
   * ADR-025 §3: a register call carries the terminal id and its device token. The cashier must be
   * allowed in the terminal's store; a revoked or inactive terminal stops working at once.
   */
  async device(db: Db, actor: Actor, terminalId: string | undefined, token: string | undefined): Promise<TerminalRow> {
    if (!terminalId || !token) throw new DomainError('POS_DEVICE_FORBIDDEN', 'Perangkat kasir belum diaktifkan');
    const t = await db.posTerminal.findFirst({ where: { id: terminalId, companyId: actor.companyId } });
    if (!t || !t.isActive || !t.deviceTokenHash || t.deviceTokenHash !== sha256(token)) throw new DomainError('POS_DEVICE_FORBIDDEN', 'Perangkat kasir tidak dikenal atau sudah dicabut — aktifkan ulang');
    if (!canAccessBranch(actor, t.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak terdaftar di toko terminal ini');
    return t;
  }

  /** Store-head approval (spec m7 Keamanan): PIN checked by the users module, one-time token returned. */
  async grantOverride(tx: Tx, actor: Actor, t: TerminalRow, input: { kind: OverrideKind; username: string; pin: string; value: string | null; context: string | null }): Promise<{ token: string; approver: { id: string; fullName: string }; expiresAt: Date }> {
    const approver = await this.users.verifyPin(tx, { companyId: actor.companyId, username: input.username, pin: input.pin, permission: 'pos.override.approve', branchId: t.branchId });
    if (approver.id === actor.userId && !actor.permissions.has('pos.override.approve')) throw new DomainError('CORE_PIN_INVALID', 'Username atau PIN atasan salah');
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + OVERRIDE_TTL_MS);
    await tx.posOverride.create({ data: { id: uuidv7(), companyId: actor.companyId, terminalId: t.id, branchId: t.branchId, kind: input.kind, cashierId: actor.userId, approverId: approver.id, value: input.value, context: input.context, tokenHash: sha256(token), expiresAt } });
    return { token, approver, expiresAt };
  }

  /** Use an approval once, for the same terminal, cashier and kind. Returns the override id. */
  async consumeOverride(tx: Tx, actor: Actor, terminalId: string, token: string | null, kind: OverrideKind, usedFor: string): Promise<{ id: string; approverId: string; value: string | null }> {
    if (!token) throw new DomainError('POS_OVERRIDE_REQUIRED', `Perlu PIN Kepala Toko (${kind})`);
    const o = await tx.posOverride.findFirst({ where: { companyId: actor.companyId, tokenHash: sha256(token) } });
    if (!o || o.kind !== kind || o.terminalId !== terminalId || o.cashierId !== actor.userId) throw new DomainError('POS_OVERRIDE_INVALID', 'Persetujuan atasan tidak berlaku untuk aksi ini');
    if (o.usedAt && o.usedFor !== usedFor) throw new DomainError('POS_OVERRIDE_INVALID', 'Persetujuan atasan sudah dipakai — minta PIN lagi');
    if (!o.usedAt && o.expiresAt < new Date()) throw new DomainError('POS_OVERRIDE_EXPIRED', 'Persetujuan atasan kedaluwarsa — minta PIN lagi');
    if (!o.usedAt) await tx.posOverride.update({ where: { id: o.id }, data: { usedAt: new Date(), usedFor } });
    return { id: o.id, approverId: o.approverId, value: o.value };
  }

  names(db: Db, companyId: string, ids: (string | null)[]): Promise<Map<string, string>> {
    return this.users.names(db, companyId, ids.filter((x): x is string => !!x));
  }

  weighed(p: PosPolicy): PosContextDto['weighed'] {
    return { prefix: p.weighedPrefix, pluLength: p.weighedPluLength, value: p.weighedValue, decimals: p.weighedDecimals };
  }

  limits(p: PosPolicy): PosContextDto['limits'] {
    return { maxDiscountCashier: p.maxDiscountCashier, maxDiscountHead: p.maxDiscountHead, cashDropAt: p.cashDropAt, returnPinFrom: p.returnPinFrom, returnDays: p.returnDays, drawerVarianceMax: p.drawerVarianceMax };
  }
}
