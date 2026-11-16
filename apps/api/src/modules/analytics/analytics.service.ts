import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type {
  AnalyticsMeta,
  AnalyticsQuery,
  DeliveryAnalyticsDto,
  FinanceAnalyticsDto,
  ForecastSeriesDto,
  SalesAnalyticsDto,
  StockAnalyticsDto,
  StoreAnalyticsDto,
  TrendDto,
  TrendTopic,
} from '@vantor/contracts';
import { PrismaService } from '../../platform/prisma/prisma.service.js';

type Row = Record<string, unknown>;
const DAYS = { '30d': 30, quarter: 91, '12m': 365 } as const;
const num = (v: unknown): number => (v === null || v === undefined ? 0 : typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : Number(String(v)));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

/**
 * Read-only access to the `analytics` schema built by dbt (ADR-031). No other module is touched;
 * when dbt has not run yet every page answers empty with `refreshedAt: null`.
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger('Analytics');
  constructor(private readonly prisma: PrismaService) {}

  private async rows(sql: Prisma.Sql): Promise<Row[]> {
    try {
      return await this.prisma.$queryRaw<Row[]>(sql);
    } catch (err) {
      this.logger.warn({ err }, 'analytics query failed (dbt not run yet?)');
      return [];
    }
  }

  private async meta(dateCol: string, table: string, period: AnalyticsQuery['period']): Promise<AnalyticsMeta & { fromD: string | null }> {
    const [r] = await this.rows(Prisma.sql`SELECT (SELECT max(finished_at) FROM analytics.refresh_log WHERE status = 'ok') AS refreshed, (SELECT max(${Prisma.raw(dateCol)}) FROM ${Prisma.raw(`analytics.${table}`)}) AS last`);
    if (!r?.last) return { refreshedAt: r?.refreshed ? (r.refreshed as Date).toISOString() : null, from: null, to: null, fromD: null };
    const to = iso(r.last);
    const from = new Date(Date.parse(`${to}T00:00:00Z`) - (DAYS[period ?? '12m'] - 1) * 86_400_000).toISOString().slice(0, 10);
    return { refreshedAt: r.refreshed ? (r.refreshed as Date).toISOString() : null, from, to, fromD: from };
  }

  private branch(q: AnalyticsQuery, col = 'branch_code') {
    return q.branch ? Prisma.sql`AND ${Prisma.raw(col)} = ${q.branch}` : Prisma.empty;
  }

  async sales(q: AnalyticsQuery): Promise<SalesAnalyticsDto> {
    const m = await this.meta('sales_date', 'mart_sales_daily', q.period);
    const range = m.from ? Prisma.sql`sales_date BETWEEN ${m.from}::date AND ${m.to}::date` : Prisma.sql`false`;
    const [k] = await this.rows(Prisma.sql`
      SELECT sum(revenue) AS revenue, sum(margin) AS margin, sum(documents) AS documents,
             sum(documents) FILTER (WHERE channel = 'TOKO') AS store_docs, sum(revenue) FILTER (WHERE channel = 'TOKO') AS store_rev,
             sum(revenue) FILTER (WHERE channel = 'GROSIR') AS grosir_rev
      FROM analytics.mart_sales_daily WHERE ${range} ${this.branch(q)}`);
    const revenue = num(k?.revenue);
    const monthly = await this.rows(Prisma.sql`
      SELECT to_char(date_trunc('month', sales_date), 'YYYY-MM') AS month, sum(revenue) FILTER (WHERE channel = 'TOKO') AS toko, sum(revenue) FILTER (WHERE channel = 'GROSIR') AS grosir
      FROM analytics.mart_sales_daily WHERE ${range} ${this.branch(q)} GROUP BY 1 ORDER BY 1`);
    const top = await this.rows(Prisma.sql`
      SELECT m.code, m.name, m.qty_base AS qty, m.revenue, m.margin_pct, a.abc, a.xyz FROM analytics.mart_margin_by_product m
      LEFT JOIN analytics.mart_product_abc_xyz a ON a.product_id = m.product_id ORDER BY m.revenue DESC LIMIT 10`);
    const abc = await this.rows(Prisma.sql`SELECT abc, xyz, count(*) AS n FROM analytics.mart_product_abc_xyz GROUP BY 1, 2 ORDER BY 1, 2`);
    const cat = await this.rows(Prisma.sql`
      SELECT category_name AS category, sum(revenue) AS revenue, round(100 * sum(margin) / nullif(sum(revenue), 0), 2) AS margin_pct
      FROM analytics.mart_margin_by_product GROUP BY 1 ORDER BY 2 DESC`);
    const cust = await this.rows(Prisma.sql`
      SELECT c.code, c.name, sum(i.revenue) AS revenue, count(DISTINCT i.invoice_id) AS invoices
      FROM analytics.stg_invoice_lines i JOIN analytics.stg_customers c ON c.customer_id = i.customer_id
      WHERE ${m.from ? Prisma.sql`i.invoice_date BETWEEN ${m.from}::date AND ${m.to}::date` : Prisma.sql`false`} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 8`);
    return {
      refreshedAt: m.refreshedAt,
      from: m.from,
      to: m.to,
      kpis: {
        revenue,
        margin: num(k?.margin),
        marginPct: revenue ? Math.round((10_000 * num(k?.margin)) / revenue) / 100 : 0,
        documents: num(k?.documents),
        storeReceipts: num(k?.store_docs),
        storeRevenue: num(k?.store_rev),
        wholesaleShare: revenue ? Math.round((1000 * num(k?.grosir_rev)) / revenue) / 10 : 0,
        avgBasket: num(k?.store_docs) ? Math.round(num(k?.store_rev) / num(k?.store_docs)) : 0,
      },
      monthly: monthly.map((r) => ({ month: String(r.month), toko: num(r.toko), grosir: num(r.grosir) })),
      topProducts: top.map((r) => ({ code: String(r.code), name: String(r.name), qty: num(r.qty), revenue: num(r.revenue), marginPct: numOrNull(r.margin_pct), abc: (r.abc as string) ?? null, xyz: (r.xyz as string) ?? null })),
      abcXyz: abc.map((r) => ({ abc: String(r.abc), xyz: String(r.xyz ?? 'Z'), count: num(r.n) })),
      marginByCategory: cat.map((r) => ({ category: String(r.category ?? 'Lainnya'), revenue: num(r.revenue), marginPct: numOrNull(r.margin_pct) })),
      topCustomers: cust.map((r) => ({ code: String(r.code), name: String(r.name), revenue: num(r.revenue), invoices: num(r.invoices) })),
    };
  }

  async stock(q: AnalyticsQuery): Promise<StockAnalyticsDto> {
    const m = await this.meta('movement_date', 'stg_stock_movements', q.period);
    const [k] = await this.rows(Prisma.sql`
      SELECT sum(stock_value) AS value,
             sum(qty_on_hand) FILTER (WHERE daily_demand > 0) / nullif(sum(daily_demand), 0) AS dos
      FROM analytics.mart_stock_position WHERE qty_on_hand > 0`);
    const [s] = await this.rows(Prisma.sql`
      SELECT count(*) FILTER (WHERE slow_moving AND NOT dead_stock) AS slow_n, sum(stock_value) FILTER (WHERE slow_moving AND NOT dead_stock) AS slow_v,
             count(*) FILTER (WHERE dead_stock) AS dead_n, sum(stock_value) FILTER (WHERE dead_stock) AS dead_v FROM analytics.mart_stock_aging`);
    const wh = await this.rows(Prisma.sql`SELECT warehouse_code AS warehouse, sum(stock_value) AS value FROM analytics.mart_stock_position GROUP BY 1 ORDER BY 2 DESC`);
    const aging = await this.rows(Prisma.sql`SELECT age_bucket AS bucket, sum(stock_value) AS value FROM analytics.mart_stock_aging GROUP BY 1 ORDER BY 1`);
    const slow = await this.rows(Prisma.sql`
      SELECT code, name, warehouse_code AS warehouse, days_since_sale, stock_value AS value, dead_stock FROM analytics.mart_stock_aging
      WHERE slow_moving ORDER BY stock_value DESC LIMIT 10`);
    return {
      refreshedAt: m.refreshedAt,
      from: m.from,
      to: m.to,
      kpis: { value: num(k?.value), daysOfSupply: k?.dos === null || k?.dos === undefined ? null : Math.round(num(k.dos)), slowCount: num(s?.slow_n), slowValue: num(s?.slow_v), deadCount: num(s?.dead_n), deadValue: num(s?.dead_v) },
      byWarehouse: wh.map((r) => ({ warehouse: String(r.warehouse), value: num(r.value) })),
      aging: ['0-30', '31-60', '61-90', '>90'].map((b) => ({ bucket: b, value: num(aging.find((r) => r.bucket === b)?.value) })),
      slow: slow.map((r) => ({ code: String(r.code), name: String(r.name), warehouse: String(r.warehouse), daysSinceSale: numOrNull(r.days_since_sale), value: num(r.value), dead: !!r.dead_stock })),
      accuracy: (await this.rows(Prisma.sql`SELECT abc, mape, series FROM analytics.forecast_accuracy ORDER BY abc`)).map((r) => ({ abc: String(r.abc), mape: Math.round(num(r.mape)), series: num(r.series) })),
    };
  }

  /** Weekly history (12 weeks) and forecast (8 weeks) of one product at one location. */
  async forecast(productId: string, warehouseId: string): Promise<ForecastSeriesDto> {
    const hist = await this.rows(Prisma.sql`
      SELECT date_trunc('week', sales_date)::date AS week, sum(qty_base) AS qty FROM analytics.mart_demand_daily
      WHERE product_id = ${productId}::uuid AND warehouse_id = ${warehouseId}::uuid AND sales_date > (SELECT max(sales_date) FROM analytics.mart_demand_daily) - 84
      GROUP BY 1 ORDER BY 1`);
    const fc = await this.rows(Prisma.sql`
      SELECT date_trunc('week', forecast_date)::date AS week, sum(qty) AS qty, sum(lo) AS lo, sum(hi) AS hi FROM analytics.forecast_daily
      WHERE product_id = ${productId}::uuid AND warehouse_id = ${warehouseId}::uuid GROUP BY 1 ORDER BY 1`);
    return {
      history: hist.map((r) => ({ week: iso(r.week), qty: num(r.qty) })),
      forecast: fc.map((r) => ({ week: iso(r.week), qty: num(r.qty), lo: num(r.lo), hi: num(r.hi) })),
    };
  }

  async finance(q: AnalyticsQuery): Promise<FinanceAnalyticsDto> {
    const m = await this.meta('flow_date', 'mart_cash_flow_daily', q.period);
    const [a] = await this.rows(Prisma.sql`SELECT sum(not_due) AS not_due, sum(d1_30) AS d1, sum(d31_60) AS d31, sum(over_60) AS d61, sum(outstanding) AS total FROM analytics.mart_ar_aging`);
    const risky = await this.rows(Prisma.sql`SELECT code, name, outstanding, avg_days_late, risk, credit_limit, suggested_limit FROM analytics.mart_customer_risk WHERE outstanding > 0 ORDER BY (risk = 'TINGGI') DESC, (risk = 'SEDANG') DESC, outstanding DESC LIMIT 10`);
    const [hr] = await this.rows(Prisma.sql`SELECT count(*) AS n FROM analytics.mart_customer_risk WHERE risk = 'TINGGI'`);
    const weeks = await this.rows(Prisma.sql`
      SELECT to_char(date_trunc('week', flow_date), 'YYYY-MM-DD') AS week, sum(cash_in) AS cash_in, sum(cash_out) AS cash_out FROM analytics.mart_cash_flow_daily
      WHERE ${m.to ? Prisma.sql`flow_date > ${m.to}::date - 56` : Prisma.sql`false`} GROUP BY 1 ORDER BY 1`);
    const [n30] = await this.rows(Prisma.sql`SELECT sum(net) AS net FROM analytics.mart_cash_flow_daily WHERE ${m.to ? Prisma.sql`flow_date > ${m.to}::date - 30` : Prisma.sql`false`}`);
    const overdue = num(a?.d1) + num(a?.d31) + num(a?.d61);
    return {
      refreshedAt: m.refreshedAt,
      from: m.from,
      to: m.to,
      kpis: { outstanding: num(a?.total), overdue, overduePct: num(a?.total) ? Math.round((1000 * overdue) / num(a?.total)) / 10 : 0, highRisk: num(hr?.n), cashNet30: num(n30?.net) },
      aging: [
        { bucket: 'Belum jatuh tempo', value: num(a?.not_due) },
        { bucket: '1–30 hari', value: num(a?.d1) },
        { bucket: '31–60 hari', value: num(a?.d31) },
        { bucket: '> 60 hari', value: num(a?.d61) },
      ],
      risky: risky.map((r) => ({ code: String(r.code), name: String(r.name), outstanding: num(r.outstanding), avgDaysLate: Math.round(num(r.avg_days_late)), risk: String(r.risk), creditLimit: num(r.credit_limit), suggestedLimit: num(r.suggested_limit) })),
      cashWeekly: weeks.map((r) => ({ week: String(r.week), cashIn: num(r.cash_in), cashOut: num(r.cash_out) })),
    };
  }

  async store(q: AnalyticsQuery): Promise<StoreAnalyticsDto> {
    const m = await this.meta('sales_date', 'mart_sales_daily', q.period);
    const range = (col: string) => (m.from ? Prisma.sql`${Prisma.raw(col)} BETWEEN ${m.from}::date AND ${m.to}::date` : Prisma.sql`false`);
    const [k] = await this.rows(Prisma.sql`SELECT sum(revenue) AS revenue, sum(documents) AS receipts FROM analytics.mart_sales_daily WHERE channel = 'TOKO' AND ${range('sales_date')} ${this.branch(q)}`);
    const heat = await this.rows(Prisma.sql`SELECT dow, hour, sum(receipts)::numeric / greatest(max(days), 1) AS per_day FROM analytics.mart_store_hourly WHERE true ${this.branch(q)} GROUP BY 1, 2`);
    const busiest = [...heat].sort((a, b) => num(b.per_day) - num(a.per_day))[0];
    const cashiers = await this.rows(Prisma.sql`
      SELECT cashier_name AS name, branch_code AS branch, sum(receipts) AS receipts, sum(variance) AS variance, sum(voids) AS voids, max(z_voids) AS z_voids, max(z_variance) AS z_variance
      FROM analytics.mart_cashier_daily WHERE ${range('work_date')} ${this.branch(q)} GROUP BY 1, 2 ORDER BY greatest(coalesce(max(z_voids), 0), coalesce(max(z_variance), 0)) DESC LIMIT 12`);
    const byStore = await this.rows(Prisma.sql`SELECT branch_code AS branch, sum(revenue) AS revenue FROM analytics.mart_sales_daily WHERE channel = 'TOKO' AND ${range('sales_date')} GROUP BY 1 ORDER BY 2 DESC`);
    const mix = await this.rows(Prisma.sql`SELECT method, sum(amount) AS amount FROM analytics.mart_store_payment_mix WHERE ${range('sale_date')} ${this.branch(q)} GROUP BY 1 ORDER BY 2 DESC`);
    const total = mix.reduce((t, r) => t + num(r.amount), 0);
    return {
      refreshedAt: m.refreshedAt,
      from: m.from,
      to: m.to,
      kpis: {
        revenue: num(k?.revenue),
        receipts: num(k?.receipts),
        avgBasket: num(k?.receipts) ? Math.round(num(k?.revenue) / num(k?.receipts)) : 0,
        busiestHour: busiest ? num(busiest.hour) : null,
        anomalies: cashiers.filter((c) => Math.max(num(c.z_voids), num(c.z_variance)) >= 2).length,
      },
      heat: heat.map((r) => ({ dow: num(r.dow), hour: num(r.hour), perDay: Math.round(num(r.per_day) * 10) / 10 })),
      cashiers: cashiers.map((r) => ({ name: String(r.name), branch: String(r.branch), receipts: num(r.receipts), variance: num(r.variance), voids: num(r.voids), zVoids: numOrNull(r.z_voids), zVariance: numOrNull(r.z_variance) })),
      byStore: byStore.map((r) => ({ branch: String(r.branch), revenue: num(r.revenue) })),
      paymentMix: mix.map((r) => ({ method: String(r.method), share: total ? Math.round((1000 * num(r.amount)) / total) / 10 : 0 })),
    };
  }

  async delivery(q: AnalyticsQuery): Promise<DeliveryAnalyticsDto> {
    const m = await this.meta('trip_date', 'mart_delivery_performance', q.period);
    const range = m.from ? Prisma.sql`trip_date BETWEEN ${m.from}::date AND ${m.to}::date` : Prisma.sql`false`;
    const [k] = await this.rows(Prisma.sql`SELECT count(*) AS trips, sum(drops) AS drops, sum(on_time) AS on_time, sum(rejected) AS rejected, sum(cost) AS cost, sum(delivered_value) AS value FROM analytics.mart_delivery_performance WHERE ${range}`);
    const monthly = await this.rows(Prisma.sql`SELECT to_char(date_trunc('month', trip_date), 'YYYY-MM') AS month, round(100.0 * sum(on_time) / nullif(sum(drops), 0), 1) AS pct FROM analytics.mart_delivery_performance WHERE ${range} GROUP BY 1 ORDER BY 1`);
    const reasons = await this.rows(Prisma.sql`SELECT reason, sum(drops) AS drops FROM analytics.mart_delivery_rejections WHERE ${range} GROUP BY 1 ORDER BY 2 DESC LIMIT 6`);
    const drivers = await this.rows(Prisma.sql`
      SELECT coalesce(driver_name, '—') AS name, count(*) AS trips, sum(drops) AS drops, round(100.0 * sum(on_time) / nullif(sum(drops), 0), 1) AS on_time_pct,
             round(100.0 * sum(rejected) / nullif(sum(drops), 0), 1) AS rejected_pct, round(100.0 * sum(cost) / nullif(sum(delivered_value), 0), 2) AS cost_pct
      FROM analytics.mart_delivery_performance WHERE ${range} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`);
    const pct = (a: unknown, b: unknown, dp = 1) => (num(b) ? Math.round((10 ** (dp + 2) * num(a)) / num(b)) / 10 ** dp : null);
    return {
      refreshedAt: m.refreshedAt,
      from: m.from,
      to: m.to,
      kpis: { onTimePct: pct(k?.on_time, k?.drops), rejectedPct: pct(k?.rejected, k?.drops), costPct: pct(k?.cost, k?.value, 2), dropsPerTrip: num(k?.trips) ? Math.round((10 * num(k?.drops)) / num(k?.trips)) / 10 : null, trips: num(k?.trips) },
      monthly: monthly.map((r) => ({ month: String(r.month), onTimePct: numOrNull(r.pct) })),
      reasons: reasons.map((r) => ({ reason: String(r.reason), drops: num(r.drops) })),
      drivers: drivers.map((r) => ({ name: String(r.name), trips: num(r.trips), drops: num(r.drops), onTimePct: numOrNull(r.on_time_pct), rejectedPct: numOrNull(r.rejected_pct), costPct: numOrNull(r.cost_pct) })),
    };
  }

  /** Small series for list-page summary strips (D11). */
  async trend(topic: TrendTopic): Promise<TrendDto> {
    const spec: Record<TrendTopic, { label: string; unit: 'rupiah' | 'count'; sql: Prisma.Sql; table: string; col: string }> = {
      sales: { label: 'Penjualan grosir per minggu', unit: 'rupiah', table: 'mart_sales_daily', col: 'sales_date', sql: Prisma.sql`SELECT date_trunc('week', sales_date)::date AS at, sum(revenue) AS value FROM analytics.mart_sales_daily WHERE channel = 'GROSIR' GROUP BY 1 ORDER BY 1 DESC LIMIT 12` },
      store: { label: 'Penjualan toko per hari', unit: 'rupiah', table: 'mart_sales_daily', col: 'sales_date', sql: Prisma.sql`SELECT sales_date AS at, sum(revenue) AS value FROM analytics.mart_sales_daily WHERE channel = 'TOKO' GROUP BY 1 ORDER BY 1 DESC LIMIT 30` },
      purchasing: { label: 'Nilai PO per minggu', unit: 'rupiah', table: 'mart_purchase_weekly', col: 'week', sql: Prisma.sql`SELECT week AS at, value FROM analytics.mart_purchase_weekly ORDER BY 1 DESC LIMIT 12` },
      delivery: { label: 'Drop per hari', unit: 'count', table: 'mart_delivery_performance', col: 'trip_date', sql: Prisma.sql`SELECT trip_date AS at, sum(drops) AS value FROM analytics.mart_delivery_performance GROUP BY 1 ORDER BY 1 DESC LIMIT 30` },
      stock: { label: 'Barang keluar per hari (unit)', unit: 'count', table: 'mart_demand_daily', col: 'sales_date', sql: Prisma.sql`SELECT sales_date AS at, sum(qty_base) AS value FROM analytics.mart_demand_daily GROUP BY 1 ORDER BY 1 DESC LIMIT 30` },
    };
    const s = spec[topic];
    const m = await this.meta(s.col, s.table, '30d');
    const points = (await this.rows(s.sql)).map((r) => ({ at: iso(r.at), value: num(r.value) })).reverse();
    return { refreshedAt: m.refreshedAt, from: points[0]?.at ?? null, to: points.at(-1)?.at ?? null, topic, label: s.label, unit: s.unit, points };
  }
}
