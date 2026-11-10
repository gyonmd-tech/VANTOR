'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { Button } from './ui';
import { popoverClass, usePopover } from './popover';

/**
 * Date & range pickers (design system v1, revisi 1). Values are ISO dates `YYYY-MM-DD` (what the API
 * takes, Jakarta business day); display is "10 Nov 2026"; weeks start on Monday.
 */

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return { y: y!, m: m! - 1, d: d! };
};
const addDays = (s: string, n: number) => {
  const { y, m, d } = parse(s);
  const t = new Date(Date.UTC(y, m, d + n));
  return iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
};
export const todayJakarta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
/** "10 Nov 2026" */
export const formatShortDate = (s: string) => {
  const { y, m, d } = parse(s);
  return `${d} ${SHORT[m]} ${y}`;
};

const CalendarIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden className="shrink-0">
    <rect x="3" y="5" width="18" height="16" rx="3" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </svg>
);
const Arrow = ({ dir }: { dir: 'l' | 'r' }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d={dir === 'l' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
  </svg>
);

/** Month grid; `mark(iso)` decides each day's look. */
function Month({
  year,
  month,
  onMonth,
  onPick,
  mark,
  min,
  max,
}: {
  year: number;
  month: number;
  onMonth: (y: number, m: number) => void;
  onPick: (iso: string) => void;
  mark: (iso: string) => 'sel' | 'start' | 'end' | 'mid' | null;
  min?: string;
  max?: string;
}) {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay(); // 0 = Sunday
  const lead = (first + 6) % 7; // Monday-first
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const today = todayJakarta();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => iso(year, month, i + 1))];
  const step = (n: number) => {
    const t = new Date(Date.UTC(year, month + n, 1));
    onMonth(t.getUTCFullYear(), t.getUTCMonth());
  };
  return (
    <div className="flex w-[280px] flex-col gap-2">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Bulan sebelumnya" onClick={() => step(-1)} className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 hover:brightness-95">
          <Arrow dir="l" />
        </button>
        <span className="text-[15px] font-medium" aria-live="polite">
          {MONTHS[month]} {year}
        </span>
        <button type="button" aria-label="Bulan berikutnya" onClick={() => step(1)} className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 hover:brightness-95">
          <Arrow dir="r" />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs text-muted">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1">
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {cells.map((c, i) => {
          if (!c) return <span key={`e${i}`} />;
          const m = mark(c);
          const off = (min && c < min) || (max && c > max);
          return (
            <button
              key={c}
              type="button"
              disabled={!!off}
              aria-pressed={m === 'sel' || m === 'start' || m === 'end'}
              aria-label={formatShortDate(c)}
              onClick={() => onPick(c)}
              className={clsx(
                'relative flex h-9 items-center justify-center text-[13px] tabular disabled:cursor-not-allowed disabled:text-muted/50',
                m === 'sel' && 'rounded-full bg-primary font-semibold text-primary-foreground',
                m === 'start' && 'rounded-l-full bg-primary font-semibold text-primary-foreground',
                m === 'end' && 'rounded-r-full bg-primary font-semibold text-primary-foreground',
                m === 'mid' && 'bg-accent/45',
                !m && 'rounded-full hover:bg-surface-2',
              )}
            >
              {parse(c).d}
              {c === today && !m ? <span aria-hidden className="absolute bottom-1 h-1 w-1 rounded-full bg-primary" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const triggerClass = (variant: 'field' | 'filter', open: boolean, active: boolean, invalid?: boolean) =>
  clsx(
    'inline-flex h-11 items-center gap-2.5 text-sm whitespace-nowrap',
    variant === 'field'
      ? clsx('w-full rounded-field border bg-surface px-3.5', open ? 'border-foreground' : invalid ? 'border-danger-dot' : 'border-border hover:border-neutral-dot')
      : clsx('rounded-full px-4', active ? 'bg-primary text-primary-foreground' : 'bg-surface hover:bg-surface-2', open && !active && 'ring-2 ring-primary'),
  );

/** Single date. Quick picks: today, tomorrow, first of next month. */
export function DateInput({
  id,
  label,
  value,
  onChange,
  min,
  max,
  placeholder = 'Pilih tanggal',
  variant = 'field',
  invalid,
  clearable,
}: {
  id?: string;
  label?: string;
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  variant?: 'field' | 'filter';
  invalid?: boolean;
  clearable?: boolean;
}) {
  const { triggerRef, panelRef, open, setOpen, style } = usePopover<HTMLButtonElement>({ minWidth: 312, maxWidth: 312, estimatedHeight: 400 });
  const base = parse(value || todayJakarta());
  const [view, setView] = useState({ y: base.y, m: base.m });
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    triggerRef.current?.focus();
  };
  const today = todayJakarta();
  const t = parse(today);
  const nextMonth = iso(t.m === 11 ? t.y + 1 : t.y, (t.m + 1) % 12, 1);
  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={invalid && id ? `${id}-error` : undefined}
        onClick={() => {
          setView({ y: base.y, m: base.m });
          setOpen(!open);
        }}
        className={triggerClass(variant, open, variant === 'filter' && !!value, invalid)}
      >
        <CalendarIcon />
        <span className={clsx('flex-1 text-left', !value && 'text-muted')}>{value ? formatShortDate(value) : placeholder}</span>
      </button>
      {open ? (
        <div
          ref={panelRef}
          style={style}
          role="dialog"
          aria-label={label ?? 'Pilih tanggal'}
          className={clsx(popoverClass, 'flex flex-col gap-3 p-4')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
        >
          <Month year={view.y} month={view.m} min={min} max={max} onMonth={(y, m) => setView({ y, m })} onPick={pick} mark={(c) => (c === value ? 'sel' : null)} />
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: 'Hari ini', v: today },
              { label: 'Besok', v: addDays(today, 1) },
              { label: 'Awal bulan depan', v: nextMonth },
            ]
              .filter((q) => (!min || q.v >= min) && (!max || q.v <= max))
              .map((q) => (
                <button key={q.label} type="button" onClick={() => pick(q.v)} className="h-8 rounded-full bg-surface-2 px-3 text-xs hover:brightness-95">
                  {q.label}
                </button>
              ))}
            {clearable && value ? (
              <button type="button" onClick={() => pick('')} className="h-8 rounded-full px-3 text-xs text-muted hover:bg-surface-2">
                Kosongkan
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

type Range = { from: string; to: string };
const PRESETS: { label: string; range: (today: string) => Range }[] = [
  { label: 'Hari ini', range: (t) => ({ from: t, to: t }) },
  { label: '7 hari terakhir', range: (t) => ({ from: addDays(t, -6), to: t }) },
  { label: '30 hari terakhir', range: (t) => ({ from: addDays(t, -29), to: t }) },
  { label: 'Bulan ini', range: (t) => ({ from: `${t.slice(0, 8)}01`, to: t }) },
  {
    label: 'Bulan lalu',
    range: (t) => {
      const end = addDays(`${t.slice(0, 8)}01`, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    },
  },
  { label: 'Tahun ini', range: (t) => ({ from: `${t.slice(0, 4)}-01-01`, to: t }) },
];

const rangeLabel = (r: Range) => {
  if (!r.from && !r.to) return '';
  if (r.from && r.to) {
    const a = parse(r.from);
    const b = parse(r.to);
    if (r.from === r.to) return formatShortDate(r.from);
    if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${SHORT[b.m]} ${b.y}`;
    if (a.y === b.y) return `${a.d} ${SHORT[a.m]} – ${b.d} ${SHORT[b.m]} ${b.y}`;
    return `${formatShortDate(r.from)} – ${formatShortDate(r.to)}`;
  }
  return r.from ? `Sejak ${formatShortDate(r.from)}` : `Sampai ${formatShortDate(r.to)}`;
};

/** Date range with presets; nothing changes until "Terapkan". Empty = all dates. */
export function DateRangeInput({ label = 'Rentang tanggal', value, onChange, placeholder = 'Semua tanggal' }: { label?: string; value: Range; onChange: (r: Range) => void; placeholder?: string }) {
  const { triggerRef, panelRef, open, setOpen, style } = usePopover<HTMLButtonElement>({ minWidth: 480, maxWidth: 480, estimatedHeight: 420 });
  const [draft, setDraft] = useState<Range>(value);
  const base = parse(value.to || value.from || todayJakarta());
  const [view, setView] = useState({ y: base.y, m: base.m });
  const today = todayJakarta();
  const shown = rangeLabel(value);
  const days = draft.from && draft.to ? Math.round((Date.parse(draft.to) - Date.parse(draft.from)) / 86_400_000) + 1 : 0;

  const pick = (c: string) => {
    if (!draft.from || draft.to) setDraft({ from: c, to: '' });
    else if (c < draft.from) setDraft({ from: c, to: draft.from });
    else setDraft({ from: draft.from, to: c });
  };
  const mark = (c: string) => {
    if (draft.from && !draft.to) return c === draft.from ? 'sel' : null;
    if (!draft.from || !draft.to) return null;
    if (draft.from === draft.to && c === draft.from) return 'sel';
    if (c === draft.from) return 'start';
    if (c === draft.to) return 'end';
    return c > draft.from && c < draft.to ? 'mid' : null;
  };
  const apply = (r: Range) => {
    onChange(r);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setDraft(value);
          setView({ y: base.y, m: base.m });
          setOpen(!open);
        }}
        className={triggerClass('filter', open, !!shown)}
      >
        <CalendarIcon />
        <span>{shown || placeholder}</span>
      </button>
      {open ? (
        <div
          ref={panelRef}
          style={style}
          role="dialog"
          aria-label={label}
          className={clsx(popoverClass, 'grid grid-cols-[150px_1fr] gap-0 overflow-hidden p-0')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
        >
          <div className="flex flex-col gap-0.5 bg-surface-2 p-2.5">
            {PRESETS.map((p) => {
              const r = p.range(today);
              const on = r.from === draft.from && r.to === draft.to;
              return (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setDraft(r);
                    const v = parse(r.to);
                    setView({ y: v.y, m: v.m });
                  }}
                  className={clsx('h-9 rounded-[10px] px-3 text-left text-[13px]', on ? 'bg-surface font-semibold' : 'hover:bg-surface/60')}
                >
                  {p.label}
                </button>
              );
            })}
            <button type="button" onClick={() => setDraft({ from: '', to: '' })} className="mt-1 h-9 rounded-[10px] px-3 text-left text-[13px] text-muted hover:bg-surface/60">
              Semua tanggal
            </button>
          </div>
          <div className="flex flex-col gap-3 p-4">
            <Month year={view.y} month={view.m} onMonth={(y, m) => setView({ y, m })} onPick={pick} mark={mark} />
            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <span className="text-[13px] text-muted">{draft.from ? `${rangeLabel(draft.to ? draft : { from: draft.from, to: draft.from })}${days ? ` · ${days} hari` : ''}` : 'Pilih tanggal awal'}</span>
              <span className="flex gap-1.5">
                <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  Batal
                </Button>
                <Button size="sm" disabled={!!draft.from && !draft.to} onClick={() => apply(draft)}>
                  Terapkan
                </Button>
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
