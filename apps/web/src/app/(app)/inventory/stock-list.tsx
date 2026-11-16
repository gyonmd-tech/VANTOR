'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { StockRowDto } from '@vantor/contracts';
import { Alert, Badge } from '@/components/ui';
import { DataTable, PageHeader, Pager, Tabs, SearchInput } from '@/components/kit';
import { useStock } from '@/features/inventory/api';
import { WarehouseSelect } from '@/features/inventory/ui';
import { formatDate, formatQty, formatRupiah } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

/** Stock per warehouse (total per product) or per rack & batch (spec C8). */
export function StockList() {
  const [warehouseId, setWarehouseId] = useState('');
  const [groupBy, setGroupBy] = useState<'product' | 'location'>('product');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data, isLoading, error, isFetching } = useStock({ warehouseId: warehouseId || undefined, q: q || undefined, groupBy, page });
  const showCost = data?.data.some((r) => r.value !== undefined) ?? false;

  return (
    <>
      <PageHeader title="Stok" description="Saldo stok dalam satuan dasar. Stok di rak TRANSIT adalah barang yang sedang dikirim ke gudang tersebut." />
      <ListStrip page="stock" />
      <Tabs<'product' | 'location'>
        value={groupBy}
        onChange={(v) => {
          setGroupBy(v);
          setPage(1);
        }}
        tabs={[
          { key: 'product', label: 'Per produk' },
          { key: 'location', label: 'Per rak & batch' },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label="Cari produk" placeholder="Cari kode atau nama produk…" className="max-w-sm flex-1 basis-60" value={search} onChange={(e) => setSearch(e.target.value)} />
        <WarehouseSelect
          value={warehouseId}
          onChange={(v) => {
            setWarehouseId(v);
            setPage(1);
          }}
        />
        {isFetching && !isLoading ? <span className="text-xs text-muted">Memuat…</span> : null}
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<StockRowDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => `${r.product.id}|${r.warehouse.id}|${r.location?.id ?? ''}|${r.batch?.id ?? ''}`}
        empty="Belum ada stok. Impor stok awal lewat Administrasi → Data Hub."
        columns={[
          {
            key: 'product',
            header: 'Produk',
            render: (r) => (
              <Link href={`/inventory/stock-card?productId=${r.product.id}&warehouseId=${r.warehouse.id}`} className="hover:underline" title="Buka kartu stok">
                <span className="font-mono text-xs text-muted">{r.product.code}</span> {r.product.name}
              </Link>
            ),
          },
          { key: 'wh', header: 'Gudang', render: (r) => <span className="whitespace-nowrap">{r.warehouse.code}</span> },
          ...(groupBy === 'location'
            ? [
                {
                  key: 'loc',
                  header: 'Rak',
                  render: (r: StockRowDto) => (r.location?.type === 'TRANSIT' ? <Badge tone="warning">Dalam perjalanan</Badge> : <span className="font-mono text-xs">{r.location?.code}</span>),
                },
                {
                  key: 'batch',
                  header: 'Batch / ED',
                  render: (r: StockRowDto) =>
                    r.batch ? (
                      <span className="whitespace-nowrap">
                        {r.batch.batchNo}
                        {r.batch.expiryDate ? <span className="text-xs text-muted"> · ED {formatDate(`${r.batch.expiryDate}T00:00:00+07:00`)}</span> : null}
                      </span>
                    ) : (
                      <span className="text-muted">—</span>
                    ),
                },
              ]
            : []),
          {
            key: 'qty',
            header: 'Qty',
            className: 'tabular text-right',
            render: (r) => (
              <span className={Number(r.qtyOnHand) < 0 ? 'font-semibold text-danger' : 'font-medium'}>
                {formatQty(r.qtyOnHand)} <span className="text-xs font-normal text-muted">{r.product.baseUom}</span>
              </span>
            ),
          },
          ...(showCost
            ? [
                { key: 'avg', header: 'HPP rata-rata', className: 'tabular text-right', render: (r: StockRowDto) => formatRupiah(r.avgCost ?? '0') },
                { key: 'value', header: 'Nilai', className: 'tabular text-right', render: (r: StockRowDto) => formatRupiah(r.value ?? '0') },
              ]
            : []),
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </>
  );
}
