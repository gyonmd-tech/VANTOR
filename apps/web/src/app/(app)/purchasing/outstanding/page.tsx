'use client';

import { P, type OutstandingRowDto } from '@vantor/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Alert, Badge } from '@/components/ui';
import { DataTable, PageHeader, StatCard } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { WarehouseSelect } from '@/features/inventory/ui';
import { useOutstanding } from '@/features/purchasing/api';
import { SupplierSelect } from '@/features/purchasing/ui';
import { formatDate, formatQty, formatRupiah, formatRupiahShort } from '@/lib/format';

const day = (iso: string | null) => (iso ? formatDate(`${iso}T00:00:00+07:00`) : '—');

/** Open PO lines: what is still to come from suppliers (spec m3 C10). */
export default function OutstandingPage() {
  const [warehouseId, setWarehouseId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const canPickSupplier = useCan(P.purchaseOrder.manage);
  const { data, isLoading, error } = useOutstanding({ warehouseId: warehouseId || undefined, supplierId: supplierId || undefined });
  const rows = data ?? [];
  const value = rows.reduce((s, r) => s + Number(r.value), 0);
  const late = rows.filter((r) => r.late).length;
  return (
    <>
      <PageHeader title="PO outstanding" description="Barang yang sudah dipesan tetapi belum datang, per baris PO. Terlambat = melewati perkiraan datang." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Baris terbuka" value={rows.length} />
        <StatCard label="Nilai belum datang" value={formatRupiahShort(String(value))} />
        <StatCard label="Terlambat" value={late} tone={late ? 'danger' : undefined} />
      </div>
      <div className="flex flex-wrap gap-2">
        <WarehouseSelect value={warehouseId} onChange={setWarehouseId} />
        {canPickSupplier ? <SupplierSelect variant="filter" allowAll value={supplierId} onChange={setSupplierId} /> : null}
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<OutstandingRowDto>
        rows={rows}
        loading={isLoading}
        rowKey={(r) => `${r.orderId}|${r.product.id}|${r.uomCode}`}
        empty="Tidak ada PO yang menunggu barang."
        columns={[
          { key: 'po', header: 'PO', render: (r) => <Link href={`/purchasing/orders/${r.orderId}`} className="font-mono text-xs font-medium hover:underline">{r.docNo}</Link> },
          { key: 'sup', header: 'Supplier', render: (r) => r.supplier.code },
          { key: 'product', header: 'Produk', render: (r) => <span><span className="font-mono text-xs text-muted">{r.product.code}</span> {r.product.name}</span> },
          { key: 'qty', header: 'Dipesan', className: 'tabular text-right', render: (r) => `${formatQty(r.qty)} ${r.uomCode}` },
          { key: 'rcv', header: 'Diterima', className: 'tabular text-right', render: (r) => formatQty(r.qtyReceived) },
          { key: 'rem', header: 'Sisa', className: 'tabular text-right font-medium', render: (r) => formatQty(r.remaining) },
          { key: 'value', header: 'Nilai sisa', className: 'tabular text-right', render: (r) => formatRupiah(r.value) },
          { key: 'eta', header: 'Perkiraan datang', render: (r) => (r.late ? <Badge tone="danger">Terlambat · {day(r.expectedDate)}</Badge> : <span className="whitespace-nowrap">{day(r.expectedDate)}</span>) },
        ]}
      />
    </>
  );
}
