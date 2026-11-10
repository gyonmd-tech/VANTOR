'use client';

import { MOVEMENT_TYPES, type StockMovementDto } from '@vantor/contracts';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { DataTable, PageHeader, Pager } from '@/components/kit';
import { useStockCard } from '@/features/inventory/api';
import { ProductPicker } from '@/features/inventory/product-picker';
import { WarehouseSelect } from '@/features/inventory/ui';
import { formatDateTime, formatQty, formatRupiah } from '@/lib/format';

/** Where a movement came from → the document page, when there is one. */
function sourceHref(m: StockMovementDto): string | null {
  if (m.sourceType === 'TRANSFER') return `/inventory/transfers/${m.sourceId}`;
  if (m.sourceType === 'ADJUSTMENT') return `/inventory/adjustments?open=${m.sourceId}`;
  return null;
}

/** Stock card: every movement of one product with the running balance (spec C8). State in the URL. */
export function StockCard() {
  const uid = useId();
  const pathname = usePathname();
  const params = useSearchParams();
  const productId = params.get('productId') ?? '';
  const warehouseId = params.get('warehouseId') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const [page, setPage] = useState(1);

  const setParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setPage(1);
    window.history.replaceState(null, '', `${pathname}?${next.toString()}`);
  };

  const { data, isLoading, error } = useStockCard({ productId, warehouseId: warehouseId || undefined, from: from || undefined, to: to || undefined, page });
  const showCost = data?.movements.some((m) => m.unitCost !== undefined) ?? false;

  return (
    <>
      <PageHeader title="Kartu stok" description="Semua pergerakan satu produk dengan saldo berjalan, dalam satuan dasar." />
      <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Produk" htmlFor={`${uid}-p`} hint={data ? `${data.product.code} — ${data.product.name}` : 'Scan atau cari produk'}>
          <ProductPicker id={`${uid}-p`} onPick={(p) => setParams({ productId: p.id })} />
        </Field>
        <Field label="Gudang" htmlFor={`${uid}-w`}>
          <WarehouseSelect id={`${uid}-w`} value={warehouseId} onChange={(v) => setParams({ warehouseId: v })} />
        </Field>
        <Field label="Dari tanggal" htmlFor={`${uid}-f`}>
          <Input id={`${uid}-f`} type="date" value={from} onChange={(e) => setParams({ from: e.target.value })} />
        </Field>
        <Field label="Sampai tanggal" htmlFor={`${uid}-t`}>
          <Input id={`${uid}-t`} type="date" value={to} onChange={(e) => setParams({ to: e.target.value })} />
        </Field>
      </Card>
      {error ? <Alert>{error.message}</Alert> : null}
      {!productId ? (
        <p className="text-sm text-muted">Pilih produk untuk melihat kartu stoknya, atau klik nama produk di halaman Stok.</p>
      ) : (
        <>
          {data ? (
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <h2 className="text-base font-semibold">
                <span className="font-mono text-sm text-muted">{data.product.code}</span> {data.product.name}
              </h2>
              <span>
                Saldo awal <strong className="tabular">{formatQty(data.openingQty)}</strong>
              </span>
              <span>
                Saldo akhir <strong className="tabular">{formatQty(data.closingQty)}</strong> {data.product.baseUom}
              </span>
              {from || to ? (
                <Button variant="ghost" onClick={() => setParams({ from: '', to: '' })}>
                  Hapus filter tanggal
                </Button>
              ) : null}
            </div>
          ) : null}
          <DataTable<StockMovementDto>
            rows={data?.movements}
            loading={isLoading}
            rowKey={(m) => m.id}
            empty="Tidak ada pergerakan pada periode ini."
            columns={[
              { key: 'at', header: 'Waktu', render: (m) => <span className="whitespace-nowrap">{formatDateTime(m.occurredAt)}</span> },
              { key: 'type', header: 'Jenis', render: (m) => MOVEMENT_TYPES[m.movementType] ?? m.movementType },
              {
                key: 'doc',
                header: 'Dokumen',
                render: (m) => {
                  const href = sourceHref(m);
                  return href ? (
                    <Link href={href} className="font-mono text-xs hover:underline">
                      {m.sourceNo}
                    </Link>
                  ) : (
                    <span className="font-mono text-xs">{m.sourceNo}</span>
                  );
                },
              },
              { key: 'loc', header: 'Gudang / rak', render: (m) => <span className="whitespace-nowrap font-mono text-xs">{m.warehouseCode} · {m.locationCode}</span> },
              { key: 'batch', header: 'Batch', render: (m) => m.batchNo ?? <span className="text-muted">—</span> },
              {
                key: 'qty',
                header: 'Masuk / keluar',
                className: 'tabular text-right',
                render: (m) => <span className={Number(m.qtyBase) < 0 ? 'text-danger' : 'text-success'}>{Number(m.qtyBase) > 0 ? '+' : ''}{formatQty(m.qtyBase)}</span>,
              },
              { key: 'bal', header: 'Saldo', className: 'tabular text-right font-medium', render: (m) => formatQty(m.balanceAfter) },
              ...(showCost ? [{ key: 'cost', header: 'Harga pokok', className: 'tabular text-right', render: (m: StockMovementDto) => formatRupiah(m.unitCost ?? '0') }] : []),
            ]}
          />
          {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
        </>
      )}
    </>
  );
}
