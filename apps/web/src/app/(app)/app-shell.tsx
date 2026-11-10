'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ADMIN_AREA_PERMISSIONS, INVENTORY_AREA_PERMISSIONS, P } from '@vantor/contracts';
import { Avatar } from '@/components/kit';
import { CountBadge } from '@/components/ui';
import { IconBox, IconCheck, IconChevronRight, IconDashboard, IconLogout, IconSettings, IconTag, IconUser } from '@/components/icons';
import { useHydrated, useMe } from '@/features/auth/use-me';
import { useApprovalCount } from '@/features/admin/api';
import { roleLabel } from '@/features/dashboard/roles';
import { api, ApiError } from '@/lib/api';

type NavItem = { href: string; label: string; icon?: ReactNode; badge?: number; count?: number };
type Soon = { label: string; milestone: string };

/** Modules not built yet (docs/living/ROADMAP.md), shown greyed with their milestone. */
const SOON: Soon[] = [
  { label: 'Purchasing', milestone: 'M3' },
  { label: 'Accounting', milestone: 'M4' },
  { label: 'Sales Grosir', milestone: 'M5' },
  { label: 'Distribusi', milestone: 'M6' },
  { label: 'POS Kasir', milestone: 'M7' },
];

function useNav() {
  const me = useMe();
  const hydrated = useHydrated();
  const count = useApprovalCount();
  const perms = me.data?.permissions ?? [];
  const pending = hydrated ? (count.data?.pending ?? 0) : 0;
  const work: NavItem[] = [
    { href: '/dashboard', label: 'Dashboard', icon: <IconDashboard /> },
    { href: '/approvals', label: 'Approval', icon: <IconCheck />, badge: pending },
    ...(perms.includes(P.product.view) ? [{ href: '/products', label: 'Produk', icon: <IconTag /> }] : []),
    ...(INVENTORY_AREA_PERMISSIONS.some((p) => perms.includes(p)) ? [{ href: '/inventory', label: 'Inventory', icon: <IconBox /> }] : []),
  ];
  const system: NavItem[] = [
    ...(ADMIN_AREA_PERMISSIONS.some((p) => perms.includes(p)) ? [{ href: '/admin', label: 'Administrasi', icon: <IconSettings /> }] : []),
    { href: '/account', label: 'Akun saya', icon: <IconUser /> },
  ];
  return { work, system, pending, me: me.data };
}

const isActive = (pathname: string | null, href: string) => pathname === href || (pathname?.startsWith(`${href}/`) ?? false);

function NavLink({ item, pathname }: { item: NavItem; pathname: string | null }) {
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'flex h-10 items-center gap-3 rounded-xl px-3 text-sm',
        active ? 'bg-primary text-primary-foreground' : 'hover:bg-surface-2',
      )}
    >
      {item.icon}
      <span className="flex-1">{item.label}</span>
      {item.badge ? (
        <span className={clsx('inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold', active ? 'bg-primary-foreground text-primary' : 'bg-primary text-primary-foreground')} aria-label={`${item.badge} menunggu`}>
          {item.badge}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Reads the URL (usePathname), so it lives in its own <Suspense> boundary: with Cache Components a
 * URL hook outside Suspense blocks prerendering of every route under this layout.
 */
function SideNav({ pathname, onLogout }: { pathname: string | null; onLogout: () => void }) {
  const { work, system, pending, me } = useNav();
  return (
    <div className="flex h-full flex-col gap-4">
      <nav aria-label="Menu utama" className="flex flex-col gap-0.5">
        {work.map((i) => (
          <NavLink key={i.href} item={i} pathname={pathname} />
        ))}
        <p className="mt-4 mb-1 px-3 text-xs text-muted">Segera hadir</p>
        {SOON.map((s) => (
          <span key={s.label} className="flex h-9 items-center justify-between px-3 text-sm text-muted" aria-disabled>
            {s.label}
            <span className="text-[11px] tracking-wide">{s.milestone}</span>
          </span>
        ))}
        <p className="mt-4 mb-1 px-3 text-xs text-muted">Ruang kerja</p>
        {system.map((i) => (
          <NavLink key={i.href} item={i} pathname={pathname} />
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-3">
        {pending > 0 ? (
          <div className="flex flex-col gap-2.5 rounded-tile bg-accent p-4 text-accent-foreground">
            <p className="text-sm font-semibold">Antrean approval</p>
            <p className="text-[13px]">{pending} dokumen menunggu keputusan Anda</p>
            <Link href="/approvals" className="flex h-10 items-center justify-between rounded-full bg-surface px-4 text-[13px] font-medium text-foreground">
              Tinjau sekarang
              <IconChevronRight size={14} />
            </Link>
          </div>
        ) : null}
        <div className="flex items-center gap-2.5 rounded-card bg-surface-2 p-2.5">
          <Avatar name={me?.fullName ?? ''} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium" data-testid="current-user">
              {me ? me.fullName : '…'}
            </span>
            <span className="block truncate text-xs text-muted">{me ? roleLabel(me.roles) : ''}</span>
          </span>
          <button type="button" onClick={onLogout} aria-label="Keluar" title="Keluar" className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface">
            <IconLogout size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Phone navigation: the built modules as a scrollable pill strip under the header. */
function MobileNav({ pathname }: { pathname: string | null }) {
  const { work, system } = useNav();
  return (
    <nav aria-label="Menu utama (ponsel)" className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden">
      {[...work, ...system].map((i) => {
        const active = isActive(pathname, i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? 'page' : undefined}
            className={clsx('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium', active ? 'bg-primary text-primary-foreground' : 'bg-surface')}
          >
            {i.label}
            {i.badge ? <CountBadge value={i.badge} /> : null}
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveSideNav({ onLogout }: { onLogout: () => void }) {
  return <SideNav pathname={usePathname()} onLogout={onLogout} />;
}
function ActiveMobileNav() {
  return <MobileNav pathname={usePathname()} />;
}

function Brand() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5 text-lg font-medium">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary font-semibold text-accent">V</span>
      Vantor
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace('/login');
  }, [me.error, router]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.clear();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen md:flex md:gap-4 md:p-4">
      <aside className="hidden w-64 shrink-0 md:block">
        <div className="sticky top-4 flex h-[calc(100vh-2rem)] flex-col gap-4 overflow-y-auto rounded-panel bg-surface p-4">
          <div className="flex items-center justify-between">
            <Brand />
          </div>
          <div className="flex items-center gap-2.5 rounded-card bg-surface-2 p-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-surface text-xs font-semibold">SMD</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">Sumber Makmur</span>
              <span className="block truncate text-xs text-muted">PT Sumber Makmur Distribusi</span>
            </span>
          </div>
          <Suspense fallback={<SideNav pathname={null} onLogout={logout} />}>
            <ActiveSideNav onLogout={logout} />
          </Suspense>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-2 px-4 md:hidden">
          <Brand />
          <div className="flex items-center gap-2">
            <span className="max-w-36 truncate text-sm">{me.data?.fullName ?? ''}</span>
            <button type="button" onClick={logout} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[13px] font-medium">
              <IconLogout size={15} />
              Keluar
            </button>
          </div>
        </header>
        <Suspense fallback={<MobileNav pathname={null} />}>
          <ActiveMobileNav />
        </Suspense>
        <main className="min-w-0 flex-1 space-y-4 px-4 pt-2 pb-6 md:px-1 md:pt-1">{children}</main>
      </div>
    </div>
  );
}
