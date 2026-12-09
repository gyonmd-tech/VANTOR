'use client';

import clsx from 'clsx';
import type { ReactNode } from 'react';
import { RUN_STATUS_LABEL, type PayItemStatus, type PayRunStatus, type RunDto } from '@vantor/contracts';
import { ApiError } from '@/lib/api';
import { formatRupiah, formatRupiahShort } from '@/lib/format';
import { monthName } from '@/features/hr/format';
import { useMe } from '@/features/auth/use-me';

export const card = 'rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]';
export const rp = (v: string | null | undefined) => (v === null || v === undefined ? '•••' : formatRupiah(Number(v).toFixed(0)));
export const rpShort = (v: string | null | undefined) => (v === null || v === undefined ? '•••' : formatRupiahShort(v));
export const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Terjadi kesalahan.');

/** "Oktober 2026" for a monthly run, "Minggu 5–11 Okt 2026" for a weekly one. */
export function runName(r: Pick<RunDto, 'kind' | 'periodFrom' | 'periodTo'> & { meta?: RunDto['meta'] }): string {
  if ((r.kind === 'THR' || r.kind === 'BONUS') && r.meta?.title) return r.meta.title;
  const [y, m] = r.periodFrom.split('-').map(Number) as [number, number];
  if (r.kind === 'BULANAN') return `${monthName(m)} ${y}`;
  const [, m2, d2] = r.periodTo.split('-').map(Number) as [number, number, number];
  return `Minggu ${Number(r.periodFrom.slice(8, 10))}${m2 !== m ? ` ${monthName(m, false)}` : ''}–${d2} ${monthName(m2, false)} ${r.periodTo.slice(0, 4)}`;
}

const RUN_TONE: Record<PayRunStatus, string> = {
  DRAF: 'bg-surface-2 text-muted',
  MENUNGGU_PERSETUJUAN: 'bg-warning-soft text-warning',
  DISETUJUI: 'bg-info-soft text-info',
  DIBAYAR_SEBAGIAN: 'bg-hr-soft text-hr',
  DIBAYAR: 'bg-success-soft text-success',
  DITUTUP: 'bg-surface-2 text-foreground',
};
export function RunStatusPill({ status }: { status: PayRunStatus }) {
  return <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', RUN_TONE[status])}>{RUN_STATUS_LABEL[status]}</span>;
}

const ITEM: Record<PayItemStatus, [string, string]> = { TERTUNDA: ['Tertunda', 'bg-warning-soft text-warning'], DIBAYAR: ['Dibayar', 'bg-success-soft text-success'], GAGAL: ['Gagal', 'bg-danger-soft text-danger'] };
export function ItemStatusPill({ status }: { status: PayItemStatus }) {
  return <span className={clsx('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', ITEM[status][1])}>{ITEM[status][0]}</span>;
}

/** Big number tile used across the payroll pages. */
export function Stat({ label, value, sub, tone, testId }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ink' | 'warn'; testId?: string }) {
  return (
    <div className={clsx(card, 'flex min-w-0 flex-col gap-1 p-4', tone === 'ink' && '!bg-primary text-primary-foreground', tone === 'warn' && '!bg-warning-soft')} data-testid={testId}>
      <span className={clsx('text-xs font-medium', tone === 'ink' ? 'opacity-70' : 'text-muted')}>{label}</span>
      <span className="truncate text-[22px] leading-7 font-semibold tabular-nums">{value}</span>
      {sub ? <span className={clsx('text-xs', tone === 'ink' ? 'opacity-70' : 'text-muted')}>{sub}</span> : null}
    </div>
  );
}

export function Masked() {
  return (
    <p className="flex items-center gap-2 rounded-card bg-surface-2 px-3 py-2 text-xs text-muted" data-testid="amounts-masked">
      Nominal per orang tersamar untuk peran Anda. Hanya Manajer HRD dan Manajer Keuangan yang melihat angka lengkap.
    </p>
  );
}

export function NoAccess() {
  const off = useMe().data?.modulesOff?.includes('penggajian');
  return (
    <p className="rounded-card bg-surface p-6 text-sm text-muted" data-testid={off ? 'module-off' : 'no-access'}>
      {off ? 'Modul Penggajian sedang dimatikan. Datanya tetap tersimpan; admin bisa menyalakannya di Administrasi › Modul.' : 'Anda tidak punya akses ke Penggajian.'}
    </p>
  );
}
