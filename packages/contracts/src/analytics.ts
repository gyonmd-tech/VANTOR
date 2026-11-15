import { z } from 'zod';

/** M8 Analitik (ADR-031): read from the dbt marts; every answer carries the time of the last dbt run. */
export const analyticsQuerySchema = z.object({
  period: z.enum(['30d', 'quarter', '12m']).default('12m'),
  branch: z.string().trim().max(24).optional(),
});
export type AnalyticsQuery = z.input<typeof analyticsQuerySchema>;
export type AnalyticsMeta = { refreshedAt: string | null; from: string | null; to: string | null };

export type SalesAnalyticsDto = AnalyticsMeta & {
  kpis: { revenue: number; margin: number; marginPct: number; documents: number; storeReceipts: number; storeRevenue: number; wholesaleShare: number; avgBasket: number };
  monthly: { month: string; toko: number; grosir: number }[];
  topProducts: { code: string; name: string; qty: number; revenue: number; marginPct: number | null; abc: string | null; xyz: string | null }[];
  abcXyz: { abc: string; xyz: string; count: number }[];
  marginByCategory: { category: string; revenue: number; marginPct: number | null }[];
  topCustomers: { code: string; name: string; revenue: number; invoices: number }[];
};

export type StockAnalyticsDto = AnalyticsMeta & {
  kpis: { value: number; daysOfSupply: number | null; slowCount: number; slowValue: number; deadCount: number; deadValue: number };
  byWarehouse: { warehouse: string; value: number }[];
  aging: { bucket: string; value: number }[];
  slow: { code: string; name: string; warehouse: string; daysSinceSale: number | null; value: number; dead: boolean }[];
  /** Backtest accuracy of the forecast per ABC class (MAPE %, lower is better). */
  accuracy: { abc: string; mape: number; series: number }[];
};

export const forecastQuerySchema = z.object({ productId: z.uuid(), warehouseId: z.uuid() });
export type ForecastSeriesDto = { history: { week: string; qty: number }[]; forecast: { week: string; qty: number; lo: number; hi: number }[] };

export type FinanceAnalyticsDto = AnalyticsMeta & {
  kpis: { outstanding: number; overdue: number; overduePct: number; highRisk: number; cashNet30: number };
  aging: { bucket: string; value: number }[];
  risky: { code: string; name: string; outstanding: number; avgDaysLate: number; risk: string; creditLimit: number; suggestedLimit: number }[];
  cashWeekly: { week: string; cashIn: number; cashOut: number }[];
};

export type StoreAnalyticsDto = AnalyticsMeta & {
  kpis: { revenue: number; receipts: number; avgBasket: number; busiestHour: number | null; anomalies: number };
  heat: { dow: number; hour: number; perDay: number }[];
  cashiers: { name: string; branch: string; receipts: number; variance: number; voids: number; zVoids: number | null; zVariance: number | null }[];
  byStore: { branch: string; revenue: number }[];
  paymentMix: { method: string; share: number }[];
};

export type DeliveryAnalyticsDto = AnalyticsMeta & {
  kpis: { onTimePct: number | null; rejectedPct: number | null; costPct: number | null; dropsPerTrip: number | null; trips: number };
  monthly: { month: string; onTimePct: number | null }[];
  reasons: { reason: string; drops: number }[];
  drivers: { name: string; trips: number; drops: number; onTimePct: number | null; rejectedPct: number | null; costPct: number | null }[];
};

/** A small series for the summary strip of a list page (spec m8 D11). */
export const TREND_TOPICS = ['sales', 'store', 'purchasing', 'delivery', 'stock'] as const;
export type TrendTopic = (typeof TREND_TOPICS)[number];
export const trendQuerySchema = z.object({ topic: z.enum(TREND_TOPICS) });
export type TrendDto = AnalyticsMeta & { topic: TrendTopic; label: string; unit: 'rupiah' | 'count'; points: { at: string; value: number }[] };
