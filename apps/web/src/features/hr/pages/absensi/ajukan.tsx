'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { addDays, fmtHm, hm, leaveDays, shiftWindow, weekday, type HrRequestKind } from '@vantor/contracts';
import { Input } from '@/components/ui';
import { DateInput } from '@/components/date-picker';
import { useColleagueDecide, useEmployees, useHrLookups, useHrRequests, useMyDays, useMyEmployee, useMyRequests, useMySchedule, useSchedule, useSubmitLeave, useSubmitOvertime, useSubmitSwap, type HrRequestRow } from '../../data';
import { avatarColor, dayName, fmtDate, initialsOf, monthName } from '../../format';
import { PhoneScreen } from './shell';
import { IconCalc, IconCheck, IconChevronRight, IconMail, IconPencil, IconStethoscope, IconSun, IconSwap, IconTimer } from '@/components/icons';
import { useMe } from '@/features/auth/use-me';
import { LoanRequestForm } from '@/features/payroll/pages/my-loans';

type Kind = 'cuti' | 'lembur' | 'tukar' | 'koreksi' | 'kasbon';
const KINDS: { key: Kind; icon: ReactNode; name: string; color: string }[] = [
  { key: 'cuti', icon: <IconSun size={18} />, name: 'Cuti / izin', color: '#7DB213' },
  { key: 'lembur', icon: <IconTimer size={18} />, name: 'Lembur', color: '#A16207' },
  { key: 'tukar', icon: <IconSwap size={18} />, name: 'Tukar shift', color: '#4338CA' },
  { key: 'koreksi', icon: <IconPencil size={18} />, name: 'Koreksi absen', color: '#2F6FE4' },
  { key: 'kasbon', icon: <IconCalc size={18} />, name: 'Kasbon', color: '#3F6212' },
];
const LABEL: Record<HrRequestKind, string> = { CUTI: 'Cuti & izin', LEMBUR: 'Lembur', TUKAR: 'Tukar shift', KOREKSI: 'Koreksi absen', DATA: 'Ubah data diri', PINJAMAN: 'Kasbon & pinjaman', TUNDA: 'Tunda cicilan' };

export function AjukanView() {
  const me = useMyEmployee();
  const [kind, setKind] = useState<Kind>('cuti');
  // Kasbon follows the Penggajian module switch (ADR-037).
  const payrollOff = useMe().data?.modulesOff?.includes('penggajian') ?? false;
  const kinds = KINDS.filter((k) => !(payrollOff && k.key === 'kasbon'));
  const [done, setDone] = useState<HrRequestRow | null>(null);
  const lead = me.data?.supervisorName ? `Bu ${me.data.supervisorName.split(' ')[0]}` : 'atasan';
  return (
    <PhoneScreen tint="#ECEBFA" label="Ajukan">
      {done ? (
        <Sent r={done} lead={lead} onAgain={() => setDone(null)} />
      ) : (
        <>
          <h1 className="text-[22px] leading-7 font-semibold">Mau ajukan apa?</h1>
          <div className={clsx('grid gap-2', kinds.length === 5 ? 'grid-cols-5' : 'grid-cols-4')} role="radiogroup" aria-label="Jenis pengajuan">
            {kinds.map((k) => (
              <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} onClick={() => setKind(k.key)} className={clsx('flex h-[86px] flex-col items-center justify-center gap-1.5 rounded-[18px] px-1', kind === k.key ? 'bg-primary text-primary-foreground shadow-[0_10px_22px_rgb(15_20_27/0.15)]' : 'bg-surface')}>
                <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full text-[15px]" style={{ background: kind === k.key ? k.color : `${k.color}1F`, color: kind === k.key ? '#fff' : k.color }}>
                  {k.icon}
                </span>
                <span className="text-center text-[11px] leading-[14px] font-semibold">{k.name}</span>
              </button>
            ))}
          </div>
          {kind === 'cuti' ? <LeaveForm lead={lead} onSent={setDone} /> : kind === 'lembur' ? <OvertimeForm lead={lead} onSent={setDone} /> : kind === 'tukar' ? <SwapForm onSent={setDone} /> : kind === 'kasbon' ? <LoanRequestForm /> : <CorrectionList />}
        </>
      )}
      <MyRequests />
    </PhoneScreen>
  );
}

function Sent({ r, lead, onAgain }: { r: HrRequestRow; lead: string; onAgain: () => void }) {
  const who = r.waitingFor?.role === 'REKAN' ? 'rekanmu dulu' : r.waitingFor?.role === 'HR' ? 'HR' : lead;
  return (
    <div className="flex flex-col items-center gap-3 rounded-[28px] bg-primary px-6 py-7 text-center text-primary-foreground" data-testid="sent">
      <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-accent text-3xl text-accent-foreground">
        <IconCheck size={34} />
      </span>
      <p className="text-[22px] font-semibold">{LABEL[r.kind]} terkirim</p>
      <p className="text-sm leading-5 text-white/80">Sekarang menunggu {who}. Biasanya dijawab dalam 1 hari — kamu dapat notifikasi di HP.</p>
      <ol className="flex flex-wrap items-center justify-center gap-1 text-xs">
        <li className="flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1">
          Kamu <IconCheck size={12} />
        </li>
        {r.steps.map((s, i) => (
          <li key={i} className="flex items-center gap-1">
            <span className="text-white/50">→</span>
            <span className={clsx('rounded-full px-2.5 py-1', i === 0 ? 'bg-accent font-semibold text-accent-foreground' : 'bg-white/15')}>{s.role === 'REKAN' ? 'Rekan' : s.role === 'HR' ? 'HR' : 'Atasan'}</span>
          </li>
        ))}
      </ol>
      <button type="button" onClick={onAgain} className="mt-1 h-10 rounded-full bg-white/15 px-5 text-sm font-semibold">
        Ajukan yang lain
      </button>
    </div>
  );
}

// ── Cuti / izin ─────────────────────────────────────────────────────────────────────────────
function LeaveForm({ lead, onSent }: { lead: string; onSent: (r: HrRequestRow) => void }) {
  const lookups = useHrLookups();
  const me = useMyEmployee();
  const submit = useSubmitLeave();
  const all = useHrRequests({});
  const employees = useEmployees();
  const today = lookups.data?.today ?? '';
  const [picked, setType] = useState<string | null>(null);
  const [offset, setOffset] = useState(1);
  const month = today ? addMonths(today.slice(0, 7), offset) : '';
  const first = month ? `${month}-01` : '';
  const last = month ? addDays(`${addMonths(month, 1)}-01`, -1) : '';
  const sched = useMySchedule(first, last);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const L = lookups.data;
  // Leave types are matched by code (sample ids and server ids differ).
  const idOf = (code: string) => L?.leaveTypes.find((t) => t.code === code)?.id ?? code;
  const type = picked ?? idOf('TAHUNAN');
  const lt = L?.leaveTypes.find((t) => t.id === type);
  const red = new Map((L?.holidays ?? []).filter((h) => h.kind !== 'PERUSAHAAN').map((h) => [h.date, h]));
  const schedOf = (d: string) => (sched.data ?? []).find((x) => x.date === d);
  const isWork = (d: string) => !red.has(d) && (schedOf(d) ? !!schedOf(d)!.shiftId : weekday(d) !== 6);
  const branchMates = new Set((employees.data ?? []).filter((e) => e.branchId === me.data?.branchId && e.id !== me.data?.id).map((e) => e.id));
  const busy = (d: string) => (all.data ?? []).filter((r) => r.kind === 'CUTI' && r.leave && r.status !== 'DITOLAK' && branchMates.has(r.employeeId) && r.leave.from <= d && r.leave.to >= d).length;
  const lo = from;
  const hi = to ?? from;
  const count = lo && hi ? leaveDays(lo, hi, isWork) : null;
  const left = me.data?.annualLeft ?? 0;
  const after = lt?.deductsAnnual && count ? left - count.workDays : null;
  const notes =
    lo && hi
      ? [
          ...dates(lo, hi)
            .filter((d) => red.has(d))
            .map((d) => `${Number(d.slice(8))} ${monthName(Number(d.slice(5, 7)), false)} ${red.get(d)!.name}`),
          ...dates(lo, hi)
            .filter((d) => busy(d))
            .map((d) => `${busy(d)} rekan di tokomu juga libur ${Number(d.slice(8))} ${monthName(Number(d.slice(5, 7)), false)}`),
        ]
      : [];
  const pick = (d: string) => {
    if (d < today) return;
    if (!from || to) {
      setFrom(d);
      setTo(null);
    } else if (d >= from) setTo(d);
    else setFrom(d);
  };
  const story = !lo ? 'Ketuk tanggal mulai di kalender.' : !lt ? '' : lt.deductsAnnual ? `Kamu libur ${count!.calendarDays} hari, tapi jatah cuti yang terpakai cuma ${count!.workDays} hari${count!.calendarDays > count!.workDays ? ' — tanggal merah & hari libur shift tidak dihitung' : ''}.` : lt.code === 'SAKIT' ? `Kamu izin sakit ${count!.workDays} hari kerja. Tidak memotong cuti tahunan. Foto surat dokter bisa dikirim belakangan.` : `${lt.name}: ${count!.workDays} hari kerja${lt.quotaDays ? ` (jatah ${lt.quotaLabel})` : ''}. Tidak memotong cuti tahunan.`;
  const offsetCells = first ? weekday(first) : 0;
  const others = (L?.leaveTypes ?? []).filter((t) => t.active && !['TAHUNAN', 'SAKIT', 'BERSAMA'].includes(t.code) && (t.appliesTo === 'SEMUA' || t.appliesTo === me.data?.gender));
  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Jenis cuti">
        {[
          { id: idOf('TAHUNAN'), icon: <IconSun size={16} />, name: 'Cuti tahunan', sub: `sisa ${left} hari`, c: '#7DB213' },
          { id: idOf('SAKIT'), icon: <IconStethoscope size={16} />, name: 'Sakit', sub: 'surat bisa nyusul', c: '#2F6FE4' },
          { id: others.some((o) => o.id === type) ? type : (others[0]?.id ?? idOf('NIKAH')), icon: <IconMail size={16} />, name: 'Izin', sub: 'nikah, duka, dll.', c: '#A16207' },
        ].map((o, i) => {
          const on = i === 2 ? others.some((x) => x.id === type) : type === o.id;
          return (
            <button key={o.name} type="button" role="radio" aria-checked={on} onClick={() => setType(o.id)} className={clsx('flex h-[88px] flex-col items-start justify-end gap-px rounded-[18px] px-3 py-2.5 text-left', on ? 'bg-primary text-primary-foreground' : 'bg-surface')}>
              <span aria-hidden className="mb-auto flex h-7 w-7 items-center justify-center rounded-full text-sm" style={{ background: on ? o.c : `${o.c}22`, color: on ? '#0F141B' : o.c }}>
                {o.icon}
              </span>
              <span className="text-[13px] font-semibold">{o.name}</span>
              <span className={clsx('text-[11px]', on ? 'text-white/70' : 'text-muted')}>{o.sub}</span>
            </button>
          );
        })}
      </div>
      {others.some((x) => x.id === type) ? (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Jenis izin">
          {others.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={type === o.id} onClick={() => setType(o.id)} className={clsx('rounded-full px-3 py-1.5 text-xs', type === o.id ? 'bg-hr font-semibold text-white' : 'bg-surface')}>
              {o.name}
            </button>
          ))}
        </div>
      ) : null}

      <section aria-label="Pilih tanggal" className="rounded-[22px] bg-surface p-3.5 shadow-[0_8px_24px_rgb(15_20_27/0.05)]">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" aria-label="Bulan sebelumnya" disabled={offset <= 0} onClick={() => setOffset((x) => x - 1)} className="h-[30px] w-[30px] rounded-full bg-background disabled:opacity-30">
            <IconChevronRight size={16} className="rotate-180" />
          </button>
          <span className="font-semibold" data-testid="leave-month">
            {month ? `${monthName(Number(month.slice(5)))} ${month.slice(0, 4)}` : ''}
          </span>
          <button type="button" aria-label="Bulan berikutnya" onClick={() => setOffset((x) => x + 1)} className="h-[30px] w-[30px] rounded-full bg-background">
            <IconChevronRight size={16} />
          </button>
        </div>
        <div className="mb-0.5 grid grid-cols-7 text-center text-[11px] text-muted">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <span key={i}>{dayName(i)}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">
          {Array.from({ length: offsetCells }, (_, i) => (
            <span key={`e${i}`} />
          ))}
          {first
            ? dates(first, last).map((d) => {
                const sel = lo && hi && d >= lo && d <= hi;
                const edge = d === lo || d === hi;
                const past = d < today;
                return (
                  <button key={d} type="button" disabled={past} onClick={() => pick(d)} aria-label={`${Number(d.slice(8))} ${monthName(Number(d.slice(5, 7)))}${red.has(d) ? ` · ${red.get(d)!.name}` : ''}`} aria-pressed={!!sel} className={clsx('relative flex h-[38px] items-center justify-center', sel && 'bg-accent/25', sel && d === lo && 'rounded-l-full', sel && d === hi && 'rounded-r-full', past && 'opacity-30')} data-testid="leave-day">
                    <span className={clsx('flex h-[34px] w-[34px] items-center justify-center rounded-full text-[13px]', edge && sel ? 'bg-primary font-semibold text-primary-foreground' : red.has(d) ? 'font-semibold text-danger' : !isWork(d) ? 'text-muted' : sel ? 'font-semibold' : '')}>{Number(d.slice(8))}</span>
                    {red.has(d) || busy(d) ? <span aria-hidden className={clsx('absolute bottom-0.5 h-1 w-1 rounded-full', red.has(d) ? 'bg-danger' : 'bg-[#F2B93B]')} /> : null}
                  </button>
                );
              })
            : null}
        </div>
        <div className="mt-2 flex justify-center gap-3 text-[11px] text-muted">
          <span>
            <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-danger align-middle" />
            tanggal merah
          </span>
          <span>
            <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-[#F2B93B] align-middle" />
            rekan juga libur
          </span>
        </div>
      </section>

      <section aria-label="Ringkasan" className="flex flex-col gap-2.5 rounded-[22px] bg-primary p-4 text-primary-foreground" data-testid="leave-summary">
        <p className="text-xs text-white/70">{lo ? `${dayName(weekday(lo))} ${fmtDate(lo, { short: true, today })}${hi && hi !== lo ? ` – ${dayName(weekday(hi))} ${fmtDate(hi, { short: true, today })}` : ''}${from && !to ? ' · ketuk tanggal selesai' : ''}` : 'Belum pilih tanggal'}</p>
        <p className="text-[17px] leading-6 font-medium">{story}</p>
        {after !== null ? (
          <div className="flex items-center gap-2.5">
            <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-white/15">
              <span className="bg-accent" style={{ width: `${(Math.max(0, after) / 12) * 100}%` }} />
              <span className="bg-[repeating-linear-gradient(135deg,#A3D30F88_0_3px,#A3D30F33_3px_6px)]" style={{ width: `${(Math.min(count!.workDays, left) / 12) * 100}%` }} />
            </span>
            <span className={clsx('text-xs whitespace-nowrap', after < 0 ? 'font-semibold text-[#FF8A8A]' : 'text-white/70')}>
              sisa {left} → {after} hari
            </span>
          </div>
        ) : null}
        {notes.length ? <p className="border-t border-white/12 pt-2.5 text-xs leading-[17px] text-[#F2B93B]">Catatan: {notes.join(' · ')}.</p> : null}
      </section>
      <label className="flex h-[46px] items-center gap-2.5 rounded-2xl bg-surface px-3.5">
        <IconPencil size={14} className="text-muted" />
        <input aria-label={`Pesan untuk ${lead}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Pesan untuk ${lead} (boleh dikosongkan)`} className="min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
      </label>
      {submit.error ? (
        <p role="alert" className="rounded-[14px] bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          {(submit.error as Error).message}
        </p>
      ) : null}
      <button type="button" disabled={!lo || submit.isPending} onClick={() => submit.mutate({ leaveTypeId: type, from: lo!, to: hi!, reason: note || undefined }, { onSuccess: onSent })} className={clsx('flex h-14 items-center justify-center gap-2.5 rounded-full text-base font-semibold', lo ? 'bg-accent text-accent-foreground shadow-[0_12px_28px_rgb(125_178_19/0.33)]' : 'bg-border text-muted')}>
        {lo ? `Kirim ke ${lead}` : 'Pilih tanggal dulu'}
      </button>
    </div>
  );
}

// ── Lembur ──────────────────────────────────────────────────────────────────────────────────
function OvertimeForm({ lead, onSent }: { lead: string; onSent: (r: HrRequestRow) => void }) {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const submit = useSubmitOvertime();
  const [date, setDate] = useState('');
  const [start, setStart] = useState('15:00');
  const [end, setEnd] = useState('18:00');
  const [reason, setReason] = useState('');
  const sched = useMySchedule(date || today, date || today);
  const shiftId = (sched.data ?? []).find((x) => x.date === date)?.shiftId;
  const shift = shiftId ? lookups.data?.shifts.find((s) => s.id === shiftId) : null;
  let minutes = hm(end) - hm(start);
  if (minutes <= 0) minutes += 1440;
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-xs text-muted">Lembur di hari apa?</p>
      <DateInput label="Tanggal lembur" value={date} min={today} onChange={setDate} />
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col rounded-2xl bg-surface p-3">
          <span className="text-[11px] text-muted">Mulai</span>
          <input type="time" aria-label="Lembur mulai" value={start} onChange={(e) => setStart(e.target.value)} className="bg-transparent text-[22px] font-light outline-none" />
        </label>
        <label className="flex flex-col rounded-2xl bg-surface p-3">
          <span className="text-[11px] text-muted">Selesai</span>
          <input type="time" aria-label="Lembur selesai" value={end} onChange={(e) => setEnd(e.target.value)} className="bg-transparent text-[22px] font-light outline-none" />
        </label>
      </div>
      <label className="flex flex-col gap-1 rounded-2xl bg-surface p-3 text-xs text-muted">
        Untuk apa?
        <Input aria-label="Untuk apa" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. bantu stok opname" className="h-9 border-0 bg-background" />
        <span className="flex flex-wrap gap-1.5 pt-1">
          {['Bantu stok opname', 'Ramai promo', 'Ganti rekan sakit'].map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)} className="rounded-full bg-background px-2.5 py-1 text-[11.5px] text-foreground">
              {r}
            </button>
          ))}
        </span>
      </label>
      {date ? (
        <p className="rounded-2xl bg-primary px-3.5 py-3 text-[13px] leading-[19px] text-primary-foreground" data-testid="ot-summary">
          Kamu lembur <b>{Math.round((minutes / 60) * 10) / 10} jam</b> {shift ? `setelah shift ${shift.name.toLowerCase()} (${fmtHm(shiftWindow(shift).start)}–${fmtHm(shiftWindow(shift).end)})` : 'di hari libur'}. Jam yang dihitung tetap dari absen kamu nanti, bukan dari pengajuan ini.
        </p>
      ) : null}
      {submit.error ? (
        <p role="alert" className="rounded-[14px] bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          {(submit.error as Error).message}
        </p>
      ) : null}
      <button type="button" disabled={!date || reason.trim().length < 3 || submit.isPending} onClick={() => submit.mutate({ date, start, end, reason }, { onSuccess: onSent })} className={clsx('h-14 rounded-full text-base font-semibold', date && reason.trim().length >= 3 ? 'bg-accent text-accent-foreground shadow-[0_12px_28px_rgb(125_178_19/0.33)]' : 'bg-border text-muted')}>
        Kirim ke {lead}
      </button>
    </div>
  );
}

// ── Tukar shift ─────────────────────────────────────────────────────────────────────────────
function SwapForm({ onSent }: { onSent: (r: HrRequestRow) => void }) {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const me = useMyEmployee();
  const employees = useEmployees();
  const submit = useSubmitSwap();
  const all = useHrRequests({});
  const end = today ? addDays(today, 13) : '';
  const mine = useMySchedule(today ? addDays(today, 1) : '', end);
  const team = useSchedule(today ? addDays(today, 1) : '', end);
  const [date, setDate] = useState<string | null>(null);
  const [mate, setMate] = useState<string | null>(null);
  const shiftBy = new Map((lookups.data?.shifts ?? []).map((s) => [s.id, s]));
  const myShifts = (mine.data ?? []).filter((x) => x.shiftId);
  const chosen = date ?? myShifts[0]?.date ?? null;
  const myShift = chosen ? shiftBy.get(myShifts.find((x) => x.date === chosen)?.shiftId ?? '') : undefined;
  const mates = (employees.data ?? []).filter((e) => e.branchId === me.data?.branchId && e.id !== me.data?.id && e.positionName !== 'Kepala Toko');
  const onLeave = (id: string, d: string) => (all.data ?? []).some((r) => r.employeeId === id && r.kind === 'CUTI' && r.leave && r.status !== 'DITOLAK' && r.leave.from <= d && r.leave.to >= d);
  const options = mates
    .map((e) => {
      const sid = (team.data ?? []).find((x) => x.employeeId === e.id && x.date === chosen)?.shiftId ?? null;
      const s = sid ? shiftBy.get(sid) : undefined;
      const why = chosen && onLeave(e.id, chosen) ? 'Sedang cuti' : s && myShift && s.id === myShift.id ? `${s.name} juga — shift sama` : s && e.positionName !== me.data?.positionName ? `${e.positionName} — beda jabatan` : null;
      return { e, s, why, ok: !why };
    })
    .sort((a, b) => Number(b.ok) - Number(a.ok));
  const picked = options.find((o) => o.e.id === mate);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="mb-1.5 text-xs text-muted">Shift kamu yang mau ditukar</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="radiogroup" aria-label="Shift yang ditukar">
          {myShifts.slice(0, 8).map((x) => {
            const s = shiftBy.get(x.shiftId!)!;
            const on = x.date === chosen;
            return (
              <button key={x.date} type="button" role="radio" aria-checked={on} onClick={() => (setDate(x.date), setMate(null))} className={clsx('flex shrink-0 flex-col items-start rounded-2xl px-3 py-2 text-left', on ? 'bg-primary text-primary-foreground' : 'bg-surface')}>
                <span className={clsx('text-[11px]', on ? 'text-white/70' : 'text-muted')}>
                  {dayName(weekday(x.date))} {Number(x.date.slice(8))}
                </span>
                <span className="text-[13px] font-semibold">{s.name}</span>
                <span className="font-mono text-[10.5px] opacity-70">
                  {s.start.slice(0, 2)}–{s.end.slice(0, 2)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs text-muted">Tukar dengan siapa?</p>
        <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Rekan">
          {options.slice(0, 6).map((o) => (
            <button key={o.e.id} type="button" role="radio" aria-checked={mate === o.e.id} disabled={!!o.why} onClick={() => setMate(o.e.id)} className={clsx('flex items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 text-left disabled:opacity-45', mate === o.e.id && 'shadow-[0_0_0_2px_var(--color-ai)]')}>
              <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold" style={{ background: avatarColor(o.e.name) }}>
                {initialsOf(o.e.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{o.e.name}</span>
                <span className={clsx('block text-xs', o.why ? 'text-muted' : 'text-success')}>{o.why ?? (o.s ? `${o.s.name} ${o.s.start.slice(0, 2)}–${o.s.end.slice(0, 2)} · ${o.e.positionName.toLowerCase()} juga — cocok` : 'Libur — kamu yang libur, dia masuk')}</span>
              </span>
              <span aria-hidden className={clsx('flex h-[22px] w-[22px] items-center justify-center rounded-full', mate === o.e.id ? 'bg-ai' : 'border-2 border-border')}>
                {mate === o.e.id ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
              </span>
            </button>
          ))}
        </div>
      </div>
      {picked && myShift ? (
        <section className="flex flex-col gap-2.5 rounded-[20px] bg-primary px-4 py-3.5 text-primary-foreground" data-testid="swap-summary">
          <div className="flex items-center gap-2.5 text-center">
            <span className="flex-1">
              <span className="block text-[11px] text-white/60">Kamu jadi</span>
              <span className="block font-semibold">{picked.s ? `${picked.s.name} ${picked.s.start.slice(0, 2)}–${picked.s.end.slice(0, 2)}` : 'Libur'}</span>
            </span>
            <span aria-hidden className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-ai">
              <IconSwap size={16} />
            </span>
            <span className="flex-1">
              <span className="block text-[11px] text-white/60">{picked.e.name.split(' ')[0]} jadi</span>
              <span className="block font-semibold">
                {myShift.name} {myShift.start.slice(0, 2)}–{myShift.end.slice(0, 2)}
              </span>
            </span>
          </div>
          <p className="text-[12.5px] leading-[18px] text-white/75">{picked.e.name.split(' ')[0]} perlu setuju dulu, lalu atasan. Kalau sampai sehari sebelumnya belum dijawab, jadwal tetap seperti semula.</p>
        </section>
      ) : null}
      {submit.error ? (
        <p role="alert" className="rounded-[14px] bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          {(submit.error as Error).message}
        </p>
      ) : null}
      <button type="button" disabled={!picked || !chosen || submit.isPending} onClick={() => submit.mutate({ date: chosen!, withEmployeeId: picked!.e.id }, { onSuccess: onSent })} className={clsx('h-14 rounded-full text-base font-semibold', picked ? 'bg-accent text-accent-foreground shadow-[0_12px_28px_rgb(125_178_19/0.33)]' : 'bg-border text-muted')}>
        {picked ? `Kirim ke ${picked.e.name.split(' ')[0]}` : 'Pilih rekan dulu'}
      </button>
    </div>
  );
}

// ── Koreksi ─────────────────────────────────────────────────────────────────────────────────
function CorrectionList() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const days = useMyDays(today ? addDays(today, -30) : '', today ? addDays(today, -1) : '');
  const reqs = useMyRequests();
  const pending = new Set((reqs.data ?? []).filter((r) => r.kind === 'KOREKSI' && r.status === 'MENUNGGU').map((r) => r.correction!.date));
  const problems = (days.data ?? []).filter((d) => (d.status === 'LUPA_PULANG' || d.status === 'ALPA') && !pending.has(d.date)).reverse();
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-muted">Absen yang perlu dibereskan dalam 30 hari terakhir:</p>
      {problems.length === 0 ? <p className="rounded-2xl bg-surface px-3.5 py-3 text-sm">Tidak ada yang perlu dibereskan.</p> : null}
      {problems.map((d) => (
        <Link key={d.date} href="/absensi/riwayat" className="flex items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 shadow-[inset_3px_0_0_var(--color-danger)]">
          <span className="w-11">
            <span className="block text-[11px] text-muted">{dayName(weekday(d.date))}</span>
            <span className="block font-semibold">{Number(d.date.slice(8))}</span>
          </span>
          <span className="flex-1 text-[13px] font-semibold text-danger">{d.status === 'LUPA_PULANG' ? 'Lupa absen pulang' : 'Tidak ada absen'}</span>
          <span className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">Bereskan</span>
        </Link>
      ))}
    </div>
  );
}

// ── Pengajuanku ─────────────────────────────────────────────────────────────────────────────
function MyRequests() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const reqs = useMyRequests();
  const employees = useEmployees();
  const colleague = useColleagueDecide();
  const list = (reqs.data ?? []).slice(0, 6);
  if (!list.length) return null;
  const tone = { MENUNGGU: 'bg-warning-soft text-warning', DISETUJUI: 'bg-success-soft text-success', DITOLAK: 'bg-danger-soft text-danger', DIBATALKAN: 'bg-surface-2 text-muted' } as const;
  return (
    <section aria-label="Pengajuanku" className="flex flex-col gap-2">
      <p className="mt-1 text-sm font-semibold">Pengajuanku</p>
      {list.map((r) => {
        const who = r.waitingFor ? (r.waitingFor.role === 'HR' ? 'HR' : r.waitingFor.role === 'REKAN' ? ((employees.data ?? []).find((e) => e.id === r.waitingFor!.approverId)?.name.split(' ')[0] ?? 'rekan') : 'atasan') : null;
        const what = r.leave
          ? `${fmtDate(r.leave.from, { short: true, today })}${r.leave.to !== r.leave.from ? ` – ${fmtDate(r.leave.to, { short: true, today })}` : ''} · ${r.leave.days} hari`
          : r.overtime
            ? `${fmtDate(r.overtime.date, { short: true, today })} · ${r.overtime.start.replace(':', '.')}–${r.overtime.end.replace(':', '.')}`
            : r.swap
              ? `${fmtDate(r.swap.date, { short: true, today })} · dengan ${(employees.data ?? []).find((e) => e.id === r.swap!.withEmployeeId)?.name.split(' ')[0] ?? ''}`
              : r.correction
                ? `${fmtDate(r.correction.date, { short: true, today })} · ${r.correction.kind === 'OUT' ? 'pulang' : 'masuk'} ${r.correction.time.replace(':', '.')}`
                : r.data
                  ? `${r.data.field}`
                  : '';
        const rejected = r.steps.find((s) => s.decision === 'TOLAK');
        return (
          <div key={r.id} className="rounded-2xl bg-surface px-3.5 py-2.5" data-testid="my-request">
            <div className="flex items-center gap-2">
              <span className="flex-1 font-semibold">{LABEL[r.kind]}</span>
              <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold', tone[r.status])}>{r.status === 'MENUNGGU' ? `Menunggu ${who}` : r.status === 'DISETUJUI' ? 'Disetujui' : r.status === 'DITOLAK' ? 'Ditolak' : 'Dibatalkan'}</span>
            </div>
            <p className="text-xs text-muted">{what}</p>
            {rejected?.note ? <p className="mt-1 text-xs text-danger">“{rejected.note}”</p> : null}
            {r.waitingFor?.role === 'REKAN' ? (
              <button type="button" onClick={() => colleague.mutate({ id: r.id, decision: 'SETUJU' })} className="mt-1.5 rounded-full bg-ai-soft px-2.5 py-1 text-[11px] font-semibold text-ai-ink">
                Pratinjau: setujui sebagai {who}
              </button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

function dates(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
function addMonths(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
