'use client';

import { P, type ReceiptSummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui';
import { DataTable, PageHeader, Pager } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { WarehouseSelect } from '@/features/inventory/ui';
import { useReceipts } from '@/features/purchasing/api';
import { formatDateTime, formatRupiah } from '@/lib/format';

/** Goods receipts (spec m3 C6). */
export default function ReceiptsPage() {
  const [warehouseId, setWarehouseId] = useState('');
  const [page, setPage] = useState(1);
  const canReceive = useCan(P.goodsReceipt.create);
  const { data, isLoading, error } = useReceipts({ warehouseId: warehouseId || undefined, page });
  return (
    <>
      <PageHeader
        title="Penerimaan barang"
        description="Barang datang dari supplier dicatat per PO: diterima baik masuk rak penerimaan, rusak bisa ditolak di tempat atau masuk karantina, bonus berharga 0."
        actions={
          canReceive ? (
            <Link href="/purchasing/receipts/new" className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90">
              + Terima barang
            </Link>
          ) : null
        }
      />
      <div className="flex flex-wrap gap-2">
        <WarehouseSelect value={warehouseId} onChange={(v) => { setWarehouseId(v); setPage(1); }} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<ReceiptSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada penerimaan."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <Link href={`/purchasing/receipts/${r.id}`} className="font-mono text-xs font-medium hover:underline">{r.docNo}</Link> },
          { key: 'po', header: 'PO', render: (r) => <Link href={`/purchasing/orders/${r.order.id}`} className="font-mono text-xs hover:underline">{r.order.docNo}</Link> },
          { key: 'sup', header: 'Supplier', render: (r) => <span><span className="font-mono text-xs text-muted">{r.supplier.code}</span> {r.supplier.name}</span> },
          { key: 'wh', header: 'Gudang', render: (r) => r.warehouse.code },
          { key: 'sj', header: 'Surat jalan', render: (r) => <span className="font-mono text-xs">{r.deliveryNo ?? '—'}</span> },
          { key: 'value', header: 'Nilai', className: 'tabular text-right', render: (r) => formatRupiah(r.value) },
          { key: 'at', header: 'Diterima', render: (r) => <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(r.receivedAt)} · {r.createdBy}</span> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </>
  );
}
