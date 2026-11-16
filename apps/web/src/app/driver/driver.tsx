'use client';

import type { StopCollectInput, StopConfirmInput, TripDto, TripExpenseInput, TripStopDto } from '@vantor/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { VantorSymbol } from '@/components/brand';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Modal, Notice } from '@/components/kit';
import { useMe } from '@/features/auth/use-me';
import { CollectForm, ExpenseForm, StopConfirmForm } from '@/features/distribution/stop-forms';
import { CashSummary, DistStatus, day, estimateInvoice, stopKindLabel } from '@/features/distribution/ui';
import { dismiss, enqueue, startQueue, useOnline, useQueue, type QueuedOp } from '@/features/driver/queue';
import { api, ApiError } from '@/lib/api';
import { formatQty, formatRupiah } from '@/lib/format';
import { AskAiButton } from '@/features/assistant/panel';

const CACHE = 'vantor.driver.trips';
const readCache = (): TripDto[] | undefined => {
  try {
    const raw = localStorage.getItem(CACHE);
    return raw ? (JSON.parse(raw) as TripDto[]) : undefined;
  } catch {
    return undefined;
  }
};

/** The driver's trips; the last answer is kept on the phone so the page still works without signal. */
function useDriverTrips() {
  return useQuery({
    queryKey: ['driver', 'trips'],
    queryFn: async () => {
      try {
        const trips = await api<TripDto[]>('/driver/trips');
        try {
          localStorage.setItem(CACHE, JSON.stringify(trips));
        } catch {
          /* storage full: just no offline copy */
        }
        return trips;
      } catch (e) {
        const cached = e instanceof ApiError ? undefined : readCache();
        if (cached) return cached;
        throw e;
      }
    },
    refetchInterval: 60_000,
    retry: false,
  });
}

type Sheet = { kind: 'confirm' | 'collect'; stop: TripStopDto } | { kind: 'expense' | 'depart' | 'return' } | null;

/**
 * /driver (spec m6 D10): phone-first, big buttons. Drop confirmations, collections and expenses go
 * through the offline queue (ADR-023); Berangkat & Pulang need a connection.
 */
export function DriverApp() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const online = useOnline();
  const queue = useQueue();
  const { data: trips, isLoading, error } = useDriverTrips();
  const [tripId, setTripId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => startQueue(() => void qc.invalidateQueries({ queryKey: ['driver'] })), [qc]);

  const trip = trips?.find((t) => t.id === tripId) ?? trips?.find((t) => t.status === 'DEPARTED') ?? trips?.[0];
  const waiting = (stopId: string, kind: QueuedOp['kind']) => queue.ops.some((o) => o.stopId === stopId && o.kind === kind && o.state === 'PENDING');

  const logout = async () => {
    if (queue.pending > 0 && !window.confirm(`${queue.pending} aksi belum terkirim dan akan tetap tersimpan di HP ini sampai Anda masuk lagi. Keluar?`)) return;
    try {
      localStorage.removeItem(CACHE); // customer addresses & phones stay off a shared phone
    } catch {
      /* ignore */
    }
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.clear();
    router.replace('/login');
  };
  /** Field actions never wait for the network: they are saved on the phone and sent when possible. */
  const queued = async (kind: QueuedOp['kind'], stop: TripStopDto | null, path: string, body: { clientOpId: string }, label: string) => {
    if (!trip) return;
    await enqueue({ id: body.clientOpId, tripId: trip.id, stopId: stop?.id ?? null, kind, path, body, label });
    setSheet(null);
    setErr(null);
    setMsg(navigator.onLine ? `${label} disimpan.` : `${label} disimpan di HP — dikirim saat ada sinyal.`);
  };
  /** Berangkat & Pulang move stock and money at once: online only. */
  const direct = async (path: string, body: object, done: string) => {
    if (!trip) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await api(`/driver/trips/${trip.id}/${path}`, { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['driver'] });
      setMsg(done);
      setSheet(null);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Tidak ada sinyal — langkah ini perlu koneksi. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col gap-3 bg-background p-3 pb-10">
      <header className="flex items-center gap-3 rounded-panel bg-surface px-4 py-3">
        <VantorSymbol height={20} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" data-testid="driver-name">{me?.fullName ?? '…'}</span>
          <span className="block text-xs text-muted">Halaman sopir</span>
        </span>
        <Badge tone={online ? 'success' : 'warning'}>{online ? 'Online' : 'Tanpa sinyal'}</Badge>
        <AskAiButton variant="link" />
        <button type="button" onClick={() => void logout()} className="text-[13px] text-primary hover:underline">Keluar</button>
      </header>

      {queue.pending > 0 ? (
        <div role="status" className="rounded-card bg-warning-soft px-4 py-3 text-sm text-warning">
          {queue.pending} aksi menunggu sinyal{queue.sending ? ' — sedang mengirim…' : ''}
        </div>
      ) : null}
      {queue.rejected.length > 0 ? (
        <section className="space-y-2 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger" aria-label="Aksi ditolak server">
          <p className="font-medium">Ditolak server — hubungi Dispatcher</p>
          {queue.rejected.map((o) => (
            <div key={o.id} className="flex items-start gap-2">
              <span className="min-w-0 flex-1">{o.label}: {o.error}</span>
              <button type="button" onClick={() => void dismiss(o.id)} className="shrink-0 underline">Hapus</button>
            </div>
          ))}
        </section>
      ) : null}
      {msg ? <Notice>{msg}</Notice> : null}
      {err ? <Alert>{err}</Alert> : null}
      {isLoading ? <p className="px-1 text-sm text-muted">Memuat trip…</p> : null}
      {error ? <Alert>{error instanceof ApiError ? error.message : 'Tidak bisa memuat trip (tidak ada sinyal).'}</Alert> : null}
      {trips && trips.length === 0 ? (
        <section className="rounded-panel bg-surface p-6 text-center">
          <p className="text-lg font-medium">Tidak ada trip untuk Anda</p>
          <p className="mt-1 text-sm text-muted">Trip muncul di sini setelah Dispatcher menjadwalkannya atas nama Anda.</p>
        </section>
      ) : null}

      {trips && trips.length > 1 ? (
        <nav className="flex gap-2 overflow-x-auto" aria-label="Trip saya">
          {trips.map((t) => (
            <button key={t.id} type="button" aria-current={t.id === trip?.id} onClick={() => setTripId(t.id)} className={`h-11 shrink-0 rounded-full px-4 text-sm font-medium ${t.id === trip?.id ? 'bg-primary text-primary-foreground' : 'bg-surface'}`}>
              {t.docNo.split('/').pop()} · {day(t.tripDate)}
            </button>
          ))}
        </nav>
      ) : null}

      {trip ? (
        <>
          <section className="space-y-2 rounded-panel bg-surface p-4" aria-label="Trip saya">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-base font-medium">{trip.docNo}</h1>
              <DistStatus kind="trip" status={trip.status} />
            </div>
            <p className="text-sm text-muted">{day(trip.tripDate)} · {trip.vehicle.plateNo}{trip.helper ? ` · kenek ${trip.helper.name}` : ''} · {trip.stops.length} drop</p>
            {trip.status === 'PLANNED' ? (
              <>
                <p className="text-sm">Uang jalan <strong className="tabular">{formatRupiah(trip.cashAdvance)}</strong> · muatan {formatQty(trip.load.cartons)} dus</p>
                <Button className="h-14 w-full text-base" disabled={!online} onClick={() => setSheet({ kind: 'depart' })}>Berangkat</Button>
                {!online ? <p className="text-xs text-muted">Berangkat perlu sinyal.</p> : null}
              </>
            ) : null}
            {trip.status === 'DEPARTED' ? (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" className="h-12" onClick={() => setSheet({ kind: 'expense' })}>+ Biaya</Button>
                <Button variant="secondary" className="h-12" disabled={!online || queue.pending > 0} onClick={() => setSheet({ kind: 'return' })}>Sudah pulang</Button>
              </div>
            ) : null}
            {trip.status === 'RETURNED' ? (
              <>
                <p className="text-sm">Serahkan uang ke kasir untuk menutup trip.</p>
                <Button variant="secondary" className="h-12 w-full" onClick={() => setSheet({ kind: 'expense' })}>+ Biaya</Button>
              </>
            ) : null}
          </section>

          <ol className="space-y-2" aria-label="Daftar drop">
            {trip.stops.map((s) => {
              const sent = waiting(s.id, 'STOP_CONFIRM');
              const canAct = trip.status === 'DEPARTED' && s.status === 'PENDING' && !sent;
              return (
                <li key={s.id} className="space-y-2 rounded-panel bg-surface p-4" aria-label={`Drop ${s.seq} ${s.partnerName}`}>
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-medium tabular">{s.seq}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{s.partnerName} {s.cod ? <Badge tone="warning">COD</Badge> : null}</span>
                      <span className="block text-xs text-muted">{stopKindLabel(s.kind)} · {s.docNo}</span>
                      {s.address ? <span className="block text-sm">{s.address}</span> : null}
                      {s.phone ? <a href={`tel:${s.phone.replace(/[^0-9+]/g, '')}`} className="text-sm text-primary underline">{s.phone}</a> : null}
                    </span>
                    {sent ? <Badge tone="warning">Menunggu sinyal</Badge> : <DistStatus kind="stop" status={s.status} />}
                  </div>
                  <p className="text-xs text-muted">
                    {s.kind === 'DELIVERY' ? s.lines.map((l) => `${l.product.name} ${formatQty(l.qty)} ${l.uomCode}`).join(' · ') : s.items.map((i) => `${i.label} ${formatQty(i.qty)} ${i.uom}`).join(' · ')}
                  </p>
                  {s.kind === 'DELIVERY' && s.status === 'PENDING' ? <p className="text-sm">Total {s.cod ? 'yang harus dibayar' : 'faktur'} ± <strong className="tabular">{formatRupiah(estimateInvoice(s, {}).toFixed(2))}</strong></p> : null}
                  {s.invoice ? <p className="text-sm">Faktur {s.invoice.docNo} · <span className="tabular">{formatRupiah(s.invoice.total)}</span></p> : null}
                  {canAct ? <Button className="h-14 w-full text-base" aria-label={`Konfirmasi ${s.partnerName}`} onClick={() => setSheet({ kind: 'confirm', stop: s })}>{s.kind === 'DELIVERY' ? 'Konfirmasi terima' : s.kind === 'TRANSFER' ? 'Serahkan' : 'Catat jemputan'}</Button> : null}
                  {trip.status === 'DEPARTED' && s.kind === 'DELIVERY' && s.openInvoices.length > 0 && !waiting(s.id, 'COLLECTION') ? (
                    <Button variant="secondary" className="h-12 w-full" aria-label={`Tagih ${s.partnerName}`} onClick={() => setSheet({ kind: 'collect', stop: s })}>
                      Tagih faktur ({formatRupiah(s.openInvoices.reduce((a, i) => a + Number(i.outstanding), 0).toFixed(2))})
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ol>

          {trip.status !== 'PLANNED' ? (
            <section className="space-y-2 rounded-panel bg-surface p-4" aria-label="Uang yang saya pegang">
              <h2 className="text-base font-medium">Uang yang saya pegang</h2>
              <CashSummary cash={trip.cash} />
              {trip.expenses.length ? <p className="text-xs text-muted">{trip.expenses.length} biaya dicatat.</p> : null}
            </section>
          ) : null}
        </>
      ) : null}

      <Modal open={sheet?.kind === 'confirm'} onClose={() => setSheet(null)} title={sheet?.kind === 'confirm' ? sheet.stop.partnerName : ''} wide>
        {sheet?.kind === 'confirm' && trip ? (
          <StopConfirmForm stop={sheet.stop} size="lg" withGps onSubmit={(p: StopConfirmInput) => queued('STOP_CONFIRM', sheet.stop, `/driver/trips/${trip.id}/stops/${sheet.stop.id}/confirm`, p as StopConfirmInput & { clientOpId: string }, `Konfirmasi ${sheet.stop.partnerName}`)} />
        ) : null}
      </Modal>
      <Modal open={sheet?.kind === 'collect'} onClose={() => setSheet(null)} title={sheet?.kind === 'collect' ? `Tagih · ${sheet.stop.partnerName}` : ''}>
        {sheet?.kind === 'collect' && trip ? (
          <CollectForm stop={sheet.stop} size="lg" onSubmit={(p: StopCollectInput) => queued('COLLECTION', sheet.stop, `/driver/trips/${trip.id}/stops/${sheet.stop.id}/collect`, p as StopCollectInput & { clientOpId: string }, `Tagihan ${sheet.stop.partnerName}`)} />
        ) : null}
      </Modal>
      <Modal open={sheet?.kind === 'expense'} onClose={() => setSheet(null)} title="Biaya perjalanan">
        {sheet?.kind === 'expense' && trip ? <ExpenseForm size="lg" onSubmit={(p: TripExpenseInput) => queued('EXPENSE', null, `/driver/trips/${trip.id}/expenses`, p as TripExpenseInput & { clientOpId: string }, 'Biaya')} /> : null}
      </Modal>
      <Modal open={sheet?.kind === 'depart' || sheet?.kind === 'return'} onClose={() => setSheet(null)} title={sheet?.kind === 'depart' ? 'Berangkat' : 'Sudah pulang'}>
        {(sheet?.kind === 'depart' || sheet?.kind === 'return') && trip ? (
          <KmSheet
            kind={sheet.kind}
            trip={trip}
            busy={busy}
            onSubmit={(km) => (sheet.kind === 'depart' ? direct('depart', { kmStart: km }, 'Selamat jalan — trip berangkat.') : direct('return', { kmEnd: km }, 'Trip pulang. Serahkan uang ke kasir.'))}
          />
        ) : null}
      </Modal>
    </div>
  );
}

function KmSheet({ kind, trip, busy, onSubmit }: { kind: 'depart' | 'return'; trip: TripDto; busy: boolean; onSubmit: (km: string) => Promise<void> }) {
  const uid = useId();
  const [km, setKm] = useState('');
  const pending = trip.stops.filter((s) => s.status === 'PENDING').length;
  return (
    <div className="space-y-3 text-sm">
      {kind === 'depart' ? (
        <p>Pastikan semua barang sudah dimuat. {Number(trip.cashAdvance) > 0 ? <>Anda menerima uang jalan <strong>{formatRupiah(trip.cashAdvance)}</strong>.</> : null}</p>
      ) : pending > 0 ? (
        <Alert>{pending} drop belum dikonfirmasi akan dicatat &quot;tidak dikunjungi&quot;.</Alert>
      ) : (
        <p>Semua drop sudah dikonfirmasi.</p>
      )}
      <Field label={kind === 'depart' ? 'Km awal (opsional)' : 'Km akhir (opsional)'} htmlFor={`${uid}-km`}><Input id={`${uid}-km`} inputMode="numeric" className="h-12 tabular" value={km} onChange={(e) => setKm(e.target.value)} /></Field>
      <Button className="h-14 w-full text-base" disabled={busy} onClick={() => void onSubmit(km)}>{busy ? 'Mengirim…' : kind === 'depart' ? 'Berangkat sekarang' : 'Ya, sudah pulang'}</Button>
    </div>
  );
}
