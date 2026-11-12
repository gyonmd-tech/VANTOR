'use client';

import { P, type PickLineDto, type PickListDto, type PickListSummaryDto } from '@vantor/contracts';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Pager } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { WarehouseSelect } from '@/features/inventory/ui';
import { distKeys, usePickAlternatives, usePickList, usePickLists, usePickable } from '@/features/distribution/api';
import { DistStatus, day, statusOptions } from '@/features/distribution/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatQty } from '@/lib/format';

const INVALIDATE = [distKeys.all, ['sales'], ['inventory']];

/** Pick lists (spec m6 D2): take goods rack → STAGING; substitute a batch/rack or mark a line short. */
export function PickLists() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const openId = params.get('id');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.picklist.manage);
  const { data, isLoading, error } = usePickLists({ status: status || undefined, page });
  const open = (id: string | null) => router.push(id ? `${pathname}?id=${id}` : pathname);

  if (openId) return <PickDetail id={openId} onBack={() => open(null)} />;
  return (
    <>
      <PageHeader
        title="Pick list"
        description="Pilih surat jalan draf dari satu gudang; barang diambil urut rak lalu dipindah ke STAGING (reservasi ikut pindah). Selesai → surat jalan siap muat."
        actions={canManage ? <Button onClick={() => setCreating(true)}>+ Buat pick list</Button> : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('pick')} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<PickListSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada pick list."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => open(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'wh', header: 'Gudang', render: (r) => r.warehouse.code },
          { key: 'd', header: 'Dibuat', render: (r) => <span>{formatDateTime(r.createdAt)}<span className="block text-xs text-muted">{r.createdBy}</span></span> },
          { key: 'n', header: 'Surat jalan', className: 'text-right', render: (r) => r.deliveryCount },
          { key: 'p', header: 'Baris selesai', className: 'text-right', render: (r) => <span className="tabular">{r.doneCount} / {r.lineCount}</span> },
          { key: 's', header: 'Status', render: (r) => <DistStatus kind="pick" status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating} onClose={() => setCreating(false)} title="Buat pick list" wide>
        {creating ? <CreatePick onDone={(pl) => { setCreating(false); setMessage(`${pl.docNo} dibuat — ${pl.lines.length} baris untuk diambil.`); open(pl.id); }} /> : null}
      </Modal>
    </>
  );
}

function CreatePick({ onDone }: { onDone: (pl: PickListDto) => void }) {
  const [warehouseId, setWarehouseId] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const { data, isLoading } = usePickable(warehouseId, true);
  const create = useAction((body: object) => api<PickListDto>('/distribution/pick-lists', { method: 'POST', body }), INVALIDATE);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const submit = async () => {
    setErr(null);
    try {
      onDone(await create.mutateAsync({ warehouseId, deliveryIds: picked }));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Gagal membuat pick list');
    }
  };
  return (
    <div className="space-y-3 text-sm">
      <WarehouseSelect allowAll={false} value={warehouseId} onChange={(v) => { setWarehouseId(v); setPicked([]); }} filter={(w) => w.accessible && !w.isStore} />
      {err ? <Alert>{err}</Alert> : null}
      {!warehouseId ? <p className="text-muted">Pilih gudang untuk melihat surat jalan yang belum di-pick.</p> : isLoading ? <p className="text-muted">Memuat…</p> : null}
      {warehouseId && data && data.length === 0 ? <p className="text-muted">Tidak ada surat jalan draf yang menunggu di gudang ini.</p> : null}
      {data && data.length > 0 ? (
        <ul className="divide-y divide-border rounded-card border border-border" aria-label="Surat jalan yang bisa di-pick">
          {data.map((d) => (
            <li key={d.id} className="px-3 py-2.5">
              <Checkbox
                checked={picked.includes(d.id)}
                onChange={() => toggle(d.id)}
                label={<span><span className="font-mono text-xs font-medium">{d.docNo}</span> · {d.customer.name}<span className="block text-xs text-muted">Kirim {day(d.deliveryDate)} · SO {d.order.docNo} · {d.lineCount} baris</span></span>}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex justify-end"><Button disabled={create.isPending || picked.length === 0} onClick={() => void submit()}>Buat pick list ({picked.length})</Button></div>
    </div>
  );
}

function PickDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { data: pl, isLoading, error } = usePickList(id);
  const canManage = useCan(P.picklist.manage);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'swap' | 'short'; line: PickLineDto } | null>(null);
  const act = useAction((x: { path: string; body?: object }) => api<PickListDto>(`/distribution/pick-lists/${id}/${x.path}`, { method: 'POST', body: x.body ?? {} }), INVALIDATE);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !pl) return <Alert>{error?.message ?? 'Pick list tidak ditemukan'}</Alert>;
  const run = async (path: string, body: object | undefined, done: (r: PickListDto) => string) => {
    setErr(null);
    setMsg(null);
    try {
      const r = await act.mutateAsync({ path, body });
      setMsg(done(r));
      setDialog(null);
    } catch (e) {
      setErr(e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : 'Gagal');
      throw e;
    }
  };
  const active = pl.status === 'OPEN' || pl.status === 'PICKING';
  const finished = (r: PickListDto) => (r.status === 'PICKED' ? `Semua baris selesai — ${r.deliveries.length} surat jalan siap muat.` : '');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" onClick={onBack}>‹ Semua pick list</Button>
        <span className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={() => window.print()}>Cetak</Button>
          {canManage && pl.status !== 'CANCELLED' ? (
            <Button variant="ghost" disabled={act.isPending} onClick={() => { if (window.confirm('Batalkan pick list? Barang di STAGING dikembalikan ke rak asal.')) void run('cancel', undefined, () => 'Pick list dibatalkan — barang kembali ke rak.').catch(() => undefined); }}>
              Batalkan
            </Button>
          ) : null}
        </span>
      </div>
      <section className="space-y-3 rounded-panel bg-surface p-5 print:p-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-lg font-medium">{pl.docNo}</h1>
          <DistStatus kind="pick" status={pl.status} />
          <span className="text-sm text-muted">Gudang {pl.warehouse.code} · {formatDateTime(pl.createdAt)} · {pl.createdBy}</span>
        </div>
        <p className="text-sm text-muted">Surat jalan: {pl.deliveries.map((d) => `${d.docNo} (${d.customer.name})`).join(' · ')}</p>
        {err ? <Alert>{err}</Alert> : null}
        {msg ? <Notice>{msg}</Notice> : null}
        <ul className="divide-y divide-border rounded-card border border-border" aria-label="Baris pick list">
          {pl.lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 text-sm" aria-label={`Baris ${l.lineNo} ${l.product.code}`}>
              <span className="w-24 shrink-0">
                <span className="block font-mono text-base font-medium">{l.location.code}</span>
                <span className="block text-xs text-muted">{l.batch.batchNo ?? 'tanpa batch'}{l.batch.expiryDate ? ` · ED ${day(l.batch.expiryDate)}` : ''}</span>
              </span>
              <span className="min-w-0 flex-1 basis-48">
                <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
                <span className="block text-xs text-muted">
                  {l.delivery.docNo}
                  {l.replaced ? ' · batch/rak diganti' : ''}
                  {l.reason ? ` · ${l.reason}` : ''}
                </span>
              </span>
              <span className="tabular text-right">
                <span className="block text-base font-medium">{formatQty(l.qtyBase)} {l.product.baseUom}</span>
                {l.status === 'SHORT' ? <span className="block text-xs text-warning">diambil {formatQty(l.pickedQtyBase)} · kurang {formatQty(l.shortQtyBase)}</span> : null}
              </span>
              {l.status === 'PENDING' && active && canManage ? (
                <span className="flex gap-1.5 print:hidden">
                  <Button className="h-11 px-5" disabled={act.isPending} aria-label={`Diambil baris ${l.lineNo}`} onClick={() => void run(`lines/${l.id}/pick`, undefined, finished).catch(() => undefined)}>Diambil</Button>
                  <Button variant="secondary" className="h-11" disabled={act.isPending} aria-label={`Ganti batch baris ${l.lineNo}`} onClick={() => setDialog({ kind: 'swap', line: l })}>Ganti</Button>
                  <Button variant="secondary" className="h-11" disabled={act.isPending} aria-label={`Kurang baris ${l.lineNo}`} onClick={() => setDialog({ kind: 'short', line: l })}>Kurang</Button>
                </span>
              ) : (
                <span className="w-28 text-right"><DistStatus kind="pickLine" status={l.status} /></span>
              )}
            </li>
          ))}
        </ul>
        {pl.status === 'PICKED' ? <p className="text-sm text-muted">Barang sudah di STAGING. Lanjutkan di <a className="text-primary hover:underline" href="/distribution/trips">Trip pengiriman</a>.</p> : null}
      </section>
      <Modal open={dialog?.kind === 'swap'} onClose={() => setDialog(null)} title="Ganti batch / rak">
        {dialog?.kind === 'swap' ? <SwapForm pickId={id} line={dialog.line} busy={act.isPending} onSubmit={(body) => run(`lines/${dialog.line.id}/swap`, body, () => `Baris ${dialog.line.lineNo} dipindah ke rak/batch pengganti — ambil dari sana.`)} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'short'} onClose={() => setDialog(null)} title="Barang kurang">
        {dialog?.kind === 'short' ? <ShortForm line={dialog.line} busy={act.isPending} onSubmit={(body) => run(`lines/${dialog.line.id}/short`, body, (r) => finished(r) || `Baris ${dialog.line.lineNo} ditandai kurang — qty surat jalan dikurangi.`)} /> : null}
      </Modal>
    </div>
  );
}

function SwapForm({ pickId, line, busy, onSubmit }: { pickId: string; line: PickLineDto; busy: boolean; onSubmit: (body: object) => Promise<void> }) {
  const uid = useId();
  const { data, isLoading } = usePickAlternatives(pickId, line.id);
  const [choice, setChoice] = useState('');
  const [reason, setReason] = useState('');
  const picked = data?.find((a) => `${a.locationId}|${a.batchId}` === choice);
  return (
    <div className="space-y-3 text-sm">
      <p>
        <span className="font-mono text-xs text-muted">{line.product.code}</span> {line.product.name} — perlu <strong>{formatQty(line.qtyBase)} {line.product.baseUom}</strong>, sekarang di {line.location.code} ({line.batch.batchNo ?? 'tanpa batch'}).
      </p>
      {isLoading ? <p className="text-muted">Memuat stok lain…</p> : null}
      {data && data.length === 0 ? <Alert>Tidak ada rak/batch lain yang masih tersedia untuk produk ini. Pakai &quot;Kurang&quot;.</Alert> : null}
      {data && data.length > 0 ? (
        <Dropdown
          label="Rak & batch pengganti"
          value={choice}
          onChange={setChoice}
          placeholder="Pilih pengganti"
          options={data.map((a) => ({ value: `${a.locationId}|${a.batchId}`, label: `${a.locationCode} · ${a.batchNo ?? 'tanpa batch'}`, description: `tersedia ${formatQty(a.availableBase)}${a.expiryDate ? ` · ED ${day(a.expiryDate)}` : ''}`, disabled: Number(a.availableBase) < Number(line.qtyBase) }))}
        />
      ) : null}
      <Field label="Alasan" htmlFor={`${uid}-r`} hint="Contoh: dus penyok, batch tidak ditemukan"><Input id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="flex justify-end">
        <Button disabled={busy || !picked || reason.trim().length < 3} onClick={() => void onSubmit({ locationId: picked!.locationId, batchId: picked!.batchId, reason }).catch(() => undefined)}>Ganti</Button>
      </div>
    </div>
  );
}

function ShortForm({ line, busy, onSubmit }: { line: PickLineDto; busy: boolean; onSubmit: (body: object) => Promise<void> }) {
  const uid = useId();
  const [qty, setQty] = useState('0');
  const [reason, setReason] = useState('');
  const valid = qty !== '' && Number(qty) >= 0 && Number(qty) < Number(line.qtyBase);
  return (
    <div className="space-y-3 text-sm">
      <p>
        <span className="font-mono text-xs text-muted">{line.product.code}</span> {line.product.name} — rencana <strong>{formatQty(line.qtyBase)} {line.product.baseUom}</strong> dari {line.location.code}. <Badge tone="warning">Qty surat jalan akan dikurangi</Badge>
      </p>
      <Field label={`Yang benar-benar diambil (${line.product.baseUom})`} htmlFor={`${uid}-q`} error={valid ? undefined : `Isi 0 sampai kurang dari ${formatQty(line.qtyBase)}`}>
        <Input id={`${uid}-q`} inputMode="decimal" className="tabular" value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      <Field label="Alasan" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="flex justify-end">
        <Button disabled={busy || !valid || reason.trim().length < 3} onClick={() => void onSubmit({ pickedQtyBase: qty, reason }).catch(() => undefined)}>Simpan</Button>
      </div>
    </div>
  );
}
