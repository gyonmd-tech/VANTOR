'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { useMe } from '@/features/auth/use-me';
import { api, ApiError } from '@/lib/api';

/** Module navigation mirrors docs/foundation/03 (milestone shown for modules not built yet). */
const NAV: { href: string; label: string; milestone?: string }[] = [
  { href: '/products', label: 'Produk' },
  { href: '#inventory', label: 'Inventory', milestone: 'M2' },
  { href: '#purchasing', label: 'Purchasing', milestone: 'M3' },
  { href: '#accounting', label: 'Accounting', milestone: 'M4' },
  { href: '#sales', label: 'Sales Grosir', milestone: 'M5' },
  { href: '#distribution', label: 'Distribusi', milestone: 'M6' },
  { href: '#pos', label: 'POS Kasir', milestone: 'M7' },
];

/**
 * Reads the URL (usePathname), so it lives in its own <Suspense> boundary: with Cache Components a
 * URL hook outside Suspense blocks prerendering of every route under this layout.
 */
function ModuleNav({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Modul" className="space-y-0.5 p-2">
      {NAV.map((item) =>
        item.milestone ? (
          <span key={item.href} className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-muted/70" aria-disabled>
            {item.label}
            <span className="text-[10px] uppercase tracking-wide">{item.milestone}</span>
          </span>
        ) : (
          <Link
            key={item.href}
            href={item.href}
            className={clsx(
              'block rounded-md px-3 py-2 text-sm font-medium',
              pathname?.startsWith(item.href) ? 'bg-primary/10 text-primary' : 'hover:bg-background',
            )}
          >
            {item.label}
          </Link>
        ),
      )}
    </nav>
  );
}

function ActiveModuleNav() {
  return <ModuleNav pathname={usePathname()} />;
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
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground">S</span>
          <span className="font-semibold">Sinergi ERP</span>
        </div>
        <Suspense fallback={<ModuleNav pathname={null} />}>
          <ActiveModuleNav />
        </Suspense>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 md:px-6">
          <span className="text-sm text-muted">PT Sumber Makmur Distribusi</span>
          <div className="flex items-center gap-3">
            <span className="text-sm" data-testid="current-user">
              {me.data ? me.data.fullName : '…'}
            </span>
            <Button variant="ghost" onClick={logout}>
              Keluar
            </Button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
