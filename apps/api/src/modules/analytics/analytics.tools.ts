import { Injectable, type OnModuleInit } from '@nestjs/common';
import { P } from '@vantor/contracts';
import { z } from 'zod';
import { AssistantToolRegistry, defineTool, rp } from '../../platform/assistant/tool-registry.js';
import { AnalyticsService } from './analytics.service.js';

const period = z.enum(['30d', 'quarter', '12m']).default('30d').describe('Periode: 30d = 30 hari terakhir, quarter = 3 bulan, 12m = 12 bulan');
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${(v * (Math.abs(v) <= 1 ? 100 : 1)).toFixed(1)}%`);
const PERIOD_LABEL: Record<string, string> = { '30d': '30 hari', quarter: '3 bulan', '12m': '12 bulan' };

/** Asisten AI tools from the dbt marts (ADR-035 §3; data company-wide, gated per Analitik topic). */
@Injectable()
export class AnalyticsAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly analytics: AnalyticsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      defineTool({
        name: 'ringkasan_penjualan',
        description: 'Ringkasan penjualan perusahaan (semua saluran): omzet, margin, jumlah dokumen & struk, produk teratas, pelanggan teratas. Pakai untuk pertanyaan omzet, produk terlaris, atau pelanggan terbesar.',
        permission: P.analytics.sales,
        input: z.object({ periode: period }),
        step: 'Membaca analitik penjualan…',
        run: async (_a, i) => {
          const d = await this.analytics.sales({ period: i.periode });
          return {
            data: { periode: { dari: d.from, sampai: d.to }, omzet: d.kpis.revenue, margin: d.kpis.margin, marginPersen: d.kpis.marginPct, dokumen: d.kpis.documents, struk: d.kpis.storeReceipts, porsiGrosir: d.kpis.wholesaleShare, produkTeratas: d.topProducts.slice(0, 5).map((p) => ({ kode: p.code, nama: p.name, omzet: p.revenue, qty: p.qty })), pelangganTeratas: d.topCustomers.slice(0, 5).map((c) => ({ kode: c.code, nama: c.name, omzet: c.revenue })) },
            table: { title: `Produk teratas · ${PERIOD_LABEL[i.periode]}`, columns: ['Produk', 'Qty', 'Omzet', 'Margin'], rows: d.topProducts.slice(0, 5).map((p) => [`${p.code} ${p.name}`, p.qty, rp(p.revenue), pct(p.marginPct)]) },
            source: { label: 'Analitik › Penjualan', path: '/analytics/sales', dataAt: d.refreshedAt },
          };
        },
      }),
      defineTool({
        name: 'umur_piutang',
        description: 'Piutang pelanggan seluruh perusahaan: total, yang lewat jatuh tempo, umur per kelompok hari, dan pelanggan paling berisiko/telat bayar.',
        permission: P.analytics.finance,
        input: z.object({}),
        step: 'Membaca umur piutang…',
        run: async () => {
          const d = await this.analytics.finance({ period: '12m' });
          return {
            data: { piutang: d.kpis.outstanding, lewatJatuhTempo: d.kpis.overdue, persenLewat: d.kpis.overduePct, umur: d.aging, palingBerisiko: d.risky.slice(0, 5).map((r) => ({ kode: r.code, nama: r.name, sisa: r.outstanding, rataTelatHari: r.avgDaysLate, risiko: r.risk })) },
            table: { title: 'Pelanggan paling berisiko', columns: ['Pelanggan', 'Sisa piutang', 'Rata-rata telat', 'Risiko'], rows: d.risky.slice(0, 5).map((r) => [`${r.code} ${r.name}`, rp(r.outstanding), `${Math.round(r.avgDaysLate)} hari`, r.risk]) },
            source: { label: 'Analitik › Piutang & kas', path: '/analytics/finance', dataAt: d.refreshedAt },
          };
        },
      }),
      defineTool({
        name: 'ringkasan_toko',
        description: 'Kinerja toko/gerai ritel: omzet, jumlah struk, rata-rata belanja, jam tersibuk, omzet per toko, kasir dengan kejanggalan.',
        permission: P.analytics.store,
        input: z.object({ periode: period }),
        step: 'Membaca analitik toko…',
        run: async (_a, i) => {
          const d = await this.analytics.store({ period: i.periode });
          return {
            data: { omzet: d.kpis.revenue, struk: d.kpis.receipts, rataBelanja: d.kpis.avgBasket, jamTersibuk: d.kpis.busiestHour, anomaliKasir: d.kpis.anomalies, perToko: d.byStore },
            table: { title: `Omzet per toko · ${PERIOD_LABEL[i.periode]}`, columns: ['Toko', 'Omzet'], rows: d.byStore.map((s) => [s.branch, rp(s.revenue)]) },
            source: { label: 'Analitik › Toko & kasir', path: '/analytics/store', dataAt: d.refreshedAt },
          };
        },
      }),
    );
  }
}
