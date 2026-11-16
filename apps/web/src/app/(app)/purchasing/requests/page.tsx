'use client';

import { P, requestInputSchema, type ReorderRowDto, type RequestDto, type RequestSummaryDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, EmptyState, Modal, Notice, PageHeader, Pager, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { WarehouseSelect } from '@/features/inventory/ui';
import { purKeys, useRequest, useRequests } from '@/features/purchasing/api';
import { PurStatus, statusOptions } from '@/features/purchasing/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatQty } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

/** Purchase requests (spec m3 C2): the warehouse asks, purchasing turns them into POs. */
export default function RequestsPage() {
  const [status, setStatus] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canCreate = useCan(P.purchaseRequest.create);
  const { data, isLoading, error } = useRequests({ status: status || undefined, warehouseId: warehouseId || undefined, page });

  return (
    <>
      <PageHeader
        title="Permintaan pembelian"
        description="Kepala gudang mengajukan barang yang perlu dibeli — bisa diisi otomatis dari daftar “perlu dipesan”. Purchasing menggabungkannya menjadi PO per supplier."
        actions={canCreate ? <Button onClick={() => setCreating(true)}>+ Permintaan</Button> : null}
      />
      <ListStrip page="pr" />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('request')} />
        <WarehouseSelect value={warehouseId} onChange={(v) => { setWarehouseId(v); setPage(1); }} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<RequestSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada permintaan pembelian."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => setOpenId(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'wh', header: 'Gudang', render: (r) => r.warehouse.code },
          { key: 'lines', header: 'Baris', className: 'tabular text-right', render: (r) => r.lineCount },
          { key: 'status', header: 'Status', render: (r) => <PurStatus kind="request" status={r.status} /> },
          { key: 'by', header: 'Dibuat', render: (r) => <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(r.createdAt)} · {r.createdBy}</span> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating} onClose={() => setCreating(false)} title="Permintaan pembelian" wide>
        {creating ? (
          <RequestForm
            onDone={(msg) => {
              setCreating(false);
              setMessage(msg);
            }}
          />
        ) : null}
      </Modal>
      <Modal open={!!openId} onClose={() => setOpenId(null)} title="Detail permintaan" wide>
        {openId ? <RequestDetail id={openId} onMessage={setMessage} /> : null}
      </Modal>
    </>
  );
}

type Line = { key: string; product: { id: string; code: string; name: string; baseUom: string }; uoms: { uomCode: string; factor: string }[]; uomCode: string; qty: string };

function RequestForm({ onDone }: { onDone: (msg: string) => void }) {
  const uid = useId();
  const [warehouseId, setWarehouseId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [loadingSuggest, setLoadingSuggest] = useState(false);
  const save = useAction(async (submit: boolean) => {
    const parsed = requestInputSchema.parse({ warehouseId, notes, lines: lines.map((l) => ({ productId: l.product.id, uomCode: l.uomCode, qty: l.qty })) });
    const r = await api<RequestDto>('/purchasing/requests', { method: 'POST', body: parsed });
    if (submit) await api(`/purchasing/requests/${r.id}/submit`, { method: 'POST', body: { version: r.version } });
    return { r, submit };
  }, [purKeys.all]);

  const add = (p: PickedProduct) =>
    setLines((ls) => (ls.some((l) => l.product.id === p.id) ? ls : [...ls, { key: `${p.id}`, product: p, uoms: p.uoms, uomCode: p.uomCode, qty: '1' }]));

  const suggest = async () => {
    setLoadingSuggest(true);
    setFormError(null);
    try {
      const rows = await api<ReorderRowDto[]>('/inventory/reorder', { query: { warehouseId, onlyNeeded: 'true' } });
      setLines((ls) => [
        ...ls,
        ...rows
          .filter((r) => !ls.some((l) => l.product.id === r.product.id))
          .map((r) => ({ key: r.product.id, product: r.product, uoms: [{ uomCode: r.product.baseUom, factor: '1' }], uomCode: r.product.baseUom, qty: String(Number(r.suggestedQty)) })),
      ]);
      if (rows.length === 0) setFormError('Tidak ada produk di bawah titik pesan ulang untuk gudang ini.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal memuat saran');
    } finally {
      setLoadingSuggest(false);
    }
  };

  const submit = async (andSubmit: boolean) => {
    setFormError(null);
    try {
      const { r } = await save.mutateAsync(andSubmit);
      onDone(andSubmit ? `${r.docNo} diajukan ke Purchasing.` : `${r.docNo} disimpan sebagai draf.`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : err instanceof Error ? 'Periksa isian: gudang dan minimal satu barang' : 'Gagal menyimpan');
    }
  };

  return (
    <div className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Gudang" htmlFor={`${uid}-w`}>
          <WarehouseSelect id={`${uid}-w`} allowAll={false} value={warehouseId} onChange={setWarehouseId} />
        </Field>
        <Button variant="accent" disabled={!warehouseId || loadingSuggest} onClick={suggest}>
          {loadingSuggest ? 'Memuat…' : 'Isi dari “perlu dipesan”'}
        </Button>
      </div>
      <Field label="Tambah barang" htmlFor={`${uid}-p`}>
        <ProductPicker id={`${uid}-p`} onPick={add} />
      </Field>
      {lines.length ? (
        <ul className="divide-y divide-border rounded-card border border-border" aria-label="Barang yang diminta">
          {lines.map((l) => (
            <li key={l.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
              </span>
              <Input aria-label={`Qty ${l.product.code}`} inputMode="decimal" className="w-24 text-right tabular" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: e.target.value } : x)))} />
              <Dropdown
                label={`Satuan ${l.product.code}`}
                className="w-28"
                value={l.uomCode}
                onChange={(v) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, uomCode: v } : x)))}
                options={l.uoms.map((u) => ({ value: u.uomCode, label: u.uomCode, description: `${Number(u.factor)} ${l.product.baseUom}` }))}
              />
              <Button variant="ghost" size="sm" aria-label={`Hapus ${l.product.code}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                ✕
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Belum ada barang" description="Scan/cari produk, atau isi otomatis dari daftar perlu dipesan." />
      )}
      <Field label="Catatan" htmlFor={`${uid}-n`}>
        <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button disabled={save.isPending || !lines.length || !warehouseId} onClick={() => submit(true)}>
          Simpan & ajukan
        </Button>
        <Button variant="secondary" disabled={save.isPending || !lines.length || !warehouseId} onClick={() => submit(false)}>
          Simpan draf
        </Button>
      </div>
    </div>
  );
}

function RequestDetail({ id, onMessage }: { id: string; onMessage: (m: string) => void }) {
  const { data: r, error, isLoading } = useRequest(id);
  const canCreate = useCan(P.purchaseRequest.create);
  const act = useAction(({ action, version }: { action: 'submit' | 'cancel'; version: number }) => api<RequestDto>(`/purchasing/requests/${id}/${action}`, { method: 'POST', body: { version } }), [purKeys.all]);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !r) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  const run = async (action: 'submit' | 'cancel', msg: string) => {
    try {
      await act.mutateAsync({ action, version: r.version });
      onMessage(msg);
    } catch (err) {
      onMessage(err instanceof ApiError ? err.message : 'Gagal');
    }
  };
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium">{r.docNo}</span>
        <PurStatus kind="request" status={r.status} />
        <span className="text-muted">
          {r.warehouse.code} · {r.createdBy} · {formatDateTime(r.createdAt)}
        </span>
      </div>
      {r.notes ? <p className="text-muted">{r.notes}</p> : null}
      <ul className="divide-y divide-border rounded-card border border-border">
        {r.lines.map((l) => (
          <li key={l.id} className="flex items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
            </span>
            <span className="tabular">
              {formatQty(l.qty)} {l.uomCode}
            </span>
            <span className="w-28 text-right text-xs text-muted tabular">di-PO {formatQty(l.qtyOrdered)}</span>
          </li>
        ))}
      </ul>
      {canCreate ? (
        <div className="flex flex-wrap gap-2">
          {r.status === 'DRAFT' ? <Button onClick={() => run('submit', `${r.docNo} diajukan.`)}>Ajukan</Button> : null}
          {r.status === 'DRAFT' || r.status === 'SUBMITTED' ? (
            <Button variant="danger" onClick={() => window.confirm(`Batalkan ${r.docNo}?`) && run('cancel', `${r.docNo} dibatalkan.`)}>
              Batalkan
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
