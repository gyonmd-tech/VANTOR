'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { P, type OfficeRoom } from '@vantor/contracts';
import { useHydrated, useMe } from '@/features/auth/use-me';
import type { OfficeQuality } from './scene/office-canvas';
import { SPEEDS, useOfficePlayer, useReplayDays, type PlayerMode, type Speed } from './player/use-office-player';

const clockFmt = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' });
const dayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// three.js + R3F load on this page only (ADR-033 §1).
const OfficeCanvas = dynamic(() => import('./scene/office-canvas').then((m) => m.OfficeCanvas), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center font-mono text-sm text-white/70">Memuat kantor…</div>,
});

const QUALITIES: [OfficeQuality, string][] = [
  ['hd', 'HD'],
  ['halus', 'Halus'],
  ['retro', 'Retro'],
];
const STORAGE = 'vantor.office.quality';

function webglOk(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** The newest day whose receipts reach half the median day (skips a day cut short). */
function latestFullDay(days: { date: string; receipts: number }[]): string | null {
  const open = days.filter((d) => d.receipts > 0);
  if (!open.length) return days.at(-1)?.date ?? null;
  const median = [...open].sort((a, b) => a.receipts - b.receipts)[Math.floor(open.length / 2)]!.receipts;
  return [...open].reverse().find((d) => d.receipts >= median / 2)?.date ?? open.at(-1)!.date;
}

/** The viewer's last choice; phones start on Halus (spec m9a O9). */
function storedQuality(): OfficeQuality {
  try {
    const q = localStorage.getItem(STORAGE);
    if (q === 'hd' || q === 'halus' || q === 'retro') return q;
  } catch {
    /* storage blocked */
  }
  return window.innerWidth < 900 ? 'halus' : 'hd';
}

/** Kantor 3D (M9a): the office built from the shared layout; HUD, people and replay come next. */
export function OfficeView() {
  const { data: me } = useMe();
  const hydrated = useHydrated();
  const [chosen, setChosen] = useState<OfficeQuality | null>(null);
  const [hover, setHover] = useState<OfficeRoom | null>(null);
  const [picked, setPicked] = useState<OfficeRoom | null>(null);
  // Browser-only facts, read once the page is hydrated (the server render shows the frame only).
  const env = useMemo(() => (hydrated ? { gl: webglOk(), reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches, quality: storedQuality() } : null), [hydrated]);
  const quality = chosen ?? env?.quality ?? 'hd';
  const gl = env?.gl ?? null;
  const reduced = env?.reduced ?? false;
  const choose = (q: OfficeQuality) => {
    setChosen(q);
    try {
      localStorage.setItem(STORAGE, q);
    } catch {
      /* ignore */
    }
  };
  const perms = new Set(me?.permissions ?? []);
  const allowed = perms.has(P.office.view);
  const [mode, setMode] = useState<PlayerMode>('replay');
  const [pickedDate, setDate] = useState<string | null>(null);
  const [pickedStore, setStore] = useState<string | null>(null);
  const [speed, setSpeed] = useState<Speed>(900);
  const [playing, setPlaying] = useState(true);
  const days = useReplayDays(allowed && mode === 'replay');
  // Default: the latest full day (a run stopped mid-day leaves a short last day), the first store.
  const date = pickedDate ?? latestFullDay(days.data?.days ?? []);
  const storeId = pickedStore ?? days.data?.stores[0]?.id ?? null;
  const player = useOfficePlayer({ mode, date, storeId, speed, playing });
  if (me && !allowed) {
    return <p className="rounded-2xl bg-surface p-6 text-sm text-muted">Kantor 3D hanya untuk Direktur, manajer, dan Admin.</p>;
  }
  const onRoom = (r: OfficeRoom | null, click: boolean) => {
    setHover(r);
    if (click) setPicked(r);
  };
  const link = picked?.link;
  const canOpen = !!link && perms.has(link.permission);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3 px-1">
        <div className="min-w-0 flex-[1_1_320px]">
          <p className="text-[13px] text-muted">Kantor 3D</p>
          <h1 className="text-[28px] leading-tight font-normal tracking-tight">PT Sumber Makmur</h1>
          <p className="mt-1 text-[13px] text-muted">Seret untuk memutar, scroll untuk zoom. Klik ruangan untuk membuka modulnya.</p>
        </div>
        <div role="group" aria-label="Ketajaman gambar" className="flex gap-1 rounded-full bg-surface p-1">
          {QUALITIES.map(([q, label]) => (
            <button
              key={q}
              type="button"
              aria-pressed={quality === q}
              onClick={() => choose(q)}
              className={`h-8 rounded-full px-3.5 text-[13px] font-medium ${quality === q ? 'bg-foreground text-background' : 'text-muted hover:text-foreground'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <div role="toolbar" aria-label="Kontrol putar" className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-2 text-[13px]">
        <div role="group" aria-label="Mode" className="flex gap-1 rounded-full bg-surface-2 p-1">
          {(
            [
              ['replay', '⟲ Replay'],
              ['live', '● Live'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`h-8 rounded-full px-3 font-medium ${mode === m ? 'bg-foreground text-background' : 'text-muted hover:text-foreground'}`}>
              {label}
            </button>
          ))}
        </div>
        {mode === 'replay' ? (
          <>
            <label className="flex items-center gap-1.5">
              <span className="text-muted">Tanggal</span>
              <select aria-label="Tanggal" value={date ?? ''} onChange={(e) => setDate(e.target.value)} className="h-9 rounded-lg bg-surface-2 px-2">
                {[...(days.data?.days ?? [])].reverse().map((d) => (
                  <option key={d.date} value={d.date}>
                    {dayFmt.format(new Date(`${d.date}T00:00:00Z`))}
                    {d.tag ? ` · ${d.tag}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-muted">Toko</span>
              <select aria-label="Toko" value={storeId ?? ''} onChange={(e) => setStore(e.target.value)} className="h-9 rounded-lg bg-surface-2 px-2">
                {(days.data?.stores ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Jeda' : 'Putar'} className="h-9 w-9 rounded-full bg-foreground text-background">
              {playing ? '⏸' : '▶'}
            </button>
            <div role="group" aria-label="Kecepatan" className="flex gap-1">
              {SPEEDS.map((v) => (
                <button key={v} type="button" aria-pressed={speed === v} onClick={() => setSpeed(v)} className={`h-8 rounded-lg px-2 tabular-nums ${speed === v ? 'bg-foreground text-background' : 'bg-surface-2 text-muted'}`}>
                  ×{v}
                </button>
              ))}
            </div>
            {player.range ? (
              <input
                type="range"
                aria-label="Jam"
                min={player.range[0]}
                max={player.range[1]}
                step={60_000}
                value={player.time}
                onChange={(e) => player.seek(Number(e.target.value))}
                className="min-w-[140px] flex-1 accent-foreground"
              />
            ) : null}
            <button type="button" disabled={!player.nextEventAt} onClick={() => player.nextEventAt && player.seek(player.nextEventAt - 60_000)} className="h-9 rounded-lg bg-surface-2 px-3 disabled:opacity-40">
              Kejadian berikutnya ›
            </button>
          </>
        ) : (
          <span className="flex items-center gap-2 px-2">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${player.connected ? 'bg-[#3ddc84]' : 'bg-muted'}`} />
            {player.connected ? 'Tersambung — kejadian tampil saat terjadi' : 'Menyambung…'}
          </span>
        )}
        <span className="ml-auto rounded-lg bg-surface-2 px-3 py-1.5 font-mono text-[15px] tabular-nums" data-testid="office-clock">
          {clockFmt.format(player.time)}
        </span>
      </div>

      <section aria-label="Kantor 3D" className="relative overflow-hidden rounded-[20px] bg-[#141a28] shadow-[0_30px_60px_-30px_rgba(8,10,18,0.8)]">
        <div className="relative aspect-[4/3] w-full touch-none md:aspect-[16/9]" data-testid="office-scene">
          {gl === false ? (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-white/80">Browser ini tidak mendukung WebGL — tampilan 3D tidak bisa dibuka.</div>
          ) : gl ? (
            <OfficeCanvas quality={quality} levels={player.state.racks} hover={hover?.id ?? null} onRoom={onRoom} reduced={reduced} stateRef={player.stateRef} />
          ) : null}
        </div>
        {hover && !picked ? (
          <div data-testid="office-hover" className="pointer-events-none absolute top-3 left-3 rounded-md bg-[rgba(13,16,25,0.88)] px-3 py-1.5 text-[13px] font-medium text-white">{hover.name}</div>
        ) : null}
        {picked ? (
          <div role="dialog" aria-label={picked.name} className="absolute bottom-3 left-1/2 flex w-[min(380px,calc(100%-24px))] -translate-x-1/2 flex-col gap-2 rounded-xl bg-[rgba(13,16,25,0.92)] p-3.5 text-white">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[16px] font-medium">{picked.name}</h2>
              <button type="button" onClick={() => setPicked(null)} className="text-[13px] text-white/70 hover:text-white" aria-label="Tutup">
                Tutup
              </button>
            </div>
            {link ? (
              canOpen ? (
                <Link href={link.path} className="self-start rounded-md bg-[#f2c230] px-3 py-1.5 text-[13px] font-semibold text-[#16181a]">
                  Buka {link.label} ›
                </Link>
              ) : (
                <p className="text-[13px] text-white/70">{link.label} — di luar hak akses Anda.</p>
              )
            ) : (
              <p className="text-[13px] text-white/70">Ruangan ini tidak punya halaman modul.</p>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
