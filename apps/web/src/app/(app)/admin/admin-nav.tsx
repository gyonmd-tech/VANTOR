'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { P } from '@vantor/contracts';
import { useMe } from '@/features/auth/use-me';

/** Sections of the Administrasi area (spec M1a). Each is shown only with its permission. */
export const ADMIN_SECTIONS: { href: string; label: string; group: string; perm?: string; soon?: string }[] = [
  { href: '/admin', label: 'Ringkasan', group: 'Umum', perm: P.system.view },
  { href: '/admin/organization', label: 'Organisasi', group: 'Umum', perm: P.branch.view },
  { href: '/admin/users', label: 'Pengguna', group: 'Akses', perm: P.user.view },
  { href: '/admin/roles', label: 'Peran & izin', group: 'Akses', perm: P.user.view },
  { href: '/admin/settings', label: 'Pengaturan', group: 'Konfigurasi', perm: P.setting.view },
  { href: '/admin/numbering', label: 'Penomoran dokumen', group: 'Konfigurasi', perm: P.numbering.manage },
  { href: '/admin/approval-rules', label: 'Aturan approval', group: 'Konfigurasi', perm: P.approvalRule.manage },
  { href: '/admin/system', label: 'Analitik sistem', group: 'Sistem', perm: P.system.view },
  { href: '/admin/audit', label: 'Audit log', group: 'Sistem', perm: P.audit.view },
  { href: '/products', label: 'Produk', group: 'Master data', perm: P.product.view },
  { href: '/admin/catalog', label: 'Kategori & merek', group: 'Master data', perm: P.product.view },
  { href: '/admin/partners', label: 'Mitra', group: 'Master data', perm: P.partner.view },
  { href: '/admin/prices', label: 'Daftar harga', group: 'Master data', perm: P.price.view },
  { href: '/admin/data-hub', label: 'Data Hub (impor/ekspor)', group: 'Master data', perm: P.datahub.import },
];

export function AdminNav() {
  const pathname = usePathname();
  const { data: me } = useMe();
  const perms = new Set(me?.permissions ?? []);
  const visible = ADMIN_SECTIONS.filter((s) => s.soon || (s.perm && perms.has(s.perm)));
  const groups = [...new Set(visible.map((s) => s.group))];

  const isActive = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname.startsWith(href));

  return (
    <nav aria-label="Administrasi" className="shrink-0 lg:w-56 lg:rounded-panel lg:bg-surface lg:p-3">
      <p className="mb-2 hidden px-3 text-sm font-medium lg:block">Administrasi</p>
      {/* Phone/tablet: one scrollable row. Desktop: grouped vertical list. */}
      <div className="flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-4 lg:overflow-visible">
        {groups.map((g) => (
          <div key={g} className="flex gap-1 lg:block lg:space-y-0.5">
            <p className="hidden px-3 pt-1 text-xs text-muted lg:block">{g}</p>
            {visible
              .filter((s) => s.group === g)
              .map((s) =>
                s.soon ? (
                  <span key={s.href} className="flex items-center justify-between gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-sm text-muted">
                    {s.label}
                    <span className="text-[10px] uppercase">{s.soon}</span>
                  </span>
                ) : (
                  <Link
                    key={s.href}
                    href={s.href}
                    aria-current={isActive(s.href) ? 'page' : undefined}
                    className={clsx(
                      'block whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-medium lg:rounded-xl lg:text-sm',
                      isActive(s.href) ? 'bg-primary text-primary-foreground' : 'bg-surface hover:bg-surface-2 lg:bg-transparent',
                    )}
                  >
                    {s.label}
                  </Link>
                ),
              )}
          </div>
        ))}
      </div>
    </nav>
  );
}
