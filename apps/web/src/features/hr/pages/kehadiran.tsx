'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays, fmtHm, hm, shiftWindow, weekday, type AttendanceEventDto, type HrDayStatus } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { SearchInput } from '@/components/kit';
import { useAttendanceDays, useAttendanceEvents, useDevices, useEmployees, useHrLookups, useHrRequests, useMachinePins, type EmployeeRow } from '../data';
import { minuteOfDay, useNowMinute } from '../clock';
import { avatarColor, dayName, fmtDate, initialsOf } from '../format';
import { DayStatusPill, KpiTile, Pager, PreviewBanner, Ring, StackBar, TabStrip } from '../ui';
import { IconAlertCircle, IconArrowRight, IconBell, IconBuilding, IconCalendar, IconCheck, IconCheckCircle, IconChevronDown, IconChevronRight, IconInfo, IconClock, IconDownload, IconEye, IconFingerprint, IconLeave, IconMapPin, IconPencil, IconPeople, IconPhone, IconSwap, IconTimer, IconWifiOff } from '@/components/icons';

type Tab = 'semua' | 'dicek' | 'telat' | 'belum' | 'luar' | 'lupa';
const H0 = 5;
const SPAN = 18;
const pos = (m: number) => `${(Math.max(0, Math.min(SPAN * 60, m - H0 * 60)) / (SPAN * 60)) * 100}%`;
const width = (a: number, b: number) => `${(Math.max(0, Math.min(b, (H0 + SPAN) * 60) - Math.max(a, H0 * 60)) / (SPAN * 60)) * 100}%`;
const CAME: HrDayStatus[] = ['HADIR', 'BERLANGSUNG', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG'];

export function KehadiranView() {
  const lookups = useHrLookups();
  const L = lookups.data;
  const today = L?.today ?? '';
  const [offset, setOffset] = useState(0);
  const date = today ? addDays(today, offset) : '';
  const isToday = offset === 0;
  const nowEpoch = useNowMinute();
  const now = nowEpoch === null ? null : minuteOfDay(nowEpoch);
  const [branch, setBranch] = useState('');
  const [tab, setTab] = useState<Tab>('semua');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const employees = useEmployees();
  const days = useAttendanceDays(date);
  const events = useAttendanceEvents(date);
  const devices = useDevices();
  const pins = useMachinePins();
  const waiting = useHrRequests({ status: 'MENUNGGU' });

  const emp = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);
  const shiftBy = useMemo(() => new Map((L?.shifts ?? []).map((s) => [s.id, s])), [L]);
  const evBy = useMemo(() => {
    const m = new Map<string, AttendanceEventDto[]>();
    for (const e of events.data ?? []) m.set(e.employeeId, [...(m.get(e.employeeId) ?? []), e]);
    return m;
  }, [events.data]);

  const all = useMemo(() => (days.data ?? []).filter((d) => emp.has(d.employeeId) && (!branch || emp.get(d.employeeId)!.branchId === branch)), [days.data, emp, branch]);
  const firstIn = (id: string) => (evBy.get(id) ?? []).filter((e) => e.kind === 'IN').sort((a, b) => a.at.localeCompare(b.at))[0];
  const flags = (id: string) => {
    const ev = firstIn(id);
    return {
      face: !!ev && ev.faceScore !== null && ev.faceScore < 0.8,
      outside: !!ev?.outsideReason || (!!ev && (ev.distanceM ?? 0) > 150),
    };
  };
  const count = (s: HrDayStatus[]) => all.filter((d) => s.includes(d.status)).length;
  const came = all.filter((d) => CAME.includes(d.status));
  const late = came.filter((d) => d.lateMinutes > 0);
  const missing = count(['BELUM_ABSEN', 'ALPA']);
  const leave = all.filter((d) => ['CUTI', 'SAKIT', 'IZIN'].includes(d.status));
  const offShift = count(['LIBUR', 'BELUM_MULAI']);
  const lateByDept = new Map<string, number>();
  for (const d of late) {
    const dep = emp.get(d.employeeId)!.departmentName;
    lateByDept.set(dep, (lateByDept.get(dep) ?? 0) + 1);
  }
  const overtime = all.filter((d) => d.overtimeMinutes >= 30);

  const TABS: {
    key: Tab;
    label: string;
    test: (d: (typeof all)[number]) => boolean;
    tone: string;
  }[] = [
    { key: 'semua', label: 'Semua', test: () => true, tone: '#5B6270' },
    { key: 'dicek', label: 'Perlu dicek', test: (d) => flags(d.employeeId).face, tone: '#4338CA' },
    { key: 'telat', label: 'Terlambat', test: (d) => d.lateMinutes > 0, tone: '#A35F00' },
    {
      key: 'belum',
      label: isToday ? 'Belum absen' : 'Alpa',
      test: (d) => ['BELUM_ABSEN', 'ALPA'].includes(d.status),
      tone: '#D93A3A',
    },
    {
      key: 'luar',
      label: 'Di luar lokasi',
      test: (d) => flags(d.employeeId).outside,
      tone: '#2F6FE4',
    },
    {
      key: 'lupa',
      label: 'Lupa absen pulang',
      test: (d) => d.status === 'LUPA_PULANG',
      tone: '#A35F00',
    },
  ];
  const order = (d: (typeof all)[number]) => (d.status === 'BELUM_ABSEN' || d.status === 'ALPA' ? 0 : flags(d.employeeId).face ? 1 : d.lateMinutes ? 2 : d.status === 'LIBUR' || d.status === 'BELUM_MULAI' ? 9 : 5);
  const rows = all
    .filter(TABS.find((t) => t.key === tab)!.test)
    .filter((d) => !q || emp.get(d.employeeId)!.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => order(a) - order(b) || (a.inAt ?? 'z').localeCompare(b.inAt ?? 'z'));
  const PAGE = 12;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE);

  // Arrivals per 10 minutes, 06.00–09.20.
  const bins = Array.from({ length: 20 }, (_, i) => ({ from: 360 + i * 10, n: 0, late: 0 }));
  for (const d of came) {
    if (!d.inAt) continue;
    const m = hm(d.inAt.slice(11, 16));
    const b = bins.find((x) => m >= x.from && m < x.from + 10);
    if (!b) continue;
    b.n++;
    if (d.lateMinutes) b.late++;
  }
  const perBranch = (L?.branches ?? []).map((b) => {
    const ds = (days.data ?? []).filter((d) => emp.get(d.employeeId)?.branchId === b.id);
    const sched = ds.filter((d) => [...CAME, 'BELUM_ABSEN', 'ALPA'].includes(d.status)).length;
    const ok = ds.filter((d) => CAME.includes(d.status) && !d.lateMinutes).length;
    const lt = ds.filter((d) => CAME.includes(d.status) && d.lateMinutes).length;
    return {
      b,
      sched,
      ok,
      lt,
      missing: ds.filter((d) => ['BELUM_ABSEN', 'ALPA'].includes(d.status)).length,
    };
  });
  const feed = (events.data ?? [])
    .filter((e) => e.kind === 'IN' && emp.has(e.employeeId))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 7);
  const unmapped = (pins.data ?? []).filter((p) => !p.employeeId).length;
  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 3500);
  };
  const nowLabel = now === null ? '' : fmtHm(now);
  const board = useRef<HTMLDivElement>(null);
  const openTab = (t: Tab) => {
    setTab(t);
    setPage(1);
    board.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const onTime = came.length - late.length;
  const onTimePct = came.length ? (onTime / came.length) * 100 : 0;
  const avgLate = late.length ? Math.round(late.reduce((a, d) => a + d.lateMinutes, 0) / late.length) : 0;
  const deptLate = [...lateByDept].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const missingPeople = all.filter((d) => ['BELUM_ABSEN', 'ALPA'].includes(d.status)).map((d) => emp.get(d.employeeId)!);
  const card = 'rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]';
  const navBtn = 'flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground hover:shadow-card disabled:pointer-events-none disabled:opacity-30';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Kehadiran</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Kehadiran</h1>
        </div>
        <PreviewBanner />
      </div>

      <div className={clsx(card, 'flex flex-wrap items-center gap-2 p-2')}>
        <span className="flex h-10 items-center gap-1 rounded-full bg-background px-1">
          <button type="button" aria-label="Hari sebelumnya" onClick={() => (setOffset((o) => o - 1), setPage(1))} className={navBtn}>
            <IconChevronRight size={16} className="rotate-180" />
          </button>
          <label className="relative flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] font-semibold transition hover:bg-surface hover:shadow-card" title="Pilih tanggal">
            <IconCalendar size={14} className="text-muted" />
            <span data-testid="board-date">{date ? `${dayName(weekday(date))}, ${fmtDate(date)}` : '—'}</span>
            <IconChevronDown size={13} className="text-muted" />
            <input
              type="date"
              aria-label="Pilih tanggal"
              max={today || undefined}
              value={date}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  /* older browsers open on focus */
                }
              }}
              onChange={(e) => {
                const v = e.target.value;
                if (!v || !today) return;
                setOffset(Math.min(0, Math.round((Date.parse(v) - Date.parse(today)) / 86_400_000)));
                setPage(1);
              }}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <button type="button" aria-label="Hari berikutnya" disabled={offset >= 0} onClick={() => (setOffset((o) => o + 1), setPage(1))} className={navBtn}>
            <IconChevronRight size={16} />
          </button>
        </span>
        {isToday ? (
          <span className="flex h-10 items-center gap-2 rounded-full bg-success-soft px-3.5 text-xs font-semibold text-success">
            <span aria-hidden className="relative flex h-2 w-2">
              <span className="absolute inset-0 animate-ping rounded-full bg-success/60" />
              <span className="relative h-2 w-2 rounded-full bg-success" />
            </span>
            Langsung · {nowLabel}
          </span>
        ) : (
          <button type="button" onClick={() => setOffset(0)} className="h-10 rounded-full bg-background px-3.5 text-xs font-semibold transition hover:bg-surface-2">
            Kembali ke hari ini
          </button>
        )}
        <span className="flex h-10 items-center gap-0.5 rounded-full bg-background p-1 text-xs font-semibold" role="group" aria-label="Pintasan tanggal">
          {(
            [
              [-1, 'Kemarin'],
              [-7, 'Minggu lalu'],
            ] as const
          ).map(([o, l]) => (
            <button key={o} type="button" aria-pressed={offset === o} onClick={() => (setOffset(o), setPage(1))} className={clsx('h-8 rounded-full px-3 transition', offset === o ? 'bg-primary text-primary-foreground' : 'text-muted hover:bg-surface hover:text-foreground hover:shadow-card')}>
              {l}
            </button>
          ))}
        </span>
        <Dropdown variant="filter" prefix="Cabang" label="Filter cabang" value={branch} onChange={(v) => (setBranch(v), setPage(1))} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(L?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))]} />
        <span className="flex-1" />
        <Button variant="secondary" size="sm" className="transition hover:-translate-y-px hover:shadow-card" onClick={() => flash('Ekspor ke Excel tersambung saat backend siap.')}>
          <IconDownload size={14} /> Ekspor
        </Button>
        <Link href="/hrd/rekap" className="group inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
          Rekap & tutup periode
          <IconArrowRight size={14} className="transition group-hover:translate-x-0.5" />
        </Link>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[1.6fr_1fr_1.15fr_1.15fr_1fr_1fr] 2xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="contents 2xl:grid 2xl:grid-cols-[1.7fr_1fr_1.15fr_1.15fr_1fr] 2xl:gap-2.5">
          <KpiTile
            tone="ink"
            icon={<IconPeople size={14} />}
            label={isToday ? 'Kehadiran hari ini' : 'Kehadiran'}
            value={came.length}
            unit={`sudah masuk · dari ${all.length - offShift - leave.length} terjadwal`}
            testId="kpi-status"
            aside={<span className="tabular rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/80">{all.length} karyawan</span>}
            chart={
              <div>
                <StackBar
                  height={9}
                  parts={[
                    { label: 'tepat waktu', value: onTime, color: '#A3D30F' },
                    { label: 'terlambat', value: late.length, color: '#F2B93B' },
                    { label: isToday ? 'belum absen' : 'alpa', value: missing, color: '#FF6B6B' },
                    { label: 'cuti & izin', value: leave.length, color: '#6F9BF0' },
                    { label: 'libur / shift nanti', value: offShift, color: '#5B6270' },
                  ]}
                />
                <div className="mt-2 grid grid-cols-5 gap-1 text-[10.5px] text-white/70">
                  {(
                    [
                      [onTime, 'tepat', '#C6EA1E', null],
                      [late.length, 'telat', '#F2B93B', 'telat'],
                      [missing, isToday ? 'belum' : 'alpa', '#FF8A8A', 'belum'],
                      [leave.length, 'cuti', '#8DB1F5', null],
                      [offShift, 'libur', '#FFFFFF', null],
                    ] as const
                  ).map(([n, l, c, t]) => {
                    const body = (
                      <>
                        <b className="tabular block text-[13px] leading-4" style={{ color: c }}>
                          {n}
                        </b>
                        {l}
                      </>
                    );
                    return t ? (
                      <button key={l} type="button" onClick={() => openTab(t)} className="rounded-lg px-1 py-0.5 text-left transition hover:bg-white/10">
                        {body}
                      </button>
                    ) : (
                      <span key={l} className="px-1 py-0.5">
                        {body}
                      </span>
                    );
                  })}
                </div>
              </div>
            }
          />
          <KpiTile tone="green" icon={<IconCheckCircle size={14} />} label="Tepat waktu" value={came.length ? `${onTimePct.toFixed(1).replace('.', ',')}%` : '—'} aside={<Ring pct={onTimePct} size={40} color="#7DB213" label="" />} footer={`${onTime} dari ${came.length} orang yang sudah masuk · target 95%`} />
          <KpiTile
            tone="amber"
            icon={<IconClock size={14} />}
            label="Terlambat"
            value={late.length}
            unit={late.length ? `orang · rata-rata ${avgLate} menit` : 'orang'}
            chart={
              deptLate.length ? (
                <div className="flex flex-col gap-1">
                  {deptLate.map(([k, v]) => (
                    <span key={k} className="grid grid-cols-[minmax(0,1fr)_60px_16px] items-center gap-1.5 text-[11px]">
                      <span className="truncate text-muted">{k}</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-surface/70">
                        <span className="block h-1.5 rounded-full bg-warning" style={{ width: `${(v / deptLate[0]![1]) * 100}%` }} />
                      </span>
                      <b className="tabular text-right">{v}</b>
                    </span>
                  ))}
                </div>
              ) : undefined
            }
            footer={deptLate.length ? undefined : 'tidak ada yang terlambat'}
          />
          <KpiTile
            tone="red"
            icon={<IconAlertCircle size={14} />}
            label={isToday ? 'Belum absen' : 'Alpa'}
            value={missing}
            unit="orang"
            chart={
              missingPeople.length ? (
                <span className="flex items-center gap-2">
                  <span className="flex -space-x-1.5" aria-hidden>
                    {missingPeople.slice(0, 4).map((e) => (
                      <span key={e.id} className="flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-semibold text-[#0F141B] ring-2 ring-danger-soft" style={{ background: avatarColor(e.name) }} title={e.name}>
                        {initialsOf(e.name)}
                      </span>
                    ))}
                  </span>
                  {isToday ? (
                    <button type="button" onClick={() => flash(`Pengingat terkirim ke ${missing} orang lewat notifikasi HP.`)} className="flex items-center gap-1 rounded-full bg-danger px-2.5 py-1 text-[11px] font-semibold text-white transition hover:-translate-y-px hover:shadow-card">
                      <IconBell size={12} /> Ingatkan
                    </button>
                  ) : null}
                </span>
              ) : undefined
            }
            footer={missingPeople.length ? undefined : 'semua yang terjadwal sudah absen'}
          />
          <KpiTile
            tone="blue"
            icon={<IconLeave size={14} />}
            label="Cuti & izin"
            value={leave.length}
            unit="orang"
            chart={
              <span className="flex flex-wrap gap-1 text-[11px]">
                {(['CUTI', 'SAKIT', 'IZIN'] as const).map((k) => (
                  <span key={k} className="rounded-full bg-surface/70 px-2 py-0.5">
                    {k === 'CUTI' ? 'Cuti' : k === 'SAKIT' ? 'Sakit' : 'Izin'} <b className="tabular">{leave.filter((d) => d.status === k).length}</b>
                  </span>
                ))}
              </span>
            }
          />
        </div>
        <KpiTile
          tone="hr"
          icon={<IconTimer size={14} />}
          label="Lembur"
          value={overtime.length}
          unit="orang"
          chart={
            overtime.length ? (
              <span className="flex -space-x-1.5" aria-hidden>
                {overtime.slice(0, 6).map((d) => {
                  const e = emp.get(d.employeeId)!;
                  return (
                    <span key={d.employeeId} title={e.name} className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold text-[#0F141B] ring-2 ring-hr-soft" style={{ background: avatarColor(e.name) }}>
                      {initialsOf(e.name)}
                    </span>
                  );
                })}
              </span>
            ) : undefined
          }
          footer={overtime.length ? `total ${Math.round(overtime.reduce((a, d) => a + d.overtimeMinutes, 0) / 60)} jam di luar jadwal` : 'belum ada lembur hari ini'}
        />
      </div>

      {notice ? (
        <p role="status" className="flex items-center gap-2 rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
          <IconCheckCircle size={15} />
          {notice}
        </p>
      ) : null}

      <div className="grid items-start gap-3 2xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr]">
            <ArrivalChart bins={bins} came={came} isToday={isToday} now={now} card={card} />
            <section aria-label="Kehadiran per cabang" className={clsx(card, 'flex flex-col p-4')}>
              <p className="flex items-center gap-2">
                <span className="text-sm font-semibold">Kehadiran per cabang</span>
                <span className="ml-auto text-[11px] text-muted">klik untuk menyaring</span>
              </p>
              <p className="mt-0.5 text-[11.5px] text-muted">sudah masuk dari yang terjadwal hari ini</p>
              <div className="mt-2.5 flex flex-col gap-1">
                {perBranch.map((x) => {
                  const pct = x.sched ? Math.round(((x.ok + x.lt) / x.sched) * 100) : 0;
                  const on = branch === x.b.id;
                  return (
                    <button key={x.b.id} type="button" aria-pressed={on} onClick={() => (setBranch(on ? '' : x.b.id), setPage(1))} className={clsx('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-2.5 py-2 text-left text-xs transition', on ? 'bg-lime-tint ring-1 ring-accent-hover' : 'hover:bg-background')}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-background text-muted">
                          <IconBuilding size={13} />
                        </span>
                        <span className="truncate font-semibold">{x.b.name}</span>
                        <span className="font-mono text-[10.5px] text-muted">{x.b.code}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="tabular font-semibold">
                          {x.ok + x.lt}
                          <span className="font-normal text-muted">/{x.sched}</span>
                        </span>
                        {x.missing ? <span className="rounded-full bg-danger-soft px-1.5 text-[10.5px] font-semibold text-danger">{x.missing} belum</span> : <IconCheckCircle size={14} className="text-success" />}
                      </span>
                      <span className="col-span-2 flex items-center gap-2">
                        <span className="flex h-2 flex-1 gap-px overflow-hidden rounded-full bg-surface-2" title={`${x.ok} tepat · ${x.lt} telat · ${x.missing} belum`}>
                          <span
                            className="transition-[width] duration-700"
                            style={{
                              width: `${x.sched ? (x.ok / x.sched) * 100 : 0}%`,
                              background: '#7DB213',
                            }}
                          />
                          <span
                            className="transition-[width] duration-700"
                            style={{
                              width: `${x.sched ? (x.lt / x.sched) * 100 : 0}%`,
                              background: '#F2B93B',
                            }}
                          />
                          <span
                            className="transition-[width] duration-700"
                            style={{
                              width: `${x.sched ? (x.missing / x.sched) * 100 : 0}%`,
                              background: '#D93A3A',
                            }}
                          />
                        </span>
                        <span className="tabular w-9 text-right text-[11px] text-muted">{pct}%</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-auto flex flex-wrap gap-3 pt-2.5 text-[11px] text-muted">
                <Legend color="#7DB213">tepat waktu</Legend>
                <Legend color="#F2B93B">terlambat</Legend>
                <Legend color="#D93A3A">belum absen</Legend>
              </p>
            </section>
          </div>

          <section ref={board} aria-label="Papan kehadiran" className={clsx(card, 'flex min-w-0 scroll-mt-4 flex-col overflow-hidden')}>
            <div className="flex flex-wrap items-center gap-2 border-b border-surface-2 px-3 py-2.5">
              <TabStrip<Tab>
                label="Saring papan"
                className="min-w-0 flex-1"
                value={tab}
                onChange={(k) => (setTab(k), setPage(1))}
                tabs={TABS.map((t) => ({
                  key: t.key,
                  count: all.filter(t.test).length,
                  label: (
                    <>
                      {t.key !== 'semua' ? <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: t.tone }} /> : null}
                      {t.label}
                    </>
                  ),
                }))}
              />
              <SearchInput label="Cari karyawan" placeholder="Cari nama karyawan" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} className="h-10 w-64 max-w-full" />
            </div>
            <div className="scroll-fancy overflow-x-auto">
              <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11px] font-semibold tracking-wide text-muted">
                    <th className="border-b border-surface-2 bg-background/60 px-4 py-2.5">KARYAWAN</th>
                    <th className="border-b border-surface-2 bg-background/60 px-2 py-2.5">SHIFT</th>
                    <th className="border-b border-surface-2 bg-background/60 px-2 py-2.5">MASUK</th>
                    <th className="border-b border-surface-2 bg-background/60 px-2 py-2.5">PULANG</th>
                    <th className="w-[28%] border-b border-surface-2 bg-background/60 px-2 py-2">
                      <span className="mb-1 flex items-center gap-1.5">
                        LINI WAKTU HARI ITU
                        <TimelineHelp />
                      </span>
                      <span className="relative block h-3.5 font-mono text-[10px] font-medium">
                        {[6, 9, 12, 15, 18, 21].map((h) => (
                          <span key={h} className="absolute -translate-x-1/2" style={{ left: pos(h * 60) }}>
                            {String(h).padStart(2, '0')}
                          </span>
                        ))}
                      </span>
                    </th>
                    <th className="border-b border-surface-2 bg-background/60 px-2 py-2.5">CARA ABSEN · CEK</th>
                    <th className="border-b border-surface-2 bg-background/60 px-2 py-2.5">STATUS</th>
                    <th className="border-b border-surface-2 bg-background/60 px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((d) => {
                    const e = emp.get(d.employeeId)!;
                    return <BoardRow key={d.employeeId} d={d} e={e} shift={d.shiftId ? (shiftBy.get(d.shiftId) ?? null) : null} ev={firstIn(d.employeeId)} isToday={isToday} now={now} onAct={flash} />;
                  })}
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-muted">
                        {days.isLoading ? (
                          'Memuat…'
                        ) : (
                          <span className="flex flex-col items-center gap-2">
                            <IconCheckCircle size={22} className="text-success" />
                            Tidak ada karyawan di daftar ini.
                          </span>
                        )}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="grid items-center gap-2 border-t border-surface-2 px-4 py-2.5 text-xs text-muted md:grid-cols-[1fr_auto_1fr]">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <TimelineLegend isToday={isToday} />
              </span>
              <Pager page={Math.min(page, pages)} pages={pages} onPage={setPage} label="Halaman papan kehadiran" />
              <span className="tabular md:text-right">
                {rows.length} orang · {rows.length ? `${(Math.min(page, pages) - 1) * PAGE + 1}–${Math.min(rows.length, Math.min(page, pages) * PAGE)}` : '0'}
              </span>
            </div>
          </section>
        </div>

        <aside className="grid gap-3 md:grid-cols-3 md:items-start 2xl:flex 2xl:flex-col 2xl:items-stretch">
          <section aria-label="Absen langsung" className={clsx(card, 'flex flex-col p-4')}>
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
              {isToday ? 'Absen terbaru' : 'Absen masuk'}
              {isToday ? (
                <span className="flex items-center gap-1 rounded-full bg-success-soft px-2 text-[10.5px] font-semibold text-success">
                  <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
                  langsung
                </span>
              ) : null}
              <span className="ml-auto text-[11px] font-normal text-muted">HP &amp; mesin</span>
            </p>
            <ol className="relative flex flex-col">
              <span aria-hidden className="absolute top-3 bottom-3 left-[19px] w-px bg-surface-2" />
              {feed.map((ev) => {
                const e = emp.get(ev.employeeId)!;
                const bad = ev.faceScore !== null && ev.faceScore < 0.8;
                const out = !!ev.outsideReason;
                const day = all.find((d) => d.employeeId === ev.employeeId);
                const lateM = day?.lateMinutes ?? 0;
                const branchName = L?.branches.find((b) => b.id === e.branchId)?.name ?? '';
                const t = hm(ev.at.slice(11, 16));
                const ago = isToday && now !== null ? now - t : null;
                const tone = bad ? 'text-ai-ink' : out ? 'text-info' : lateM ? 'text-warning' : 'text-success';
                return (
                  <li key={ev.id} className={clsx('relative flex gap-2.5 rounded-xl p-2 transition hover:bg-background', bad && 'bg-ai-soft/60', out && 'bg-info-soft/50')} data-testid="feed-item">
                    <span aria-hidden className="relative z-[1] flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-xs font-semibold text-[#0F141B] ring-[3px] ring-surface" style={{ background: avatarColor(e.name) }}>
                      {initialsOf(e.name)}
                      <span className="absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-primary text-white ring-2 ring-surface">{ev.source === 'MESIN' ? <IconFingerprint size={10} /> : <IconPhone size={10} />}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-1.5">
                        <span className="truncate text-[13px] font-semibold">{e.name}</span>
                        <span className="shrink-0 font-mono text-[11px] text-muted" title={ev.at.slice(11, 16).replace(':', '.')}>
                          {ago !== null && ago >= 0 && ago < 60 ? (ago === 0 ? 'baru saja' : `${ago} mnt lalu`) : ev.at.slice(11, 16).replace(':', '.')}
                        </span>
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        Masuk {ev.at.slice(11, 16).replace(':', '.')} · {ev.source === 'MESIN' ? `mesin ${devices.data?.find((x) => x.id === ev.deviceId)?.code ?? ''}` : `HP · ${branchName}`}
                      </span>
                      <span className={clsx('mt-0.5 flex items-center gap-1 text-[11px] font-semibold', tone)}>
                        {bad ? <IconAlertCircle size={12} /> : out ? <IconMapPin size={12} /> : lateM ? <IconClock size={12} /> : <IconCheck size={12} />}
                        {bad ? `wajah cocok ${Math.round((ev.faceScore ?? 0) * 100)}% — perlu dicek` : out ? `di luar lokasi — ${ev.outsideReason}` : lateM ? `terlambat ${lateM} menit` : ev.source === 'HP' ? `dalam ${ev.distanceM ?? 0} m · wajah ${Math.round((ev.faceScore ?? 0) * 100)}%` : 'sidik jari cocok'}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
            {feed.length === 0 ? <p className="text-xs text-muted">Belum ada yang absen.</p> : null}
          </section>
          <section aria-label="Mesin absensi" className={clsx(card, 'flex flex-col gap-1 p-4')}>
            <p className="mb-1 flex items-center text-sm font-semibold">
              Mesin absensi
              <Link href="/hrd/pengaturan" className="group ml-auto flex items-center gap-0.5 rounded-full px-2 py-1 text-xs font-semibold transition hover:bg-background">
                Kelola <IconChevronRight size={13} className="transition group-hover:translate-x-0.5" />
              </Link>
            </p>
            {(devices.data ?? []).map((dv) => {
              const online = dv.status === 'ONLINE';
              const c = online ? '#1A8147' : dv.status === 'OFFLINE' ? '#D93A3A' : '#A35F00';
              const mins = dv.lastSeenAt && nowEpoch !== null ? Math.max(0, nowEpoch - Math.floor(Date.parse(dv.lastSeenAt) / 60_000)) : null;
              return (
                <div key={dv.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-background">
                  <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${c}1A`, color: c }}>
                    {dv.status === 'OFFLINE' ? <IconWifiOff size={15} /> : <IconFingerprint size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-xs font-semibold">{dv.code}</span>
                    <span className="block truncate text-[11px] text-muted">{dv.status === 'OFFLINE' ? `Terputus${mins !== null ? ` sejak ${Math.round(mins / 60)} jam lalu` : ''}` : dv.method === 'API' ? `Terhubung · kirim data ${mins ?? 0} mnt lalu` : 'Impor file · terakhir kemarin'}</span>
                  </span>
                  <span className={clsx('rounded-full px-2 text-[10.5px] font-semibold', online ? 'bg-success-soft text-success' : dv.status === 'OFFLINE' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning')}>{online ? 'online' : dv.status === 'OFFLINE' ? 'offline' : 'impor'}</span>
                </div>
              );
            })}
            {unmapped ? (
              <Link href="/hrd/pengaturan" className="group mt-1 flex items-center justify-between rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning transition hover:shadow-card">
                <span>{unmapped} ID mesin belum dipasangkan ke karyawan</span>
                <b className="inline-flex items-center">
                  Pasangkan <IconChevronRight size={13} className="transition group-hover:translate-x-0.5" />
                </b>
              </Link>
            ) : null}
          </section>
          <section aria-label="Menunggu persetujuan" className={clsx(card, 'flex flex-col gap-2 p-4')}>
            <p className="flex items-center text-sm font-semibold">
              Menunggu persetujuan
              <span className="ml-auto rounded-full bg-primary px-2 text-[11px] text-primary-foreground">{waiting.data?.length ?? 0}</span>
            </p>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {(
                [
                  ['KOREKSI', 'Koreksi absen', <IconPencil key="k" size={13} />],
                  ['CUTI', 'Cuti & izin', <IconLeave key="c" size={13} />],
                  ['LEMBUR', 'Lembur', <IconTimer key="l" size={13} />],
                  ['TUKAR', 'Tukar shift', <IconSwap key="t" size={13} />],
                ] as const
              ).map(([k, l, icon]) => {
                const n = (waiting.data ?? []).filter((r) => r.kind === k).length;
                return (
                  <Link key={k} href="/hrd/cuti" className="group flex items-center gap-2 rounded-xl bg-background px-2.5 py-2 transition hover:-translate-y-px hover:bg-surface hover:shadow-card">
                    <span aria-hidden className="text-muted transition group-hover:text-foreground">
                      {icon}
                    </span>
                    <span className="flex-1">{l}</span>
                    <b className={clsx('tabular', !n && 'font-normal text-muted')}>{n}</b>
                  </Link>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Legend({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: color }} />
      {children}
    </span>
  );
}

// ── Arrival flow: bars per 10 minutes, a cumulative line, shift-start markers and a hover readout ──
type Bin = { from: number; n: number; late: number };
function ArrivalChart({ bins, came, isToday, now, card }: { bins: Bin[]; came: { inAt: string | null }[]; isToday: boolean; now: number | null; card: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = bins.reduce((a, b) => a + b.n, 0);
  const max = Math.max(1, ...bins.map((b) => b.n));
  const top = Math.max(4, Math.ceil(max / 4) * 4);
  const cum = bins.map((_, i) => bins.slice(0, i + 1).reduce((a, b) => a + b.n, 0) / Math.max(1, total));
  const peak = bins.reduce((a, b) => (b.n > a.n ? b : a), bins[0]!);
  const times = came
    .filter((d) => d.inAt)
    .map((d) => hm(d.inAt!.slice(11, 16)))
    .sort((a, b) => a - b);
  const median = times.length ? times[Math.floor(times.length / 2)]! : null;
  const X = (m: number) => ((m - 360) / 200) * 100;
  const h = hover !== null ? bins[hover] : null;
  return (
    <section aria-label="Arus kedatangan" className={clsx(card, 'flex min-w-0 flex-col p-4')}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="mr-auto">
          <p className="text-sm font-semibold">Arus kedatangan</p>
          <p className="text-[11.5px] text-muted">jumlah absen masuk tiap 10 menit, 06.00–09.20</p>
        </div>
        <dl className="flex gap-1.5 text-[11px]">
          {(
            [
              ['Puncak', total ? fmtHm(peak.from) : '—', `${peak.n} orang`],
              ['Median masuk', median !== null ? fmtHm(median) : '—', `${times.length} orang`],
            ] as const
          ).map(([k, v, sub]) => (
            <div key={k} className="rounded-xl bg-background px-2.5 py-1.5">
              <dt className="text-muted">{k}</dt>
              <dd className="font-mono text-[13px] font-semibold">
                {v} <span className="font-sans text-[10.5px] font-normal text-muted">{sub}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="mt-3 grid grid-cols-[22px_1fr_30px] gap-x-1.5">
        <span className="relative font-mono text-[9.5px] text-muted" aria-hidden>
          {[1, 0.5, 0].map((f) => (
            <span key={f} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - f) * 100}%` }}>
              {Math.round(top * f)}
            </span>
          ))}
        </span>
        <div
          className="relative h-[200px] cursor-crosshair"
          role="img"
          aria-label={`Jumlah absen masuk per 10 menit. Puncak ${fmtHm(peak.from)} dengan ${peak.n} orang.`}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover(Math.min(bins.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * bins.length))));
          }}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.5, 1].map((f) => (
            <span key={f} aria-hidden className={clsx('absolute inset-x-0 border-t', f === 0 ? 'border-border' : 'border-dashed border-surface-2')} style={{ top: `${(1 - f) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end gap-[3px]">
            {bins.map((b, i) => {
              const future = isToday && now !== null && b.from > now;
              return (
                <span key={b.from} className={clsx('relative flex h-full flex-1 flex-col justify-end transition-opacity duration-150', hover !== null && hover !== i && 'opacity-40')}>
                  {hover === i ? <span aria-hidden className="absolute inset-x-[-1px] inset-y-0 rounded-md bg-primary/[0.04]" /> : null}
                  <span
                    className="relative flex flex-col-reverse overflow-hidden rounded-t-[5px] transition-[height] duration-500"
                    style={{
                      height: `${b.n ? Math.max(4, (b.n / top) * 100) : 1.5}%`,
                      opacity: future ? 0.35 : 1,
                    }}
                  >
                    <span
                      style={{
                        height: `${b.n ? ((b.n - b.late) / b.n) * 100 : 100}%`,
                        background: b.n ? 'linear-gradient(180deg,#9CCB24,#7DB213)' : 'var(--color-surface-2)',
                      }}
                    />
                    <span
                      style={{
                        height: `${b.n ? (b.late / b.n) * 100 : 0}%`,
                        background: 'linear-gradient(180deg,#F6C863,#F2B93B)',
                      }}
                    />
                  </span>
                </span>
              );
            })}
          </div>
          <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <polyline points={cum.map((c, i) => `${((i + 0.5) / bins.length) * 100},${100 - c * 100}`).join(' ')} fill="none" stroke="var(--color-ai)" strokeWidth={1.8} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {[
            [420, 'shift pagi 07.00'],
            [480, 'kantor 08.00'],
          ].map(([m, l]) => (
            <span key={m} aria-hidden className="absolute -top-1 bottom-0 border-l-[1.5px] border-dashed border-primary/30" style={{ left: `${X(m as number)}%` }}>
              <span className="absolute -top-2 left-0 -translate-x-1/2 rounded-full bg-primary px-1.5 text-[9.5px] leading-4 font-semibold whitespace-nowrap text-primary-foreground">{l}</span>
            </span>
          ))}
          {isToday && now !== null && now >= 360 && now <= 560 ? (
            <span aria-hidden className="absolute top-0 bottom-0 border-l-2 border-danger" style={{ left: `${X(now)}%` }}>
              <span className="absolute -bottom-1 left-0 h-2 w-2 -translate-x-[5px] rounded-full bg-danger" />
            </span>
          ) : null}
          {h && hover !== null ? (
            <div
              aria-hidden
              className="pointer-events-none absolute z-20 w-max rounded-xl bg-primary px-3 py-2 text-[11.5px] text-primary-foreground shadow-pop"
              style={{
                left: `${Math.min(84, Math.max(16, ((hover + 0.5) / bins.length) * 100))}%`,
                bottom: `${Math.min(70, (h.n / top) * 100) + 8}%`,
                transform: 'translateX(-50%)',
              }}
            >
              <p className="font-mono font-semibold">
                {fmtHm(h.from)}–{fmtHm(h.from + 10)}
              </p>
              <p className="mt-1 flex items-center gap-1.5">
                <Legend color="#A3D30F">
                  tepat <b>{h.n - h.late}</b>
                </Legend>
                <Legend color="#F2B93B">
                  telat <b>{h.late}</b>
                </Legend>
              </p>
              <p className="mt-0.5 text-white/70">sudah masuk {Math.round(cum[hover]! * 100)}% dari hari ini</p>
            </div>
          ) : null}
        </div>
        <span className="relative font-mono text-[9.5px] text-ai-ink" aria-hidden>
          {[1, 0.5, 0].map((f) => (
            <span key={f} className="absolute left-0 -translate-y-1/2" style={{ top: `${(1 - f) * 100}%` }}>
              {Math.round(f * 100)}%
            </span>
          ))}
        </span>
        <span />
        <div className="relative mt-1.5 h-3.5 font-mono text-[10px] text-muted" aria-hidden>
          {[360, 390, 420, 450, 480, 510, 540].map((m) => (
            <span key={m} className={clsx('absolute', m === 360 ? '' : '-translate-x-1/2')} style={{ left: `${X(m)}%` }}>
              {fmtHm(m)}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-2.5 flex flex-wrap gap-3 text-[11px] text-muted">
        <Legend color="#7DB213">tepat waktu</Legend>
        <Legend color="#F2B93B">terlambat</Legend>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-4 rounded bg-ai" />
          kumulatif (sumbu kanan)
        </span>
        {isToday ? (
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-0.5 bg-danger" />
            sekarang
          </span>
        ) : null}
      </p>
    </section>
  );
}

function BoardRow({
  d,
  e,
  shift,
  ev,
  isToday,
  now,
  onAct,
}: {
  d: { status: HrDayStatus; lateMinutes: number; inAt: string | null; outAt: string | null };
  e: EmployeeRow;
  shift: {
    name: string;
    start: string;
    end: string;
    breakMinutes: number;
    code: string;
    color?: string;
  } | null;
  ev?: AttendanceEventDto;
  isToday: boolean;
  now: number | null;
  onAct: (m: string) => void;
}) {
  const w = shift ? shiftWindow(shift) : null;
  const inM = d.inAt ? hm(d.inAt.slice(11, 16)) : null;
  const outM = d.outAt ? hm(d.outAt.slice(11, 16)) + (d.outAt.slice(0, 10) > d.inAt!.slice(0, 10) ? 1440 : 0) : null;
  const end = outM ?? (isToday && now !== null ? now : (w?.end ?? null));
  const face = !!ev && ev.faceScore !== null && ev.faceScore < 0.8;
  const out = !!ev?.outsideReason;
  const absent = d.status === 'BELUM_ABSEN' || d.status === 'ALPA';
  const leave = ['CUTI', 'SAKIT', 'IZIN'].includes(d.status);
  const act = face ? 'Periksa' : absent ? (isToday ? 'Ingatkan' : 'Tinjau') : d.lateMinutes ? 'Tegur' : d.status === 'LUPA_PULANG' ? 'Isi jam' : null;
  const actIcon = face ? <IconEye size={12} /> : absent ? <IconBell size={12} /> : d.lateMinutes ? <IconAlertCircle size={12} /> : <IconPencil size={12} />;
  const worked = inM !== null && end !== null ? Math.max(0, end - inM) : null;
  const td = 'border-b border-surface-2 transition-colors group-hover:bg-background/70';
  return (
    <tr className={clsx('group', face && 'bg-ai-soft/40 shadow-[inset_3px_0_0_var(--color-ai)]', absent && 'bg-danger-soft/40 shadow-[inset_3px_0_0_var(--color-danger)]')} data-testid="board-row">
      <td className={clsx(td, 'px-4 py-2')}>
        <span className="flex items-center gap-2.5">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(e.name) }}>
            {initialsOf(e.name)}
          </span>
          <span className="min-w-0">
            <span className="block max-w-[170px] truncate font-semibold">{e.name}</span>
            <span className="block text-[11px] whitespace-nowrap text-muted">
              {e.positionName} · {e.branchCode}
            </span>
          </span>
        </span>
      </td>
      <td className={clsx(td, 'px-2 py-2 text-xs')}>
        <span className="flex items-center gap-1.5 font-medium">
          {shift?.color ? <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: shift.color }} /> : null}
          {shift?.name ?? 'Libur'}
        </span>
        {shift ? (
          <span className="block font-mono text-[11px] text-muted">
            {shift.start.replace(':', '.')}–{shift.end.replace(':', '.')}
          </span>
        ) : null}
      </td>
      <td className={clsx(td, 'px-2 py-2 font-mono text-xs')}>
        <span className={clsx(d.lateMinutes ? 'font-semibold text-warning' : inM === null ? 'text-muted' : 'font-semibold')}>{inM !== null ? fmtHm(inM) : '—'}</span>
        {d.lateMinutes ? <span className="block font-sans text-[10.5px] font-semibold text-warning">+{d.lateMinutes} mnt</span> : null}
      </td>
      <td className={clsx(td, 'px-2 py-2 font-mono text-xs text-muted')}>
        {outM !== null ? fmtHm(outM) : '—'}
        {worked !== null && outM !== null ? (
          <span className="block font-sans text-[10.5px]">
            {Math.floor(worked / 60)} j {worked % 60} m
          </span>
        ) : null}
      </td>
      <td className={clsx(td, 'px-2 py-2')}>
        <span className="relative block h-[24px]" title={inM !== null ? `Masuk ${fmtHm(inM)}${outM !== null ? ` · pulang ${fmtHm(outM)}` : ''}${shift ? ` · jadwal ${shift.start.replace(':', '.')}–${shift.end.replace(':', '.')}` : ''}` : shift ? `Jadwal ${shift.start.replace(':', '.')}–${shift.end.replace(':', '.')}` : undefined}>
          {[9, 12, 15, 18, 21].map((hh) => (
            <span key={hh} aria-hidden className="absolute inset-y-0 border-l border-dashed border-surface-2" style={{ left: pos(hh * 60) }} />
          ))}
          <span className="absolute inset-x-0 top-[11px] h-0.5 rounded bg-surface-2" />
          {w ? (
            <span
              className="absolute top-[4px] h-4 rounded-md box-border"
              style={{
                left: pos(w.start),
                width: width(w.start, w.end),
                ...(leave
                  ? {
                      background: 'repeating-linear-gradient(135deg,#2F6FE433 0 4px,#2F6FE411 4px 8px)',
                    }
                  : absent
                    ? { border: '1.5px dashed #D93A3A', background: '#D93A3A12' }
                    : { background: 'var(--color-surface-2)' }),
              }}
            />
          ) : null}
          {w && inM !== null && d.lateMinutes ? (
            <span
              className="absolute top-[4px] h-4 rounded-l-md"
              style={{
                left: pos(w.start),
                width: width(w.start, inM),
                background: 'repeating-linear-gradient(135deg,#F2B93B66 0 3px,#F2B93B22 3px 6px)',
              }}
            />
          ) : null}
          {inM !== null && end !== null ? (
            <span
              className="absolute top-[8px] h-2 rounded-full transition-all group-hover:top-[7px] group-hover:h-2.5"
              style={{
                left: pos(inM),
                width: width(inM, end),
                background: outM === null ? 'repeating-linear-gradient(90deg,#7DB213 0 6px,#7DB21366 6px 9px)' : '#7DB213',
              }}
            />
          ) : null}
          {w && outM !== null && outM > w.end + 15 ? <span className="absolute top-[8px] h-2 rounded-r-full" style={{ left: pos(w.end), width: width(w.end, outM), background: '#8B5CF6' }} /> : null}
          {inM !== null ? (
            <span
              className="absolute top-[6px] box-border h-3 w-3 rounded-full border-[2.5px] bg-surface"
              style={{
                left: `calc(${pos(inM)} - 6px)`,
                borderColor: d.lateMinutes ? '#E0A21F' : '#7DB213',
              }}
            />
          ) : null}
          {outM !== null ? <span className="absolute top-[6px] box-border h-3 w-3 rounded-full border-[2.5px] border-[#7DB213] bg-[#7DB213]" style={{ left: `calc(${pos(outM)} - 6px)` }} /> : inM !== null && isToday && now !== null ? <span className="absolute top-[7px] h-2.5 w-2.5 animate-pulse rounded-full bg-[#7DB213]" style={{ left: `calc(${pos(now)} - 5px)` }} /> : null}
          {isToday && now !== null ? <span className="absolute top-0 bottom-0 border-l-[1.5px] border-danger/60" style={{ left: pos(now) }} /> : null}
        </span>
      </td>
      <td className={clsx(td, 'px-2 py-2 text-[11px]')}>
        {ev ? (
          <>
            <span className="flex items-center gap-1 text-xs font-medium">
              {ev.source === 'MESIN' ? <IconFingerprint size={12} className="text-muted" /> : ev.source === 'KOREKSI' ? <IconPencil size={12} className="text-muted" /> : <IconPhone size={12} className="text-muted" />}
              {ev.source === 'MESIN' ? 'Mesin' : ev.source === 'KOREKSI' ? 'Koreksi HR' : 'HP'}
            </span>
            <span className={clsx('block max-w-[190px] truncate', face ? 'font-semibold text-ai-ink' : out ? 'text-info' : 'text-success')}>{face ? `wajah cocok ${Math.round(ev.faceScore! * 100)}% — cek foto` : out ? `di luar lokasi · ${ev.outsideReason}` : ev.source === 'HP' ? `dalam ${ev.distanceM} m · wajah ${Math.round((ev.faceScore ?? 0) * 100)}%` : ev.source === 'MESIN' ? 'sidik jari cocok' : ''}</span>
          </>
        ) : (
          <span className="text-muted">{leave ? 'cuti disetujui' : shift ? (absent ? 'belum ada catatan absen' : `shift mulai ${shift.start.replace(':', '.')}`) : '—'}</span>
        )}
      </td>
      <td className={clsx(td, 'px-2 py-2')}>{face ? <span className="rounded-full bg-ai-soft px-2 py-1 text-[11px] font-semibold text-ai-ink">Perlu dicek</span> : <DayStatusPill status={d.status === 'BERLANGSUNG' && d.lateMinutes ? 'TERLAMBAT' : d.status} lateMinutes={d.lateMinutes} />}</td>
      <td className={clsx(td, 'px-4 py-2 text-right')}>
        {act ? (
          <button type="button" onClick={() => onAct(act === 'Ingatkan' ? `Pengingat terkirim ke ${e.name}.` : act === 'Periksa' ? `Foto absen ${e.name} dibuka untuk dicek — fitur penuh di backend.` : act === 'Isi jam' ? 'Isi jam pulang dari halaman Rekap.' : `Catatan teguran untuk ${e.name} — tersambung di HRD-3.`)} className={clsx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition hover:-translate-y-px hover:shadow-card', face ? 'bg-ai text-white' : absent ? 'bg-danger text-white' : 'bg-background group-hover:bg-surface')}>
            {actIcon}
            {act}
          </button>
        ) : null}
      </td>
    </tr>
  );
}

const TL_KEYS: [ReactNode, string][] = [
  [<span key="s" className="inline-block h-3 w-5 rounded-[4px] bg-surface-2 ring-1 ring-border" />, 'jadwal shift'],
  [<span key="l" className="inline-block h-3 w-5 rounded-[4px]" style={{ background: 'repeating-linear-gradient(135deg,#F2B93B88 0 3px,#F2B93B22 3px 6px)' }} />, 'terlambat'],
  [<span key="w" className="inline-block h-2 w-5 rounded-full bg-[#7DB213]" />, 'jam kerja'],
  [<span key="o" className="inline-block h-2 w-5 rounded-full" style={{ background: 'repeating-linear-gradient(90deg,#7DB213 0 6px,#7DB21366 6px 9px)' }} />, 'masih bekerja'],
  [<span key="v" className="inline-block h-2 w-5 rounded-full bg-[#8B5CF6]" />, 'lembur'],
];

function TimelineLegend({ isToday }: { isToday: boolean }) {
  return (
    <>
      {TL_KEYS.map(([mark, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span aria-hidden className="flex">
            {mark}
          </span>
          {label}
        </span>
      ))}
      {isToday ? (
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-3 w-0.5 bg-danger" />
          sekarang
        </span>
      ) : null}
    </>
  );
}

/** "How to read" popover for the timeline column. */
function TimelineHelp() {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative normal-case" onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-expanded={open} aria-label="Cara membaca lini waktu" onClick={() => setOpen((o) => !o)} onMouseEnter={() => setOpen(true)} className="flex h-5 w-5 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground hover:shadow-card">
        <IconInfo size={13} />
      </button>
      {open ? (
        <span role="note" className="absolute top-full left-1/2 z-30 mt-1.5 block w-[300px] -translate-x-1/2 rounded-2xl bg-surface p-3.5 text-left text-[12px] font-normal tracking-normal text-foreground shadow-pop ring-1 ring-border">
          <span className="block text-[13px] font-semibold">Cara membaca lini waktu</span>
          <span className="mt-1 block text-muted">Satu baris = satu hari kerja karyawan, dari pukul 05.00 sampai 23.00.</span>
          <span className="mt-2.5 flex flex-col gap-1.5">
            {TL_KEYS.map(([mark, label]) => (
              <span key={label} className="grid grid-cols-[28px_1fr] items-center gap-2">
                <span aria-hidden className="flex">
                  {mark}
                </span>
                <span>
                  <b className="font-semibold">{label}</b>
                  <span className="text-muted"> — {label === 'jadwal shift' ? 'jam kerja menurut jadwal' : label === 'terlambat' ? 'dari jam mulai shift sampai absen masuk' : label === 'jam kerja' ? 'dari absen masuk sampai absen pulang' : label === 'masih bekerja' ? 'sudah masuk, belum absen pulang' : 'pulang lebih dari 15 menit setelah shift selesai'}</span>
                </span>
              </span>
            ))}
          </span>
          <span className="mt-2.5 block rounded-lg bg-background px-2.5 py-1.5 text-muted">Lingkaran kosong = jam masuk, lingkaran penuh = jam pulang. Arahkan kursor ke baris untuk melihat jamnya.</span>
        </span>
      ) : null}
    </span>
  );
}
