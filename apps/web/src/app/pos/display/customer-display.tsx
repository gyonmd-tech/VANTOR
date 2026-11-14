'use client';

import type { DisplayClaimDto, DisplaySnapshot } from '@vantor/contracts';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { VantorSymbol } from '@/components/brand';
import { displayChannel } from '@/features/pos/devices/display-feed';
import { formatQty, formatRupiah } from '@/lib/format';

const KEY = 'vantor.pos.display';
type Paired = { token: string; terminal: string; store: string };
const readPaired = (): Paired | null => {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as Paired) : null;
  } catch {
    return null;
  }
};

/**
 * What the shopper sees (spec m7c C4/C5): the cart as it is scanned, the total, then paid & change.
 * `?terminal=<id>` = a second window on the register PC (BroadcastChannel, works offline);
 * `?pair=<code>` = a separate tablet that claims a display token and polls the server.
 */
export function CustomerDisplay() {
  const params = useSearchParams();
  const terminal = params.get('terminal');
  const code = params.get('pair');
  const [snap, setSnap] = useState<DisplaySnapshot | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Second monitor on the same PC.
  useEffect(() => {
    if (!terminal || typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(displayChannel(terminal));
    ch.onmessage = (m: MessageEvent<{ type: string; snapshot?: DisplaySnapshot }>) => {
      if (m.data?.type === 'snapshot' && m.data.snapshot) setSnap(m.data.snapshot);
    };
    ch.postMessage({ type: 'hello' });
    return () => ch.close();
  }, [terminal]);

  // Paired tablet: claim once, then poll.
  useEffect(() => {
    if (terminal) return;
    let stop = false;
    let since = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async (p: Paired) => {
      try {
        const res = await fetch(`/api/v1/pos/display/current?since=${since}`, { headers: { 'x-display-token': p.token }, cache: 'no-store' });
        if (res.status === 403 || res.status === 401) {
          try {
            localStorage.removeItem(KEY);
          } catch {
            /* storage blocked */
          }
          setNote('Layar ini perlu dipasangkan ulang — buka "Layar pelanggan" di kasir untuk kode baru.');
          return;
        }
        if (res.ok) {
          const body = (await res.json()) as { version: number; snapshot: DisplaySnapshot | null };
          since = body.version;
          if (body.snapshot) setSnap(body.snapshot);
          setNote(null);
        }
      } catch {
        setNote('Menunggu koneksi kasir…');
      }
      if (!stop) timer = setTimeout(() => void poll(p), 700);
    };
    void (async () => {
      let p = readPaired();
      if (code) {
        const res = await fetch('/api/v1/pos/display/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
        if (!res.ok) {
          setNote('Kode tidak berlaku — minta kode baru di kasir.');
          return;
        }
        const c = (await res.json()) as DisplayClaimDto;
        p = { token: c.token, terminal: c.terminal.code, store: c.store };
        try {
          localStorage.setItem(KEY, JSON.stringify(p));
        } catch {
          /* storage blocked: works until reload */
        }
        window.history.replaceState(null, '', '/pos/display');
      }
      if (!p) {
        setNote('Layar belum dipasangkan. Di kasir: Layar pelanggan → pindai kode QR dengan perangkat ini.');
        return;
      }
      void poll(p);
    })();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [terminal, code]);

  const store = snap?.store ?? readPaired()?.store ?? '';
  return (
    <main className="flex min-h-dvh flex-col gap-4 bg-background p-4 lg:p-6">
      <header className="flex items-center gap-3">
        <VantorSymbol height={26} />
        <span className="text-xl font-semibold">{store || 'Vantor'}</span>
      </header>
      {note ? <p className="rounded-2xl bg-warning-soft px-4 py-3 text-warning">{note}</p> : null}
      {!snap || snap.state === 'IDLE' ? (
        <section className="flex flex-1 flex-col items-center justify-center gap-3 rounded-[28px] bg-primary text-primary-foreground">
          <p className="text-5xl font-light">Selamat datang</p>
          <p className="text-xl text-[#C7CBD4]">{snap?.message ?? store}</p>
        </section>
      ) : (
        <div className="grid flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(360px,520px)]">
          <section aria-label="Belanjaan" className="overflow-auto rounded-[28px] bg-surface p-5">
            <ul className="divide-y divide-surface-2">
              {[...snap.lines].reverse().map((l, i) => (
                <li key={`${l.name}-${i}`} className={`flex items-baseline justify-between gap-4 py-3 text-xl ${i === 0 ? 'font-semibold' : ''} ${l.isBonus ? 'text-success' : ''}`}>
                  <span className="min-w-0">
                    <span className="block truncate">{l.name}</span>
                    <span className="block text-base font-normal text-muted">
                      {formatQty(l.qty)} {l.uom.toLowerCase()}
                      {l.note ? ` · ${l.note}` : ''}
                    </span>
                  </span>
                  <span className="tabular whitespace-nowrap">{l.isBonus ? 'gratis' : formatRupiah(l.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Total" className="flex flex-col justify-end gap-4 rounded-[28px] bg-primary p-6 text-primary-foreground">
            {Number(snap.saving) > 0 ? (
              <p className="flex justify-between text-xl text-accent">
                <span>Anda hemat</span>
                <span className="tabular">{formatRupiah(snap.saving)}</span>
              </p>
            ) : null}
            <p className="text-lg text-[#C7CBD4]">Total</p>
            <p data-testid="display-total" className="tabular text-7xl leading-none font-light">
              {formatRupiah(snap.total)}
            </p>
            {snap.state === 'PAID' ? (
              <div className="space-y-2 rounded-2xl bg-accent p-4 text-accent-foreground">
                <p className="flex justify-between text-xl">
                  <span>Dibayar</span>
                  <span className="tabular">{formatRupiah(snap.paid ?? '0')}</span>
                </p>
                <p className="flex justify-between text-3xl font-semibold">
                  <span>Kembalian</span>
                  <span data-testid="display-change" className="tabular">
                    {formatRupiah(snap.change ?? '0')}
                  </span>
                </p>
                <p className="text-center text-lg">Terima kasih!</p>
              </div>
            ) : snap.state === 'PAY' ? (
              <p className="rounded-2xl bg-white/10 p-4 text-center text-xl">Silakan lakukan pembayaran</p>
            ) : null}
          </section>
        </div>
      )}
    </main>
  );
}
