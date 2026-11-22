'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { addDays, fmtHm, shiftWindow, weekday } from '@vantor/contracts';
import { useEmployees, useHrLookups, useMyEmployee, useMyRequests, useMySchedule, useSchedule } from '../../data';
import { minuteOfDay, useNowMinute } from '../../clock';
import { avatarColor, dayName, fmtDate, initialsOf } from '../../format';
import { PhoneScreen } from './shell';
import { IconChevronRight, IconSwap } from '@/components/icons';

const DAY_LONG = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export function JadwalSayaView() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const me = useMyEmployee();
  const reqs = useMyRequests();
  const nowEpoch = useNowMinute();
  const now = nowEpoch === null ? null : minuteOfDay(nowEpoch);
  const [week, setWeek] = useState(0);
  const monday = today ? addDays(today, -weekday(today) + week * 7) : '';
  const days = monday ? Array.from({ length: 7 }, (_, i) => addDays(monday, i)) : [];
  const [sel, setSel] = useState<string | null>(null);
  const selected = sel && days.includes(sel) ? sel : week === 0 ? today : monday;
  const mine = useMySchedule(monday, monday ? addDays(monday, 6) : '');
  const team = useSchedule(monday, monday ? addDays(monday, 6) : '');
  const employees = useEmployees();
  const shiftBy = new Map((lookups.data?.shifts ?? []).map((s) => [s.id, s]));
  const shiftOn = (d: string) => {
    const id = (mine.data ?? []).find((x) => x.date === d)?.shiftId;
    return id ? (shiftBy.get(id) ?? null) : null;
  };
  const holiday = (d: string) => lookups.data?.holidays.find((h) => h.date === d) ?? null;
  const swapOn = (d: string) => (reqs.data ?? []).find((r) => r.kind === 'TUKAR' && r.swap?.date === d && r.status === 'MENUNGGU');
  const leaveOn = (d: string) => (reqs.data ?? []).find((r) => r.kind === 'CUTI' && r.leave && r.leave.from <= d && r.leave.to >= d && r.status !== 'DITOLAK');
  const totalMin = days.reduce((a, d) => {
    const s = shiftOn(d);
    if (!s) return a;
    const w = shiftWindow(s);
    return a + (w.end - w.start - s.breakMinutes);
  }, 0);
  const shiftsCount = days.filter((d) => shiftOn(d)).length;

  const s = selected ? shiftOn(selected) : null;
  const w = s ? shiftWindow(s) : null;
  const mates =
    selected && s && me.data
      ? (team.data ?? [])
          .filter((x) => x.date === selected && x.shiftId === s.id && x.employeeId !== me.data!.id && (employees.data ?? []).find((e) => e.id === x.employeeId)?.branchId === me.data!.branchId)
          .map((x) => (employees.data ?? []).find((e) => e.id === x.employeeId)!)
          .filter(Boolean)
      : [];
  const progress = selected === today && w && now !== null ? Math.min(100, Math.max(0, ((now - w.start) / (w.end - w.start)) * 100)) : selected && selected < today ? 100 : 0;
  const swap = selected ? swapOn(selected) : undefined;
  const leave = selected ? leaveOn(selected) : undefined;
  const hol = selected ? holiday(selected) : null;
  const off = !s;

  return (
    <PhoneScreen tint="#E8EFFC" label="Jadwal saya">
      <header className="flex items-center gap-2.5">
        <button type="button" aria-label="Minggu sebelumnya" onClick={() => (setWeek((x) => x - 1), setSel(null))} className="h-9 w-9 rounded-full bg-surface/80">
          <IconChevronRight size={16} className="rotate-180" />
        </button>
        <span className="flex-1">
          <span className="block text-xs text-muted">{monday ? `${fmtDate(monday, { short: true, today })} – ${fmtDate(addDays(monday, 6), { short: true, today })}` : ''}</span>
          <span className="block text-xl font-semibold">{week === 0 ? 'Jadwal kamu' : week > 0 ? 'Minggu depan' : 'Minggu lalu'}</span>
        </span>
        <button type="button" aria-label="Minggu berikutnya" onClick={() => (setWeek((x) => x + 1), setSel(null))} className="h-9 w-9 rounded-full bg-surface/80">
          <IconChevronRight size={16} />
        </button>
        <span className="rounded-full bg-surface/80 px-3 py-1.5 text-xs font-medium" data-testid="week-hours">
          {Math.round(totalMin / 60)} jam · {shiftsCount} shift
        </span>
      </header>

      <div className="grid grid-cols-7 gap-1.5" role="tablist" aria-label="Hari">
        {days.map((d) => {
          const sh = shiftOn(d);
          const on = d === selected;
          const isToday = d === today;
          return (
            <button key={d} type="button" role="tab" aria-selected={on} onClick={() => setSel(d)} className={clsx('flex h-[66px] flex-col items-center justify-center gap-0.5 rounded-2xl', on ? 'bg-primary text-primary-foreground shadow-[0_8px_18px_rgb(15_20_27/0.2)]' : 'bg-surface', d < today && !on && 'text-muted')} data-testid="day-tab">
              <span className={clsx('text-[11px]', on ? 'text-white/70' : 'text-muted', isToday && 'font-bold')}>{isToday ? 'Ini' : dayName(weekday(d))}</span>
              <span className="text-[17px] font-semibold">{Number(d.slice(8))}</span>
              <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: holiday(d) ? '#D93A3A' : leaveOn(d) ? '#2F6FE4' : sh ? sh.color : 'var(--color-neutral-dot)' }} />
            </button>
          );
        })}
      </div>

      {selected ? (
        <section aria-label="Detail hari" className={clsx('flex flex-col gap-2.5 rounded-[24px] p-[18px]', off || leave ? 'bg-surface' : 'bg-primary text-primary-foreground shadow-[0_14px_30px_rgb(15_20_27/0.15)]')} data-testid="day-card">
          <div className="flex items-center gap-2">
            <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ background: leave ? '#2F6FE4' : s ? s.color : 'var(--color-surface-2)', color: leave || (s && s.code !== 'P' && s.code !== 'O') ? '#fff' : '#0F141B' }}>
              {selected === today ? 'Hari ini' : leave ? 'Cuti' : s ? `Shift ${s.name.toLowerCase()}` : 'Libur'}
            </span>
            <span className={clsx('text-xs', off || leave ? 'text-muted' : 'text-white/70')}>
              {DAY_LONG[weekday(selected)]}, {fmtDate(selected, { short: true, today })}
            </span>
          </div>
          <div className="text-[30px] leading-none font-light tracking-tight">{leave ? 'Cuti' : hol ? 'Libur' : s ? `${fmtHm(w!.start)} – ${fmtHm(w!.end)}` : 'Libur'}</div>
          <p className="text-sm leading-5">{leave ? `${leave.status === 'MENUNGGU' ? 'Pengajuan cuti menunggu jawaban' : 'Cuti disetujui'} · ${fmtDate(leave.leave!.from, { short: true, today })} – ${fmtDate(leave.leave!.to, { short: true, today })}` : hol ? hol.name : s ? `Shift ${s.name.toLowerCase()}${s.breakStart ? ` · istirahat ${s.breakStart.replace(':', '.')}` : ''} · ${lookups.data?.branches.find((b) => b.id === me.data?.branchId)?.name ?? ''}` : 'Tidak ada shift. Selamat istirahat!'}</p>
          {s && !leave ? (
            <div className="relative h-2 overflow-hidden rounded-full bg-white/15">
              <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${progress}%` }} />
            </div>
          ) : null}
          {mates.length ? (
            <div className="flex items-center gap-2.5">
              <span className="flex">
                {mates.slice(0, 4).map((m, i) => (
                  <span key={m.id} title={m.name} className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-primary text-[10px] font-semibold text-foreground" style={{ background: avatarColor(m.name), marginLeft: i ? -8 : 0 }}>
                    {initialsOf(m.name)}
                  </span>
                ))}
              </span>
              <span className="text-xs text-white/80">
                bareng{' '}
                {mates
                  .map((m) => m.name.split(' ')[0])
                  .slice(0, 3)
                  .join(', ')}
                {mates.length > 3 ? ` +${mates.length - 3}` : ''}
              </span>
            </div>
          ) : null}
          {swap ? (
            <p className="rounded-xl bg-ai px-2.5 py-2 text-[12.5px] text-white" data-testid="swap-note">
              <IconSwap size={14} className="inline align-[-2px]" /> Kamu minta tukar dengan {swap.swap ? (employees.data ?? []).find((e) => e.id === swap.swap!.withEmployeeId)?.name.split(' ')[0] : 'rekan'} — {swap.waitingFor?.role === 'REKAN' ? 'menunggu rekan' : 'menunggu atasan'}
            </p>
          ) : null}
        </section>
      ) : null}

      <p className="text-sm font-semibold">Minggu ini</p>
      <ul className="flex flex-col gap-1.5">
        {days.map((d) => {
          const sh = shiftOn(d);
          const lv = leaveOn(d);
          const sw = swapOn(d);
          return (
            <li key={d}>
              <button type="button" onClick={() => setSel(d)} className={clsx('flex w-full items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 text-left', d === selected && 'shadow-[0_0_0_2px_var(--color-primary)]', d < today && 'text-muted')}>
                <span className="w-[42px]">
                  <span className="block text-[11px] text-muted">{dayName(weekday(d))}</span>
                  <span className="block font-semibold">{Number(d.slice(8))}</span>
                </span>
                <span aria-hidden className="h-[30px] w-1 rounded-full" style={{ background: lv ? '#2F6FE4' : sh ? sh.color : 'var(--color-neutral-dot)' }} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{lv ? 'Cuti' : sh ? `${sh.name} · ${fmtHm(shiftWindow(sh).start)}–${fmtHm(shiftWindow(sh).end)}` : holiday(d) ? holiday(d)!.name : 'Libur'}</span>
                  <span className="block text-xs text-muted">{lv ? (lv.status === 'MENUNGGU' ? 'menunggu jawaban' : 'disetujui') : sh ? (sh.breakStart ? `istirahat ${sh.breakStart.replace(':', '.')}` : '') : 'tidak ada shift'}</span>
                </span>
                {sw ? (
                  <span className="rounded-full bg-ai-soft px-2 py-0.5 text-[11px] font-semibold text-ai-ink">
                    <IconSwap size={11} className="mr-0.5 inline align-[-1px]" />
                    menunggu
                  </span>
                ) : d === today ? (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground">hari ini</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      <Link href="/absensi/ajukan" className="text-center text-xs font-semibold text-muted underline">
        Mau tukar shift atau ambil lembur? Ajukan di sini
      </Link>
    </PhoneScreen>
  );
}
