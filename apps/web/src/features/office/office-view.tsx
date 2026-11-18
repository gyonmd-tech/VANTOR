'use client';

import clsx from 'clsx';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  NarratorQueue,
  OFFICE_THEME_IDS,
  OFFICE_THEMES,
  officeRole,
  P,
  type Narration,
  type OfficeEvent,
  type OfficeRoleId,
  type OfficeRoom,
  type OfficeThemeId,
} from '@vantor/contracts';
import { useHydrated, useMe } from '@/features/auth/use-me';
import { useAskAi } from '@/features/assistant/panel';
import { Dropdown } from '@/components/dropdown';
import { IconMaximize, IconMinimize, IconPause, IconPlay } from '@/components/icons';
import type { OfficeQuality } from './scene/office-canvas';
import type { Positions } from './scene/positions';
import {
  SPEEDS,
  useOfficePlayer,
  useReplayDays,
  type PlayerMode,
  type Speed,
} from './player/use-office-player';
import {
  hudStyles as s,
  Minimap,
  NameTags,
  Narrator,
  Quests,
  Resources,
  RoleCard,
  Roster,
} from './hud/hud';
import { useImmersive } from './use-immersive';

// three.js + R3F load on this page only (ADR-033 §1).
const OfficeCanvas = dynamic(() => import('./scene/office-canvas').then((m) => m.OfficeCanvas), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center text-sm text-white/70">Memuat kantor…</div>
  ),
});

const clockFmt = new Intl.DateTimeFormat('id-ID', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Jakarta',
});
const dayFmt = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const longDayFmt = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Jakarta',
});
const STORAGE = 'vantor.office.quality';
const THEME_STORAGE = 'vantor.office.theme';

/** The viewer's room theme (rooms & skins design); Modern by default. */
function storedTheme(): OfficeThemeId {
  try {
    const t = localStorage.getItem(THEME_STORAGE);
    if (t && (OFFICE_THEME_IDS as string[]).includes(t)) return t as OfficeThemeId;
  } catch {
    /* storage blocked */
  }
  return 'modern';
}
/** How long a speech bubble stays, in real time. */
const BUBBLE_MS = 3500;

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
  const median = [...open].sort((a, b) => a.receipts - b.receipts)[Math.floor(open.length / 2)]!
    .receipts;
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

/** Kantor 3D (M9a, ADR-033): the office, its people, and the game HUD over Replay or Live. */
export function OfficeView() {
  const { data: me } = useMe();
  const canAsk = me?.permissions.includes(P.assistant.use) ?? false;
  const askAi = useAskAi();
  const immersive = useImmersive();
  const hydrated = useHydrated();
  const perms = new Set(me?.permissions ?? []);
  const allowed = perms.has(P.office.view);

  const [chosen, setChosen] = useState<OfficeQuality | null>(null);
  const [chosenTheme, setChosenTheme] = useState<OfficeThemeId | null>(null);
  const [hover, setHover] = useState<OfficeRoom | null>(null);
  const [picked, setPicked] = useState<OfficeRoom | null>(null);
  const [focus, setFocus] = useState<OfficeRoleId | null>(null);
  const [mode, setMode] = useState<PlayerMode>('replay');
  const [pickedDate, setDate] = useState<string | null>(null);
  const [pickedStore, setStore] = useState<string | null>(null);
  const [speed, setSpeed] = useState<Speed>(900);
  const [playing, setPlaying] = useState(true);
  const [line, setLine] = useState<Narration | null>(null);

  // Browser-only facts, read once the page is hydrated (the server render shows the frame only).
  const env = useMemo(
    () =>
      hydrated
        ? {
            gl: webglOk(),
            reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
            quality: storedQuality(),
            theme: storedTheme(),
          }
        : null,
    [hydrated],
  );
  const quality = chosen ?? env?.quality ?? 'hd';
  const theme = chosenTheme ?? env?.theme ?? 'modern';
  const reduced = env?.reduced ?? false;

  const days = useReplayDays(allowed && mode === 'replay');
  const date = pickedDate ?? latestFullDay(days.data?.days ?? []);
  const storeId = pickedStore ?? days.data?.stores[0]?.id ?? null;

  // Narrator: template lines (Q4 C) paced so a fast replay stays readable.
  const queue = useRef(new NarratorQueue(3500, 6));
  const onApplied = useCallback((events: OfficeEvent[], reset: boolean) => {
    if (reset) queue.current.clear();
    for (const e of events) queue.current.offer(e);
  }, []);
  useEffect(() => {
    const t = setInterval(() => {
      const n = queue.current.take(performance.now());
      if (n) setLine(n);
    }, 250);
    return () => clearInterval(t);
  }, []);

  const player = useOfficePlayer({ mode, date, storeId, speed, playing, onApplied });
  const positionsRef = useRef<Positions>({});
  const focusRef = useRef<OfficeRoleId | null>(null);
  const tagEls = useRef<Record<string, HTMLElement | null>>({});
  useEffect(() => {
    focusRef.current = focus;
  }, [focus]);

  if (me && !allowed) {
    return (
      <p className="rounded-2xl bg-surface p-6 text-sm text-muted">
        Kantor 3D hanya untuk Direktur, manajer, dan Admin.
      </p>
    );
  }
  const choose = (q: OfficeQuality) => {
    setChosen(q);
    try {
      localStorage.setItem(STORAGE, q);
    } catch {
      /* ignore */
    }
  };
  const chooseTheme = (t: OfficeThemeId) => {
    setChosenTheme(t);
    try {
      localStorage.setItem(THEME_STORAGE, t);
    } catch {
      /* ignore */
    }
  };
  const onRoom = (r: OfficeRoom | null, click: boolean) => {
    setHover(r);
    if (click) {
      setPicked(r);
      if (r) setFocus(null);
    }
  };
  const pickRole = (id: OfficeRoleId | null) => {
    setFocus(id);
    setPicked(null);
  };
  const link = picked?.link;
  const st = player.state;
  const dayTag = days.data?.days.find((d) => d.date === date)?.tag ?? null;

  const imm = immersive.on;
  const ready = mode === 'live' ? player.connected : !!player.range;
  const dayOptions = [...(days.data?.days ?? [])].reverse().map((d) => ({
    value: d.date,
    label: `${dayFmt.format(new Date(`${d.date}T00:00:00Z`))}${d.tag ? ` · ${d.tag}` : ''}`,
  }));
  const storeOptions = (days.data?.stores ?? []).map((x) => ({ value: x.id, label: x.code }));

  return (
    <div
      className={clsx(
        'flex min-w-0 flex-col',
        imm ? 'fixed inset-0 z-40 bg-[#0d1019]' : 'gap-3 md:h-[calc(100dvh-3.75rem)]',
      )}
    >
      {imm ? null : (
        <header className="flex shrink-0 flex-wrap items-end gap-3 px-1">
          <div className="min-w-0 flex-[1_1_320px]">
            <p className="text-[13px] text-muted">Kantor 3D</p>
            <h1 className="text-2xl leading-8 font-semibold tracking-tight">PT Sumber Makmur</h1>
            <p className="mt-0.5 text-[13px] text-muted">
              Seret untuk memutar, scroll untuk zoom. Klik ruangan atau papan nama untuk membuka
              modulnya.
            </p>
          </div>
          <button
            type="button"
            onClick={immersive.enter}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[13px] font-medium text-primary-foreground"
          >
            <IconMaximize size={16} />
            Layar penuh
            <kbd className="font-mono text-[11px] text-white/60">F</kbd>
          </button>
        </header>
      )}

      <section aria-label="Kantor 3D" className={clsx(s.game, 'min-h-0 md:flex-1', imm && s.full)}>
        <div className={s.view} data-testid="office-scene">
          {env?.gl === false ? (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-white/80">
              Browser ini tidak mendukung WebGL — tampilan 3D tidak tersedia, angka & narator tetap
              berjalan.
            </div>
          ) : env?.gl ? (
            <OfficeCanvas
              theme={theme}
              quality={quality}
              levels={st.racks}
              hover={hover?.id ?? null}
              onRoom={onRoom}
              reduced={reduced}
              stateRef={player.stateRef}
              positionsRef={positionsRef}
              focusRef={focusRef}
              tagEls={tagEls}
            />
          ) : null}
          {env?.gl ? (
            <NameTags
              tagEls={tagEls}
              state={st}
              focus={focus}
              onFocus={pickRole}
              bubbleMs={BUBBLE_MS * (mode === 'replay' ? speed : 1)}
            />
          ) : null}
        </div>

        <div className={`${s.hud} ${s.top}`}>
          <div className={s.row}>
            {imm ? (
              <button type="button" onClick={immersive.leave} className={`${s.pill} ${s.exit}`}>
                <IconMinimize size={16} />
                Keluar layar penuh
                <kbd>Esc</kbd>
              </button>
            ) : null}
            <div className={`${s.pill} ${s.co}`}>
              <span className={s.clock} data-testid="office-clock">
                {clockFmt.format(player.time)}
              </span>
              <span className={s.sep} aria-hidden />
              <b>PT Sumber Makmur</b>
              <small>
                {player.time ? longDayFmt.format(player.time) : ''}
                {mode === 'replay' ? (dayTag ? ` · ${dayTag}` : '') : ' · Live'}
              </small>
            </div>
            <Resources st={st} ready={ready} />
            <div className={`${s.pill} ${s.q}`} role="group" aria-label="Ketajaman gambar">
              {(
                [
                  ['hd', 'HD'],
                  ['halus', 'Halus'],
                  ['retro', 'Retro'],
                ] as const
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  aria-pressed={quality === q}
                  onClick={() => choose(q)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div role="toolbar" aria-label="Kontrol putar" className={s.row}>
            <div role="group" aria-label="Mode" className={s.pill}>
              {(
                [
                  ['replay', 'Replay'],
                  ['live', 'Live'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={m === 'replay' ? s.lime : ''}
                >
                  {m === 'live' ? (
                    <span aria-hidden className={clsx(s.dot, player.connected && s.on)} />
                  ) : null}
                  {label}
                </button>
              ))}
            </div>
            {mode === 'replay' ? (
              <>
                <div className={`${s.pill} ${s.light}`}>
                  <Dropdown
                    label="Tanggal"
                    variant="filter"
                    prefix="Tanggal"
                    value={date ?? ''}
                    onChange={setDate}
                    options={dayOptions}
                    placeholder={days.isLoading ? 'Memuat…' : 'Belum ada data replay'}
                    disabled={!dayOptions.length}
                  />
                  <Dropdown
                    label="Toko"
                    variant="filter"
                    prefix="Toko"
                    value={storeId ?? ''}
                    onChange={setStore}
                    options={storeOptions}
                    placeholder="–"
                    disabled={!storeOptions.length}
                  />
                </div>
                <div className={`${s.pill} ${s.grow}`}>
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    aria-label={playing ? 'Jeda' : 'Putar'}
                    className={s.play}
                  >
                    {playing ? <IconPause size={14} /> : <IconPlay size={14} />}
                  </button>
                  <div role="group" aria-label="Kecepatan" className="flex">
                    {SPEEDS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={speed === v}
                        onClick={() => setSpeed(v)}
                      >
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
                      className={s.seek}
                    />
                  ) : (
                    <span className={s.seek} />
                  )}
                  <button
                    type="button"
                    disabled={!player.nextEventAt}
                    onClick={() => player.nextEventAt && player.seek(player.nextEventAt - 60_000)}
                    className={s.next}
                  >
                    Kejadian berikutnya ›
                  </button>
                </div>
              </>
            ) : (
              <div className={s.pill}>
                <span className="px-3 text-[13px]">
                  {player.connected ? 'Tersambung — kejadian tampil saat terjadi' : 'Menyambung…'}
                </span>
              </div>
            )}
          </div>
        </div>
        {hover && !picked && !focus ? (
          <div
            data-testid="office-hover"
            className="pointer-events-none absolute top-[76px] left-1/2 z-[4] -translate-x-1/2 rounded-md bg-[rgba(13,16,25,0.88)] px-3 py-1.5 text-[13px] text-white"
          >
            {hover.name}
          </div>
        ) : null}
        {focus ? (
          <RoleCard
            id={focus}
            st={st}
            canOpen={perms.has(officeRole(focus).link.permission)}
            onClose={() => setFocus(null)}
          />
        ) : null}
        {picked ? (
          <div
            role="dialog"
            aria-label={picked.name}
            className={`${s.hud} ${s.panel} ${s.card}`}
            style={{ ['--c' as string]: '#f2c230' }}
          >
            <div style={{ gridColumn: '1 / -1' }}>
              <h3>{picked.name}</h3>
            </div>
            <div className={s.acts}>
              {link ? (
                perms.has(link.permission) ? (
                  <Link href={link.path} className={s.btn}>
                    Buka {link.label} ›
                  </Link>
                ) : (
                  <span>{link.label} — di luar hak akses Anda</span>
                )
              ) : (
                <span>Ruangan ini tidak punya halaman modul.</span>
              )}
              <button
                type="button"
                className={`${s.btn} ${s.ghost}`}
                onClick={() => setPicked(null)}
              >
                Tutup
              </button>
            </div>
          </div>
        ) : null}

        <div className={s.low}>
          <Roster st={st} focus={focus} onFocus={pickRole} />
          <Quests st={st} />
          <Narrator line={line} onAsk={canAsk ? askAi.open : undefined} />
          <Minimap positionsRef={positionsRef} focus={focus} />
          <label className={`${s.pill} ${s.theme}`}>
            <span>Tema</span>
            <select
              value={theme}
              onChange={(e) => chooseTheme(e.target.value as OfficeThemeId)}
              aria-label="Tema ruangan"
            >
              {OFFICE_THEME_IDS.map((id) => (
                <option key={id} value={id}>
                  {OFFICE_THEMES[id].label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
    </div>
  );
}
