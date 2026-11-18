'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { addDays, fmtHm, hm, shiftWindow, weekday, type AttendanceEventDto, type HrDayStatus } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { SearchInput } from '@/components/kit';
import { useAttendanceDays, useAttendanceEvents, useDevices, useEmployees, useHrLookups, useHrRequests, useMachinePins, type EmployeeRow } from '../data';
import { minuteOfDay, useNowMinute } from '../clock';
import { avatarColor, dayName, fmtDate, initialsOf } from '../format';
import { DayStatusPill, KpiTile, PreviewBanner, StackBar } from '../ui';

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
    return { face: !!ev && ev.faceScore !== null && ev.faceScore < 0.8, outside: !!ev?.outsideReason || (!!ev && (ev.distanceM ?? 0) > 150) };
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

  const TABS: { key: Tab; label: string; test: (d: (typeof all)[number]) => boolean; tone: string }[] = [
    { key: 'semua', label: 'Semua', test: () => true, tone: '#5B6270' },
    { key: 'dicek', label: 'Perlu dicek', test: (d) => flags(d.employeeId).face, tone: '#4338CA' },
    { key: 'telat', label: 'Terlambat', test: (d) => d.lateMinutes > 0, tone: '#A35F00' },
    { key: 'belum', label: isToday ? 'Belum absen' : 'Alpa', test: (d) => ['BELUM_ABSEN', 'ALPA'].includes(d.status), tone: '#D93A3A' },
    { key: 'luar', label: 'Di luar lokasi', test: (d) => flags(d.employeeId).outside, tone: '#2F6FE4' },
    { key: 'lupa', label: 'Lupa absen pulang', test: (d) => d.status === 'LUPA_PULANG', tone: '#A35F00' },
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
  const maxBin = Math.max(1, ...bins.map((b) => b.n));
  const perBranch = (L?.branches ?? []).map((b) => {
    const ds = (days.data ?? []).filter((d) => emp.get(d.employeeId)?.branchId === b.id);
    const sched = ds.filter((d) => [...CAME, 'BELUM_ABSEN', 'ALPA'].includes(d.status)).length;
    const ok = ds.filter((d) => CAME.includes(d.status) && !d.lateMinutes).length;
    const lt = ds.filter((d) => CAME.includes(d.status) && d.lateMinutes).length;
    return { b, sched, ok, lt, missing: ds.filter((d) => ['BELUM_ABSEN', 'ALPA'].includes(d.status)).length };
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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Kehadiran</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Kehadiran</h1>
        </div>
        <PreviewBanner />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-9 items-center gap-1 rounded-full bg-surface px-1">
          <button type="button" aria-label="Hari sebelumnya" onClick={() => (setOffset((o) => o - 1), setPage(1))} className="h-7 w-7 rounded-full text-muted hover:bg-surface-2">
            ‹
          </button>
          <span className="px-1 text-[13px] font-semibold" data-testid="board-date">
            {date ? `${dayName(weekday(date))}, ${fmtDate(date)}` : '—'}
          </span>
          <button type="button" aria-label="Hari berikutnya" disabled={offset >= 0} onClick={() => (setOffset((o) => o + 1), setPage(1))} className="h-7 w-7 rounded-full text-muted hover:bg-surface-2 disabled:opacity-30">
            ›
          </button>
        </span>
        {isToday ? (
          <span className="flex h-9 items-center gap-2 rounded-full bg-success-soft px-3 text-xs font-semibold text-success">
            <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-success" />
            Langsung · {nowLabel}
          </span>
        ) : (
          <button type="button" onClick={() => setOffset(0)} className="h-9 rounded-full bg-surface px-3 text-xs font-semibold">
            Kembali ke hari ini
          </button>
        )}
        <Dropdown variant="filter" prefix="Cabang" label="Filter cabang" value={branch} onChange={(v) => (setBranch(v), setPage(1))} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(L?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))]} />
        <span className="flex-1" />
        <Button variant="secondary" size="sm" onClick={() => flash('Ekspor ke Excel tersambung saat backend siap.')}>
          Ekspor
        </Button>
        <Link href="/hrd/rekap" className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground">
          Rekap & tutup periode
        </Link>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[1.7fr_1fr_1fr_1.05fr_1fr_1fr]">
        <KpiTile
          tone="ink"
          label="Status hari ini"
          value={came.length}
          unit="sudah masuk"
          testId="kpi-status"
          aside={<span>{all.length} karyawan</span>}
          chart={
            <div>
              <StackBar parts={[{ label: 'tepat', value: came.length - late.length, color: '#A3D30F' }, { label: 'telat', value: late.length, color: '#F2B93B' }, { label: 'belum', value: missing, color: '#D93A3A' }, { label: 'cuti', value: leave.length, color: '#2F6FE4' }, { label: 'libur / nanti', value: offShift, color: '#5B6270' }]} />
              <div className="mt-1.5 flex flex-wrap gap-x-2.5 text-[10.5px] text-white/70">
                <span>
                  <b className="text-[#C6EA1E]">{came.length - late.length}</b> tepat
                </span>
                <span>
                  <b className="text-[#F2B93B]">{late.length}</b> telat
                </span>
                <span>
                  <b className="text-[#FF7A7A]">{missing}</b> {isToday ? 'belum' : 'alpa'}
                </span>
                <span>
                  <b className="text-[#8DB1F5]">{leave.length}</b> cuti
                </span>
                <span>
                  <b className="text-white">{offShift}</b> libur / shift nanti
                </span>
              </div>
            </div>
          }
        />
        <KpiTile tone="green" label="Tepat waktu" value={came.length ? `${((1 - late.length / came.length) * 100).toFixed(1).replace('.', ',')}%` : '—'} footer="dari yang sudah masuk" />
        <KpiTile tone="amber" label="Terlambat" value={late.length} aside={late.length ? <span className="font-semibold text-warning">⌀ {Math.round(late.reduce((a, d) => a + d.lateMinutes, 0) / late.length)} mnt</span> : null} footer={[...lateByDept].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(' · ') || 'tidak ada'} />
        <KpiTile
          tone="red"
          label={isToday ? 'Belum absen' : 'Alpa'}
          value={missing}
          footer={
            isToday && missing ? (
              <button type="button" onClick={() => flash(`Pengingat terkirim ke ${missing} orang lewat notifikasi HP.`)} className="mt-0.5 rounded-full bg-danger px-3 py-1 text-[11px] font-semibold text-white">
                Ingatkan lewat notifikasi
              </button>
            ) : (
              'shift sudah lewat ≥ 15 menit'
            )
          }
        />
        <KpiTile tone="blue" label="Cuti & izin" value={leave.length} footer={`${leave.filter((d) => d.status === 'CUTI').length} cuti · ${leave.filter((d) => d.status === 'SAKIT').length} sakit · ${leave.filter((d) => d.status === 'IZIN').length} izin`} />
        <KpiTile tone="hr" label="Lembur" value={overtime.length} unit="org" footer={overtime.length ? `${Math.round(overtime.reduce((a, d) => a + d.overtimeMinutes, 0) / 60)} jam lewat jadwal` : 'belum ada'} />
      </div>

      {notice ? (
        <p role="status" className="rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
          {notice}
        </p>
      ) : null}

      <div className="grid gap-3 2xl:grid-cols-[1fr_318px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid gap-3 lg:grid-cols-[1.45fr_1fr]">
            <section aria-label="Arus kedatangan" className="flex min-w-0 flex-col rounded-tile bg-surface p-3.5">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="text-[13px] font-semibold">Arus kedatangan</span>
                <span className="text-muted">absen masuk per 10 menit</span>
              </div>
              <div className="relative mt-3 flex h-24 items-end gap-[3px] border-b border-border" role="img" aria-label="Jumlah absen masuk per 10 menit">
                {bins.map((b) => (
                  <span key={b.from} title={`${fmtHm(b.from)} · ${b.n} orang`} className="flex flex-1 flex-col-reverse overflow-hidden rounded-t-[3px]" style={{ height: `${Math.max(3, (b.n / maxBin) * 100)}%`, opacity: isToday && now !== null && b.from > now ? 0.3 : 1 }}>
                    <span style={{ height: `${b.n ? ((b.n - b.late) / b.n) * 100 : 100}%`, background: b.n ? '#7DB213' : 'var(--color-surface-2)' }} />
                    <span style={{ height: `${b.n ? (b.late / b.n) * 100 : 0}%`, background: '#F2B93B' }} />
                  </span>
                ))}
                {[420, 480].map((m) => (
                  <span key={m} className="absolute top-0 bottom-0 border-l-[1.5px] border-dashed border-primary/40" style={{ left: `${((m - 360) / 200) * 100}%` }}>
                    <span className="absolute top-[-2px] left-1 text-[10px] whitespace-nowrap text-muted">{m === 420 ? 'shift pagi 07.00' : 'kantor 08.00'}</span>
                  </span>
                ))}
                {isToday && now !== null && now >= 360 && now <= 560 ? <span className="absolute top-0 bottom-0 border-l-2 border-danger" style={{ left: `${((now - 360) / 200) * 100}%` }} /> : null}
              </div>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-muted">
                {['06.00', '06.40', '07.20', '08.00', '08.40', '09.20'].map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            </section>
            <section aria-label="Per cabang" className="flex flex-col gap-2 rounded-tile bg-surface p-3.5">
              <p className="flex text-xs">
                <span className="text-[13px] font-semibold">Per cabang</span>
                <span className="ml-auto text-muted">masuk / terjadwal</span>
              </p>
              {perBranch.map((x) => (
                <div key={x.b.id} className="flex items-center gap-2 text-xs">
                  <span className="w-14 font-mono text-[11px]">{x.b.code}</span>
                  <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <span style={{ width: `${x.sched ? (x.ok / x.sched) * 100 : 0}%`, background: '#7DB213' }} />
                    <span style={{ width: `${x.sched ? (x.lt / x.sched) * 100 : 0}%`, background: '#F2B93B' }} />
                  </span>
                  <span className="tabular w-11 text-right font-semibold">
                    {x.ok + x.lt}/{x.sched}
                  </span>
                  <span className={clsx('w-16 text-right text-[11px] font-semibold', x.missing ? 'text-danger' : 'text-success')}>{x.missing ? `${x.missing} belum` : '✓'}</span>
                </div>
              ))}
            </section>
          </div>

          <section aria-label="Papan kehadiran" className="flex min-w-0 flex-col overflow-hidden rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]">
            <div className="flex flex-wrap items-center gap-0.5 border-b border-surface-2 px-2.5 pt-1.5">
              <div role="tablist" aria-label="Saring papan" className="flex flex-wrap">
                {TABS.map((t) => {
                  const n = all.filter(t.test).length;
                  return (
                    <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => (setTab(t.key), setPage(1))} className={clsx('flex items-center gap-1 border-b-2 px-2.5 py-2 text-xs', tab === t.key ? 'border-primary font-semibold' : 'border-transparent')}>
                      {t.label}
                      <span className="rounded-full px-1.5 text-[11px] font-semibold" style={tab === t.key ? { color: 'var(--color-muted)' } : { color: 'var(--color-foreground)', background: `${t.tone}26`, boxShadow: `inset 0 -2px 0 ${t.tone}` }}>
                        {n}
                      </span>
                    </button>
                  );
                })}
              </div>
              <SearchInput label="Cari karyawan" placeholder="Cari karyawan" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} className="mb-1.5 ml-auto h-8 w-48 bg-background" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr className="bg-surface-2 text-left text-[11px] font-semibold text-muted">
                    <th className="px-3.5 py-2">KARYAWAN</th>
                    <th className="px-2 py-2">SHIFT</th>
                    <th className="px-2 py-2">MASUK</th>
                    <th className="px-2 py-2">PULANG</th>
                    <th className="w-[26%] px-2 py-2">
                      <span className="relative block h-3.5 font-mono text-[10px] font-medium">
                        {[6, 9, 12, 15, 18, 21].map((h) => (
                          <span key={h} className="absolute" style={{ left: pos(h * 60) }}>
                            {String(h).padStart(2, '0')}
                          </span>
                        ))}
                      </span>
                    </th>
                    <th className="px-2 py-2">SUMBER · VERIFIKASI</th>
                    <th className="px-2 py-2">STATUS</th>
                    <th className="px-3.5 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((d) => {
                    const e = emp.get(d.employeeId)!;
                    return <BoardRow key={d.employeeId} d={d} e={e} shift={d.shiftId ? (shiftBy.get(d.shiftId) ?? null) : null} ev={firstIn(d.employeeId)} isToday={isToday} now={now} onAct={flash} />;
                  })}
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-muted">
                        {days.isLoading ? 'Memuat…' : 'Tidak ada yang cocok.'}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-2 border-t border-surface-2 px-3.5 py-2 text-xs text-muted">
              <span className="flex flex-wrap items-center gap-2.5">
                <span>
                  <span aria-hidden className="mr-1 inline-block h-1.5 w-3.5 rounded-sm border border-dashed border-neutral-dot" />
                  jadwal
                </span>
                <span>
                  <span aria-hidden className="mr-1 inline-block h-1.5 w-3.5 rounded-sm bg-accent-hover" />
                  bekerja
                </span>
                {isToday ? (
                  <span>
                    <span aria-hidden className="mr-1 inline-block h-2.5 w-0.5 bg-danger align-middle" />
                    sekarang
                  </span>
                ) : null}
              </span>
              <span className="ml-auto">
                {rows.length} orang · halaman {Math.min(page, pages)}/{pages}
              </span>
              <button type="button" aria-label="Halaman sebelumnya" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-full bg-background px-2.5 py-1 disabled:opacity-40">
                ‹
              </button>
              <button type="button" aria-label="Halaman berikutnya" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-full bg-background px-2.5 py-1 disabled:opacity-40">
                ›
              </button>
            </div>
          </section>
        </div>

        <aside className="grid gap-3 md:grid-cols-3 2xl:flex 2xl:flex-col">
          <section aria-label="Absen langsung" className="flex flex-col gap-1.5 rounded-tile bg-surface p-3.5">
            <p className="flex items-center gap-2 text-sm font-semibold">
              {isToday ? 'Absen langsung' : 'Absen masuk'}
              {isToday ? <span aria-hidden className="h-[7px] w-[7px] animate-pulse rounded-full bg-success" /> : null}
              <span className="ml-auto text-xs font-normal text-muted">HP &amp; mesin</span>
            </p>
            {feed.map((ev) => {
              const e = emp.get(ev.employeeId)!;
              const bad = ev.faceScore !== null && ev.faceScore < 0.8;
              const out = !!ev.outsideReason;
              const day = all.find((d) => d.employeeId === ev.employeeId);
              const lateM = day?.lateMinutes ?? 0;
              const branchName = L?.branches.find((b) => b.id === e.branchId)?.name ?? '';
              return (
                <div key={ev.id} className={clsx('flex gap-2.5 rounded-xl p-2', bad && 'bg-ai-soft', out && 'bg-info-soft/60')} data-testid="feed-item">
                  <span aria-hidden className="relative flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[10px] text-xs font-semibold" style={{ background: avatarColor(e.name) }}>
                    {initialsOf(e.name)}
                    <span className="absolute -right-1 -bottom-1 rounded-full border-[1.5px] border-surface bg-primary px-1 text-[8px] font-bold text-white">{ev.source === 'MESIN' ? 'M' : 'HP'}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex justify-between gap-1.5">
                      <span className="truncate font-semibold">{e.name}</span>
                      <span className="font-mono text-[11px] text-muted">{ev.at.slice(11, 16).replace(':', '.')}</span>
                    </span>
                    <span className="block text-[11px] text-muted">
                      Masuk · {ev.source === 'MESIN' ? `Mesin ${devices.data?.find((x) => x.id === ev.deviceId)?.code ?? ''}` : `HP · ${branchName}`}
                    </span>
                    <span className={clsx('block text-[11px] font-semibold', bad ? 'text-ai-ink' : out ? 'text-info' : lateM ? 'text-warning' : 'text-success')}>
                      {bad ? `⚠ wajah ${Math.round((ev.faceScore ?? 0) * 100)}% — tidak cocok` : out ? `ℹ di luar lokasi — ${ev.outsideReason}` : lateM ? `⚑ telat ${lateM} menit` : ev.source === 'HP' ? `✓ radius ${ev.distanceM ?? 0} m · wajah ${Math.round((ev.faceScore ?? 0) * 100)}%` : '✓ sidik jari'}
                    </span>
                  </span>
                </div>
              );
            })}
            {feed.length === 0 ? <p className="text-xs text-muted">Belum ada yang absen.</p> : null}
          </section>
          <section aria-label="Mesin absensi" className="flex flex-col gap-2 rounded-tile bg-surface p-3.5">
            <p className="flex text-sm font-semibold">
              Mesin absensi
              <Link href="/hrd/pengaturan" className="ml-auto text-xs font-semibold">
                Kelola ›
              </Link>
            </p>
            {(devices.data ?? []).map((dv) => {
              const c = dv.status === 'ONLINE' ? '#1A8147' : dv.status === 'OFFLINE' ? '#D93A3A' : '#A35F00';
              const mins = dv.lastSeenAt && nowEpoch !== null ? Math.max(0, nowEpoch - Math.floor(Date.parse(dv.lastSeenAt) / 60_000)) : null;
              return (
                <div key={dv.id} className="flex items-center gap-2.5">
                  <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: c, boxShadow: `0 0 0 3px ${c}26` }} />
                  <span className="flex-1">
                    <span className="block font-mono text-xs font-medium">{dv.code}</span>
                    <span className="block text-[11px] text-muted">{dv.status === 'OFFLINE' ? `Offline${mins !== null ? ` sejak ${Math.round(mins / 60)} jam lalu` : ''}` : dv.method === 'API' ? `API · kirim ${mins ?? 0} mnt lalu` : 'Impor file · terakhir kemarin'}</span>
                  </span>
                </div>
              );
            })}
            {unmapped ? (
              <Link href="/hrd/pengaturan" className="flex justify-between rounded-[10px] bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
                <span>{unmapped} ID mesin belum dipetakan</span>
                <b>Petakan ›</b>
              </Link>
            ) : null}
          </section>
          <section aria-label="Menunggu persetujuan" className="flex flex-col gap-2 rounded-tile bg-surface p-3.5">
            <p className="flex items-center text-sm font-semibold">
              Menunggu persetujuan
              <span className="ml-auto rounded-full bg-primary px-2 text-[11px] text-primary-foreground">{waiting.data?.length ?? 0}</span>
            </p>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {(
                [
                  ['KOREKSI', 'Koreksi absen'],
                  ['CUTI', 'Cuti & izin'],
                  ['LEMBUR', 'Lembur'],
                  ['TUKAR', 'Tukar shift'],
                ] as const
              ).map(([k, l]) => (
                <Link key={k} href="/hrd/cuti" className="flex justify-between rounded-[10px] bg-background px-2.5 py-1.5">
                  {l}
                  <b>{(waiting.data ?? []).filter((r) => r.kind === k).length}</b>
                </Link>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function BoardRow({ d, e, shift, ev, isToday, now, onAct }: { d: { status: HrDayStatus; lateMinutes: number; inAt: string | null; outAt: string | null }; e: EmployeeRow; shift: { name: string; start: string; end: string; breakMinutes: number; code: string } | null; ev?: AttendanceEventDto; isToday: boolean; now: number | null; onAct: (m: string) => void }) {
  const w = shift ? shiftWindow(shift) : null;
  const inM = d.inAt ? hm(d.inAt.slice(11, 16)) : null;
  const outM = d.outAt ? hm(d.outAt.slice(11, 16)) + (d.outAt.slice(0, 10) > d.inAt!.slice(0, 10) ? 1440 : 0) : null;
  const end = outM ?? (isToday && now !== null ? now : w?.end ?? null);
  const face = !!ev && ev.faceScore !== null && ev.faceScore < 0.8;
  const out = !!ev?.outsideReason;
  const absent = d.status === 'BELUM_ABSEN' || d.status === 'ALPA';
  const leave = ['CUTI', 'SAKIT', 'IZIN'].includes(d.status);
  const barColor = d.lateMinutes ? '#F2B93B' : '#7DB213';
  const act = face ? 'Periksa' : absent ? (isToday ? 'Ingatkan' : 'Tinjau') : d.lateMinutes ? 'Tegur' : d.status === 'LUPA_PULANG' ? 'Isi jam' : null;
  return (
    <tr className={clsx(face && 'bg-ai-soft/40 shadow-[inset_3px_0_0_var(--color-ai)]', absent && 'bg-danger-soft/40 shadow-[inset_3px_0_0_var(--color-danger)]')} data-testid="board-row">
      <td className="border-t border-surface-2 px-3.5 py-1.5">
        <span className="flex items-center gap-2.5">
          <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold" style={{ background: avatarColor(e.name) }}>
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
      <td className="border-t border-surface-2 px-2 py-1.5 text-xs">
        <span className="block font-medium">{shift?.name ?? 'Libur'}</span>
        {shift ? (
          <span className="block font-mono text-[11px] text-muted">
            {shift.start.replace(':', '.')}–{shift.end.replace(':', '.')}
          </span>
        ) : null}
      </td>
      <td className={clsx('border-t border-surface-2 px-2 py-1.5 font-mono text-xs', d.lateMinutes ? 'font-semibold text-warning' : !inM && 'text-muted')}>{inM !== null ? fmtHm(inM) : '—'}</td>
      <td className="border-t border-surface-2 px-2 py-1.5 font-mono text-xs text-muted">{outM !== null ? fmtHm(outM) : '—'}</td>
      <td className="border-t border-surface-2 px-2 py-1.5">
        <span className="relative block h-[22px]">
          <span className="absolute inset-x-0 top-[10px] h-0.5 rounded bg-surface-2" />
          {w ? <span className="absolute top-1 h-3.5 rounded box-border" style={{ left: pos(w.start), width: width(w.start, w.end), ...(leave ? { background: 'repeating-linear-gradient(135deg,#2F6FE422 0 4px,#2F6FE40A 4px 8px)' } : absent ? { border: '1px dashed #D93A3A', background: '#D93A3A14' } : { border: '1px dashed var(--color-neutral-dot)' }) }} /> : null}
          {inM !== null && end !== null ? <span className="absolute top-[7px] h-2 rounded-full" style={{ left: pos(inM), width: width(inM, end), background: outM === null ? `repeating-linear-gradient(90deg, ${barColor} 0 6px, ${barColor}CC 6px 8px)` : barColor }} /> : null}
          {inM !== null ? <span className="absolute top-[5px] box-border h-3 w-3 rounded-full border-[2.5px] bg-surface" style={{ left: `calc(${pos(inM)} - 6px)`, borderColor: barColor }} /> : null}
          {isToday && now !== null ? <span className="absolute top-0 bottom-0 border-l-[1.5px] border-danger/60" style={{ left: pos(now) }} /> : null}
        </span>
      </td>
      <td className="border-t border-surface-2 px-2 py-1.5 text-[11px]">
        {ev ? (
          <>
            <span className="block text-xs font-medium">{ev.source === 'MESIN' ? 'Mesin' : ev.source === 'KOREKSI' ? 'Koreksi HR' : 'HP'}</span>
            <span className={clsx('block max-w-[190px] truncate', face ? 'font-semibold text-ai-ink' : out ? 'text-info' : 'text-success')}>{face ? `⚠ wajah tidak cocok (${Math.round(ev.faceScore! * 100)}%)` : out ? `di luar lokasi · ${ev.outsideReason}` : ev.source === 'HP' ? `✓ radius ${ev.distanceM} m · wajah ${Math.round((ev.faceScore ?? 0) * 100)}%` : ev.source === 'MESIN' ? 'sidik jari' : ''}</span>
          </>
        ) : (
          <span className="text-muted">{leave ? 'cuti disetujui' : shift ? (absent ? 'belum ada catatan' : `shift mulai ${shift.start.replace(':', '.')}`) : '—'}</span>
        )}
      </td>
      <td className="border-t border-surface-2 px-2 py-1.5">{face ? <span className="rounded-full bg-ai-soft px-2 py-1 text-[11px] font-semibold text-ai-ink">Perlu dicek</span> : <DayStatusPill status={d.status === 'BERLANGSUNG' && d.lateMinutes ? 'TERLAMBAT' : d.status} lateMinutes={d.lateMinutes} />}</td>
      <td className="border-t border-surface-2 px-3.5 py-1.5 text-right">
        {act ? (
          <button type="button" onClick={() => onAct(act === 'Ingatkan' ? `Pengingat terkirim ke ${e.name}.` : act === 'Periksa' ? `Foto absen ${e.name} dibuka untuk dicek — fitur penuh di backend.` : act === 'Isi jam' ? 'Isi jam pulang dari halaman Rekap.' : `Catatan teguran untuk ${e.name} — tersambung di HRD-3.`)} className={clsx('rounded-full px-2.5 py-1 text-[11px] font-semibold', face ? 'bg-ai text-white' : absent ? 'bg-danger text-white' : 'bg-background')}>
            {act}
          </button>
        ) : null}
      </td>
    </tr>
  );
}
