'use client';

import { P, TRANSFER_STATUSES, createTransferSchema, type TransferStatus, type TransferSummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, Modal, PageHeader, Pager, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { invKeys, useTransfers, useWarehouses } from '@/features/inventory/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { StatusBadge, WarehouseSelect } from '@/features/inventory/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

/** Stock transfers between warehouses (spec C5). */
export default function TransfersPage() {
  const [status, setStatus] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState<'REQUEST' | 'PUSH' | null>(null);
  const canRequest = useCan(P.transfer.request);
  const canManage = useCan(P.transfer.manage);
  const { data, isLoading, error } = useTransfers({ status: status || undefined, warehouseId: warehouseId || undefined, page });

  return (
    <>
      <PageHeader
        title="Transfer stok"
        description="Toko meminta stok ke gudang pusat, atau gudang pusat mengirim langsung. Stok berkurang saat dikirim dan masuk ke rak saat diterima."
        actions={
          <>
            {canRequest ? (
              <Button variant={canManage ? 'secondary' : 'primary'} onClick={() => setCreating('REQUEST')}>
                + Minta stok
              </Button>
            ) : null}
            {canManage ? <Button onClick={() => setCreating('PUSH')}>+ Kirim stok</Button> : null}
          </>
        }
      />
      <ListStrip page="transfers" />
      <div className="flex flex-wrap gap-2">
        <Dropdown
          label="Status"
          variant="filter"
          prefix="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[{ value: '', label: 'Semua' }, ...(Object.keys(TRANSFER_STATUSES) as TransferStatus[]).map((s) => ({ value: s, label: TRANSFER_STATUSES[s] }))]}
        />
        <WarehouseSelect
          value={warehouseId}
          onChange={(v) => {
            setWarehouseId(v);
            setPage(1);
          }}
        />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<TransferSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(t) => t.id}
        empty="Belum ada transfer."
        columns={[
          {
            key: 'no',
            header: 'Nomor',
            render: (t) => (
              <Link href={`/inventory/transfers/${t.id}`} className="font-mono text-xs font-medium hover:underline">
                {t.docNo}
              </Link>
            ),
          },
          { key: 'route', header: 'Dari → ke', render: (t) => <span className="whitespace-nowrap">{t.from.code} → {t.to.code}</span> },
          { key: 'origin', header: 'Asal', render: (t) => (t.origin === 'REQUEST' ? 'Permintaan' : 'Kirim langsung') },
          { key: 'lines', header: 'Baris', className: 'tabular text-right', render: (t) => t.lineCount },
          { key: 'status', header: 'Status', render: (t) => <StatusBadge kind="transfer" status={t.status} /> },
          { key: 'by', header: 'Dibuat', render: (t) => <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(t.createdAt)} · {t.requestedBy}</span> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating !== null} onClose={() => setCreating(null)} title={creating === 'PUSH' ? 'Kirim stok' : 'Minta stok'}>
        {creating ? <TransferForm origin={creating} onCreated={() => setCreating(null)} /> : null}
      </Modal>
    </>
  );
}

type Line = { key: string; product: PickedProduct; uomCode: string; qty: string };

/**
 * `onCreated` closes the modal BEFORE navigating: Next keeps this page mounted (hidden) and an open
 * modal <dialog> would sit in the top layer and block clicks on the next page.
 */
function TransferForm({ origin, onCreated }: { origin: 'REQUEST' | 'PUSH'; onCreated: () => void }) {
  const uid = useId();
  const router = useRouter();
  const warehouses = useWarehouses();
  const accessible = warehouses.data?.filter((w) => w.accessible) ?? [];
  // A request goes to one of my warehouses from the DC; a push goes from my warehouse.
  const defaultTo = origin === 'REQUEST' ? (accessible.find((w) => w.isStore)?.id ?? accessible[0]?.id ?? '') : '';
  const defaultFrom = origin === 'PUSH' ? (accessible.find((w) => !w.isStore)?.id ?? '') : (warehouses.data?.find((w) => !w.isStore)?.id ?? '');
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const from = fromId ?? defaultFrom;
  const to = toId ?? defaultTo;
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction(
    (body: unknown) => api<{ id: string }>(origin === 'PUSH' ? '/inventory/transfers' : '/inventory/transfers/request', { method: 'POST', body }),
    [invKeys.all],
  );

  const addProduct = (p: PickedProduct) =>
    setLines((ls) => {
      const existing = ls.find((l) => l.product.id === p.id);
      if (existing) return ls.map((l) => (l === existing ? { ...l, qty: String(Number(l.qty || 0) + 1) } : l));
      return [...ls, { key: `${p.id}-${Date.now()}`, product: p, uomCode: p.uomCode, qty: '1' }];
    });

  const submit = async () => {
    setFormError(null);
    const parsed = createTransferSchema.safeParse({ fromWarehouseId: from, toWarehouseId: to, notes, lines: lines.map((l) => ({ productId: l.product.id, uomCode: l.uomCode, qty: l.qty })) });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa isian');
      return;
    }
    try {
      const r = await save.mutateAsync(parsed.data);
      onCreated();
      router.push(`/inventory/transfers/${r.id}`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan');
    }
  };

  return (
    <div className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Dari gudang" htmlFor={`${uid}-from`}>
          <WarehouseSelect id={`${uid}-from`} allowAll={false} value={from} onChange={setFromId} filter={(w) => (origin === 'PUSH' ? w.accessible : true)} />
        </Field>
        <Field label="Ke gudang" htmlFor={`${uid}-to`}>
          <WarehouseSelect id={`${uid}-to`} allowAll={false} value={to} onChange={setToId} filter={(w) => (origin === 'REQUEST' ? w.accessible : w.id !== from)} />
        </Field>
      </div>
      <Field label="Tambah barang" htmlFor={`${uid}-p`} hint="Scan barcode lalu Enter, atau cari dan klik. Scan berulang menambah qty.">
        <ProductPicker id={`${uid}-p`} onPick={addProduct} />
      </Field>
      {lines.length ? (
        <ul className="divide-y divide-border rounded-md border border-border" aria-label="Barang yang ditransfer">
          {lines.map((l) => (
            <li key={l.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
              </span>
              <Input
                aria-label={`Qty ${l.product.code}`}
                inputMode="decimal"
                className="w-20 text-right tabular"
                value={l.qty}
                onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: e.target.value } : x)))}
              />
              <Dropdown
                label={`Satuan ${l.product.code}`}
                className="w-28"
                value={l.uomCode}
                onChange={(v) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, uomCode: v } : x)))}
                options={l.product.uoms.map((u) => ({ value: u.uomCode, label: u.uomCode, description: `${Number(u.factor)} ${l.product.baseUom}` }))}
              />
              <Button type="button" variant="ghost" className="text-danger" aria-label={`Hapus ${l.product.code}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                ✕
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Belum ada barang.</p>
      )}
      <Field label="Catatan" htmlFor={`${uid}-n`}>
        <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <Button onClick={submit} disabled={save.isPending || lines.length === 0}>
        {origin === 'PUSH' ? 'Buat transfer' : 'Kirim permintaan'}
      </Button>
    </div>
  );
}
