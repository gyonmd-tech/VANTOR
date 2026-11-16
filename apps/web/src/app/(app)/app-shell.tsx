'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { defaultIdentity } from '@vantor/contracts';
import { UserAvatar } from '@/components/identity';
import { VantorLogo, VantorSymbol } from '@/components/brand';
import { IconChevronRight, IconClose, IconLogout, IconMenu, IconSidebar } from '@/components/icons';
import { useMe } from '@/features/auth/use-me';
import { roleLabel } from '@/features/dashboard/roles';
import { useUserCards } from '@/features/profile/api';
import { useNavTree } from '@/features/shell/nav';
import { useActiveWorkspace, WorkspaceGlyph } from '@/features/workspace/workspace';
import { useNavPrefs } from '@/features/shell/prefs';
import { AskAiButton } from '@/features/assistant/panel';
import { NAV_SEARCH_ID, NavTree } from '@/features/shell/sidebar';
import { api, ApiError } from '@/lib/api';

function Brand({ compact }: { compact?: boolean }) {
  return (
    <Link href="/dashboard" aria-label="Vantor — dashboard" className="flex h-9 items-center">
      {compact ? <VantorSymbol height={20} /> : <VantorLogo height={22} />}
    </Link>
  );
}

function UserCard({ rail, onLogout }: { rail?: boolean; onLogout: () => void }) {
  const { data: me } = useMe();
  const { data: cards } = useUserCards(me ? [me.id] : []);
  const card = cards?.[0];
  const color = card?.color ?? (me ? defaultIdentity(me.id).color : 'LANGIT');
  const avatar = (size: number, decorative?: boolean) => <UserAvatar name={me?.fullName ?? ''} color={color} photoUrl={card?.photoUrl} size={size} decorative={decorative} />;
  if (rail) {
    return (
      <button type="button" onClick={onLogout} aria-label={`Keluar (${me?.fullName ?? ''})`} title="Keluar" className="rounded-full">
        {avatar(40)}
      </button>
    );
  }
  return (
    <div className="flex items-center gap-2.5 rounded-card bg-surface-2 p-2">
      <Link href="/account" title="Profil saya" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-card">
        {avatar(36, true)}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium" data-testid="current-user">
            {me ? me.fullName : '…'}
          </span>
          <span className="block truncate text-xs text-muted">{me ? roleLabel(me.roles) : ''}</span>
        </span>
      </Link>
      <button type="button" onClick={onLogout} aria-label="Keluar" title="Keluar" className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface">
        <IconLogout size={16} />
      </button>
    </div>
  );
}

/** Head of the sidebar: the active workspace; opens the workspace picker (ADR-032). */
function WorkspaceSwitch({ rail }: { rail?: boolean }) {
  const { active, all } = useActiveWorkspace();
  if (all.length < 2) return null;
  const label = active ? `Ruang kerja: ${active.name}. Pindah ruang kerja` : 'Pilih ruang kerja';
  if (rail) {
    return (
      <Link href="/start" aria-label={label} title={label} className="inline-flex h-10 w-10 items-center justify-center rounded-full" style={{ background: active?.color ?? 'var(--color-surface-2)', color: active?.ink ?? 'inherit' }}>
        {active ? <WorkspaceGlyph icon={active.icon} size={18} /> : '…'}
      </Link>
    );
  }
  return (
    <Link href="/start" aria-label={label} data-testid="workspace-switch" className="flex items-center gap-2.5 rounded-card bg-surface-2 p-2 hover:brightness-[0.98]">
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]" style={{ background: active?.color ?? 'var(--color-surface)', color: active?.ink ?? 'inherit' }}>
        {active ? <WorkspaceGlyph icon={active.icon} size={18} /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted">Ruang kerja</span>
        <span className="block truncate text-sm font-medium">{active?.name ?? 'Pilih ruang kerja'}</span>
      </span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M7 7h11l-3-3M17 17H6l3 3" />
      </svg>
    </Link>
  );
}

function ApprovalCard({ pending, rail }: { pending: number; rail?: boolean }) {
  if (!pending) return null;
  return rail ? (
    <Link href="/approvals" aria-label={`${pending} approval menunggu Anda`} className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-accent text-[13px] font-semibold text-accent-foreground">
      {pending}
    </Link>
  ) : (
    <Link href="/approvals" className="flex items-center gap-2.5 rounded-tile bg-accent p-3 text-accent-foreground hover:brightness-[0.98]">
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-[13px] font-semibold text-accent">{pending}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold">Antrean approval</span>
        <span className="block text-xs">menunggu keputusan Anda</span>
      </span>
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface text-foreground">
        <IconChevronRight size={14} />
      </span>
    </Link>
  );
}

/** Desktop sidebar (wide or rail). Reads the URL, so it renders inside <Suspense>. */
function DesktopSidebar({ onLogout }: { onLogout: () => void }) {
  const pathname = usePathname();
  const { sections, pending } = useNavTree();
  const { prefs, setRail, toggleGroup } = useNavPrefs();
  const rail = prefs.rail;
  return (
    <aside className={clsx('hidden shrink-0 md:block print:!hidden', rail ? 'w-[76px]' : 'w-[284px]')}>
      <div
        className={clsx(
          'sticky top-4 flex h-[calc(100vh-2rem)] flex-col gap-3 rounded-panel bg-surface',
          rail ? 'items-center px-2.5 py-3' : 'scrollbar-none overflow-y-auto p-3.5',
        )}
      >
        <div className={clsx('flex items-center', rail ? 'flex-col gap-2' : 'justify-between px-0.5')}>
          <Brand compact={rail} />
          <button
            type="button"
            onClick={() => setRail(!rail)}
            aria-label={rail ? 'Lebarkan sidebar' : 'Ciutkan sidebar'}
            title={rail ? 'Lebarkan sidebar' : 'Ciutkan sidebar'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 hover:brightness-95"
          >
            <IconSidebar size={16} />
          </button>
        </div>
        <WorkspaceSwitch rail={rail} />
        <NavTree sections={sections} pathname={pathname} mode={rail ? 'rail' : 'wide'} openGroups={prefs.open} onToggle={toggleGroup} />
        <div className={clsx('mt-auto flex flex-col gap-2.5', rail && 'items-center')}>
          {pathname.startsWith('/assistant') ? null : <AskAiButton variant={rail ? 'icon' : 'pill'} className={rail ? undefined : 'w-full justify-center'} />}
          <ApprovalCard pending={pending} rail={rail} />
          <UserCard rail={rail} onLogout={onLogout} />
        </div>
      </div>
    </aside>
  );
}

/** Phone: header with a menu button that opens a left drawer (native <dialog>: focus trap, Esc). */
function MobileHeader({ onLogout }: { onLogout: () => void }) {
  const pathname = usePathname();
  const { sections, pending } = useNavTree();
  const { prefs, toggleGroup } = useNavPrefs();
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <header className="flex h-16 items-center justify-between gap-2 px-4 md:hidden print:hidden">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(true)} aria-label="Buka menu" className="relative inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface">
          <IconMenu size={18} />
          {pending ? <span aria-hidden className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full border-2 border-surface bg-danger-dot" /> : null}
        </button>
        <Brand />
      </div>
      <div className="flex items-center gap-2">
        {pathname.startsWith('/assistant') ? null : <AskAiButton variant="icon" />}
        <button type="button" onClick={onLogout} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[13px] font-medium">
          <IconLogout size={15} />
          Keluar
        </button>
      </div>
      <dialog
        ref={ref}
        onClose={() => setOpen(false)}
        aria-label="Menu"
        className="fixed inset-y-0 left-0 m-0 h-full max-h-none w-[300px] max-w-[85vw] rounded-r-panel bg-surface p-0 text-foreground backdrop:bg-black/35"
      >
        {open ? (
          <div className="scrollbar-none flex h-full flex-col gap-3 overflow-y-auto p-3.5">
            <div className="flex items-center justify-between">
              <Brand />
              <button type="button" onClick={() => setOpen(false)} aria-label="Tutup menu" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-2">
                <IconClose size={16} />
              </button>
            </div>
            <WorkspaceSwitch />
            <NavTree sections={sections} pathname={pathname} mode="drawer" openGroups={prefs.open} onToggle={toggleGroup} onNavigate={() => setOpen(false)} />
            <div className="mt-auto flex flex-col gap-2.5">
              <ApprovalCard pending={pending} />
              <UserCard onLogout={onLogout} />
            </div>
          </div>
        ) : null}
      </dialog>
    </header>
  );
}

/** Ctrl/⌘ K focuses the menu search (expanding the rail first). */
function useMenuShortcut() {
  const { prefs, setRail } = useNavPrefs();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (prefs.rail) setRail(false);
        requestAnimationFrame(() => document.getElementById(NAV_SEARCH_ID)?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prefs.rail, setRail]);
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  useMenuShortcut();

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace(`/login?expired=1&next=${encodeURIComponent(window.location.pathname)}`);
  }, [me.error, router]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.clear();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen md:flex md:gap-4 md:p-4 print:block print:p-0">
      <Suspense fallback={<aside className="hidden w-[284px] shrink-0 md:block" />}>
        <DesktopSidebar onLogout={logout} />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense fallback={<header className="h-16 md:hidden" />}>
          <MobileHeader onLogout={logout} />
        </Suspense>
        <main className="min-w-0 flex-1 space-y-4 px-4 pt-2 pb-6 md:px-1 md:pt-1">{children}</main>
      </div>
    </div>
  );
}
