'use client';

import { P, type SoSummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, PageHeader, Pager } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useOrders } from '@/features/sales/api';
import { CustomerSelect, SalesStatus, day, statusOptions } from '@/features/sales/ui';
import { formatRupiah } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

/** Sales orders (spec m5 C2). */
export function Orders() {
  const [status, setStatus] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [page, setPage] = useState(1);
  const canManage = useCan(P.salesOrder.manage);
  const { data, isLoading, error } = useOrders({ status: status || undefined, customerId: customerId || undefined, page });
  return (
    <>
      <PageHeader
        title="Sales order"
        description="Harga otomatis dari daftar harga pelanggan, promo diterapkan sendiri. Lewat limit, ada tunggakan, atau diskon di atas wewenang → approval Manajer Penjualan; selain itu langsung terkonfirmasi dan stok dipesan."
        actions={
          canManage ? (
            <Link href="/sales/orders/new" className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90">
              + Sales order
            </Link>
          ) : null
        }
      />
      <ListStrip page="so" />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('order')} />
        <CustomerSelect variant="filter" allowAll value={customerId} onChange={(v) => { setCustomerId(v); setPage(1); }} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<SoSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada sales order."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <Link href={`/sales/orders/${r.id}`} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</Link> },
          { key: 'd', header: 'Tanggal', render: (r) => <span className="whitespace-nowrap">{day(r.orderDate)}</span> },
          { key: 'c', header: 'Pelanggan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.customer.code}</span> {r.customer.name}<span className="block text-xs text-muted">{r.salesman?.name ?? '—'} · {r.warehouse.code}</span></span> },
          { key: 't', header: 'Total', className: 'text-right tabular', render: (r) => formatRupiah(r.total) },
          { key: 'p', header: 'Terkirim', className: 'text-right tabular', render: (r) => `${r.shippedPct}%` },
          { key: 's', header: 'Status', render: (r) => <SalesStatus kind="order" status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </>
  );
}
