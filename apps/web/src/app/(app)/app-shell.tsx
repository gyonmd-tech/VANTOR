'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ADMIN_AREA_PERMISSIONS, INVENTORY_AREA_PERMISSIONS } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { useHydrated, useMe } from '@/features/auth/use-me';
import { useApprovalCount } from '@/features/admin/api';
import { api, ApiError } from '@/lib/api';

type NavItem = { href: string; label: string; milestone?: string; badge?: number };

/** Module navigation mirrors docs/foundation/03 (milestone shown for modules not built yet). */
const MODULES: NavItem[] = [
  { href: '/products', label: 'Produk' },
  { href: '/inventory', label: 'Inventory' },
  { href: '#purchasing', label: 'Purchasing', milestone: 'M3' },
  { href: '#accounting', label: 'Accounting', milestone: 'M4' },
  { href: '#sales', label: 'Sales Grosir', milestone: 'M5' },
  { href: '#distribution', label: 'Distribusi', milestone: 'M6' },
  { href: '#pos', label: 'POS Kasir', milestone: 'M7' },
];

function useNav() {
  const me = useMe();
  const hydrated = useHydrated();
  const count = useApprovalCount();
  const perms = me.data?.permissions ?? [];
  const isAdmin = ADMIN_AREA_PERMISSIONS.some((p) => perms.includes(p));
  const hasInventory = INVENTORY_AREA_PERMISSIONS.some((p) => perms.includes(p));
  const work: NavItem[] = [
    { href: '/approvals', label: 'Approval', badge: hydrated ? (count.data?.pending ?? 0) : 0 },
    ...MODULES.filter((m) => m.href !== '/inventory' || hasInventory),
  ];
  const system: NavItem[] = [...(isAdmin ? [{ href: '/admin', label: 'Administrasi' }] : []), { href: '/account', label: 'Akun saya' }];
  return { work, system };
}

function NavLink({ item, pathname, compact }: { item: NavItem; pathname: string | null; compact?: boolean }) {
  if (item.milestone) {
    return (
      <span className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-muted/70" aria-disabled>
        {item.label}
        <span className="text-[10px] uppercase tracking-wide">{item.milestone}</span>
      </span>
    );
  }
  const active = pathname?.startsWith(item.href) ?? false;
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap',
        active ? 'bg-primary/10 text-primary' : 'hover:bg-background',
        compact && 'py-1.5',
      )}
    >
      {item.label}
      {item.badge ? (
        <span className="rounded-full bg-danger px-1.5 text-xs font-semibold text-white" aria-label={`${item.badge} menunggu`}>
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
function SideNav({ pathname }: { pathname: string | null }) {
  const { work, system } = useNav();
  return (
    <nav aria-label="Menu utama" className="space-y-4 p-2">
      <div className="space-y-0.5">
        {work.map((i) => (
          <NavLink key={i.href} item={i} pathname={pathname} />
        ))}
      </div>
      <div className="space-y-0.5 border-t border-border pt-3">
        {system.map((i) => (
          <NavLink key={i.href} item={i} pathname={pathname} />
        ))}
      </div>
    </nav>
  );
}

/** Phone navigation: the built modules only, as a scrollable strip under the header. */
function MobileNav({ pathname }: { pathname: string | null }) {
  const { work, system } = useNav();
  const items = [...work.filter((i) => !i.milestone), ...system];
  return (
    <nav aria-label="Menu utama (ponsel)" className="flex gap-1 overflow-x-auto border-b border-border bg-surface px-2 py-1.5 md:hidden">
      {items.map((i) => (
        <NavLink key={i.href} item={i} pathname={pathname} compact />
      ))}
    </nav>
  );
}

function ActiveSideNav() {
  return <SideNav pathname={usePathname()} />;
}
function ActiveMobileNav() {
  return <MobileNav pathname={usePathname()} />;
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
    <div className="flex min-h-screen">
      <aside className="hidden w-56 shrink-0 border-r border-border bg-surface md:block">
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground">V</span>
          <span className="font-semibold">Vantor ERP</span>
        </div>
        <Suspense fallback={<SideNav pathname={null} />}>
          <ActiveSideNav />
        </Suspense>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-2 border-b border-border bg-surface px-4 md:px-6">
          <span className="flex min-w-0 items-center gap-2 text-sm text-muted">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground md:hidden">
              V
            </span>
            <span className="truncate">PT Sumber Makmur Distribusi</span>
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden max-w-40 truncate text-sm sm:inline" data-testid="current-user">
              {me.data ? me.data.fullName : '…'}
            </span>
            <Button variant="ghost" onClick={logout}>
              Keluar
            </Button>
          </div>
        </header>
        <Suspense fallback={<MobileNav pathname={null} />}>
          <ActiveMobileNav />
        </Suspense>
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
