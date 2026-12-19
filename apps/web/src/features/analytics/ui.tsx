'use client';

import clsx from 'clsx';
import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AnalyticsMeta, AnalyticsQuery, TrendDto, TrendTopic } from '@vantor/contracts';
import { usePathname } from 'next/navigation';
import { useMe } from '@/features/auth/use-me';
import { ANALYTICS_PAGES } from '@/features/shell/nav';
import { api } from '@/lib/api';
import { formatRupiahShort } from '@/lib/format';

export type Period = NonNullable<AnalyticsQuery['period']>;
export const useAnalytics = <T,>(topic: string, q: AnalyticsQuery, enabled = true) =>
  useQuery({ queryKey: ['analytics', topic, q], queryFn: () => api<T>(`/analytics/${topic}`, { query: { period: q.period, ...(q.branch ? { branch: q.branch } : {}) } }), placeholderData: keepPreviousData, enabled, staleTime: 5 * 60_000 });
export const useTrend = (topic: TrendTopic, enabled = true) => useQuery({ queryKey: ['analytics', 'trend', topic], queryFn: () => api<TrendDto>('/analytics/trend', { query: { topic } }), enabled, staleTime: 5 * 60_000, retry: false });

export const rp = (n: number) => formatRupiahShort(String(Math.round(n)));
export const pct = (n: number | null | undefined, dp = 1) => (n === null || n === undefined ? '–' : `${n.toLocaleString('id-ID', { maximumFractionDigits: dp })}%`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;

/** "Data per 14 Nov 06.00" — when dbt last built the marts (DP-R03). */
export function Freshness({ meta }: { meta?: AnalyticsMeta }) {
  const at = meta?.refreshedAt ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(meta.refreshedAt)) : null;
  if (!meta) return <span className="inline-flex items-center rounded-full bg-surface px-2.5 py-1 text-xs text-muted">Memuat data…</span>;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-xs">
      <span className={clsx('h-1.5 w-1.5 rounded-full', at ? 'bg-success-dot' : 'bg-warning-dot')} aria-hidden />
      {at ? `Data per ${at}` : 'Belum ada data analitik — jalankan dbt'}
    </span>
  );
}

export function PeriodSwitch({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const items: [Period, string][] = [
    ['30d', '30 hari'],
    ['quarter', 'Kuartal'],
    ['12m', '12 bulan'],
  ];
  return (
    <div role="group" aria-label="Periode" className="inline-flex gap-0.5 rounded-full bg-surface p-1">
      {items.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={clsx('h-[34px] rounded-full px-3.5 text-[13px] font-medium', value === k ? 'bg-primary text-primary-foreground' : 'hover:bg-surface-2')}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Download the rows behind a chart as CSV (every chart has its numbers, D6). */
export function CsvButton({ name, rows }: { name: string; rows: Record<string, unknown>[] }) {
  const download = () => {
    if (!rows.length) return;
    const head = Object.keys(rows[0]!);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [head.join(','), ...rows.map((r) => head.map((h) => esc(r[h])).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <button type="button" onClick={download} disabled={!rows.length} className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-[18px] text-sm font-medium text-primary-foreground disabled:opacity-40">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
      </svg>
      Ekspor CSV
    </button>
  );
}

export function Kpis({ items }: { items: { label: string; value: string; hint?: string; tone?: 'up' | 'down' | 'warn' | 'lime' }[] }) {
  return (
    <section aria-label="Ringkasan" className="grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-3">
      {items.map((k) => (
        <div key={k.label} className={clsx('flex flex-col gap-5 rounded-[20px] p-4', k.tone === 'lime' ? 'bg-accent text-accent-foreground' : 'bg-surface')}>
          <p className={clsx('text-[13px]', k.tone === 'lime' ? '' : 'text-muted')}>{k.label}</p>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="tabular text-[28px] font-light whitespace-nowrap">{k.value}</span>
            {k.hint ? <span className={clsx('text-xs', k.tone === 'up' && 'text-success', k.tone === 'down' && 'text-danger', k.tone === 'warn' && 'text-warning', !k.tone && 'text-muted')}>{k.hint}</span> : null}
          </div>
        </div>
      ))}
    </section>
  );
}

export function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-3.5 text-xs text-muted">
      {items.map(([label, color]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  );
}

/** Vertical bars, optionally stacked; `highlight` paints a band behind some columns (e.g. Ramadan). */
export function Columns({ data, series, height = 220, label, highlight, format = rp }: { data: { key: string; label: string; values: number[] }[]; series: { name: string; color: string }[]; height?: number; label: string; highlight?: (key: string) => boolean; format?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.values.reduce((a, b) => a + b, 0)));
  return (
    <div role="img" aria-label={label} className="flex items-end gap-1.5 overflow-x-auto pt-5" style={{ height: height + 64 }}>
      {data.map((d) => {
        const total = d.values.reduce((a, b) => a + b, 0);
        return (
          <div key={d.key} className={clsx('flex min-w-9 flex-1 flex-col items-center justify-end gap-1.5 rounded-xl px-0.5 pt-2', highlight?.(d.key) && 'bg-[#F7F9D3]')} style={{ height: height + 40 }}>
            <span className="tabular text-[11px] text-muted">{total ? format(total).replace('Rp ', '') : ''}</span>
            <div className="flex w-[70%] flex-col-reverse gap-0.5">
              {d.values.map((v, i) => (
                <div key={series[i]!.name} style={{ height: Math.round((v / max) * height), background: series[i]!.color }} className="rounded-[4px]" title={`${series[i]!.name}: ${format(v)}`} />
              ))}
            </div>
            <span className="text-xs text-muted">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function HBars({ rows, color = 'var(--color-foreground)', max, format }: { rows: { label: string; value: number; note?: string }[]; color?: string; max?: number; format: (n: number) => string }) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(110px,170px)_1fr_auto] items-center gap-2.5 text-[13px]">
          <span className="truncate">{r.label}</span>
          <span className="h-3 rounded-full bg-surface-2">
            <span className="block h-3 rounded-full" style={{ width: `${Math.max(0, Math.min(100, (r.value / m) * 100))}%`, background: color }} />
          </span>
          <span className="tabular min-w-[84px] text-right whitespace-nowrap">
            {format(r.value)} {r.note ? <span className="text-muted">{r.note}</span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

export function Card({ title, subtitle, right, children, className }: { title: string; subtitle?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('flex min-w-0 flex-col gap-3.5 rounded-panel bg-surface p-5', className)}>
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div>
          <h2 className="text-lg font-medium">{title}</h2>
          {subtitle ? <p className="text-[13px] text-muted">{subtitle}</p> : null}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Table({ cols, rows, align }: { cols: string[]; rows: ReactNode[][]; align?: ('left' | 'right')[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-[13px]">
        <thead>
          <tr>
            {cols.map((c, i) => (
              <th key={c} scope="col" className={clsx('bg-surface-2 px-2.5 py-2 text-xs font-medium whitespace-nowrap text-muted first:rounded-l-xl last:rounded-r-xl', align?.[i] === 'right' ? 'text-right' : 'text-left')}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j} className={clsx('tabular border-b border-border px-2.5 py-2.5', align?.[j] === 'right' ? 'text-right' : 'text-left')}>
                    {v}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={cols.length} className="px-4 py-8 text-center text-muted">
                Belum ada data.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'lime' | 'green' | 'red' | 'amber' | 'blue' }) {
  const cls = { neutral: 'bg-surface-2', lime: 'bg-accent text-accent-foreground', green: 'bg-success-soft text-success', red: 'bg-danger-soft text-danger', amber: 'bg-warning-soft text-warning', blue: 'bg-info-soft text-info' }[tone];
  return <span className={clsx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', cls)}>{children}</span>;
}

/** Page frame shared by the five Analitik pages. */
/** The analytics permission behind a path (`/analytics/sales` → its topic's permission). */
export const analyticsPerm = (href: string) => ANALYTICS_PAGES.find((p) => p.href === href)?.perm;

export function AnalyticsPage({ title, description, meta, period, onPeriod, csv, children }: { title: string; description: string; meta?: AnalyticsMeta; period: Period; onPeriod: (p: Period) => void; csv: { name: string; rows: Record<string, unknown>[] }; children: ReactNode }) {
  const perm = analyticsPerm(usePathname());
  const { data: me } = useMe();
  if (me && perm && !me.permissions.includes(perm)) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <header className="px-1">
          <p className="text-[13px] text-muted">Analitik</p>
          <h1 className="text-[28px] leading-tight font-normal tracking-tight">{title}</h1>
        </header>
        <p className="rounded-card bg-surface p-6 text-sm text-muted" data-testid="no-access">
          Peran Anda tidak punya akses ke analitik {title.toLowerCase()}.
        </p>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3 px-1">
        <div className="min-w-0 flex-[1_1_320px]">
          <p className="text-[13px] text-muted">Analitik</p>
          <h1 className="text-[28px] leading-tight font-normal tracking-tight">{title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
            {description}
            <Freshness meta={meta} />
          </p>
        </div>
        <PeriodSwitch value={period} onChange={onPeriod} />
        <CsvButton name={csv.name} rows={csv.rows} />
      </header>
      {children}
    </div>
  );
}

export const grid2 = 'grid grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))] items-start gap-4';
