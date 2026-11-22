'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { addDays, weekday, type HrDayStatus } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { SearchInput } from '@/components/kit';
import { useClosePeriod, useConfirmAbsent, useFixDay, useHrLookups, useHrRequests, useMachinePins, useMapPin, useMonthRecap, usePeriod, useSetLeadChecked, type MonthRow } from '../data';
import { avatarColor, dayName, fmtDate, fmtNumber, initialsOf, monthName } from '../format';
import { KpiTile, MiniBars, Pager, PreviewBanner, Sparkline, Stepper, type Step } from '../ui';
import { IconAlertCircle, IconArrowRight, IconCalendar, IconCheck, IconCheckCircle, IconChevronDown, IconChevronRight, IconClock, IconDownload, IconFingerprint, IconInfo, IconLeave, IconLock, IconPencil, IconTimer, IconUserPlus } from '@/components/icons';

const CELL: Partial<Record<HrDayStatus, [string, string, string]>> = {
  HADIR: ['', '#7DB21359', 'hadir'],
  BERLANGSUNG: ['', '#7DB21359', 'sedang bekerja'],
  PULANG_CEPAT: ['P', '#F2B93B', 'pulang cepat'],
  TERLAMBAT: ['T', '#F2B93B', 'terlambat'],
  ALPA: ['A', '#D93A3A', 'alpa'],
  CUTI: ['C', '#2F6FE4', 'cuti'],
  SAKIT: ['S', '#6FA0F0', 'sakit'],
  IZIN: ['I', '#6FA0F0', 'izin'],
  LIBUR: ['', 'var(--color-surface-2)', 'libur'],
  LUPA_PULANG: ['!', 'transparent', 'lupa absen pulang'],
};
const PAGE = 20;
const ym = (iso: string) => iso.slice(0, 7);
const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

export function RekapView() {
  const lookups = useHrLookups();
  const L = lookups.data;
  const today = L?.today ?? '';
  const [monthOffset, setMonthOffset] = useState(-1);
  const month = today ? shiftMonth(ym(today), monthOffset) : '';
  const recap = useMonthRecap(month);
  const period = usePeriod(month);
  const reqs = useHrRequests({ status: 'MENUNGGU' });
  const pins = useMachinePins();
  const fix = useFixDay();
  const confirm = useConfirmAbsent();
  const setLead = useSetLeadChecked();
  const close = useClosePeriod();
  const mapPin = useMapPin();
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(true);
  const [page, setPage] = useState(1);
  const [fixing, setFixing] = useState<string | null>(null);
  const [fixTime, setFixTime] = useState('15:05');
  const [fixWhy, setFixWhy] = useState('Lupa absen pulang — dikonfirmasi atasan');

  const rows = useMemo(() => recap.data ?? [], [recap.data]);
  const p = period.data;
  const closed = !!p?.closed;
  const monthEnded = !!month && !!today && shiftMonth(month, 1) <= ym(today);
  const first = month ? `${month}-01` : '';
  const dates = useMemo(() => {
    if (!first) return [] as string[];
    const out: string[] = [];
    for (let d = first; ym(d) === month; d = addDays(d, 1)) out.push(d);
    return out;
  }, [first, month]);

  const forgot = rows.flatMap((r) => r.days.filter((d) => d.status === 'LUPA_PULANG' && d.date <= today).map((d) => ({ r, date: d.date, shiftId: d.shiftId })));
  const absentKeys = rows.flatMap((r) => r.days.filter((d) => d.status === 'ALPA').map((d) => `${r.employeeId}|${d.date}`));
  const unconfirmed = absentKeys.filter((k) => !p?.confirmedAbsent.includes(k));
  const corrections = (reqs.data ?? []).filter((r) => r.kind === 'KOREKSI' && r.correction && ym(r.correction.date) === month);
  const unmapped = (pins.data ?? []).filter((x) => !x.employeeId);
  const blockers = forgot.length + corrections.length + unmapped.length + (unconfirmed.length ? 1 : 0);
  const leadsDone = p ? p.leads.filter((l) => l.checked).length : 0;
  const leadsAll = p?.leads.length ?? 0;
  const canClose = !closed && monthEnded && blockers === 0 && leadsDone === leadsAll;

  const issue = (r: MonthRow) => r.totals.forgot > 0 || r.totals.absent > 0 || r.totals.lateMinutes > 90;
  const filtered = rows.filter((r) => (!branch || r.branchId === branch) && (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!onlyIssues || issue(r)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE);

  const tot = rows.reduce(
    (a, r) => ({
      present: a.present + r.totals.present,
      absent: a.absent + r.totals.absent,
      late: a.late + r.totals.lateMinutes,
      lateN: a.lateN + r.totals.lateCount,
      leave: a.leave + r.totals.leave,
      ot: a.ot + r.totals.overtimeMinutes,
      otN: a.otN + (r.totals.overtimeMinutes ? 1 : 0),
      absentPeople: a.absentPeople + (r.totals.absent ? 1 : 0),
    }),
    { present: 0, absent: 0, late: 0, lateN: 0, leave: 0, ot: 0, otN: 0, absentPeople: 0 },
  );
  const rate = tot.present + tot.absent ? (tot.present / (tot.present + tot.absent)) * 100 : 0;
  const mName = month ? `${monthName(Number(month.slice(5)))} ${month.slice(0, 4)}` : '';
  const flow: Step[] = [
    {
      title: 'Data terkumpul',
      hint: `HP + ${L ? 3 : 0} mesin · 1–${dates.length} ${monthName(Number(month.slice(5) || 1), false)}`,
      state: monthEnded ? 'done' : 'now',
    },
    {
      title: 'Perbaiki masalah',
      hint: blockers ? `${blockers} tersisa` : 'beres',
      state: closed ? 'done' : !monthEnded ? 'todo' : blockers ? 'blocked' : 'done',
    },
    {
      title: 'Dicek atasan',
      hint: `${leadsDone} dari ${leadsAll} atasan`,
      state: closed ? 'done' : leadsDone === leadsAll ? 'done' : monthEnded ? 'now' : 'todo',
    },
    {
      title: 'Kunci & kirim',
      hint: closed ? 'terkirim ke Penggajian' : 'ke Penggajian',
      state: closed ? 'done' : canClose ? 'now' : 'todo',
    },
  ];

  // Per day across everyone: attendance rate and late arrivals (days that have happened).
  const PRESENT: HrDayStatus[] = ['HADIR', 'BERLANGSUNG', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG'];
  const daily = dates.map((d) => {
    let present = 0;
    let absent = 0;
    let late = 0;
    for (const r of rows) {
      const x = r.days.find((y) => y.date === d);
      if (!x || d > today) continue;
      if (PRESENT.includes(x.status)) present++;
      if (x.status === 'ALPA') absent++;
      if (x.status === 'TERLAMBAT') late++;
    }
    return {
      d,
      present,
      absent,
      late,
      rate: present + absent ? present / (present + absent) : null,
    };
  });
  const past = daily.filter((x) => x.rate !== null);
  const worst = past.reduce<(typeof past)[number] | null>((a, x) => (!a || x.rate! < a.rate! ? x : a), null);
  const leaveKinds = { CUTI: 0, SAKIT: 0, IZIN: 0 };
  for (const r of rows) for (const d of r.days) if (d.status in leaveKinds) leaveKinds[d.status as keyof typeof leaveKinds]++;
  const topAbsent = [...rows]
    .filter((r) => r.totals.absent)
    .sort((a, b) => b.totals.absent - a.totals.absent)
    .slice(0, 5);
  const topOt = [...rows]
    .filter((r) => r.totals.overtimeMinutes)
    .sort((a, b) => b.totals.overtimeMinutes - a.totals.overtimeMinutes)
    .slice(0, 3);
  const readiness = Math.round(((flow.filter((f) => f.state === 'done').length + (canClose ? 0.5 : 0)) / flow.length) * 100);
  const card = 'rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]';
  const navBtn = 'flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground hover:shadow-card disabled:pointer-events-none disabled:opacity-30';
  const maxPresent = Math.max(1, ...rows.map((r) => r.totals.present));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Kehadiran › Rekap bulanan</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Rekap {mName}</h1>
        </div>
        <PreviewBanner />
      </div>

      <div className={clsx(card, 'flex flex-wrap items-center gap-2 p-2')}>
        <span className="flex h-10 items-center gap-1 rounded-full bg-background px-1">
          <button type="button" aria-label="Bulan sebelumnya" onClick={() => (setMonthOffset((o) => o - 1), setPage(1))} className={navBtn}>
            <IconChevronRight size={16} className="rotate-180" />
          </button>
          <label className="relative flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] font-semibold transition hover:bg-surface hover:shadow-card" title="Pilih bulan">
            <IconCalendar size={14} className="text-muted" />
            {mName}
            <IconChevronDown size={13} className="text-muted" />
            <input
              type="month"
              aria-label="Pilih bulan"
              max={today ? ym(today) : undefined}
              value={month}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  /* opens on focus in older browsers */
                }
              }}
              onChange={(e) => {
                const v = e.target.value;
                if (!v || !today) return;
                const [y1, m1] = v.split('-').map(Number) as [number, number];
                const [y0, m0] = ym(today).split('-').map(Number) as [number, number];
                setMonthOffset(Math.min(0, y1 * 12 + m1 - (y0 * 12 + m0)));
                setPage(1);
              }}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <button type="button" aria-label="Bulan berikutnya" disabled={monthOffset >= 0} onClick={() => (setMonthOffset((o) => o + 1), setPage(1))} className={navBtn}>
            <IconChevronRight size={16} />
          </button>
        </span>
        <span className="flex h-10 items-center gap-0.5 rounded-full bg-background p-1 text-xs font-semibold" role="group" aria-label="Pintasan bulan">
          {(
            [
              [-1, 'Bulan lalu'],
              [0, 'Bulan ini'],
            ] as const
          ).map(([o, l]) => (
            <button key={o} type="button" aria-pressed={monthOffset === o} onClick={() => (setMonthOffset(o), setPage(1))} className={clsx('h-8 rounded-full px-3 transition', monthOffset === o ? 'bg-primary text-primary-foreground' : 'text-muted hover:bg-surface hover:text-foreground hover:shadow-card')}>
              {l}
            </button>
          ))}
        </span>
        <Dropdown variant="filter" prefix="Cabang" label="Filter cabang" value={branch} onChange={(v) => (setBranch(v), setPage(1))} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(L?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))]} />
        <span className="flex-1" />
        <Button variant="secondary" size="sm" onClick={() => undefined} disabled title="Ekspor tersambung saat backend siap">
          <IconDownload size={14} /> Ekspor ke Excel
        </Button>
        <Button size="sm" className="transition enabled:hover:-translate-y-px enabled:hover:shadow-card" disabled={!canClose || close.isPending} onClick={() => close.mutate(month)} title={canClose ? undefined : closed ? 'Sudah dikunci' : !monthEnded ? 'Bulan belum berakhir' : `Selesaikan ${blockers} masalah dan cek atasan dulu`} data-testid="close-period">
          <IconLock size={15} /> {closed ? 'Sudah dikunci' : 'Kunci periode'}
        </Button>
      </div>

      {closed ? (
        <p role="status" className="flex items-start gap-2.5 rounded-card bg-success-soft px-4 py-3 text-sm text-success" data-testid="period-closed">
          <IconLock size={16} className="mt-0.5 shrink-0" />
          <span>
            Periode {mName} sudah dikunci
            {p?.closedAt ? ` · ${fmtDate(p.closedAt.slice(0, 10))} ${p.closedAt.slice(11, 16).replace(':', '.')}` : ''}. Data tidak bisa diubah lagi; koreksi yang terlambat masuk ke periode berikutnya. Rekap sudah dikirim ke Penggajian (HRD-2).
          </span>
        </p>
      ) : !monthEnded ? (
        <p className="flex items-center gap-2.5 rounded-card bg-info-soft px-4 py-3 text-sm text-info">
          <IconInfo size={16} className="shrink-0" />
          Bulan ini masih berjalan. Periode bisa dikunci mulai {fmtDate(shiftMonth(month, 1) + '-01')}.
        </p>
      ) : null}

      <section className={clsx(card, 'flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3')} aria-label="Alur tutup periode">
        <div className="min-w-0 flex-1">
          <Stepper steps={flow} orientation="horizontal" />
        </div>
        <div className="flex items-center gap-3 border-l border-surface-2 pl-5">
          <span className="relative h-11 w-11" aria-hidden>
            <svg viewBox="0 0 44 44" className="h-11 w-11 -rotate-90">
              <circle cx="22" cy="22" r="18" fill="none" stroke="var(--color-surface-2)" strokeWidth="5" />
              <circle cx="22" cy="22" r="18" fill="none" stroke={closed ? '#1A8147' : '#7DB213'} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(readiness / 100) * 113} 113`} className="transition-[stroke-dasharray] duration-700" />
            </svg>
            <span className="tabular absolute inset-0 flex items-center justify-center text-[11px] font-bold">{readiness}%</span>
          </span>
          <span className="text-xs">
            <b className="block text-[13px]">{closed ? 'Periode terkunci' : canClose ? 'Siap dikunci' : 'Kesiapan tutup periode'}</b>
            <span className="text-muted">{closed ? 'tidak bisa diubah lagi' : blockers ? `${blockers} masalah · ${leadsAll - leadsDone} atasan belum cek` : `${leadsAll - leadsDone} atasan belum cek`}</span>
          </span>
        </div>
      </section>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5 2xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="contents 2xl:grid 2xl:grid-cols-4 2xl:gap-2.5">
          <KpiTile tone="ink" icon={<IconCheckCircle size={14} />} label="Tingkat kehadiran" value={`${rate.toFixed(1).replace('.', ',')}%`} unit={`${fmtNumber(tot.present)} hari hadir`} chart={past.length > 1 ? <Sparkline values={past.map((x) => x.rate! * 100)} color="#C6EA1E" height={30} /> : undefined} footer={worst ? `terendah ${fmtDate(worst.d, { short: true, today })} · ${Math.round(worst.rate! * 100)}%` : undefined} />
          <KpiTile tone="amber" icon={<IconClock size={14} />} label="Total terlambat" value={fmtNumber(tot.late)} unit={`menit · ${tot.lateN} kali`} chart={past.length ? <MiniBars values={past.map((x) => x.late)} color="#E0A21F" height={30} labels={past.map((x) => `${fmtDate(x.d, { short: true, today })}: ${x.late} orang telat`)} /> : undefined} footer={tot.lateN ? `rata-rata ${Math.round(tot.late / tot.lateN)} menit per keterlambatan` : undefined} />
          <KpiTile
            tone="red"
            icon={<IconAlertCircle size={14} />}
            label="Alpa (tanpa kabar)"
            value={tot.absent}
            unit={`hari · ${tot.absentPeople} orang`}
            chart={
              topAbsent.length ? (
                <span className="flex items-center gap-2">
                  <span className="flex -space-x-1.5" aria-hidden>
                    {topAbsent.map((r) => (
                      <span key={r.employeeId} title={`${r.name}: ${r.totals.absent} hari`} className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold text-[#0F141B] ring-2 ring-danger-soft" style={{ background: avatarColor(r.name) }}>
                        {initialsOf(r.name)}
                      </span>
                    ))}
                  </span>
                  <span className="text-[11px] text-muted">paling sering alpa</span>
                </span>
              ) : undefined
            }
            footer={unconfirmed.length ? `${unconfirmed.length} hari belum dikonfirmasi` : 'semua sudah dikonfirmasi'}
          />
          <KpiTile
            tone="blue"
            icon={<IconLeave size={14} />}
            label="Cuti, sakit & izin"
            value={tot.leave}
            unit="hari"
            chart={
              <span className="flex flex-wrap gap-1 text-[11px]">
                {(['CUTI', 'SAKIT', 'IZIN'] as const).map((k) => (
                  <span key={k} className="rounded-full bg-surface/70 px-2 py-0.5">
                    {k === 'CUTI' ? 'Cuti' : k === 'SAKIT' ? 'Sakit' : 'Izin'} <b className="tabular">{leaveKinds[k]}</b>
                  </span>
                ))}
              </span>
            }
          />
        </div>
        <KpiTile
          tone="hr"
          icon={<IconTimer size={14} />}
          label="Lembur (≥ 30 menit)"
          value={fmtNumber(Math.round(tot.ot / 60))}
          unit={`jam · ${tot.otN} orang`}
          chart={
            topOt.length ? (
              <span className="flex flex-col gap-1">
                {topOt.map((r) => (
                  <span key={r.employeeId} className="grid grid-cols-[minmax(0,1fr)_70px_28px] items-center gap-1.5 text-[11px]">
                    <span className="truncate text-muted">{r.name}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-surface/70">
                      <span
                        className="block h-1.5 rounded-full bg-hr"
                        style={{
                          width: `${(r.totals.overtimeMinutes / topOt[0]!.totals.overtimeMinutes) * 100}%`,
                        }}
                      />
                    </span>
                    <b className="tabular text-right">{Math.round(r.totals.overtimeMinutes / 60)}j</b>
                  </span>
                ))}
              </span>
            ) : undefined
          }
        />
      </div>

      <div className="grid items-start gap-3 2xl:grid-cols-[minmax(0,1fr)_330px]">
        <section aria-label="Matriks kehadiran" className={clsx(card, 'flex min-w-0 flex-col overflow-hidden')}>
          <div className="flex flex-wrap items-center gap-2 border-b border-surface-2 px-4 py-3">
            <div className="mr-auto">
              <p className="text-sm font-semibold">Kalender kehadiran per karyawan</p>
              <p className="text-[11.5px] text-muted">
                {rows.length} karyawan × {dates.length} hari · arahkan kursor ke kotak untuk detail
              </p>
            </div>
            <span className="flex h-10 items-center gap-0.5 rounded-full bg-background p-1 text-xs font-semibold" role="group" aria-label="Tampilkan">
              {(
                [
                  [true, 'Bermasalah'],
                  [false, 'Semua'],
                ] as const
              ).map(([v, l]) => (
                <button key={l} type="button" aria-pressed={onlyIssues === v} onClick={() => (setOnlyIssues(v), setPage(1))} className={clsx('h-8 rounded-full px-3 transition', onlyIssues === v ? 'bg-primary text-primary-foreground' : 'text-muted hover:bg-surface hover:text-foreground hover:shadow-card')}>
                  {l}
                  <span className={clsx('ml-1.5 rounded-full px-1.5 text-[10.5px]', onlyIssues === v ? 'bg-white/15' : 'bg-surface-2')}>{v ? rows.filter(issue).length : rows.length}</span>
                </button>
              ))}
            </span>
            <SearchInput label="Cari karyawan" placeholder="Cari nama karyawan" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} className="h-10 w-60 max-w-full" />
          </div>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-b border-surface-2 bg-background/50 px-4 py-2 text-[11px] text-muted">
            {Object.entries(CELL)
              .filter(([k]) => !['BERLANGSUNG', 'PULANG_CEPAT'].includes(k))
              .map(([k, [code, bg, label]]) => (
                <span key={k} className="flex items-center gap-1.5">
                  <span aria-hidden className={clsx('flex h-4 w-4 items-center justify-center rounded-[4px] text-[9px] font-bold', k === 'LUPA_PULANG' ? 'text-danger shadow-[inset_0_0_0_1.5px_var(--color-danger)]' : k === 'LIBUR' ? 'text-muted' : 'text-white')} style={{ background: bg }}>
                    {code}
                  </span>
                  {label}
                </span>
              ))}
          </div>
          <div className="scroll-fancy overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" tabIndex={0} role="group" aria-label="Tabel rekap, geser ke samping untuk melihat semua tanggal">
            <table className="w-full min-w-[980px] border-separate border-spacing-0 text-xs">
              <thead>
                <tr className="text-[10px] text-muted">
                  <th className="sticky left-0 z-[2] w-[190px] border-b border-surface-2 bg-surface px-4 py-2 text-left text-[11px] font-semibold tracking-wide">KARYAWAN</th>
                  {dates.map((d) => {
                    const we = weekday(d) >= 5;
                    const isT = d === today;
                    return (
                      <th key={d} className={clsx('border-b border-surface-2 px-[1px] py-1.5 text-center font-normal', we && 'bg-background/70')}>
                        <span className={clsx('mx-auto flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold', isT ? 'bg-primary text-primary-foreground' : 'text-foreground')}>{Number(d.slice(8))}</span>
                        <span className="block text-[8.5px]">{dayName(weekday(d))[0]}</span>
                      </th>
                    );
                  })}
                  {[
                    ['HADIR', 'hari hadir'],
                    ['TELAT', 'total menit terlambat'],
                    ['ALPA', 'hari tanpa kabar'],
                    ['CUTI', 'hari cuti, sakit & izin'],
                    ['LEMBUR', 'jam lembur'],
                  ].map(([h, t]) => (
                    <th key={h} title={t} className="border-b border-surface-2 bg-background/60 px-2 py-2 text-right text-[10px] font-semibold tracking-wide">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recap.isLoading ? (
                  <tr>
                    <td colSpan={dates.length + 6} className="py-10 text-center text-muted">
                      Menghitung rekap…
                    </td>
                  </tr>
                ) : null}
                {shown.map((r) => (
                  <tr key={r.employeeId} className="group" data-testid="recap-row">
                    <td className="sticky left-0 z-[1] border-b border-surface-2 bg-surface px-4 py-1.5 transition-colors group-hover:bg-background">
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-[#0F141B]" style={{ background: avatarColor(r.name) }}>
                          {initialsOf(r.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block max-w-[140px] truncate text-xs font-semibold">{r.name}</span>
                          <span className="block max-w-[140px] truncate text-[10.5px] text-muted" title={`${r.job} · ${r.branchCode}`}>
                            {r.job} · {r.branchCode}
                          </span>
                        </span>
                      </span>
                    </td>
                    {r.days.map((d) => {
                      const c = d.date > today ? null : CELL[d.status];
                      return (
                        <td key={d.date} className={clsx('border-b border-surface-2 px-[1px] py-1.5 transition-colors group-hover:bg-background/70', weekday(d.date) >= 5 && 'bg-background/40')}>
                          <span title={`${r.name} · ${fmtDate(d.date, { short: true, today })} · ${c?.[2] ?? 'belum terjadi'}`} className={clsx('flex h-[22px] items-center justify-center rounded-[5px] text-[9.5px] font-bold text-white transition duration-150 hover:z-[1] hover:scale-125 hover:shadow-[0_4px_10px_rgb(15_20_27/0.25)]', d.status === 'LUPA_PULANG' && 'text-danger shadow-[inset_0_0_0_1.5px_var(--color-danger)]', d.status === 'LIBUR' && 'text-muted')} style={{ background: c ? c[1] : 'transparent' }}>
                            {c?.[0] ?? ''}
                          </span>
                        </td>
                      );
                    })}
                    <td className="border-b border-surface-2 px-2 text-right transition-colors group-hover:bg-background/70">
                      <span className="tabular block font-semibold">{r.totals.present}</span>
                      <span className="mt-0.5 ml-auto block h-1 w-9 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                        <span className="block h-1 rounded-full bg-accent-hover" style={{ width: `${(r.totals.present / maxPresent) * 100}%` }} />
                      </span>
                    </td>
                    <td className={clsx('tabular border-b border-surface-2 px-2 text-right whitespace-nowrap transition-colors group-hover:bg-background/70', r.totals.lateMinutes > 120 ? 'font-semibold text-warning' : !r.totals.lateMinutes && 'text-muted')}>{r.totals.lateMinutes ? `${r.totals.lateMinutes} m` : '—'}</td>
                    <td className="tabular border-b border-surface-2 px-2 text-right whitespace-nowrap transition-colors group-hover:bg-background/70">{r.totals.absent ? <span className="rounded-full bg-danger-soft px-1.5 font-bold text-danger">{r.totals.absent}</span> : <span className="text-muted">—</span>}</td>
                    <td className={clsx('tabular border-b border-surface-2 px-2 text-right whitespace-nowrap transition-colors group-hover:bg-background/70', !r.totals.leave && 'text-muted')}>{r.totals.leave || '—'}</td>
                    <td className={clsx('tabular border-b border-surface-2 px-2 text-right whitespace-nowrap transition-colors group-hover:bg-background/70', !r.totals.overtimeMinutes && 'text-muted')}>{r.totals.overtimeMinutes ? `${Math.round(r.totals.overtimeMinutes / 60)} j` : '—'}</td>
                  </tr>
                ))}
                {!recap.isLoading && shown.length === 0 ? (
                  <tr>
                    <td colSpan={dates.length + 6} className="py-12 text-center text-muted">
                      <span className="flex flex-col items-center gap-2">
                        <IconCheckCircle size={22} className="text-success" />
                        {onlyIssues ? 'Tidak ada karyawan yang bermasalah bulan ini.' : 'Tidak ada yang cocok.'}
                      </span>
                    </td>
                  </tr>
                ) : null}
              </tbody>
              {shown.length ? (
                <tfoot>
                  <tr>
                    <td className="sticky left-0 z-[1] bg-background px-4 py-2 text-[11px] font-semibold text-muted">
                      Kehadiran harian
                      <span className="block font-normal">semua karyawan</span>
                    </td>
                    {daily.map((x) => (
                      <td key={x.d} className="bg-background px-[1px] py-2">
                        <span
                          title={x.rate === null ? 'belum terjadi' : `${fmtDate(x.d, { short: true, today })}: ${Math.round(x.rate * 100)}% hadir · ${x.absent} alpa · ${x.late} telat`}
                          className="flex h-[22px] items-center justify-center rounded-[5px] text-[8.5px] font-bold"
                          style={
                            x.rate === null
                              ? { background: 'transparent' }
                              : {
                                  background: x.rate >= 0.98 ? '#7DB21340' : x.rate >= 0.95 ? '#F2B93B55' : '#D93A3A40',
                                  color: x.rate >= 0.98 ? '#3F6B00' : x.rate >= 0.95 ? '#7A4A00' : '#9E1F1F',
                                }
                          }
                        >
                          {x.rate === null ? '' : Math.round(x.rate * 100)}
                        </span>
                      </td>
                    ))}
                    <td colSpan={5} className="bg-background px-2 py-2 text-right text-[11px] text-muted">
                      % hadir per hari
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          <div className="grid items-center gap-2 border-t border-surface-2 px-4 py-2.5 text-xs text-muted md:grid-cols-[1fr_auto_1fr]">
            <span>
              {filtered.length} karyawan{onlyIssues ? ' bermasalah' : ''}
              <span className="ml-1.5 text-[11px]">(lupa absen pulang, alpa, atau telat &gt; 90 menit)</span>
            </span>
            <Pager page={Math.min(page, pages)} pages={pages} onPage={setPage} label="Halaman rekap" />
            <span className="tabular md:text-right">
              {filtered.length ? `${(Math.min(page, pages) - 1) * PAGE + 1}–${Math.min(filtered.length, Math.min(page, pages) * PAGE)}` : '0'} dari {filtered.length}
            </span>
          </div>
        </section>

        <aside className="grid gap-3 md:grid-cols-2 md:items-start 2xl:flex 2xl:flex-col 2xl:items-stretch">
          <section aria-label="Selesaikan sebelum dikunci" className={clsx(card, 'flex flex-col gap-2 p-4')}>
            <p className="flex items-center gap-2 text-sm font-semibold">
              Selesaikan sebelum dikunci
              <span className={clsx('ml-auto flex items-center rounded-full px-2 text-[11px]', blockers ? 'bg-danger text-white' : 'bg-accent text-accent-foreground')} data-testid="blocker-count">
                {blockers || (
                  <>
                    <IconCheck size={15} />
                    <span className="sr-only">beres</span>
                  </>
                )}
              </span>
            </p>
            {blockers === 0 ? (
              <p className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2 text-xs text-success">
                <IconCheckCircle size={14} />
                Semua beres. {leadsDone < leadsAll ? 'Tinggal menunggu atasan.' : 'Periode siap dikunci.'}
              </p>
            ) : null}

            {forgot.length ? (
              <Blocker n={forgot.length} icon={<IconClock size={14} />} title="Lupa absen pulang" tone="#D93A3A" detail="jam pulang kosong — isi sesuai laporan atasan">
                <ul className="mt-2 flex flex-col gap-1">
                  {forgot.slice(0, 6).map((f) => {
                    const key = `${f.r.employeeId}|${f.date}`;
                    return (
                      <li key={key} className="rounded-lg bg-surface px-2.5 py-1.5 text-xs transition hover:shadow-card">
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate">
                            <b>{f.r.name.split(' ').slice(0, 2).join(' ')}</b> <span className="text-muted">· {fmtDate(f.date, { short: true, today })}</span>
                          </span>
                          {!closed ? (
                            <button type="button" onClick={() => setFixing(fixing === key ? null : key)} className={clsx('flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition', fixing === key ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-surface-2')}>
                              <IconPencil size={11} />
                              Isi jam
                            </button>
                          ) : null}
                        </span>
                        {fixing === key ? (
                          <form
                            className="mt-2 flex flex-col gap-1.5"
                            onSubmit={(e) => {
                              e.preventDefault();
                              fix.mutate(
                                {
                                  employeeId: f.r.employeeId,
                                  date: f.date,
                                  kind: 'OUT',
                                  time: fixTime,
                                  reason: fixWhy,
                                },
                                { onSuccess: () => setFixing(null) },
                              );
                            }}
                          >
                            <span className="flex gap-1.5">
                              <Input aria-label="Jam pulang" type="time" value={fixTime} onChange={(e) => setFixTime(e.target.value)} className="h-8 w-28" />
                              <Button size="sm" type="submit" className="h-8">
                                Simpan
                              </Button>
                            </span>
                            <Input aria-label="Alasan koreksi" value={fixWhy} onChange={(e) => setFixWhy(e.target.value)} className="h-8 text-xs" />
                            {fix.error ? <span className="text-danger">{(fix.error as Error).message}</span> : null}
                          </form>
                        ) : null}
                      </li>
                    );
                  })}
                  {forgot.length > 6 ? <li className="px-1 text-[11px] text-muted">dan {forgot.length - 6} lagi — lihat tampilan “Bermasalah”.</li> : null}
                </ul>
              </Blocker>
            ) : null}
            {corrections.length ? (
              <Blocker n={corrections.length} icon={<IconPencil size={14} />} title="Koreksi absen menunggu atasan" tone="#A35F00" detail={corrections.map((c) => c.employeeName.split(' ')[0]).join(', ')}>
                <Link href="/hrd/cuti" className="group mt-1.5 inline-flex items-center gap-1 text-xs font-semibold">
                  Buka pengajuan <IconArrowRight size={13} className="transition group-hover:translate-x-0.5" />
                </Link>
              </Blocker>
            ) : null}
            {unmapped.length ? (
              <Blocker n={unmapped.length} icon={<IconFingerprint size={14} />} title="ID mesin belum dipasangkan" tone="#A35F00" detail={`${unmapped.reduce((a, x) => a + x.records, 0)} catatan absen tertahan`}>
                <ul className="mt-2 flex flex-col gap-1">
                  {unmapped.map((x) => (
                    <li key={x.pin} className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs transition hover:shadow-card">
                      <span className="font-mono font-semibold">{x.pin}</span>
                      <span className="min-w-0 flex-1 truncate text-muted">{x.nameOnDevice}</span>
                      {x.suggestionId ? (
                        <button type="button" onClick={() => mapPin.mutate({ pin: x.pin, employeeId: x.suggestionId })} className="flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[11px] font-semibold transition hover:bg-surface-2">
                          <IconUserPlus size={11} />
                          Pakai saran
                        </button>
                      ) : (
                        <button type="button" onClick={() => mapPin.mutate({ pin: x.pin, employeeId: '-' })} className="rounded-full bg-background px-2 py-0.5 text-[11px] font-semibold transition hover:bg-surface-2" title="Bukan karyawan (mis. akun uji mesin)">
                          Abaikan
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </Blocker>
            ) : null}
            {unconfirmed.length ? (
              <Blocker n={unconfirmed.length} icon={<IconAlertCircle size={14} />} title="Alpa — perlu dikonfirmasi" tone="#5B6270" detail="tanpa kabar; akan dipotong di penggajian (HRD-2)">
                {!closed ? (
                  <button type="button" onClick={() => confirm.mutate({ month, keys: unconfirmed })} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-surface px-2.5 py-1.5 text-xs font-semibold transition hover:shadow-card">
                    <IconCheck size={13} />
                    Konfirmasi semua alpa
                  </button>
                ) : null}
              </Blocker>
            ) : null}
          </section>

          <section aria-label="Dicek atasan" className={clsx(card, 'flex flex-col gap-1.5 p-4')}>
            <p className="flex items-center text-sm font-semibold">
              Dicek atasan
              <span className="ml-auto text-xs font-normal text-muted">
                <b className="text-foreground">{leadsDone}</b> dari {leadsAll}
              </span>
            </p>
            <div className="mb-1 h-1.5 rounded-full bg-surface-2">
              <div className="h-1.5 rounded-full bg-accent-hover transition-[width] duration-500" style={{ width: `${leadsAll ? (leadsDone / leadsAll) * 100 : 0}%` }} />
            </div>
            {(p?.leads ?? []).map((l) => (
              <label key={l.id} className={clsx('flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-[12.5px] transition hover:bg-background', l.checked && 'bg-lime-tint/40')}>
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold text-[#0F141B]" style={{ background: avatarColor(l.name) }}>
                  {initialsOf(l.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{l.name}</span>
                  <span className="block truncate text-[11px] text-muted">{l.team}</span>
                </span>
                <span className={clsx('text-[10.5px] font-semibold', l.checked ? 'text-success' : 'text-muted')}>{l.checked ? 'sudah' : 'belum'}</span>
                <input type="checkbox" disabled={closed} checked={l.checked} onChange={(e) => setLead.mutate({ month, leadId: l.id, checked: e.target.checked })} aria-label={`${l.name} sudah mengecek`} className="h-4 w-4 cursor-pointer accent-[var(--primary)]" />
              </label>
            ))}
            <p className="mt-1 flex gap-1.5 text-[11px] text-muted">
              <IconInfo size={12} className="mt-px shrink-0" />
              Di versi penuh, atasan menandai sendiri dari menu Tim saya. Di pratinjau ini HR bisa mencentangnya.
            </p>
          </section>

          <section className="flex flex-col gap-2 rounded-tile bg-primary p-4 text-[12.5px] leading-[18px] text-primary-foreground md:col-span-2 2xl:col-span-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#C6EA1E]">
              <IconLock size={13} />
              SETELAH DIKUNCI
            </p>
            <ul className="flex flex-col gap-1.5">
              <li className="flex gap-2">
                <IconCheck size={14} className="mt-0.5 shrink-0 text-[#C6EA1E]" />
                Data {mName} tidak bisa diubah lagi.
              </li>
              <li className="flex gap-2">
                <IconCheck size={14} className="mt-0.5 shrink-0 text-[#C6EA1E]" />
                Koreksi yang terlambat masuk ke periode berikutnya.
              </li>
              <li className="flex gap-2 text-white/75">
                <IconCheck size={14} className="mt-0.5 shrink-0 text-[#C6EA1E]" />
                Rekap dikirim ke Penggajian (HRD-2) dan bisa diunduh untuk arsip.
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Blocker({ n, title, detail, tone, icon, children }: { n: number; title: string; detail: string; tone: string; icon: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded-xl px-3 py-2.5 transition hover:shadow-card" style={{ background: `${tone}10`, boxShadow: `inset 3px 0 0 ${tone}` }}>
      <div className="flex items-center gap-2.5">
        <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface" style={{ color: `color-mix(in srgb, ${tone} 85%, black)` }}>
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-semibold">{title}</span>
          <span className="block truncate text-[11px] text-muted">{detail}</span>
        </span>
        <span className="tabular text-lg font-bold" style={{ color: `color-mix(in srgb, ${tone} 80%, black)` }}>
          {n}
        </span>
      </div>
      {children}
    </div>
  );
}
