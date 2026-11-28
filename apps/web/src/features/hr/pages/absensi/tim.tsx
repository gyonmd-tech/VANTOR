'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { weekday, type HrDayStatus } from '@vantor/contracts';
import { DayStatusPill, StackBar } from '../../ui';
import { useDecide, useEmployees, useHrLookups, useMyTeam, type HrRequestRow } from '../../data';
import { avatarColor, dayName, fmtDate, initialsOf } from '../../format';
import { PhoneScreen } from './shell';

const GROUP: Record<HrDayStatus, 'in' | 'late' | 'wait' | 'off' | 'bad'> = {
  HADIR: 'in',
  BERLANGSUNG: 'in',
  PULANG_CEPAT: 'in',
  TERLAMBAT: 'late',
  BELUM_ABSEN: 'wait',
  BELUM_MULAI: 'wait',
  LUPA_PULANG: 'bad',
  ALPA: 'bad',
  CUTI: 'off',
  SAKIT: 'off',
  IZIN: 'off',
  LIBUR: 'off',
};
const KIND: Record<HrRequestRow['kind'], string> = { CUTI: 'Cuti', LEMBUR: 'Lembur', TUKAR: 'Tukar shift', KOREKSI: 'Koreksi absen', DATA: 'Ubah data', PINJAMAN: 'Kasbon & pinjaman', TUNDA: 'Tunda cicilan' };

export function TimView() {
  const team = useMyTeam();
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const [notice, setNotice] = useState<string | null>(null);
  const t = team.data;
  const dayOf = new Map((t?.today ?? []).map((d) => [d.employeeId, d]));
  const count = (g: string) => (t?.today ?? []).filter((d) => GROUP[d.status] === g).length;
  const order = { bad: 0, late: 1, wait: 2, in: 3, off: 4 } as const;
  const members = [...(t?.members ?? [])].sort((a, b) => order[GROUP[dayOf.get(a.id)?.status ?? 'LIBUR']] - order[GROUP[dayOf.get(b.id)?.status ?? 'LIBUR']] || a.name.localeCompare(b.name));
  const lead = t?.members[0]?.supervisorName ?? '';
  return (
    <PhoneScreen tint="#FFF1D6" label="Tim saya">
      <header>
        <p className="text-xs text-muted">Pratinjau sebagai atasan · {lead}</p>
        <h1 className="text-[22px] leading-7 font-semibold">Tim saya hari ini</h1>
      </header>
      {!t ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <>
          <section aria-label="Ringkasan tim" className="flex flex-col gap-2.5 rounded-[22px] bg-primary p-4 text-primary-foreground" data-testid="team-summary">
            <p className="text-[17px] leading-6 font-medium">
              {count('in') + count('late')} dari {t.members.length - count('off')} orang sudah masuk
              {count('late') ? `, ${count('late')} terlambat` : ''}
              {count('bad') ? `, ${count('bad')} perlu dicek` : ''}.
            </p>
            <StackBar
              height={8}
              parts={[
                { label: 'Masuk', value: count('in'), color: '#A3D30F' },
                { label: 'Terlambat', value: count('late'), color: '#F2B93B' },
                { label: 'Belum', value: count('wait'), color: 'rgb(255 255 255 / 0.25)' },
                { label: 'Perlu dicek', value: count('bad'), color: '#FF8A8A' },
                { label: 'Libur/cuti', value: count('off'), color: 'rgb(255 255 255 / 0.1)' },
              ]}
            />
            <p className="text-xs text-white/70">
              {count('wait')} belum absen · {count('off')} libur atau cuti
            </p>
          </section>

          {notice ? (
            <p role="status" className="rounded-2xl bg-success-soft px-3.5 py-2.5 text-[13px] text-success">
              {notice}
            </p>
          ) : null}

          <section aria-label="Menunggu persetujuan" className="flex flex-col gap-2">
            <p className="text-sm font-semibold">
              Menunggu kamu <span className="ml-1 rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{t.waiting.length}</span>
            </p>
            {t.waiting.length === 0 ? <p className="rounded-2xl bg-surface px-3.5 py-3 text-sm text-muted">Semua sudah dijawab.</p> : null}
            {t.waiting.map((r) => (
              <Approval key={r.id} r={r} today={today} onDone={setNotice} />
            ))}
          </section>

          <section aria-label="Anggota tim" className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold">Anggota tim</p>
            <div className="divide-y divide-border overflow-hidden rounded-[20px] bg-surface">
              {members.map((e) => {
                const d = dayOf.get(e.id);
                return (
                  <div key={e.id} className="flex items-center gap-3 px-3.5 py-2.5" data-testid="team-member">
                    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold" style={{ background: avatarColor(e.name) }}>
                      {initialsOf(e.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{e.name}</span>
                      <span className="block text-xs text-muted">
                        {e.positionName}
                        {d?.inAt ? ` · masuk ${d.inAt.slice(11, 16).replace(':', '.')}` : ''}
                      </span>
                    </span>
                    {d ? <DayStatusPill status={d.status} lateMinutes={d.lateMinutes} /> : null}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </PhoneScreen>
  );
}

function Approval({ r, today, onDone }: { r: HrRequestRow; today: string; onDone: (m: string) => void }) {
  const decide = useDecide();
  const employees = useEmployees();
  const lookups = useHrLookups();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const first = r.employeeName.split(' ')[0];
  const lt = r.leave ? lookups.data?.leaveTypes.find((t) => t.id === r.leave!.leaveTypeId) : null;
  const what = r.leave
    ? `${lt?.name ?? 'Cuti'} ${r.leave.days} hari · ${dayName(weekday(r.leave.from))} ${fmtDate(r.leave.from, { short: true, today })}${r.leave.to !== r.leave.from ? ` – ${dayName(weekday(r.leave.to))} ${fmtDate(r.leave.to, { short: true, today })}` : ''}`
    : r.overtime
      ? `${fmtDate(r.overtime.date, { short: true, today })} · ${r.overtime.start.replace(':', '.')}–${r.overtime.end.replace(':', '.')} (${Math.round((r.overtime.minutes / 60) * 10) / 10} jam)`
      : r.swap
        ? `${fmtDate(r.swap.date, { short: true, today })} · tukar dengan ${(employees.data ?? []).find((e) => e.id === r.swap!.withEmployeeId)?.name ?? ''} (sudah setuju)`
        : r.correction
          ? `${fmtDate(r.correction.date, { short: true, today })} · absen ${r.correction.kind === 'OUT' ? 'pulang' : 'masuk'} ${r.correction.time.replace(':', '.')}`
          : r.loan
            ? `${r.loan.kind === 'KASBON' ? 'Kasbon' : 'Pinjaman'} Rp ${Number(r.loan.amount).toLocaleString('id-ID')}${r.loan.kind === 'PINJAMAN' ? ` · ${r.loan.tenor} bulan` : ' · potong gaji berikutnya'}${r.reason ? ` · ${r.reason}` : ''}`
            : r.deferral
              ? `Tunda cicilan ${r.deferral.months} bulan mulai ${r.deferral.fromMonth}${r.reason ? ` · ${r.reason}` : ''}`
              : '';
  const next = r.steps.slice(r.steps.indexOf(r.waitingFor!) + 1).some((s) => s.role === 'HR');
  // mutateAsync, not mutate's onSuccess: the card leaves the list (unmounts) once decided, and
  // React Query skips a per-call onSuccess after unmount — the confirmation would never show.
  const done = (ok: boolean) => onDone(ok ? `${KIND[r.kind]} ${first} disetujui${next ? ' — diteruskan ke HR.' : '.'}` : `${KIND[r.kind]} ${first} ditolak. ${first} dapat pemberitahuan beserta alasannya.`);
  return (
    <article className="flex flex-col gap-2 rounded-[20px] bg-surface p-3.5 shadow-[0_8px_24px_rgb(15_20_27/0.05)]" data-testid="approval">
      <div className="flex items-center gap-2.5">
        <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold" style={{ background: avatarColor(r.employeeName) }}>
          {initialsOf(r.employeeName)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{r.employeeName}</span>
          <span className="block text-xs text-muted">{r.employeeJob}</span>
        </span>
        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">{KIND[r.kind]}</span>
      </div>
      <p className="text-[13.5px]">{what}</p>
      {r.reason ? <p className="rounded-xl bg-background px-3 py-2 text-xs text-muted">“{r.reason}”</p> : null}
      {next ? <p className="text-[11px] text-muted">Setelah kamu setujui, diteruskan ke HR.</p> : null}
      {decide.error ? (
        <p role="alert" className="text-xs text-danger">
          {(decide.error as Error).message}
        </p>
      ) : null}
      {rejecting ? (
        <div className="flex flex-col gap-2">
          <input autoFocus aria-label="Alasan menolak" value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Alasan untuk ${first} (wajib)`} className="h-10 rounded-xl bg-background px-3 text-[13px] outline-none focus:shadow-[0_0_0_2px_var(--color-ai)]" />
          <div className="flex flex-wrap gap-1.5">
            {['Toko sedang ramai', 'Sudah banyak yang libur', 'Ajukan tanggal lain ya'].map((x) => (
              <button key={x} type="button" onClick={() => setNote(x)} className="rounded-full bg-background px-2.5 py-1 text-[11.5px]">
                {x}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setRejecting(false)} className="h-10 flex-1 rounded-full bg-background text-[13px]">
              Batal
            </button>
            <button
              type="button"
              disabled={!note.trim() || decide.isPending}
              onClick={() =>
                void decide.mutateAsync({ id: r.id, as: 'ATASAN', input: { decision: 'TOLAK', note } }).then(
                  () => done(false),
                  () => undefined,
                )
              }
              className="h-10 flex-1 rounded-full bg-danger text-[13px] font-semibold text-white disabled:opacity-40"
            >
              Tolak
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={() => setRejecting(true)} className={clsx('h-10 flex-1 rounded-full bg-background text-[13px] font-semibold')}>
            Tolak
          </button>
          <button
            type="button"
            disabled={decide.isPending}
            onClick={() =>
              void decide.mutateAsync({ id: r.id, as: 'ATASAN', input: { decision: 'SETUJU' } }).then(
                () => done(true),
                () => undefined,
              )
            }
            className="h-10 flex-[1.4] rounded-full bg-accent text-[13px] font-semibold text-accent-foreground"
          >
            Setujui
          </button>
        </div>
      )}
    </article>
  );
}
