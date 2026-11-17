'use client';

import { useMemo } from 'react';
import { EMPLOYMENT_TYPES } from '@vantor/contracts';
import { useAttendanceDays, useEmployees, useHrLookups, useHrRequests } from '../data';
import { Donut, KpiTile, MiniBars, PreviewBanner, Sparkline, StackBar, tone } from '../ui';

/**
 * F1 starter for Dasbor HRD: proves the sample data layer end to end (employees, today's attendance,
 * waiting requests). The full dashboard (agenda, 30-day chart, AI questions) arrives in F3.
 */
export function HrdHome() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const employees = useEmployees();
  const days = useAttendanceDays(today);
  const waiting = useHrRequests({ status: 'MENUNGGU' });

  const stats = useMemo(() => {
    const ds = days.data ?? [];
    const count = (s: string[]) => ds.filter((d) => s.includes(d.status)).length;
    return {
      in: count(['HADIR', 'BERLANGSUNG', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG']),
      late: count(['TERLAMBAT']) + ds.filter((d) => d.status === 'BERLANGSUNG' && d.lateMinutes > 0).length,
      missing: count(['BELUM_ABSEN']),
      leave: count(['CUTI', 'SAKIT', 'IZIN']),
      later: count(['BELUM_MULAI', 'LIBUR']),
    };
  }, [days.data]);

  const emps = employees.data ?? [];
  const byType = (Object.keys(EMPLOYMENT_TYPES) as (keyof typeof EMPLOYMENT_TYPES)[]).map((k, i) => ({ label: EMPLOYMENT_TYPES[k], value: emps.filter((e) => e.employmentType === k).length, color: [tone.ink, tone.lime, tone.amber, tone.ai][i]! }));
  const soon = emps.filter((e) => e.contract && e.contract.end >= today && e.contract.end <= addDaysIso(today, 30)).length;
  const scheduled = stats.in + stats.missing;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted">HRD</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Dasbor HRD</h1>
          <p className="mt-0.5 text-sm text-muted" data-testid="hrd-summary">
            {employees.isLoading || days.isLoading ? 'Menghitung…' : `${stats.in} orang sudah masuk, ${stats.missing} belum absen, dan ${waiting.data?.length ?? 0} pengajuan menunggu.`}
          </p>
        </div>
        <PreviewBanner />
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile tone="ink" label="Karyawan aktif" value={emps.length || '—'} testId="kpi-active" chart={<Sparkline values={[118, 119, 119, 121, 122, 124, 125, 128]} color="#C6EA1E" />} />
        <KpiTile tone="green" label="Hadir hari ini" value={stats.in} unit={`/ ${scheduled || '—'}`} footer={`${stats.late} telat · ${stats.missing} belum`} testId="kpi-present" />
        <KpiTile tone="amber" label="Menunggu jawaban" value={waiting.data?.length ?? '—'} footer="cuti, lembur, tukar shift, koreksi" />
        <KpiTile tone="red" label="Kontrak habis ≤ 30 hari" value={soon} chart={<MiniBars values={[1, 0, 2, 1, 3, 1, 2, 4]} highlightLast={1} />} />
        <KpiTile tone="hr" label="Cuti & izin hari ini" value={stats.leave} footer={`${stats.later} libur atau shift nanti`} />
      </div>

      <section className="grid gap-3 rounded-tile bg-surface p-4 md:grid-cols-[auto_1fr]">
        <Donut parts={byType} center={emps.length} size={96} />
        <div className="flex flex-col justify-center gap-2">
          <p className="text-sm font-semibold">Komposisi karyawan</p>
          <StackBar parts={byType} />
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {byType.map((p) => (
              <li key={p.label} className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
                {p.label} <b className="text-foreground">{p.value}</b>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">Dasbor lengkap (grafik 30 hari, agenda HR, Tanya AI) menyusul di tahap F3.</p>
        </div>
      </section>
    </div>
  );
}

function addDaysIso(iso: string, n: number) {
  if (!iso) return iso;
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
