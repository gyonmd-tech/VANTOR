'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { IconSelector } from '@/components/icons';
import { popoverClass, usePopover } from '@/components/popover';
import { useActiveWorkspace, useSetWorkspacePref, WorkspaceGlyph } from '@/features/workspace/workspace';

/**
 * Sidebar workspace switch (v0.10.2, U3): the active workspace as a pill; clicking lists the
 * person's workspaces in place (plus "Semua ruang kerja" → /start) instead of leaving the page.
 */
export function WorkspacePicker({ rail }: { rail?: boolean }) {
  const { active, all } = useActiveWorkspace();
  const save = useSetWorkspacePref();
  const { triggerRef, panelRef, open, setOpen, style } = usePopover<HTMLButtonElement>({ minWidth: 264, maxWidth: 300, estimatedHeight: 420 });
  if (all.length < 2) return null;
  const label = active ? `Ruang kerja: ${active.name}. Pindah ruang kerja` : 'Pilih ruang kerja';
  const glyph = (size: number) => (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: size, height: size, background: active?.color ?? 'var(--surface-2)', color: active?.ink ?? 'inherit' }}>
      {active ? <WorkspaceGlyph icon={active.icon} size={Math.round(size / 2)} /> : null}
    </span>
  );
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={rail ? label : undefined}
        data-testid="workspace-switch"
        onClick={() => setOpen(!open)}
        className={clsx(
          'flex items-center gap-3 rounded-[18px] text-left transition-colors',
          rail ? 'h-12 w-12 justify-center' : 'h-14 w-full px-2.5',
          open ? 'bg-surface-2' : 'hover:brightness-95',
        )}
        style={rail ? undefined : { background: open ? undefined : `color-mix(in srgb, ${active?.color ?? '#5b6270'} 12%, transparent)` }}
      >
        {glyph(36)}
        {rail ? null : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted">Ruang kerja</span>
              <span className="block truncate text-sm font-semibold">{active?.name ?? 'Pilih ruang kerja'}</span>
            </span>
            <IconSelector size={16} className="mr-1 text-muted" />
          </>
        )}
      </button>
      {open ? (
        <div ref={panelRef} role="menu" aria-label="Ruang kerja" style={style} className={popoverClass}>
          <p className="px-2.5 pt-1 pb-1.5 text-xs font-medium text-muted">Pindah ruang kerja</p>
          {all.map((w) => {
            const on = w.id === active?.id;
            return (
              <Link
                key={w.id}
                role="menuitem"
                href={w.home}
                aria-current={on ? 'true' : undefined}
                onClick={() => {
                  setOpen(false);
                  save.mutate({ lastWorkspace: w.id });
                }}
                className={clsx('flex items-center gap-3 rounded-xl px-2 py-1.5', on ? 'bg-lime-tint' : 'hover:bg-surface-2')}
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: w.color, color: w.ink }}>
                  <WorkspaceGlyph icon={w.icon} size={16} />
                </span>
                <span className={clsx('min-w-0 flex-1 truncate text-[13px]', on && 'font-semibold')}>{w.name}</span>
                {on ? <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent-hover" /> : null}
              </Link>
            );
          })}
          <div className="my-1.5 h-px bg-border" />
          <Link role="menuitem" href="/start" onClick={() => setOpen(false)} className="flex h-9 items-center rounded-xl px-2.5 text-[13px] font-medium hover:bg-surface-2">
            Semua ruang kerja
          </Link>
        </div>
      ) : null}
    </>
  );
}
