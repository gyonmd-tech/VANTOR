'use client';

import Link from 'next/link';
import { useLaborCostCard, usePayrollAccess } from './data';
import { rpShort } from './ui';

const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/** v0.12.4 R7: last paid month's labor cost, for the HRD and Analitik dashboards (only for payroll viewers). */
export function LaborCostCard({ className }: { className?: string }) {
  const access = usePayrollAccess();
  const q = useLaborCostCard(access.view);
  if (!access.view || !q.data) return null;
  const d = q.data;
  const pct = d.pctVsPrevious;
  return (
    <Link
      href="/hrd/penggajian/laporan"
      className={`group flex flex-col gap-1 rounded-panel bg-surface p-5 transition hover:shadow-md ${className ?? ''}`}
      data-testid="labor-cost-card"
    >
      <span className="text-xs text-muted">
        Biaya tenaga kerja{' '}
        {d.month ? `${MONTHS[Number(d.month.slice(5, 7)) - 1]} ${d.month.slice(0, 4)}` : ''}
      </span>
      <span className="tabular text-[26px] leading-8 font-semibold">
        {d.month ? (d.amountsVisible ? rpShort(d.total) : '•••') : '—'}
      </span>
      <span className="text-xs text-muted">
        {d.month ? `${d.people} karyawan dibayar` : 'Belum ada siklus gaji yang disetujui'}
        {pct !== null && d.amountsVisible ? (
          <span className={pct > 0 ? 'text-warning' : 'text-success'}>
            {' '}
            · {pct > 0 ? '+' : ''}
            {String(pct).replace('.', ',')}% vs bulan sebelumnya
          </span>
        ) : null}
      </span>
      <span className="text-xs font-medium text-foreground/70 group-hover:text-foreground">
        Lihat laporan →
      </span>
    </Link>
  );
}
