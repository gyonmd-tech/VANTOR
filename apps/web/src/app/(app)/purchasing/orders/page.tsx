'use client';

import { P, type OrderDto, type OrderSummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useState } from 'react';
import { Alert, Button, Field } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Checkbox, DataTable, EmptyState, Modal, PageHeader, Pager } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { WarehouseSelect } from '@/features/inventory/ui';
import { purKeys, useOpenRequestLines, useOrders } from '@/features/purchasing/api';
import { PurStatus, SupplierSelect, statusOptions } from '@/features/purchasing/ui';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatQty, formatRupiah } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

const day = (iso: string | null) => (iso ? formatDate(`${iso}T00:00:00+07:00`) : '—');

/** Purchase orders (spec m3 C3–C7). */
export default function OrdersPage() {
  const [status, setStatus] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [page, setPage] = useState(1);
  const [merging, setMerging] = useState(false);
  const canManage = useCan(P.purchaseOrder.manage);
  const { data, isLoading, error } = useOrders({ status: status || undefined, supplierId: supplierId || undefined, page });

  return (
    <>
      <PageHeader
        title="Purchase order"
        description="PO ke pabrik dengan diskon bertingkat & bonus barang. PO diajukan ke approval (Manajer Operasional; ≥ Rp 50 jt + Direktur) sebelum barang bisa diterima."
        actions={
          canManage ? (
            <>
              <Button variant="secondary" onClick={() => setMerging(true)}>
                Gabung permintaan
              </Button>
              <Link href="/purchasing/orders/new" className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90">
                + PO baru
              </Link>
            </>
          ) : null
        }
      />
      <ListStrip page="po" />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('order')} />
        {canManage ? <SupplierSelect variant="filter" allowAll value={supplierId} onChange={(v) => { setSupplierId(v); setPage(1); }} /> : null}
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<OrderSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(o) => o.id}
        empty="Belum ada PO."
        columns={[
          { key: 'no', header: 'Nomor', render: (o) => <Link href={`/purchasing/orders/${o.id}`} className="font-mono text-xs font-medium hover:underline">{o.docNo}</Link> },
          { key: 'sup', header: 'Supplier', render: (o) => <span><span className="font-mono text-xs text-muted">{o.supplier.code}</span> {o.supplier.name}</span> },
          { key: 'wh', header: 'Gudang', render: (o) => o.warehouse.code },
          { key: 'date', header: 'Tanggal / datang', render: (o) => <span className="whitespace-nowrap text-xs">{day(o.orderDate)} → {day(o.expectedDate)}</span> },
          { key: 'total', header: 'Total', className: 'tabular text-right', render: (o) => formatRupiah(o.total) },
          {
            key: 'recv',
            header: 'Diterima',
            render: (o) => (
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-16 rounded-full bg-surface-2">
                  <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${o.receivedPct}%` }} />
                </span>
                <span className="text-xs tabular text-muted">{o.receivedPct}%</span>
              </span>
            ),
          },
          { key: 'status', header: 'Status', render: (o) => <PurStatus kind="order" status={o.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={merging} onClose={() => setMerging(false)} title="Gabung permintaan jadi PO" wide>
        {merging ? <MergeRequests onCreated={() => setMerging(false)} /> : null}
      </Modal>
    </>
  );
}

/** Pick open PR lines of one warehouse and a supplier → one draft PO (spec m3 C3, Q2). */
function MergeRequests({ onCreated }: { onCreated: () => void }) {
  const uid = useId();
  const router = useRouter();
  const [warehouseId, setWarehouseId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const lines = useOpenRequestLines(warehouseId, !!warehouseId);
  const openLines = lines.data;
  const groups = useMemo(() => {
    const m = new Map<string, NonNullable<typeof openLines>>();
    for (const l of openLines ?? []) m.set(l.docNo, [...(m.get(l.docNo) ?? []), l]);
    return [...m];
  }, [openLines]);
  const create = useAction(() => api<OrderDto>('/purchasing/orders/from-requests', { method: 'POST', body: { supplierId, warehouseId, prLineIds: picked } }), [purKeys.all]);

  return (
    <div className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Gudang" htmlFor={`${uid}-w`}>
          <WarehouseSelect
            id={`${uid}-w`}
            allowAll={false}
            value={warehouseId}
            onChange={(v) => {
              setWarehouseId(v);
              setPicked([]);
            }}
          />
        </Field>
        <Field label="Supplier" htmlFor={`${uid}-s`} hint="Harga diisi dari pembelian terakhir ke supplier ini">
          <SupplierSelect id={`${uid}-s`} value={supplierId} onChange={setSupplierId} />
        </Field>
      </div>
      {!warehouseId ? null : lines.isLoading ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : groups.length === 0 ? (
        <EmptyState title="Tidak ada permintaan terbuka" description="Permintaan yang sudah diajukan untuk gudang ini akan muncul di sini." />
      ) : (
        <div className="space-y-3">
          {groups.map(([docNo, ls]) => (
            <div key={docNo} className="rounded-card bg-surface-2 p-3">
              <p className="mb-2 font-mono text-xs font-medium">{docNo}</p>
              <div className="space-y-1.5">
                {ls.map((l) => (
                  <Checkbox
                    key={l.id}
                    checked={picked.includes(l.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, l.id] : p.filter((x) => x !== l.id)))}
                    label={
                      <span>
                        <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name} — sisa{' '}
                        <strong className="tabular">
                          {formatQty(l.remaining)} {l.uomCode}
                        </strong>
                      </span>
                    }
                  />
                ))}
              </div>
            </div>
          ))}
          <Button variant="ghost" size="sm" onClick={() => setPicked((lines.data ?? []).map((l) => l.id))}>
            Pilih semua
          </Button>
        </div>
      )}
      <Button
        disabled={!picked.length || !supplierId || create.isPending}
        onClick={async () => {
          setFormError(null);
          try {
            const o = await create.mutateAsync(undefined);
            onCreated();
            router.push(`/purchasing/orders/${o.id}`);
          } catch (err) {
            setFormError(err instanceof ApiError ? err.message : 'Gagal membuat PO');
          }
        }}
      >
        Buat draf PO ({picked.length} baris)
      </Button>
    </div>
  );
}
