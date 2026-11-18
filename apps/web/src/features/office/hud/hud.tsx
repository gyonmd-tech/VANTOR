'use client';

import Link from 'next/link';
import { AiMark } from '@/components/brand';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  OFFICE_ROLES,
  OFFICE_ROOMS,
  OFFICE_ROUTINES,
  OFFICE_SIZE,
  officeLookColors,
  officeRole,
  shortRupiah,
  wibHour,
  type Narration,
  type OfficeFloor,
  type OfficeRole,
  type OfficeRoleId,
  type OfficeSceneState,
} from '@vantor/contracts';
import type { Positions } from '../scene/positions';
import type { OfficeQuality } from '../scene/office-canvas';
import './office-hud.css';

/** Class names of office-hud.css (`vo-` prefix keeps them to this page). */
const s: Record<string, string> = new Proxy({}, { get: (_, k) => `vo-${String(k)}` });

const FACE = [
  '..HHHH..',
  '.HHHHHH.',
  '.HSSSSH.',
  '.SKSSKS.',
  '.SSSSSS.',
  '..SMMS..',
  '.TTTTTT.',
  'TTTTTTTT',
];

/** 8×8 pixel portrait of a role (or the narrator robot). */
export function Portrait({ role, size }: { role: OfficeRole | null; size?: number }) {
  const pal = role
    ? (() => {
        const c = officeLookColors(role.look);
        return { H: c.hair, S: c.skin, K: '#1b1e26', M: '#b4553f', T: c.shirt };
      })()
    : { H: '#9aa3b5', S: '#c9d1e0', K: '#3ddcff', M: '#3ddcff', T: '#7c5cff' };
  return (
    <svg viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden width={size} height={size}>
      {FACE.flatMap((row, y) =>
        [...row].map((ch, x) =>
          ch === '.' ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width={1}
              height={1}
              fill={pal[ch as keyof typeof pal]}
            />
          ),
        ),
      )}
    </svg>
  );
}

const DEFAULT_STATUS: Record<OfficeRoleId, string> = {
  dir: 'Memantau omzet',
  pur: 'Memeriksa stok',
  fin: 'Cek piutang',
  kas: 'Melayani pembeli',
  gud: 'Menyusun rak',
  sop: 'Siap berangkat',
  sal: 'Di kantor',
  ops: 'Cek usulan min/max',
  adp: 'Mencatat SO',
  adm: 'Server normal',
  hrd: 'Cek kehadiran hari ini',
};

/** What a role is doing now: the player's last word, else its routine, else a default. */
export function roleStatus(id: OfficeRoleId, st: OfficeSceneState): string {
  const h = wibHour(st.at);
  if (id === 'ops' && h >= OFFICE_ROUTINES.meeting[0] && h < OFFICE_ROUTINES.meeting[1])
    return 'Memimpin rapat harian';
  if (id === 'sal' && h >= OFFICE_ROUTINES.salesOut[0] && h < OFFICE_ROUTINES.salesOut[1])
    return 'Kunjungan pelanggan';
  if (id === 'sop' && st.tripsOut > 0) return `Di jalan · ${st.tripsOut} trip`;
  if (id === 'adm' && h >= OFFICE_ROUTINES.backup) return 'Backup harian selesai';
  return st.status[id] ?? DEFAULT_STATUS[id];
}

/** Name tags + speech bubbles; positioned every frame by the scene (TagProjector). */
export function NameTags({
  tagEls,
  state,
  focus,
  onFocus,
  bubbleMs,
}: {
  tagEls: RefObject<Record<string, HTMLElement | null>>;
  state: OfficeSceneState;
  focus: OfficeRoleId | null;
  onFocus: (id: OfficeRoleId) => void;
  bubbleMs: number;
}) {
  const now = Date.parse(state.at);
  const latest = new Map<OfficeRoleId, string>();
  for (const b of state.bubbles) if (now - Date.parse(b.at) < bubbleMs) latest.set(b.role, b.text);
  return (
    <div className={s.tags}>
      {OFFICE_ROLES.map((r) => (
        <button
          key={r.id}
          type="button"
          ref={(el) => void (tagEls.current[r.id] = el)}
          className={`${s.tag} ${focus === r.id ? s.focus : ''}`}
          style={{ ['--c' as string]: r.color }}
          onClick={() => onFocus(r.id)}
          aria-label={`${r.label}: ${roleStatus(r.id, state)}`}
        >
          {latest.has(r.id) ? <span className={s.bubble}>{latest.get(r.id)}</span> : null}
          <b>{r.label}</b>
          <small>{roleStatus(r.id, state)}</small>
        </button>
      ))}
    </div>
  );
}

export function TopLeft({
  time,
  day,
  tag,
  quality,
  onQuality,
}: {
  time: string;
  day: string;
  tag: string | null;
  quality: OfficeQuality;
  onQuality: (q: OfficeQuality) => void;
}) {
  return (
    <div className={`${s.hud} ${s.panel} ${s.co}`}>
      <div className={s.clock} data-testid="office-hud-clock">
        {time}
      </div>
      <div>
        <b>PT Sumber Makmur</b>
        <small>
          {day}
          {tag ? ` · ${tag}` : ''}
        </small>
      </div>
      <div className={s.q} role="group" aria-label="Ketajaman gambar">
        {(
          [
            ['hd', 'HD'],
            ['halus', 'Halus'],
            ['retro', 'Retro'],
          ] as const
        ).map(([q, label]) => (
          <button key={q} type="button" aria-pressed={quality === q} onClick={() => onQuality(q)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** KPI chips; `ready` false (day not loaded / Live not connected yet) shows "–" instead of a misleading 0. */
export function Resources({ st, ready = true }: { st: OfficeSceneState; ready?: boolean }) {
  const k = st.kpi;
  const planned = Math.max(k?.tripsPlanned ?? 0, st.tripsDone + st.tripsOut);
  const items: [string, string, string, string, boolean][] = [
    ['Rp', 'Omzet', shortRupiah(k?.revenue ?? '0').replace('Rp ', ''), '#3ddc84', false],
    ['#', 'Struk', (k?.receipts ?? st.receiptsToday).toLocaleString('id-ID'), '#60a5fa', false],
    ['☰', 'Antre', String(st.queue), '#f87171', false],
    ['PO', 'PO', String(st.poPending), '#a78bfa', false],
    ['▶', 'Trip', `${st.tripsDone}/${planned}`, '#22d3ee', false],
    ['!', 'Stok kritis', String(st.critical), '#ff5d52', st.critical > 0],
  ];
  return (
    <div className={s.res} aria-label="Sumber daya">
      {items.map(([icon, label, value, color, bad]) => (
        <div key={label} className={`${s.chip} ${bad && ready ? s.bad : ''}`}>
          <i style={{ background: color }}>{icon}</i>
          <span>{label}</span>
          <b>{ready ? value : '–'}</b>
        </div>
      ))}
    </div>
  );
}

/** Day missions from the state (OF-R06: routines are marked by time, data missions by events). */
export function Quests({ st }: { st: OfficeSceneState }) {
  const h = wibHour(st.at);
  const planned = Math.max(st.kpi?.tripsPlanned ?? 0, st.tripsDone + st.tripsOut);
  const q: { text: string; state: 'done' | 'alert' | ''; progress?: number }[] = [
    { text: 'Rapat harian 09:00', state: h >= OFFICE_ROUTINES.meeting[1] ? 'done' : '' },
    {
      text: `Kirim trip grosir (${st.tripsDone}/${planned})`,
      state: planned > 0 && st.tripsDone >= planned ? 'done' : '',
      progress: planned ? st.tripsDone / planned : 0,
    },
    {
      text: st.grToday ? `Terima kiriman supplier (${st.grToday})` : 'Terima kiriman supplier',
      state: st.grToday > 0 ? 'done' : '',
    },
    {
      text: `PO menunggu persetujuan: ${st.poPending}`,
      state: st.poPending === 0 && h > 12 ? 'done' : '',
      progress: Math.min(1, st.poPending / 6),
    },
    {
      text: st.critical > 0 ? `${st.critical} produk gudang di bawah minimum` : 'Stok gudang aman',
      state: st.critical > 0 ? 'alert' : 'done',
    },
    { text: 'Setoran kas toko (21:30)', state: st.sessionsClosed > 0 ? 'done' : '' },
  ];
  return (
    <div className={`${s.hud} ${s.panel} ${s.quest}`}>
      <h2 className={s.title}>Misi hari ini</h2>
      <ul>
        {q.map((x) => (
          <li
            key={x.text.split(' (')[0]}
            className={x.state === 'done' ? s.done : x.state === 'alert' ? s.alert : ''}
          >
            <span>{x.text}</span>
            {x.progress !== undefined && x.state !== 'done' ? (
              <div className={s.bar}>
                <span style={{ width: `${Math.round(x.progress * 100)}%` }} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Roster({
  st,
  focus,
  onFocus,
}: {
  st: OfficeSceneState;
  focus: OfficeRoleId | null;
  onFocus: (id: OfficeRoleId | null) => void;
}) {
  return (
    <div className={`${s.hud} ${s.panel} ${s.roster}`} aria-label="Tim">
      <h2 className={s.title}>Tim</h2>
      {OFFICE_ROLES.map((r) => (
        <button
          key={r.id}
          type="button"
          className={s.rbtn}
          style={{ ['--c' as string]: r.color }}
          aria-pressed={focus === r.id}
          onClick={() => onFocus(focus === r.id ? null : r.id)}
        >
          <Portrait role={r} />
          <span>
            {r.label}
            <small>{roleStatus(r.id, st)}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

export function RoleCard({
  id,
  st,
  canOpen,
  onClose,
}: {
  id: OfficeRoleId;
  st: OfficeSceneState;
  canOpen: boolean;
  onClose: () => void;
}) {
  const r = officeRole(id);
  return (
    <div
      className={`${s.hud} ${s.panel} ${s.card}`}
      style={{ ['--c' as string]: r.color }}
      role="dialog"
      aria-label={r.label}
    >
      <Portrait role={r} />
      <div>
        <h3>{r.label}</h3>
        <p>{r.does}</p>
        <p className={s.now}>Sekarang: {roleStatus(id, st)}</p>
      </div>
      <div className={s.acts}>
        {canOpen ? (
          <Link href={r.link.path} className={s.btn}>
            Buka {r.link.label} ›
          </Link>
        ) : (
          <span className={s.now}>{r.link.label} — di luar hak akses Anda</span>
        )}
        <button type="button" className={`${s.btn} ${s.ghost}`} onClick={onClose}>
          Lihat semua
        </button>
      </div>
    </div>
  );
}

/** Narrator dialogue: types the current line out like a game. */
export function Narrator({ line, onAsk }: { line: Narration | null; onAsk?: () => void }) {
  const [shown, setShown] = useState(0);
  const text =
    line?.text ??
    'Selamat datang di kantor PT Sumber Makmur. Putar ulang sebuah hari atau pantau langsung.';
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      n = Math.min(text.length, n + 2);
      setShown(n);
      if (n >= text.length) clearInterval(t);
    }, 30);
    return () => clearInterval(t);
  }, [text]);
  const about = line?.role ? officeRole(line.role).label : null;
  return (
    <div className={`${s.hud} ${s.panel} ${s.dialog}`} aria-live="polite">
      <AiMark size={48} variant="dark" />
      <div>
        <div className={s.who}>Vantor AI · {about ? `tentang ${about}` : 'Narator'}</div>
        <p>
          <span>{text.slice(0, shown)}</span>
          <span className={s.caret} aria-hidden />
        </p>
      </div>
      {onAsk ? (
        <button type="button" className={s.ask} onClick={onAsk}>
          <AiMark size={20} />
          Tanya Vantor AI
        </button>
      ) : null}
    </div>
  );
}

const MINI_FLOOR: Record<OfficeFloor, string> = {
  concrete: '#7d848b',
  asphalt: '#3d424a',
  wood: '#9c7043',
  carpet: '#4f3f86',
  carpet2: '#5a6b86',
  tiles: '#d8d0c3',
  marble: '#e7e2d8',
  prayer: '#1f6f5c',
  rubber: '#33423c',
  cream: '#e9e0cc',
  smalltiles: '#dfe8f0',
};

/** Minimap: rooms and a dot per role (and the truck), redrawn a few times a second. */
export function Minimap({
  positionsRef,
  focus,
}: {
  positionsRef: RefObject<Positions>;
  focus: OfficeRoleId | null;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const S = 4;
    const draw = () => {
      const g = ref.current?.getContext('2d');
      if (!g) return;
      g.clearRect(0, 0, OFFICE_SIZE.w * S, OFFICE_SIZE.d * S);
      for (const r of OFFICE_ROOMS) {
        g.fillStyle = MINI_FLOOR[r.floor];
        g.fillRect(r.x * S, r.z * S, r.w * S, r.d * S);
      }
      const truck = positionsRef.current.truck;
      if (truck?.on) {
        g.fillStyle = '#d63b3b';
        g.fillRect((truck.p.x - 4) * S, (truck.p.z - 1.4) * S, 8 * S, 2.8 * S);
      }
      for (const r of OFFICE_ROLES) {
        const p = positionsRef.current[r.id];
        if (!p?.on) continue;
        const x = Math.round(p.p.x * S);
        const z = Math.round(p.p.z * S);
        g.fillStyle = '#07080d';
        g.fillRect(x - 3, z - 3, 7, 7);
        g.fillStyle = r.color;
        g.fillRect(x - 2, z - 2, 5, 5);
        if (focus === r.id) {
          g.strokeStyle = '#ffffff';
          g.strokeRect(x - 5.5, z - 5.5, 11, 11);
        }
      }
    };
    draw();
    const t = setInterval(draw, 250);
    return () => clearInterval(t);
  }, [positionsRef, focus]);
  return (
    <div className={`${s.hud} ${s.panel} ${s.mini}`}>
      <canvas
        ref={ref}
        width={OFFICE_SIZE.w * 4}
        height={OFFICE_SIZE.d * 4}
        aria-label="Minimap: ruangan dan posisi tiap peran"
      />
      <small>Minimap · titik = peran</small>
    </div>
  );
}

export const hudStyles = s;
