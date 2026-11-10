'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { IconChevronRight, IconClose, IconSearch } from './icons';
import { Button } from './ui';

/** Vantor Design System v1 building blocks (see the design canvas and app/globals.css). */

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-1">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-tight font-normal tracking-tight">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** White panel with an optional title row (title, subtitle, actions or a "Semua ›" link). */
export function Panel({
  title,
  subtitle,
  actions,
  href,
  hrefLabel = 'Semua',
  className,
  children,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  href?: string;
  hrefLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={clsx('flex flex-col gap-3 rounded-panel bg-surface p-5', className)}>
      {title ? (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-48">
            <h2 className="text-lg font-medium">{title}</h2>
            {subtitle ? <p className="text-[13px] text-muted">{subtitle}</p> : null}
          </div>
          {actions}
          {href ? (
            <Link href={href} className="inline-flex items-center gap-0.5 text-[13px] hover:underline">
              {hrefLabel}
              <IconChevronRight size={14} />
            </Link>
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Native <dialog> modal: focus trap, Esc to close and backdrop come from the browser. */
export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className={clsx('m-auto w-[calc(100%-2rem)] rounded-panel bg-surface p-0 text-foreground backdrop:bg-black/40', wide ? 'max-w-3xl' : 'max-w-lg')}
    >
      {open ? (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between px-6 pt-5 pb-2">
            <h2 className="text-lg font-medium">{title}</h2>
            <button type="button" onClick={onClose} className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 hover:brightness-95" aria-label="Tutup">
              <IconClose size={16} />
            </button>
          </div>
          <div className="overflow-y-auto px-6 pt-2 pb-6">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={clsx('min-h-20 w-full rounded-field border border-border bg-surface px-3.5 py-2.5 text-sm outline-none placeholder:text-muted focus:border-foreground', className)}
    />
  );
}

export function Checkbox({ label, ...props }: { label: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]" {...props} />
      <span>{label}</span>
    </label>
  );
}

/** Pill search field with a leading icon. The label stays for screen readers. */
export function SearchInput({ label, className, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={clsx('flex h-11 min-w-0 items-center gap-2.5 rounded-full bg-surface px-4 focus-within:ring-2 focus-within:ring-primary', className)}>
      <IconSearch className="shrink-0 text-muted" />
      <span className="sr-only">{label}</span>
      <input {...props} aria-label={label} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
    </label>
  );
}

export type Column<T> = { key: string; header: string; className?: string; render: (row: T) => ReactNode };

/** Table: header on surface-2, white body, hairline rows; scrolls horizontally inside its box. */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  loading,
  empty,
}: {
  rows: T[] | undefined;
  columns: Column<T>[];
  rowKey: (row: T) => string;
  loading?: boolean;
  empty?: string;
}) {
  return (
    <div className="overflow-x-auto rounded-tile bg-surface p-1.5">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="text-left text-xs text-muted">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={clsx('bg-surface-2 px-3.5 py-2.5 font-medium whitespace-nowrap first:rounded-l-xl last:rounded-r-xl', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-10 text-center text-muted">
                Memuat…
              </td>
            </tr>
          ) : !rows || rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-10 text-center text-muted">
                {empty ?? 'Belum ada data.'}
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={rowKey(r)} className="group">
                {columns.map((c) => (
                  <td key={c.key} className={clsx('border-b border-border px-3.5 py-3 align-top group-last:border-0 group-hover:bg-surface-2/60', c.className)}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Segmented pill tabs (ink = selected). */
export function Tabs<K extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { key: K; label: string; count?: number }[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <div role="tablist" className="scrollbar-none flex max-w-full gap-0.5 self-start overflow-x-auto rounded-full bg-surface p-1">
      {tabs.map((t) => (
        <button
          key={t.key}
          role="tab"
          type="button"
          aria-selected={value === t.key}
          onClick={() => onChange(t.key)}
          className={clsx(
            'inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium whitespace-nowrap',
            value === t.key ? 'bg-primary text-primary-foreground' : 'hover:bg-surface-2',
          )}
        >
          {t.label}
          {t.count !== undefined ? (
            <span className={clsx('rounded-full px-1.5 text-xs', value === t.key ? 'bg-white/20' : 'bg-surface-2')}>{t.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/**
 * KPI tile: small label on top, large light number, trend/hint bottom-right.
 * `tone="accent"` (lime) is for the ONE tile per screen that is the user's own queue.
 */
export function StatCard({
  label,
  value,
  hint,
  tone,
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'danger' | 'warning' | 'accent';
  href?: string;
}) {
  const body = (
    <>
      <p className={clsx('text-[13px]', tone === 'accent' ? 'text-accent-foreground' : 'text-muted')}>{label}</p>
      <div className="flex items-baseline justify-between gap-2">
        <span className={clsx('tabular text-[34px] leading-none font-light tracking-tight whitespace-nowrap', tone === 'danger' && 'text-danger', tone === 'warning' && 'text-warning')}>
          {/* Money keeps its number big: the currency becomes a small prefix so tiles never overflow. */}
          {typeof value === 'string' && value.startsWith('Rp ') ? (
            <>
              <span className="mr-1 text-base font-normal">Rp</span>
              {value.slice(3)}
            </>
          ) : (
            value
          )}
        </span>
        {hint ? <span className="text-xs text-muted">{hint}</span> : null}
      </div>
    </>
  );
  const cls = clsx('flex flex-col justify-between gap-6 rounded-tile p-4', tone === 'accent' ? 'bg-accent text-accent-foreground' : 'bg-surface');
  return href ? (
    <Link href={href} className={clsx(cls, 'hover:brightness-[0.98]')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function Notice({ tone = 'success', children }: { tone?: 'success' | 'danger'; children: ReactNode }) {
  return (
    <div role="status" className={clsx('rounded-card px-4 py-3 text-sm', tone === 'success' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>
      {children}
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-muted">
      <span className="tabular">
        {new Intl.NumberFormat('id-ID').format(total)} data · halaman {page} dari {pages}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Sebelumnya
        </Button>
        <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Berikutnya
        </Button>
      </div>
    </div>
  );
}

/** Initials avatar. */
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-border text-[13px] font-semibold" style={{ width: size, height: size }}>
      {initials || '?'}
    </span>
  );
}

/** Empty state with an optional action. */
export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5 rounded-card border border-dashed border-neutral-dot/60 p-5">
      <p className="text-sm font-medium">{title}</p>
      {description ? <p className="text-[13px] text-muted">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
