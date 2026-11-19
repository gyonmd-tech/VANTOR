'use client';

import clsx from 'clsx';
import { Fragment, useMemo, useState } from 'react';
import { addDays, LEDGER_KINDS, weekday, type HrRequestStatus, type LeaveLedgerEntryDto } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput } from '@/components/date-picker';
import { useAdjustLeave, useDecide, useEmployees, useHrLookups, useHrRequests, useLeaveLedger, useMonthRecap, useRecordLeave, useRemind, type EmployeeRow, type HrRequestRow } from '../data';
import { avatarColor, dayName, daysBetween, fmtDate, initialsOf, monthName } from '../format';
import { KpiTile, PreviewBanner, RequestStatusPill, Ring, Segmented } from '../ui';

const ym = (iso: string) => iso.slice(0, 7);
/** Black or white text, whichever reads better on a solid color (WCAG relative luminance). */
const inkOn = (hex: string) => {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const l = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  return l > 0.179 ? '#0F141B' : '#FFFFFF';
};
const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

type Mode = 'cuti' | 'lembur' | 'data';

export function CutiLemburView() {
  const [mode, setMode] = useState<Mode>('cuti');
  return mode === 'cuti' ? <CutiTab mode={mode} setMode={setMode} /> : mode === 'lembur' ? <LemburTab mode={mode} setMode={setMode} /> : <DataTab mode={mode} setMode={setMode} />;
}

function Header({ mode, setMode, children }: { mode: Mode; setMode: (m: Mode) => void; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="mr-2">
        <p className="text-xs text-muted">HRD › Cuti &amp; lembur</p>
        <h1 className="text-[22px] leading-[30px] font-semibold">Cuti &amp; lembur</h1>
      </div>
      <Segmented
        label="Jenis"
        value={mode}
        onChange={setMode}
        options={[
          { key: 'cuti', label: 'Cuti & izin' },
          { key: 'lembur', label: 'Lembur' },
          { key: 'data', label: 'Ubah data' },
        ]}
      />
      <span className="flex-1" />
      <PreviewBanner />
      {children}
    </div>
  );
}

function CutiTab({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  const lookups = useHrLookups();
  const L = lookups.data;
  const today = L?.today ?? '';
  const employees = useEmployees();
  const all = useHrRequests({});
  const decide = useDecide();
  const remind = useRemind();
  const record = useRecordLeave();
  const [status, setStatus] = useState<HrRequestStatus>('MENUNGGU');
  const [dept, setDept] = useState('');
  const [monthOffset, setMonthOffset] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [rec0, setRec] = useState({ employeeId: '', leaveTypeId: '', from: '', to: '', reason: '' });

  const emp = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);
  const lt = useMemo(() => new Map((L?.leaveTypes ?? []).map((t) => [t.id, t])), [L]);
  // Leave types are matched by code (sample ids and server ids differ).
  const codeOf = (id: string) => lt.get(id)?.code ?? '';
  const rec = { ...rec0, leaveTypeId: rec0.leaveTypeId || (L?.leaveTypes.find((t) => t.code === 'SAKIT')?.id ?? '') };
  const leaves = (all.data ?? []).filter((r) => r.kind === 'CUTI' && r.leave && (!dept || emp.get(r.employeeId)?.departmentId === dept));
  const waiting = leaves.filter((r) => r.status === 'MENUNGGU');
  const atHr = waiting.filter((r) => r.waitingFor?.role === 'HR');
  const stale = waiting.filter((r) => today && daysBetween(r.createdAt.slice(0, 10), today) >= 2);
  const onLeaveToday = leaves.filter((r) => r.status === 'DISETUJUI' && r.leave!.from <= today && r.leave!.to >= today);
  const weeks = Array.from({ length: 5 }, (_, i) => {
    const a = addDays(today || '2026-01-01', i * 7);
    const b = addDays(a, 6);
    return leaves.filter((r) => r.status !== 'DITOLAK' && r.leave!.from <= b && r.leave!.to >= a).length;
  });
  const peak = weeks.indexOf(Math.max(...weeks));
  const lapsing = (employees.data ?? []).filter((e) => (e.annualLeft ?? 0) > 6);
  const lapseDays = lapsing.reduce((a, e) => a + ((e.annualLeft ?? 0) - 6), 0);
  const selectedId = selected ?? atHr[0]?.employeeId ?? waiting[0]?.employeeId ?? null;

  const warn = (r: HrRequestRow): [string, 'red' | 'amber' | 'muted'] => {
    const e = emp.get(r.employeeId);
    const t = lt.get(r.leave!.leaveTypeId);
    if (t?.code === 'TAHUNAN' && e && e.tenureMonths < 12) return ['masa kerja < 12 bln — belum berhak', 'red'];
    if (t?.deductsAnnual && e && (e.annualLeft ?? 0) - r.leave!.days < 0) return [`saldo kurang (${e.annualLeft ?? 0} hari)`, 'red'];
    const overlap = leaves.filter((o) => o.id !== r.id && o.status !== 'DITOLAK' && emp.get(o.employeeId)?.branchId === e?.branchId && o.leave!.from <= r.leave!.to && o.leave!.to >= r.leave!.from).length;
    if (overlap) return [`${overlap} rekan di ${e?.branchCode} juga libur di tanggal itu`, 'amber'];
    if (r.leave!.attachment) return ['surat terlampir', 'muted'];
    if (t && !t.deductsAnnual) return ['tidak memotong jatah', 'muted'];
    return ['', 'muted'];
  };
  const shown = leaves.filter((r) => r.status === status).sort((a, b) => (status === 'MENUNGGU' ? (a.waitingFor?.role === 'HR' ? -1 : 1) - (b.waitingFor?.role === 'HR' ? -1 : 1) || a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt)));
  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 3500);
  };

  // Calendar
  const month = today ? shiftMonth(ym(today), monthOffset - 1) : '';
  const dates = useMemo(() => {
    if (!month) return [] as string[];
    const out: string[] = [];
    for (let d = `${month}-01`; ym(d) === month; d = addDays(d, 1)) out.push(d);
    return out;
  }, [month]);
  const calRows = (() => {
    const m = new Map<string, HrRequestRow[]>();
    for (const r of leaves) if (r.status !== 'DITOLAK' && r.status !== 'DIBATALKAN' && ym(r.leave!.from) <= month && ym(r.leave!.to) >= month) m.set(r.employeeId, [...(m.get(r.employeeId) ?? []), r]);
    return [...m.entries()].map(([id, rs]) => ({ e: emp.get(id), rs })).filter((x) => x.e).sort((a, b) => a.e!.branchCode.localeCompare(b.e!.branchCode) || a.e!.name.localeCompare(b.e!.name));
  })();
  const hol = new Map((L?.holidays ?? []).map((h) => [h.date, h]));

  return (
    <div className="flex min-h-0 gap-3.5">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Header mode={mode} setMode={setMode}>
          <Dropdown variant="filter" prefix="Departemen" label="Filter departemen" value={dept} onChange={setDept} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(L?.departments ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
          <Button size="sm" onClick={() => setRecording((x) => !x)}>
            + Catat cuti
          </Button>
        </Header>

        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1.2fr_1.15fr]">
          <KpiTile tone="ink" label="Menunggu persetujuan" value={waiting.length} testId="kpi-waiting" aside={stale.length ? <span className="font-semibold text-[#F2B93B]">{stale.length} lewat 2 hari</span> : null} footer={<span className="flex gap-1"><span className="rounded-full bg-white/12 px-2">{waiting.length - atHr.length} di atasan</span><span className="rounded-full bg-white/12 px-2">{atHr.length} di HR</span></span>} />
          <KpiTile tone="blue" label="Sedang cuti hari ini" value={onLeaveToday.length} footer={`${onLeaveToday.filter((r) => codeOf(r.leave!.leaveTypeId) === 'TAHUNAN').length} tahunan · ${onLeaveToday.filter((r) => codeOf(r.leave!.leaveTypeId) === 'SAKIT').length} sakit · ${onLeaveToday.filter((r) => !['TAHUNAN', 'SAKIT'].includes(codeOf(r.leave!.leaveTypeId))).length} izin`} />
          <KpiTile
            tone="green"
            label="Cuti 5 minggu ke depan"
            value={weeks.reduce((a, b) => a + b, 0)}
            unit="orang-minggu"
            aside={
              <span className="flex h-8 items-end gap-1" aria-hidden>
                {weeks.map((w, i) => (
                  <span key={i} className="w-2.5 rounded-sm" style={{ height: `${Math.max(12, (w / Math.max(1, ...weeks)) * 100)}%`, background: i === peak && w ? '#D93A3A' : '#7DB213' }} />
                ))}
              </span>
            }
            footer={weeks[peak] ? <span className="font-semibold text-danger">Minggu ke-{peak + 1} paling padat — {weeks[peak]} orang</span> : 'belum ada'}
          />
          <KpiTile tone="red" label="Sisa cuti akan hangus" value={lapseDays} unit={`hari · ${lapsing.length} orang`} aside={<span className="font-semibold text-danger">31 Des</span>} footer={<button type="button" onClick={() => flash(`Pengingat terkirim ke ${lapsing.length} orang: sisa cuti di atas 6 hari akan hangus.`)} className="font-semibold underline">Ingatkan mereka ›</button>} />
        </div>

        {notice ? (
          <p role="status" className="rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
            {notice}
          </p>
        ) : null}

        {recording ? (
          <section aria-label="Catat cuti" className="grid gap-2.5 rounded-tile bg-surface p-4 md:grid-cols-[1.4fr_1fr_1fr_1fr_auto] md:items-end">
            <label className="flex flex-col gap-1 text-xs text-muted">
              Karyawan
              <Dropdown label="Karyawan" searchable value={rec.employeeId} onChange={(v) => setRec({ ...rec, employeeId: v })} options={(employees.data ?? []).map((e) => ({ value: e.id, label: e.name, description: `${e.positionName} · ${e.branchCode}` }))} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Jenis
              <Dropdown label="Jenis cuti" value={rec.leaveTypeId} onChange={(v) => setRec({ ...rec, leaveTypeId: v })} options={(L?.leaveTypes ?? []).filter((t) => t.active).map((t) => ({ value: t.id, label: t.name }))} />
            </label>
            <div className="flex flex-col gap-1 text-xs text-muted">
              Mulai
              <DateInput label="Mulai cuti" value={rec.from} onChange={(v) => setRec({ ...rec, from: v, to: rec.to && rec.to >= v ? rec.to : v })} />
            </div>
            <div className="flex flex-col gap-1 text-xs text-muted">
              Selesai
              <DateInput label="Selesai cuti" value={rec.to} min={rec.from || undefined} onChange={(v) => setRec({ ...rec, to: v })} />
            </div>
            <Button
              size="sm"
              disabled={!rec.employeeId || !rec.from || !rec.to || record.isPending}
              onClick={() =>
                record.mutate(
                  { employeeId: rec.employeeId, input: { leaveTypeId: rec.leaveTypeId, from: rec.from, to: rec.to, reason: rec.reason || undefined } },
                  { onSuccess: (r) => (setRecording(false), setSelected(r.employeeId), flash(`${lt.get(rec.leaveTypeId)?.name} ${r.employeeName} dicatat dan langsung disetujui.`)) },
                )
              }
            >
              Simpan
            </Button>
            <p className="text-xs text-muted md:col-span-5">Untuk cuti yang dikabarkan lewat telepon atau surat — langsung disetujui dan tercatat atas nama HR.</p>
          </section>
        ) : null}

        <section aria-label="Kalender cuti tim" className="min-w-0 rounded-tile bg-surface p-3.5">
          <div className="mb-2 flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-semibold">Kalender cuti tim</span>
            <span className="flex items-center gap-1 text-[13px] font-medium">
              <button type="button" aria-label="Bulan sebelumnya" onClick={() => setMonthOffset((m) => m - 1)} className="px-1.5 text-muted">
                ‹
              </button>
              <span data-testid="cal-month">{month ? `${monthName(Number(month.slice(5)))} ${month.slice(0, 4)}` : ''}</span>
              <button type="button" aria-label="Bulan berikutnya" onClick={() => setMonthOffset((m) => m + 1)} className="px-1.5 text-muted">
                ›
              </button>
            </span>
            <span className="ml-auto flex flex-wrap gap-3 text-[11px] text-muted">
              {[
                ['#7DB213', 'tahunan'],
                ['#2F6FE4', 'sakit'],
                ['#A16207', 'izin'],
              ].map(([c, l]) => (
                <span key={l} className="flex items-center gap-1">
                  <span aria-hidden className="h-2 w-3.5 rounded-sm" style={{ background: c }} />
                  {l}
                </span>
              ))}
              <span className="flex items-center gap-1">
                <span aria-hidden className="h-2 w-3.5 rounded-sm border-[1.5px] border-dashed border-accent-hover" />
                menunggu
              </span>
              <span className="flex items-center gap-1">
                <span aria-hidden className="h-2 w-2 bg-danger-soft" />
                libur nasional
              </span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-[160px_1fr] text-[10px] text-muted">
                <span />
                <span className="grid" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>
                  {dates.map((d) => (
                    <span key={d} className={clsx('text-center', hol.get(d) ? 'font-bold text-danger' : weekday(d) === 6 && 'text-muted')}>
                      {Number(d.slice(8))}
                    </span>
                  ))}
                </span>
              </div>
              {calRows.length === 0 ? <p className="py-6 text-center text-xs text-muted">Tidak ada cuti di bulan ini.</p> : null}
              {calRows.map(({ e, rs }) => (
                <button key={e!.id} type="button" onClick={() => setSelected(e!.id)} className={clsx('grid h-[26px] w-full grid-cols-[160px_1fr] items-center border-t border-background text-left', selectedId === e!.id && 'bg-lime-tint')} data-testid="cal-row">
                  <span className="truncate pr-2 text-xs">
                    <b className="font-medium">{e!.name}</b> <span className="text-[11px] text-muted">{e!.branchCode}</span>
                  </span>
                  <span className="relative grid h-[26px]" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>
                    {dates.map((d) => (
                      <span key={d} className={clsx('border-l border-background', hol.get(d) ? 'bg-danger-soft' : weekday(d) === 6 && 'bg-background')} />
                    ))}
                    {rs.map((r) => {
                      const a = r.leave!.from < dates[0]! ? dates[0]! : r.leave!.from;
                      const b = r.leave!.to > dates[dates.length - 1]! ? dates[dates.length - 1]! : r.leave!.to;
                      const i = dates.indexOf(a);
                      const n = daysBetween(a, b) + 1;
                      const c = ['TAHUNAN', 'BERSAMA'].includes(codeOf(r.leave!.leaveTypeId)) ? '#7DB213' : codeOf(r.leave!.leaveTypeId) === 'SAKIT' ? '#2F6FE4' : '#A16207';
                      const pending = r.status === 'MENUNGGU';
                      return (
                        <span key={r.id} title={`${e!.name} · ${lt.get(r.leave!.leaveTypeId)?.name} · ${fmtDate(r.leave!.from)} – ${fmtDate(r.leave!.to)}${pending ? ' · menunggu' : ''}`} className="absolute top-[5px] box-border h-4 overflow-hidden rounded-[5px] px-1 text-[10px] leading-[14px] font-semibold whitespace-nowrap" style={{ left: `calc(${(i / dates.length) * 100}% + 1px)`, width: `calc(${(n / dates.length) * 100}% - 2px)`, ...(pending ? { border: `1.5px dashed ${c}`, background: `${c}1A`, color: 'var(--color-foreground)' } : { background: c, color: inkOn(c) }) }}>
                          {n > 1 ? lt.get(r.leave!.leaveTypeId)?.name : ''}
                        </span>
                      );
                    })}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section aria-label="Pengajuan cuti" className="flex min-w-0 flex-col overflow-hidden rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]">
          <div role="tablist" aria-label="Status pengajuan" className="flex items-center gap-0.5 border-b border-surface-2 px-2.5 pt-1.5 text-xs">
            {(
              [
                ['MENUNGGU', 'Menunggu'],
                ['DISETUJUI', 'Disetujui'],
                ['DITOLAK', 'Ditolak'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={status === k} onClick={() => setStatus(k)} className={clsx('flex items-center gap-1 border-b-2 px-2.5 py-2', status === k ? 'border-primary font-semibold' : 'border-transparent text-muted')}>
                {l}
                {k === 'MENUNGGU' ? <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{waiting.length}</span> : <span className="text-muted">{leaves.filter((r) => r.status === k).length}</span>}
              </button>
            ))}
            <span className="ml-auto pb-1.5 text-muted">{status === 'MENUNGGU' ? 'yang menunggu HR di atas' : 'terbaru di atas'}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr className="bg-surface-2 text-left text-[11px] font-semibold text-muted">
                  <th className="px-3.5 py-2">KARYAWAN</th>
                  <th className="px-2 py-2">JENIS</th>
                  <th className="px-2 py-2">TANGGAL</th>
                  <th className="px-2 py-2 text-right">HARI</th>
                  <th className="px-2 py-2">SALDO</th>
                  <th className="px-2 py-2">TAHAP</th>
                  <th className="px-3.5 py-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const e = emp.get(r.employeeId);
                  const t = lt.get(r.leave!.leaveTypeId);
                  const [w, wt] = warn(r);
                  const age = today ? daysBetween(r.createdAt.slice(0, 10), today) : 0;
                  const atHrNow = r.waitingFor?.role === 'HR';
                  return (
                    <Fragment key={r.id}>
                      <tr onClick={() => setSelected(r.employeeId)} className={clsx('cursor-pointer', selectedId === r.employeeId ? 'bg-lime-tint' : 'hover:bg-background')} data-testid="leave-row">
                        <td className="border-t border-surface-2 px-3.5 py-2">
                          <span className="flex items-center gap-2.5">
                            <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold" style={{ background: avatarColor(r.employeeName) }}>
                              {initialsOf(r.employeeName)}
                            </span>
                            <span className="min-w-0">
                              <span className="block font-semibold">{r.employeeName}</span>
                              <span className="block text-[11px] text-muted">{r.employeeJob}</span>
                            </span>
                          </span>
                        </td>
                        <td className="border-t border-surface-2 px-2 py-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap" style={{ background: `${t?.color}1F` }}>
                            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: t?.color }} />
                            {t?.name}
                          </span>
                        </td>
                        <td className="border-t border-surface-2 px-2 py-2 text-xs">
                          <span className="block">
                            {dayName(weekday(r.leave!.from))} {fmtDate(r.leave!.from, { short: true, today })}
                            {r.leave!.to !== r.leave!.from ? ` – ${dayName(weekday(r.leave!.to))} ${fmtDate(r.leave!.to, { short: true, today })}` : ''}
                          </span>
                          {w ? <span className={clsx('block text-[11px]', wt === 'red' ? 'font-semibold text-danger' : wt === 'amber' ? 'text-warning' : 'text-muted')}>{w}</span> : null}
                        </td>
                        <td className="tabular border-t border-surface-2 px-2 py-2 text-right font-semibold">{r.leave!.days}</td>
                        <td className="tabular border-t border-surface-2 px-2 py-2 text-xs">{t?.deductsAnnual && e && e.annualLeft !== null ? (r.status === 'MENUNGGU' ? `${e.annualLeft} → ${e.annualLeft - r.leave!.days}` : `sisa ${e.annualLeft}`) : '—'}</td>
                        <td className="border-t border-surface-2 px-2 py-2 text-[11px]">
                          <span className="flex items-center gap-1">
                            {r.steps.map((s, i) => (
                              <span key={i} className="flex items-center gap-1">
                                {i ? <span className="text-muted">→</span> : null}
                                <span className={clsx('rounded-full px-1.5 py-0.5 font-semibold', s.decision === 'SETUJU' ? 'bg-success-soft text-success' : s.decision === 'TOLAK' ? 'bg-danger-soft text-danger' : r.status === 'MENUNGGU' && r.waitingFor === s ? 'bg-warning-soft text-warning' : 'bg-surface-2 text-muted')}>{s.role === 'HR' ? 'HR' : 'Atasan'}</span>
                              </span>
                            ))}
                            {r.status === 'MENUNGGU' ? <span className={clsx('ml-1.5', age >= 2 ? 'font-semibold text-danger' : 'text-muted')}>{age === 0 ? 'hari ini' : age === 1 ? 'kemarin' : `${age} hari`}</span> : <RequestStatusPill status={r.status} />}
                          </span>
                        </td>
                        <td className="border-t border-surface-2 px-3.5 py-2 text-right" onClick={(ev) => ev.stopPropagation()}>
                          {r.status !== 'MENUNGGU' ? null : atHrNow ? (
                            <span className="flex justify-end gap-1.5">
                              <button type="button" onClick={() => decide.mutate({ id: r.id, as: 'HR', input: { decision: 'SETUJU' } }, { onSuccess: () => flash(`Cuti ${r.employeeName} disetujui — dikabari lewat HP.`) })} className="h-7 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground">
                                Setujui
                              </button>
                              <button type="button" onClick={() => (setRejecting(rejecting === r.id ? null : r.id), setWhy(''))} className="h-7 rounded-full bg-background px-2.5 text-xs">
                                Tolak
                              </button>
                            </span>
                          ) : (
                            <span className="flex items-center justify-end gap-1.5 text-[11px] text-muted">
                              di atasan
                              <button type="button" onClick={() => remind.mutate(r.id, { onSuccess: () => flash(`Atasan ${r.employeeName.split(' ')[0]} diingatkan.`) })} className="h-7 rounded-full bg-background px-2.5 text-xs font-semibold text-foreground">
                                Ingatkan
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                      {rejecting === r.id ? (
                        <tr>
                          <td colSpan={7} className="bg-danger-soft/40 px-3.5 py-2">
                            <form
                              className="flex flex-wrap items-center gap-2"
                              onSubmit={(ev) => {
                                ev.preventDefault();
                                decide.mutate({ id: r.id, as: 'HR', input: { decision: 'TOLAK', note: why } }, { onSuccess: () => (setRejecting(null), flash(`Cuti ${r.employeeName} ditolak — alasan dikirim ke HP-nya.`)) });
                              }}
                            >
                              <span className="text-xs font-semibold">Alasan menolak</span>
                              <Input aria-label="Alasan menolak" value={why} onChange={(ev) => setWhy(ev.target.value)} placeholder={`mis. "toko kurang orang tgl ${Number(r.leave!.from.slice(8))}, bisa geser?"`} className="h-8 min-w-0 flex-1 text-xs" />
                              <Button size="sm" variant="danger" type="submit" disabled={why.trim().length < 3}>
                                Tolak & kabari
                              </Button>
                            </form>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
                {shown.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted">
                      {status === 'MENUNGGU' ? 'Tidak ada yang menunggu. 🎉' : 'Belum ada.'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      {selectedId && emp.get(selectedId) ? <LedgerPanel e={emp.get(selectedId)!} today={today} requests={leaves.filter((r) => r.employeeId === selectedId)} auto={!selected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}

function LedgerPanel({ e, today, requests, auto, onClose }: { e: EmployeeRow; today: string; requests: HrRequestRow[]; auto: boolean; onClose: () => void }) {
  const ledger = useLeaveLedger(e.id);
  const adjust = useAdjustLeave();
  const lookups = useHrLookups();
  const typeName = (id: string) => lookups.data?.leaveTypes.find((t) => t.id === id)?.name ?? 'Cuti';
  const [tab, setTab] = useState<'saldo' | 'riwayat'>('saldo');
  const [amount, setAmount] = useState(1);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const l = ledger.data;
  const quota = 12;
  // Running balance after each entry (pending ones show what the balance would become).
  const entries = (l?.entries ?? []).reduce<(LeaveLedgerEntryDto & { run: number })[]>((out, x) => {
    const prev = [...out].reverse().find((y) => y.kind !== 'PENDING')?.run ?? 0;
    out.push({ ...x, run: prev + x.amount });
    return out;
  }, []);
  return (
    <aside aria-label="Buku saldo cuti" className={clsx(auto && 'max-2xl:hidden', 'fixed inset-y-3 right-3 z-40 flex w-[min(340px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)] 2xl:static 2xl:z-auto 2xl:w-[340px] 2xl:shrink-0')}>
      <div className="flex flex-col gap-3 bg-hr-soft px-[18px] py-4">
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-surface font-semibold" style={{ background: avatarColor(e.name) }}>
            {initialsOf(e.name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold" data-testid="ledger-name">
              {e.name}
            </span>
            <span className="block text-xs text-muted">
              {e.positionName} · masuk {fmtDate(e.joinDate)}
            </span>
          </span>
          <button type="button" aria-label="Tutup buku saldo" onClick={onClose} className="h-[30px] w-[30px] rounded-full bg-surface">
            ✕
          </button>
        </div>
        {l && l.entries.length ? (
          <div className="flex items-center gap-3.5">
            <Ring pct={Math.max(0, Math.min(100, (l.balance / quota) * 100))} size={72} color="#7DB213" label={String(l.balance)} />
            <div className="flex flex-1 flex-col gap-0.5 text-xs">
              <span className="text-[13px] font-semibold">Cuti tahunan {today.slice(0, 4)}</span>
              <span className="flex justify-between">
                <span className="text-muted">Sisa sekarang</span>
                <b data-testid="ledger-balance">{l.balance} hari</b>
              </span>
              <span className="flex justify-between">
                <span className="text-muted">Menunggu</span>
                <span>{l.pending ? `− ${Math.abs(l.pending)} hari` : '—'}</span>
              </span>
              <span className="flex justify-between">
                <span className="text-muted">Kalau disetujui</span>
                <b className="text-success">{l.afterPending} hari</b>
              </span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted">Belum berhak cuti tahunan — masa kerja belum 12 bulan.</p>
        )}
      </div>
      <div role="tablist" aria-label="Isi buku saldo" className="flex gap-0.5 border-b border-surface-2 px-3 text-xs">
        {(
          [
            ['saldo', 'Buku saldo'],
            ['riwayat', 'Riwayat cuti'],
          ] as const
        ).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={clsx('border-b-2 px-2 py-2.5', tab === k ? 'border-primary font-semibold' : 'border-transparent text-muted')}>
            {t}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-[18px] py-3">
        {tab === 'saldo' ? (
          <>
            <p className="mb-1.5 text-[11px] font-semibold text-muted">BUKU SALDO — setiap perubahan tercatat</p>
            <ul data-testid="ledger-list">
              {entries.map((x) => (
                <li key={x.id} className="grid grid-cols-[12px_1fr_auto] items-start gap-2.5 border-t border-background py-1.5">
                  <span aria-hidden className={clsx('mt-1 h-2.5 w-2.5 rounded-full', x.kind === 'PENDING' && 'border-2 border-dashed border-warning')} style={x.kind === 'PENDING' ? undefined : { background: x.kind === 'GRANT' || x.kind === 'CARRY' ? '#7DB213' : x.kind === 'EXPIRE' ? '#D93A3A' : x.kind === 'ADJUST' ? '#4338CA' : '#0F141B' }} />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium">{x.note}</span>
                    <span className="block text-[11px] text-muted">
                      {LEDGER_KINDS[x.kind]} · {fmtDate(x.date, { short: true, today })} · {x.by}
                    </span>
                  </span>
                  <span className={clsx('tabular text-right font-bold', x.amount > 0 ? 'text-success' : x.kind === 'EXPIRE' ? 'text-danger' : x.kind === 'PENDING' ? 'text-warning' : '')}>
                    {x.amount > 0 ? '+' : '−'}
                    {Math.abs(x.amount)}
                    <span className="block text-[10.5px] font-normal text-muted">saldo {x.run}</span>
                  </span>
                </li>
              ))}
              {!entries.length ? <li className="text-xs text-muted">Belum ada catatan.</li> : null}
            </ul>
          </>
        ) : (
          <ul>
            {requests.map((r) => (
              <li key={r.id} className="flex items-center gap-2 border-t border-background py-1.5 text-[12.5px]">
                <span className="flex-1">
                  {typeName(r.leave!.leaveTypeId)} · {fmtDate(r.leave!.from, { short: true, today })}
                  {r.leave!.to !== r.leave!.from ? ` – ${fmtDate(r.leave!.to, { short: true, today })}` : ''}
                </span>
                <RequestStatusPill status={r.status} />
              </li>
            ))}
            {!requests.length ? <li className="text-xs text-muted">Belum ada pengajuan cuti.</li> : null}
          </ul>
        )}
      </div>
      <div className="border-t border-surface-2 px-[18px] py-3">
        {open ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(ev) => {
              ev.preventDefault();
              adjust.mutate({ employeeId: e.id, leaveTypeId: lookups.data?.leaveTypes.find((t) => t.code === 'TAHUNAN')?.id ?? '', amount, note }, { onSuccess: () => (setOpen(false), setNote('')) });
            }}
          >
            <span className="flex items-center gap-2 text-xs">
              <span className="text-muted">Ubah saldo</span>
              <button type="button" aria-label="Kurangi setengah hari" onClick={() => setAmount((a) => Math.round((a - 0.5) * 2) / 2 || -0.5)} className="h-8 w-8 rounded-full bg-background">
                −
              </button>
              <span className={clsx('tabular w-12 text-center text-base font-semibold', amount > 0 ? 'text-success' : 'text-danger')} data-testid="adjust-amount">
                {amount > 0 ? '+' : ''}
                {String(amount).replace('.', ',')}
              </span>
              <button type="button" aria-label="Tambah setengah hari" onClick={() => setAmount((a) => Math.round((a + 0.5) * 2) / 2 || 0.5)} className="h-8 w-8 rounded-full bg-background">
                +
              </button>
              <span className="text-muted">hari</span>
            </span>
            <Input aria-label="Alasan penyesuaian" value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="mis. masuk saat libur nasional" className="h-9 text-xs" />
            {adjust.error ? <span className="text-xs text-danger">{(adjust.error as Error).message}</span> : null}
            <span className="flex gap-2">
              <Button size="sm" type="submit" className="flex-1" disabled={note.trim().length < 5}>
                Simpan penyesuaian
              </Button>
              <Button size="sm" variant="secondary" type="button" onClick={() => setOpen(false)}>
                Batal
              </Button>
            </span>
          </form>
        ) : (
          <Button size="sm" className="w-full" onClick={() => setOpen(true)} disabled={!l?.entries.length}>
            + Penyesuaian saldo
          </Button>
        )}
      </div>
    </aside>
  );
}

function LemburTab({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const reqs = useHrRequests({});
  const recap = useMonthRecap(today ? ym(today) : '');
  const remind = useRemind();
  const [notice, setNotice] = useState<string | null>(null);
  const ot = (reqs.data ?? []).filter((r) => r.kind === 'LEMBUR' && r.overtime);
  const waiting = ot.filter((r) => r.status === 'MENUNGGU');
  const approvedMin = ot.filter((r) => r.status === 'DISETUJUI').reduce((a, r) => a + r.overtime!.minutes, 0);
  const actual = (recap.data ?? []).filter((r) => r.totals.overtimeMinutes > 0).sort((a, b) => b.totals.overtimeMinutes - a.totals.overtimeMinutes);
  const actualMin = actual.reduce((a, r) => a + r.totals.overtimeMinutes, 0);
  const maxMin = Math.max(1, ...actual.map((r) => r.totals.overtimeMinutes));
  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 3500);
  };
  return (
    <div className="flex flex-col gap-3">
      <Header mode={mode} setMode={setMode} />
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile tone="ink" label="Pengajuan menunggu" value={waiting.length} footer="atasan menyetujui dari Tim saya" testId="kpi-ot-waiting" />
        <KpiTile tone="hr" label="Lembur disetujui" value={Math.round(approvedMin / 60)} unit="jam" footer="dari pengajuan" />
        <KpiTile tone="amber" label="Lembur aktual bulan ini" value={Math.round(actualMin / 60)} unit={`jam · ${actual.length} orang`} footer="dari absen pulang ≥ 30 menit lewat jadwal" />
        <KpiTile tone="blue" label="Tanpa pengajuan" value={Math.max(0, actual.length - ot.filter((r) => r.status === 'DISETUJUI').length)} unit="orang" footer="perlu dicek sebelum dibayar (HRD-2)" />
      </div>
      {notice ? (
        <p role="status" className="rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
          {notice}
        </p>
      ) : null}
      <div className="grid gap-3 xl:grid-cols-[1.3fr_1fr]">
        <section aria-label="Pengajuan lembur" className="overflow-x-auto rounded-tile bg-surface">
          <p className="px-4 pt-3.5 pb-2 text-sm font-semibold">Pengajuan lembur</p>
          <table className="w-full min-w-[620px] border-separate border-spacing-0 text-[12.5px]">
            <thead>
              <tr className="bg-surface-2 text-left text-[11px] font-semibold text-muted">
                <th className="px-4 py-2">KARYAWAN</th>
                <th className="px-2 py-2">TANGGAL & JAM</th>
                <th className="px-2 py-2">UNTUK</th>
                <th className="px-2 py-2">STATUS</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {ot.map((r) => (
                <tr key={r.id} data-testid="ot-row">
                  <td className="border-t border-surface-2 px-4 py-2">
                    <span className="block font-semibold">{r.employeeName}</span>
                    <span className="block text-[11px] text-muted">{r.employeeJob}</span>
                  </td>
                  <td className="border-t border-surface-2 px-2 py-2 text-xs">
                    {dayName(weekday(r.overtime!.date))} {fmtDate(r.overtime!.date, { short: true, today })}
                    <span className="block font-mono text-[11px] text-muted">
                      {r.overtime!.start.replace(':', '.')}–{r.overtime!.end.replace(':', '.')} · {Math.round(r.overtime!.minutes / 60)} jam
                    </span>
                  </td>
                  <td className="border-t border-surface-2 px-2 py-2 text-xs text-muted">{r.reason}</td>
                  <td className="border-t border-surface-2 px-2 py-2">
                    <RequestStatusPill status={r.status} />
                  </td>
                  <td className="border-t border-surface-2 px-4 py-2 text-right">
                    {r.status === 'MENUNGGU' ? (
                      <button type="button" onClick={() => remind.mutate(r.id, { onSuccess: () => flash(`Atasan ${r.employeeName.split(' ')[0]} diingatkan.`) })} className="h-7 rounded-full bg-background px-2.5 text-xs font-semibold">
                        Ingatkan atasan
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {ot.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted">
                    Belum ada pengajuan lembur.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </section>
        <section aria-label="Lembur aktual" className="flex flex-col gap-2 rounded-tile bg-surface p-4">
          <p className="flex text-sm font-semibold">
            Lembur aktual bulan ini <span className="ml-auto text-xs font-normal text-muted">dari absen</span>
          </p>
          {recap.isLoading ? <p className="text-xs text-muted">Menghitung…</p> : null}
          {actual.slice(0, 10).map((r) => (
            <div key={r.employeeId} className="flex items-center gap-2 text-xs">
              <span className="w-36 truncate">
                <b className="font-medium">{r.name}</b>
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-2 rounded-full bg-hr" style={{ width: `${(r.totals.overtimeMinutes / maxMin) * 100}%` }} />
              </span>
              <span className="tabular w-10 text-right font-semibold">{Math.round(r.totals.overtimeMinutes / 60)}j</span>
            </div>
          ))}
          <p className="mt-1 text-[11px] text-muted">Jam lembur dihitung dari absen pulang, bukan dari pengajuan. Upahnya dihitung di Penggajian (HRD-2).</p>
        </section>
      </div>
    </div>
  );
}

// ── Perubahan data diri dari karyawan (HR-R03): berlaku setelah HR setuju ─────────────────────
function DataTab({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const reqs = useHrRequests({});
  const decide = useDecide();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const list = (reqs.data ?? []).filter((r) => r.kind === 'DATA' && r.data).sort((a, b) => Number(b.status === 'MENUNGGU') - Number(a.status === 'MENUNGGU') || b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="flex flex-col gap-3">
      <Header mode={mode} setMode={setMode} />
      <section aria-label="Perubahan data diri" className="overflow-x-auto rounded-tile bg-surface">
        <p className="px-4 pt-3.5 pb-1 text-sm font-semibold">Perubahan data diri</p>
        <p className="px-4 pb-2 text-xs text-muted">Diajukan karyawan dari HP. Data baru berlaku setelah disetujui di sini.</p>
        <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[12.5px]">
          <thead>
            <tr className="bg-surface-2 text-left text-[11px] font-semibold text-muted">
              <th className="px-4 py-2">KARYAWAN</th>
              <th className="px-2 py-2">DATA</th>
              <th className="px-2 py-2">LAMA → BARU</th>
              <th className="px-2 py-2">STATUS</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} data-testid="data-request">
                <td className="border-t border-surface-2 px-4 py-2">
                  <span className="block font-semibold">{r.employeeName}</span>
                  <span className="block text-[11px] text-muted">
                    {r.employeeJob} · {fmtDate(r.createdAt.slice(0, 10), { short: true, today })}
                  </span>
                </td>
                <td className="border-t border-surface-2 px-2 py-2 font-medium">{r.data!.field}</td>
                <td className="border-t border-surface-2 px-2 py-2 text-xs">
                  <span className="text-muted line-through">{r.data!.from}</span> → <b className="font-semibold">{r.data!.to}</b>
                </td>
                <td className="border-t border-surface-2 px-2 py-2">
                  <RequestStatusPill status={r.status} />
                </td>
                <td className="border-t border-surface-2 px-4 py-2 text-right">
                  {r.status !== 'MENUNGGU' ? null : rejecting === r.id ? (
                    <span className="flex items-center justify-end gap-1.5">
                      <Input aria-label="Alasan menolak" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Alasan" className="h-7 w-40 text-xs" />
                      <button type="button" disabled={!note.trim()} onClick={() => decide.mutate({ id: r.id, as: 'HR', input: { decision: 'TOLAK', note } }, { onSuccess: () => (setRejecting(null), setNote('')) })} className="h-7 rounded-full bg-danger px-2.5 text-xs font-semibold text-white disabled:opacity-40">
                        Tolak
                      </button>
                    </span>
                  ) : (
                    <span className="flex justify-end gap-1.5">
                      <button type="button" onClick={() => setRejecting(r.id)} className="h-7 rounded-full bg-background px-2.5 text-xs font-semibold">
                        Tolak
                      </button>
                      <button type="button" onClick={() => decide.mutate({ id: r.id, as: 'HR', input: { decision: 'SETUJU' } })} className="h-7 rounded-full bg-primary px-2.5 text-xs font-semibold text-primary-foreground">
                        Setujui
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {list.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-muted">
                  Belum ada pengajuan perubahan data.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
