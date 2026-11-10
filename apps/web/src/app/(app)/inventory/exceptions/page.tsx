'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { NearExpiryDto, StockExceptionDto } from '@vantor/contracts';
import { Alert, Badge } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, PageHeader, StatCard, Tabs } from '@/components/kit';
import { useExceptions, useNearExpiry } from '@/features/inventory/api';
import { WarehouseSelect } from '@/features/inventory/ui';
import { formatDate, formatQty } from '@/lib/format';

const ed = (iso: string | null) => (iso ? formatDate(`${iso}T00:00:00+07:00`) : '—');
const productCell = (p: { id: string; code: string; name: string }, warehouseId: string) => (
  <Link href={`/inventory/stock-card?productId=${p.id}&warehouseId=${warehouseId}`} className="hover:underline">
    <span className="font-mono text-xs text-muted">{p.code}</span> {p.name}
  </Link>
);

/** Exceptions (negative store stock, expired batches on hand) and near-expiry batches (spec C8). */
export default function ExceptionsPage() {
  const [tab, setTab] = useState<'exceptions' | 'expiry'>('exceptions');
  const [warehouseId, setWarehouseId] = useState('');
  const [days, setDays] = useState(90);
  const exc = useExceptions(warehouseId);
  const near = useNearExpiry({ days, warehouseId: warehouseId || undefined });
  const negative = exc.data?.filter((e) => e.kind === 'NEGATIVE').length ?? 0;
  const expired = exc.data?.filter((e) => e.kind === 'EXPIRED').length ?? 0;

  return (
    <>
      <PageHeader title="Pengecualian & kedaluwarsa" description="Stok toko yang minus (penerimaan belum diinput), batch lewat ED yang masih ada, dan batch yang segera kedaluwarsa." />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Stok minus (toko)" value={negative} tone={negative ? 'danger' : undefined} hint="Selesaikan dengan transfer/penerimaan atau opname" />
        <StatCard label="Batch lewat ED" value={expired} tone={expired ? 'danger' : undefined} hint="Pindahkan ke karantina lalu sesuaikan" />
        <StatCard label={`ED ≤ ${days} hari`} value={near.data?.length ?? '…'} tone={near.data?.length ? 'warning' : undefined} />
      </div>
      <Tabs<'exceptions' | 'expiry'>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'exceptions', label: 'Pengecualian', count: exc.data?.length },
          { key: 'expiry', label: 'Mendekati kedaluwarsa', count: near.data?.length },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <WarehouseSelect value={warehouseId} onChange={setWarehouseId} />
        {tab === 'expiry' ? (
          <Dropdown
            label="Rentang hari"
            variant="filter"
            prefix="ED dalam"
            value={String(days)}
            onChange={(v) => setDays(Number(v))}
            options={[30, 60, 90, 180, 365].map((d) => ({ value: String(d), label: `${d} hari` }))}
          />
        ) : null}
      </div>
      {exc.error ? <Alert>{exc.error.message}</Alert> : null}
      {tab === 'exceptions' ? (
        <DataTable<StockExceptionDto>
          rows={exc.data}
          loading={exc.isLoading}
          rowKey={(r) => `${r.kind}|${r.product.id}|${r.location.id}|${r.batch?.batchNo ?? ''}`}
          empty="Tidak ada pengecualian. 👍"
          columns={[
            { key: 'kind', header: 'Masalah', render: (r) => (r.kind === 'NEGATIVE' ? <Badge tone="warning">Stok minus</Badge> : <Badge tone="warning">Lewat ED</Badge>) },
            { key: 'product', header: 'Produk', render: (r) => productCell(r.product, r.warehouse.id) },
            { key: 'where', header: 'Gudang / rak', render: (r) => <span className="font-mono text-xs">{r.warehouse.code} · {r.location.code}</span> },
            { key: 'batch', header: 'Batch / ED', render: (r) => (r.batch ? `${r.batch.batchNo} · ${ed(r.batch.expiryDate)}` : '—') },
            { key: 'qty', header: 'Qty', className: 'tabular text-right', render: (r) => <span className="font-semibold text-danger">{formatQty(r.qtyOnHand)}</span> },
          ]}
        />
      ) : (
        <DataTable<NearExpiryDto>
          rows={near.data}
          loading={near.isLoading}
          rowKey={(r) => `${r.product.id}|${r.location.id}|${r.batch.batchNo}`}
          empty="Tidak ada batch yang segera kedaluwarsa."
          columns={[
            { key: 'ed', header: 'ED', render: (r) => <span className="whitespace-nowrap">{ed(r.batch.expiryDate)}</span> },
            { key: 'left', header: 'Sisa', className: 'tabular text-right', render: (r) => <span className={r.daysLeft <= 30 ? 'font-semibold text-danger' : ''}>{r.daysLeft} hari</span> },
            { key: 'product', header: 'Produk', render: (r) => productCell(r.product, r.warehouse.id) },
            { key: 'where', header: 'Gudang / rak', render: (r) => <span className="font-mono text-xs">{r.warehouse.code} · {r.location.code}</span> },
            { key: 'batch', header: 'Batch', render: (r) => r.batch.batchNo },
            { key: 'qty', header: 'Qty', className: 'tabular text-right', render: (r) => `${formatQty(r.qtyOnHand)} ${r.product.baseUom}` },
          ]}
        />
      )}
    </>
  );
}
