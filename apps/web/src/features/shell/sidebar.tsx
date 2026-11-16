'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import {
  IconBook,
  IconBox,
  IconCalc,
  IconCart,
  IconCheck,
  IconChevronDown,
  IconCube,
  IconDashboard,
  IconPos,
  IconSearch,
  IconSettings,
  IconStore,
  IconTag,
  IconTrend,
  IconTruck,
  IconUser,
} from '@/components/icons';
import { AiMark } from '@/components/brand';
import { isLeafActive, isNodeActive, type IconName, type NavLeaf, type NavNode, type NavSection } from './nav';

const ICONS: Record<IconName, (p: { size?: number }) => ReactNode> = {
  dashboard: IconDashboard,
  check: IconCheck,
  tag: IconTag,
  box: IconBox,
  cart: IconCart,
  calc: IconCalc,
  book: IconBook,
  trend: IconTrend,
  cube: IconCube,
  ai: ({ size }) => <AiMark size={(size ?? 17) + 3} />,
  store: IconStore,
  truck: IconTruck,
  pos: IconPos,
  settings: IconSettings,
  user: IconUser,
};
const Icon = ({ name, size = 17 }: { name: IconName; size?: number }) => {
  const C = ICONS[name];
  return <C size={size} />;
};

export const NAV_SEARCH_ID = 'nav-search';

/** Badge: black round = waiting for you. */
function Waiting({ value, inverted }: { value: number; inverted?: boolean }) {
  return (
    <span
      className={clsx(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold',
        inverted ? 'bg-primary-foreground text-primary' : 'bg-primary text-primary-foreground',
      )}
      aria-label={`${value} menunggu`}
    >
      {value}
    </span>
  );
}

/** Ctrl K menu search over every page the user may open. */
function NavSearch({ sections, onNavigate }: { sections: NavSection[]; onNavigate?: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const all = useMemo(
    () =>
      sections.flatMap((s) =>
        s.items.flatMap((n): { href: string; label: string; context?: string }[] =>
          n.children ? n.children.map((c) => ({ href: c.href, label: c.label, context: n.label })) : n.href ? [{ href: n.href, label: n.label }] : [],
        ),
      ),
    [sections],
  );
  const term = q.trim().toLowerCase();
  const hits = term ? all.filter((h) => `${h.label} ${h.context ?? ''}`.toLowerCase().includes(term)).slice(0, 8) : [];
  const go = (href: string) => {
    setQ('');
    onNavigate?.();
    router.push(href);
  };
  return (
    <div className="relative">
      <label className="flex h-10 items-center gap-2 rounded-xl bg-surface-2 px-3 focus-within:ring-2 focus-within:ring-primary">
        <IconSearch size={16} className="text-muted" />
        <span className="sr-only">Cari menu</span>
        <input
          id={NAV_SEARCH_ID}
          value={q}
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls="nav-search-results"
          aria-autocomplete="list"
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && hits[active]) {
              e.preventDefault();
              go(hits[active].href);
            } else if (e.key === 'Escape') {
              setQ('');
            }
          }}
          placeholder="Cari menu…"
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted"
        />
        <kbd className="hidden rounded-md bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted md:inline">Ctrl K</kbd>
      </label>
      {term ? (
        <ul id="nav-search-results" role="listbox" aria-label="Hasil pencarian menu" className="mt-1.5 flex flex-col gap-0.5 rounded-card bg-surface-2 p-1.5">
          {hits.length === 0 ? <li className="px-2.5 py-2 text-[13px] text-muted">Tidak ada menu &ldquo;{q}&rdquo;</li> : null}
          {hits.map((h, i) => (
            <li key={h.href} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => go(h.href)}
                className={clsx('flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left text-[13px]', i === active && 'bg-surface')}
              >
                <span className="truncate">{h.label}</span>
                {h.context ? <span className="shrink-0 text-xs text-muted">{h.context}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Sub-pages of a module, with the caption of each sub-group (Administrasi). */
function Children({ items, pathname, onNavigate, tiles }: { items: NavLeaf[]; pathname: string | null; onNavigate?: () => void; tiles?: boolean }) {
  if (tiles) {
    return (
      <div className="grid grid-cols-2 gap-1.5 p-1">
        {items.map((c) => {
          const on = isLeafActive(pathname, c);
          return (
            <Link
              key={c.href}
              href={c.href}
              onClick={onNavigate}
              aria-current={on ? 'page' : undefined}
              className={clsx('flex h-11 items-center rounded-xl px-3 text-[13px]', on ? 'bg-primary font-medium text-primary-foreground' : 'bg-surface')}
            >
              <span className="truncate">{c.label}</span>
            </Link>
          );
        })}
      </div>
    );
  }
  return (
    <ul className="ml-[19px] flex flex-col gap-px border-l-[1.5px] border-border pb-1 pl-3">
      {items.map((c, i) => {
        const on = isLeafActive(pathname, c);
        const caption = c.caption && c.caption !== items[i - 1]?.caption ? c.caption : undefined;
        return (
          <li key={c.href}>
            {caption ? <p className="px-2.5 pt-2 pb-0.5 text-[11px] text-muted">{caption}</p> : null}
            <Link
              href={c.href}
              onClick={onNavigate}
              aria-current={on ? 'page' : undefined}
              className={clsx(
                'relative flex h-[34px] items-center rounded-[10px] px-2.5 text-[13px]',
                on ? 'bg-surface font-semibold' : 'text-foreground/80 hover:bg-surface hover:text-foreground',
              )}
            >
              {on ? <span aria-hidden className="absolute top-[9px] -left-[14.5px] h-4 w-[3px] rounded-full bg-primary" /> : null}
              <span className="truncate">{c.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The menu tree (design system v1 revisi 1).
 * - `wide`: modules expand in place; the module of the current page opens by itself.
 * - `rail`: icons only; hovering/focusing a module shows its sub-pages in a flyout.
 * - `drawer`: phone; sub-pages as 2-column tiles.
 */
export function NavTree({
  sections,
  pathname,
  mode,
  openGroups,
  onToggle,
  onNavigate,
}: {
  sections: NavSection[];
  pathname: string | null;
  mode: 'wide' | 'rail' | 'drawer';
  openGroups: string[];
  onToggle: (key: string, open: boolean) => void;
  onNavigate?: () => void;
}) {
  const rail = mode === 'rail';
  return (
    <nav aria-label="Menu utama" className={clsx('flex flex-col', rail ? 'items-center gap-1' : 'gap-0.5')}>
      {mode !== 'rail' ? (
        <div className="mb-2">
          <NavSearch sections={sections} onNavigate={onNavigate} />
        </div>
      ) : null}
      {sections.map((s, si) => (
        <div key={s.title ?? si} className={clsx('flex flex-col', rail ? 'items-center gap-1' : 'gap-0.5')}>
          {s.title ? (
            rail ? (
              <span aria-hidden className="my-1.5 h-px w-8 bg-border" />
            ) : (
              <p className="mx-2 mt-3 mb-1 text-[11px] font-medium tracking-wide text-muted uppercase">{s.title}</p>
            )
          ) : null}
          {s.items.map((n) => (
            <NavItem key={n.key} node={n} pathname={pathname} mode={mode} open={openGroups.includes(n.key) || isNodeActive(pathname, n)} onToggle={onToggle} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
    </nav>
  );
}

function NavItem({
  node: n,
  pathname,
  mode,
  open,
  onToggle,
  onNavigate,
}: {
  node: NavNode;
  pathname: string | null;
  mode: 'wide' | 'rail' | 'drawer';
  open: boolean;
  onToggle: (key: string, open: boolean) => void;
  onNavigate?: () => void;
}) {
  const active = isNodeActive(pathname, n);
  const tile = (on: boolean) => (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center justify-center',
        mode === 'rail' ? 'h-11 w-12 rounded-[14px]' : 'h-7 w-7 rounded-[9px]',
        on ? 'bg-primary text-accent' : '',
      )}
    >
      <Icon name={n.icon} size={mode === 'rail' ? 19 : 17} />
    </span>
  );

  // Module not built yet: greyed with its milestone.
  if (n.soon) {
    return mode === 'rail' ? (
      <span aria-label={`${n.label}, segera hadir ${n.soon}`} title={`${n.label} · ${n.soon}`} className="text-muted/60">
        {tile(false)}
      </span>
    ) : (
      <span aria-disabled className="flex h-9 items-center gap-2.5 px-1.5 text-sm text-muted">
        {tile(false)}
        <span className="flex-1">{n.label}</span>
        <span className="rounded-full border border-dashed border-neutral-dot px-1.5 text-[10px] tracking-wide">{n.soon}</span>
      </span>
    );
  }

  // Single page.
  if (!n.children) {
    if (mode === 'rail') {
      return (
        <Link href={n.href!} aria-label={n.label} title={n.label} aria-current={active ? 'page' : undefined} className={clsx('relative rounded-[14px]', !active && 'hover:bg-surface-2')}>
          {tile(active)}
          {n.badge ? (
            <span className="absolute top-1.5 right-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{n.badge}</span>
          ) : null}
        </Link>
      );
    }
    return (
      <Link
        href={n.href!}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={clsx('flex items-center gap-2.5 rounded-xl px-1.5 text-sm', mode === 'drawer' ? 'h-11 text-[15px]' : 'h-10', active ? 'bg-surface-2 font-semibold' : 'hover:bg-surface-2')}
      >
        {tile(active)}
        <span className="flex-1">{n.label}</span>
        {n.badge ? <Waiting value={n.badge} /> : null}
      </Link>
    );
  }

  // Module with sub-pages.
  if (mode === 'rail') {
    return (
      <div className="group/fly relative">
        <Link
          href={n.children[0]!.href}
          aria-label={n.label}
          aria-haspopup="menu"
          aria-current={active ? 'page' : undefined}
          className={clsx('block rounded-[14px]', !active && 'hover:bg-surface-2')}
        >
          {tile(active)}
        </Link>
        <div className="invisible absolute top-0 left-full z-50 pl-3 group-focus-within/fly:visible group-hover/fly:visible">
          <div role="menu" aria-label={n.label} className="w-60 rounded-tile border border-border bg-surface p-2 shadow-[0_12px_32px_rgba(22,24,26,0.12),0_2px_6px_rgba(22,24,26,0.06)]">
            <p className="px-2.5 pt-1 pb-1.5 text-[13px] font-semibold">{n.label}</p>
            {n.children.map((c) => {
              const on = isLeafActive(pathname, c);
              return (
                <Link key={c.href} role="menuitem" href={c.href} aria-current={on ? 'page' : undefined} className={clsx('flex h-9 items-center rounded-[10px] px-2.5 text-[13px]', on ? 'bg-surface-2 font-semibold' : 'hover:bg-surface-2')}>
                  {c.label}
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const listId = `nav-${n.key}`;
  return (
    <div className={clsx('flex flex-col gap-0.5 rounded-card', open && 'bg-surface-2 p-1')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => onToggle(n.key, !open)}
        className={clsx(
          'flex items-center gap-2.5 rounded-xl px-1.5 text-left text-sm',
          mode === 'drawer' ? 'h-11 text-[15px]' : 'h-10',
          active && 'font-semibold',
          !open && 'hover:bg-surface-2',
        )}
      >
        {tile(active)}
        <span className="flex-1">{n.label}</span>
        <IconChevronDown size={14} className={clsx('mr-1 transition-transform', open && 'rotate-180')} />
      </button>
      {open ? (
        <div id={listId} role="group" aria-label={n.label}>
          <Children items={n.children} pathname={pathname} onNavigate={onNavigate} tiles={mode === 'drawer'} />
        </div>
      ) : null}
    </div>
  );
}

