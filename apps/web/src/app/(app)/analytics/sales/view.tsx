'use client';

import { useState } from 'react';
import type { SalesAnalyticsDto } from '@vantor/contracts';
import { AnalyticsPage, Card, Chip, Columns, grid2, HBars, Kpis, Legend, monthLabel, pct, rp, Table, useAnalytics, type Period } from '@/features/analytics/ui';

const RAMADAN = new Set(['2026-02', '2026-03', '2027-02']);
const SHADE = (n: number) => (n >= 150 ? '#16181A' : n >= 100 ? '#3F4A63' : n >= 60 ? '#7C8BB0' : '#C9D2E8');

export function SalesAnalytics() {
  const [period, setPeriod] = useState<Period>('12m');
  const { data: d } = useAnalytics<SalesAnalyticsDto>('sales', { period });
  const cell = (a: string, x: string) => d?.abcXyz.find((c) => c.abc === a && c.xyz === x)?.count ?? 0;
  return (
    <AnalyticsPage title="Penjualan" description="Grosir + toko dalam satu bentuk ·" meta={d} period={period} onPeriod={setPeriod} csv={{ name: 'analitik-penjualan-bulanan', rows: d?.monthly ?? [] }}>
      <Kpis
        items={[
          { label: 'Omzet', value: rp(d?.kpis.revenue ?? 0), hint: `grosir ${pct(d?.kpis.wholesaleShare)}` },
          { label: 'Margin kotor', value: pct(d?.kpis.marginPct), hint: rp(d?.kpis.margin ?? 0) },
          { label: 'Dokumen', value: (d?.kpis.documents ?? 0).toLocaleString('id-ID'), hint: `struk ${(d?.kpis.storeReceipts ?? 0).toLocaleString('id-ID')}` },
          { label: 'Keranjang rata-rata toko', value: rp(d?.kpis.avgBasket ?? 0) },
        ]}
      />
      <Card title="Omzet per bulan" subtitle="Grosir vs toko · pita kuning = Ramadan & menjelang Lebaran">
        <Legend items={[['Grosir (faktur)', '#16181A'], ['Toko (struk)', '#2F5BD3'], ['Ramadan', '#F7F9D3']]} />
        <Columns
          label={`Omzet bulanan grosir dan toko, ${d?.monthly.length ?? 0} bulan`}
          data={(d?.monthly ?? []).map((m) => ({ key: m.month, label: monthLabel(m.month), values: [m.grosir, m.toko] }))}
          series={[
            { name: 'Grosir', color: '#16181A' },
            { name: 'Toko', color: '#2F5BD3' },
          ]}
          highlight={(k) => RAMADAN.has(k)}
        />
      </Card>
      <div className={grid2}>
        <Card title="Produk teratas" subtitle="Menurut omzet">
          <Table
            cols={['Produk', 'Qty', 'Omzet', 'Margin', 'Kelas']}
            align={['left', 'right', 'right', 'right', 'left']}
            rows={(d?.topProducts ?? []).map((p) => [p.name, p.qty.toLocaleString('id-ID'), rp(p.revenue), pct(p.marginPct), p.abc ? <Chip key="c" tone={p.abc === 'A' ? 'lime' : p.xyz === 'Z' ? 'amber' : 'neutral'}>{`${p.abc}${p.xyz ?? ''}`}</Chip> : '–'])}
          />
        </Card>
        <Card title="Kelas ABC / XYZ" subtitle="Nilai omzet × kestabilan permintaan">
          <div className="grid grid-cols-[24px_repeat(3,minmax(0,1fr))] gap-2">
            <span />
            <span className="text-xs text-muted">X · stabil</span>
            <span className="text-xs text-muted">Y · musiman</span>
            <span className="text-xs text-muted">Z · tak menentu</span>
            {['A', 'B', 'C'].flatMap((a) => [
              <span key={a} className="self-center text-[13px] font-medium">
                {a}
              </span>,
              ...['X', 'Y', 'Z'].map((x) => {
                const n = cell(a, x);
                return (
                  <div key={a + x} className="flex flex-col gap-0.5 rounded-[14px] p-3" style={{ background: SHADE(n), color: n >= 100 ? '#FFFFFF' : '#16181A' }}>
                    <span className="tabular text-[22px] font-light">{n}</span>
                    <span className="text-[11px]">SKU</span>
                  </div>
                );
              }),
            ])}
          </div>
          <p className="text-xs text-muted">A = 80% omzet · B = 15% · C = 5%. Kelas dipakai untuk prioritas opname dan stok pengaman usulan min/max.</p>
        </Card>
      </div>
      <div className={grid2}>
        <Card title="Margin kotor per kategori" subtitle="Margin % · omzet">
          <HBars rows={(d?.marginByCategory ?? []).map((c) => ({ label: c.category, value: c.marginPct ?? 0, note: rp(c.revenue) }))} format={(n) => pct(n)} max={Math.max(30, ...(d?.marginByCategory ?? []).map((c) => c.marginPct ?? 0))} />
        </Card>
        <Card title="Pelanggan grosir teratas">
          <Table cols={['Pelanggan', 'Omzet', 'Faktur']} align={['left', 'right', 'right']} rows={(d?.topCustomers ?? []).map((c) => [c.name, rp(c.revenue), c.invoices])} />
        </Card>
      </div>
    </AnalyticsPage>
  );
}
