'use client';

import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { addDays, shiftWindow, weekday, type ShiftDto } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { useCopyWeek, useEmployees, useHrLookups, useHrRequests, usePublishSchedule, useSchedule, useScheduleDraft, useSetShift, type EmployeeRow } from '../data';
import { useHrDataSource } from '../preview';
import { avatarColor, dayName, fmtDate, initialsOf } from '../format';
import { KpiTile, PreviewBanner, StackBar } from '../ui';
import { IconAlertCircle, IconCalendar, IconCalendarCheck, IconChevronRight, IconClock, IconCopy, IconInfo, IconLeave, IconMoon, IconPlus, IconBarChart, IconSun, IconSparkles, IconSwap, IconUpload } from '@/components/icons';

/** Staffing need per store (by branch code) for the morning (P) and afternoon (S) shifts. */
const NEED: Record<string, { P: number; S: number }> = {
  'TK-BKS': { P: 3, S: 2 },
  'TK-CBT': { P: 5, S: 5 },
};
const HOURS = Array.from({ length: 15 }, (_, i) => 7 + i);

type Conflict = {
  employeeId: string;
  date: string | null;
  kind: 'ISTIRAHAT' | 'JAM' | 'CUTI';
  text: string;
};

export function JadwalView() {
  const lookups = useHrLookups();
  const L = lookups.data;
  const today = L?.today ?? '';
  const fromApi = useHrDataSource() === 'api';
  const [picked, setBranch] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [openCell, setOpenCell] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const monday = today ? addDays(today, -weekday(today) + offset * 7) : '';
  const days = monday ? Array.from({ length: 7 }, (_, i) => addDays(monday, i)) : [];
  const employees = useEmployees();
  const sched = useSchedule(monday ? addDays(monday, -1) : '', monday ? addDays(monday, 6) : '');
  const draft = useScheduleDraft();
  const reqs = useHrRequests({});
  const setShift = useSetShift();
  const copy = useCopyWeek();
  const publish = usePublishSchedule();

  // Default team: the first store (Toko Bekasi in the demo data), else the first branch.
  const branchRow = (L?.branches ?? []).find((b) => b.id === picked) ?? (L?.branches ?? []).find((b) => b.code === 'TK-BKS') ?? L?.branches[0];
  const branch = branchRow?.id ?? '';
  const team = useMemo(() => (employees.data ?? []).filter((e) => e.branchId === branch && e.positionName !== 'Direktur').sort((a, b) => (a.positionName === b.positionName ? a.name.localeCompare(b.name) : /Kepala|Manajer/.test(a.positionName) ? -1 : a.positionName.localeCompare(b.positionName))), [employees.data, branch]);
  const shiftBy = useMemo(() => new Map((L?.shifts ?? []).map((s) => [s.id, s])), [L]);
  const cell = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const s of sched.data ?? []) m.set(`${s.employeeId}|${s.date}`, s.shiftId);
    return m;
  }, [sched.data]);
  const shiftAt = (id: string, d: string): ShiftDto | null => {
    const sid = cell.get(`${id}|${d}`);
    return sid ? (shiftBy.get(sid) ?? null) : null;
  };
  const leaveAt = (id: string, d: string) => (reqs.data ?? []).find((r) => r.employeeId === id && r.status === 'DISETUJUI' && r.leave && r.leave.from <= d && r.leave.to >= d) ?? null;
  const swapAt = (id: string, d: string) => (reqs.data ?? []).find((r) => r.status === 'MENUNGGU' && r.swap && r.swap.date === d && (r.employeeId === id || r.swap.withEmployeeId === id)) ?? null;
  const changed = new Set((draft.data?.changes ?? []).map((c) => `${c.employeeId}|${c.date}`));
  const holiday = (d: string) => L?.holidays.find((h) => h.date === d) ?? null;

  // Rules: 11 h rest between shifts, 40 h a week, no shift on approved leave.
  const conflicts: Conflict[] = [];
  const hoursOf = new Map<string, number>();
  for (const e of team) {
    let mins = 0;
    for (const d of days) {
      const s = shiftAt(e.id, d);
      const prev = shiftAt(e.id, addDays(d, -1));
      if (s) {
        const w = shiftWindow(s);
        mins += w.end - w.start - s.breakMinutes;
        if (prev) {
          const pw = shiftWindow(prev);
          const rest = w.start + 1440 - pw.end;
          if (rest < 11 * 60)
            conflicts.push({
              employeeId: e.id,
              date: d,
              kind: 'ISTIRAHAT',
              text: `Istirahat ${Math.round(rest / 60)} jam (min. 11) setelah shift ${prev.name.toLowerCase()}`,
            });
        }
        if (leaveAt(e.id, d))
          conflicts.push({
            employeeId: e.id,
            date: d,
            kind: 'CUTI',
            text: 'Dijadwalkan padahal cutinya sudah disetujui',
          });
      }
    }
    hoursOf.set(e.id, Math.round(mins / 60));
    if (mins > 40 * 60)
      conflicts.push({
        employeeId: e.id,
        date: null,
        kind: 'JAM',
        text: `${Math.round(mins / 60)} jam minggu ini — melebihi 40 jam`,
      });
  }
  const conflictAt = (id: string, d: string) => conflicts.find((c) => c.employeeId === id && c.date === d);
  const need = branchRow ? NEED[branchRow.code] : undefined;
  const count = (d: string, code: string) => team.filter((e) => shiftAt(e.id, d)?.code === code && !leaveAt(e.id, d)).length;
  const gaps = need ? days.reduce((a, d) => a + Math.max(0, need.P - count(d, 'P')) + Math.max(0, need.S - count(d, 'S')), 0) : 0;
  const slots = need ? 7 * (need.P + need.S) : 0;
  const totalHours = [...hoursOf.values()].reduce((a, b) => a + b, 0);
  const budget = Math.max(40, team.length * 40);
  const usedShifts = (L?.shifts ?? [])
    .filter((s) => !s.overtime)
    .map((s) => ({
      s,
      n: team.reduce((a, e) => a + days.filter((d) => shiftAt(e.id, d)?.id === s.id).length, 0),
    }));
  const waitingSwaps = (reqs.data ?? []).filter((r) => r.kind === 'TUKAR' && r.status === 'MENUNGGU' && team.some((e) => e.id === r.employeeId));

  // Per day: how much of the staffing need is covered, and the staff on duty per hour.
  const coverOf = (d: string) => (need ? (Math.min(need.P, count(d, 'P')) + Math.min(need.S, count(d, 'S'))) / (need.P + need.S) : 1);
  const perHourOf = (d: string) =>
    HOURS.map(
      (h) =>
        team.filter((e) => {
          const sh = shiftAt(e.id, d);
          if (!sh || leaveAt(e.id, d)) return false;
          const w = shiftWindow(sh);
          return h * 60 >= w.start && h * 60 < w.end;
        }).length,
    );
  const reqAt = (h: number) => (need ? (h < 10 || h >= 20 ? 2 : 3) : 0);
  const kinds = { ISTIRAHAT: 0, JAM: 0, CUTI: 0 };
  for (const c of conflicts) kinds[c.kind] += 1;
  const onLeave = team.filter((e) => days.some((d) => leaveAt(e.id, d))).length;
  const shiftTotal = usedShifts.reduce((a, x) => a + x.n, 0);
  const usedMax = Math.max(1, ...usedShifts.map((x) => x.n));
  const kindIcon = {
    ISTIRAHAT: <IconMoon size={13} />,
    JAM: <IconClock size={13} />,
    CUTI: <IconLeave size={13} />,
  };
  const kindLabel = { ISTIRAHAT: 'Istirahat', JAM: 'Jam kerja', CUTI: 'Cuti' };

  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 3500);
  };
  const assign = (e: EmployeeRow, d: string, shiftId: string | null) => {
    setOpenCell(null);
    setShift.mutate({ employeeId: e.id, date: d, shiftId });
  };
  const card = 'rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]';
  const weekend = (d: string) => weekday(d) >= 5;

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Jadwal</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Jadwal shift</h1>
        </div>
        {fromApi ? null : <PreviewBanner />}
      </div>

      <div className={clsx(card, 'flex flex-wrap items-center gap-2 p-2')}>
        <Dropdown variant="filter" prefix="Tim" label="Pilih tim" value={branch} onChange={(v) => setBranch(v)} options={(L?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))} />
        <span className="flex h-10 items-center gap-1 rounded-full bg-background px-1">
          <button type="button" aria-label="Minggu sebelumnya" onClick={() => setOffset((o) => o - 1)} className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground hover:shadow-card">
            <IconChevronRight size={16} className="rotate-180" />
          </button>
          <span className="flex items-center gap-1.5 px-1 text-[13px] font-semibold" data-testid="week-label">
            <IconCalendar size={14} className="text-muted" />
            {monday ? `${fmtDate(monday, { short: true, today })} – ${fmtDate(addDays(monday, 6))}` : '—'}
          </span>
          <button type="button" aria-label="Minggu berikutnya" onClick={() => setOffset((o) => o + 1)} className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground hover:shadow-card">
            <IconChevronRight size={16} />
          </button>
        </span>
        {offset !== 0 ? (
          <button type="button" onClick={() => setOffset(0)} className="h-10 rounded-full px-3 text-xs font-semibold text-muted transition hover:bg-background hover:text-foreground">
            Minggu ini
          </button>
        ) : null}
        {draft.data?.changes.length ? (
          <span className="flex h-10 items-center gap-1.5 rounded-full bg-warning-soft px-3 text-xs font-semibold text-warning" data-testid="draft-badge">
            <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-warning" />
            Draf · {draft.data.changes.length} perubahan belum terbit
          </span>
        ) : draft.data?.publishedAt ? (
          <span className="flex h-10 items-center gap-1.5 rounded-full bg-success-soft px-3 text-xs font-semibold text-success">
            <IconCalendarCheck size={14} />
            Sudah terbit — karyawan bisa melihat
          </span>
        ) : null}
        <span className="flex-1" />
        <Button variant="secondary" size="sm" className="transition hover:-translate-y-px hover:shadow-card" onClick={() => copy.mutate({ from: addDays(monday, -7), to: monday, ids: team.map((e) => e.id) })}>
          <IconCopy size={14} /> Salin minggu lalu
        </Button>
        <Button size="sm" className="bg-ai text-ai-foreground transition hover:-translate-y-px hover:shadow-card" onClick={() => flash('Isi otomatis memakai Asisten AI — tersambung setelah backend jadwal siap.')}>
          <IconSparkles size={14} /> Isi otomatis
        </Button>
        <Button
          size="sm"
          className="transition enabled:hover:-translate-y-px enabled:hover:shadow-card"
          disabled={!draft.data?.changes.length}
          onClick={() =>
            publish.mutate(undefined, {
              onSuccess: () => flash('Jadwal diterbitkan. Karyawan mendapat notifikasi di HP.'),
            })
          }
        >
          <IconUpload size={14} /> Terbitkan
        </Button>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile
          tone="ink"
          icon={<IconClock size={14} />}
          label="Jam terjadwal"
          value={totalHours}
          unit={`/ ${budget} jam`}
          chart={
            <div className="h-2 overflow-hidden rounded-full bg-white/15">
              <div className="h-2 rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.min(100, (totalHours / budget) * 100)}%` }} />
            </div>
          }
          footer={`${team.length} orang · rata-rata ${team.length ? (totalHours / team.length).toFixed(1).replace('.', ',') : 0} j/orang`}
        />
        <KpiTile
          tone="green"
          icon={<IconCalendarCheck size={14} />}
          label="Cakupan kebutuhan"
          value={need ? `${Math.round(((slots - gaps) / slots) * 100)}%` : '—'}
          unit={need ? `${gaps} slot kurang` : undefined}
          chart={
            need ? (
              <div className="flex items-end gap-1" aria-hidden>
                {days.map((d) => {
                  const c = coverOf(d);
                  return (
                    <span key={d} className="group/b flex flex-1 flex-col items-center gap-0.5" title={`${dayName(weekday(d))}: ${Math.round(c * 100)}%`}>
                      <span className="flex h-7 w-full items-end overflow-hidden rounded-[4px] bg-surface/60">
                        <span
                          className="w-full rounded-[4px] transition-all group-hover/b:opacity-80"
                          style={{
                            height: `${Math.max(8, c * 100)}%`,
                            background: c >= 1 ? '#7DB213' : c >= 0.75 ? '#F2B93B' : '#D93A3A',
                          }}
                        />
                      </span>
                      <span className={clsx('text-[9.5px] leading-3', d === today ? 'font-bold text-foreground' : 'text-muted')}>{Number(d.slice(8))}</span>
                    </span>
                  );
                })}
              </div>
            ) : undefined
          }
          footer={need ? undefined : 'kebutuhan staf belum diatur untuk tim ini'}
        />
        <KpiTile
          tone="red"
          icon={<IconAlertCircle size={14} />}
          label="Pelanggaran aturan"
          value={conflicts.length}
          unit={conflicts.length ? 'perlu dibenahi' : 'bersih'}
          chart={
            <div className="flex flex-wrap gap-1">
              {(Object.keys(kinds) as (keyof typeof kinds)[]).map((k) => (
                <span key={k} className={clsx('flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', kinds[k] ? 'bg-surface text-danger' : 'bg-surface/50 text-muted')}>
                  {kindIcon[k]} {kindLabel[k]} <b className="tabular">{kinds[k]}</b>
                </span>
              ))}
            </div>
          }
        />
        <KpiTile
          tone="hr"
          icon={<IconBarChart size={14} />}
          label="Distribusi shift"
          value={shiftTotal}
          unit="shift minggu ini"
          chart={
            <div className="flex flex-col gap-1.5">
              <StackBar height={8} parts={usedShifts.filter((x) => x.n).map((x) => ({ label: x.s.name, value: x.n, color: x.s.color }))} />
              <span className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-muted">
                {usedShifts
                  .filter((x) => x.n)
                  .sort((a, b) => b.n - a.n)
                  .slice(0, 4)
                  .map((x) => (
                    <span key={x.s.id} className="flex items-center gap-1">
                      <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: x.s.color }} />
                      {x.s.name} <b className="tabular text-foreground">{x.n}</b>
                    </span>
                  ))}
              </span>
            </div>
          }
        />
        <KpiTile
          tone="blue"
          icon={<IconSwap size={14} />}
          label="Permintaan & cuti"
          value={waitingSwaps.length}
          unit="tukar shift menunggu"
          chart={
            <div className="flex flex-wrap gap-1">
              <span className="flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium">
                <IconLeave size={12} /> {onLeave} orang cuti minggu ini
              </span>
              <span className="flex items-center gap-1 rounded-full bg-surface/60 px-2 py-0.5 text-[11px] text-muted">
                <IconClock size={12} /> lembur 0 jam
              </span>
            </div>
          }
        />
      </div>

      {notice ? (
        <p role="status" className="flex items-center gap-2 rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
          <IconSparkles size={15} />
          {notice}
        </p>
      ) : null}

      <div className="grid min-h-0 items-start gap-3 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className={clsx(card, 'flex min-w-0 flex-col overflow-hidden')}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-surface-2 px-4 py-3">
            <p className="mr-auto text-sm font-semibold">
              Planner mingguan{' '}
              <span className="font-normal text-muted">
                · {branchRow?.name ?? '—'} · {team.length} orang
              </span>
            </p>
            <span className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-danger text-[8px] font-bold text-white">
                  !
                </span>
                melanggar aturan
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-ai text-white">
                  <IconSwap size={8} />
                </span>
                minta tukar
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-2 rounded-full bg-accent-hover" />
                draf
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="h-3 w-4 rounded-[3px]"
                  style={{
                    background: 'repeating-linear-gradient(135deg,#2F6FE433 0 3px,#2F6FE40F 3px 6px)',
                  }}
                />
                cuti
              </span>
            </span>
          </div>
          <section aria-label="Jadwal mingguan" className="scroll-fancy min-w-0 overflow-x-auto">
            <table className="w-full min-w-[960px] border-separate border-spacing-0 text-[12px]">
              <thead>
                <tr className="text-[11px] text-muted">
                  <th className="sticky left-0 z-[2] w-[210px] border-b border-surface-2 bg-surface px-4 py-2.5 text-left align-bottom font-semibold">
                    <span className="block tracking-wide">KARYAWAN · JAM/MGG</span>
                    {need ? (
                      <span className="block font-normal">
                        kebutuhan pagi {need.P} · siang {need.S}
                      </span>
                    ) : null}
                  </th>
                  {days.map((d) => {
                    const h = holiday(d);
                    const isToday = d === today;
                    return (
                      <th key={d} className={clsx('border-b border-surface-2 px-1.5 py-2 text-left font-normal', isToday ? 'bg-lime-tint' : weekend(d) && 'bg-background/70')}>
                        <span className="flex items-center gap-1.5 px-1">
                          <span className={clsx('flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold', isToday ? 'bg-primary text-primary-foreground' : 'bg-background text-foreground')}>{Number(d.slice(8))}</span>
                          <span className="min-w-0 leading-[14px]">
                            <span className="block font-semibold text-foreground">{dayName(weekday(d))}</span>
                            <span className={clsx('block truncate text-[10.5px]', h ? 'font-semibold text-danger' : '')}>{h ? h.name : isToday ? 'hari ini' : weekend(d) ? 'akhir pekan' : '\u00a0'}</span>
                          </span>
                        </span>
                        {need ? (
                          <span className="mt-1.5 flex gap-1 px-1">
                            {(['P', 'S'] as const).map((k) => {
                              const n = count(d, k);
                              const ok = n >= need[k];
                              return (
                                <span key={k} title={`${k === 'P' ? 'Pagi' : 'Siang'}: ${n} dari ${need[k]} orang`} className={clsx('flex items-center gap-1 rounded-full px-1.5 text-[10.5px] leading-[18px] font-semibold', ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>
                                  {k === 'P' ? <IconSun size={10} /> : <IconMoon size={10} />}
                                  {n}/{need[k]}
                                </span>
                              );
                            })}
                          </span>
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {team.map((e, rowIdx) => {
                  const hrs = hoursOf.get(e.id) ?? 0;
                  const up = rowIdx >= team.length - 3 && team.length > 4;
                  return (
                    <tr key={e.id} className="group/row">
                      <td className="sticky left-0 z-[1] border-b border-surface-2 bg-surface px-4 py-1.5 transition-colors group-hover/row:bg-background">
                        <span className="flex items-center gap-2.5">
                          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(e.name) }}>
                            {initialsOf(e.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex justify-between gap-1">
                              <span className="truncate font-semibold">{e.name}</span>
                              <span className={clsx('tabular shrink-0 rounded-full px-1.5 text-[11px] font-semibold', hrs > 40 ? 'bg-danger-soft text-danger' : 'text-muted')}>{hrs} j</span>
                            </span>
                            <span className="block truncate text-[11px] text-muted">{e.positionName}</span>
                            <span className="mt-1 block h-[3px] rounded-full bg-surface-2">
                              <span
                                className="block h-[3px] rounded-full"
                                style={{
                                  width: `${Math.min(100, (hrs / 40) * 100)}%`,
                                  background: hrs > 40 ? '#D93A3A' : hrs >= 32 ? '#7DB213' : '#F2B93B',
                                }}
                              />
                            </span>
                          </span>
                        </span>
                      </td>
                      {days.map((d) => {
                        const sh = shiftAt(e.id, d);
                        const leave = leaveAt(e.id, d);
                        const conf = conflictAt(e.id, d);
                        const swap = swapAt(e.id, d);
                        const key = `${e.id}|${d}`;
                        const open = openCell === key;
                        return (
                          <td key={d} className={clsx('relative h-[54px] border-b border-surface-2 p-1 transition-colors group-hover/row:bg-background/70', d === today ? 'bg-lime-tint/40' : weekend(d) && 'bg-background/40')}>
                            <button
                              type="button"
                              disabled={!!leave && !sh}
                              onClick={() => setOpenCell(open ? null : key)}
                              data-testid="shift-cell"
                              title={conf?.text}
                              className={clsx('group/cell relative flex h-full w-full flex-col justify-center rounded-[10px] px-2 text-left font-semibold transition duration-150', sh && !leave && 'hover:-translate-y-px hover:shadow-[0_6px_14px_rgb(15_20_27/0.12)]', conf && 'outline outline-[1.5px] -outline-offset-1 outline-danger', open && 'ring-2 ring-foreground/70', !sh && !leave && 'items-center border border-dashed border-transparent font-normal text-muted hover:border-neutral-dot hover:bg-surface hover:text-foreground')}
                              style={
                                leave
                                  ? {
                                      background: 'repeating-linear-gradient(135deg,#2F6FE422 0 5px,#2F6FE40A 5px 10px)',
                                      color: '#2F6FE4',
                                    }
                                  : sh
                                    ? {
                                        background: `${sh.color}1F`,
                                        boxShadow: `inset 3px 0 0 ${sh.color}`,
                                      }
                                    : undefined
                              }
                            >
                              <span className="sr-only">
                                {e.name}, {dayName(weekday(d))} {Number(d.slice(8))}:{' '}
                              </span>
                              {!sh && !leave ? (
                                <span className="flex items-center gap-1 text-[11.5px]">
                                  <span className="group-hover/cell:hidden">Libur</span>
                                  <span aria-hidden className="hidden items-center gap-1 group-hover/cell:flex">
                                    <IconPlus size={12} /> Atur
                                  </span>
                                </span>
                              ) : (
                                <>
                                  <span className="truncate">{leave ? 'Cuti' : sh!.name}</span>
                                  <span className="font-mono text-[10.5px] font-medium text-muted">{leave ? 'disetujui' : `${sh!.start.slice(0, 5)}–${sh!.end.slice(0, 5)}`}</span>
                                </>
                              )}
                              {conf ? (
                                <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-surface bg-danger text-[10px] font-bold text-white">!</span>
                              ) : swap ? (
                                <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-surface bg-ai text-white">
                                  <IconSwap size={9} />
                                </span>
                              ) : changed.has(key) ? (
                                <span className="absolute top-1.5 right-1.5 h-[7px] w-[7px] rounded-full bg-accent-hover" title="belum terbit" />
                              ) : null}
                            </button>
                            {open ? (
                              <div role="menu" aria-label="Pilih shift" className={clsx('absolute left-1 z-20 w-48 rounded-card border border-border bg-surface p-1 shadow-[0_12px_28px_rgb(15_20_27/0.18)]', up ? 'bottom-full mb-1' : 'top-full mt-1')}>
                                {(L?.shifts ?? [])
                                  .filter((x) => !x.overtime)
                                  .map((x) => (
                                    <button key={x.id} type="button" role="menuitem" onClick={() => assign(e, d, x.id)} className={clsx('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-surface-2', sh?.id === x.id && 'bg-background')}>
                                      <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: x.color }} />
                                      <span className="flex-1 font-medium">{x.name}</span>
                                      <span className="font-mono text-[10.5px] text-muted">
                                        {x.start}–{x.end}
                                      </span>
                                    </button>
                                  ))}
                                <button type="button" role="menuitem" onClick={() => assign(e, d, null)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-surface-2">
                                  <span aria-hidden className="h-2.5 w-2.5 rounded-sm border border-border" />
                                  Libur
                                </button>
                              </div>
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="sticky left-0 z-[1] bg-background px-4 py-2.5 text-[11px] font-semibold text-muted">
                    Staf per jam
                    <span className="block font-normal">07.00 – 22.00</span>
                  </td>
                  {days.map((d) => {
                    const perHour = perHourOf(d);
                    const low = perHour.filter((n, i) => need && n < reqAt(HOURS[i]!)).length;
                    return (
                      <td key={d} className={clsx('bg-background px-2 py-2.5', d === today && 'bg-lime-tint/60')}>
                        <span className="flex h-4 gap-px" aria-hidden>
                          {perHour.map((n, i) => {
                            const short = !!need && n < reqAt(HOURS[i]!);
                            return (
                              <span
                                key={i}
                                className="flex-1 rounded-[2px] transition hover:scale-y-125"
                                title={`${String(HOURS[i]).padStart(2, '0')}.00 · ${n} staf${short ? ` (butuh ${reqAt(HOURS[i]!)})` : ''}`}
                                style={{
                                  background: short ? '#D93A3A' : '#7DB213',
                                  opacity: short ? 0.85 : 0.3 + Math.min(n, 6) * 0.1,
                                }}
                              />
                            );
                          })}
                        </span>
                        <span className="mt-0.5 flex justify-between font-mono text-[9.5px] text-foreground/65" aria-hidden>
                          <span>07</span>
                          <span>14</span>
                          <span>22</span>
                        </span>
                        <span className={clsx('mt-0.5 block text-[10.5px] font-medium', need && low ? 'text-danger' : 'text-success')}>{need ? (low ? `${low} jam kurang staf` : 'tercukupi') : `${Math.max(...perHour)} staf puncak`}</span>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </section>
          <p className="flex items-center gap-2 border-t border-surface-2 px-4 py-2.5 text-[11.5px] text-muted">
            <IconInfo size={13} className="shrink-0" />
            Klik sel untuk mengganti shift. Perubahan tersimpan sebagai draf — karyawan baru melihatnya setelah diterbitkan. Jeda istirahat dihitung dari jam selesai shift sebelumnya.
          </p>
        </div>

        <aside className="grid w-full gap-3 md:grid-cols-3 2xl:flex 2xl:flex-col">
          <section aria-label="Template shift" className={clsx(card, 'p-4')}>
            <p className="mb-2.5 flex items-center justify-between text-sm font-semibold">
              Template shift <span className="text-[11px] font-normal text-muted">dipakai minggu ini</span>
            </p>
            <div className="flex flex-col gap-1">
              {usedShifts.map(({ s: sh, n }) => (
                <div key={sh.id} className="group flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-xs transition hover:bg-background">
                  <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold" style={{ background: `${sh.color}2A`, color: sh.color }}>
                    {sh.code}
                  </span>
                  <span className="block min-w-0 flex-1">
                    <span className="flex justify-between gap-2">
                      <span className="font-semibold">{sh.name}</span>
                      <span className="font-mono text-[10.5px] text-muted">
                        {sh.start}–{sh.end}
                      </span>
                    </span>
                    <span className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <span className="block h-1 overflow-hidden rounded-full bg-surface-2">
                        <span className="block h-1 rounded-full transition-[width] duration-500" style={{ width: `${(n / usedMax) * 100}%`, background: sh.color }} />
                      </span>
                      <span className="tabular w-8 shrink-0 text-right text-[10.5px] whitespace-nowrap text-muted">{n}×</span>
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </section>
          <section aria-label="Perlu diperbaiki" className={clsx(card, 'p-4')}>
            <p className="mb-2.5 flex items-center gap-2 text-sm font-semibold">
              Perlu diperbaiki <span className={clsx('rounded-full px-2 text-[11px]', conflicts.length ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success')}>{conflicts.length}</span>
            </p>
            {conflicts.length === 0 ? <p className="text-xs text-muted">Tidak ada pelanggaran aturan minggu ini.</p> : null}
            <ul className="flex flex-col gap-1.5" data-testid="conflicts">
              {conflicts.slice(0, 6).map((c, i) => {
                const e = team.find((x) => x.id === c.employeeId)!;
                return (
                  <li key={i} className="flex gap-2.5 rounded-xl bg-danger-soft/50 px-2.5 py-2 text-xs transition hover:bg-danger-soft">
                    <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-surface text-danger">
                      {kindIcon[c.kind]}
                    </span>
                    <span className="min-w-0">
                      <b>{e.name}</b> <span className="text-muted">· {c.date ? `${dayName(weekday(c.date))} ${Number(c.date.slice(8))}` : 'minggu ini'}</span>
                      <span className="block text-[11px] text-muted">{c.text}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {conflicts.length > 6 ? <p className="mt-1.5 text-[11px] text-muted">+{conflicts.length - 6} lainnya</p> : null}
          </section>
          <section aria-label="Permintaan karyawan" className={clsx(card, 'p-4')}>
            <p className="mb-2.5 text-sm font-semibold">Permintaan karyawan</p>
            {waitingSwaps.length === 0 ? <p className="text-xs text-muted">Tidak ada permintaan tukar shift.</p> : null}
            {waitingSwaps.map((r) => {
              const other = (employees.data ?? []).find((x) => x.id === r.swap!.withEmployeeId);
              const step = r.waitingFor;
              return (
                <div key={r.id} className="mb-1.5 rounded-xl bg-background p-3 text-xs transition hover:shadow-card">
                  <span className="flex items-center justify-between">
                    <span className="flex items-center gap-1 rounded-full bg-ai-soft px-2 py-0.5 text-[10.5px] font-semibold text-ai-ink">
                      <IconSwap size={11} />
                      Tukar shift
                    </span>
                    <span className="text-muted">{fmtDate(r.swap!.date, { short: true, today })}</span>
                  </span>
                  <span className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <span className="min-w-0 rounded-lg bg-surface px-2 py-1.5">
                      <b className="block truncate">{r.employeeName.split(' ')[0]}</b>
                      <span className="text-[11px] text-muted">{shiftBy.get(r.swap!.myShiftId ?? '')?.name ?? 'libur'}</span>
                    </span>
                    <IconSwap size={14} className="text-muted" />
                    <span className="min-w-0 rounded-lg bg-surface px-2 py-1.5">
                      <b className="block truncate">{other?.name.split(' ')[0]}</b>
                      <span className="text-[11px] text-muted">{shiftBy.get(r.swap!.theirShiftId ?? '')?.name ?? 'libur'}</span>
                    </span>
                  </span>
                  <p className="mt-1.5 text-[11px] text-muted">{step?.role === 'ATASAN' ? 'menunggu atasan di Tim saya' : step?.role === 'REKAN' ? 'menunggu rekan setuju' : ''}</p>
                </div>
              );
            })}
          </section>
        </aside>
      </div>
    </div>
  );
}
