'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { P } from '@vantor/contracts';
import { useMe } from '@/features/auth/use-me';

/** Sections of the Inventory area (spec m2-inventory C10), each shown with its permission. */
export const INVENTORY_SECTIONS: { href: string; label: string; perm: string }[] = [
  { href: '/inventory', label: 'Stok', perm: P.stock.view },
  { href: '/inventory/stock-card', label: 'Kartu stok', perm: P.stock.view },
  { href: '/inventory/transfers', label: 'Transfer', perm: P.stock.view },
  { href: '/inventory/counts', label: 'Stock opname', perm: P.stock.view },
  { href: '/inventory/adjustments', label: 'Penyesuaian', perm: P.stock.view },
  { href: '/inventory/exceptions', label: 'Pengecualian & ED', perm: P.stock.view },
  { href: '/inventory/reorder', label: 'Titik pesan ulang', perm: P.stock.view },
];

export function InventoryNav() {
  const pathname = usePathname();
  const { data: me } = useMe();
  const perms = new Set(me?.permissions ?? []);
  const isActive = (href: string) => (href === '/inventory' ? pathname === '/inventory' : pathname.startsWith(href));
  return (
    <nav aria-label="Inventory" className="flex max-w-full gap-0.5 self-start overflow-x-auto rounded-full bg-surface p-1">
      {INVENTORY_SECTIONS.filter((s) => perms.has(s.perm)).map((s) => (
        <Link
          key={s.href}
          href={s.href}
          aria-current={isActive(s.href) ? 'page' : undefined}
          className={clsx('inline-flex h-9 items-center whitespace-nowrap rounded-full px-4 text-[13px] font-medium', isActive(s.href) ? 'bg-primary text-primary-foreground' : 'hover:bg-surface-2')}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}
