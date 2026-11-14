import { Injectable } from '@nestjs/common';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  NUMBER_RANGE_REFILL_PCT,
  NUMBER_RANGE_SIZE,
  OFFLINE_PACK_HOURS,
  OFFLINE_RECEIPT_DAYS,
  type OfflinePackDto,
  type PackPin,
  type PackPromo,
  type PackRange,
  type ProviderMethod,
} from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import {
  PosScope,
  dateOnly,
  jakartaToday,
  sha256,
  toDate,
  type Db,
  type TerminalRow,
} from './support.js';
import { TerminalsService } from './terminals.service.js';
import { SessionsService } from './sessions.service.js';
import { PosSalesService } from './sales.service.js';

/**
 * M7b offline pack (ADR-028): what a register needs to keep selling for 24 h without internet —
 * catalog & RETAIL prices/promos (versioned snapshot), limits, providers, PIN material of the
 * store's people, receipt-number blocks, open day/sessions and this terminal's recent receipts.
 */
@Injectable()
export class PosOfflineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: PosScope,
    private readonly terminals: TerminalsService,
    private readonly sessions: SessionsService,
    private readonly sales: PosSalesService,
  ) {}

  /** The device proves itself with its token; no cookie is needed (the register may have restarted offline). */
  async terminal(
    db: Db,
    terminalId: string | undefined,
    token: string | undefined,
  ): Promise<TerminalRow> {
    if (!terminalId || !token)
      throw new DomainError('POS_DEVICE_FORBIDDEN', 'Perangkat kasir belum diaktifkan');
    const t = await db.posTerminal.findUnique({ where: { id: terminalId } });
    if (!t || !t.isActive || !t.deviceTokenHash || t.deviceTokenHash !== sha256(token))
      throw new DomainError(
        'POS_DEVICE_FORBIDDEN',
        'Perangkat kasir tidak dikenal atau sudah dicabut — aktifkan ulang',
      );
    return t;
  }

  /** Read-only stand-in for building DTOs on behalf of a device. */
  deviceActor(t: TerminalRow, requestId: string): Actor {
    return {
      userId: '00000000-0000-0000-0000-000000000000',
      companyId: t.companyId,
      username: `terminal:${t.code}`,
      fullName: `Terminal ${t.code}`,
      roles: [],
      roleIds: [],
      permissions: new Set(),
      branchIds: [t.branchId],
      sessionId: 'device',
      requestId,
      ip: null,
    };
  }

  async pack(
    terminalId: string | undefined,
    token: string | undefined,
    queued: number,
    requestId: string,
  ): Promise<OfflinePackDto> {
    const t = await this.terminal(this.prisma, terminalId, token);
    const actor = this.deviceActor(t, requestId);
    const today = jakartaToday();
    const { id, ranges, keys, users } = await this.prisma.tx(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM pos.terminals WHERE id = ${t.id}::uuid FOR UPDATE`;
        const ranges = await this.ranges(tx, t);
        const people = await this.scope.users.storeUsers(tx, t.companyId, t.branchId);
        const keys: Record<string, { key: string; pinSetAt: string | null }> = {};
        const users = people.map((u) => {
          const key = randomBytes(32);
          const pin = u.pinHash ? sealPin(u.pinHash, key) : null;
          if (pin)
            keys[u.id] = {
              key: key.toString('base64'),
              pinSetAt: u.pinSetAt?.toISOString() ?? null,
            };
          return {
            id: u.id,
            username: u.username,
            fullName: u.fullName,
            canSell: u.canSell,
            canOverride: u.canOverride,
            pin,
          };
        });
        return { id: uuidv7(), ranges, keys, users };
      },
      { timeoutMs: 60_000 },
    );
    const snapshot = await this.snapshot(t, today);
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + OFFLINE_PACK_HOURS * 3_600_000);
    await this.prisma.posOfflinePack.create({
      data: {
        id,
        companyId: t.companyId,
        terminalId: t.id,
        snapshotHash: snapshot.version,
        keys,
        createdAt,
        expiresAt,
      },
    });
    await this.prisma.posTerminal.update({
      where: { id: t.id },
      data: { lastSeenAt: createdAt, queueReported: queued },
    });

    const row = await this.prisma.posTerminal.findUniqueOrThrow({ where: { id: t.id } });
    const [terminal] = await this.terminals.dtos(this.prisma, actor, [row]);
    const catalog = await this.scope.products.catalog(this.prisma, t.companyId);
    const providers = await this.prisma.posPaymentProvider.findMany({
      where: { companyId: t.companyId, isActive: true },
      orderBy: { code: 'asc' },
    });
    const policy = await this.scope.policy(this.prisma, t.companyId);
    const day = await this.prisma.posTerminalDay.findFirst({
      where: { terminalId: t.id, status: 'OPEN' },
    });
    const open = await this.prisma.posDrawerSession.findMany({
      where: { terminalId: t.id, status: 'OPEN' },
      orderBy: { openedAt: 'asc' },
    });
    const since = new Date(toDate(today).getTime() - OFFLINE_RECEIPT_DAYS * 86_400_000);
    const recent = await this.prisma.posSale.findMany({
      where: { terminalId: t.id, saleDate: { gte: since } },
      include: { lines: { orderBy: { lineNo: 'asc' } }, payments: true },
      orderBy: { occurredAt: 'desc' },
      take: 1000,
    });
    return {
      id,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      serverDate: today,
      terminal: terminal!,
      store: await this.scope.storeInfo(this.prisma, t.companyId, t.branchId),
      providers: providers.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        method: p.method as ProviderMethod,
      })),
      limits: this.scope.limits(policy),
      weighed: this.scope.weighed(policy),
      tax: await this.scope.tax(this.prisma, t.companyId),
      products: catalog.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        categoryId: p.categoryId,
        baseUom: p.baseUom,
        isActive: true,
        soldByWeight: p.soldByWeight,
        factors: Object.fromEntries(
          p.uoms.filter((u) => u.code !== p.baseUom).map((u) => [u.code, u.factor]),
        ),
        barcodes: p.barcodes,
      })),
      snapshot,
      users,
      ranges,
      day: day ? { id: day.id, businessDate: dateOnly(day.businessDate) } : null,
      sessions: await Promise.all(open.map((s) => this.sessions.dto(this.prisma, actor, s))),
      receipts: await Promise.all(recent.map((r) => this.sales.dto(this.prisma, actor, r))),
      quick: await this.sales.quickItems(this.prisma, t.companyId, t.branchId),
    };
  }

  /** RETAIL prices & promos of the store, stored once per content hash (Q1 B: recompute with the same version). */
  async snapshot(t: TerminalRow, date: string): Promise<OfflinePackDto['snapshot']> {
    const priceListId = await this.scope.pricing.priceListId(this.prisma, t.companyId, 'RETAIL');
    const map = await this.scope.pricing.listPrices(this.prisma, {
      companyId: t.companyId,
      priceListId,
      branchId: t.branchId,
      date,
    });
    const prices = Object.fromEntries([...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
    const promos: PackPromo[] = (
      await this.scope.pricing.promotions(this.prisma, {
        companyId: t.companyId,
        priceListId,
        date,
      })
    )
      .map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        kind: p.kind,
        productId: p.productId,
        categoryId: p.categoryId,
        buyQty: p.buyQty,
        buyUom: p.buyUom,
        freeProductId: p.freeProductId,
        freeQty: p.freeQty,
        freeUom: p.freeUom,
        discountPct: p.discountPct,
        minQty: p.minQty,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const content = { priceListId, prices, promos };
    const version = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    await this.prisma.posPriceSnapshot.createMany({
      data: [{ hash: version, companyId: t.companyId, branchId: t.branchId, priceListId, content }],
      skipDuplicates: true,
    });
    return { version, ...content };
  }

  /** POS-R20: an ACTIVE block always exists; a NEXT one is reserved when ≤ 20 % of the active block is left. */
  async ranges(tx: Tx, t: TerminalRow): Promise<PackRange[]> {
    let rows = await tx.posNumberRange.findMany({
      where: { terminalId: t.id, status: { in: ['ACTIVE', 'NEXT'] } },
      orderBy: { startNo: 'asc' },
    });
    const next = async () =>
      ((await tx.posNumberRange.aggregate({ where: { terminalId: t.id }, _max: { endNo: true } }))
        ._max.endNo ?? 0) + 1;
    const add = async (status: 'ACTIVE' | 'NEXT') => {
      const start = await next();
      await tx.posNumberRange.create({
        data: {
          id: uuidv7(),
          companyId: t.companyId,
          terminalId: t.id,
          prefix: t.code,
          startNo: start,
          endNo: start + NUMBER_RANGE_SIZE - 1,
          status,
        },
      });
    };
    if (!rows.some((r) => r.status === 'ACTIVE')) {
      const reserved = rows.find((r) => r.status === 'NEXT');
      if (reserved)
        await tx.posNumberRange.update({ where: { id: reserved.id }, data: { status: 'ACTIVE' } });
      else await add('ACTIVE');
    }
    rows = await tx.posNumberRange.findMany({
      where: { terminalId: t.id, status: { in: ['ACTIVE', 'NEXT'] } },
      orderBy: { startNo: 'asc' },
    });
    const active = rows.find((r) => r.status === 'ACTIVE')!;
    const left = active.endNo - (active.lastUsed ?? active.startNo - 1);
    if (
      left <= (NUMBER_RANGE_SIZE * NUMBER_RANGE_REFILL_PCT) / 100 &&
      !rows.some((r) => r.status === 'NEXT')
    ) {
      await add('NEXT');
      rows = await tx.posNumberRange.findMany({
        where: { terminalId: t.id, status: { in: ['ACTIVE', 'NEXT'] } },
        orderBy: { startNo: 'asc' },
      });
    }
    return rows.map((r) => ({
      id: r.id,
      prefix: r.prefix,
      startNo: Math.max(r.startNo, (r.lastUsed ?? 0) + 1),
      endNo: r.endNo,
      status: r.status as 'ACTIVE' | 'NEXT',
    }));
  }

  /**
   * POS-R20: record a used offline number. Inside an ACTIVE/NEXT block of this terminal → ok (a NEXT
   * block in use becomes ACTIVE and the old one EXHAUSTED); anything else → false (flagged by caller).
   */
  async useNumber(tx: Tx, t: TerminalRow, prefix: string, n: number): Promise<boolean> {
    if (prefix !== t.code) return false;
    const r = await tx.posNumberRange.findFirst({
      where: { terminalId: t.id, startNo: { lte: n }, endNo: { gte: n } },
    });
    if (!r || r.status === 'EXHAUSTED') return false;
    if (r.status === 'NEXT') {
      await tx.posNumberRange.updateMany({
        where: { terminalId: t.id, status: 'ACTIVE' },
        data: { status: 'EXHAUSTED' },
      });
      await tx.posNumberRange.update({ where: { id: r.id }, data: { status: 'ACTIVE' } });
    }
    if (r.lastUsed === null || n > r.lastUsed)
      await tx.posNumberRange.update({
        where: { id: r.id },
        data: { lastUsed: n, ...(n === r.endNo ? { status: 'EXHAUSTED' } : {}) },
      });
    return true;
  }
}

/**
 * ADR-028 §7: seal a random signing key with AES-256-GCM under the argon2id output stored in the PIN
 * hash. The register derives the same output from the typed PIN (same salt & parameters) to open it.
 */
export function sealPin(pinHash: string, key: Buffer): PackPin | null {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(
    pinHash,
  );
  if (!m) return null;
  const out = Buffer.from(m[5]!, 'base64');
  if (out.length !== 32) return null;
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', out, iv);
  const sealed = Buffer.concat([c.update(key), c.final(), c.getAuthTag()]);
  return {
    salt: Buffer.from(m[4]!, 'base64').toString('base64'),
    m: Number(m[1]),
    t: Number(m[2]),
    p: Number(m[3]),
    hashLength: out.length,
    iv: iv.toString('base64'),
    sealed: sealed.toString('base64'),
  };
}
