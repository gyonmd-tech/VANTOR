'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { P, type OfficeRoom } from '@vantor/contracts';
import { useHydrated, useMe } from '@/features/auth/use-me';
import type { OfficeQuality } from './scene/office-canvas';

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
  if (me && !perms.has(P.office.view)) {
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

      <section aria-label="Kantor 3D" className="relative overflow-hidden rounded-[20px] bg-[#141a28] shadow-[0_30px_60px_-30px_rgba(8,10,18,0.8)]">
        <div className="relative aspect-[4/3] w-full touch-none md:aspect-[16/9]" data-testid="office-scene">
          {gl === false ? (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-white/80">Browser ini tidak mendukung WebGL — tampilan 3D tidak bisa dibuka.</div>
          ) : gl ? (
            <OfficeCanvas quality={quality} levels={{ A: 6, B: 6, C: 4 }} hover={hover?.id ?? null} onRoom={onRoom} reduced={reduced} />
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
