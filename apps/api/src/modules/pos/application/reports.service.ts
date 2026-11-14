import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import type { OverrideDto, OverrideKind, PaymentMethod, PosReportDto, PosSummaryDto } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { PosScope, jakartaToday, toDate } from './support.js';
import { TerminalsService } from './terminals.service.js';
import { PosControlsService } from './controls.service.js';

/** Store reports & the store-head dashboard strip (spec m7 P8). */
@Injectable()
export class PosReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: PosScope,
    private readonly terminals: TerminalsService,
    private readonly controls: PosControlsService,
  ) {}

  async report(actor: Actor, q: { branchId?: string; from: string; to: string }): Promise<PosReportDto> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const from = toDate(q.from);
    const to = toDate(q.to);
    const c = actor.companyId;
    const sales = await this.prisma.posSale.findMany({ where: { companyId: c, branchId: { in: branches }, saleDate: { gte: from, lte: to } }, select: { id: true, occurredAt: true, cashierId: true, total: true, creditAmount: true, discountAmount: true } });
    const returns = await this.prisma.posReturn.findMany({ where: { companyId: c, branchId: { in: branches }, returnDate: { gte: from, lte: to } }, select: { cashierId: true, total: true } });
    const sum = (xs: { toString(): string }[]) => Money.sum(xs.map((x) => Money.of(x.toString()))).round();
    const total = sum(sales.map((s) => s.total));
    const ret = sum(returns.map((r) => r.total));
    const byHour = new Map<number, { sales: number; total: Money }>();
    for (const s of sales) {
      const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false }).format(s.occurredAt)) % 24;
      const cur = byHour.get(h) ?? { sales: 0, total: Money.zero() };
      cur.sales += 1;
      cur.total = cur.total.plus(s.total.toString());
      byHour.set(h, cur);
    }
    const cashiers = [...new Set([...sales.map((s) => s.cashierId), ...returns.map((r) => r.cashierId)])];
    const names = await this.scope.names(this.prisma, c, cashiers);
    const overrides = await this.prisma.posOverride.groupBy({ by: ['cashierId'], where: { companyId: c, branchId: { in: branches }, createdAt: { gte: new Date(Date.parse(`${q.from}T00:00:00+07:00`)), lt: new Date(Date.parse(`${q.to}T00:00:00+07:00`) + 86_400_000) } }, _count: true });
    const variance = await this.prisma.posDrawerSession.groupBy({ by: ['cashierId'], where: { companyId: c, branchId: { in: branches }, status: { not: 'OPEN' }, openedAt: { gte: new Date(Date.parse(`${q.from}T00:00:00+07:00`)), lt: new Date(Date.parse(`${q.to}T00:00:00+07:00`) + 86_400_000) } }, _sum: { variance: true } });
    const pays = await this.prisma.posSalePayment.groupBy({ by: ['method', 'providerId'], where: { saleId: { in: sales.map((s) => s.id) } }, _sum: { amount: true } });
    const provs = new Map((await this.prisma.posPaymentProvider.findMany({ where: { companyId: c } })).map((p) => [p.id, p.name]));
    const top = await this.prisma.posSaleLine.groupBy({ by: ['productId'], where: { saleId: { in: sales.map((s) => s.id) }, isBonus: false }, _sum: { amount: true, qty: true }, orderBy: { _sum: { amount: 'desc' } }, take: 10 });
    const products = await this.scope.products.byIds(this.prisma, c, top.map((t) => t.productId));
    return {
      from: q.from,
      to: q.to,
      totals: { sales: sales.length, total: total.toString(), returns: ret.toString(), net: total.minus(ret).toString(), avgBasket: sales.length ? total.dividedBy(sales.length).round().toString() : '0.00', credit: sum(sales.map((s) => s.creditAmount)).toString(), discount: sum(sales.map((s) => s.discountAmount)).toString() },
      byHour: [...byHour.entries()].sort(([a], [b]) => a - b).map(([hour, v]) => ({ hour, sales: v.sales, total: v.total.round().toString() })),
      byCashier: cashiers
        .map((id) => ({
          cashier: names.get(id) ?? '?',
          sales: sales.filter((s) => s.cashierId === id).length,
          total: sum(sales.filter((s) => s.cashierId === id).map((s) => s.total)).toString(),
          returns: sum(returns.filter((r) => r.cashierId === id).map((r) => r.total)).toString(),
          overrides: overrides.find((o) => o.cashierId === id)?._count ?? 0,
          variance: Money.of(variance.find((v) => v.cashierId === id)?._sum.variance?.toString() ?? '0').round().toString(),
        }))
        .sort((a, b) => Number(b.total) - Number(a.total)),
      byMethod: pays.map((p) => ({ method: p.method as PaymentMethod, provider: p.providerId ? provs.get(p.providerId) ?? '?' : null, amount: Money.of(p._sum.amount?.toString() ?? '0').round().toString() })).sort((a, b) => Number(b.amount) - Number(a.amount)),
      topProducts: top.map((t) => ({ code: products.get(t.productId)?.code ?? '?', name: products.get(t.productId)?.name ?? '?', qty: t._sum.qty?.toString() ?? '0', amount: Money.of(t._sum.amount?.toString() ?? '0').round().toString() })),
    };
  }

  async summary(actor: Actor): Promise<PosSummaryDto> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor);
    const today = jakartaToday();
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const c = actor.companyId;
    const day = async (d: string) => this.prisma.posSale.aggregate({ where: { companyId: c, branchId: { in: branches }, saleDate: toDate(d) }, _sum: { total: true }, _count: true });
    const t = await day(today);
    const y = await day(yesterday);
    const totalToday = Money.of(t._sum.total?.toString() ?? '0');
    const unsettled = Money.sum([...(await this.terminals.unsettledByProvider(this.prisma, c)).values()].map((v) => Money.of(v)));
    const vouchers = await this.prisma.posVoucher.aggregate({ where: { companyId: c, branchId: { in: branches }, status: 'ACTIVE' }, _sum: { balance: true } });
    return {
      date: today,
      salesToday: totalToday.round().toString(),
      salesYesterday: Money.of(y._sum.total?.toString() ?? '0').round().toString(),
      transactions: t._count,
      avgBasket: t._count ? totalToday.dividedBy(t._count).round().toString() : '0.00',
      openSessions: await this.prisma.posDrawerSession.count({ where: { companyId: c, branchId: { in: branches }, status: 'OPEN' } }),
      toVerify: await this.prisma.posDrawerSession.count({ where: { companyId: c, branchId: { in: branches }, status: 'CLOSED', needsVerify: true } }),
      flaggedCashiers: await this.controls.flaggedToday(this.prisma, actor),
      syncIssues: await this.prisma.posSyncIssue.count({ where: { companyId: c, branchId: { in: branches }, status: 'OPEN' } }),
      unsettled: unsettled.round().toString(),
      vouchersOutstanding: Money.of(vouchers._sum.balance?.toString() ?? '0').round().toString(),
    };
  }

  async overrides(actor: Actor, q: { branchId?: string; from: string; to: string }): Promise<OverrideDto[]> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const rows = await this.prisma.posOverride.findMany({ where: { companyId: actor.companyId, branchId: { in: branches }, createdAt: { gte: new Date(Date.parse(`${q.from}T00:00:00+07:00`)), lt: new Date(Date.parse(`${q.to}T00:00:00+07:00`) + 86_400_000) } }, orderBy: { createdAt: 'desc' }, take: 500 });
    const terms = new Map((await this.prisma.posTerminal.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.terminalId))] } }, select: { id: true, code: true } })).map((t) => [t.id, t.code]));
    const names = await this.scope.names(this.prisma, actor.companyId, rows.flatMap((r) => [r.cashierId, r.approverId]));
    return rows.map((r) => ({ id: r.id, kind: r.kind as OverrideKind, terminal: terms.get(r.terminalId) ?? '?', cashier: names.get(r.cashierId) ?? '?', approver: names.get(r.approverId) ?? '?', value: r.value, context: r.context, createdAt: r.createdAt.toISOString(), used: !!r.usedAt }));
  }
}
