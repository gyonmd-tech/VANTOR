'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { addDays, fmtHm, hm, shiftWindow, weekday, type AttendanceDayDto } from '@vantor/contracts';
import { useHrLookups, useMyDays, useMyEmployee, useMyRequests, useSubmitCorrection } from '../../data';
import { dayName, fmtDate, monthName } from '../../format';
import { BackHeader, PhoneScreen } from './shell';
import { IconChevronRight } from '@/components/icons';

const COLOR: Partial<Record<AttendanceDayDto['status'], string>> = { HADIR: '#7DB213', BERLANGSUNG: '#7DB213', TERLAMBAT: '#F2B93B', PULANG_CEPAT: '#F2B93B', CUTI: '#2F6FE4', SAKIT: '#2F6FE4', IZIN: '#2F6FE4', ALPA: '#C0392B', LIBUR: 'var(--color-surface-2)' };
/** Day numbers on the blue and red cells need light text to stay readable (WCAG AA). */
const LIGHT_TEXT = new Set<AttendanceDayDto['status']>(['CUTI', 'SAKIT', 'IZIN', 'ALPA']);
const REASONS = ['Lupa', 'HP mati', 'Sinyal hilang', 'Mesin rusak'];

export function RiwayatView() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const me = useMyEmployee();
  const reqs = useMyRequests();
  const submit = useSubmitCorrection();
  const [offset, setOffset] = useState(0);
  const month = today ? addMonths(today.slice(0, 7), offset) : '';
  const first = month ? `${month}-01` : '';
  const last = month ? addDays(`${addMonths(month, 1)}-01`, -1) : '';
  const days = useMyDays(first, last);
  const [fixing, setFixing] = useState<AttendanceDayDto | null>(null);
  const [time, setTime] = useState(0);
  const [why, setWhy] = useState('Lupa');
  const [sent, setSent] = useState<string | null>(null);
  const shiftBy = new Map((lookups.data?.shifts ?? []).map((s) => [s.id, s]));
  const all = days.data ?? [];
  const past = all.filter((d) => d.date <= today);
  const worked = past.filter((d) => ['HADIR', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG', 'BERLANGSUNG'].includes(d.status));
  const onTime = worked.filter((d) => !d.lateMinutes).length;
  const pendingFix = (date: string) => (reqs.data ?? []).find((r) => r.kind === 'KOREKSI' && r.correction?.date === date && r.status === 'MENUNGGU');
  const toFix = past.filter((d) => (d.status === 'LUPA_PULANG' || d.status === 'ALPA') && !pendingFix(d.date) && d.date !== today);
  const lead = me.data?.supervisorName ? `Bu ${me.data.supervisorName.split(' ')[0]}` : 'atasan';
  const lead2 = me.data?.supervisorName?.split(' ')[0] ?? 'atasan';
  const offsetCells = first ? weekday(first) : 0;
  const hhmm = (iso: string | null) => (iso ? iso.slice(11, 16).replace(':', '.') : null);

  const open = (d: AttendanceDayDto) => {
    const sh = d.shiftId ? shiftBy.get(d.shiftId) : null;
    setTime(sh ? shiftWindow(sh).end + 5 : 17 * 60);
    setWhy('Lupa');
    setFixing(d);
  };

  return (
    <PhoneScreen label="Riwayat absen">
      <BackHeader title="Absen kamu" sub={month ? `${monthName(Number(month.slice(5)))} ${month.slice(0, 4)}` : ''} />
      <section className="flex flex-col gap-3 rounded-[22px] bg-surface p-4 shadow-[0_8px_24px_rgb(15_20_27/0.05)]" aria-label="Ringkasan bulan">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Bulan sebelumnya" onClick={() => setOffset((x) => x - 1)} className="h-7 w-7 rounded-full bg-background">
            <IconChevronRight size={16} className="rotate-180" />
          </button>
          <p className="flex-1 text-[15px] leading-[22px] font-medium" data-testid="month-summary">
            {worked.length ? (
              <>
                {offset === 0 ? 'Bulan ini' : 'Bulan itu'} kamu{' '}
                <b>
                  tepat waktu {onTime} dari {worked.length} hari
                </b>
                . {toFix.length ? <span className="font-semibold text-danger">Ada {toFix.length} hal yang perlu dibereskan.</span> : 'Semua beres.'}
              </>
            ) : (
              'Belum ada absen di bulan ini.'
            )}
          </p>
          <button type="button" aria-label="Bulan berikutnya" disabled={offset >= 0} onClick={() => setOffset((x) => x + 1)} className="h-7 w-7 rounded-full bg-background disabled:opacity-30">
            <IconChevronRight size={16} />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <span key={i}>{dayName(i)}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1" role="img" aria-label="Kalender absen bulan ini">
          {Array.from({ length: offsetCells }, (_, i) => (
            <span key={`x${i}`} />
          ))}
          {all.map((d) => {
            const future = d.date > today;
            const fix = d.status === 'LUPA_PULANG' && !pendingFix(d.date);
            const waiting = !!pendingFix(d.date);
            return (
              <span
                key={d.date}
                title={`${Number(d.date.slice(8))} · ${d.status.toLowerCase().replace('_', ' ')}`}
                className={clsx('flex h-[26px] items-center justify-center rounded-md text-[10px] font-bold', d.date === today && 'ring-2 ring-primary', fix && 'text-danger shadow-[inset_0_0_0_1.5px_var(--color-danger)]', waiting && 'bg-ai-soft text-ai-ink')}
                style={future || fix || waiting ? { background: future ? 'var(--color-background)' : undefined, color: future ? 'var(--color-muted)' : undefined, fontWeight: future ? 500 : undefined } : { background: COLOR[d.status] ?? 'var(--color-surface-2)', color: LIGHT_TEXT.has(d.status) ? '#fff' : undefined }}
              >
                {fix ? '!' : waiting ? '…' : Number(d.date.slice(8))}
              </span>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-muted">
          {[
            ['#7DB213', 'tepat'],
            ['#F2B93B', 'telat'],
            ['#2F6FE4', 'cuti'],
            ['var(--color-surface-2)', 'libur'],
          ].map(([c, l]) => (
            <span key={l} className="flex items-center gap-1">
              <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: c }} />
              {l}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-sm shadow-[inset_0_0_0_1.5px_var(--color-danger)]" />
            perlu dibereskan
          </span>
        </div>
      </section>

      {sent ? (
        <p role="status" className="rounded-[14px] bg-success-soft px-3.5 py-2.5 text-[13px] text-success">
          {sent}
        </p>
      ) : null}

      <ul className="flex flex-col gap-1.5" data-testid="day-list">
        {past
          .filter((d) => d.status !== 'LIBUR')
          .slice()
          .reverse()
          .map((d) => {
            const waiting = pendingFix(d.date);
            const needs = (d.status === 'LUPA_PULANG' || d.status === 'ALPA') && !waiting && d.date !== today;
            const live = d.status === 'BERLANGSUNG';
            return (
              <li key={d.date} className={clsx('flex items-center gap-3 rounded-2xl bg-surface px-3 py-2.5', needs && 'shadow-[inset_3px_0_0_var(--color-danger)]', waiting && 'shadow-[inset_3px_0_0_var(--color-ai)]')} data-testid="history-row">
                <span className="w-11">
                  <span className="block text-[11px] text-muted">{dayName(weekday(d.date))}</span>
                  <span className="block text-base font-semibold">{Number(d.date.slice(8))}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="tabular flex items-center gap-1.5 font-semibold">
                    {hhmm(d.inAt) ?? '—'}
                    <span className="font-normal text-muted">→</span>
                    <span className={clsx(needs && 'text-danger', live && 'text-[13px] font-medium text-success')}>{live ? 'sedang kerja' : waiting ? fmtHm(hm(waiting.correction!.time)) : (hhmm(d.outAt) ?? '— ?')}</span>
                  </span>
                  <span className={clsx('block text-xs', needs ? 'font-semibold text-danger' : waiting ? 'font-medium text-ai-ink' : d.lateMinutes ? 'text-warning' : 'text-muted')}>{waiting ? `Koreksi dikirim · menunggu ${lead}` : d.status === 'LUPA_PULANG' ? 'Lupa absen pulang' : d.status === 'ALPA' ? 'Tidak ada absen' : d.lateMinutes ? `Telat ${d.lateMinutes} menit` : live ? 'Hari ini' : ['CUTI', 'SAKIT', 'IZIN'].includes(d.status) ? 'Cuti' : 'Tepat waktu'}</span>
                </span>
                {needs ? (
                  <button type="button" onClick={() => open(d)} className="h-8 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground">
                    Bereskan
                  </button>
                ) : null}
              </li>
            );
          })}
      </ul>

      {fixing ? (
        <>
          <div aria-hidden className="absolute inset-0 rounded-panel bg-primary/40" onClick={() => setFixing(null)} />
          <div role="dialog" aria-modal="true" aria-label="Ajukan koreksi" className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3.5 rounded-t-[28px] bg-surface px-5 pt-3 pb-6 shadow-[0_-12px_40px_rgb(15_20_27/0.2)]">
            <span aria-hidden className="h-1 w-10 self-center rounded-full bg-border" />
            <div>
              <p className="text-xs text-muted">
                {dayName(weekday(fixing.date))}, {fmtDate(fixing.date, { short: true, today })}
                {fixing.shiftId ? ` · shift ${shiftBy.get(fixing.shiftId)?.name.toLowerCase()}` : ''}
              </p>
              <p className="text-xl font-semibold">{fixing.status === 'ALPA' ? 'Tidak ada absen hari itu?' : 'Lupa absen pulang?'}</p>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl bg-background p-3.5">
              <span className="flex-1 text-[13px] text-muted">Kamu pulang jam berapa?</span>
              <button type="button" aria-label="Kurangi 5 menit" onClick={() => setTime((t) => t - 5)} className="h-9 w-9 rounded-full bg-surface text-lg">
                −
              </button>
              <span className="tabular w-[84px] text-center text-[26px] font-light" data-testid="fix-time">
                {fmtHm(time)}
              </span>
              <button type="button" aria-label="Tambah 5 menit" onClick={() => setTime((t) => t + 5)} className="h-9 w-9 rounded-full bg-surface text-lg">
                +
              </button>
            </div>
            <div>
              <p className="mb-1.5 text-xs text-muted">Kenapa?</p>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Alasan">
                {REASONS.map((r) => (
                  <button key={r} type="button" role="radio" aria-checked={why === r} onClick={() => setWhy(r)} className={clsx('h-[34px] rounded-full px-3.5 text-[13px]', why === r ? 'bg-primary font-semibold text-primary-foreground' : 'border border-border bg-surface')}>
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <p className="rounded-xl bg-success-soft px-3 py-2 text-[12.5px] leading-[18px] text-success">Koreksi dicek {lead}. Jam yang kamu isi tetap tercatat sebagai koreksi, bukan absen asli.</p>
            {submit.error ? <p className="text-xs text-danger">{(submit.error as Error).message}</p> : null}
            <button type="button" disabled={submit.isPending} onClick={() => submit.mutate({ date: fixing.date, kind: fixing.status === 'ALPA' ? 'IN' : 'OUT', time: fmtHm(((time % 1440) + 1440) % 1440).replace('.', ':'), why }, { onSuccess: () => (setFixing(null), setSent(`Koreksi ${fmtDate(fixing.date, { short: true, today })} terkirim ke ${lead2}. Biasanya dijawab dalam 1 hari.`)) })} className="h-[54px] rounded-full bg-accent text-base font-semibold text-accent-foreground shadow-[0_12px_28px_rgb(125_178_19/0.33)]">
              Kirim ke {lead}
            </button>
          </div>
        </>
      ) : null}
    </PhoneScreen>
  );
}

function addMonths(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
