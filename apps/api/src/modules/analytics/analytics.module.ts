import { Controller, Get, Module, Query } from '@nestjs/common';
import { analyticsQuerySchema, forecastQuerySchema, P, trendQuerySchema, type AnalyticsQuery, type TrendTopic } from '@vantor/contracts';
import { RequirePermission } from '../../platform/auth/actor.js';
import type { PermissionDef } from '../../platform/permissions/permission-registry.js';
import { AnalyticsService } from './analytics.service.js';
import { AnalyticsAssistantTools } from './analytics.tools.js';

export const ANALYTICS_PERMISSIONS: PermissionDef[] = [
  { key: P.analytics.sales, description: 'Analitik penjualan (grosir & toko, margin, ABC/XYZ)' },
  { key: P.analytics.stock, description: 'Analitik stok (posisi, umur, usulan min/max)' },
  { key: P.analytics.finance, description: 'Analitik piutang & kas' },
  { key: P.analytics.store, description: 'Analitik toko & kasir' },
  { key: P.analytics.delivery, description: 'Analitik pengiriman' },
];

/** Analitik (M8, ADR-031): read-only answers from the dbt marts. */
@Controller('analytics')
class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('sales')
  @RequirePermission(P.analytics.sales)
  sales(@Query({ schema: analyticsQuerySchema }) q: AnalyticsQuery) {
    return this.analytics.sales(q);
  }

  @Get('stock')
  @RequirePermission(P.analytics.stock)
  stock(@Query({ schema: analyticsQuerySchema }) q: AnalyticsQuery) {
    return this.analytics.stock(q);
  }

  @Get('finance')
  @RequirePermission(P.analytics.finance)
  finance(@Query({ schema: analyticsQuerySchema }) q: AnalyticsQuery) {
    return this.analytics.finance(q);
  }

  @Get('store')
  @RequirePermission(P.analytics.store)
  store(@Query({ schema: analyticsQuerySchema }) q: AnalyticsQuery) {
    return this.analytics.store(q);
  }

  @Get('delivery')
  @RequirePermission(P.analytics.delivery)
  delivery(@Query({ schema: analyticsQuerySchema }) q: AnalyticsQuery) {
    return this.analytics.delivery(q);
  }

  @Get('forecast')
  @RequirePermission(P.analytics.stock)
  forecast(@Query({ schema: forecastQuerySchema }) q: { productId: string; warehouseId: string }) {
    return this.analytics.forecast(q.productId, q.warehouseId);
  }

  /** Trend for list-page strips: anyone signed in (the numbers are already-aggregated totals). */
  @Get('trend')
  trend(@Query({ schema: trendQuerySchema }) q: { topic: TrendTopic }) {
    return this.analytics.trend(q.topic);
  }
}

@Module({ controllers: [AnalyticsController], providers: [AnalyticsService, AnalyticsAssistantTools] })
export class AnalyticsModule {}
