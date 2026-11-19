'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { defaultIdentity } from '@vantor/contracts';
import { UserAvatar } from '@/components/identity';
import { VantorLogo, VantorSymbol } from '@/components/brand';
import { IconChevronsLeft, IconClose, IconLogout, IconMenu } from '@/components/icons';
import { useMe } from '@/features/auth/use-me';
import { roleLabel } from '@/features/dashboard/roles';
import { useUserCards } from '@/features/profile/api';
import { useNavTree } from '@/features/shell/nav';
import { useNavPrefs } from '@/features/shell/prefs';
import { WorkspacePicker } from '@/features/shell/workspace-picker';
import { AskAiButton } from '@/features/assistant/panel';
import { ModuleGate } from '@/features/admin/modules/gate';
import { NAV_SEARCH_ID, NavTree } from '@/features/shell/sidebar';
import { api, ApiError } from '@/lib/api';

/** Account row at the foot of the sidebar: profile link + sign out (rail: avatar only). */
function UserCard({ rail, onLogout }: { rail?: boolean; onLogout: () => void }) {
  const { data: me } = useMe();
  const { data: cards } = useUserCards(me ? [me.id] : []);
  const card = cards?.[0];
  const color = card?.color ?? (me ? defaultIdentity(me.id).color : 'LANGIT');
  const avatar = (size: number, decorative?: boolean) => <UserAvatar name={me?.fullName ?? ''} color={color} photoUrl={card?.photoUrl} size={size} decorative={decorative} />;
  if (rail) {
    return (
      <Link href="/account" aria-label={`Profil saya (${me?.fullName ?? ''})`} title={me?.fullName} className="rounded-full">
        {avatar(38)}
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-2.5 px-1">
      <Link href="/account" title="Profil saya" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-full">
        {avatar(38, true)}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold" data-testid="current-user">
            {me ? me.fullName : '…'}
          </span>
          <span className="block truncate text-xs text-muted">{me ? roleLabel(me.roles) : ''}</span>
        </span>
      </Link>
      <button type="button" onClick={onLogout} aria-label="Keluar" title="Keluar" className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground">
        <IconLogout size={17} />
      </button>
    </div>
  );
}

/**
 * Floating sidebar (v0.10.2, ADR-036): 272 px ↔ 76 px dock. The width animates; the content
 * switches between the wide and rail layouts and fades in (no motion with reduced motion).
 */
function DesktopSidebar({ onLogout }: { onLogout: () => void }) {
  const pathname = usePathname();
  const { sections } = useNavTree();
  const { prefs, setRail, toggleGroup } = useNavPrefs();
  const rail = prefs.rail;
  const onAssistant = pathname?.startsWith('/assistant');
  return (
    <aside
      data-shell-sidebar
      className={clsx(
        'hidden shrink-0 transition-[width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none md:block print:!hidden',
        rail ? 'w-[76px]' : 'w-[272px]',
      )}
    >
      <div className="sticky top-4 flex h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-card">
        <div key={rail ? 'rail' : 'wide'} className={clsx('flex min-h-0 flex-1 flex-col gap-2 animate-[sb-fade_.28s_ease-out] motion-reduce:animate-none', rail ? 'items-center px-2.5 py-3.5' : 'p-3')}>
          <div className={clsx('flex shrink-0 items-center', rail ? 'flex-col gap-2.5 pt-1' : 'h-11 justify-between pr-0.5 pl-2')}>
            <Link href="/dashboard" aria-label="Vantor — dashboard" className="flex items-center">
              {rail ? <VantorSymbol height={22} /> : <VantorLogo height={22} />}
            </Link>
            <button
              type="button"
              onClick={() => setRail(!rail)}
              aria-label={rail ? 'Lebarkan sidebar' : 'Ciutkan sidebar'}
              title={rail ? 'Lebarkan sidebar' : 'Ciutkan sidebar'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-background text-muted hover:text-foreground"
            >
              <IconChevronsLeft size={18} className={clsx('transition-transform duration-300 motion-reduce:transition-none', rail && 'rotate-180')} />
            </button>
          </div>
          <div className={clsx('shrink-0', rail ? 'mt-1' : 'mt-1 w-full')}>
            <WorkspacePicker rail={rail} />
          </div>
          <div className={clsx('scrollbar-hover min-h-0 flex-1 overflow-y-auto', rail ? 'w-full' : '-mx-1 px-1')}>
            <NavTree sections={sections} pathname={pathname} mode={rail ? 'rail' : 'wide'} openGroups={prefs.open} onToggle={toggleGroup} />
          </div>
          <div className={clsx('flex shrink-0 flex-col gap-2 border-t border-border pt-3', rail ? 'w-full items-center' : '')}>
            {onAssistant ? null : <AskAiButton variant={rail ? 'icon' : 'pill'} />}
            <UserCard rail={rail} onLogout={onLogout} />
          </div>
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
    <header data-shell-header className="flex h-16 items-center justify-between gap-2 px-4 md:hidden print:hidden">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(true)} aria-label="Buka menu" className="relative inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface shadow-card">
          <IconMenu size={18} />
          {pending ? <span aria-hidden className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full border-2 border-surface bg-danger-dot" /> : null}
        </button>
        <Link href="/dashboard" aria-label="Vantor — dashboard" className="flex h-9 items-center">
          <VantorLogo height={20} />
        </Link>
      </div>
      {pathname?.startsWith('/assistant') ? null : <AskAiButton variant="icon" />}
      <dialog
        ref={ref}
        onClose={() => setOpen(false)}
        aria-label="Menu"
        className="fixed inset-y-3 left-3 m-0 h-[calc(100%-1.5rem)] max-h-none w-[300px] max-w-[85vw] rounded-panel bg-surface p-0 text-foreground shadow-pop backdrop:bg-black/35"
      >
        {open ? (
          <div className="scrollbar-none flex h-full flex-col gap-3 overflow-y-auto p-3.5">
            <div className="flex items-center justify-between pl-1.5">
              <VantorLogo height={20} />
              <button type="button" onClick={() => setOpen(false)} aria-label="Tutup menu" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-background">
                <IconClose size={16} />
              </button>
            </div>
            <WorkspacePicker />
            <NavTree sections={sections} pathname={pathname} mode="drawer" openGroups={prefs.open} onToggle={toggleGroup} onNavigate={() => setOpen(false)} />
            <div className="mt-auto border-t border-border pt-3">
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
      <Suspense fallback={<aside className="hidden w-[272px] shrink-0 md:block" />}>
        <DesktopSidebar onLogout={logout} />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense fallback={<header className="h-16 md:hidden" />}>
          <MobileHeader onLogout={logout} />
        </Suspense>
        <main className="min-w-0 flex-1 space-y-4 px-4 pt-2 pb-6 md:px-1 md:pt-1">
          {/* The gate reads the URL (usePathname): outside Suspense the production prerender stops. The
              fallback is the page itself, so the static shell is what it was before the gate. */}
          <Suspense fallback={children}>
            <ModuleGate>{children}</ModuleGate>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
