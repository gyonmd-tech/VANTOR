'use client';

import { useState } from 'react';
import type { StoreAnalyticsDto } from '@vantor/contracts';
import { AnalyticsPage, Card, Chip, grid2, HBars, Kpis, Legend, pct, rp, Table, useAnalytics, type Period } from '@/features/analytics/ui';

const PAL = ['#EEF1F9', '#C9D2E8', '#7C8BB0', '#3F4A63', '#0F141B'];
const DAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const HOURS = Array.from({ length: 15 }, (_, i) => i + 7);
const METHODS: Record<string, string> = { CASH: 'Tunai', QRIS: 'QRIS', DEBIT: 'Kartu debit', CREDIT_CARD: 'Kartu kredit', EWALLET: 'E-wallet', TRANSFER: 'Transfer', VOUCHER: 'Voucher' };

export function StoreAnalytics() {
  const [period, setPeriod] = useState<Period>('12m');
  const { data: d } = useAnalytics<StoreAnalyticsDto>('store', { period });
  const max = Math.max(1, ...(d?.heat ?? []).map((h) => h.perDay));
  const at = (dow: number, hour: number) => d?.heat.find((h) => h.dow === dow && h.hour === hour)?.perDay ?? 0;
  return (
    <AnalyticsPage title="Toko & kasir" description="Struk, keranjang, kontrol kasir ·" meta={d} period={period} onPeriod={setPeriod} csv={{ name: 'analitik-kasir', rows: d?.cashiers ?? [] }}>
      <Kpis
        items={[
          { label: 'Omzet toko', value: rp(d?.kpis.revenue ?? 0), hint: `${(d?.kpis.receipts ?? 0).toLocaleString('id-ID')} struk` },
          { label: 'Keranjang rata-rata', value: rp(d?.kpis.avgBasket ?? 0) },
          { label: 'Jam tersibuk', value: d?.kpis.busiestHour === null || d?.kpis.busiestHour === undefined ? '–' : `${d.kpis.busiestHour}.00` },
          { label: 'Kasir anomali', value: String(d?.kpis.anomalies ?? 0), hint: 'skor z ≥ 2', tone: 'lime' },
        ]}
      />
      <Card title="Struk per jam × hari" subtitle="Rata-rata per hari · semua toko">
        <div role="img" aria-label="Rata-rata struk per jam dan hari" className="grid gap-1 overflow-x-auto" style={{ gridTemplateColumns: `34px repeat(${HOURS.length}, minmax(18px, 1fr))` }}>
          <span />
          {HOURS.map((h) => (
            <span key={h} className="text-center text-[11px] text-muted">
              {h}
            </span>
          ))}
          {DAYS.flatMap((day, i) => [
            <span key={day} className="self-center text-xs text-muted">
              {day}
            </span>,
            ...HOURS.map((h) => {
              const v = at(i + 1, h);
              return <span key={`${day}${h}`} title={`${day} ${h}.00 · ${v} struk/hari`} className="h-[26px] rounded-md" style={{ background: PAL[Math.min(4, Math.floor((v / max) * 4.999))] }} />;
            }),
          ])}
        </div>
        <Legend items={[['Sepi', PAL[0]!], ['', PAL[1]!], ['', PAL[2]!], ['', PAL[3]!], ['Ramai', PAL[4]!]]} />
      </Card>
      <Card title="Kasir" subtitle="Melengkapi Toko › Laporan toko › Kontrol kasir">
        <Table
          cols={['Kasir', 'Toko', 'Struk', 'Selisih laci', 'Void', 'Anomali']}
          align={['left', 'left', 'right', 'right', 'right', 'left']}
          rows={(d?.cashiers ?? []).map((c) => {
            const z = Math.max(c.zVoids ?? 0, c.zVariance ?? 0);
            return [c.name, c.branch, c.receipts.toLocaleString('id-ID'), <span key="v" className={c.variance < -50000 ? 'text-danger' : ''}>{rp(c.variance)}</span>, c.voids, z >= 2 ? <Chip key="z" tone="red">{`z = ${z.toFixed(1)} · ${(c.zVoids ?? 0) >= (c.zVariance ?? 0) ? 'void' : 'selisih'}`}</Chip> : <Chip key="z" tone="green">Normal</Chip>];
          })}
        />
      </Card>
      <div className={grid2}>
        <Card title="Omzet per toko">
          <HBars rows={(d?.byStore ?? []).map((s) => ({ label: s.branch, value: s.revenue }))} format={rp} color="#2F5BD3" />
        </Card>
        <Card title="Metode bayar" subtitle="Bagian dari nilai pembayaran">
          <HBars rows={(d?.paymentMix ?? []).map((m) => ({ label: METHODS[m.method] ?? m.method, value: m.share }))} format={(n) => pct(n)} max={100} />
        </Card>
      </div>
    </AnalyticsPage>
  );
}
