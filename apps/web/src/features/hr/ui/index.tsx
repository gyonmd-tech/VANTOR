'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HR_DAY_STATUSES, type HrDayStatus, type HrRequestStatus } from '@vantor/contracts';
import { Badge, type Tone } from '@/components/ui';
import { IconCheck } from '@/components/icons';

/**
 * Shared building blocks of the HRD & Absensi screens (kanvas "Vantor M10 — HRD-1"): coloured KPI
 * tiles, tiny charts, status pills, switch, stepper, side panel, segmented control.
 */

// ── KPI tile ────────────────────────────────────────────────────────────────────────────────
export type TileTone = 'ink' | 'white' | 'green' | 'amber' | 'red' | 'blue' | 'hr' | 'lime';
const TILE: Record<TileTone, string> = {
  ink: 'bg-primary text-primary-foreground',
  white: 'bg-surface',
  green: 'bg-tint-green',
  amber: 'bg-tint-amber',
  red: 'bg-tint-red',
  blue: 'bg-tint-blue',
  hr: 'bg-hr-soft',
  lime: 'bg-accent text-accent-foreground',
};
const VALUE: Partial<Record<TileTone, string>> = { amber: 'text-warning', red: 'text-danger', blue: 'text-info' };

export function KpiTile({ label, value, unit, aside, footer, chart, tone = 'white', href, className, testId, icon }: { icon?: ReactNode; label: ReactNode; value: ReactNode; unit?: ReactNode; aside?: ReactNode; footer?: ReactNode; chart?: ReactNode; tone?: TileTone; href?: string; className?: string; testId?: string }) {
  const dark = tone === 'ink';
  const body = (
    <>
      <div className={clsx('flex items-start justify-between gap-2 text-xs', dark ? 'text-white/70' : 'text-muted')}>
        <span className="flex min-w-0 items-center gap-1.5">
          {icon ? <span className={clsx('flex h-6 w-6 shrink-0 items-center justify-center rounded-lg', dark ? 'bg-white/10 text-white' : 'bg-surface/70 text-foreground/70')}>{icon}</span> : null}
          <span className="truncate">{label}</span>
        </span>
        {aside}
        {href ? (
          <span aria-hidden className={clsx('-mr-1 flex h-6 w-6 shrink-0 translate-x-1 items-center justify-center rounded-full opacity-0 transition duration-200 group-hover:translate-x-0 group-hover:opacity-100', dark ? 'bg-white/10 text-white' : 'bg-surface text-foreground')}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </span>
        ) : null}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className={clsx('tabular text-[26px] leading-8 font-semibold', VALUE[tone])}>{value}</span>
        {unit ? <span className={clsx('text-xs', dark ? 'text-white/70' : 'text-muted')}>{unit}</span> : null}
      </div>
      {chart ? <div className="mt-auto pt-2">{chart}</div> : null}
      {footer ? <div className={clsx('mt-auto pt-1 text-[11px]', dark ? 'text-white/70' : 'text-muted')}>{footer}</div> : null}
    </>
  );
  const cls = clsx('flex min-h-[92px] flex-col rounded-card px-3.5 py-3', TILE[tone], className);
  return href ? (
    <Link href={href} className={clsx(cls, 'group transition duration-200 hover:-translate-y-0.5 hover:shadow-card focus-visible:-translate-y-0.5 motion-reduce:transform-none')} data-testid={testId}>
      {body}
    </Link>
  ) : (
    <div className={clsx(cls, 'group transition-shadow duration-200 hover:shadow-card')} data-testid={testId}>
      {body}
    </div>
  );
}

// ── Tiny charts (decorative; the numbers are always written next to them) ─────────────────
export function Sparkline({ values, color = 'var(--color-accent-hover)', fill = true, height = 28, className }: { values: number[]; color?: string; fill?: boolean; height?: number; className?: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 100 - ((v - min) / span) * 86 - 7] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={clsx('block w-full', className)} style={{ height }} aria-hidden>
      {fill ? <path d={`${line} L100 100 L0 100Z`} fill={color} opacity={0.18} /> : null}
      <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function MiniBars({ values, highlightLast = 0, color = 'var(--color-danger)', height = 30, labels }: { values: number[]; highlightLast?: number; color?: string; height?: number; labels?: string[] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="group/bars flex items-end gap-[3px]" style={{ height }} aria-hidden>
      {values.map((v, i) => (
        <span key={i} title={labels?.[i] ?? String(v)} className="flex-1 rounded-[3px] transition-[opacity,transform] duration-150 group-hover/bars:opacity-30! hover:scale-y-110 hover:opacity-100!" style={{ height: `${Math.max(4, (v / max) * 100)}%`, background: color, opacity: i >= values.length - highlightLast ? 1 : 0.28, transformOrigin: 'bottom' }} />
      ))}
    </div>
  );
}

export type Part = { label: string; value: number; color: string };
export function StackBar({ parts, height = 10, gap = 2 }: { parts: Part[]; height?: number; gap?: number }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div className="group/stack flex overflow-hidden rounded-full" style={{ height, gap }} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
      {parts.map((p) => (p.value ? <span key={p.label} title={`${p.label}: ${p.value}`} className="transition-opacity duration-150 group-hover/stack:opacity-40 hover:opacity-100!" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} /> : null))}
    </div>
  );
}

export function Donut({ parts, size = 88, thickness = 6, center }: { parts: Part[]; size?: number; thickness?: number; center?: ReactNode }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = 14;
  const C = 2 * Math.PI * r;
  const arcs = parts.reduce<{ p: Part; len: number; offset: number }[]>((out, p) => {
    const prev = out[out.length - 1];
    out.push({ p, len: (p.value / total) * C, offset: prev ? prev.offset + prev.len : 0 });
    return out;
  }, []);
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-surface-2)" strokeWidth={thickness} />
      {arcs.map(({ p, len, offset }) => (
        <circle key={p.label} cx="18" cy="18" r={r} fill="none" stroke={p.color} strokeWidth={thickness} strokeDasharray={`${Math.max(0, len - 0.5)} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 18 18)" />
      ))}
      {center !== undefined ? (
        <text x="18" y="20.5" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor">
          {center}
        </text>
      ) : null}
    </svg>
  );
}

export function Ring({ pct, size = 46, color = 'var(--color-accent-hover)', label }: { pct: number; size?: number; color?: string; label?: ReactNode }) {
  return (
    <Donut
      size={size}
      thickness={5}
      parts={[
        { label: 'terisi', value: Math.max(0, Math.min(100, pct)), color },
        { label: 'sisa', value: 100 - Math.max(0, Math.min(100, pct)), color: 'transparent' },
      ]}
      center={label ?? `${Math.round(pct)}%`}
    />
  );
}

// ── Status pills ────────────────────────────────────────────────────────────────────────────
const DAY_TONE: Record<HrDayStatus, Tone> = {
  HADIR: 'success',
  TERLAMBAT: 'warning',
  PULANG_CEPAT: 'warning',
  BERLANGSUNG: 'success',
  LUPA_PULANG: 'danger',
  BELUM_ABSEN: 'danger',
  BELUM_MULAI: 'neutral',
  ALPA: 'danger',
  CUTI: 'info',
  SAKIT: 'info',
  IZIN: 'info',
  LIBUR: 'neutral',
};
export function DayStatusPill({ status, lateMinutes }: { status: HrDayStatus; lateMinutes?: number }) {
  const text = status === 'TERLAMBAT' && lateMinutes ? `Telat ${lateMinutes} m` : HR_DAY_STATUSES[status];
  return <Badge tone={DAY_TONE[status]}>{text}</Badge>;
}
const REQ: Record<HrRequestStatus, [Tone, string]> = { MENUNGGU: ['warning', 'Menunggu'], DISETUJUI: ['success', 'Disetujui'], DITOLAK: ['danger', 'Ditolak'], DIBATALKAN: ['neutral', 'Dibatalkan'] };
export function RequestStatusPill({ status }: { status: HrRequestStatus }) {
  return <Badge tone={REQ[status][0]}>{REQ[status][1]}</Badge>;
}

// ── Controls ────────────────────────────────────────────────────────────────────────────────
export function Switch({ checked, onChange, label, disabled, size = 'md' }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; size?: 'sm' | 'md' }) {
  const s = size === 'sm' ? { w: 34, h: 20, k: 16 } : { w: 44, h: 26, k: 20 };
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={clsx('flex shrink-0 items-center rounded-full p-[3px] transition-colors disabled:cursor-not-allowed disabled:opacity-45', checked ? 'justify-end bg-primary' : 'justify-start bg-border')} style={{ width: s.w, height: s.h }}>
      <span className={clsx('rounded-full transition-colors', checked ? 'bg-accent' : 'bg-surface')} style={{ width: s.k, height: s.k }} />
    </button>
  );
}

export function Segmented<K extends string>({ value, onChange, options, label }: { value: K; onChange: (k: K) => void; options: { key: K; label: ReactNode }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-full bg-surface-2 p-[3px] text-xs font-medium">
      {options.map((o) => (
        <button key={o.key} type="button" role="tab" aria-selected={o.key === value} onClick={() => onChange(o.key)} className={clsx('rounded-full px-3.5 py-1.5', o.key === value ? 'bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.08)]' : 'text-muted hover:text-foreground')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type Step = { title: string; hint?: string; state: 'done' | 'now' | 'todo' | 'blocked' };
export function Stepper({ steps, orientation = 'vertical', onSelect }: { steps: Step[]; orientation?: 'vertical' | 'horizontal'; onSelect?: (index: number) => void }) {
  const dot = (s: Step, i: number) => (
    <span className={clsx('flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-xs font-bold', s.state === 'done' && 'bg-accent text-accent-foreground', s.state === 'now' && 'bg-primary text-primary-foreground ring-4 ring-primary/10', s.state === 'blocked' && 'bg-danger text-white ring-4 ring-danger/15', s.state === 'todo' && 'bg-surface-2 text-muted')} aria-hidden>
      {s.state === 'done' ? <IconCheck size={14} /> : i + 1}
    </span>
  );
  if (orientation === 'horizontal')
    return (
      <ol className="flex items-center gap-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex min-w-0 flex-1 items-center gap-2.5" aria-current={s.state === 'now' ? 'step' : undefined}>
            {dot(s, i)}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{s.title}</span>
              {s.hint ? <span className={clsx('block truncate text-[11.5px]', s.state === 'blocked' ? 'font-semibold text-danger' : 'text-muted')}>{s.hint}</span> : null}
            </span>
            {i < steps.length - 1 ? <span aria-hidden className={clsx('h-0.5 w-8 shrink-0', s.state === 'done' ? 'bg-accent' : 'bg-surface-2')} /> : null}
          </li>
        ))}
      </ol>
    );
  return (
    <ol>
      {steps.map((s, i) => (
        <li key={s.title} className="flex gap-2.5" aria-current={s.state === 'now' ? 'step' : undefined}>
          <span className="flex flex-col items-center">
            {dot(s, i)}
            {i < steps.length - 1 ? <span aria-hidden className={clsx('my-1 min-h-5 w-0.5 flex-1', s.state === 'done' ? 'bg-accent' : 'bg-surface-2')} /> : null}
          </span>
          {onSelect ? (
            <button type="button" onClick={() => onSelect(i)} className={clsx('pb-3.5 pt-0.5 text-left hover:underline', s.state === 'todo' && 'text-muted')}>
              <span className="block text-[13px] font-semibold">{s.title}</span>
              {s.hint ? <span className="block text-[11px] text-muted">{s.hint}</span> : null}
            </button>
          ) : (
            <span className={clsx('pb-3.5 pt-0.5', s.state === 'todo' && 'text-muted')}>
              <span className="block text-[13px] font-semibold">{s.title}</span>
              {s.hint ? <span className="block text-[11px] text-muted">{s.hint}</span> : null}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

// ── Layout pieces ───────────────────────────────────────────────────────────────────────────
/** Right-hand detail panel (desktop): tinted header, optional tabs, scrolling body, footer. */
export function SidePanel({ header, tabs, children, footer, label, className }: { header: ReactNode; tabs?: ReactNode; children: ReactNode; footer?: ReactNode; label: string; className?: string }) {
  return (
    <aside aria-label={label} className={clsx('flex min-h-0 flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]', className)}>
      <div className="shrink-0">{header}</div>
      {tabs ? <div className="shrink-0 border-b border-surface-2 px-3">{tabs}</div> : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-[18px] py-3.5">{children}</div>
      {footer ? <div className="shrink-0 border-t border-surface-2 px-[18px] py-3">{footer}</div> : null}
    </aside>
  );
}

/** Says out loud that the module runs on sample data (frontend phase, ADR-039). */
export function PreviewBanner() {
  return (
    <p className="flex items-center gap-2 rounded-full bg-ai-soft px-3 py-1.5 text-xs text-ai-ink" data-testid="hr-preview-banner">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-ai" />
      Pratinjau dengan data contoh — perubahan tidak disimpan ke server.
    </p>
  );
}

/** Placeholder for a page whose turn in the plan has not come yet. */
export function ComingSoon({ title, task, items }: { title: string; task: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[22px] leading-[30px] font-semibold">{title}</h1>
        <PreviewBanner />
      </div>
      <section className="rounded-tile bg-surface p-6">
        <p className="text-xs font-semibold tracking-wide text-hr">SEDANG DIBANGUN · {task}</p>
        <p className="mt-1 text-sm text-muted">Halaman ini menyusul sesuai rencana HRD-1. Isinya nanti:</p>
        <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2">
          {items.map((i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden className="text-accent-hover">
                •
              </span>
              {i}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export const tone = { hr: '#A16207', lime: '#7DB213', blue: '#2F6FE4', amber: '#F2B93B', red: '#D93A3A', green: '#1A8147', ai: '#4338CA', ink: '#0F141B', gray: '#B5B9C7' } as const;

// ── Tab strip with arrows (no sideways scrollbar) ──────────────────────────────────────────
/**
 * Tabs that do not fit scroll with the arrow buttons at either end (shown only when there is more
 * to see); the active tab is kept in view. The strip itself has no scrollbar.
 */
export function TabStrip<K extends string>({ tabs, value, onChange, label, className, size = 'sm' }: { tabs: { key: K; label: ReactNode; count?: number }[]; value: K; onChange: (k: K) => void; label: string; className?: string; size?: 'sm' | 'md' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  };
  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [value]);
  const go = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * Math.max(120, (ref.current?.clientWidth ?? 200) * 0.7), behavior: 'smooth' });
  const arrow = (dir: 1 | -1, show: boolean) => (
    <button type="button" tabIndex={-1} aria-label={dir < 0 ? 'Geser tab ke kiri' : 'Geser tab ke kanan'} onClick={() => go(dir)} className={clsx('absolute top-1/2 z-[2] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-foreground shadow-card ring-1 ring-border/70 transition duration-150 hover:bg-background', dir < 0 ? 'left-0' : 'right-0', show ? 'opacity-100' : 'pointer-events-none opacity-0')}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: dir < 0 ? 'rotate(180deg)' : undefined }} aria-hidden>
        <path d="m9 18 6-6-6-6" />
      </svg>
    </button>
  );
  return (
    <div className={clsx('relative', className)}>
      {arrow(-1, edge.left)}
      <span aria-hidden className={clsx('pointer-events-none absolute inset-y-0 left-0 z-[1] w-10 bg-gradient-to-r from-surface to-transparent transition-opacity', edge.left ? 'opacity-100' : 'opacity-0')} />
      <div ref={ref} role="tablist" aria-label={label} onScroll={update} className="scrollbar-none flex items-center gap-1 overflow-x-auto scroll-smooth">
        {tabs.map((t) => {
          const on = t.key === value;
          return (
            <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => onChange(t.key)} className={clsx('relative flex shrink-0 items-center gap-1.5 rounded-full whitespace-nowrap transition-colors duration-150', size === 'md' ? 'h-9 px-3.5 text-[13px]' : 'h-8 px-3 text-xs', on ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted hover:bg-background hover:text-foreground')}>
              {t.label}
              {t.count !== undefined ? <span className={clsx('tabular rounded-full px-1.5 text-[10.5px] leading-4', on ? 'bg-white/15 text-primary-foreground' : 'bg-surface-2 text-muted')}>{t.count}</span> : null}
            </button>
          );
        })}
      </div>
      <span aria-hidden className={clsx('pointer-events-none absolute inset-y-0 right-0 z-[1] w-10 bg-gradient-to-l from-surface to-transparent transition-opacity', edge.right ? 'opacity-100' : 'opacity-0')} />
      {arrow(1, edge.right)}
    </div>
  );
}

// ── Pagination ────────────────────────────────────────────────────────────────────────────
/** Pages to show: first, last, the current ±1, and "…" for the gaps (1 … 4 5 6 … 12). */
export function pageList(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  if (page <= 3) [2, 3, 4].forEach((n) => set.add(n));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((n) => set.add(n));
  const nums = [...set].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  nums.forEach((n, i) => {
    if (i && n - nums[i - 1]! > 1) out.push('…');
    out.push(n);
  });
  return out;
}

export function Pager({ page, pages, onPage, label = 'Halaman' }: { page: number; pages: number; onPage: (p: number) => void; label?: string }) {
  const btn = 'flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-semibold transition duration-150';
  return (
    <nav aria-label={label} className="flex items-center gap-1">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Halaman sebelumnya" className={clsx(btn, 'gap-1 pr-3 text-muted hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-35')}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m15 18-6-6 6-6" />
        </svg>
        <span className="hidden sm:inline">Sebelumnya</span>
      </button>
      {pageList(page, pages).map((n, i) =>
        n === '…' ? (
          <span key={`gap-${i}`} aria-hidden className="w-6 text-center text-xs text-muted">
            …
          </span>
        ) : (
          <button key={n} type="button" onClick={() => onPage(n)} aria-label={`Halaman ${n}`} aria-current={n === page ? 'page' : undefined} className={clsx(btn, 'tabular', n === page ? 'bg-primary text-primary-foreground shadow-card' : 'text-foreground/80 hover:-translate-y-px hover:bg-background hover:text-foreground')}>
            {n}
          </button>
        ),
      )}
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Halaman berikutnya" className={clsx(btn, 'gap-1 pl-3 text-muted hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-35')}>
        <span className="hidden sm:inline">Berikutnya</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
    </nav>
  );
}
