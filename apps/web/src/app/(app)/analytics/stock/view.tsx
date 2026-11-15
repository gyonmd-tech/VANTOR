'use client';

import { useState } from 'react';
import type { StockAnalyticsDto } from '@vantor/contracts';
import { AnalyticsPage, Card, Chip, grid2, HBars, Kpis, Legend, rp, Table, useAnalytics, type Period } from '@/features/analytics/ui';
import { ReorderProposals } from '@/features/analytics/proposals';

const AGE_COLORS: Record<string, string> = { '0-30': '#16181A', '31-60': '#7C8BB0', '61-90': '#E6F15F', '>90': '#C2331F' };

export function StockAnalytics() {
  const [period, setPeriod] = useState<Period>('12m');
  const { data: d } = useAnalytics<StockAnalyticsDto>('stock', { period });
  const total = (d?.aging ?? []).reduce((t, a) => t + a.value, 0);
  return (
    <AnalyticsPage title="Stok" description="Posisi, umur, dan usulan min/max dari forecast ·" meta={d} period={period} onPeriod={setPeriod} csv={{ name: 'analitik-stok-lambat', rows: d?.slow ?? [] }}>
      <Kpis
        items={[
          { label: 'Nilai persediaan', value: rp(d?.kpis.value ?? 0), hint: `${d?.byWarehouse.length ?? 0} lokasi` },
          { label: 'Hari persediaan', value: d?.kpis.daysOfSupply === null || d?.kpis.daysOfSupply === undefined ? '–' : `${d.kpis.daysOfSupply} hari` },
          { label: 'Stok lambat > 60 hari', value: `${d?.kpis.slowCount ?? 0} SKU`, hint: rp(d?.kpis.slowValue ?? 0), tone: 'warn' },
          { label: 'Stok mati > 90 hari', value: `${d?.kpis.deadCount ?? 0} SKU`, hint: rp(d?.kpis.deadValue ?? 0), tone: 'down' },
        ]}
      />
      <ReorderProposals accuracy={d?.accuracy} />
      <div className={grid2}>
        <Card title="Nilai stok per lokasi" subtitle="Biaya rata-rata bergerak">
          <HBars rows={(d?.byWarehouse ?? []).map((w) => ({ label: w.warehouse, value: w.value }))} format={rp} />
        </Card>
        <Card title="Umur stok" subtitle="Sejak barang terakhir masuk · menurut nilai">
          <div role="img" aria-label={`Umur stok: ${(d?.aging ?? []).map((a) => `${a.bucket} hari ${rp(a.value)}`).join(', ')}`} className="flex h-7 gap-0.5 overflow-hidden rounded-full bg-surface-2">
            {(d?.aging ?? []).map((a) => (total ? <span key={a.bucket} style={{ width: `${(a.value / total) * 100}%`, background: AGE_COLORS[a.bucket] }} /> : null))}
          </div>
          <Legend items={(d?.aging ?? []).map((a) => [`${a.bucket} hari · ${total ? Math.round((a.value / total) * 100) : 0}%`, AGE_COLORS[a.bucket]!])} />
        </Card>
      </div>
      <Card title="Stok lambat & mati" subtitle="Tidak terjual > 60 hari · menurut nilai">
        <Table cols={['Produk', 'Lokasi', 'Terakhir terjual', 'Nilai']} align={['left', 'left', 'right', 'right']} rows={(d?.slow ?? []).map((s) => [s.name, s.warehouse, s.daysSinceSale === null ? 'belum pernah' : <span key="d">{s.daysSinceSale} hari {s.dead ? <Chip tone="red">mati</Chip> : null}</span>, rp(s.value)])} />
      </Card>
    </AnalyticsPage>
  );
}
