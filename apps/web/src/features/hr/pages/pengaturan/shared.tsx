'use client';

import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Switch } from '../../ui';

/** Building blocks shared by the HRD settings sections. */
export function SectionHead({ title, desc, actions }: { title: string; desc: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-[12.5px] text-muted">{desc}</p>
      </div>
      {actions}
    </div>
  );
}

export function Card({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section aria-label={label} className={clsx('rounded-tile bg-surface p-4 shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]', className)}>
      {children}
    </section>
  );
}

/** A setting line: name + explanation on the left, control on the right. */
export function Row({ name, desc, children }: { name: string; desc?: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-t border-background py-3 first:border-0 first:pt-0">
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold">{name}</span>
        {desc ? <span className="block text-[12px] leading-[17px] text-muted">{desc}</span> : null}
      </span>
      <span className="shrink-0">{children}</span>
    </div>
  );
}

export function NumberBox({ value, onChange, unit, label, min, max, step = 1, width = 'w-20' }: { value: number; onChange: (n: number) => void; unit?: string; label: string; min?: number; max?: number; step?: number; width?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <input
        type="number"
        aria-label={label}
        value={Number.isFinite(value) ? value : ''}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))}
        className={clsx('h-9 rounded-[10px] border border-border bg-surface px-2.5 text-right text-sm font-semibold outline-none focus:border-foreground', width)}
      />
      {unit ? <span className="text-xs text-muted">{unit}</span> : null}
    </span>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <Switch checked={checked} onChange={onChange} label={label} />;
}

export function SaveBar({ dirty, saving, error, onSave, onReset, saved }: { dirty: number; saving?: boolean; error?: string | null; onSave: () => void; onReset: () => void; saved?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-surface-2 pt-3">
      <span className={clsx('flex-1 text-xs', error ? 'text-danger' : dirty ? 'text-warning' : saved ? 'text-success' : 'text-muted')} role={error ? 'alert' : 'status'}>
        {error ?? (dirty ? `${dirty} perubahan belum disimpan` : saved ? 'Tersimpan.' : 'Tidak ada perubahan.')}
      </span>
      <button type="button" disabled={!dirty || saving} onClick={onReset} className="h-9 rounded-full bg-background px-3.5 text-[13px] disabled:opacity-40">
        Batal
      </button>
      <button type="button" disabled={!dirty || saving} onClick={onSave} className="h-9 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-40">
        {saving ? 'Menyimpan…' : 'Simpan'}
      </button>
    </div>
  );
}

/** Number of keys whose value differs (shallow). */
export function countDiff<T extends object>(a: T, b: T): number {
  return (Object.keys(a) as (keyof T)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).length;
}
