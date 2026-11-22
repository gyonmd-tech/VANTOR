'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EMPLOYMENT_TYPES, type DepartmentDto, type PositionDto } from '@vantor/contracts';
import { SearchInput } from '@/components/kit';
import { IconAlertCircle, IconArrowRight, IconBriefcase, IconBuilding, IconChevronDown, IconChevronRight, IconClock, IconColumns, IconExpand, IconFingerprint, IconMinimize, IconOrg, IconPeople, IconPlus, IconUserPlus } from '@/components/icons';
import { useEmployees, useHrLookups, type EmployeeRow } from '../data';
import { avatarColor, initialsOf } from '../format';
import { useHrDataSource } from '../preview';
import { KpiTile, PreviewBanner, Ring, Segmented, tone } from '../ui';

type Unit = DepartmentDto & {
  depth: number;
  people: EmployeeRow[];
  /** Everyone in this unit and below. */
  all: EmployeeRow[];
  seats: number;
  allSeats: number;
  head: EmployeeRow | null;
  children: Unit[];
  parent: Unit | null;
};
const W = 244;
const H = 138;
const GAP_X = 16;
const GAP_Y = 76;

const fill = (people: number, seats: number) => (seats ? Math.min(100, Math.round((people / seats) * 100)) : 100);
const tenureYears = (list: EmployeeRow[]) => (list.length ? list.reduce((a, e) => a + e.tenureMonths, 0) / list.length / 12 : 0);
const attendance = (list: EmployeeRow[]) => {
  const x = list.filter((e) => e.attendancePct !== null);
  return x.length ? x.reduce((a, e) => a + (e.attendancePct ?? 0), 0) / x.length : null;
};
const fmt1 = (n: number) => n.toFixed(1).replace('.', ',');

/**
 * HRD › Organisasi: the unit tree as a chart (zoom, collapse, hover to trace the reporting line) or
 * as a tree table, with the numbers HR plans with — seats filled, span of control, tenure,
 * attendance — and a unit panel with its head, supervisors, positions, sub-units and members.
 */
export function OrganisasiView() {
  const lookups = useHrLookups();
  const employees = useEmployees();
  const fromApi = useHrDataSource() === 'api';
  const L = lookups.data;
  const emps = useMemo(() => (employees.data ?? []).filter((e) => e.active), [employees.data]);
  const [mode, setMode] = useState<'bagan' | 'daftar'>('bagan');
  const [picked, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');

  const { roots, byId } = useMemo(() => {
    const byId = new Map<string, Unit>();
    for (const d of L?.departments ?? []) {
      const people = emps.filter((e) => e.departmentId === d.id);
      const seats = (L?.positions ?? []).filter((p) => p.departmentId === d.id).reduce((a, p) => a + p.seats, 0);
      byId.set(d.id, {
        ...d,
        depth: 0,
        people,
        all: [],
        seats,
        allSeats: 0,
        head: emps.find((e) => e.id === d.headEmployeeId) ?? null,
        children: [],
        parent: null,
      });
    }
    const roots: Unit[] = [];
    for (const u of byId.values()) {
      const p = u.parentId ? byId.get(u.parentId) : null;
      if (p) {
        p.children.push(u);
        u.parent = p;
      } else roots.push(u);
    }
    const walk = (u: Unit, d: number) => {
      u.depth = d;
      u.children.sort((a, b) => a.name.localeCompare(b.name));
      u.children.forEach((c) => walk(c, d + 1));
      u.all = [...u.people, ...u.children.flatMap((c) => c.all)];
      u.allSeats = u.seats + u.children.reduce((a, c) => a + c.allSeats, 0);
    };
    roots.forEach((r) => walk(r, 0));
    return { roots, byId };
  }, [L, emps]);

  // Default selection: the largest unit below the top (where most HR work is).
  const sel = picked && byId.has(picked) ? picked : ([...byId.values()].filter((u) => u.parent).sort((a, b) => b.all.length - a.all.length)[0]?.id ?? roots[0]?.id ?? null);
  const unit = sel ? (byId.get(sel) ?? null) : null;

  // Search: matching units stay bright; the rest dims.
  const needle = q.trim().toLowerCase();
  const matches = useMemo(() => new Set(needle ? [...byId.values()].filter((u) => `${u.name} ${u.head?.name ?? ''}`.toLowerCase().includes(needle)).map((u) => u.id) : []), [byId, needle]);

  // KPIs
  const positions = L?.positions ?? [];
  const leads = new Map<string, number>();
  for (const e of emps) if (e.supervisorId) leads.set(e.supervisorId, (leads.get(e.supervisorId) ?? 0) + 1);
  const spans = [...leads.values()];
  const totalSeats = positions.reduce((a, p) => a + p.seats, 0);
  const openSeats = positions.reduce((a, p) => a + Math.max(0, p.seats - emps.filter((e) => e.positionId === p.id).length), 0);
  const noHead = [...byId.values()].filter((u) => !u.head).length;
  // Without a supervisor, apart from the top unit (directors report to no one).
  const noLead = emps.filter((e) => !e.supervisorId && !!byId.get(e.departmentId)?.parent).length;
  const depth = Math.max(0, ...[...byId.values()].map((u) => u.depth)) + 1;
  const levels = new Set(positions.map((p) => p.level)).size;

  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="flex min-h-0 gap-4 xl:h-[calc(100dvh-2rem)]">
      <div className="flex min-w-0 flex-1 flex-col gap-3.5">
        <header className="flex flex-wrap items-center gap-2">
          <div className="mr-auto min-w-0">
            <p className="text-xs text-muted">HRD › Organisasi</p>
            <h1 className="text-[22px] leading-[30px] font-semibold">Organisasi</h1>
          </div>
          {fromApi ? null : <PreviewBanner />}
          <Link href="/hrd/karyawan/baru" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
            <IconUserPlus size={15} />
            Isi kursi kosong
          </Link>
        </header>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
          <KpiTile tone="ink" icon={<IconOrg size={14} />} label="Unit kerja" value={byId.size || '—'} footer={`${depth} tingkat · ${L?.branches.length ?? 0} cabang`} />
          <KpiTile tone="hr" icon={<IconBriefcase size={14} />} label="Jabatan" value={positions.length || '—'} footer={`dalam ${levels} level`} />
          <KpiTile tone="green" icon={<IconPeople size={14} />} label="Kursi terisi" value={`${fill(totalSeats - openSeats, totalSeats)}%`} unit={`${totalSeats - openSeats}/${totalSeats}`} aside={<Ring pct={fill(totalSeats - openSeats, totalSeats)} size={38} color={tone.lime} label="" />} footer={`${openSeats} kursi kosong`} />
          <KpiTile tone="blue" icon={<IconColumns size={14} />} label="Rentang kendali" value={spans.length ? fmt1(spans.reduce((a, b) => a + b, 0) / spans.length) : '—'} unit="orang / atasan" footer={spans.length ? `${leads.size} atasan · terbesar ${Math.max(...spans)} orang` : ''} />
          <KpiTile tone="red" icon={<IconAlertCircle size={14} />} label="Perlu dibenahi" value={openSeats + noHead + (noLead ? 1 : 0)} footer={`${noHead} unit tanpa kepala · ${noLead} tanpa atasan`} />
        </div>

        <section className="flex min-h-[520px] flex-1 flex-col overflow-hidden rounded-tile bg-surface ring-1 ring-border/40">
          <div className="flex flex-wrap items-center gap-2 border-b border-surface-2 px-3 py-2.5">
            <Segmented
              label="Tampilan organisasi"
              value={mode}
              onChange={setMode}
              options={[
                { key: 'bagan', label: 'Bagan' },
                { key: 'daftar', label: 'Daftar unit' },
              ]}
            />
            <SearchInput label="Cari unit" placeholder="Cari unit atau kepala unit" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && matches.size && setSel([...matches][0]!)} className="h-9 w-64 max-w-full" />
            {needle ? <span className="text-xs text-muted">{matches.size} unit cocok</span> : null}
            <span className="flex-1" />
            <ToolButton label={collapsed.size ? 'Buka semua' : 'Tutup semua'} onClick={() => setCollapsed(collapsed.size ? new Set() : new Set([...byId.values()].filter((u) => u.children.length && u.parent).map((u) => u.id)))} icon={collapsed.size ? <IconExpand size={15} /> : <IconMinimize size={15} />} />
          </div>
          {mode === 'bagan' ? <Chart roots={roots} sel={sel} hover={hover} setHover={setHover} onSelect={setSel} collapsed={collapsed} toggle={toggle} matches={needle ? matches : null} /> : <UnitTable roots={roots} sel={sel} onSelect={setSel} collapsed={collapsed} toggle={toggle} matches={needle ? matches : null} />}
        </section>
      </div>

      {unit ? <UnitPanel unit={unit} positions={positions.filter((p) => p.departmentId === unit.id)} leads={leads} onSelect={setSel} /> : null}
    </div>
  );
}

function ToolButton({ label, onClick, icon, active }: { label: string; onClick: () => void; icon?: ReactNode; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={clsx('inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition hover:-translate-y-px hover:shadow-card', active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface hover:border-neutral-dot')}>
      {icon}
      {label}
    </button>
  );
}

// ── Chart ─────────────────────────────────────────────────────────────────────────────────
type Pos = { x: number; y: number };
/** Tidy top-down layout: each parent sits centred over the span of its (visible) children. */
function layoutTree(roots: Unit[], collapsed: Set<string>) {
  const pos = new Map<string, Pos>();
  let cursor = 0;
  const place = (u: Unit): number => {
    const kids = collapsed.has(u.id) ? [] : u.children;
    const y = 24 + u.depth * (H + GAP_Y);
    if (!kids.length) {
      const x = cursor;
      cursor += W + GAP_X;
      pos.set(u.id, { x, y });
      return x;
    }
    const xs = kids.map(place);
    const x = (xs[0]! + xs[xs.length - 1]!) / 2;
    pos.set(u.id, { x, y });
    return x;
  };
  roots.forEach(place);
  const width = Math.max(W, cursor - GAP_X) + 48;
  const height = Math.max(...[...pos.values()].map((p) => p.y), 0) + H + 48;
  for (const p of pos.values()) p.x += 24;
  return { pos, width, height };
}

type View = { s: number; x: number; y: number };
const clampS = (v: number) => Math.min(1.6, Math.max(0.35, v));

/**
 * The org chart canvas: no scrollbars — drag the dotted background to pan, Ctrl/⌘ + wheel (or the
 * buttons) to zoom around the pointer, "Pas" to fit the whole tree. Hovering a unit lights up its
 * reporting line to the top and dims the rest.
 */
function Chart({ roots, sel, hover, setHover, onSelect, collapsed, toggle, matches }: { roots: Unit[]; sel: string | null; hover: string | null; setHover: (id: string | null) => void; onSelect: (id: string) => void; collapsed: Set<string>; toggle: (id: string) => void; matches: Set<string> | null }) {
  const box = useRef<HTMLDivElement>(null);
  const { pos, width, height } = useMemo(() => layoutTree(roots, collapsed), [roots, collapsed]);
  const [view, setView] = useState<View | null>(null); // null = fit
  const [size, setSize] = useState({ w: 1000, h: 600 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [grabbing, setGrabbing] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Fit by width (the tree reads top-down; if it is taller than the canvas you pan down).
  const fitS = clampS(Math.min(1.05, (size.w - 32) / width));
  const fitView: View = {
    s: fitS,
    x: (size.w - width * fitS) / 2,
    y: Math.max(16, (size.h - 60 - height * fitS) / 2),
  };
  const v = view ?? fitView;

  const zoomAt = (factor: number, mx: number, my: number) =>
    setView((cur) => {
      const c = cur ?? fitView;
      const s2 = clampS(c.s * factor);
      return { s: s2, x: mx - (mx - c.x) * (s2 / c.s), y: my - (my - c.y) * (s2 / c.s) };
    });
  // Wheel: Ctrl/⌘ zooms at the pointer, plain wheel pans (non-passive, so the page does not scroll).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0018), e.clientX - r.left, e.clientY - r.top);
      else
        setView((cur) => {
          const c = cur ?? fitView;
          return { ...c, x: c.x - e.deltaX, y: c.y - e.deltaY };
        });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // The reporting line of the hovered (or selected) unit lights up to the top.
  const focus = hover ?? sel;
  const line = new Set<string>();
  const all = new Map<string, Unit>();
  const index = (u: Unit) => {
    all.set(u.id, u);
    u.children.forEach(index);
  };
  roots.forEach(index);
  for (let u = focus ? all.get(focus) : undefined; u; u = u.parent ?? undefined) line.add(u.id);

  const links: { id: string; d: string; on: boolean; color: string }[] = [];
  for (const u of all.values()) {
    if (!u.parent || !pos.has(u.id) || !pos.has(u.parent.id)) continue;
    const a = pos.get(u.parent.id)!;
    const b = pos.get(u.id)!;
    const x1 = a.x + W / 2;
    const y1 = a.y + H + 12;
    const x2 = b.x + W / 2;
    const y2 = b.y;
    const mid = y1 + (y2 - y1) / 2;
    const r = Math.min(16, Math.abs(x2 - x1) / 2);
    const dir = x2 > x1 ? 1 : -1;
    const d = x1 === x2 ? `M${x1} ${y1} V${y2}` : `M${x1} ${y1} V${mid - r} Q${x1} ${mid} ${x1 + dir * r} ${mid} H${x2 - dir * r} Q${x2} ${mid} ${x2} ${mid + r} V${y2}`;
    links.push({ id: u.id, d, on: line.has(u.id), color: u.color });
  }
  const tip = hover ? all.get(hover) : undefined;
  const tipPos = tip ? pos.get(tip.id) : undefined;
  const btn = 'flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-background';

  return (
    <section aria-label="Bagan organisasi" className="relative min-h-0 flex-1 overflow-hidden">
      <div
        ref={box}
        className={clsx('absolute inset-0 overflow-hidden bg-background/40 [background-image:radial-gradient(color-mix(in_srgb,var(--color-neutral-dot)_70%,transparent)_1.2px,transparent_1.2px)] select-none', grabbing ? 'cursor-grabbing' : 'cursor-grab')}
        style={{
          backgroundSize: `${22 * v.s}px ${22 * v.s}px`,
          backgroundPosition: `${v.x}px ${v.y}px`,
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button,a')) return;
          drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y };
          setGrabbing(true);
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          setView({ s: v.s, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y });
        }}
        onPointerUp={() => ((drag.current = null), setGrabbing(false))}
        onPointerCancel={() => ((drag.current = null), setGrabbing(false))}
        onMouseLeave={() => setHover(null)}
      >
        <div className={clsx('absolute top-0 left-0 origin-top-left', !grabbing && 'transition-transform duration-200 ease-out')} style={{ width, height, transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})` }}>
          <svg className="absolute inset-0 overflow-visible" width={width} height={height} aria-hidden>
            <defs>
              <linearGradient id="org-line-on" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--color-primary)" />
                <stop offset="1" stopColor="var(--color-accent-hover)" />
              </linearGradient>
            </defs>
            {links.map((l) => (
              <path key={l.id} d={l.d} fill="none" stroke={l.on ? 'url(#org-line-on)' : 'var(--color-neutral-dot)'} strokeWidth={l.on ? 2.6 : 1.5} strokeDasharray={l.on ? undefined : '0'} opacity={focus && !l.on ? 0.4 : 1} strokeLinecap="round" className="transition-all duration-200" />
            ))}
            {links.map((l) => {
              const p = pos.get(l.id)!;
              return <circle key={`dot-${l.id}`} cx={p.x + W / 2} cy={p.y} r={l.on ? 4 : 3} fill={l.on ? 'var(--color-primary)' : 'var(--color-surface)'} stroke={l.on ? 'var(--color-surface)' : 'var(--color-neutral-dot)'} strokeWidth={1.5} className="transition-all duration-200" />;
            })}
          </svg>
          {[...all.values()].map((u) => {
            const p = pos.get(u.id);
            if (!p) return null;
            const dim = (matches && !matches.has(u.id)) || (hover && !line.has(u.id) && hover !== u.id);
            return <UnitCard key={u.id} u={u} x={p.x} y={p.y} selected={sel === u.id} dim={!!dim} onLine={line.has(u.id)} onSelect={onSelect} setHover={setHover} collapsed={collapsed.has(u.id)} toggle={toggle} />;
          })}
          {tip && tipPos && !grabbing ? <UnitTip u={tip} x={tipPos.x} y={tipPos.y + H + 14} /> : null}
        </div>
      </div>
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex items-end justify-between gap-2">
        <p className="pointer-events-auto flex flex-wrap gap-3 rounded-full bg-surface/95 px-3 py-1.5 text-[11px] text-muted shadow-card ring-1 ring-border/50 backdrop-blur">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 rounded bg-[linear-gradient(90deg,var(--color-primary),var(--color-accent-hover))]" />
            garis pelaporan
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#7DB213]" />
            kursi terisi
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#F2B93B]" />
            ada kursi kosong
          </span>
          <span className="hidden sm:inline">seret untuk menggeser · Ctrl + gulir untuk zoom</span>
        </p>
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-full bg-surface/95 p-1 shadow-card ring-1 ring-border/50 backdrop-blur" role="group" aria-label="Perbesar bagan">
          <button type="button" aria-label="Perkecil" onClick={() => zoomAt(1 / 1.2, size.w / 2, size.h / 2)} className={btn}>
            <span aria-hidden className="h-0.5 w-3 rounded bg-current" />
          </button>
          <button type="button" onClick={() => setView(null)} className="tabular h-8 min-w-[58px] rounded-full px-2 text-xs font-semibold transition hover:bg-background" title="Pas ke layar">
            {view === null ? 'Pas' : `${Math.round(v.s * 100)}%`}
          </button>
          <button type="button" aria-label="Perbesar" onClick={() => zoomAt(1.2, size.w / 2, size.h / 2)} className={btn}>
            <IconPlus size={14} />
          </button>
        </div>
      </div>
    </section>
  );
}

function UnitCard({ u, x, y, selected, dim, onLine, onSelect, setHover, collapsed, toggle }: { u: Unit; x: number; y: number; selected: boolean; dim: boolean; onLine: boolean; onSelect: (id: string) => void; setHover: (id: string | null) => void; collapsed: boolean; toggle: (id: string) => void }) {
  const open = Math.max(0, u.allSeats - u.all.length);
  const pct = fill(u.all.length, u.allSeats);
  const top = !u.parent;
  const mix = (Object.keys(EMPLOYMENT_TYPES) as (keyof typeof EMPLOYMENT_TYPES)[]).map((k, i) => ({
    k,
    n: u.all.filter((e) => e.employmentType === k).length,
    c: [tone.ink, tone.lime, tone.amber, tone.ai][i]!,
  }));
  const R = 17;
  const C = 2 * Math.PI * R;
  return (
    <div className="absolute" style={{ left: x, top: y, width: W }} onMouseEnter={() => setHover(u.id)}>
      <button
        type="button"
        onClick={() => onSelect(u.id)}
        aria-pressed={selected}
        data-testid="org-unit"
        className={clsx('group relative flex w-full cursor-pointer flex-col overflow-hidden rounded-[18px] text-left transition duration-200 hover:-translate-y-1', top ? 'bg-primary text-primary-foreground' : 'bg-surface', selected ? 'shadow-[0_0_0_2.5px_var(--color-accent-hover),0_16px_34px_rgb(15_20_27/0.18)]' : onLine ? 'shadow-[0_0_0_1.5px_var(--color-primary),0_10px_24px_rgb(15_20_27/0.12)]' : 'shadow-[0_1px_2px_rgb(15_20_27/0.08),0_6px_16px_rgb(15_20_27/0.07)] hover:shadow-[0_14px_30px_rgb(15_20_27/0.16)]', dim && 'opacity-50')}
        style={{ height: H }}
      >
        {/* Header: unit colour wash */}
        <span
          className="flex items-center gap-2 px-3.5 pt-3 pb-2"
          style={{
            background: top ? undefined : `linear-gradient(120deg, ${u.color}2E, ${u.color}08 70%)`,
          }}
        >
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/60" style={{ background: u.color }} />
          <span className="min-w-0 flex-1 truncate text-[15.5px] leading-5 font-semibold">{u.name}</span>
          <span className={clsx('shrink-0 rounded-full px-1.5 text-[10px] leading-4 font-medium', top ? 'bg-white/15 text-white/80' : 'bg-surface/80 text-muted')}>{top ? 'puncak' : `tingkat ${u.depth + 1}`}</span>
        </span>
        {/* Head + headcount donut */}
        <span className="flex items-center gap-2.5 px-3.5">
          {u.head ? (
            <span
              aria-hidden
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]"
              style={{
                background: avatarColor(u.head.name),
                boxShadow: `0 0 0 2px ${top ? '#0F141B' : 'var(--color-surface)'}, 0 0 0 4px ${u.color}`,
              }}
            >
              {initialsOf(u.head.name)}
            </span>
          ) : (
            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning ring-2 ring-dashed ring-warning/50">
              <IconUserPlus size={16} />
            </span>
          )}
          <span className="min-w-0 flex-1 text-[13px] leading-[17px]">
            <span className={clsx('block truncate font-semibold', !u.head && 'text-warning')}>{u.head ? u.head.name : 'Kepala belum ada'}</span>
            <span className={clsx('block truncate', top ? 'text-white/65' : 'text-muted')}>{u.head ? u.head.positionName : 'tetapkan di panel unit'}</span>
          </span>
          <span className="relative h-11 w-11 shrink-0" title={`${u.all.length} dari ${u.allSeats} kursi terisi`}>
            <svg viewBox="0 0 44 44" className="h-11 w-11 -rotate-90" aria-hidden>
              <circle cx="22" cy="22" r={R} fill="none" stroke={top ? 'rgb(255 255 255 / 0.15)' : 'var(--color-surface-2)'} strokeWidth="4.5" />
              <circle cx="22" cy="22" r={R} fill="none" stroke={open ? '#F2B93B' : top ? '#C6EA1E' : '#7DB213'} strokeWidth="4.5" strokeLinecap="round" strokeDasharray={`${(pct / 100) * C} ${C}`} className="transition-[stroke-dasharray] duration-700" />
            </svg>
            <span className="tabular absolute inset-0 flex flex-col items-center justify-center text-[13.5px] leading-3.5 font-bold">
              {u.all.length}
              <span className={clsx('text-[8px] font-medium', top ? 'text-white/60' : 'text-muted')}>/{u.allSeats || u.all.length}</span>
            </span>
          </span>
        </span>
        {/* Employment mix + status chips */}
        <span className="mt-auto flex items-center gap-2 px-3.5 pb-3">
          <span className="flex h-1.5 flex-1 gap-px overflow-hidden rounded-full" aria-hidden>
            {mix.map((m) =>
              m.n ? (
                <span
                  key={m.k}
                  style={{
                    width: `${(m.n / Math.max(1, u.all.length)) * 100}%`,
                    background: top && m.c === tone.ink ? '#FFFFFF' : m.c,
                  }}
                />
              ) : null,
            )}
          </span>
          {u.children.length ? <span className={clsx('shrink-0 text-[11.5px]', top ? 'text-white/70' : 'text-muted')}>{u.children.length} sub-unit</span> : null}
          {open ? <span className="shrink-0 rounded-full bg-warning px-1.5 text-[11px] leading-[18px] font-semibold text-white">{open} kosong</span> : null}
        </span>
      </button>
      {u.children.length ? (
        <button type="button" onClick={() => toggle(u.id)} aria-label={collapsed ? `Buka ${u.name}` : `Tutup ${u.name}`} className="absolute -bottom-3 left-1/2 z-[1] flex h-6 min-w-6 -translate-x-1/2 items-center justify-center gap-0.5 rounded-full bg-surface px-1.5 text-[10px] font-semibold text-muted shadow-card ring-1 ring-border transition hover:scale-110 hover:text-foreground hover:ring-neutral-dot">
          {collapsed ? (
            <>
              <IconPlus size={11} />
              {u.children.length}
            </>
          ) : (
            <IconChevronDown size={12} className="rotate-180" />
          )}
        </button>
      ) : null}
    </div>
  );
}

function UnitTip({ u, x, y }: { u: Unit; x: number; y: number }) {
  const types = (Object.keys(EMPLOYMENT_TYPES) as (keyof typeof EMPLOYMENT_TYPES)[]).map((k) => [EMPLOYMENT_TYPES[k], u.all.filter((e) => e.employmentType === k).length] as const).filter(([, n]) => n);
  const att = attendance(u.all);
  const branches = [...new Set(u.all.map((e) => e.branchCode))];
  return (
    <div className="pointer-events-none absolute z-20 w-[236px] rounded-xl bg-primary px-3 py-2.5 text-[11.5px] text-primary-foreground shadow-pop" style={{ left: x, top: y + 10 }}>
      <p className="mb-1 font-semibold">{u.name}</p>
      <p className="flex justify-between">
        <span className="text-white/70">Kursi terisi</span>
        <b className="tabular">{fill(u.all.length, u.allSeats)}%</b>
      </p>
      <p className="flex justify-between">
        <span className="text-white/70">Rata-rata masa kerja</span>
        <b className="tabular">{fmt1(tenureYears(u.all))} th</b>
      </p>
      {att !== null ? (
        <p className="flex justify-between">
          <span className="text-white/70">Kehadiran bulan ini</span>
          <b className="tabular">{fmt1(att)}%</b>
        </p>
      ) : null}
      <p className="flex justify-between">
        <span className="text-white/70">Cabang</span>
        <b className="truncate pl-2">{branches.join(' · ') || '—'}</b>
      </p>
      {types.length ? <p className="mt-1 border-t border-white/15 pt-1 text-white/70">{types.map(([l, n]) => `${n} ${l.toLowerCase()}`).join(' · ')}</p> : null}
    </div>
  );
}

// ── Tree table ────────────────────────────────────────────────────────────────────────────
function UnitTable({ roots, sel, onSelect, collapsed, toggle, matches }: { roots: Unit[]; sel: string | null; onSelect: (id: string) => void; collapsed: Set<string>; toggle: (id: string) => void; matches: Set<string> | null }) {
  const rows: Unit[] = [];
  const walk = (u: Unit) => {
    rows.push(u);
    if (!collapsed.has(u.id)) u.children.forEach(walk);
  };
  roots.forEach(walk);
  const maxPeople = Math.max(1, ...rows.map((u) => u.all.length));
  return (
    <section aria-label="Daftar unit" className="scroll-fancy min-h-0 flex-1 overflow-auto">
      <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[13px]">
        <thead className="sticky top-0 z-[1] text-left text-[11px] font-semibold text-muted">
          <tr className="bg-surface-2">
            {['UNIT', 'KEPALA', 'ORANG / KURSI', 'TERISI', 'KOSONG', 'MASA KERJA', 'KEHADIRAN', ''].map((h, i) => (
              <th key={h || i} className={clsx('bg-surface-2 px-3 py-2', i >= 3 && i <= 6 && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => {
            const open = Math.max(0, u.allSeats - u.all.length);
            const att = attendance(u.all);
            return (
              <tr key={u.id} onClick={() => onSelect(u.id)} className={clsx('group cursor-pointer transition-colors', sel === u.id ? 'bg-lime-tint shadow-[inset_3px_0_0_var(--accent-hover)]' : 'hover:bg-background hover:shadow-[inset_3px_0_0_var(--color-primary)]', matches && !matches.has(u.id) && 'opacity-40')}>
                <td className="border-t border-surface-2 py-2.5 pr-3" style={{ paddingLeft: 12 + u.depth * 22 }}>
                  <span className="flex items-center gap-2">
                    {u.children.length ? (
                      <button type="button" onClick={(ev) => (ev.stopPropagation(), toggle(u.id))} aria-label={collapsed.has(u.id) ? `Buka ${u.name}` : `Tutup ${u.name}`} className="flex h-5 w-5 items-center justify-center rounded-md text-muted transition hover:bg-surface-2 hover:text-foreground">
                        <IconChevronRight size={13} className={clsx('transition-transform', !collapsed.has(u.id) && 'rotate-90')} />
                      </button>
                    ) : (
                      <span className="w-5" />
                    )}
                    <span aria-hidden className="h-2.5 w-2.5 rounded-[4px]" style={{ background: u.color }} />
                    <span className="font-semibold">{u.name}</span>
                    {u.children.length ? <span className="text-[11px] text-muted">{u.children.length} sub-unit</span> : null}
                  </span>
                </td>
                <td className="border-t border-surface-2 px-3 py-2.5">
                  {u.head ? (
                    <span className="flex items-center gap-2">
                      <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full text-[9.5px] font-semibold text-[#0F141B]" style={{ background: avatarColor(u.head.name) }}>
                        {initialsOf(u.head.name)}
                      </span>
                      <span className="truncate">{u.head.name}</span>
                    </span>
                  ) : (
                    <span className="text-warning">belum ditetapkan</span>
                  )}
                </td>
                <td className="border-t border-surface-2 px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <span className="tabular w-14 text-right">
                      {u.all.length}
                      <span className="text-muted">/{u.allSeats || u.all.length}</span>
                    </span>
                    <span className="h-1.5 w-28 rounded-full bg-surface-2">
                      <span className="block h-full rounded-full bg-primary/70 transition-[width] duration-500 group-hover:bg-primary" style={{ width: `${(u.all.length / maxPeople) * 100}%` }} />
                    </span>
                  </span>
                </td>
                <td className={clsx('tabular border-t border-surface-2 px-3 py-2.5 text-right font-semibold', open ? 'text-warning' : 'text-success')}>{fill(u.all.length, u.allSeats)}%</td>
                <td className={clsx('tabular border-t border-surface-2 px-3 py-2.5 text-right', open && 'font-semibold text-warning')}>{open || '—'}</td>
                <td className="tabular border-t border-surface-2 px-3 py-2.5 text-right">{u.all.length ? `${fmt1(tenureYears(u.all))} th` : '—'}</td>
                <td className="tabular border-t border-surface-2 px-3 py-2.5 text-right">{attendance(u.all) === null ? '—' : `${fmt1(att!)}%`}</td>
                <td className="border-t border-surface-2 px-3 py-2.5 text-right">
                  <IconArrowRight size={14} className="ml-auto text-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// ── Unit panel ────────────────────────────────────────────────────────────────────────────
function UnitPanel({ unit, positions, leads, onSelect }: { unit: Unit; positions: PositionDto[]; leads: Map<string, number>; onSelect: (id: string) => void }) {
  const path: Unit[] = [];
  for (let u: Unit | null = unit; u; u = u.parent) path.unshift(u);
  const open = Math.max(0, unit.allSeats - unit.all.length);
  const att = attendance(unit.all);
  const supervisors = [...new Set(unit.people.map((e) => e.supervisorId).filter(Boolean) as string[])]
    .map((id) => unit.all.find((e) => e.id === id) ?? null)
    .filter((e): e is EmployeeRow => !!e && e.id !== unit.head?.id)
    .slice(0, 4);
  const types = (Object.keys(EMPLOYMENT_TYPES) as (keyof typeof EMPLOYMENT_TYPES)[]).map((k, i) => ({
    label: EMPLOYMENT_TYPES[k],
    value: unit.all.filter((e) => e.employmentType === k).length,
    color: [tone.ink, tone.lime, tone.amber, tone.ai][i]!,
  }));
  const men = unit.all.filter((e) => e.gender === 'L').length;
  return (
    <aside aria-label="Detail unit" className="fixed inset-y-3 right-3 z-40 flex w-[min(380px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)] xl:static xl:z-auto xl:w-[380px] xl:shrink-0">
      <div className="relative overflow-hidden border-b border-surface-2 px-[18px] pt-4 pb-3.5" style={{ background: `linear-gradient(160deg, ${unit.color}26, ${unit.color}0A)` }}>
        <nav aria-label="Jalur unit" className="flex flex-wrap items-center gap-0.5 text-[11px] text-muted">
          {path.map((u, i) => (
            <span key={u.id} className="flex items-center gap-0.5">
              {i ? <IconChevronRight size={11} /> : null}
              {u.id === unit.id ? (
                <span className="font-medium text-foreground">{u.name}</span>
              ) : (
                <button type="button" onClick={() => onSelect(u.id)} className="rounded px-0.5 hover:bg-surface/70 hover:text-foreground">
                  {u.name}
                </button>
              )}
            </span>
          ))}
        </nav>
        <h2 className="mt-1 flex items-center gap-2 text-lg font-semibold" data-testid="unit-name">
          <span aria-hidden className="h-3 w-3 rounded-[4px]" style={{ background: unit.color }} />
          {unit.name}
        </h2>
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          <PanelStat label="Orang" value={String(unit.all.length)} />
          <PanelStat label="Terisi" value={`${fill(unit.all.length, unit.allSeats)}%`} tone={open ? 'warn' : undefined} />
          <PanelStat label="Masa kerja" value={unit.all.length ? `${fmt1(tenureYears(unit.all))}th` : '—'} />
          <PanelStat label="Hadir" value={att === null ? '—' : `${Math.round(att)}%`} />
        </div>
      </div>

      <div className="scroll-fancy flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-[18px] py-4">
        <PanelSection title="Kepala unit" icon={<IconBuilding size={13} />}>
          {unit.head ? (
            <Person e={unit.head} badge="kepala" sub={`${unit.head.positionName} · ${leads.get(unit.head.id) ?? 0} orang langsung`} />
          ) : (
            <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-[12.5px] text-warning">
              <IconAlertCircle size={15} className="mt-px shrink-0" />
              Belum ada kepala unit — pengajuan anggotanya langsung masuk ke HR.
            </p>
          )}
          {supervisors.length ? (
            <div className="mt-1.5 flex flex-col gap-1">
              {supervisors.map((s) => (
                <Person key={s.id} e={s} badge="atasan" sub={`${s.positionName} · ${leads.get(s.id) ?? 0} orang`} />
              ))}
            </div>
          ) : null}
          <p className="mt-1.5 text-[11.5px] leading-4 text-muted">Atasan melihat jadwal, absen, dan pengajuan orang dalam cakupannya — tanpa data pribadi.</p>
        </PanelSection>

        <PanelSection title="Komposisi" icon={<IconPeople size={13} />}>
          <span className="flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={types.map((t) => `${t.label} ${t.value}`).join(', ')}>
            {types.map((t) =>
              t.value ? (
                <span
                  key={t.label}
                  title={`${t.label}: ${t.value}`}
                  className="transition-opacity hover:opacity-70"
                  style={{
                    width: `${(t.value / Math.max(1, unit.all.length)) * 100}%`,
                    background: t.color,
                  }}
                />
              ) : null,
            )}
          </span>
          <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            {types.map((t) => (
              <li key={t.label} className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: t.color }} />
                <span className="flex-1 text-muted">{t.label}</span>
                <b className="tabular">{t.value}</b>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between text-[11px] text-muted">
            <span>Laki-laki {men}</span>
            <span>Perempuan {unit.all.length - men}</span>
          </p>
          <span className="mt-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
            <span className="rounded-l-full bg-[#2F6FE4]" style={{ width: `${(men / Math.max(1, unit.all.length)) * 100}%` }} />
            <span className="flex-1 rounded-r-full bg-[#BE185D]" />
          </span>
        </PanelSection>

        <PanelSection title="Jabatan di unit ini" icon={<IconBriefcase size={13} />}>
          {positions.length === 0 ? <p className="text-xs text-muted">Belum ada jabatan langsung di unit ini.</p> : null}
          {positions.map((p) => {
            const have = unit.people.filter((e) => e.positionId === p.id).length;
            return (
              <div key={p.id} className="-mx-2 grid grid-cols-[1fr_auto_44px] items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] transition-colors hover:bg-background">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="block text-[11px] text-muted">level {p.level}</span>
                </span>
                <span className="flex max-w-[110px] flex-wrap justify-end gap-0.5" aria-hidden>
                  {Array.from({ length: Math.min(p.seats, 12) }, (_, i) => (
                    <span key={i} className={clsx('h-3.5 w-[7px] rounded-[2px]', i < have ? 'bg-accent-hover' : 'border-[1.5px] border-dashed border-warning')} />
                  ))}
                </span>
                <span className={clsx('tabular text-right font-semibold', have < p.seats && 'text-warning')}>
                  {have}/{p.seats}
                </span>
              </div>
            );
          })}
          {open ? (
            <Link href="/hrd/karyawan/baru" className="group mt-1 flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[12.5px] text-warning transition hover:brightness-95">
              <IconUserPlus size={15} />
              <span className="flex-1">{open} kursi kosong — isi lewat Karyawan baru</span>
              <IconArrowRight size={14} className="transition group-hover:translate-x-0.5" />
            </Link>
          ) : null}
        </PanelSection>

        {unit.children.length ? (
          <PanelSection title="Sub-unit" icon={<IconOrg size={13} />}>
            {unit.children.map((c) => (
              <button key={c.id} type="button" onClick={() => onSelect(c.id)} className="group -mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-background">
                <span aria-hidden className="h-2.5 w-2.5 rounded-[4px]" style={{ background: c.color }} />
                <span className="flex-1 font-medium">{c.name}</span>
                <span className="tabular text-xs text-muted">
                  {c.all.length}/{c.allSeats || c.all.length}
                </span>
                <IconChevronRight size={14} className="text-muted transition group-hover:translate-x-0.5" />
              </button>
            ))}
          </PanelSection>
        ) : null}

        <PanelSection title={`Anggota (${unit.people.length})`} icon={<IconFingerprint size={13} />}>
          <div className="flex flex-wrap gap-1">
            {unit.people.slice(0, 18).map((e) => (
              <Link key={e.id} href={`/hrd/karyawan?buka=${e.id}`} title={`${e.name} · ${e.positionName}`} className="flex h-8 w-8 items-center justify-center rounded-full text-[10px] font-semibold text-[#0F141B] ring-2 ring-surface transition hover:z-10 hover:-translate-y-0.5 hover:shadow-card" style={{ background: avatarColor(e.name) }}>
                {initialsOf(e.name)}
              </Link>
            ))}
            {unit.people.length > 18 ? <span className="flex h-8 items-center px-1.5 text-xs text-muted">+{unit.people.length - 18}</span> : null}
          </div>
          <Link href="/hrd/karyawan" className="group mt-1 inline-flex items-center gap-1 text-xs font-semibold text-foreground/80 hover:text-foreground">
            Lihat di Karyawan
            <IconArrowRight size={13} className="transition group-hover:translate-x-0.5" />
          </Link>
        </PanelSection>

        <p className="flex items-center gap-1.5 text-[11px] text-muted">
          <IconClock size={12} />
          Struktur diubah lewat Pengaturan HRD; perubahan tercatat di log audit.
        </p>
      </div>
    </aside>
  );
}

function PanelStat({ label, value, tone: t }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <div className="rounded-xl bg-surface/80 px-2 py-1.5 text-center transition hover:bg-surface">
      <p className={clsx('tabular text-[15px] leading-5 font-semibold', t === 'warn' && 'text-warning')}>{value}</p>
      <p className="text-[10.5px] text-muted">{label}</p>
    </div>
  );
}

function PanelSection({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
        {icon}
        {title}
      </p>
      {children}
    </div>
  );
}

function Person({ e, badge, sub }: { e: EmployeeRow; badge: string; sub: string }) {
  return (
    <Link href={`/hrd/karyawan?buka=${e.id}`} className="group flex items-center gap-2.5 rounded-xl bg-background px-2.5 py-2 transition hover:bg-surface-2">
      <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(e.name) }}>
        {initialsOf(e.name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{e.name}</span>
        <span className="block truncate text-[11px] text-muted">{sub}</span>
      </span>
      <span className={clsx('rounded-full px-2 py-0.5 text-[10.5px] font-semibold', badge === 'kepala' ? 'bg-primary text-primary-foreground' : 'bg-ai-soft text-ai-ink')}>{badge}</span>
      <IconArrowRight size={13} className="text-muted opacity-0 transition group-hover:opacity-100" />
    </Link>
  );
}
