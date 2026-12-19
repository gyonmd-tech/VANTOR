import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import type { ControlDetailDto, ControlRowDto, ControlVoidDto, DrawerEventInput, VoidIn, VoidKind } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { controlFlags } from '../domain/pos.js';
import { PosScope, dateOnly, jakartaToday, toDate, type Db, type TerminalRow } from './support.js';
import { SessionsService } from './sessions.service.js';

/**
 * Cashier controls (spec m7c C11/C12, POS-R24/R26/R28): voids and drawer openings are recorded
 * append-only; the control report adds them up per cashier and day and flags what passes a threshold.
 */
@Injectable()
export class PosControlsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: PosScope,
    private readonly sessions: SessionsService,
  ) {}

  // ── Voids (POS-R28) ──
  async recordVoids(tx: Tx, t: TerminalRow, cashierId: string, sessionId: string, voids: z_VoidIn[], saleId: string | null, offline: boolean): Promise<void> {
    if (!voids.length) return;
    await tx.posVoid.createMany({
      data: voids.map((v) => ({
        id: uuidv7(),
        companyId: t.companyId,
        clientId: v.clientId,
        branchId: t.branchId,
        terminalId: t.id,
        sessionId,
        cashierId,
        saleId,
        kind: v.kind,
        productId: v.productId,
        uomCode: v.uomCode,
        qty: String(Math.abs(Number(v.qty))),
        amount: Money.of(String(Math.abs(Number(v.amount)))).round().toString(),
        lines: v.lines ?? 1,
        offline,
        occurredAt: new Date(v.occurredAt),
      })),
      skipDuplicates: true,
    });
  }

  /** A cart cancelled (or lines taken off) without becoming a receipt — online register. */
  voids(actor: Actor, terminalId: string | undefined, token: string | undefined, voids: z_VoidIn[]): Promise<void> {
    return this.prisma.tx(async (tx) => {
      const t = await this.scope.device(tx, actor, terminalId, token);
      const s = await this.sessions.lockOpen(tx, actor, t);
      await this.recordVoids(tx, t, actor.userId, s.id, voids, null, false);
    });
  }

  // ── Drawer openings (POS-R24) ──
  async recordDrawer(tx: Tx, t: TerminalRow, cashierId: string, sessionId: string | null, ev: DrawerEventInput): Promise<void> {
    await tx.posDrawerEvent.create({ data: { id: uuidv7(), companyId: t.companyId, terminalId: t.id, sessionId, cashierId, reason: ev.reason, ref: ev.ref ?? null, occurredAt: new Date(ev.occurredAt) } });
  }

  drawer(actor: Actor, terminalId: string | undefined, token: string | undefined, ev: DrawerEventInput): Promise<void> {
    return this.prisma.tx(async (tx) => {
      const t = await this.scope.device(tx, actor, terminalId, token);
      const s = await tx.posDrawerSession.findFirst({ where: { terminalId: t.id, cashierId: actor.userId, status: 'OPEN' }, select: { id: true } });
      await this.recordDrawer(tx, t, actor.userId, s?.id ?? null, ev);
    });
  }

  // ── Control report (C12) ──
  async report(actor: Actor, q: { branchId?: string; from: string; to: string; flaggedOnly: boolean }): Promise<ControlRowDto[]> {
    if (q.from > q.to) throw new DomainError('POS_RANGE_INVALID', 'Tanggal awal setelah tanggal akhir');
    if ((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 > 92) throw new DomainError('POS_RANGE_INVALID', 'Rentang maksimal 3 bulan');
    const rows = await this.rows(this.prisma, actor.companyId, await this.scope.storeBranchIds(this.prisma, actor, q.branchId), q.from, q.to);
    return q.flaggedOnly ? rows.filter((r) => r.flags.length > 0) : rows;
  }

  /** Cashiers flagged today in the actor's stores (dashboard strip). */
  async flaggedToday(db: Db, actor: Actor): Promise<number> {
    const today = jakartaToday();
    const rows = await this.rows(db, actor.companyId, await this.scope.storeBranchIds(db, actor), today, today);
    return new Set(rows.filter((r) => r.flags.length).map((r) => r.cashier.id)).size;
  }

  async rows(db: Db, companyId: string, branches: string[], from: string, to: string): Promise<ControlRowDto[]> {
    if (!branches.length) return [];
    const policy = await this.scope.policy(db, companyId);
    const fromD = toDate(from);
    const toD = toDate(to);
    const back7 = new Date(fromD.getTime() - 6 * 86_400_000);
    // Sessions carry the business date (via their day); everything else hangs off sessions.
    const days = await db.posTerminalDay.findMany({ where: { companyId, branchId: { in: branches }, businessDate: { gte: back7, lte: toD } }, select: { id: true, businessDate: true, branchId: true } });
    const dayDate = new Map(days.map((d) => [d.id, dateOnly(d.businessDate)]));
    const sessions = await db.posDrawerSession.findMany({ where: { dayId: { in: days.map((d) => d.id) } }, select: { id: true, dayId: true, branchId: true, cashierId: true, variance: true } });
    const inRange = sessions.filter((s) => (dayDate.get(s.dayId) ?? '') >= from);
    const sessionIds = inRange.map((s) => s.id);
    const lineStats = sessionIds.length
      ? await db.$queryRaw<{ session_id: string; discounts: bigint; discount_amount: string | null; manual_weights: bigint }[]>`
          SELECT s.session_id,
                 COUNT(*) FILTER (WHERE NOT l.is_bonus AND l.disc_pct > 0) AS discounts,
                 (SUM(l.list_price * l.qty * l.disc_pct / 100) FILTER (WHERE NOT l.is_bonus AND l.disc_pct > 0))::text AS discount_amount,
                 COUNT(*) FILTER (WHERE l.weight_source = 'MANUAL') AS manual_weights
          FROM pos.sale_lines l JOIN pos.sales s ON s.id = l.sale_id
          WHERE s.session_id = ANY(${sessionIds}::uuid[])
          GROUP BY s.session_id`
      : [];
    const [sales, voids, returns, overrides] = await Promise.all([
      // Per session in the database: a month of store sales with their lines is too much to load.
      db.posSale.groupBy({ by: ['sessionId'], where: { sessionId: { in: sessionIds } }, _count: true, _sum: { total: true } }),
      db.posVoid.findMany({ where: { sessionId: { in: sessionIds } }, select: { sessionId: true, kind: true, amount: true } }),
      db.posReturn.findMany({ where: { sessionId: { in: sessionIds }, noReceipt: true }, select: { sessionId: true, total: true } }),
      db.posOverride.findMany({ where: { companyId, branchId: { in: branches }, usedAt: { not: null }, createdAt: { gte: new Date(fromD.getTime() - 7 * 3_600_000), lt: new Date(toD.getTime() + 17 * 3_600_000) } }, select: { cashierId: true, createdAt: true } }),
    ]);
    const key = (date: string, branchId: string, cashierId: string) => `${date}|${branchId}|${cashierId}`;
    type Acc = { date: string; branchId: string; cashierId: string; sessions: Set<string>; sales: number; total: Money; voids: number; voidAmount: Money; carts: number; voidsBySession: Map<string, number>; noReceipt: number; noReceiptAmount: Money; discounts: number; discountAmount: Money; overrides: number; manualWeights: number; variance: Money };
    const acc = new Map<string, Acc>();
    const sessionOf = new Map(inRange.map((s) => [s.id, s]));
    const get = (sessionId: string): Acc | null => {
      const s = sessionOf.get(sessionId);
      if (!s) return null;
      const k = key(dayDate.get(s.dayId)!, s.branchId, s.cashierId);
      let a = acc.get(k);
      if (!a) {
        a = { date: dayDate.get(s.dayId)!, branchId: s.branchId, cashierId: s.cashierId, sessions: new Set(), sales: 0, total: Money.zero(), voids: 0, voidAmount: Money.zero(), carts: 0, voidsBySession: new Map(), noReceipt: 0, noReceiptAmount: Money.zero(), discounts: 0, discountAmount: Money.zero(), overrides: 0, manualWeights: 0, variance: Money.zero() };
        acc.set(k, a);
      }
      a.sessions.add(sessionId);
      return a;
    };
    for (const s of inRange) {
      const a = get(s.id)!;
      if (s.variance) a.variance = a.variance.plus(s.variance.toString());
    }
    for (const s of sales) {
      const a = get(s.sessionId)!;
      a.sales += s._count;
      a.total = a.total.plus(s._sum.total?.toString() ?? '0');
    }
    for (const l of lineStats) {
      const a = get(l.session_id)!;
      a.discounts += Number(l.discounts);
      if (l.discount_amount) a.discountAmount = a.discountAmount.plus(l.discount_amount);
      a.manualWeights += Number(l.manual_weights);
    }
    for (const v of voids) {
      const a = get(v.sessionId)!;
      if (v.kind === 'CART') a.carts += 1;
      else a.voids += 1;
      a.voidAmount = a.voidAmount.plus(v.amount.toString());
      a.voidsBySession.set(v.sessionId, (a.voidsBySession.get(v.sessionId) ?? 0) + (v.kind === 'CART' ? 0 : 1));
    }
    for (const r of returns) {
      const a = get(r.sessionId)!;
      a.noReceipt += 1;
      a.noReceiptAmount = a.noReceiptAmount.plus(r.total.toString());
    }
    const jkDate = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
    for (const o of overrides) {
      for (const a of acc.values()) if (a.cashierId === o.cashierId && a.date === jkDate(o.createdAt)) a.overrides += 1;
    }
    const names = await this.scope.names(db, companyId, [...new Set([...acc.values()].map((a) => a.cashierId))]);
    const contacts = await this.scope.org.branchContacts(db, companyId, branches);
    const out: ControlRowDto[] = [];
    for (const a of acc.values()) {
      // POS-R05 window: sessions of this cashier with a variance above the limit in the 7 days up to this day.
      const start = new Date(Date.parse(`${a.date}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
      const variances7d = sessions.filter((s) => s.cashierId === a.cashierId && s.branchId === a.branchId && s.variance && Math.abs(Number(s.variance)) > policy.drawerVarianceMax && (dayDate.get(s.dayId) ?? '') >= start && (dayDate.get(s.dayId) ?? '') <= a.date).length;
      const discountPct = a.total.greaterThan(0) ? a.discountAmount.raw.div(a.total.raw).times(100).toDecimalPlaces(2).toString() : '0';
      const maxVoids = Math.max(0, ...a.voidsBySession.values());
      const flags = controlFlags({ maxVoidsInSession: maxVoids, noReceiptReturns: a.noReceipt, discountPct: Number(discountPct), variances7d, manualWeights: a.manualWeights }, { voidsPerSession: policy.controlVoidsPerSession, noReceiptPerDay: policy.controlNoReceiptPerDay, discountPct: policy.controlDiscountPct, varianceRepeat: policy.controlVarianceRepeat });
      const b = contacts.get(a.branchId);
      out.push({
        date: a.date,
        branch: { id: a.branchId, code: b?.code ?? '?', name: b?.name ?? '?' },
        cashier: { id: a.cashierId, fullName: names.get(a.cashierId) ?? '?' },
        sessions: a.sessions.size,
        sales: a.sales,
        salesTotal: a.total.round().toString(),
        voids: a.voids,
        voidAmount: a.voidAmount.round().toString(),
        cartCancels: a.carts,
        maxVoidsInSession: maxVoids,
        noReceiptReturns: a.noReceipt,
        noReceiptAmount: a.noReceiptAmount.round().toString(),
        manualDiscounts: a.discounts,
        discountAmount: a.discountAmount.round().toString(),
        discountPct,
        overrides: a.overrides,
        manualWeights: a.manualWeights,
        variance: a.variance.round().toString(),
        variances7d,
        flags,
      });
    }
    return out.sort((x, y) => (x.date === y.date ? y.flags.length - x.flags.length || x.cashier.fullName.localeCompare(y.cashier.fullName) : x.date < y.date ? 1 : -1));
  }

  async detail(actor: Actor, q: { branchId: string; cashierId: string; date: string }): Promise<ControlDetailDto> {
    if (!canAccessBranch(actor, q.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko ini');
    const days = await this.prisma.posTerminalDay.findMany({ where: { companyId: actor.companyId, branchId: q.branchId, businessDate: toDate(q.date) }, select: { id: true } });
    const sessions = await this.prisma.posDrawerSession.findMany({ where: { dayId: { in: days.map((d) => d.id) }, cashierId: q.cashierId }, select: { id: true } });
    const ids = sessions.map((s) => s.id);
    const voids = await this.prisma.posVoid.findMany({ where: { sessionId: { in: ids } }, orderBy: { occurredAt: 'asc' } });
    const products = await this.scope.products.byIds(this.prisma, actor.companyId, voids.map((v) => v.productId).filter((x): x is string => !!x));
    const terminals = new Map((await this.prisma.posTerminal.findMany({ where: { id: { in: [...new Set(voids.map((v) => v.terminalId))] } }, select: { id: true, code: true } })).map((t) => [t.id, t.code]));
    const returns = await this.prisma.posReturn.findMany({ where: { sessionId: { in: ids }, noReceipt: true }, orderBy: { createdAt: 'asc' } });
    const ovr = await this.prisma.posOverride.findMany({ where: { id: { in: returns.map((r) => r.overrideId).filter((x): x is string => !!x) } }, select: { id: true, approverId: true } });
    const names = await this.scope.names(this.prisma, actor.companyId, ovr.map((o) => o.approverId));
    return {
      voids: voids.map((v): ControlVoidDto => ({ id: v.id, kind: v.kind as VoidKind, product: v.productId ? (products.get(v.productId)?.name ?? '?') : null, qty: v.qty.toString(), amount: v.amount.toFixed(2), lines: v.lines, occurredAt: v.occurredAt.toISOString(), terminal: terminals.get(v.terminalId) ?? '?', offline: v.offline })),
      noReceiptReturns: returns.map((r) => {
        const o = ovr.find((x) => x.id === r.overrideId);
        return { id: r.id, docNo: r.docNo, total: r.total.toFixed(2), reason: r.reason, approver: o ? (names.get(o.approverId) ?? null) : null, createdAt: r.createdAt.toISOString() };
      }),
    };
  }
}

type z_VoidIn = Omit<VoidIn, 'lines'> & { lines?: number };
