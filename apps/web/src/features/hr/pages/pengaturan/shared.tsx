'use client';

import clsx from 'clsx';
import { createContext, useContext, type ReactNode } from 'react';
import { Switch } from '../../ui';
import { IconAlertCircle, IconCheckCircle, IconInfo, IconPencil } from '@/components/icons';

/** The active section's icon and group, provided by the settings page so each section header can show them. */
export const SectionMeta = createContext<{ icon: ReactNode; group: string } | null>(null);

/** Building blocks shared by the HRD settings sections. */
export function SectionHead({ title, desc, actions }: { title: string; desc: string; actions?: ReactNode }) {
  const meta = useContext(SectionMeta);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-tile bg-surface p-4 shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]">
      {meta ? (
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground shadow-[inset_0_-2px_0_rgb(15_20_27/0.08)]">
          {meta.icon}
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        {meta ? <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">{meta.group}</p> : null}
        <h2 className="text-lg leading-6 font-semibold">{title}</h2>
        <p className="text-[12.5px] text-muted">{desc}</p>
      </div>
      {actions}
    </div>
  );
}

export function Card({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section aria-label={label} className={clsx('rounded-tile bg-surface p-4 shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]', className)}>
      {children}
    </section>
  );
}

/** Card heading: title, optional hint on the right. */
export function CardTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
      {children}
      {hint ? <span className="ml-auto text-[11.5px] font-normal text-muted">{hint}</span> : null}
    </p>
  );
}

/** A setting line: name + explanation on the left, control on the right. */
export function Row({ name, desc, children }: { name: string; desc?: string; children: ReactNode }) {
  return (
    <div className="-mx-2 flex items-start gap-3 rounded-xl border-t border-background px-2 py-3 transition-colors first:border-0 first:pt-2 hover:border-transparent hover:bg-background/70 [&:hover+*]:border-transparent">
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold">{name}</span>
        {desc ? <span className="block text-[12px] leading-[17px] text-muted">{desc}</span> : null}
      </span>
      <span className="shrink-0">{children}</span>
    </div>
  );
}

export function NumberBox({ value, onChange, unit, label, min, max, step = 1, width = 'w-20' }: { value: number; onChange: (n: number) => void; unit?: string; label: string; min?: number; max?: number; step?: number; width?: string }) {
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const bump = (dir: 1 | -1) => onChange(clamp((Number.isFinite(value) ? value : (min ?? 0)) + dir * step));
  const btn = 'flex h-full w-7 shrink-0 items-center justify-center text-muted transition hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-30';
  return (
    <span className="flex items-center gap-1.5">
      <span className="flex h-9 items-center overflow-hidden rounded-[10px] border border-border bg-surface transition hover:border-neutral-dot focus-within:border-foreground/40 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_45%,transparent)]">
        <button type="button" tabIndex={-1} aria-hidden onClick={() => bump(-1)} disabled={min !== undefined && value <= min} className={btn}>
          −
        </button>
        <input type="number" aria-label={label} value={Number.isFinite(value) ? value : ''} min={min} max={max} step={step} onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} className={clsx('h-full [appearance:textfield] bg-transparent px-1 text-center text-sm font-semibold outline-none focus-visible:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none', width === 'w-20' ? 'w-12' : width === 'w-16' ? 'w-10' : width)} />
        <button type="button" tabIndex={-1} aria-hidden onClick={() => bump(1)} disabled={max !== undefined && value >= max} className={btn}>
          +
        </button>
      </span>
      {unit ? <span className="text-xs text-muted">{unit}</span> : null}
    </span>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <Switch checked={checked} onChange={onChange} label={label} />;
}

export function SaveBar({ dirty, saving, error, onSave, onReset, saved }: { dirty: number; saving?: boolean; error?: string | null; onSave: () => void; onReset: () => void; saved?: boolean }) {
  const tone = error ? 'text-danger' : dirty ? 'text-warning' : saved ? 'text-success' : 'text-muted';
  return (
    <div className={clsx('-mx-4 -mb-4 mt-2 flex flex-wrap items-center gap-2 rounded-b-tile border-t px-4 py-3 transition-colors', dirty ? 'border-warning/30 bg-warning-soft/40' : 'border-surface-2 bg-background/50')}>
      <span className={clsx('flex flex-1 items-center gap-1.5 text-xs font-medium', tone)} role={error ? 'alert' : 'status'}>
        {error ? <IconAlertCircle size={14} /> : dirty ? <IconPencil size={13} /> : saved ? <IconCheckCircle size={14} /> : <IconInfo size={13} />}
        {error ?? (dirty ? `${dirty} perubahan belum disimpan` : saved ? 'Tersimpan.' : 'Tidak ada perubahan.')}
      </span>
      <button type="button" disabled={!dirty || saving} onClick={onReset} className="h-9 rounded-full bg-surface px-3.5 text-[13px] font-medium ring-1 ring-border transition hover:bg-background disabled:opacity-40">
        Batal
      </button>
      <button type="button" disabled={!dirty || saving} onClick={onSave} className="h-9 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition enabled:hover:-translate-y-px enabled:hover:shadow-card disabled:opacity-40">
        {saving ? 'Menyimpan…' : 'Simpan'}
      </button>
    </div>
  );
}

/** Number of keys whose value differs (shallow). */
export function countDiff<T extends object>(a: T, b: T): number {
  return (Object.keys(a) as (keyof T)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).length;
}
