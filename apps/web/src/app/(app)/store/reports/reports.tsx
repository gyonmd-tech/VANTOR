'use client';

import { OVERRIDE_KINDS, PAYMENT_METHODS } from '@vantor/contracts';
import { useState } from 'react';
import { Input } from '@/components/ui';
import { DataTable, PageHeader, StatCard, Tabs } from '@/components/kit';
import { todayJakarta } from '@/components/date-picker';
import { useOverrides, usePosReport } from '@/features/pos/api';
import { StoreFilter, useStores } from '@/features/pos/store-ui';
import { formatDateTime, formatQty, formatRupiah } from '@/lib/format';

type Tab = 'sales' | 'control';

/** Store sales by hour, cashier, method & top products; control: store-head approvals (spec m7 P8). */
export function StoreReports() {
  const stores = useStores();
  const [branchId, setBranchId] = useState('');
  const [from, setFrom] = useState(() => `${todayJakarta().slice(0, 8)}01`);
  const [to, setTo] = useState(todayJakarta);
  const [tab, setTab] = useState<Tab>('sales');
  const r = usePosReport({ branchId: branchId || undefined, from, to });
  const ov = useOverrides({ branchId: branchId || undefined, from, to });
  const maxHour = Math.max(1, ...(r.data?.byHour.map((h) => Number(h.total)) ?? [1]));
  return (
    <>
      <PageHeader title="Laporan toko" description="Penjualan kasir per jam, kasir, metode bayar, dan produk; serta jejak persetujuan PIN Kepala Toko." />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'sales', label: 'Penjualan' }, { key: 'control', label: 'Kontrol (PIN)', count: ov.data?.length }]} />
        <StoreFilter value={branchId} onChange={setBranchId} stores={stores.data} />
        <Input aria-label="Dari tanggal" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input aria-label="Sampai tanggal" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {tab === 'sales' ? (
        r.data ? (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Penjualan bersih" value={formatRupiah(r.data.totals.net)} hint={`retur ${formatRupiah(r.data.totals.returns)}`} tone="accent" />
              <StatCard label="Transaksi" value={String(r.data.totals.sales)} hint={`rata-rata ${formatRupiah(r.data.totals.avgBasket)}`} />
              <StatCard label="Hemat pelanggan" value={formatRupiah(r.data.totals.discount)} hint="promo + diskon" />
              <StatCard label="Bon" value={formatRupiah(r.data.totals.credit)} hint="ke piutang pelanggan" />
            </div>
            <section className="rounded-panel bg-surface p-5">
              <h2 className="mb-3 text-[17px] font-medium">Per jam</h2>
              <div className="flex h-40 items-end gap-1" role="img" aria-label="Penjualan per jam">
                {Array.from({ length: 24 }, (_, h) => {
                  const x = r.data!.byHour.find((y) => y.hour === h);
                  const v = Number(x?.total ?? 0);
                  return (
                    <div key={h} className="flex flex-1 flex-col items-center gap-1" title={`${h}:00 · ${x?.sales ?? 0} struk · ${formatRupiah(String(v))}`}>
                      <div className="w-full rounded-t bg-primary" style={{ height: `${(v / maxHour) * 120}px`, opacity: v ? 1 : 0.15 }} />
                      <span className="text-[10px] text-muted">{h % 3 === 0 ? h : ''}</span>
                    </div>
                  );
                })}
              </div>
            </section>
            <div className="grid gap-4 lg:grid-cols-2">
              <DataTable
                rows={r.data.byCashier}
                rowKey={(x) => x.cashier}
                empty="–"
                columns={[
                  { key: 'c', header: 'Kasir', render: (x) => x.cashier },
                  { key: 's', header: 'Struk', className: 'text-right', render: (x) => x.sales },
                  { key: 't', header: 'Penjualan', className: 'text-right', render: (x) => <span className="tabular">{formatRupiah(x.total)}</span> },
                  { key: 'r', header: 'Retur', className: 'text-right', render: (x) => <span className="tabular">{formatRupiah(x.returns)}</span> },
                  { key: 'o', header: 'PIN', className: 'text-right', render: (x) => x.overrides },
                  { key: 'v', header: 'Selisih laci', className: 'text-right', render: (x) => <span className={`tabular ${Number(x.variance) !== 0 ? 'text-warning' : ''}`}>{formatRupiah(x.variance)}</span> },
                ]}
              />
              <DataTable
                rows={r.data.byMethod}
                rowKey={(x) => `${x.method}-${x.provider}`}
                empty="–"
                columns={[
                  { key: 'm', header: 'Metode', render: (x) => `${PAYMENT_METHODS[x.method]}${x.provider ? ` · ${x.provider}` : ''}` },
                  { key: 'a', header: 'Jumlah', className: 'text-right', render: (x) => <span className="tabular">{formatRupiah(x.amount)}</span> },
                ]}
              />
            </div>
            <DataTable
              rows={r.data.topProducts}
              rowKey={(x) => x.code}
              empty="–"
              columns={[
                { key: 'c', header: 'Produk terlaris', render: (x) => `${x.code} · ${x.name}` },
                { key: 'q', header: 'Qty', className: 'text-right', render: (x) => formatQty(x.qty) },
                { key: 'a', header: 'Penjualan', className: 'text-right', render: (x) => <span className="tabular">{formatRupiah(x.amount)}</span> },
              ]}
            />
          </>
        ) : (
          <p className="text-sm text-muted">Memuat…</p>
        )
      ) : (
        <DataTable
          rows={ov.data}
          loading={ov.isLoading}
          rowKey={(x) => x.id}
          empty="Tidak ada persetujuan PIN di rentang ini."
          columns={[
            { key: 't', header: 'Waktu', render: (x) => formatDateTime(x.createdAt) },
            { key: 'k', header: 'Jenis', render: (x) => OVERRIDE_KINDS[x.kind] },
            { key: 'v', header: 'Nilai', render: (x) => x.value ?? '–' },
            { key: 'c', header: 'Kasir', render: (x) => `${x.cashier} · ${x.terminal}` },
            { key: 'a', header: 'Disetujui', render: (x) => x.approver },
            { key: 'u', header: 'Dipakai', render: (x) => (x.used ? 'Ya' : 'Tidak') },
          ]}
        />
      )}
    </>
  );
}
