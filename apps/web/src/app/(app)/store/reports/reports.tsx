'use client';

import { CONTROL_FLAGS, OVERRIDE_KINDS, PAYMENT_METHODS, VOID_KINDS, type ControlRowDto } from '@vantor/contracts';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Badge, Button, Input } from '@/components/ui';
import { Checkbox, DataTable, Modal, PageHeader, StatCard, Tabs } from '@/components/kit';
import { todayJakarta } from '@/components/date-picker';
import { useControl, useControlDetail, useOverrides, usePosReport } from '@/features/pos/api';
import { StoreFilter, useStores } from '@/features/pos/store-ui';
import { formatDateTime, formatQty, formatRupiah } from '@/lib/format';

type Tab = 'sales' | 'control' | 'cashiers';

/** Store sales by hour, cashier, method & top products; control: store-head approvals (spec m7 P8). */
export function StoreReports() {
  const stores = useStores();
  const [branchId, setBranchId] = useState('');
  const [from, setFrom] = useState(() => `${todayJakarta().slice(0, 8)}01`);
  const [to, setTo] = useState(todayJakarta);
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (params.get('tab') === 'cashiers' ? 'cashiers' : 'sales'));
  const [flaggedOnly, setFlaggedOnly] = useState(() => params.get('flagged') === '1');
  const [open, setOpen] = useState<ControlRowDto | null>(null);
  const ctl = useControl({ branchId: branchId || undefined, from, to, flaggedOnly });
  const r = usePosReport({ branchId: branchId || undefined, from, to });
  const ov = useOverrides({ branchId: branchId || undefined, from, to });
  const maxHour = Math.max(1, ...(r.data?.byHour.map((h) => Number(h.total)) ?? [1]));
  return (
    <>
      <PageHeader title="Laporan toko" description="Penjualan kasir per jam, kasir, metode bayar, dan produk; serta jejak persetujuan PIN Kepala Toko." />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'sales', label: 'Penjualan' }, { key: 'control', label: 'Kontrol (PIN)', count: ov.data?.length }, { key: 'cashiers', label: 'Kontrol kasir', count: ctl.data?.filter((x) => x.flags.length).length }]} />
        <StoreFilter value={branchId} onChange={setBranchId} stores={stores.data} />
        <Input aria-label="Dari tanggal" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input aria-label="Sampai tanggal" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {tab === 'cashiers' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">Per kasir per hari: void, retur tanpa struk, diskon manual, berat manual, dan selisih laci. Baris bertanda perlu dicek, bukan bukti kecurangan.</p>
            <Checkbox id="ctl-flagged" label="Hanya yang ditandai" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
          </div>
          <DataTable
            rows={ctl.data}
            loading={ctl.isLoading}
            rowKey={(x) => `${x.date}-${x.branch.id}-${x.cashier.id}`}
            empty="Tidak ada aktivitas kasir di rentang ini."
            columns={[
              { key: 'd', header: 'Tanggal', render: (x) => x.date },
              { key: 'c', header: 'Kasir', render: (x) => `${x.cashier.fullName} · ${x.branch.code}` },
              { key: 's', header: 'Penjualan', className: 'text-right', render: (x) => <span className="tabular">{x.sales} · {formatRupiah(x.salesTotal)}</span> },
              { key: 'v', header: 'Void', className: 'text-right', render: (x) => <span className="tabular">{x.voids} · {formatRupiah(x.voidAmount)}</span> },
              { key: 'n', header: 'Retur tanpa struk', className: 'text-right', render: (x) => <span className="tabular">{x.noReceiptReturns} · {formatRupiah(x.noReceiptAmount)}</span> },
              { key: 'm', header: 'Diskon manual', className: 'text-right', render: (x) => <span className="tabular">{x.manualDiscounts} · {formatQty(x.discountPct)}%</span> },
              { key: 'w', header: 'Berat manual', className: 'text-right', render: (x) => x.manualWeights },
              { key: 'x', header: 'Selisih laci', className: 'text-right', render: (x) => <span className={`tabular ${Number(x.variance) !== 0 ? 'text-warning' : ''}`}>{formatRupiah(x.variance)}</span> },
              {
                key: 'f',
                header: 'Tanda',
                render: (x) => (
                  <span className="flex flex-wrap gap-1">
                    {x.flags.map((f) => (
                      <Badge key={f} tone="warning">
                        {CONTROL_FLAGS[f]}
                      </Badge>
                    ))}
                  </span>
                ),
              },
              {
                key: 'o',
                header: '',
                render: (x) => (
                  <Button size="sm" variant="ghost" onClick={() => setOpen(x)}>
                    Rincian
                  </Button>
                ),
              },
            ]}
          />
          <ControlDetail row={open} onClose={() => setOpen(null)} />
        </>
      ) : tab === 'sales' ? (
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

function ControlDetail({ row, onClose }: { row: ControlRowDto | null; onClose: () => void }) {
  const d = useControlDetail(row ? { branchId: row.branch.id, cashierId: row.cashier.id, date: row.date } : null);
  return (
    <Modal open={!!row} onClose={onClose} title={row ? `${row.cashier.fullName} · ${row.date}` : ''} wide>
      <div className="space-y-4">
        <section>
          <h3 className="mb-2 text-sm font-medium">Void</h3>
          <DataTable
            rows={d.data?.voids}
            loading={d.isLoading}
            rowKey={(x) => x.id}
            empty="Tidak ada void."
            columns={[
              { key: 't', header: 'Waktu', render: (x) => formatDateTime(x.occurredAt) },
              { key: 'k', header: 'Jenis', render: (x) => VOID_KINDS[x.kind] },
              { key: 'p', header: 'Barang', render: (x) => (x.product ? `${x.product} · ${formatQty(x.qty)}` : `${x.lines} baris`) },
              { key: 'a', header: 'Nilai', className: 'text-right', render: (x) => <span className="tabular">{formatRupiah(x.amount)}</span> },
              { key: 'r', header: 'Terminal', render: (x) => `${x.terminal}${x.offline ? ' · offline' : ''}` },
            ]}
          />
        </section>
        <section>
          <h3 className="mb-2 text-sm font-medium">Retur tanpa struk</h3>
          <DataTable
            rows={d.data?.noReceiptReturns}
            loading={d.isLoading}
            rowKey={(x) => x.id}
            empty="Tidak ada retur tanpa struk."
            columns={[
              { key: 't', header: 'Waktu', render: (x) => formatDateTime(x.createdAt) },
              { key: 'n', header: 'Nomor', render: (x) => <span className="font-mono">{x.docNo}</span> },
              { key: 'a', header: 'Nilai', className: 'text-right', render: (x) => <span className="tabular">{formatRupiah(x.total)}</span> },
              { key: 'r', header: 'Alasan', render: (x) => x.reason },
              { key: 'p', header: 'Disetujui', render: (x) => x.approver ?? '–' },
            ]}
          />
        </section>
      </div>
    </Modal>
  );
}
