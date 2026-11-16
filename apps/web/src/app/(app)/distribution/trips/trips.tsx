'use client';

import { EXPENSE_KINDS, P, type OfflineOpResult, type TripCandidateDto, type TripDto, type TripStopDto, type TripSummaryDto } from '@vantor/contracts';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, useMemo, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Pager, Panel } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { WarehouseSelect } from '@/features/inventory/ui';
import { distKeys, useConflicts, useEmployees, useOfficeCashAccounts, useTrip, useTripCandidates, useTrips, useVehicles } from '@/features/distribution/api';
import { CashSummary, DistStatus, day, statusOptions, stopKindLabel } from '@/features/distribution/ui';
import { CollectForm, ExpenseForm, StopConfirmForm } from '@/features/distribution/stop-forms';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatQty, formatRupiah } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

const INVALIDATE = [distKeys.all, ['sales'], ['inventory'], ['accounting'], ['approvals']];
const errText = (e: unknown) => (e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : 'Gagal');

/** Trips (spec m6 D3–D9): plan drops for a vehicle, depart, confirm on behalf of the driver, close. */
export function Trips() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const openId = params.get('id');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<TripDto | 'new' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.trip.manage);
  const { data, isLoading, error } = useTrips({ status: status || undefined, page });
  const open = (id: string | null) => router.push(id ? `${pathname}?id=${id}` : pathname);

  if (openId) return <TripDetail id={openId} onBack={() => open(null)} onEdit={setForm} editing={form} closeForm={() => setForm(null)} />;
  return (
    <>
      <PageHeader
        title="Trip pengiriman"
        description="Satu trip = satu armada + sopir membawa surat jalan siap muat, transfer ke toko, dan muatan balik (jemput retur / pembelian). Berangkat = stok keluar dari STAGING."
        actions={canManage ? <Button onClick={() => setForm('new')}>+ Buat trip</Button> : undefined}
      />
      <ListStrip page="trips" />
      {canManage ? <Conflicts /> : null}
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('trip')} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<TripSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada trip."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => open(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'd', header: 'Tanggal', render: (r) => day(r.tripDate) },
          { key: 'v', header: 'Armada & sopir', render: (r) => <span>{r.vehicle.plateNo}<span className="block text-xs text-muted">{r.driver.name}{r.helper ? ` + ${r.helper.name}` : ''}</span></span> },
          { key: 'l', header: 'Muatan', className: 'text-right', render: (r) => <span className="tabular">{formatQty(r.load.cartons)} dus{r.load.overCartons || r.load.overKg ? <span className="block text-xs text-warning">melebihi kapasitas</span> : null}</span> },
          { key: 'p', header: 'Drop', className: 'text-right', render: (r) => <span className="tabular">{r.doneCount} / {r.stopCount}</span> },
          { key: 'c', header: 'Wajib setor', className: 'text-right', render: (r) => <span className="tabular">{r.status === 'PLANNED' || r.status === 'CANCELLED' ? '—' : formatRupiah(r.expectedDeposit)}</span> },
          { key: 's', header: 'Status', render: (r) => <DistStatus kind="trip" status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={!!form} onClose={() => setForm(null)} title="Buat trip" wide>
        {form ? <TripForm trip={null} onDone={(t) => { setForm(null); setMessage(`${t.docNo} dibuat — ${t.stops.length} drop.`); open(t.id); }} /> : null}
      </Modal>
    </>
  );
}

/** ADR-023: field actions the server refused because they clash with what is already recorded. */
function Conflicts() {
  const { data } = useConflicts(true);
  const resolve = useAction((id: string) => api(`/distribution/offline-conflicts/${id}/resolve`, { method: 'POST' }), [distKeys.all]);
  if (!data || data.length === 0) return null;
  return (
    <Panel title={`Perlu dicek (${data.length})`} subtitle="Aksi dari HP sopir yang ditolak server karena bentrok (misalnya drop sudah dikonfirmasi orang lain). Periksa, lalu tandai selesai.">
      <ul className="divide-y divide-border text-sm" aria-label="Aksi perlu dicek">
        {data.map((c) => (
          <li key={c.clientOpId} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              <a href={`/distribution/trips?id=${c.trip.id}`} className="font-mono text-xs text-primary hover:underline">{c.trip.docNo}</a> · {c.summary}
              <span className="block text-xs text-muted">{c.user} · {formatDateTime(c.occurredAt)} · {c.error}</span>
            </span>
            <Button variant="secondary" disabled={resolve.isPending} onClick={() => resolve.mutate(c.clientOpId)}>Sudah dicek</Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function TripForm({ trip, onDone }: { trip: TripDto | null; onDone: (t: TripDto) => void }) {
  const uid = useId();
  const [warehouseId, setWarehouseId] = useState(trip?.warehouse.id ?? '');
  const [tripDate, setTripDate] = useState(trip?.tripDate ?? todayJakarta());
  const [vehicleId, setVehicleId] = useState(trip?.vehicle.id ?? '');
  const [driverId, setDriverId] = useState(trip?.driver.id ?? '');
  const [helperId, setHelperId] = useState(trip?.helper?.id ?? '');
  const [cashAdvance, setCashAdvance] = useState(trip ? String(Number(trip.cashAdvance)) : '');
  const [advanceAccountId, setAdvanceAccountId] = useState(trip?.advanceAccount?.id ?? '');
  const [notes, setNotes] = useState(trip?.notes ?? '');
  const [order, setOrder] = useState<string[]>(trip ? trip.stops.map((s) => `${s.kind}:${s.docId}`) : []);
  const [err, setErr] = useState<string | null>(null);
  const vehicles = useVehicles();
  const crew = useEmployees();
  const accounts = useOfficeCashAccounts();
  const cand = useTripCandidates(warehouseId, trip?.id);
  const save = useAction((body: object) => api<TripDto>(trip ? `/distribution/trips/${trip.id}` : '/distribution/trips', { method: trip ? 'PUT' : 'POST', body, query: trip ? { version: trip.version } : undefined }), INVALIDATE);

  // Documents already on this trip stay selectable while editing.
  const all = useMemo(() => {
    const m = new Map<string, TripCandidateDto>();
    for (const s of trip?.stops ?? []) m.set(`${s.kind}:${s.docId}`, { kind: s.kind, docId: s.docId, docNo: s.docNo, partnerName: s.partnerName, address: s.address, date: trip!.tripDate, cartons: s.load.cartons, kg: s.load.kg, cod: s.cod, note: null });
    for (const c of cand.data ?? []) m.set(`${c.kind}:${c.docId}`, c);
    return m;
  }, [cand.data, trip]);
  const selected = order.filter((k) => all.has(k));
  const vehicle = vehicles.data?.find((v) => v.id === vehicleId);
  const outbound = selected.map((k) => all.get(k)!).filter((c) => c.kind === 'DELIVERY' || c.kind === 'TRANSFER');
  const cartons = outbound.reduce((s, c) => s + Number(c.cartons), 0);
  const kg = outbound.reduce((s, c) => s + Number(c.kg), 0);
  const over = !!vehicle && ((Number(vehicle.capacityCartons) > 0 && cartons > Number(vehicle.capacityCartons)) || (Number(vehicle.capacityKg) > 0 && kg > Number(vehicle.capacityKg)));
  const toggle = (k: string) => setOrder((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]));
  const move = (k: string, d: -1 | 1) =>
    setOrder((o) => {
      const list = o.filter((x) => all.has(x));
      const i = list.indexOf(k);
      const j = i + d;
      if (i < 0 || j < 0 || j >= list.length) return o;
      [list[i], list[j]] = [list[j]!, list[i]!];
      return list;
    });
  const submit = async () => {
    setErr(null);
    try {
      onDone(await save.mutateAsync({ warehouseId, vehicleId, driverId, helperId, tripDate, cashAdvance, advanceAccountId, notes, stops: selected.map((k) => ({ kind: all.get(k)!.kind, docId: all.get(k)!.docId })) }));
    } catch (e) {
      setErr(errText(e));
    }
  };
  const crewOptions = (position: string) => (crew.data ?? []).filter((e) => e.isActive && e.position === position).map((e) => ({ value: e.id, label: e.name, description: `${e.code}${e.user ? ` · akun ${e.user.username}` : position === 'DRIVER' ? ' · tanpa akun' : ''}` }));
  return (
    <div className="space-y-3 text-sm">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {trip ? <Field label="Gudang asal" htmlFor={`${uid}-wh`}><Input id={`${uid}-wh`} value={trip.warehouse.code} readOnly /></Field> : <WarehouseSelect allowAll={false} label="Gudang asal" value={warehouseId} onChange={(v) => { setWarehouseId(v); setOrder([]); }} filter={(w) => w.accessible && !w.isStore} />}
        <DateInput label="Tanggal trip" value={tripDate} onChange={setTripDate} />
        <Dropdown label="Armada" value={vehicleId} onChange={setVehicleId} placeholder="Pilih armada" options={(vehicles.data ?? []).filter((v) => v.isActive).map((v) => ({ value: v.id, label: v.plateNo, description: `${v.code} · ${formatQty(v.capacityCartons)} dus · ${formatQty(v.capacityKg)} kg` }))} />
        <Dropdown label="Sopir" value={driverId} onChange={setDriverId} placeholder="Pilih sopir" options={crewOptions('DRIVER')} />
        <Dropdown label="Kenek" value={helperId} onChange={setHelperId} options={[{ value: '', label: 'Tanpa kenek' }, ...crewOptions('HELPER')]} />
        <Field label="Uang jalan (Rp)" htmlFor={`${uid}-adv`} hint="Dibayar dari kas kantor ke Kas Sopir saat berangkat"><Input id={`${uid}-adv`} inputMode="decimal" className="tabular" value={cashAdvance} onChange={(e) => setCashAdvance(e.target.value)} /></Field>
        {Number(cashAdvance) > 0 ? <Dropdown label="Rekening kas kantor" value={advanceAccountId} onChange={setAdvanceAccountId} placeholder="Pilih rekening" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.code, description: a.name }))} /> : null}
        <Field label="Catatan" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>

      <div>
        <p className="mb-1.5 text-[13px] font-medium">Dokumen yang bisa dibawa</p>
        {!warehouseId ? <p className="text-muted">Pilih gudang asal dulu.</p> : cand.isLoading ? <p className="text-muted">Memuat…</p> : all.size === 0 ? <p className="text-muted">Belum ada surat jalan siap muat, transfer disetujui, atau jemputan untuk gudang ini.</p> : null}
        {all.size > 0 ? (
          <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-card border border-border" aria-label="Dokumen yang bisa dibawa">
            {[...all.entries()].map(([k, c]) => (
              <li key={k} className="px-3 py-2">
                <Checkbox
                  checked={order.includes(k)}
                  onChange={() => toggle(k)}
                  label={<span><span className="font-mono text-xs font-medium">{c.docNo}</span> · {c.partnerName} {c.cod ? <Badge tone="warning">COD</Badge> : null}<span className="block text-xs text-muted">{stopKindLabel(c.kind)} · {formatQty(c.cartons)} dus · {formatQty(c.kg)} kg{c.address ? ` · ${c.address}` : ''}</span></span>}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {selected.length > 0 ? (
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Urutan drop ({selected.length})</p>
          <ol className="divide-y divide-border rounded-card border border-border" aria-label="Urutan drop">
            {selected.map((k, i) => {
              const c = all.get(k)!;
              return (
                <li key={k} className="flex items-center gap-2 px-3 py-2">
                  <span className="w-6 text-muted tabular">{i + 1}.</span>
                  <span className="min-w-0 flex-1 truncate"><span className="font-mono text-xs">{c.docNo}</span> · {c.partnerName}</span>
                  <Button variant="ghost" aria-label={`Naikkan ${c.docNo}`} disabled={i === 0} onClick={() => move(k, -1)}>↑</Button>
                  <Button variant="ghost" aria-label={`Turunkan ${c.docNo}`} disabled={i === selected.length - 1} onClick={() => move(k, 1)}>↓</Button>
                </li>
              );
            })}
          </ol>
          <p className={`mt-1.5 text-xs ${over ? 'text-warning' : 'text-muted'}`} role={over ? 'status' : undefined}>
            Muatan berangkat {formatQty(cartons.toFixed(2))} dus · {formatQty(kg.toFixed(2))} kg{vehicle ? ` dari kapasitas ${formatQty(vehicle.capacityCartons)} dus · ${formatQty(vehicle.capacityKg)} kg` : ''}
            {over ? ' — melebihi kapasitas armada (peringatan, tetap bisa disimpan).' : ''}
          </p>
        </div>
      ) : null}
      <div className="flex justify-end"><Button disabled={save.isPending || !warehouseId || !vehicleId || !driverId || selected.length === 0} onClick={() => void submit()}>{trip ? 'Simpan perubahan' : 'Buat trip'}</Button></div>
    </div>
  );
}

type Dialog = { kind: 'confirm' | 'collect'; stop: TripStopDto } | { kind: 'expense' | 'settle' | 'depart' | 'return' } | null;

function TripDetail({ id, onBack, onEdit, editing, closeForm }: { id: string; onBack: () => void; onEdit: (t: TripDto) => void; editing: TripDto | 'new' | null; closeForm: () => void }) {
  const { data: t, isLoading, error } = useTrip(id);
  const canManage = useCan(P.trip.manage);
  const canSettle = useCan(P.trip.settle);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const act = useAction((x: { path: string; body?: object }) => api<TripDto | OfflineOpResult>(`/distribution/trips/${id}/${x.path}`, { method: 'POST', body: x.body ?? {} }), INVALIDATE);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !t) return <Alert>{error?.message ?? 'Trip tidak ditemukan'}</Alert>;
  const run = async (path: string, body: object | undefined, done: string) => {
    setErr(null);
    setMsg(null);
    try {
      await act.mutateAsync({ path, body });
      setMsg(done);
      setDialog(null);
    } catch (e) {
      const text = errText(e);
      setErr(text);
      throw new Error(text);
    }
  };
  const pending = t.stops.filter((s) => s.status === 'PENDING').length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" onClick={onBack}>‹ Semua trip</Button>
        <span className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => window.print()}>Cetak</Button>
          {canManage && t.status === 'PLANNED' ? (
            <>
              <Button variant="secondary" onClick={() => onEdit(t)}>Ubah</Button>
              <Button variant="ghost" disabled={act.isPending} onClick={() => { if (window.confirm('Batalkan trip ini? Dokumennya bisa dimasukkan ke trip lain.')) void run('cancel', undefined, 'Trip dibatalkan.').catch(() => undefined); }}>Batalkan</Button>
              <Button onClick={() => setDialog({ kind: 'depart' })}>Berangkat</Button>
            </>
          ) : null}
          {canManage && t.status === 'DEPARTED' ? <Button onClick={() => setDialog({ kind: 'return' })}>Tandai pulang</Button> : null}
          {canSettle && t.status === 'RETURNED' ? <Button onClick={() => setDialog({ kind: 'settle' })}>Tutup trip</Button> : null}
        </span>
      </div>

      <section className="space-y-3 rounded-panel bg-surface p-5 print:p-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-lg font-medium">{t.docNo}</h1>
          <DistStatus kind="trip" status={t.status} />
          <span className="text-sm text-muted">{day(t.tripDate)} · gudang {t.warehouse.code}</span>
        </div>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex gap-2"><dt className="w-28 text-muted">Armada</dt><dd>{t.vehicle.plateNo} ({t.vehicle.code})</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-muted">Sopir</dt><dd>{t.driver.name}{t.driver.phone ? ` · ${t.driver.phone}` : ''} {t.driver.hasLogin ? null : <Badge tone="neutral">tanpa akun</Badge>}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-muted">Kenek</dt><dd>{t.helper?.name ?? '—'}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-muted">Km</dt><dd className="tabular">{t.kmStart ?? '—'} → {t.kmEnd ?? '—'}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-muted">Berangkat</dt><dd>{formatDateTime(t.departedAt)}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-muted">Pulang</dt><dd>{formatDateTime(t.returnedAt)}</dd></div>
        </dl>
        <p className={`text-sm ${t.load.overCartons || t.load.overKg ? 'text-warning' : 'text-muted'}`}>
          Muatan berangkat {formatQty(t.load.cartons)} dus · {formatQty(t.load.kg)} kg dari kapasitas {formatQty(t.vehicle.capacityCartons)} dus · {formatQty(t.vehicle.capacityKg)} kg
          {t.load.overCartons || t.load.overKg ? ' — melebihi kapasitas armada.' : ''}
        </p>
        {err ? <Alert>{err}</Alert> : null}
        {msg ? <Notice>{msg}</Notice> : null}

        <ol className="divide-y divide-border rounded-card border border-border" aria-label="Daftar drop">
          {t.stops.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-3 py-3 text-sm" aria-label={`Drop ${s.seq} ${s.docNo}`}>
              <span className="w-6 pt-0.5 text-muted tabular">{s.seq}.</span>
              <span className="min-w-0 flex-1 basis-56">
                <span className="font-medium">{s.partnerName}</span> {s.cod ? <Badge tone="warning">COD</Badge> : null}
                <span className="block text-xs text-muted">{stopKindLabel(s.kind)} · <span className="font-mono">{s.docNo}</span>{s.address ? ` · ${s.address}` : ''}{s.phone ? ` · ${s.phone}` : ''}</span>
                <span className="block text-xs text-muted">
                  {s.kind === 'DELIVERY' ? s.lines.map((l) => `${l.product.name} ${formatQty(s.status === 'PENDING' ? l.qty : l.qtyAccepted)}${s.status === 'PENDING' ? '' : `/${formatQty(l.qty)}`} ${l.uomCode}`).join(' · ') : (s.pickedUp ?? s.items).map((i) => `${i.label} ${formatQty(i.qty)}`).join(' · ')}
                </span>
                {s.status !== 'PENDING' ? (
                  <span className="block text-xs text-muted">
                    {s.receiverName ? `Penerima ${s.receiverName} · ` : ''}{s.confirmedVia === 'DISPATCHER' ? 'dikonfirmasi Dispatcher' : 'dikonfirmasi sopir'} {formatDateTime(s.confirmedAt)}{s.gps ? ` · GPS ${s.gps.lat}, ${s.gps.lng}${s.gps.accuracy !== null ? ` (±${s.gps.accuracy} m)` : ''}` : ' · tanpa lokasi'}
                    {s.reason ? ` · ${s.reason}` : ''}
                    {s.invoice ? ` · faktur ${s.invoice.docNo} ${formatRupiah(s.invoice.total)}` : ''}
                  </span>
                ) : null}
                {s.attachments.length ? (
                  <span className="mt-1 flex gap-2 print:hidden">
                    {s.attachments.map((a) => <a key={a.id} href={`/api/v1/distribution/attachments/${a.id}`} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">{a.kind === 'SIGNATURE' ? 'Tanda tangan' : 'Foto'} ›</a>)}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-1.5 print:hidden">
                <DistStatus kind="stop" status={s.status} />
                {canManage && t.status === 'DEPARTED' && s.status === 'PENDING' ? <Button variant="secondary" aria-label={`Konfirmasi drop ${s.docNo}`} onClick={() => setDialog({ kind: 'confirm', stop: s })}>Konfirmasi</Button> : null}
                {canManage && t.status === 'DEPARTED' && s.kind === 'DELIVERY' && s.openInvoices.length > 0 ? <Button variant="ghost" aria-label={`Tagih ${s.partnerName}`} onClick={() => setDialog({ kind: 'collect', stop: s })}>Tagih</Button> : null}
              </span>
            </li>
          ))}
        </ol>
        {t.status === 'DEPARTED' && pending > 0 && !t.driver.hasLogin ? <p className="text-xs text-muted">Sopir ini tidak punya akun — konfirmasi drop diisi di sini atas nama sopir.</p> : null}
      </section>

      {t.status !== 'PLANNED' && t.status !== 'CANCELLED' ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <Panel title="Biaya perjalanan" actions={canManage && (t.status === 'DEPARTED' || t.status === 'RETURNED') ? <Button variant="secondary" onClick={() => setDialog({ kind: 'expense' })}>+ Biaya</Button> : undefined}>
            {t.expenses.length === 0 ? <p className="text-sm text-muted">Belum ada biaya.</p> : null}
            <ul className="divide-y divide-border text-sm" aria-label="Biaya perjalanan">
              {t.expenses.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">{EXPENSE_KINDS[e.kind]}{e.notes ? ` — ${e.notes}` : ''}<span className="block text-xs text-muted">{e.createdBy} · {formatDateTime(e.occurredAt)}{e.attachmentId ? <> · <a href={`/api/v1/distribution/attachments/${e.attachmentId}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">struk ›</a></> : ' · tanpa foto struk'}</span></span>
                  <span className="tabular">{formatRupiah(e.amount)}</span>
                  <DistStatus kind="expense" status={e.status} />
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Uang yang dipegang sopir" subtitle={t.settlement ? `Ditutup ${day(t.settlement.settleDate)} oleh ${t.settlement.settledBy} · ${t.settlement.docNo}` : 'Wajib setor = uang jalan − biaya sah + tagihan tunai'}>
            <CashSummary cash={t.settlement ?? t.cash} />
            {t.collections.length ? (
              <ul className="divide-y divide-border text-sm" aria-label="Tagihan sopir">
                {t.collections.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-1.5"><span className="min-w-0 flex-1"><span className="font-mono text-xs">{c.receiptNo}</span> · {c.customer.name} {c.isCod ? <Badge tone="warning">COD</Badge> : null}</span><span className="text-xs text-muted">{c.method === 'GIRO' ? 'Giro' : 'Tunai'}</span><span className="tabular">{formatRupiah(c.amount)}</span></li>
                ))}
              </ul>
            ) : null}
            {t.settlement ? (
              <p className="text-sm">
                Setor aktual <strong className="tabular">{formatRupiah(t.settlement.actualDeposit)}</strong> ke {t.settlement.cashAccount.code}
                {Number(t.settlement.difference) !== 0 ? <> · selisih <span className={Number(t.settlement.difference) < 0 ? 'text-danger' : 'text-success'}>{formatRupiah(t.settlement.difference)}</span> ({Number(t.settlement.difference) < 0 ? 'Piutang Karyawan' : 'Pendapatan lain-lain'}) — {t.settlement.reason}</> : ' · pas'}
              </p>
            ) : null}
          </Panel>
        </div>
      ) : null}

      <Modal open={!!editing && editing !== 'new'} onClose={closeForm} title="Ubah trip" wide>
        {editing && editing !== 'new' ? <TripForm trip={editing} onDone={() => { closeForm(); setMsg('Trip diperbarui.'); }} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'depart' || dialog?.kind === 'return'} onClose={() => setDialog(null)} title={dialog?.kind === 'depart' ? 'Berangkat' : 'Tandai pulang'}>
        {dialog?.kind === 'depart' || dialog?.kind === 'return' ? <KmForm kind={dialog.kind} trip={t} busy={act.isPending} onSubmit={(km) => run(dialog.kind, dialog.kind === 'depart' ? { kmStart: km } : { kmEnd: km }, dialog.kind === 'depart' ? 'Trip berangkat — stok keluar dari STAGING, uang jalan dicatat.' : 'Trip pulang — barang yang tidak diterima kembali ke STAGING.')} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'confirm'} onClose={() => setDialog(null)} title={dialog?.kind === 'confirm' ? `Konfirmasi atas nama sopir · ${dialog.stop.docNo}` : ''} wide>
        {dialog?.kind === 'confirm' ? <StopConfirmForm stop={dialog.stop} busy={act.isPending} onSubmit={(p) => run(`stops/${dialog.stop.id}/confirm`, p, `Drop ${dialog.stop.docNo} dikonfirmasi.`)} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'collect'} onClose={() => setDialog(null)} title={dialog?.kind === 'collect' ? `Tagihan · ${dialog.stop.partnerName}` : ''}>
        {dialog?.kind === 'collect' ? <CollectForm stop={dialog.stop} busy={act.isPending} onSubmit={(p) => run(`stops/${dialog.stop.id}/collect`, p, 'Tagihan dicatat.')} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'expense'} onClose={() => setDialog(null)} title="Biaya perjalanan">
        {dialog?.kind === 'expense' ? <ExpenseForm busy={act.isPending} onSubmit={(p) => run('expenses', p, 'Biaya dicatat.')} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'settle'} onClose={() => setDialog(null)} title={`Tutup trip · ${t.docNo}`}>
        {dialog?.kind === 'settle' ? <SettleForm trip={t} busy={act.isPending} onSubmit={(p) => run('settle', p, 'Trip ditutup — setoran & biaya dijurnal.')} /> : null}
      </Modal>
    </div>
  );
}

function KmForm({ kind, trip, busy, onSubmit }: { kind: 'depart' | 'return'; trip: TripDto; busy: boolean; onSubmit: (km: string) => Promise<void> }) {
  const uid = useId();
  const [km, setKm] = useState('');
  const pending = trip.stops.filter((s) => s.status === 'PENDING').length;
  return (
    <div className="space-y-3 text-sm">
      {kind === 'depart' ? (
        <p>{trip.stops.length} drop. Semua surat jalan berangkat (stok keluar dari STAGING), transfer menjadi &quot;dalam perjalanan&quot;{Number(trip.cashAdvance) > 0 ? <>, dan uang jalan <strong>{formatRupiah(trip.cashAdvance)}</strong> pindah dari {trip.advanceAccount?.code} ke Kas Sopir</> : ''}.</p>
      ) : (
        <p>{pending > 0 ? <strong>{pending} drop belum dikonfirmasi akan ditandai &quot;tidak dikunjungi&quot;. </strong> : null}Barang yang tidak diterima pelanggan kembali ke STAGING.</p>
      )}
      <Field label={kind === 'depart' ? 'Km awal (opsional)' : 'Km akhir (opsional)'} htmlFor={`${uid}-km`}><Input id={`${uid}-km`} inputMode="numeric" className="tabular" value={km} onChange={(e) => setKm(e.target.value)} /></Field>
      <div className="flex justify-end"><Button disabled={busy} onClick={() => void onSubmit(km).catch(() => undefined)}>{kind === 'depart' ? 'Berangkat sekarang' : 'Trip sudah pulang'}</Button></div>
    </div>
  );
}

function SettleForm({ trip, busy, onSubmit }: { trip: TripDto; busy: boolean; onSubmit: (p: object) => Promise<void> }) {
  const uid = useId();
  const accounts = useOfficeCashAccounts();
  const due = Math.max(0, Number(trip.cash.expectedDeposit));
  const [cashAccountId, setCashAccountId] = useState(trip.advanceAccount?.id ?? '');
  const [settleDate, setSettleDate] = useState(todayJakarta());
  const [actual, setActual] = useState(String(due));
  const [reason, setReason] = useState('');
  const diff = Number(actual || 0) - due;
  const blocked = Number(trip.cash.expensePending) > 0;
  return (
    <div className="space-y-3 text-sm">
      <CashSummary cash={trip.cash} />
      {blocked ? <Alert>Masih ada biaya yang menunggu approval Manajer Operasional — trip belum bisa ditutup.</Alert> : null}
      {Number(trip.cash.expectedDeposit) < 0 ? <p className="text-muted">Biaya sah melebihi uang yang dipegang sopir: kantor mengganti {formatRupiah(String(-Number(trip.cash.expectedDeposit)))} dari rekening di bawah.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Dropdown label="Rekening penerima setoran" value={cashAccountId} onChange={setCashAccountId} placeholder="Pilih rekening" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.code, description: a.name }))} />
        <DateInput label="Tanggal setor" value={settleDate} onChange={setSettleDate} />
        <Field label="Setor aktual (Rp)" htmlFor={`${uid}-a`}><Input id={`${uid}-a`} inputMode="decimal" className="tabular" value={actual} onChange={(e) => setActual(e.target.value)} /></Field>
        {diff !== 0 ? <Field label={diff < 0 ? `Alasan kurang ${formatRupiah(String(-diff))}` : `Alasan lebih ${formatRupiah(String(diff))}`} htmlFor={`${uid}-r`} hint={diff < 0 ? 'Dicatat sebagai Piutang Karyawan' : 'Dicatat sebagai Pendapatan lain-lain'}><Input id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} /></Field> : null}
      </div>
      <div className="flex justify-end"><Button disabled={busy || blocked || !cashAccountId || (diff !== 0 && reason.trim().length < 3)} onClick={() => void onSubmit({ cashAccountId, settleDate, actualDeposit: actual || '0', reason: reason || null }).catch(() => undefined)}>Tutup trip</Button></div>
    </div>
  );
}
