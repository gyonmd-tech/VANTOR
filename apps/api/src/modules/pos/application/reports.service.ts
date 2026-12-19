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

  /**
   * Sales report for a date range. Everything is aggregated in the database: a month of a busy
   * store is tens of thousands of sales, too many to load (or to list as ids) in a small API.
   */
  async report(actor: Actor, q: { branchId?: string; from: string; to: string }): Promise<PosReportDto> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const from = toDate(q.from);
    const to = toDate(q.to);
    const c = actor.companyId;
    const saleWhere = { companyId: c, branchId: { in: branches }, saleDate: { gte: from, lte: to } };
    const returnWhere = { companyId: c, branchId: { in: branches }, returnDate: { gte: from, lte: to } };
    const money = (v: { toString(): string } | null | undefined) => Money.of(v?.toString() ?? '0').round();

    const all = await this.prisma.posSale.aggregate({ where: saleWhere, _count: true, _sum: { total: true, creditAmount: true, discountAmount: true } });
    const allReturns = await this.prisma.posReturn.aggregate({ where: returnWhere, _sum: { total: true } });
    const salesBy = await this.prisma.posSale.groupBy({ by: ['cashierId'], where: saleWhere, _count: true, _sum: { total: true } });
    const returnsBy = await this.prisma.posReturn.groupBy({ by: ['cashierId'], where: returnWhere, _sum: { total: true } });
    const hours = await this.prisma.$queryRaw<{ hour: number; sales: bigint; total: string }[]>`
      SELECT EXTRACT(HOUR FROM occurred_at AT TIME ZONE 'Asia/Jakarta')::int AS hour, COUNT(*) AS sales, SUM(total)::text AS total
      FROM pos.sales
      WHERE company_id = ${c}::uuid AND branch_id = ANY(${branches}::uuid[]) AND sale_date BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1 ORDER BY 1`;

    const total = money(all._sum.total);
    const ret = money(allReturns._sum.total);
    const count = all._count;
    const cashiers = [...new Set([...salesBy.map((s) => s.cashierId), ...returnsBy.map((r) => r.cashierId)])];
    const names = await this.scope.names(this.prisma, c, cashiers);
    const overrides = await this.prisma.posOverride.groupBy({ by: ['cashierId'], where: { companyId: c, branchId: { in: branches }, createdAt: { gte: new Date(Date.parse(`${q.from}T00:00:00+07:00`)), lt: new Date(Date.parse(`${q.to}T00:00:00+07:00`) + 86_400_000) } }, _count: true });
    const variance = await this.prisma.posDrawerSession.groupBy({ by: ['cashierId'], where: { companyId: c, branchId: { in: branches }, status: { not: 'OPEN' }, openedAt: { gte: new Date(Date.parse(`${q.from}T00:00:00+07:00`)), lt: new Date(Date.parse(`${q.to}T00:00:00+07:00`) + 86_400_000) } }, _sum: { variance: true } });
    const pays = await this.prisma.posSalePayment.groupBy({ by: ['method', 'providerId'], where: { sale: saleWhere }, _sum: { amount: true } });
    const provs = new Map((await this.prisma.posPaymentProvider.findMany({ where: { companyId: c } })).map((p) => [p.id, p.name]));
    const top = await this.prisma.posSaleLine.groupBy({ by: ['productId'], where: { sale: saleWhere, isBonus: false }, _sum: { amount: true, qty: true }, orderBy: [{ _sum: { amount: 'desc' } }, { productId: 'asc' }], take: 10 });
    const products = await this.scope.products.byIds(this.prisma, c, top.map((t) => t.productId));
    return {
      from: q.from,
      to: q.to,
      totals: { sales: count, total: total.toString(), returns: ret.toString(), net: total.minus(ret).toString(), avgBasket: count ? total.dividedBy(count).round().toString() : '0.00', credit: money(all._sum.creditAmount).toString(), discount: money(all._sum.discountAmount).toString() },
      byHour: hours.map((h) => ({ hour: Number(h.hour) % 24, sales: Number(h.sales), total: money(h.total).toString() })),
      byCashier: cashiers
        .map((id) => {
          const s = salesBy.find((x) => x.cashierId === id);
          return {
            cashier: names.get(id) ?? '?',
            sales: s?._count ?? 0,
            total: money(s?._sum.total).toString(),
            returns: money(returnsBy.find((r) => r.cashierId === id)?._sum.total).toString(),
            overrides: overrides.find((o) => o.cashierId === id)?._count ?? 0,
            variance: money(variance.find((v) => v.cashierId === id)?._sum.variance).toString(),
          };
        })
        .sort((a, b) => Number(b.total) - Number(a.total)),
      byMethod: pays.map((p) => ({ method: p.method as PaymentMethod, provider: p.providerId ? provs.get(p.providerId) ?? '?' : null, amount: money(p._sum.amount).toString() })).sort((a, b) => Number(b.amount) - Number(a.amount)),
      topProducts: top.map((t) => ({ code: products.get(t.productId)?.code ?? '?', name: products.get(t.productId)?.name ?? '?', qty: t._sum.qty?.toString() ?? '0', amount: money(t._sum.amount).toString() })),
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
