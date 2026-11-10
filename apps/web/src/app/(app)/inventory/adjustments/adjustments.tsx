'use client';

import {
  ADJUSTMENT_REASONS,
  ADJUSTMENT_STATUSES,
  P,
  createAdjustmentSchema,
  type AdjustmentReason,
  type AdjustmentStatus,
  type AdjustmentSummaryDto,
} from '@vantor/contracts';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput } from '@/components/date-picker';
import { DataTable, Modal, Notice, PageHeader, Pager, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { fetchBatches, invKeys, useAdjustment, useAdjustments, useWarehouses, type BatchOption } from '@/features/inventory/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { StatusBadge, WarehouseSelect } from '@/features/inventory/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatQty, formatRupiah } from '@/lib/format';

const SOURCE: Record<string, string> = { MANUAL: 'Manual', COUNT: 'Stock opname', TRANSFER: 'Selisih transfer' };

/** Stock adjustments — every correction goes through ADJ approval (spec C7, INV-R07). */
export function Adjustments() {
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = params.get('open');
  const [status, setStatus] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const canCreate = useCan(P.adjustment.create);
  const { data, isLoading, error } = useAdjustments({ status: status || undefined, warehouseId: warehouseId || undefined, page });
  const setOpen = (id: string | null) => window.history.replaceState(null, '', id ? `${pathname}?open=${id}` : pathname);

  return (
    <>
      <PageHeader
        title="Penyesuaian stok"
        description="Koreksi stok (rusak, hilang, kedaluwarsa, selisih). Stok baru berubah setelah disetujui: Kepala Gudang, ditambah Manajer Operasional bila nilainya ≥ Rp 1 juta."
        actions={canCreate ? <Button onClick={() => setCreating(true)}>+ Penyesuaian</Button> : null}
      />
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
          options={[{ value: '', label: 'Semua' }, ...(Object.keys(ADJUSTMENT_STATUSES) as AdjustmentStatus[]).map((s) => ({ value: s, label: ADJUSTMENT_STATUSES[s] }))]}
        />
        <WarehouseSelect value={warehouseId} onChange={(v) => { setWarehouseId(v); setPage(1); }} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<AdjustmentSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(a) => a.id}
        empty="Belum ada penyesuaian."
        columns={[
          {
            key: 'no',
            header: 'Nomor',
            render: (a) => (
              <button type="button" className="font-mono text-xs font-medium text-primary hover:underline" onClick={() => setOpen(a.id)}>
                {a.docNo}
              </button>
            ),
          },
          { key: 'wh', header: 'Gudang', render: (a) => a.warehouse.code },
          { key: 'reason', header: 'Alasan', render: (a) => ADJUSTMENT_REASONS[a.reason] },
          { key: 'src', header: 'Sumber', render: (a) => SOURCE[a.sourceType] },
          { key: 'value', header: 'Nilai', className: 'tabular text-right', render: (a) => (a.totalValue !== undefined ? formatRupiah(a.totalValue) : '—') },
          { key: 'status', header: 'Status', render: (a) => <StatusBadge kind="adjustment" status={a.status} /> },
          { key: 'at', header: 'Dibuat', render: (a) => <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(a.createdAt)}</span> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating} onClose={() => setCreating(false)} title="Penyesuaian stok">
        {creating ? (
          <AdjustmentForm
            onDone={(msg) => {
              setCreating(false);
              setMessage(msg);
            }}
          />
        ) : null}
      </Modal>
      <Modal open={!!openId} onClose={() => setOpen(null)} title="Detail penyesuaian">
        {openId ? <AdjustmentDetail id={openId} /> : null}
      </Modal>
    </>
  );
}

function AdjustmentDetail({ id }: { id: string }) {
  const { data: a, error, isLoading } = useAdjustment(id);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !a) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium">{a.docNo}</span>
        <StatusBadge kind="adjustment" status={a.status} />
      </div>
      <p>
        {a.warehouse.code} · {ADJUSTMENT_REASONS[a.reason]} · {SOURCE[a.sourceType]}
        {a.sourceType === 'TRANSFER' && a.sourceId ? (
          <>
            {' '}
            ·{' '}
            <Link href={`/inventory/transfers/${a.sourceId}`} className="text-primary hover:underline">
              lihat transfer
            </Link>
          </>
        ) : null}
        {a.sourceType === 'COUNT' && a.sourceId ? (
          <>
            {' '}
            ·{' '}
            <Link href={`/inventory/counts/${a.sourceId}`} className="text-primary hover:underline">
              lihat opname
            </Link>
          </>
        ) : null}
      </p>
      {a.notes ? <p className="text-muted">{a.notes}</p> : null}
      <ul className="divide-y divide-border rounded-md border border-border">
        {a.lines.map((l) => (
          <li key={l.lineNo} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
              <span className="block text-xs text-muted">
                {l.location.code}
                {l.batchNo ? ` · batch ${l.batchNo}` : ''}
              </span>
            </span>
            <span className={`tabular font-medium ${Number(l.qtyBase) < 0 ? 'text-danger' : 'text-success'}`}>
              {Number(l.qtyBase) > 0 ? '+' : ''}
              {formatQty(l.qtyBase)} {l.product.baseUom}
            </span>
          </li>
        ))}
      </ul>
      {a.totalValue !== undefined ? <p className="text-right">Nilai bersih: <strong>{formatRupiah(a.totalValue)}</strong></p> : null}
      {a.status === 'PENDING_APPROVAL' ? (
        <p className="text-muted">
          Menunggu keputusan di{' '}
          <Link href="/approvals" className="text-primary hover:underline">
            Approval
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}

type Line = { key: string; product: PickedProduct; locationId: string; batchNo: string; expiryDate: string; batches: BatchOption[]; direction: '-' | '+'; qty: string; uomCode: string };

function AdjustmentForm({ onDone }: { onDone: (msg: string) => void }) {
  const uid = useId();
  const warehouses = useWarehouses();
  const [warehouseId, setWarehouseId] = useState('');
  const [reason, setReason] = useState<AdjustmentReason>('RUSAK');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction((body: unknown) => api<{ docNo: string; status: string }>('/inventory/adjustments', { method: 'POST', body }), [invKeys.all]);
  const wh = warehouses.data?.find((w) => w.id === warehouseId);
  const racks = wh?.locations.filter((l) => l.type !== 'TRANSIT') ?? [];
  const needsBatch = (p: PickedProduct) => p.trackBatch && !!wh && !wh.isStore;
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const add = async (p: PickedProduct) => {
    const batches = needsBatch(p) ? await fetchBatches(p.id, warehouseId).catch(() => []) : [];
    const firstWithStock = batches.find((b) => Number(b.qtyOnHand) > 0);
    setLines((ls) => [
      ...ls,
      {
        key: `${p.id}-${Date.now()}`,
        product: p,
        locationId: firstWithStock?.locationId ?? racks[0]?.id ?? '',
        batchNo: firstWithStock?.batchNo ?? '',
        expiryDate: '',
        batches,
        direction: '-',
        qty: '1',
        uomCode: p.uomCode,
      },
    ]);
  };

  const submit = async () => {
    setFormError(null);
    const body = {
      warehouseId,
      reason,
      notes,
      lines: lines.map((l) => {
        const factor = Number(l.product.uoms.find((u) => u.uomCode === l.uomCode)?.factor ?? 1);
        const base = Math.round(Number(l.qty.replace(',', '.')) * factor * 10_000) / 10_000;
        return { productId: l.product.id, locationId: l.locationId, batchNo: l.batchNo, expiryDate: l.expiryDate, qtyBase: `${l.direction === '-' ? '-' : ''}${base}` };
      }),
    };
    const parsed = createAdjustmentSchema.safeParse(body);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa isian');
      return;
    }
    try {
      const r = await save.mutateAsync(parsed.data);
      onDone(r.status === 'POSTED' ? `${r.docNo} langsung diposting.` : `${r.docNo} diajukan dan menunggu approval.`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan');
    }
  };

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
              setLines([]);
            }}
          />
        </Field>
        <Field label="Alasan" htmlFor={`${uid}-r`}>
          <Dropdown
            id={`${uid}-r`}
            value={reason}
            onChange={(v) => setReason(v as AdjustmentReason)}
            options={(Object.keys(ADJUSTMENT_REASONS) as AdjustmentReason[]).map((r) => ({ value: r, label: ADJUSTMENT_REASONS[r] }))}
          />
        </Field>
      </div>
      {warehouseId ? (
        <Field label="Tambah barang" htmlFor={`${uid}-p`}>
          <ProductPicker id={`${uid}-p`} onPick={(p) => void add(p)} />
        </Field>
      ) : (
        <p className="text-sm text-muted">Pilih gudang dulu.</p>
      )}
      {lines.map((l) => (
        <div key={l.key} className="space-y-2 rounded-md border border-border p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span>
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
            </span>
            <Button type="button" variant="ghost" className="text-danger" aria-label={`Hapus ${l.product.code}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
              ✕
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Dropdown
              label={`Arah ${l.product.code}`}
              className="w-32"
              value={l.direction}
              onChange={(v) => update(l.key, { direction: v as '-' | '+' })}
              options={[
                { value: '-', label: 'Kurangi' },
                { value: '+', label: 'Tambah' },
              ]}
            />
            <Input aria-label={`Qty ${l.product.code}`} inputMode="decimal" className="w-20 text-right tabular" value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} />
            <Dropdown
              label={`Satuan ${l.product.code}`}
              className="w-28"
              value={l.uomCode}
              onChange={(v) => update(l.key, { uomCode: v })}
              options={l.product.uoms.map((u) => ({ value: u.uomCode, label: u.uomCode, description: `${Number(u.factor)} ${l.product.baseUom}` }))}
            />
            <Dropdown
              label={`Rak ${l.product.code}`}
              className="w-40"
              value={l.locationId}
              onChange={(v) => update(l.key, { locationId: v })}
              options={racks.map((r) => ({ value: r.id, label: r.code }))}
            />
            {needsBatch(l.product) ? (
              <>
                <Input aria-label={`Batch ${l.product.code}`} list={`${uid}-${l.key}-b`} placeholder="Batch" className="w-32" value={l.batchNo} onChange={(e) => update(l.key, { batchNo: e.target.value })} />
                <datalist id={`${uid}-${l.key}-b`}>
                  {l.batches.map((b) => (
                    <option key={b.id} value={b.batchNo} />
                  ))}
                </datalist>
                {l.direction === '+' && !l.batches.some((b) => b.batchNo === l.batchNo.toUpperCase()) ? (
                  <div className="w-44">
                    <DateInput label={`ED batch baru ${l.product.code}`} placeholder="ED batch baru" value={l.expiryDate} onChange={(v) => update(l.key, { expiryDate: v })} clearable />
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      ))}
      <Field label="Penjelasan (wajib)" htmlFor={`${uid}-n`}>
        <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <Button onClick={submit} disabled={save.isPending || lines.length === 0}>
        Ajukan penyesuaian
      </Button>
    </div>
  );
}
