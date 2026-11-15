'use client';

import { useState } from 'react';
import type { FinanceAnalyticsDto } from '@vantor/contracts';
import { AnalyticsPage, Card, Chip, Columns, grid2, Kpis, Legend, pct, rp, Table, useAnalytics, type Period } from '@/features/analytics/ui';

const COLORS = ['#16181A', '#7C8BB0', '#E6F15F', '#C2331F'];

export function FinanceAnalytics() {
  const [period, setPeriod] = useState<Period>('12m');
  const { data: d } = useAnalytics<FinanceAnalyticsDto>('finance', { period });
  const total = (d?.aging ?? []).reduce((t, a) => t + a.value, 0);
  return (
    <AnalyticsPage title="Piutang & kas" description="Umur piutang, risiko pelanggan, arus kas ·" meta={d} period={period} onPeriod={setPeriod} csv={{ name: 'analitik-pelanggan-berisiko', rows: d?.risky ?? [] }}>
      <Kpis
        items={[
          { label: 'Total piutang', value: rp(d?.kpis.outstanding ?? 0) },
          { label: 'Lewat jatuh tempo', value: rp(d?.kpis.overdue ?? 0), hint: pct(d?.kpis.overduePct), tone: 'down' },
          { label: 'Kas bersih 30 hari', value: rp(d?.kpis.cashNet30 ?? 0), hint: 'masuk − keluar' },
          { label: 'Pelanggan risiko tinggi', value: String(d?.kpis.highRisk ?? 0), hint: 'saran limit turun', tone: 'lime' },
        ]}
      />
      <Card title="Umur piutang" subtitle="Grosir (faktur & bon kasir)">
        <div role="img" aria-label={`Umur piutang: ${(d?.aging ?? []).map((a) => `${a.bucket} ${rp(a.value)}`).join(', ')}`} className="flex h-7 gap-0.5 overflow-hidden rounded-full bg-surface-2">
          {(d?.aging ?? []).map((a, i) => (total ? <span key={a.bucket} style={{ width: `${(a.value / total) * 100}%`, background: COLORS[i] }} /> : null))}
        </div>
        <Legend items={(d?.aging ?? []).map((a, i) => [`${a.bucket} · ${rp(a.value)}`, COLORS[i]!])} />
      </Card>
      <div className={grid2}>
        <Card title="Pelanggan berisiko" subtitle="Skor dari histori keterlambatan">
          <Table
            cols={['Pelanggan', 'Saldo', 'Rata-rata telat', 'Risiko', 'Limit kini', 'Saran limit']}
            align={['left', 'right', 'right', 'left', 'right', 'right']}
            rows={(d?.risky ?? []).map((r) => [r.name, rp(r.outstanding), `${r.avgDaysLate} hari`, <Chip key="r" tone={r.risk === 'TINGGI' ? 'red' : r.risk === 'SEDANG' ? 'amber' : 'green'}>{r.risk === 'TINGGI' ? 'Tinggi' : r.risk === 'SEDANG' ? 'Sedang' : 'Rendah'}</Chip>, rp(r.creditLimit), rp(r.suggestedLimit)])}
          />
        </Card>
        <Card title="Arus kas mingguan" subtitle="Semua rekening kas & bank · 8 minggu">
          <Legend items={[['Masuk', '#16181A'], ['Keluar', '#E6F15F']]} />
          <Columns
            label="Arus kas masuk dan keluar per minggu"
            height={170}
            data={(d?.cashWeekly ?? []).map((w) => ({ key: w.week, label: w.week.slice(5), values: [w.cashIn, w.cashOut] }))}
            series={[
              { name: 'Masuk', color: '#16181A' },
              { name: 'Keluar', color: '#E6F15F' },
            ]}
          />
        </Card>
      </div>
    </AnalyticsPage>
  );
}
