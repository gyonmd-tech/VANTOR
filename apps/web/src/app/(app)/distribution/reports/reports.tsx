'use client';

import type { DeliveryPerformanceRow, FleetUtilizationRow, TripExpenseReportRow } from '@vantor/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui';
import { DateRangeInput, todayJakarta } from '@/components/date-picker';
import { DataTable, PageHeader, StatCard, Tabs } from '@/components/kit';
import { useExpenseReport, useFleetReport, usePerformance } from '@/features/distribution/api';
import { day } from '@/features/distribution/ui';
import { formatNumber, formatRupiah } from '@/lib/format';

type Tab = 'performance' | 'fleet' | 'expenses';
const firstOfMonth = (iso: string) => `${iso.slice(0, 8)}01`;
const perfColumns = (first: string) => [
  { key: 'l', header: first, render: (r: DeliveryPerformanceRow) => r.label },
  { key: 'f', header: 'Penuh', className: 'text-right', render: (r: DeliveryPerformanceRow) => <span className="tabular">{r.full}</span> },
  { key: 'p', header: 'Sebagian', className: 'text-right', render: (r: DeliveryPerformanceRow) => <span className="tabular">{r.partial}</span> },
  { key: 'x', header: 'Gagal', className: 'text-right', render: (r: DeliveryPerformanceRow) => <span className="tabular">{r.failed}</span> },
  { key: 't', header: 'Total drop', className: 'text-right', render: (r: DeliveryPerformanceRow) => <span className="tabular">{r.total}</span> },
  { key: 'o', header: 'Penuh %', className: 'text-right', render: (r: DeliveryPerformanceRow) => <span className="tabular">{r.onTimePct}%</span> },
];

/** Reports (spec m6 D11): delivery performance, fleet utilisation, cost per trip. */
export function Reports() {
  const today = todayJakarta();
  const [tab, setTab] = useState<Tab>('performance');
  const [range, setRange] = useState({ from: firstOfMonth(today), to: today });
  const q = { from: range.from || firstOfMonth(today), to: range.to || today };
  const perf = usePerformance(q);
  const fleet = useFleetReport(q);
  const exp = useExpenseReport(q);
  const error = perf.error ?? fleet.error ?? exp.error;
  const t = perf.data?.totals;
  return (
    <>
      <PageHeader title="Laporan distribusi" description="Ketepatan kirim per pelanggan & sopir, utilisasi armada, dan biaya per trip. Hanya trip yang sudah berangkat." />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'performance', label: 'Ketepatan kirim' }, { key: 'fleet', label: 'Utilisasi armada' }, { key: 'expenses', label: 'Biaya per trip' }]} />
        <DateRangeInput value={range} onChange={(r) => setRange({ from: r.from ?? '', to: r.to ?? '' })} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      {tab === 'performance' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <StatCard label="Drop pelanggan" value={formatNumber(t?.total ?? 0)} />
            <StatCard label="Diterima penuh" value={formatNumber(t?.full ?? 0)} hint={t?.total ? `${Math.round((t.full / t.total) * 100)}%` : undefined} />
            <StatCard label="Sebagian" value={formatNumber(t?.partial ?? 0)} tone={t?.partial ? 'warning' : undefined} />
            <StatCard label="Gagal / ditolak" value={formatNumber(t?.failed ?? 0)} tone={t?.failed ? 'danger' : undefined} />
          </div>
          <h2 className="px-1 text-lg font-medium">Per sopir</h2>
          <DataTable<DeliveryPerformanceRow> rows={perf.data?.byDriver} loading={perf.isLoading} rowKey={(r) => r.key} empty="Belum ada drop pada rentang ini." columns={perfColumns('Sopir')} />
          <h2 className="px-1 text-lg font-medium">Per pelanggan</h2>
          <DataTable<DeliveryPerformanceRow> rows={perf.data?.byCustomer} loading={perf.isLoading} rowKey={(r) => r.key} empty="Belum ada drop pada rentang ini." columns={perfColumns('Pelanggan')} />
        </>
      ) : null}
      {tab === 'fleet' ? (
        <DataTable<FleetUtilizationRow>
          rows={fleet.data}
          loading={fleet.isLoading}
          rowKey={(r) => r.vehicle.id}
          empty="Belum ada trip pada rentang ini."
          columns={[
            { key: 'v', header: 'Armada', render: (r) => <span className="font-medium">{r.vehicle.plateNo}<span className="block font-mono text-xs font-normal text-muted">{r.vehicle.code}</span></span> },
            { key: 't', header: 'Trip', className: 'text-right', render: (r) => <span className="tabular">{r.trips}</span> },
            { key: 'k', header: 'Km', className: 'text-right', render: (r) => <span className="tabular">{formatNumber(r.km)}</span> },
            { key: 'l', header: 'Rata-rata muatan', className: 'text-right', render: (r) => <span className={`tabular ${r.avgLoadPct > 100 ? 'text-warning' : ''}`}>{r.avgLoadPct}%</span> },
            { key: 'e', header: 'Biaya sah', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.expense)}</span> },
          ]}
        />
      ) : null}
      {tab === 'expenses' ? (
        <DataTable<TripExpenseReportRow>
          rows={exp.data}
          loading={exp.isLoading}
          rowKey={(r) => r.trip.id}
          empty="Belum ada trip pada rentang ini."
          columns={[
            { key: 'n', header: 'Trip', render: (r) => <Link href={`/distribution/trips?id=${r.trip.id}`} className="font-mono text-xs font-medium text-primary hover:underline">{r.trip.docNo}</Link> },
            { key: 'd', header: 'Tanggal', render: (r) => day(r.tripDate) },
            { key: 'v', header: 'Armada & sopir', render: (r) => <span>{r.vehicle}<span className="block text-xs text-muted">{r.driver}</span></span> },
            { key: 'b', header: 'BBM', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.bbm)}</span> },
            { key: 't', header: 'Tol & parkir', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.toll)}</span> },
            { key: 'o', header: 'Lainnya', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.other)}</span> },
            { key: 's', header: 'Total', className: 'text-right', render: (r) => <span className="tabular font-medium">{formatRupiah(r.total)}</span> },
            { key: 'x', header: 'Selisih setoran', className: 'text-right', render: (r) => (r.difference === null ? <span className="text-muted">belum ditutup</span> : <span className={`tabular ${Number(r.difference) < 0 ? 'text-danger' : ''}`}>{formatRupiah(r.difference)}</span>) },
          ]}
        />
      ) : null}
    </>
  );
}
