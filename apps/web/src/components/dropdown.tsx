'use client';

import clsx from 'clsx';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useController, type Control, type FieldValues, type Path } from 'react-hook-form';
import { IconCheck, IconSearch } from './icons';
import { popoverClass, usePopover } from './popover';

export type DropdownOption = { value: string; label: string; description?: string; group?: string; disabled?: boolean };

type DropdownProps = {
  /** Accessible name when no <label htmlFor={id}> points at it. */
  label?: string;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: DropdownOption[];
  /**
   * `field` (form): fills its grid column, 10 px radius.
   * `filter` (filter bar): pill that hugs its content (160–280 px) with a small grey prefix; turns ink
   * when the filter is active (value ≠ '').
   */
  variant?: 'field' | 'filter';
  /** Grey prefix inside a filter pill, e.g. "Gudang". */
  prefix?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Search box in the menu (default: more than 7 options). */
  searchable?: boolean;
  size?: 'md' | 'lg';
  className?: string;
  onBlur?: () => void;
};

const Chevron = ({ up }: { up?: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="shrink-0 opacity-70">
    <path d={up ? 'm18 15-6-6-6 6' : 'm6 9 6 6 6-6'} />
  </svg>
);

/**
 * Select-only combobox (ARIA 1.2 pattern): a button with role="combobox" that opens a listbox.
 * Replaces the browser <select> everywhere (design system v1, revisi 1).
 * Keys: ↑/↓ move, Home/End, Enter/Space pick, Esc close, typing jumps (or filters with search).
 */
export function Dropdown({ label, id, value, onChange, options, variant = 'field', prefix, placeholder = 'Pilih…', disabled, invalid, searchable, size = 'md', className, onBlur }: DropdownProps) {
  const auto = useId();
  const listId = `${id ?? auto}-list`;
  const { triggerRef, panelRef, open, setOpen, style } = usePopover<HTMLButtonElement>({ minWidth: variant === 'filter' ? 220 : 0 });
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const typed = useRef({ text: '', at: 0 });
  const showSearch = searchable ?? options.length > 7;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.description ?? ''}`.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const selected = options.find((o) => o.value === value);
  const isActiveFilter = variant === 'filter' && value !== '';

  const openMenu = () => {
    if (disabled) return;
    setQuery('');
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    if (focus) triggerRef.current?.focus();
  };
  const pick = (o: DropdownOption | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };
  const move = (delta: number) => {
    if (visible.length === 0) return;
    let i = active;
    for (let n = 0; n < visible.length; n++) {
      i = (i + delta + visible.length) % visible.length;
      if (!visible[i]!.disabled) break;
    }
    setActive(i);
    document.getElementById(`${listId}-${i}`)?.scrollIntoView({ block: 'nearest' });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(visible.length - 1);
    } else if (e.key === 'Enter' || (e.key === ' ' && !showSearch)) {
      e.preventDefault();
      pick(visible[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      close(false);
    } else if (!showSearch && e.key.length === 1) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const i = visible.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) setActive(i);
    }
  };

  // Groups keep their first-seen order.
  const groups: { name: string | undefined; items: { o: DropdownOption; i: number }[] }[] = [];
  visible.forEach((o, i) => {
    const g = groups.find((x) => x.name === o.group);
    if (g) g.items.push({ o, i });
    else groups.push({ name: o.group, items: [{ o, i }] });
  });

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && visible[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKey}
        onBlur={onBlur}
        className={clsx(
          'inline-flex items-center gap-2 text-left text-sm transition-[background-color,border-color,box-shadow] duration-150 focus-visible:outline-none disabled:cursor-not-allowed',
          size === 'lg' ? 'h-12 text-base' : 'h-11',
          variant === 'field'
            ? clsx(className?.match(/w-/) ? '' : 'w-full', 'justify-between rounded-field border bg-surface px-3.5 disabled:bg-surface-2 disabled:text-muted', open ? 'border-foreground/40 shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_45%,transparent)]' : invalid ? 'border-danger-dot' : 'border-border hover:border-neutral-dot focus-visible:border-foreground/40 focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_45%,transparent)]')
            : clsx('max-w-[280px] min-w-[160px] shrink-0 rounded-full border pr-3.5 pl-4', isActiveFilter ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface hover:border-neutral-dot hover:bg-background', open || 'focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_45%,transparent)]', open && 'shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_45%,transparent)]', open && !isActiveFilter && 'border-foreground/40'),
          className,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {prefix ? <span className={clsx('shrink-0', isActiveFilter ? 'text-primary-foreground/70' : 'text-muted')}>{prefix}</span> : null}
          <span className={clsx('truncate', !selected && variant === 'field' && 'text-muted')}>{selected ? selected.label : placeholder}</span>
        </span>
        <Chevron up={open} />
      </button>
      {open ? (
        <div ref={panelRef} style={style} className={popoverClass}>
          {showSearch ? (
            <label className="mb-1.5 flex h-10 items-center gap-2 rounded-xl bg-surface-2 px-3">
              <IconSearch size={15} className="text-muted" />
              <span className="sr-only">Cari pilihan</span>
              <input
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKey}
                placeholder="Cari…"
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted"
              />
            </label>
          ) : null}
          <div role="listbox" id={listId} aria-label={label} className="flex flex-col gap-0.5">
            {visible.length === 0 ? <p className="px-3 py-2.5 text-[13px] text-muted">Tidak ada yang cocok</p> : null}
            {groups.map((g) => (
              <div key={g.name ?? '_'} role={g.name ? 'group' : undefined} aria-label={g.name}>
                {g.name ? <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted uppercase">{g.name}</p> : null}
                {g.items.map(({ o, i }) => {
                  const isSel = o.value === value;
                  return (
                    <div key={o.value} id={`${listId}-${i}`} role="option" aria-selected={isSel} aria-disabled={o.disabled || undefined} onMouseEnter={() => setActive(i)} onClick={() => pick(o)} className={clsx('flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2', o.disabled && 'cursor-not-allowed opacity-50', i === active ? 'bg-surface-2' : '', isSel && 'font-medium')}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{o.label}</span>
                        {o.description ? <span className="block truncate text-xs font-normal text-muted">{o.description}</span> : null}
                      </span>
                      {isSel ? <IconCheck size={16} className="shrink-0" /> : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Dropdown bound to a react-hook-form field. `emptyAsNull` stores '' as null. */
export function FormDropdown<T extends FieldValues>({ control, name, emptyAsNull, ...rest }: Omit<DropdownProps, 'value' | 'onChange' | 'onBlur'> & { control: Control<T>; name: Path<T>; emptyAsNull?: boolean; children?: ReactNode }) {
  const { field, fieldState } = useController({ control, name });
  return <Dropdown {...rest} invalid={rest.invalid ?? !!fieldState.error} value={field.value == null ? '' : String(field.value)} onChange={(v) => field.onChange(emptyAsNull && v === '' ? null : v)} onBlur={field.onBlur} />;
}
