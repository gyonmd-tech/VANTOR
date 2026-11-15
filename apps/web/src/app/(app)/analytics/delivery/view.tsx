'use client';

import { useState } from 'react';
import type { DeliveryAnalyticsDto } from '@vantor/contracts';
import { AnalyticsPage, Card, Columns, grid2, HBars, Kpis, monthLabel, pct, Table, useAnalytics, type Period } from '@/features/analytics/ui';

export function DeliveryAnalytics() {
  const [period, setPeriod] = useState<Period>('12m');
  const { data: d } = useAnalytics<DeliveryAnalyticsDto>('delivery', { period });
  const reasonsTotal = (d?.reasons ?? []).reduce((t, r) => t + r.drops, 0);
  return (
    <AnalyticsPage title="Pengiriman" description="Trip, ketepatan, penolakan, biaya ·" meta={d} period={period} onPeriod={setPeriod} csv={{ name: 'analitik-sopir', rows: d?.drivers ?? [] }}>
      <Kpis
        items={[
          { label: 'Tepat waktu', value: pct(d?.kpis.onTimePct), hint: 'target 92%', tone: (d?.kpis.onTimePct ?? 100) >= 92 ? 'up' : 'down' },
          { label: 'Drop ditolak', value: pct(d?.kpis.rejectedPct) },
          { label: 'Biaya trip / Rp terkirim', value: pct(d?.kpis.costPct, 2), hint: 'BBM + tol + uang jalan' },
          { label: 'Drop per trip', value: d?.kpis.dropsPerTrip === null || d?.kpis.dropsPerTrip === undefined ? '–' : d.kpis.dropsPerTrip.toLocaleString('id-ID'), hint: `${d?.kpis.trips ?? 0} trip` },
        ]}
      />
      <Card title="Ketepatan kirim per bulan" subtitle="Drop diterima pada tanggal trip · sumbu mulai 80%">
        <Columns
          label="Persentase tepat waktu per bulan"
          height={170}
          format={(n) => pct(n + 80)}
          data={(d?.monthly ?? []).map((m) => ({ key: m.month, label: monthLabel(m.month), values: [Math.max(0, (m.onTimePct ?? 80) - 80)] }))}
          series={[{ name: 'Tepat waktu', color: '#16181A' }]}
        />
      </Card>
      <div className={grid2}>
        <Card title="Alasan penolakan" subtitle="Drop ditolak & sebagian">
          <HBars rows={(d?.reasons ?? []).map((r) => ({ label: r.reason, value: reasonsTotal ? (100 * r.drops) / reasonsTotal : 0 }))} format={(n) => pct(n, 0)} max={100} color="#2F5BD3" />
        </Card>
        <Card title="Sopir">
          <Table cols={['Sopir', 'Trip', 'Drop', 'Tepat waktu', 'Ditolak', 'Biaya / Rp']} align={['left', 'right', 'right', 'right', 'right', 'right']} rows={(d?.drivers ?? []).map((r) => [r.name, r.trips, r.drops, pct(r.onTimePct), pct(r.rejectedPct), pct(r.costPct, 2)])} />
        </Card>
      </div>
    </AnalyticsPage>
  );
}
