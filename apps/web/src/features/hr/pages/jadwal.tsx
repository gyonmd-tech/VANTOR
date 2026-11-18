'use client';

import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { addDays, shiftWindow, weekday, type ShiftDto } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { useCopyWeek, useEmployees, useHrLookups, useHrRequests, usePublishSchedule, useSchedule, useScheduleDraft, useSetShift, type EmployeeRow } from '../data';
import { useHrDataSource } from '../preview';
import { avatarColor, dayName, fmtDate, initialsOf } from '../format';
import { KpiTile, PreviewBanner } from '../ui';

/** Staffing need per store (by branch code) for the morning (P) and afternoon (S) shifts. */
const NEED: Record<string, { P: number; S: number }> = { 'TK-BKS': { P: 3, S: 2 }, 'TK-CBT': { P: 5, S: 5 } };
const HOURS = Array.from({ length: 15 }, (_, i) => 7 + i);

type Conflict = { employeeId: string; date: string | null; kind: 'ISTIRAHAT' | 'JAM' | 'CUTI'; text: string };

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
          if (rest < 11 * 60) conflicts.push({ employeeId: e.id, date: d, kind: 'ISTIRAHAT', text: `Istirahat ${Math.round(rest / 60)} jam (min. 11) setelah shift ${prev.name.toLowerCase()}` });
        }
        if (leaveAt(e.id, d)) conflicts.push({ employeeId: e.id, date: d, kind: 'CUTI', text: 'Dijadwalkan padahal cutinya sudah disetujui' });
      }
    }
    hoursOf.set(e.id, Math.round(mins / 60));
    if (mins > 40 * 60) conflicts.push({ employeeId: e.id, date: null, kind: 'JAM', text: `${Math.round(mins / 60)} jam minggu ini — melebihi 40 jam` });
  }
  const conflictAt = (id: string, d: string) => conflicts.find((c) => c.employeeId === id && c.date === d);
  const need = branchRow ? NEED[branchRow.code] : undefined;
  const count = (d: string, code: string) => team.filter((e) => shiftAt(e.id, d)?.code === code && !leaveAt(e.id, d)).length;
  const gaps = need ? days.reduce((a, d) => a + Math.max(0, need.P - count(d, 'P')) + Math.max(0, need.S - count(d, 'S')), 0) : 0;
  const slots = need ? 7 * (need.P + need.S) : 0;
  const totalHours = [...hoursOf.values()].reduce((a, b) => a + b, 0);
  const budget = Math.max(40, team.length * 40);
  const usedShifts = (L?.shifts ?? []).filter((s) => !s.overtime).map((s) => ({ s, n: team.reduce((a, e) => a + days.filter((d) => shiftAt(e.id, d)?.id === s.id).length, 0) }));
  const waitingSwaps = (reqs.data ?? []).filter((r) => r.kind === 'TUKAR' && r.status === 'MENUNGGU' && team.some((e) => e.id === r.employeeId));

  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 3500);
  };
  const assign = (e: EmployeeRow, d: string, shiftId: string | null) => {
    setOpenCell(null);
    setShift.mutate({ employeeId: e.id, date: d, shiftId });
  };

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Jadwal</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Jadwal shift</h1>
        </div>
        {fromApi ? null : <PreviewBanner />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Dropdown variant="filter" prefix="Tim" label="Pilih tim" value={branch} onChange={(v) => setBranch(v)} options={(L?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))} />
        <span className="flex h-9 items-center gap-1 rounded-full bg-surface px-1">
          <button type="button" aria-label="Minggu sebelumnya" onClick={() => setOffset((o) => o - 1)} className="h-7 w-7 rounded-full text-muted hover:bg-surface-2">
            ‹
          </button>
          <span className="px-1 text-[13px] font-semibold" data-testid="week-label">
            {monday ? `${fmtDate(monday, { short: true, today })} – ${fmtDate(addDays(monday, 6))}` : '—'}
          </span>
          <button type="button" aria-label="Minggu berikutnya" onClick={() => setOffset((o) => o + 1)} className="h-7 w-7 rounded-full text-muted hover:bg-surface-2">
            ›
          </button>
        </span>
        {draft.data?.changes.length ? (
          <span className="flex h-9 items-center gap-1.5 rounded-full bg-warning-soft px-3 text-xs font-semibold text-warning" data-testid="draft-badge">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-warning" />
            Draf · {draft.data.changes.length} perubahan belum terbit
          </span>
        ) : draft.data?.publishedAt ? (
          <span className="flex h-9 items-center gap-1.5 rounded-full bg-success-soft px-3 text-xs font-semibold text-success">Sudah terbit — karyawan bisa melihat</span>
        ) : null}
        <span className="flex-1" />
        <Button variant="secondary" size="sm" onClick={() => copy.mutate({ from: addDays(monday, -7), to: monday, ids: team.map((e) => e.id) })}>
          Salin minggu lalu
        </Button>
        <Button size="sm" className="bg-ai text-ai-foreground" onClick={() => flash('Isi otomatis memakai Asisten AI — tersambung setelah backend jadwal siap.')}>
          ✦ Isi otomatis
        </Button>
        <Button size="sm" disabled={!draft.data?.changes.length} onClick={() => publish.mutate(undefined, { onSuccess: () => flash('Jadwal diterbitkan. Karyawan mendapat notifikasi di HP.') })}>
          Terbitkan
        </Button>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile tone="ink" label="Jam terjadwal" value={totalHours} unit={`jam · ${team.length} orang`} chart={<div className="h-2 overflow-hidden rounded-full bg-white/15"><div className="h-2 bg-accent" style={{ width: `${Math.min(100, (totalHours / budget) * 100)}%` }} /></div>} />
        <KpiTile tone="green" label="Cakupan kebutuhan" value={need ? `${Math.round(((slots - gaps) / slots) * 100)}%` : '—'} footer={need ? `${gaps} slot kurang` : 'kebutuhan staf belum diatur untuk tim ini'} />
        <KpiTile tone="red" label="Pelanggaran aturan" value={conflicts.length} footer="istirahat 11 jam · 40 jam/minggu · cuti" />
        <KpiTile tone="hr" label="Lembur direncanakan" value={0} unit="jam" footer="lembur diajukan dari HP karyawan" />
        <KpiTile tone="blue" label="Permintaan karyawan" value={waitingSwaps.length} footer="tukar shift menunggu" />
      </div>

      {notice ? (
        <p role="status" className="rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
          {notice}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-col gap-3 2xl:flex-row">
        <section aria-label="Jadwal mingguan" className="min-w-0 flex-1 overflow-x-auto rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]">
          <table className="w-full min-w-[920px] border-separate border-spacing-0 text-[12px]">
            <thead>
              <tr className="bg-surface-2 text-[11px] text-muted">
                <th className="w-[190px] px-3.5 py-2 text-left font-semibold">KARYAWAN · JAM/MGG</th>
                {days.map((d) => {
                  const h = holiday(d);
                  return (
                    <th key={d} className={clsx('px-2 py-2 text-left font-normal', d === today && 'bg-lime-tint text-foreground')}>
                      <span className="block font-semibold text-foreground">
                        {dayName(weekday(d))} <span className={clsx(d === today && 'rounded-full bg-primary px-1.5 text-primary-foreground')}>{Number(d.slice(8))}</span>
                      </span>
                      <span className={clsx('block min-h-[13px] text-[10.5px]', h && 'font-semibold text-danger')}>{h ? h.name : d === today ? 'hari ini' : ''}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {need ? (
                <tr>
                  <td className="border-b border-surface-2 px-3.5 py-1.5 text-[11px] font-semibold text-muted">
                    Kebutuhan staf
                    <span className="block font-normal">
                      pagi {need.P} · siang {need.S}
                    </span>
                  </td>
                  {days.map((d) => (
                    <td key={d} className={clsx('border-b border-surface-2 px-2 py-1.5', d === today && 'bg-lime-tint/40')}>
                      <span className="flex flex-wrap gap-1">
                        {(['P', 'S'] as const).map((k) => {
                          const n = count(d, k);
                          const ok = n >= need[k];
                          return (
                            <span key={k} className={clsx('rounded-full px-1.5 text-[10.5px] font-semibold', ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>
                              {k} {n}/{need[k]}
                            </span>
                          );
                        })}
                      </span>
                    </td>
                  ))}
                </tr>
              ) : null}
              {team.map((e) => {
                const hrs = hoursOf.get(e.id) ?? 0;
                return (
                  <tr key={e.id}>
                    <td className="border-b border-surface-2 px-3.5 py-1.5">
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold" style={{ background: avatarColor(e.name) }}>
                          {initialsOf(e.name)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex justify-between gap-1">
                            <span className="truncate font-semibold">{e.name}</span>
                            <span className={clsx('tabular text-[11px] font-semibold', hrs > 40 ? 'text-danger' : 'text-muted')}>{hrs}j</span>
                          </span>
                          <span className="block truncate text-[11px] text-muted">{e.positionName}</span>
                          <span className="mt-0.5 block h-[3px] rounded-full bg-surface-2">
                            <span className="block h-[3px] rounded-full" style={{ width: `${Math.min(100, (hrs / 40) * 100)}%`, background: hrs > 40 ? '#D93A3A' : hrs >= 32 ? '#7DB213' : '#F2B93B' }} />
                          </span>
                        </span>
                      </span>
                    </td>
                    {days.map((d) => {
                      const s = shiftAt(e.id, d);
                      const leave = leaveAt(e.id, d);
                      const conf = conflictAt(e.id, d);
                      const swap = swapAt(e.id, d);
                      const key = `${e.id}|${d}`;
                      return (
                        <td key={d} className={clsx('relative h-[50px] border-b border-surface-2 p-1', d === today && 'bg-lime-tint/40')}>
                          <button
                            type="button"
                            disabled={!!leave && !s}
                            onClick={() => setOpenCell(openCell === key ? null : key)}
                            data-testid="shift-cell"
                            className={clsx('relative flex h-full w-full flex-col justify-center rounded-[9px] px-2 text-left font-semibold', conf && 'outline outline-[1.5px] -outline-offset-1 outline-danger', !s && !leave && 'items-center font-normal text-muted')}
                            style={leave ? { background: 'repeating-linear-gradient(135deg,#2F6FE422 0 5px,#2F6FE40A 5px 10px)', color: '#2F6FE4' } : s ? { background: `${s.color}1F`, boxShadow: `inset 3px 0 0 ${s.color}` } : undefined}
                          >
                            <span className="sr-only">
                              {e.name}, {dayName(weekday(d))} {Number(d.slice(8))}:{' '}
                            </span>
                            <span className="truncate">{leave ? 'Cuti' : s ? s.name : 'Libur'}</span>
                            {leave || s ? <span className="font-mono text-[10.5px] font-medium text-muted">{leave ? 'disetujui' : `${s!.start.slice(0, 2)}–${s!.end.slice(0, 2)}`}</span> : null}
                            {conf ? <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-surface bg-danger text-[10px] font-bold text-white">!</span> : swap ? <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-surface bg-ai text-[10px] font-bold text-white">⇄</span> : changed.has(key) ? <span className="absolute top-1.5 right-1.5 h-[7px] w-[7px] rounded-full bg-accent-hover" title="belum terbit" /> : null}
                          </button>
                          {openCell === key ? (
                            <div role="menu" aria-label="Pilih shift" className="absolute top-full left-1 z-20 mt-1 w-44 rounded-card border border-border bg-surface p-1 shadow-[0_12px_28px_rgb(15_20_27/0.18)]">
                              {(L?.shifts ?? []).filter((x) => !x.overtime).map((x) => (
                                <button key={x.id} type="button" role="menuitem" onClick={() => assign(e, d, x.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-surface-2">
                                  <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: x.color }} />
                                  <span className="flex-1 font-medium">{x.name}</span>
                                  <span className="font-mono text-[10.5px] text-muted">
                                    {x.start}–{x.end}
                                  </span>
                                </button>
                              ))}
                              <button type="button" role="menuitem" onClick={() => assign(e, d, null)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-surface-2">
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
              <tr className="bg-background">
                <td className="px-3.5 py-2 text-[11px] font-semibold text-muted">
                  Staf per jam
                  <span className="block font-mono font-normal">07 ─── 22</span>
                </td>
                {days.map((d) => {
                  const perHour = HOURS.map((h) => team.filter((e) => {
                    const s = shiftAt(e.id, d);
                    if (!s || leaveAt(e.id, d)) return false;
                    const w = shiftWindow(s);
                    return h * 60 >= w.start && h * 60 < w.end;
                  }).length);
                  const req = (h: number) => (need ? (h < 10 || h >= 20 ? 2 : 3) : 0);
                  const low = perHour.filter((n, i) => need && n < req(HOURS[i]!)).length;
                  return (
                    <td key={d} className="px-2 py-2">
                      <span className="flex h-3.5 gap-px" aria-hidden>
                        {perHour.map((n, i) => (
                          <span key={i} className="flex-1 rounded-[2px]" title={`${HOURS[i]}.00 · ${n} staf`} style={{ background: need && n < req(HOURS[i]!) ? '#D93A3A' : '#7DB213', opacity: need && n < req(HOURS[i]!) ? 0.85 : 0.3 + Math.min(n, 6) * 0.1 }} />
                        ))}
                      </span>
                      <span className="mt-1 block text-[10.5px] text-muted">{need ? (low ? `${low} jam kurang staf` : 'tercukupi') : `${Math.max(...perHour)} staf puncak`}</span>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </section>

        <aside className="grid w-full gap-3 md:grid-cols-3 2xl:flex 2xl:w-[300px] 2xl:shrink-0 2xl:flex-col">
          <section aria-label="Template shift" className="rounded-tile bg-surface p-3.5">
            <p className="mb-2 flex justify-between text-sm font-semibold">
              Template shift <span className="text-[11px] font-normal text-muted">dipakai minggu ini</span>
            </p>
            <div className="flex flex-col gap-1.5">
              {usedShifts.map(({ s, n }) => (
                <div key={s.id} className="flex items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-xs" style={{ background: `${s.color}1F`, boxShadow: `inset 3px 0 0 ${s.color}` }}>
                  <span className="flex-1 font-semibold">{s.name}</span>
                  <span className="font-mono text-[11px]">
                    {s.start}–{s.end}
                  </span>
                  <span className="w-7 text-right text-[11px] text-muted">{n}×</span>
                </div>
              ))}
            </div>
          </section>
          <section aria-label="Perlu diperbaiki" className="rounded-tile bg-surface p-3.5">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
              Perlu diperbaiki <span className="rounded-full bg-danger-soft px-2 text-[11px] text-danger">{conflicts.length}</span>
            </p>
            {conflicts.length === 0 ? <p className="text-xs text-muted">Tidak ada pelanggaran aturan minggu ini.</p> : null}
            <ul className="flex flex-col gap-1.5" data-testid="conflicts">
              {conflicts.slice(0, 6).map((c, i) => {
                const e = team.find((x) => x.id === c.employeeId)!;
                return (
                  <li key={i} className="rounded-xl bg-danger-soft/60 px-2.5 py-2 text-xs shadow-[inset_3px_0_0_var(--color-danger)]">
                    <b>{e.name}</b> · {c.date ? `${dayName(weekday(c.date))} ${Number(c.date.slice(8))}` : 'minggu ini'}
                    <span className="block text-[11px] text-muted">{c.text}</span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section aria-label="Permintaan karyawan" className="rounded-tile bg-surface p-3.5">
            <p className="mb-2 text-sm font-semibold">Permintaan karyawan</p>
            {waitingSwaps.length === 0 ? <p className="text-xs text-muted">Tidak ada permintaan tukar shift.</p> : null}
            {waitingSwaps.map((r) => {
              const other = (employees.data ?? []).find((x) => x.id === r.swap!.withEmployeeId);
              const step = r.waitingFor;
              return (
                <div key={r.id} className="mb-1.5 rounded-xl bg-background p-2.5 text-xs">
                  <span className="mr-1.5 rounded-full bg-ai-soft px-2 py-0.5 text-[10.5px] font-semibold text-ai-ink">⇄ Tukar</span>
                  {fmtDate(r.swap!.date, { short: true, today })}
                  <p className="mt-1.5">
                    <b>{r.employeeName.split(' ')[0]}</b> ({shiftBy.get(r.swap!.myShiftId ?? '')?.name ?? 'libur'}) ⇄ <b>{other?.name.split(' ')[0]}</b> ({shiftBy.get(r.swap!.theirShiftId ?? '')?.name ?? 'libur'})
                  </p>
                  <p className="mt-1 text-[11px] text-muted">{step?.role === 'ATASAN' ? 'menunggu atasan di Tim saya' : step?.role === 'REKAN' ? 'menunggu rekan setuju' : ''}</p>
                </div>
              );
            })}
          </section>
        </aside>
      </div>
      <p className="text-xs text-muted">Klik sel untuk mengganti shift. Perubahan tersimpan sebagai draf — karyawan baru melihatnya setelah diterbitkan. Jeda istirahat dihitung dari jam selesai shift sebelumnya.</p>
    </div>
  );
}
