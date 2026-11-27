'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { IconCalc, IconCalendar, IconClock, IconPlus, IconUser } from '@/components/icons';
import { useMe } from '@/features/auth/use-me';

/**
 * Phone-first frame for the Absensi workspace (kanvas "Karyawan (HP)"): a 440 px column with a soft
 * tinted top and the employee's bottom menu. On a desktop it simply sits centred.
 */
export function PhoneScreen({ tint = '#EEF6D6', children, nav = true, label }: { tint?: string; children: ReactNode; nav?: boolean; label: string }) {
  return (
    <div className="mx-auto flex w-full max-w-[440px] flex-col">
      <section aria-label={label} className="relative flex min-h-[calc(100dvh-6rem)] flex-col gap-4 rounded-panel px-[18px] pt-[18px] pb-4 md:min-h-[calc(100dvh-2rem)]" style={{ background: `linear-gradient(180deg, ${tint} 0%, var(--color-background) 42%)` }}>
        {children}
        {nav ? <AbsensiNav /> : null}
      </section>
      <p className="mt-2 text-center text-[11px] text-muted print:hidden">Pratinjau dengan data contoh · masuk sebagai Dewi Santika (Kasir, Toko Bekasi)</p>
    </div>
  );
}

const ITEMS = [
  { href: '/absensi', label: 'Absen', Icon: IconClock, match: (p: string) => p === '/absensi' || p.startsWith('/absensi/riwayat') },
  { href: '/absensi/jadwal', label: 'Jadwal', Icon: IconCalendar, match: (p: string) => p.startsWith('/absensi/jadwal') },
  { href: '/absensi/ajukan', label: 'Ajukan', Icon: IconPlus, match: (p: string) => p.startsWith('/absensi/ajukan') },
  { href: '/absensi/slip', label: 'Gaji', Icon: IconCalc, match: (p: string) => p.startsWith('/absensi/slip') },
  { href: '/absensi/saya', label: 'Saya', Icon: IconUser, match: (p: string) => p.startsWith('/absensi/saya') },
];

export function AbsensiNav() {
  const path = usePathname() ?? '';
  // Gaji follows the Penggajian module switch (ADR-037).
  const payrollOff = useMe().data?.modulesOff?.includes('penggajian') ?? false;
  const items = ITEMS.filter((i) => !(payrollOff && i.href === '/absensi/slip'));
  return (
    <nav aria-label="Menu karyawan" className={clsx('sticky bottom-3 mt-auto grid rounded-[24px] bg-surface p-1.5 shadow-[0_8px_24px_rgb(15_20_27/0.08)] print:hidden', items.length === 5 ? 'grid-cols-5' : 'grid-cols-4')}>
      {items.map(({ href, label, Icon, match }) => {
        const on = match(path);
        return (
          <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={clsx('flex flex-col items-center gap-0.5 rounded-[18px] py-2 text-[11px]', on ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted')}>
            <Icon size={20} className={on ? 'text-[#C6EA1E]' : undefined} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function BackHeader({ title, sub, back = '/absensi' }: { title: string; sub?: string; back?: string }) {
  return (
    <header className="flex items-center gap-2.5">
      <Link href={back} aria-label="Kembali" className="flex h-10 w-10 items-center justify-center rounded-full bg-surface/80">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m15 6-6 6 6 6" />
        </svg>
      </Link>
      <span>
        {sub ? <span className="block text-xs text-muted">{sub}</span> : null}
        <span className="block text-lg font-semibold">{title}</span>
      </span>
    </header>
  );
}
