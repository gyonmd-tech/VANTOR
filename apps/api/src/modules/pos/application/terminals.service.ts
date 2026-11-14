import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import { Prisma } from '../../../generated/prisma/client.js';
import { DEFAULT_DEVICE_PROFILE, deviceProfileSchema, type DeviceProfile, type OverrideGrantDto, type OverrideKind, type ProviderDto, type ProviderMethod, type TerminalDto } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { PosScope, dateOnly, randomCode, sha256, type Db } from './support.js';

export type TerminalData = { code: string; name: string; warehouseId: string; receiptWidth: number; isActive: boolean; deviceProfile?: DeviceProfile };
export type ProviderData = { code: string; name: string; method: ProviderMethod; mdrPct: string; bankCashAccountId: string | null; isActive: boolean };
export type OverrideData = { kind: OverrideKind; username: string; pin: string; value: string | null; context: string | null };
const ACTIVATION_TTL_MS = 24 * 3600_000;

/** Terminals (activation & revocation, ADR-025 §3), payment providers (ADR-026), store-head overrides. */
@Injectable()
export class TerminalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: PosScope,
  ) {}

  /** Stores (branches of kind STORE) the actor may work with — filters & deposit form. */
  async stores(actor: Actor): Promise<{ id: string; code: string; name: string; warehouses: { id: string; code: string; name: string }[] }[]> {
    const ids = await this.scope.storeBranchIds(this.prisma, actor);
    const b = await this.scope.org.branchContacts(this.prisma, actor.companyId, ids);
    const whs = [...(await this.scope.org.warehouses(this.prisma, actor.companyId)).values()];
    return ids
      .map((id) => ({ id, code: b.get(id)?.code ?? '?', name: b.get(id)?.name ?? '?', warehouses: whs.filter((w) => w.branchId === id).map((w) => ({ id: w.id, code: w.code, name: w.name })) }))
      .sort((x, y) => x.code.localeCompare(y.code));
  }

  // ── Terminals ──
  async list(actor: Actor, branchId?: string): Promise<TerminalDto[]> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, branchId);
    const rows = await this.prisma.posTerminal.findMany({ where: { companyId: actor.companyId, branchId: { in: branches } }, orderBy: { code: 'asc' } });
    return this.dtos(this.prisma, actor, rows);
  }

  async dtos(db: Db, actor: Actor, rows: Prisma.PosTerminalGetPayload<object>[]): Promise<TerminalDto[]> {
    if (rows.length === 0) return [];
    const whs = await this.scope.org.warehouses(db, actor.companyId, [...new Set(rows.map((r) => r.warehouseId))]);
    const locs = await this.scope.org.locations(db, actor.companyId, rows.map((r) => r.locationId));
    const branches = await this.scope.org.branchContacts(db, actor.companyId, rows.map((r) => r.branchId));
    const days = await db.posTerminalDay.findMany({ where: { terminalId: { in: rows.map((r) => r.id) }, status: 'OPEN' } });
    const sessions = await db.posDrawerSession.findMany({ where: { terminalId: { in: rows.map((r) => r.id) }, status: 'OPEN' } });
    const names = await this.scope.names(db, actor.companyId, sessions.map((s) => s.cashierId));
    const ranges = await db.posNumberRange.findMany({ where: { terminalId: { in: rows.map((r) => r.id) }, status: { in: ['ACTIVE', 'NEXT'] } } });
    const left = (id: string) => {
      const rs = ranges.filter((x) => x.terminalId === id);
      return rs.length ? rs.reduce((n, x) => n + x.endNo - (x.lastUsed ?? x.startNo - 1), 0) : null;
    };
    return rows.map((r) => {
      const w = whs.get(r.warehouseId);
      const b = branches.get(r.branchId);
      const d = days.find((x) => x.terminalId === r.id);
      const s = sessions.find((x) => x.terminalId === r.id);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        branch: { id: r.branchId, code: b?.code ?? '?', name: b?.name ?? '?' },
        warehouse: { id: r.warehouseId, code: w?.code ?? '?', name: w?.name ?? '?' },
        location: { id: r.locationId, code: locs.get(r.locationId)?.code ?? '?' },
        receiptWidth: r.receiptWidth,
        deviceProfile: deviceProfileSchema.parse(r.deviceProfile ?? {}),
        isActive: r.isActive,
        activated: !!r.deviceTokenHash,
        activatedAt: r.activatedAt?.toISOString() ?? null,
        activationPending: !!r.activationCodeHash && !!r.activationExpiresAt && r.activationExpiresAt > new Date(),
        lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
        lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
        queueReported: r.queueReported,
        numbersLeft: left(r.id),
        openDay: d ? { id: d.id, businessDate: dateOnly(d.businessDate) } : null,
        openSession: s ? { id: s.id, cashier: names.get(s.cashierId) ?? '?' } : null,
      };
    });
  }

  private async saleLocation(db: Db, actor: Actor, warehouseId: string): Promise<string> {
    const locs = await this.scope.org.locationsOf(db, actor.companyId, [warehouseId]);
    const loc = locs.find((l) => l.isActive && l.type === 'DISPLAY') ?? locs.find((l) => l.isActive && l.type === 'STORAGE');
    if (!loc) throw new DomainError('POS_LOCATION_NOT_FOUND', 'Gudang toko belum punya rak display');
    return loc.id;
  }

  create(actor: Actor, dto: TerminalData): Promise<TerminalDto> {
    return this.prisma.tx(async (tx) => {
      const wh = await this.scope.storeWarehouse(tx, actor, dto.warehouseId);
      const id = uuidv7();
      try {
        await tx.posTerminal.create({ data: { id, companyId: actor.companyId, code: dto.code, name: dto.name, branchId: wh.branchId, warehouseId: wh.id, locationId: await this.saleLocation(tx, actor, wh.id), receiptWidth: dto.receiptWidth, isActive: dto.isActive, deviceProfile: (dto.deviceProfile ?? DEFAULT_DEVICE_PROFILE) as Prisma.InputJsonValue } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new DomainError('POS_DUPLICATE_TERMINAL', `Kode terminal ${dto.code} sudah dipakai`);
        throw e;
      }
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'pos.terminal', entityId: id, after: { code: dto.code, store: wh.code } });
      return (await this.dtos(tx, actor, [await tx.posTerminal.findUniqueOrThrow({ where: { id } })]))[0]!;
    });
  }

  update(actor: Actor, id: string, dto: TerminalData): Promise<TerminalDto> {
    return this.prisma.tx(async (tx) => {
      const t = await this.own(tx, actor, id);
      const wh = await this.scope.storeWarehouse(tx, actor, dto.warehouseId);
      if (wh.branchId !== t.branchId) throw new DomainError('POS_TERMINAL_STORE_FIXED', 'Toko terminal tidak bisa dipindah — buat terminal baru');
      const open = await tx.posDrawerSession.count({ where: { terminalId: id, status: 'OPEN' } });
      if (!dto.isActive && open > 0) throw new DomainError('POS_TERMINAL_STATE_CONFLICT', 'Tutup sesi kasir yang masih berjalan dulu');
      await tx.posTerminal.update({ where: { id }, data: { code: dto.code, name: dto.name, warehouseId: wh.id, locationId: wh.id === t.warehouseId ? t.locationId : await this.saleLocation(tx, actor, wh.id), receiptWidth: dto.receiptWidth, isActive: dto.isActive, ...(dto.deviceProfile ? { deviceProfile: dto.deviceProfile as Prisma.InputJsonValue } : {}) } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'pos.terminal', entityId: id, after: { code: dto.code, isActive: dto.isActive } });
      return (await this.dtos(tx, actor, [await tx.posTerminal.findUniqueOrThrow({ where: { id } })]))[0]!;
    });
  }

  /** A one-time code (24 h) the store head reads out to activate a cashier PC/tablet. */
  issueActivation(actor: Actor, id: string): Promise<{ activationCode: string; expiresAt: string }> {
    return this.prisma.tx(async (tx) => {
      const t = await this.own(tx, actor, id);
      if (!t.isActive) throw new DomainError('POS_TERMINAL_INACTIVE', 'Terminal nonaktif');
      const code = randomCode(8);
      const expiresAt = new Date(Date.now() + ACTIVATION_TTL_MS);
      await tx.posTerminal.update({ where: { id }, data: { activationCodeHash: await hash(code), activationExpiresAt: expiresAt } });
      await this.audit.record(tx, actor, { action: 'ISSUE_ACTIVATION', entity: 'pos.terminal', entityId: id, after: { code: t.code } });
      return { activationCode: code, expiresAt: expiresAt.toISOString() };
    });
  }

  revoke(actor: Actor, id: string): Promise<TerminalDto> {
    return this.prisma.tx(async (tx) => {
      const t = await this.own(tx, actor, id);
      await tx.posTerminal.update({ where: { id }, data: { deviceTokenHash: null, activatedAt: null, activationCodeHash: null, activationExpiresAt: null } });
      // POS-R29: paired customer displays stop with the terminal.
      await tx.posDisplayPairing.deleteMany({ where: { terminalId: id } });
      await this.audit.record(tx, actor, { action: 'REVOKE', entity: 'pos.terminal', entityId: id, after: { code: t.code } });
      return (await this.dtos(tx, actor, [await tx.posTerminal.findUniqueOrThrow({ where: { id } })]))[0]!;
    });
  }

  /** On the cashier device: the terminal code + the store head's code → a device token kept in the browser. */
  activate(actor: Actor, dto: { terminalCode: string; activationCode: string }): Promise<{ terminalId: string; token: string; terminal: TerminalDto }> {
    return this.prisma.tx(async (tx) => {
      const t = await tx.posTerminal.findFirst({ where: { companyId: actor.companyId, code: dto.terminalCode } });
      const valid = !!t && t.isActive && !!t.activationCodeHash && !!t.activationExpiresAt && t.activationExpiresAt > new Date() && (await verify(t.activationCodeHash, dto.activationCode).catch(() => false));
      if (!t || !valid) throw new DomainError('POS_ACTIVATION_INVALID', 'Kode terminal atau kode aktivasi salah/kedaluwarsa');
      if (!canAccessBranch(actor, t.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak terdaftar di toko terminal ini');
      const token = randomBytes(32).toString('base64url');
      await tx.posTerminal.update({ where: { id: t.id }, data: { deviceTokenHash: sha256(token), activatedAt: new Date(), activationCodeHash: null, activationExpiresAt: null, lastSeenAt: new Date() } });
      await this.audit.record(tx, actor, { action: 'ACTIVATE', entity: 'pos.terminal', entityId: t.id, after: { code: t.code } });
      return { terminalId: t.id, token, terminal: (await this.dtos(tx, actor, [await tx.posTerminal.findUniqueOrThrow({ where: { id: t.id } })]))[0]! };
    });
  }

  private async own(db: Db, actor: Actor, id: string) {
    const t = await db.posTerminal.findFirst({ where: { id, companyId: actor.companyId } });
    if (!t) throw new DomainError('POS_TERMINAL_NOT_FOUND', 'Terminal tidak ditemukan');
    if (!canAccessBranch(actor, t.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko terminal ini');
    return t;
  }

  // ── Overrides ──
  override(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: OverrideData): Promise<OverrideGrantDto> {
    return this.prisma.tx(async (tx) => {
      const t = await this.scope.device(tx, actor, terminalId, token);
      const g = await this.scope.grantOverride(tx, actor, t, { kind: dto.kind, username: dto.username, pin: dto.pin, value: dto.value, context: dto.context });
      await this.audit.record(tx, actor, { action: 'OVERRIDE', entity: 'pos.override', entityId: t.id, after: { kind: dto.kind, approver: g.approver.fullName, value: dto.value, context: dto.context } });
      const p = await this.scope.policy(tx, actor.companyId);
      return { token: g.token, kind: dto.kind, approver: g.approver, expiresAt: g.expiresAt.toISOString(), maxDiscountPct: dto.kind === 'DISCOUNT' ? p.maxDiscountHead : null };
    });
  }

  // ── Payment providers ──
  async providers(actor: Actor): Promise<ProviderDto[]> {
    const rows = await this.prisma.posPaymentProvider.findMany({ where: { companyId: actor.companyId }, orderBy: { code: 'asc' } });
    const banks = await this.prisma.cashAccount.findMany({ where: { id: { in: rows.map((r) => r.bankCashAccountId).filter((x): x is string => !!x) } }, select: { id: true, code: true, name: true } });
    const open = await this.unsettledByProvider(this.prisma, actor.companyId);
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, method: r.method as ProviderMethod, mdrPct: r.mdrPct.toFixed(4), bankCashAccount: banks.find((b) => b.id === r.bankCashAccountId) ?? null, isActive: r.isActive, unsettled: open.get(r.id) ?? '0.00' }));
  }

  /** Card/QRIS money not paid out yet per provider = payments − refunds without a settlement. */
  async unsettledByProvider(db: Db, companyId: string): Promise<Map<string, string>> {
    const rows = await db.$queryRaw<{ provider_id: string; v: string }[]>`
      SELECT provider_id, SUM(v)::text AS v FROM (
        SELECT p.provider_id, p.amount AS v FROM pos.sale_payments p JOIN pos.sales s ON s.id = p.sale_id
        WHERE s.company_id = ${companyId}::uuid AND p.provider_id IS NOT NULL AND p.settlement_id IS NULL
        UNION ALL
        SELECT r.refund_provider_id, -r.refund_amount FROM pos.returns r
        WHERE r.company_id = ${companyId}::uuid AND r.refund_method = 'ORIGINAL' AND r.refund_provider_id IS NOT NULL AND r.settlement_id IS NULL
      ) x GROUP BY provider_id`;
    return new Map(rows.map((r) => [r.provider_id, Money.of(r.v).toString()]));
  }

  saveProvider(actor: Actor, id: string | null, dto: ProviderData): Promise<ProviderDto> {
    return this.prisma
      .tx(async (tx) => {
        if (dto.bankCashAccountId) {
          const b = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.bankCashAccountId);
          if (b.kind !== 'BANK' || !b.isActive) throw new DomainError('POS_BANK_INVALID', 'Dana penyedia cair ke rekening bank yang aktif');
        }
        const data = { code: dto.code, name: dto.name, method: dto.method, mdrPct: dto.mdrPct, bankCashAccountId: dto.bankCashAccountId, isActive: dto.isActive };
        try {
          if (id) {
            const p = await tx.posPaymentProvider.findFirst({ where: { id, companyId: actor.companyId } });
            if (!p) throw new DomainError('POS_PROVIDER_NOT_FOUND', 'Penyedia tidak ditemukan');
            await tx.posPaymentProvider.update({ where: { id }, data });
          } else {
            id = uuidv7();
            await tx.posPaymentProvider.create({ data: { id, companyId: actor.companyId, ...data } });
          }
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new DomainError('POS_DUPLICATE_PROVIDER', `Kode ${dto.code} sudah dipakai`);
          throw e;
        }
        await this.audit.record(tx, actor, { action: 'SAVE', entity: 'pos.provider', entityId: id, after: data });
        return id;
      })
      .then(async (pid) => (await this.providers(actor)).find((p) => p.id === pid)!);
  }
}
