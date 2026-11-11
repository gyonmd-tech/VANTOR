import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import type { SalesReportRowDto, SalesSummaryDto } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { ReceivablesService } from './receivables.service.js';
import { SalesScope, jakartaToday, toDate } from './support.js';

/** Dashboard strip & sales by customer / salesman / product (spec C11). */
@Injectable()
export class SalesReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: SalesScope,
    private readonly receivables: ReceivablesService,
  ) {}

  async summary(actor: Actor): Promise<SalesSummaryDto> {
    const today = jakartaToday();
    const own = await this.scope.customerFilter(this.prisma, actor);
    const cust = own ? { customerId: { in: own } } : {};
    const month = await this.prisma.salesInvoice.aggregate({ where: { companyId: actor.companyId, ...cust, invoiceDate: { gte: toDate(`${today.slice(0, 8)}01`) } }, _sum: { subtotal: true }, _count: true });
    const count = (status: string | string[]) => this.prisma.salesOrder.count({ where: { companyId: actor.companyId, ...cust, status: Array.isArray(status) ? { in: status } : status } });
    const inTransit = await this.prisma.delivery.count({ where: { companyId: actor.companyId, ...cust, status: 'IN_TRANSIT' } });
    const und = await this.prisma.customerReceipt.aggregate({ where: { companyId: actor.companyId, collectorId: this.scope.isFieldSalesman(actor) ? actor.userId : { not: null }, depositId: null }, _sum: { amount: true } });
    const in7 = toDate(new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10));
    const giros = await this.prisma.customerReceipt.aggregate({ where: { companyId: actor.companyId, method: 'GIRO', giroClearedAt: null, giroDueDate: { lte: in7 } }, _sum: { amount: true }, _count: true });
    return {
      monthSales: Money.of(month._sum.subtotal?.toString() ?? '0').toString(),
      monthInvoices: month._count,
      pendingApproval: await count('PENDING_APPROVAL'),
      confirmedOpen: await count(['CONFIRMED', 'PARTIAL']),
      inTransit,
      ar: await this.receivables.arSummary(actor),
      undeposited: Money.of(und._sum.amount?.toString() ?? '0').toString(),
      girosDue7: giros._count,
      girosDue7Value: Money.of(giros._sum.amount?.toString() ?? '0').toString(),
    };
  }

  /** Net sales (invoices − returns) with cost & margin, grouped. */
  async report(actor: Actor, q: { from: string; to: string; groupBy: 'customer' | 'salesman' | 'product' }): Promise<SalesReportRowDto[]> {
    const own = await this.scope.customerFilter(this.prisma, actor);
    const from = toDate(q.from);
    const to = toDate(q.to);
    type Row = { key: string | null; invoices: bigint; qty: string | null; subtotal: string; cost: string };
    let sales: Row[];
    let returns: { key: string | null; subtotal: string; cost: string }[];
    const ownIds = own ?? [];
    if (q.groupBy === 'product') {
      sales = await this.prisma.$queryRaw<Row[]>`
        SELECT l.product_id AS key, COUNT(DISTINCT i.id) AS invoices, SUM(l.qty * l.factor)::text AS qty, SUM(l.amount)::text AS subtotal,
               ROUND(SUM(l.qty * l.factor * l.unit_cost_base), 2)::text AS cost
        FROM sales.sales_invoice_lines l JOIN sales.sales_invoices i ON i.id = l.invoice_id
        WHERE i.company_id = ${actor.companyId}::uuid AND i.invoice_date BETWEEN ${from} AND ${to} AND (${own === null} OR i.customer_id = ANY(${ownIds}::uuid[]))
        GROUP BY l.product_id`;
      returns = await this.prisma.$queryRaw`
        SELECT l.product_id AS key, SUM(l.amount)::text AS subtotal, ROUND(SUM(l.qty * l.factor * l.unit_cost_base), 2)::text AS cost
        FROM sales.sales_return_lines l JOIN sales.sales_returns r ON r.id = l.return_id
        WHERE r.company_id = ${actor.companyId}::uuid AND r.status = 'RECEIVED' AND r.received_at::date BETWEEN ${from} AND ${to} AND (${own === null} OR r.customer_id = ANY(${ownIds}::uuid[]))
        GROUP BY l.product_id`;
    } else {
      const col = q.groupBy === 'customer' ? 'customer_id' : 'salesman_id';
      sales = await this.prisma.$queryRawUnsafe<Row[]>(
        `SELECT i.${col}::text AS key, COUNT(*) AS invoices, NULL AS qty, SUM(i.subtotal)::text AS subtotal, SUM(i.cost_amount)::text AS cost
         FROM sales.sales_invoices i WHERE i.company_id = $1::uuid AND i.invoice_date BETWEEN $2 AND $3 AND ($4 OR i.customer_id = ANY($5::uuid[]))
         GROUP BY i.${col}`,
        actor.companyId, from, to, own === null, ownIds,
      );
      returns = await this.prisma.$queryRawUnsafe(
        `SELECT ${q.groupBy === 'customer' ? 'r.customer_id' : 'i.salesman_id'}::text AS key, SUM(r.subtotal)::text AS subtotal, SUM(r.cost_amount)::text AS cost
         FROM sales.sales_returns r JOIN sales.sales_invoices i ON i.id = r.invoice_id
         WHERE r.company_id = $1::uuid AND r.status = 'RECEIVED' AND r.received_at::date BETWEEN $2 AND $3 AND ($4 OR r.customer_id = ANY($5::uuid[]))
         GROUP BY 1`,
        actor.companyId, from, to, own === null, ownIds,
      );
    }
    const keys = sales.map((s) => s.key).filter((k): k is string => !!k);
    let names = new Map<string, { code: string; name: string }>();
    if (q.groupBy === 'customer') names = new Map([...(await this.scope.partners.customers(this.prisma, actor.companyId, keys)).values()].map((c) => [c.id, { code: c.code, name: c.name }]));
    else if (q.groupBy === 'product') names = new Map([...(await this.scope.products.byIds(this.prisma, actor.companyId, keys)).values()].map((p) => [p.id, { code: p.code, name: p.name }]));
    else names = new Map([...(await this.scope.names(this.prisma, actor.companyId, keys)).entries()].map(([id, n]) => [id, { code: '', name: n }]));
    return sales
      .map((s) => {
        const ret = returns.find((r) => r.key === s.key);
        const net = Money.of(s.subtotal).minus(ret?.subtotal ?? '0');
        const cost = Money.of(s.cost).minus(ret?.cost ?? '0');
        const n = s.key ? names.get(s.key) : undefined;
        return {
          key: s.key ?? '-',
          code: n?.code ?? '',
          name: n?.name ?? (q.groupBy === 'salesman' ? '(tanpa salesman)' : '?'),
          invoices: Number(s.invoices),
          qty: s.qty,
          subtotal: Money.of(s.subtotal).toString(),
          returns: Money.of(ret?.subtotal ?? '0').toString(),
          net: net.toString(),
          cost: cost.toString(),
          margin: net.minus(cost).toString(),
        };
      })
      .sort((a, b) => Number(b.net) - Number(a.net));
  }
}
