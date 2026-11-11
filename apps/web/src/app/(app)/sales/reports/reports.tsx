'use client';

import type { SalesReportRowDto } from '@vantor/contracts';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { DataTable, PageHeader, Tabs } from '@/components/kit';
import { Amount, downloadCsv } from '@/features/accounting/ui';
import { useSalesReport } from '@/features/sales/api';
import { formatQty } from '@/lib/format';

type G = 'customer' | 'salesman' | 'product';

/** Net sales (invoices − returns), cost and margin per customer / salesman / product. */
export function SalesReports() {
  const today = todayJakarta();
  const [groupBy, setGroupBy] = useState<G>('customer');
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const { data, isLoading, error } = useSalesReport({ from, to, groupBy });
  const total = (k: keyof SalesReportRowDto) => (data ?? []).reduce((s, r) => s + Number(r[k] ?? 0), 0).toFixed(2);
  return (
    <>
      <PageHeader title="Laporan penjualan" description="Penjualan bersih (faktur − retur), harga pokok, dan margin." actions={data ? <Button variant="secondary" onClick={() => downloadCsv(`penjualan-${groupBy}-${from}-${to}.csv`, [['Kode', 'Nama', 'Faktur', 'Penjualan', 'Retur', 'Bersih', 'HPP', 'Margin'], ...data.map((r) => [r.code, r.name, r.invoices, r.subtotal, r.returns, r.net, r.cost, r.margin])])}>Ekspor CSV</Button> : null} />
      <div className="flex flex-wrap items-end gap-2">
        <Tabs<G> value={groupBy} onChange={setGroupBy} tabs={[{ key: 'customer', label: 'Per pelanggan' }, { key: 'salesman', label: 'Per salesman' }, { key: 'product', label: 'Per produk' }]} />
        <DateInput label="Dari" variant="filter" value={from} onChange={setFrom} />
        <DateInput label="Sampai" variant="filter" value={to} onChange={setTo} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<SalesReportRowDto>
        rows={data}
        loading={isLoading}
        rowKey={(r) => r.key}
        empty="Belum ada penjualan di periode ini."
        columns={[
          { key: 'n', header: groupBy === 'salesman' ? 'Salesman' : groupBy === 'product' ? 'Produk' : 'Pelanggan', render: (r) => <span>{r.code ? <span className="font-mono text-xs text-muted">{r.code} </span> : null}{r.name}</span> },
          { key: 'i', header: 'Faktur', className: 'text-right tabular', render: (r) => r.invoices },
          ...(groupBy === 'product' ? [{ key: 'q', header: 'Qty (satuan dasar)', className: 'text-right tabular', render: (r: SalesReportRowDto) => formatQty(r.qty) }] : []),
          { key: 's', header: 'Penjualan', className: 'text-right', render: (r) => <Amount value={r.subtotal} /> },
          { key: 'r', header: 'Retur', className: 'text-right', render: (r) => <Amount value={r.returns} blankZero /> },
          { key: 'b', header: 'Bersih', className: 'text-right', render: (r) => <Amount value={r.net} strong /> },
          { key: 'm', header: 'Margin', className: 'text-right', render: (r) => <span><Amount value={r.margin} />{Number(r.net) ? <span className="block text-xs text-muted">{((Number(r.margin) / Number(r.net)) * 100).toFixed(1)}%</span> : null}</span> },
        ]}
      />
      {data?.length ? (
        <p className="px-1 text-sm">
          Total bersih <strong><Amount value={total('net')} /></strong> · margin <strong><Amount value={total('margin')} /></strong>
        </p>
      ) : null}
    </>
  );
}
