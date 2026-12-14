'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { addDays, EMPLOYMENT_TYPES, weekday, type AttendanceDayDto } from '@vantor/contracts';
import { AiMark } from '@/components/brand';
import { IconAlertCircle, IconArrowDown, IconArrowRight, IconBarChart, IconBriefcase, IconBuilding, IconCake, IconCalendar, IconCalendarCheck, IconCheckCircle, IconClock, IconColumns, IconFile, IconFingerprint, IconFlag, IconHash, IconHourglass, IconLeave, IconPeople, IconTimer, IconTrend, IconUserPlus } from '@/components/icons';
import { useHydrated, useMe } from '@/features/auth/use-me';
import { useAgenda, useAttendanceDays, useAttendanceSeries, useEmployees, useHrLookups, useHrRequests, useMachinePins, useMonthRecap, usePeriod, useScheduleDraft, type AttendancePoint, type EmployeeRow } from '../data';
import { avatarColor, daysBetween, fmtDate, initialsOf } from '../format';
import { useHrDataSource } from '../preview';
import { LaborCostCard } from '@/features/payroll/labor-cost-card';
import { KpiTile, PreviewBanner, Ring, Segmented, Sparkline, tone } from '../ui';

const AGENDA = {
  ULTAH: { color: '#A16207', icon: IconCake, href: null },
  KONTRAK: { color: '#D93A3A', icon: IconFile, href: '/hrd/karyawan' },
  PERCOBAAN: { color: '#2F6FE4', icon: IconHourglass, href: '/hrd/karyawan' },
  LIBUR: { color: '#5B6270', icon: IconCalendar, href: '/hrd/pengaturan?bagian=kalender-libur' },
  PERIODE: { color: '#A35F00', icon: IconCalendarCheck, href: '/hrd/rekap' },
  DOKUMEN: { color: '#A35F00', icon: IconFile, href: '/hrd/karyawan' },
} as const;
const CAME = ['HADIR', 'BERLANGSUNG', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG'];
const AWAY = ['CUTI', 'SAKIT', 'IZIN'];
const DAY_NAMES = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const C = { onTime: '#7DB213', late: '#F2B93B', absent: '#D93A3A', leave: '#2F6FE4', later: 'var(--color-surface-2)' } as const;
const monthOf = (iso: string, plus: number) => {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + plus;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const fmtPct = (n: number) => `${n.toFixed(1).replace('.', ',')}%`;

/**
 * Dasbor HRD: what needs HR now (each with a link to where it is done), today by branch, the month
 * per department, who is late most, leave in the coming week, workforce and the agenda. Every
 * chart answers on hover; every card opens the page behind it.
 */
export function HrdHome() {
  const hydrated = useHydrated();
  const me = useMe();
  const fromApi = useHrDataSource() === 'api';
  const lookups = useHrLookups();
  const L = lookups.data;
  const today = L?.today ?? '';
  const month = today.slice(0, 7);
  const employees = useEmployees();
  const days = useAttendanceDays(today);
  const yesterday = useAttendanceDays(today ? addDays(today, -1) : '');
  const requests = useHrRequests({});
  const series = useAttendanceSeries(today ? addDays(today, -29) : '', today);
  const agenda = useAgenda(30);
  const recap = useMonthRecap(month);
  const draft = useScheduleDraft();
  const pins = useMachinePins();
  const lastPeriod = usePeriod(today ? monthOf(today, -1) : '');

  const emps = useMemo(() => (employees.data ?? []).filter((e) => e.active), [employees.data]);
  const emp = useMemo(() => new Map(emps.map((e) => [e.id, e])), [emps]);
  const ds = days.data ?? [];
  const came = ds.filter((d) => CAME.includes(d.status));
  const stats = {
    in: came.length,
    late: came.filter((d) => d.lateMinutes > 0).length,
    missing: ds.filter((d) => d.status === 'BELUM_ABSEN' || d.status === 'ALPA').length,
    away: ds.filter((d) => AWAY.includes(d.status)),
    later: ds.filter((d) => d.status === 'BELUM_MULAI').length,
  };
  const scheduled = stats.in + stats.missing + stats.later;
  const all = requests.data ?? [];
  const waiting = all.filter((r) => r.status === 'MENUNGGU');
  const atHr = waiting.filter((r) => r.waitingFor?.role === 'HR');
  const stale = waiting.filter((r) => r.waitingFor?.role !== 'HR' && today && daysBetween(r.createdAt.slice(0, 10), today) >= 2);
  const soon = emps.filter((e) => e.contract && e.contract.end >= today && daysBetween(today, e.contract.end) <= 30).sort((a, b) => a.contract!.end.localeCompare(b.contract!.end));
  const birthdays = (agenda.data ?? []).filter((a) => a.kind === 'ULTAH' && daysBetween(today, a.date) <= 7);
  const headcount = useMemo(() => (today ? Array.from({ length: 12 }, (_, i) => emps.filter((e) => e.joinDate <= `${monthOf(today, i - 11)}-31`).length) : []), [emps, today]);
  const joined = emps.filter((e) => e.joinDate.startsWith(month)).length;

  // The clock is read only in the browser (Next prerenders client components without a request time).
  const hour = hydrated ? new Date().getHours() : null;
  const greet = hour === null ? 'Halo' : hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam';
  const firstName = me.data?.fullName.split(' ')[0] ?? '';

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <IconCalendar size={13} />
            {today ? fmtDate(today) : ''}
            <span aria-hidden>·</span>
            HRD
          </p>
          <h1 className="mt-0.5 text-[26px] leading-8 font-semibold tracking-[-0.01em]">
            {greet}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-1 text-sm text-muted" data-testid="hrd-summary">
            {employees.isLoading || days.isLoading ? (
              'Menghitung…'
            ) : (
              <>
                {stats.in} orang sudah masuk, <span className="font-semibold text-danger">{stats.missing} belum absen</span>, dan ada <b className="text-foreground">{waiting.length} pengajuan</b> yang menunggu.
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {fromApi ? null : <PreviewBanner />}
          <nav aria-label="Aksi cepat" className="flex flex-wrap gap-1.5">
            <Quick href="/hrd/karyawan/baru" icon={<IconUserPlus size={15} />} primary>
              Karyawan
            </Quick>
            <Quick href="/hrd/cuti" icon={<IconLeave size={15} />}>
              Catat cuti
            </Quick>
            <Quick href="/hrd/jadwal" icon={<IconCalendar size={15} />}>
              Jadwal
            </Quick>
            <Quick href="/hrd/rekap" icon={<IconBarChart size={15} />}>
              Rekap
            </Quick>
          </nav>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 2xl:grid-cols-6">
        <KpiTile tone="ink" icon={<IconPeople size={14} />} label="Karyawan aktif" value={emps.length || '—'} testId="kpi-active" href="/hrd/karyawan" aside={joined ? <span className="rounded-full bg-[#C6EA1E] px-2 py-px text-[11px] font-semibold whitespace-nowrap text-[#0F141B]">+{joined} bulan ini</span> : null} chart={<Sparkline values={headcount} color="#C6EA1E" />} />
        <KpiTile tone="green" icon={<IconFingerprint size={14} />} label="Hadir hari ini" value={stats.in} unit={`/ ${scheduled || '—'}`} testId="kpi-present" href="/hrd/kehadiran" aside={<Ring pct={pct(stats.in, scheduled)} size={38} color={tone.lime} />} footer={`${stats.late} telat · ${stats.missing} belum · ${stats.later} shift nanti`} />
        <KpiTile
          tone="amber"
          icon={<IconHourglass size={14} />}
          label="Menunggu jawaban"
          value={waiting.length}
          href="/hrd/cuti"
          unit={atHr.length ? <span className="rounded-full bg-warning px-2 py-px text-[11px] font-semibold whitespace-nowrap text-white">{atHr.length} di HR</span> : undefined}
          footer={
            <span className="flex flex-wrap gap-1">
              {(['CUTI', 'LEMBUR', 'TUKAR', 'KOREKSI', 'DATA'] as const).map((k) => {
                const n = waiting.filter((r) => r.kind === k).length;
                return n ? (
                  <span key={k} className="rounded-full bg-surface/70 px-1.5">
                    {n} {{ CUTI: 'cuti', LEMBUR: 'lembur', TUKAR: 'tukar', KOREKSI: 'koreksi', DATA: 'data' }[k]}
                  </span>
                ) : null;
              })}
            </span>
          }
        />
        <KpiTile tone="blue" icon={<IconLeave size={14} />} label="Cuti / izin hari ini" value={stats.away.length} href="/hrd/cuti" footer={<Faces ids={stats.away.map((d) => d.employeeId)} emp={emp} empty="semua masuk" />} />
        <KpiTile
          tone="red"
          icon={<IconFile size={14} />}
          label="Kontrak habis ≤ 30 hari"
          value={soon.length}
          href="/hrd/karyawan"
          footer={
            soon[0] ? (
              <>
                paling dekat:{' '}
                <b className="text-foreground">
                  {soon[0].name.split(' ')[0]} · {fmtDate(soon[0].contract!.end, { short: true, today })}
                </b>
              </>
            ) : (
              'aman'
            )
          }
        />
        <KpiTile
          tone="hr"
          icon={<IconCake size={14} />}
          label="Ulang tahun minggu ini"
          value={
            <span className="flex">
              {birthdays.slice(0, 4).map((b, i) => {
                const name = b.title.replace('Ulang tahun ', '');
                return (
                  <span key={b.title} title={name} className="flex h-[34px] w-[34px] items-center justify-center rounded-full border-2 border-hr-soft text-[11px] font-semibold text-[#0F141B] transition-transform hover:z-10 hover:-translate-y-0.5" style={{ background: avatarColor(name), marginLeft: i ? -8 : 0 }}>
                    {initialsOf(name)}
                  </span>
                );
              })}
              {birthdays.length === 0 ? <span className="text-base font-normal text-muted">tidak ada</span> : null}
            </span>
          }
          footer={birthdays[0] ? `${birthdays[0].title.replace('Ulang tahun ', '').split(' ')[0]} ${daysBetween(today, birthdays[0].date) === 0 ? 'hari ini' : daysBetween(today, birthdays[0].date) === 1 ? 'besok' : fmtDate(birthdays[0].date, { short: true, today })}` : ''}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <AttendanceTrend points={series.data ?? []} today={today} />
          <div className="grid gap-4 lg:grid-cols-2">
            <BranchToday days={ds} emp={emp} branches={L?.branches ?? []} />
            <ComingLeave requests={all} today={today} emp={emp} />
          </div>
          <DepartmentTable rows={recap.data ?? []} emps={emps} today={today} month={month} loading={recap.isLoading} />
          <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
            <LateBoard rows={recap.data ?? []} emp={emp} month={month} />
            <Workforce emps={emps} />
          </div>
        </div>

        {/* On a phone the to-do list comes right after the KPIs; on desktop it is the right column. */}
        <aside
          className="order-first flex min-w-0 flex-col gap-4 xl:order-none"
          aria-label="Perlu tindakan dan agenda"
        >
          <LaborCostCard />
          <ToDo
            items={[
              { n: atHr.length, text: 'pengajuan menunggu keputusan HR', href: '/hrd/cuti', tone: 'warn', icon: IconHourglass },
              { n: stale.length, text: 'pengajuan > 2 hari belum dijawab atasan', href: '/hrd/cuti', tone: 'warn', icon: IconClock },
              { n: stats.missing, text: 'orang belum absen hari ini', href: '/hrd/kehadiran', tone: 'bad', icon: IconFingerprint },
              { n: (yesterday.data ?? []).filter((d) => d.status === 'LUPA_PULANG').length, text: 'lupa absen pulang kemarin', href: '/hrd/kehadiran', tone: 'bad', icon: IconAlertCircle },
              { n: draft.data?.changes.length ?? 0, text: 'perubahan jadwal belum diterbitkan', href: '/hrd/jadwal', tone: 'warn', icon: IconCalendar },
              { n: (pins.data ?? []).filter((p) => !p.employeeId).length, text: 'ID mesin absensi belum dipetakan', href: '/hrd/pengaturan?bagian=mesin', tone: 'warn', icon: IconHash },
              { n: soon.filter((e) => daysBetween(today, e.contract!.end) <= 7).length, text: 'kontrak habis ≤ 7 hari, belum diputuskan', href: '/hrd/karyawan', tone: 'bad', icon: IconFile },
              {
                n: lastPeriod.data && !lastPeriod.data.closed ? 1 : 0,
                text: `periode ${
                  today
                    ? fmtDate(`${monthOf(today, -1)}-01`)
                        .split(' ')
                        .slice(1)
                        .join(' ')
                    : ''
                } belum ditutup`,
                href: '/hrd/rekap',
                tone: 'warn',
                icon: IconFlag,
              },
            ]}
          />
          <Agenda items={agenda.data ?? []} today={today} />
          <section aria-label="Tanya AI" className="relative flex flex-col gap-2 overflow-hidden rounded-tile bg-[linear-gradient(150deg,#4F46E5,#2A2190)] p-4 text-white">
            <span aria-hidden className="pointer-events-none absolute -top-10 -right-10 h-36 w-36 rounded-full bg-white/10 blur-2xl" />
            <span className="flex items-center gap-2 font-semibold">
              <AiMark size={22} />
              Tanya Vantor AI
            </span>
            {['Siapa yang paling sering telat bulan ini?', 'Kontrak siapa saja yang habis 30 hari ke depan?', 'Berapa orang yang hadir hari ini per cabang?'].map((q) => (
              <Link key={q} href={`/assistant?q=${encodeURIComponent(q)}`} className="group flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-[12.5px] transition hover:bg-white/20">
                <span className="flex-1">{q}</span>
                <IconArrowRight size={14} className="opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
              </Link>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}

// ── Building blocks ───────────────────────────────────────────────────────────────────────
function Quick({ href, children, icon, primary }: { href: string; children: ReactNode; icon: ReactNode; primary?: boolean }) {
  return (
    <Link href={href} className={clsx('inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition duration-200 hover:-translate-y-px motion-reduce:transform-none', primary ? 'bg-primary text-primary-foreground hover:shadow-card' : 'bg-surface ring-1 ring-border/60 hover:ring-border hover:shadow-card')}>
      {icon}
      {children}
    </Link>
  );
}

function Card({ title, icon, sub, href, linkText = 'Buka', children, className, label, right }: { title: string; icon: ReactNode; sub?: ReactNode; href?: string; linkText?: string; children: ReactNode; className?: string; label?: string; right?: ReactNode }) {
  return (
    <section aria-label={label ?? title} className={clsx('flex min-w-0 flex-col gap-3.5 rounded-tile bg-surface p-4 ring-1 ring-border/40 transition-shadow duration-200 hover:shadow-card', className)}>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-background text-foreground/70">{icon}</span>
        <div className="min-w-0">
          <h2 className="text-sm leading-4 font-semibold">{title}</h2>
          {sub ? <p className="mt-0.5 text-[11.5px] leading-4 text-muted">{sub}</p> : null}
        </div>
        <span className="ml-auto flex items-center gap-2">
          {right}
          {href ? (
            <Link href={href} className="group inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-foreground/75 transition hover:bg-background hover:text-foreground">
              {linkText}
              <IconArrowRight size={13} className="transition group-hover:translate-x-0.5" />
            </Link>
          ) : null}
        </span>
      </div>
      {children}
    </section>
  );
}

function Faces({ ids, emp, empty, max = 5 }: { ids: string[]; emp: Map<string, EmployeeRow>; empty: string; max?: number }) {
  if (!ids.length) return <>{empty}</>;
  return (
    <span className="flex items-center">
      {ids.slice(0, max).map((id, i) => {
        const name = emp.get(id)?.name ?? '?';
        return (
          <span key={id} title={name} className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-surface text-[9px] font-semibold text-[#0F141B] transition-transform hover:z-10 hover:-translate-y-0.5" style={{ background: avatarColor(name), marginLeft: i ? -6 : 0 }}>
            {initialsOf(name)}
          </span>
        );
      })}
      {ids.length > max ? <span className="ml-1.5">+{ids.length - max}</span> : null}
    </span>
  );
}

/** A small floating panel for chart hover (visual only — the same numbers are in labels/titles). */
function Tip({ children, x, className }: { children: ReactNode; x: number; className?: string }) {
  return (
    <div className={clsx('pointer-events-none absolute z-20 w-max min-w-[150px] rounded-xl bg-primary px-3 py-2 text-[11.5px] text-primary-foreground shadow-pop', className)} style={{ left: `${Math.min(86, Math.max(14, x))}%`, transform: 'translateX(-50%)' }}>
      {children}
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-sm" style={{ background: color }} />;
}

// ── Attendance trend (hover a day for its numbers) ────────────────────────────────────────
function AttendanceTrend({ points: all, today }: { points: AttendancePoint[]; today: string }) {
  const [range, setRange] = useState<'7' | '14' | '30'>('30');
  const [hover, setHover] = useState<number | null>(null);
  const points = all.slice(-Number(range));
  const sched = points.reduce((a, p) => a + p.scheduled, 0);
  const rate = sched ? (points.reduce((a, p) => a + p.onTime + p.late, 0) / sched) * 100 : 0;
  const lateRate = sched ? (points.reduce((a, p) => a + p.late, 0) / sched) * 100 : 0;
  const absent = points.reduce((a, p) => a + p.absent, 0);
  const leave = points.reduce((a, p) => a + p.leave, 0);
  const max = Math.max(1, ...points.map((x) => x.scheduled));
  const h = hover !== null ? points[hover] : null;
  return (
    <Card title="Kehadiran" icon={<IconTrend size={17} />} sub={`${range} hari terakhir · arahkan ke batang untuk rinciannya`} href="/hrd/rekap" linkText="Rekap" label="Kehadiran 30 hari" right={<Segmented<'7' | '14' | '30'> label="Rentang" value={range} onChange={setRange} options={(['7', '14', '30'] as const).map((k) => ({ key: k, label: `${k} hr` }))} />}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Rata-rata hadir" value={fmtPct(rate)} />
        <Stat label="Telat" value={fmtPct(lateRate)} tone="warn" />
        <Stat label="Alpa (orang-hari)" value={String(absent)} tone="bad" />
        <Stat label="Cuti (orang-hari)" value={String(leave)} tone="info" />
      </div>
      <div className="relative">
        {h ? (
          <Tip x={((hover! + 0.5) / points.length) * 100} className="-top-2 -translate-y-full">
            <p className="mb-1 font-semibold">{fmtDate(h.date, { short: true, today })}</p>
            <p className="flex items-center gap-1.5">
              <Dot color={C.onTime} />
              Tepat <b className="ml-auto tabular">{h.onTime}</b>
            </p>
            <p className="flex items-center gap-1.5">
              <Dot color={C.late} />
              Telat <b className="ml-auto tabular">{h.late}</b>
            </p>
            <p className="flex items-center gap-1.5">
              <Dot color={C.absent} />
              Alpa <b className="ml-auto tabular">{h.absent}</b>
            </p>
            <p className="flex items-center gap-1.5">
              <Dot color={C.leave} />
              Cuti <b className="ml-auto tabular">{h.leave}</b>
            </p>
            <p className="mt-1 border-t border-white/15 pt-1 text-white/70">
              Hadir {fmtPct(h.scheduled ? ((h.onTime + h.late) / h.scheduled) * 100 : 0)} dari {h.scheduled} terjadwal
            </p>
          </Tip>
        ) : null}
        <div className="relative flex h-40 items-end gap-[3px] border-b border-border sm:gap-1.5" role="group" aria-label={`Kehadiran ${range} hari, rata-rata ${rate.toFixed(1)} persen`} onMouseLeave={() => setHover(null)}>
          {[25, 50, 75].map((g) => (
            <span key={g} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border/60" style={{ bottom: `${g}%` }} />
          ))}
          {points.map((p, i) => {
            const tot = Math.max(1, p.scheduled);
            const shown = p.scheduled ? Math.max(0.25, p.scheduled / max) : 0.05;
            const dim = hover !== null && hover !== i;
            return (
              <button key={p.date} type="button" aria-label={`${fmtDate(p.date, { short: true, today })}: ${p.onTime} tepat, ${p.late} telat, ${p.absent} alpa, ${p.leave} cuti`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} className={clsx('relative flex h-full min-w-0 flex-1 cursor-default flex-col justify-end rounded-t-md outline-none', hover === i && 'bg-background')}>
                <span className={clsx('flex w-full flex-col-reverse overflow-hidden rounded-t-md transition-opacity duration-150', dim && 'opacity-40', p.date === today && 'ring-2 ring-primary ring-offset-1 ring-offset-surface')} style={{ height: `${shown * 100}%` }}>
                  <span style={{ height: `${(p.onTime / tot) * 100}%`, background: C.onTime }} />
                  <span style={{ height: `${(p.late / tot) * 100}%`, background: C.late }} />
                  <span style={{ height: `${(p.absent / tot) * 100}%`, background: C.absent }} />
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[10px] text-muted">
          {points
            .filter((_, i) => i % Math.max(1, Math.round(points.length / 5)) === 0 || i === points.length - 1)
            .map((p) => (
              <span key={p.date}>{fmtDate(p.date, { short: true, today })}</span>
            ))}
        </div>
      </div>
      <Legend
        items={[
          [C.onTime, 'tepat'],
          [C.late, 'telat'],
          [C.absent, 'alpa'],
        ]}
      />
    </Card>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-muted">
      {items.map(([c, l]) => (
        <span key={l} className="flex items-center gap-1.5">
          <Dot color={c} />
          {l}
        </span>
      ))}
    </p>
  );
}

function Stat({ label, value, tone: t }: { label: string; value: string; tone?: 'warn' | 'bad' | 'info' }) {
  return (
    <div className="rounded-xl bg-background px-3 py-2 transition-colors hover:bg-surface-2/70">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={clsx('tabular text-lg leading-6 font-semibold', t === 'warn' && 'text-warning', t === 'bad' && 'text-danger', t === 'info' && 'text-info')}>{value}</p>
    </div>
  );
}

// ── Today by branch ───────────────────────────────────────────────────────────────────────
function BranchToday({ days, emp, branches }: { days: AttendanceDayDto[]; emp: Map<string, EmployeeRow>; branches: { id: string; code: string; name: string }[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const rows = branches
    .map((b) => {
      const ds = days.filter((d) => emp.get(d.employeeId)?.branchId === b.id && d.status !== 'LIBUR');
      return {
        b,
        onTime: ds.filter((d) => CAME.includes(d.status) && !d.lateMinutes).length,
        late: ds.filter((d) => CAME.includes(d.status) && d.lateMinutes > 0).length,
        missing: ds.filter((d) => d.status === 'BELUM_ABSEN' || d.status === 'ALPA').length,
        away: ds.filter((d) => AWAY.includes(d.status)).length,
        later: ds.filter((d) => d.status === 'BELUM_MULAI').length,
        total: ds.length,
      };
    })
    .filter((r) => r.total);
  return (
    <Card title="Hari ini per cabang" icon={<IconBuilding size={17} />} sub="yang terjadwal hari ini" href="/hrd/kehadiran" linkText="Papan">
      {rows.length === 0 ? <p className="text-xs text-muted">Belum ada jadwal hari ini.</p> : null}
      <ul className="flex flex-col gap-1" data-testid="branch-today">
        {rows.map((r) => {
          const expected = r.total - r.away - r.later || r.total;
          const parts = [
            { label: 'Tepat', value: r.onTime, color: C.onTime },
            { label: 'Telat', value: r.late, color: C.late },
            { label: 'Belum', value: r.missing, color: C.absent },
            { label: 'Cuti', value: r.away, color: C.leave },
            { label: 'Shift nanti', value: r.later, color: C.later },
          ];
          return (
            <li key={r.b.id} className="relative" onMouseEnter={() => setHover(r.b.id)} onMouseLeave={() => setHover(null)}>
              <Link href="/hrd/kehadiran" className="flex flex-col gap-1.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-background">
                <span className="flex items-baseline gap-2 text-[12.5px]">
                  <span className="font-mono text-[11px] text-muted">{r.b.code}</span>
                  <span className="truncate font-medium">{r.b.name}</span>
                  <span className="ml-auto tabular text-xs text-muted">
                    <b className="text-foreground">{r.onTime + r.late}</b>/{expected}
                    {r.missing ? <span className="text-danger"> · {r.missing} belum</span> : null}
                  </span>
                </span>
                <span className="flex h-2 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
                  {parts.map((p) => (p.value ? <span key={p.label} className="transition-[width] duration-500" style={{ width: `${(p.value / r.total) * 100}%`, background: p.color }} /> : null))}
                </span>
              </Link>
              {hover === r.b.id ? (
                <div className="pointer-events-none absolute top-full right-2 z-20 mt-1 rounded-xl bg-primary px-3 py-2 text-[11.5px] text-primary-foreground shadow-pop">
                  {parts.map((p) => (
                    <p key={p.label} className="flex min-w-[130px] items-center gap-1.5">
                      <Dot color={p.color === C.later ? '#B5B9C7' : p.color} />
                      {p.label} <b className="ml-auto tabular">{p.value}</b>
                    </p>
                  ))}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Legend
        items={[
          [C.onTime, 'tepat'],
          [C.late, 'telat'],
          [C.absent, 'belum'],
          [C.leave, 'cuti'],
        ]}
      />
    </Card>
  );
}

// ── Leave in the coming week (hover a day for who) ────────────────────────────────────────
function ComingLeave({ requests, today, emp }: { requests: { kind: string; status: string; employeeId: string; leave?: { from: string; to: string } }[]; today: string; emp: Map<string, EmployeeRow> }) {
  const [hover, setHover] = useState<string | null>(null);
  const week = today ? Array.from({ length: 7 }, (_, i) => addDays(today, i)) : [];
  const leaves = requests.filter((r) => r.kind === 'CUTI' && r.leave && (r.status === 'DISETUJUI' || r.status === 'MENUNGGU'));
  const on = (d: string) => leaves.filter((r) => r.leave!.from <= d && r.leave!.to >= d);
  const peak = Math.max(1, ...week.map((d) => on(d).length));
  const hl = hover ? on(hover) : [];
  return (
    <Card title="Cuti 7 hari ke depan" icon={<IconLeave size={17} />} sub="disetujui & menunggu · arahkan ke hari" href="/hrd/cuti" linkText="Cuti">
      <div className="relative">
        <div className="grid grid-cols-7 gap-1.5" data-testid="leave-week" onMouseLeave={() => setHover(null)}>
          {week.map((d) => {
            const list = on(d);
            const ok = list.filter((r) => r.status === 'DISETUJUI').length;
            const w = weekday(d);
            const active = hover === d;
            return (
              <button key={d} type="button" onMouseEnter={() => setHover(d)} onFocus={() => setHover(d)} className={clsx('flex cursor-default flex-col items-center gap-1 rounded-xl px-1 py-2 transition duration-150', d === today ? 'bg-primary text-primary-foreground' : w >= 5 ? 'bg-background/60' : 'bg-background', active && d !== today && 'bg-surface-2 ring-1 ring-border', active && '-translate-y-0.5 shadow-card')}>
                <span className={clsx('text-[10px]', d === today ? 'text-white/70' : 'text-muted')}>{DAY_NAMES[w]}</span>
                <span className="text-sm leading-4 font-semibold">{Number(d.slice(8))}</span>
                <span className="flex h-12 w-3 flex-col-reverse overflow-hidden rounded-full bg-surface-2/70" aria-hidden>
                  <span className="transition-[height] duration-500" style={{ height: `${(ok / peak) * 100}%`, background: C.leave }} />
                  <span className="transition-[height] duration-500" style={{ height: `${((list.length - ok) / peak) * 100}%`, background: '#93B4F3' }} />
                </span>
                <span className="tabular text-[11px] font-semibold">{list.length || '·'}</span>
                <span className="sr-only">orang cuti</span>
              </button>
            );
          })}
        </div>
        {hover ? (
          <Tip x={((week.indexOf(hover) + 0.5) / 7) * 100} className="top-full mt-2">
            <p className="mb-1 font-semibold">{fmtDate(hover)}</p>
            {hl.length === 0 ? <p className="text-white/70">Tidak ada yang cuti.</p> : null}
            {hl.slice(0, 6).map((r) => (
              <p key={r.employeeId} className="flex items-center gap-1.5">
                <Dot color={r.status === 'DISETUJUI' ? C.leave : '#93B4F3'} />
                {emp.get(r.employeeId)?.name ?? '—'}
                <span className="ml-auto pl-2 text-white/60">{r.status === 'DISETUJUI' ? 'disetujui' : 'menunggu'}</span>
              </p>
            ))}
          </Tip>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span>Minggu ini:</span>
        <Faces ids={[...new Set(week.flatMap((d) => on(d).map((r) => r.employeeId)))]} emp={emp} empty="tidak ada yang cuti" max={7} />
        <span className="ml-auto">
          <Legend
            items={[
              [C.leave, 'disetujui'],
              ['#93B4F3', 'menunggu'],
            ]}
          />
        </span>
      </div>
    </Card>
  );
}

// ── Per department this month (sortable) ──────────────────────────────────────────────────
type Recap = { employeeId: string; totals: { present: number; lateCount: number; lateMinutes: number; absent: number; leave: number; overtimeMinutes: number; forgot: number } };
type Dep = { name: string; people: number; present: number; absent: number; late: number; lateMin: number; ot: number; leave: number; rate: number };
type SortKey = 'people' | 'rate' | 'late' | 'absent' | 'ot' | 'leave';
const COLS: { key: SortKey; label: string }[] = [
  { key: 'people', label: 'Orang' },
  { key: 'rate', label: 'Hadir' },
  { key: 'late', label: 'Telat' },
  { key: 'absent', label: 'Alpa' },
  { key: 'ot', label: 'Lembur' },
  { key: 'leave', label: 'Cuti' },
];
function DepartmentTable({ rows, emps, today, month, loading }: { rows: Recap[]; emps: EmployeeRow[]; today: string; month: string; loading: boolean }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'people', desc: true });
  const deps = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.employeeId, r.totals]));
    const groups = new Map<string, Dep>();
    for (const e of emps) {
      const g = groups.get(e.departmentId) ?? { name: e.departmentName, people: 0, present: 0, absent: 0, late: 0, lateMin: 0, ot: 0, leave: 0, rate: 0 };
      const t = byId.get(e.id);
      g.people += 1;
      if (t) {
        g.present += t.present;
        g.absent += t.absent;
        g.late += t.lateCount;
        g.lateMin += t.lateMinutes;
        g.ot += t.overtimeMinutes;
        g.leave += t.leave;
      }
      groups.set(e.departmentId, g);
    }
    const list = [...groups.values()].map((g) => ({ ...g, rate: g.present + g.absent ? (g.present / (g.present + g.absent)) * 100 : -1 }));
    return list.sort((a, b) => (sort.desc ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key]) || a.name.localeCompare(b.name));
  }, [rows, emps, sort]);
  const maxPeople = Math.max(1, ...deps.map((d) => d.people));
  const monthName = today ? fmtDate(`${month}-01`).split(' ').slice(1).join(' ') : '';
  const click = (key: SortKey) => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }));
  return (
    <Card title="Per departemen" icon={<IconColumns size={17} />} sub={`${monthName} sampai hari ini · klik judul kolom untuk mengurutkan`} href="/hrd/rekap" linkText="Rekap bulanan">
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full min-w-[640px] text-[12.5px]" data-testid="dept-table">
          <thead>
            <tr className="text-left text-[11px] text-muted">
              <th className="px-2 pb-2 font-medium">Departemen</th>
              {COLS.map((c) => (
                <th key={c.key} className={clsx('px-1 pb-2 font-medium', c.key !== 'people' && 'text-right')} aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                  <button type="button" onClick={() => click(c.key)} className={clsx('inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition hover:bg-background hover:text-foreground', sort.key === c.key && 'text-foreground')}>
                    {c.label}
                    <IconArrowDown size={11} className={clsx('transition', sort.key === c.key ? 'opacity-100' : 'opacity-0', sort.key === c.key && !sort.desc && 'rotate-180')} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-2 py-3 text-xs text-muted">
                  Menghitung rekap bulan ini…
                </td>
              </tr>
            ) : null}
            {deps.map((d) => (
              <tr key={d.name} className="group border-t border-surface-2 transition-colors hover:bg-background">
                <td className="rounded-l-lg px-2 py-2.5 font-medium">{d.name}</td>
                <td className="px-1 py-2.5">
                  <span className="flex items-center gap-2">
                    <span className="tabular w-6 text-right">{d.people}</span>
                    <span className="h-1.5 flex-1 rounded-full bg-surface-2">
                      <span className="block h-full rounded-full bg-primary/70 transition-[width] duration-500 group-hover:bg-primary" style={{ width: `${(d.people / maxPeople) * 100}%` }} />
                    </span>
                  </span>
                </td>
                <td className={clsx('tabular px-1 py-2.5 text-right font-semibold', d.rate < 0 ? 'font-normal text-muted' : d.rate < 90 ? 'text-danger' : d.rate < 96 ? 'text-warning' : 'text-success')}>{d.rate < 0 ? '—' : `${Math.round(d.rate)}%`}</td>
                <td className="tabular px-1 py-2.5 text-right">{d.late ? `${d.late}× · ${d.lateMin} m` : '—'}</td>
                <td className={clsx('tabular px-1 py-2.5 text-right', d.absent && 'font-semibold text-danger')}>{d.absent || '—'}</td>
                <td className="tabular px-1 py-2.5 text-right">{d.ot ? `${Math.round(d.ot / 60)} j` : '—'}</td>
                <td className="tabular rounded-r-lg px-1 py-2.5 pr-2 text-right">{d.leave ? `${d.leave} hari` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ── Most often late ───────────────────────────────────────────────────────────────────────
function LateBoard({ rows, emp, month }: { rows: Recap[]; emp: Map<string, EmployeeRow>; month: string }) {
  const top = rows
    .filter((r) => r.totals.lateCount > 0 && emp.has(r.employeeId))
    .sort((a, b) => b.totals.lateCount - a.totals.lateCount || b.totals.lateMinutes - a.totals.lateMinutes)
    .slice(0, 6);
  const max = Math.max(1, ...top.map((r) => r.totals.lateCount));
  return (
    <Card title="Paling sering telat" icon={<IconTimer size={17} />} sub={`bulan ${month.slice(5)}/${month.slice(0, 4)} · klik untuk membuka datanya`} href="/hrd/rekap" linkText="Rekap">
      {top.length === 0 ? <p className="text-xs text-muted">Belum ada yang telat bulan ini.</p> : null}
      <ol className="flex flex-col gap-0.5" data-testid="late-board">
        {top.map((r, i) => {
          const e = emp.get(r.employeeId)!;
          return (
            <li key={r.employeeId}>
              <Link href={`/hrd/karyawan?buka=${e.id}`} className="group flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-background">
                <span className="w-4 text-right text-[11px] text-muted">{i + 1}</span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-[#0F141B]" style={{ background: avatarColor(e.name) }}>
                  {initialsOf(e.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium">{e.name}</span>
                  <span className="block truncate text-[11px] text-muted">
                    {e.positionName} · {e.branchCode}
                  </span>
                </span>
                <span className="hidden w-20 sm:block">
                  <span className="block h-1.5 rounded-full bg-surface-2">
                    <span className="block h-full rounded-full bg-[#F2B93B] transition-[width] duration-500" style={{ width: `${(r.totals.lateCount / max) * 100}%` }} />
                  </span>
                </span>
                <span className="tabular w-16 text-right text-xs">
                  <b>{r.totals.lateCount}×</b> <span className="text-muted">{r.totals.lateMinutes}m</span>
                </span>
                <IconArrowRight size={14} className="text-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
              </Link>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

// ── Workforce: type (hover a part), tenure, gender ────────────────────────────────────────
function Workforce({ emps }: { emps: EmployeeRow[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const byType = (Object.keys(EMPLOYMENT_TYPES) as (keyof typeof EMPLOYMENT_TYPES)[]).map((k, i) => ({ label: EMPLOYMENT_TYPES[k], value: emps.filter((e) => e.employmentType === k).length, color: [tone.ink, tone.lime, tone.amber, tone.ai][i]! }));
  const total = Math.max(1, emps.length);
  const tenure = [
    { label: '< 1 th', value: emps.filter((e) => e.tenureMonths < 12).length },
    { label: '1–3 th', value: emps.filter((e) => e.tenureMonths >= 12 && e.tenureMonths < 36).length },
    { label: '3–5 th', value: emps.filter((e) => e.tenureMonths >= 36 && e.tenureMonths < 60).length },
    { label: '≥ 5 th', value: emps.filter((e) => e.tenureMonths >= 60).length },
  ];
  const tMax = Math.max(1, ...tenure.map((t) => t.value));
  const men = emps.filter((e) => e.gender === 'L').length;
  const focus = byType.find((p) => p.label === hover);
  // Donut arcs (r=15.9 → circumference 100, so lengths are percentages).
  let acc = 0;
  const arcs = byType.map((p) => {
    const len = (p.value / total) * 100;
    const a = { ...p, len, offset: acc };
    acc += len;
    return a;
  });
  return (
    <Card title="Komposisi karyawan" icon={<IconBriefcase size={17} />} sub="arahkan ke bagian untuk rinciannya" href="/hrd/organisasi" linkText="Organisasi" label="Komposisi">
      <div className="flex items-center gap-4">
        <svg width={104} height={104} viewBox="0 0 42 42" role="img" aria-label={byType.map((p) => `${p.label} ${p.value}`).join(', ')} onMouseLeave={() => setHover(null)}>
          <circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--color-surface-2)" strokeWidth="5" />
          {arcs.map((a) => (a.value ? <circle key={a.label} cx="21" cy="21" r="15.9" fill="none" stroke={a.color} strokeWidth={hover === a.label ? 7 : 5} strokeDasharray={`${Math.max(0, a.len - 0.6)} ${100 - Math.max(0, a.len - 0.6)}`} strokeDashoffset={25 - a.offset} className="cursor-pointer transition-all duration-200" opacity={hover && hover !== a.label ? 0.35 : 1} onMouseEnter={() => setHover(a.label)} /> : null))}
          <text x="21" y="21" textAnchor="middle" fontSize={focus ? 6.5 : 8} fontWeight="700" fill="currentColor">
            {focus ? `${Math.round((focus.value / total) * 100)}%` : emps.length}
          </text>
          <text x="21" y="27" textAnchor="middle" fontSize="3.2" fill="var(--color-muted)">
            {focus ? focus.label : 'karyawan'}
          </text>
        </svg>
        <ul className="flex flex-1 flex-col gap-0.5 text-xs">
          {byType.map((p) => (
            <li key={p.label} onMouseEnter={() => setHover(p.label)} onMouseLeave={() => setHover(null)} className={clsx('flex cursor-default items-center gap-2 rounded-lg px-2 py-1 transition-colors', hover === p.label ? 'bg-background' : '')}>
              <Dot color={p.color} />
              <span className="flex-1">{p.label}</span>
              <b className="tabular">{p.value}</b>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] text-muted">Masa kerja</p>
        <div className="flex h-[72px] items-end gap-2" role="img" aria-label={tenure.map((t) => `${t.label} ${t.value}`).join(', ')}>
          {tenure.map((t) => (
            <span key={t.label} className="group flex flex-1 flex-col items-center gap-1" title={`${t.label}: ${t.value} orang (${Math.round((t.value / total) * 100)}%)`}>
              <span className="tabular text-[11px] font-semibold transition group-hover:-translate-y-0.5">{t.value}</span>
              <span className="w-full rounded-t-md bg-[#A16207]/55 transition-all duration-200 group-hover:bg-[#A16207]" style={{ height: `${Math.max(4, (t.value / tMax) * 42)}px` }} />
              <span className="text-[10px] text-muted">{t.label}</span>
            </span>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1 flex justify-between text-[11px] text-muted">
          <span>Laki-laki {men}</span>
          <span>Perempuan {emps.length - men}</span>
        </p>
        <span className="flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`Laki-laki ${men}, perempuan ${emps.length - men}`}>
          <span className="rounded-l-full bg-[#2F6FE4] transition-[width] duration-500" style={{ width: `${(men / total) * 100}%` }} />
          <span className="flex-1 rounded-r-full bg-[#BE185D]" />
        </span>
      </div>
    </Card>
  );
}

// ── Needs action ──────────────────────────────────────────────────────────────────────────
function ToDo({ items }: { items: { n: number; text: string; href: string; tone: 'warn' | 'bad'; icon: (p: { size?: number; className?: string }) => ReactNode }[] }) {
  const open = items.filter((i) => i.n > 0);
  const done = items.length - open.length;
  return (
    <section aria-label="Perlu tindakan" className="flex flex-col gap-3 rounded-tile bg-surface p-4 ring-1 ring-border/40" data-testid="todo">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-danger-soft text-danger">
          <IconAlertCircle size={17} />
        </span>
        <div>
          <h2 className="text-sm leading-4 font-semibold">Perlu tindakan</h2>
          <p className="mt-0.5 text-[11.5px] leading-4 text-muted">{open.length ? `${open.length} hal menunggu` : 'semua beres'}</p>
        </div>
      </div>
      <ul className="flex flex-col gap-1.5">
        {open.map((i) => {
          const Icon = i.icon;
          return (
            <li key={i.text}>
              <Link href={i.href} className="group flex items-center gap-2.5 rounded-xl bg-background px-2.5 py-2 transition duration-150 hover:bg-surface-2 hover:shadow-[inset_3px_0_0_var(--color-primary)]">
                <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', i.tone === 'bad' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning')}>
                  <Icon size={16} />
                </span>
                <span className="flex-1 text-[12.5px] leading-4">{i.text}</span>
                <span className={clsx('tabular flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white', i.tone === 'bad' ? 'bg-danger' : 'bg-warning')}>{i.n}</span>
                <IconArrowRight size={14} className="-ml-1 text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
      {done ? (
        <p className="flex items-center gap-1.5 text-[11px] text-muted">
          <IconCheckCircle size={14} className="text-success" />
          {done} hal lain sudah beres
        </p>
      ) : null}
    </section>
  );
}

// ── Agenda ────────────────────────────────────────────────────────────────────────────────
function Agenda({ items, today }: { items: { date: string; kind: keyof typeof AGENDA; title: string; detail: string; urgent: boolean }[]; today: string }) {
  // At most three birthdays, so contract and period deadlines stay visible.
  const shown = items.filter((a, i, all) => a.kind !== 'ULTAH' || all.slice(0, i).filter((x) => x.kind === 'ULTAH').length < 3).slice(0, 7);
  return (
    <section aria-label="Agenda HR" className="flex min-w-0 flex-col gap-3 rounded-tile bg-surface p-4 ring-1 ring-border/40">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-background text-foreground/70">
          <IconCalendarCheck size={17} />
        </span>
        <div>
          <h2 className="text-sm leading-4 font-semibold">Agenda HR</h2>
          <p className="mt-0.5 text-[11.5px] leading-4 text-muted">30 hari ke depan</p>
        </div>
      </div>
      {items.length === 0 ? <p className="text-xs text-muted">Tidak ada agenda.</p> : null}
      <ul className="flex flex-col gap-0.5" data-testid="agenda">
        {shown.map((a) => {
          const k = AGENDA[a.kind];
          const Icon = k.icon;
          const inner = (
            <>
              <span className="relative w-[44px] shrink-0 rounded-xl py-1 text-center" style={{ background: `${k.color}14` }}>
                <span className="block text-[15px] leading-[18px] font-semibold">{Number(a.date.slice(8))}</span>
                <span className="block text-[9.5px] uppercase">{fmtDate(a.date).split(' ')[1]}</span>
                <span className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-surface shadow-card" style={{ color: k.color }}>
                  <Icon size={12} />
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{a.title}</span>
                <span className={a.urgent ? 'block truncate text-[11.5px] font-medium text-danger' : 'block truncate text-[11.5px] text-muted'}>
                  {daysBetween(today, a.date) === 0 ? 'hari ini · ' : ''}
                  {a.detail}
                </span>
              </span>
              {k.href ? <IconArrowRight size={14} className="text-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" /> : null}
            </>
          );
          return (
            <li key={`${a.kind}-${a.title}-${a.date}`}>
              {k.href ? (
                <Link href={k.href} className="group flex items-center gap-3 rounded-xl px-1.5 py-1.5 transition-colors hover:bg-background">
                  {inner}
                </Link>
              ) : (
                <div className="group flex items-center gap-3 px-1.5 py-1.5">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
