'use client';

import clsx from 'clsx';
import { Fragment, useMemo, useState } from 'react';
import { addDays, LEDGER_KINDS, weekday, type HrRequestStatus, type LeaveLedgerEntryDto } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput } from '@/components/date-picker';
import { useAdjustLeave, useDecide, useEmployees, useHrLookups, useHrRequests, useLeaveLedger, useMonthRecap, useRecordLeave, useRemind, type EmployeeRow, type HrRequestRow } from '../data';
import { avatarColor, dayName, daysBetween, fmtDate, initialsOf, monthName } from '../format';
import { KpiTile, PreviewBanner, RequestStatusPill, Ring, Segmented, TabStrip } from '../ui';
import { IconAlertCircle, IconArrowRight, IconBell, IconCalendar, IconCalendarCheck, IconCheck, IconCheckCircle, IconChevronRight, IconClock, IconClose, IconFile, IconHourglass, IconInfo, IconLeave, IconPencil, IconPlus, IconTimer, IconUser } from '@/components/icons';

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
const CARD = 'rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]';
const NAV_BTN = 'flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground hover:shadow-card';
const TYPE_COLOR = (code: string) => (['TAHUNAN', 'BERSAMA'].includes(code) ? '#7DB213' : code === 'SAKIT' ? '#2F6FE4' : '#A16207');

type Mode = 'cuti' | 'lembur' | 'data';

export function CutiLemburView() {
  const [mode, setMode] = useState<Mode>('cuti');
  return mode === 'cuti' ? <CutiTab mode={mode} setMode={setMode} /> : mode === 'lembur' ? <LemburTab mode={mode} setMode={setMode} /> : <DataTab mode={mode} setMode={setMode} />;
}

function Header({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  const reqs = useHrRequests({ status: 'MENUNGGU' });
  const n = (k: string) => (reqs.data ?? []).filter((r) => r.kind === k).length;
  const badge = (v: number) => (v ? <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[10.5px] text-primary-foreground">{v}</span> : null);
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
          {
            key: 'cuti',
            label: (
              <span className="flex items-center gap-1.5">
                <IconLeave size={13} />
                Cuti & izin{badge(n('CUTI'))}
              </span>
            ),
          },
          {
            key: 'lembur',
            label: (
              <span className="flex items-center gap-1.5">
                <IconTimer size={13} />
                Lembur{badge(n('LEMBUR'))}
              </span>
            ),
          },
          {
            key: 'data',
            label: (
              <span className="flex items-center gap-1.5">
                <IconUser size={13} />
                Ubah data{badge(n('DATA'))}
              </span>
            ),
          },
        ]}
      />
      <span className="flex-1" />
      <PreviewBanner />
    </div>
  );
}

function Notice({ text }: { text: string | null }) {
  return text ? (
    <p role="status" className="flex items-center gap-2 rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
      <IconCheckCircle size={15} />
      {text}
    </p>
  ) : null;
}

function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full font-semibold text-[#0F141B]" style={{ width: size, height: size, fontSize: size * 0.34, background: avatarColor(name) }}>
      {initialsOf(name)}
    </span>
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
  const [rec0, setRec] = useState({
    employeeId: '',
    leaveTypeId: '',
    from: '',
    to: '',
    reason: '',
  });

  const emp = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data]);
  const lt = useMemo(() => new Map((L?.leaveTypes ?? []).map((t) => [t.id, t])), [L]);
  // Leave types are matched by code (sample ids and server ids differ).
  const codeOf = (id: string) => lt.get(id)?.code ?? '';
  const rec = {
    ...rec0,
    leaveTypeId: rec0.leaveTypeId || (L?.leaveTypes.find((t) => t.code === 'SAKIT')?.id ?? ''),
  };
  const leaves = (all.data ?? []).filter((r) => r.kind === 'CUTI' && r.leave && (!dept || emp.get(r.employeeId)?.departmentId === dept));
  const waiting = leaves.filter((r) => r.status === 'MENUNGGU');
  const atHr = waiting.filter((r) => r.waitingFor?.role === 'HR');
  const stale = waiting.filter((r) => today && daysBetween(r.createdAt.slice(0, 10), today) >= 2);
  const onLeaveToday = leaves.filter((r) => r.status === 'DISETUJUI' && r.leave!.from <= today && r.leave!.to >= today);
  const weeks = Array.from({ length: 5 }, (_, i) => {
    const a = addDays(today || '2026-01-01', i * 7);
    const b = addDays(a, 6);
    return {
      a,
      n: leaves.filter((r) => r.status !== 'DITOLAK' && r.leave!.from <= b && r.leave!.to >= a).length,
    };
  });
  const peak = weeks.reduce((best, w, i) => (w.n > weeks[best]!.n ? i : best), 0);
  const maxWeek = Math.max(1, ...weeks.map((w) => w.n));
  const lapsing = (employees.data ?? []).filter((e) => (e.annualLeft ?? 0) > 6);
  const lapseDays = lapsing.reduce((a, e) => a + ((e.annualLeft ?? 0) - 6), 0);
  const selectedId = selected ?? atHr[0]?.employeeId ?? waiting[0]?.employeeId ?? null;

  const warn = (r: HrRequestRow): [string, 'red' | 'amber' | 'muted'] => {
    const e = emp.get(r.employeeId);
    const t = lt.get(r.leave!.leaveTypeId);
    if (t?.code === 'TAHUNAN' && e && e.tenureMonths < 12) return ['masa kerja < 12 bulan — belum berhak', 'red'];
    if (t?.deductsAnnual && e && (e.annualLeft ?? 0) - r.leave!.days < 0) return [`saldo kurang (sisa ${e.annualLeft ?? 0} hari)`, 'red'];
    const overlap = leaves.filter((o) => o.id !== r.id && o.status !== 'DITOLAK' && emp.get(o.employeeId)?.branchId === e?.branchId && o.leave!.from <= r.leave!.to && o.leave!.to >= r.leave!.from).length;
    if (overlap) return [`${overlap} rekan di ${e?.branchCode} juga libur di tanggal itu`, 'amber'];
    if (r.leave!.attachment) return ['surat terlampir', 'muted'];
    if (t && !t.deductsAnnual) return ['tidak memotong jatah cuti', 'muted'];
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
  const live = leaves.filter((r) => r.status !== 'DITOLAK' && r.status !== 'DIBATALKAN');
  const calRows = (() => {
    const m = new Map<string, HrRequestRow[]>();
    for (const r of live) if (ym(r.leave!.from) <= month && ym(r.leave!.to) >= month) m.set(r.employeeId, [...(m.get(r.employeeId) ?? []), r]);
    return [...m.entries()]
      .map(([id, rs]) => ({ e: emp.get(id), rs }))
      .filter((x) => x.e)
      .sort((a, b) => a.e!.branchCode.localeCompare(b.e!.branchCode) || a.e!.name.localeCompare(b.e!.name));
  })();
  const perDay = dates.map((d) => live.filter((r) => r.leave!.from <= d && r.leave!.to >= d).length);
  const maxDay = Math.max(1, ...perDay);
  const hol = new Map((L?.holidays ?? []).map((h) => [h.date, h]));
  const tCount = (code: (c: string) => boolean) => onLeaveToday.filter((r) => code(codeOf(r.leave!.leaveTypeId))).length;

  return (
    <div className="flex min-h-0 gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Header mode={mode} setMode={setMode} />
        <div className={clsx(CARD, 'flex flex-wrap items-center gap-2 p-2')}>
          <Dropdown variant="filter" prefix="Departemen" label="Filter departemen" value={dept} onChange={setDept} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(L?.departments ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
          <span className="hidden items-center gap-1.5 px-2 text-xs text-muted md:flex">
            <IconInfo size={13} />
            Alur: karyawan mengajukan dari HP → atasan → HR
          </span>
          <span className="flex-1" />
          <Button size="sm" variant={recording ? 'secondary' : 'primary'} className="transition hover:-translate-y-px hover:shadow-card" onClick={() => setRecording((x) => !x)}>
            {recording ? <IconClose size={14} /> : <IconPlus size={14} />} Catat cuti
          </Button>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile
            tone="ink"
            icon={<IconHourglass size={14} />}
            label="Menunggu persetujuan"
            value={waiting.length}
            unit="pengajuan"
            testId="kpi-waiting"
            chart={
              <div>
                <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-white/10">
                  <span
                    className="rounded-full bg-[#F2B93B] transition-[width] duration-500"
                    style={{
                      width: `${waiting.length ? ((waiting.length - atHr.length) / waiting.length) * 100 : 0}%`,
                    }}
                  />
                  <span
                    className="rounded-full bg-accent transition-[width] duration-500"
                    style={{
                      width: `${waiting.length ? (atHr.length / waiting.length) * 100 : 0}%`,
                    }}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 text-[11px] text-white/70">
                  <span className="flex items-center gap-1">
                    <span aria-hidden className="h-2 w-2 rounded-sm bg-[#F2B93B]" />
                    {waiting.length - atHr.length} di atasan
                  </span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden className="h-2 w-2 rounded-sm bg-accent" />
                    {atHr.length} giliran HR
                  </span>
                  {stale.length ? <span className="font-semibold text-[#F2B93B]">{stale.length} lewat 2 hari</span> : null}
                </div>
              </div>
            }
          />
          <KpiTile
            tone="blue"
            icon={<IconLeave size={14} />}
            label="Sedang cuti hari ini"
            value={onLeaveToday.length}
            unit="orang"
            chart={
              <div className="flex flex-col gap-1.5">
                {onLeaveToday.length ? (
                  <span className="flex -space-x-1.5" aria-hidden>
                    {onLeaveToday.slice(0, 6).map((r) => (
                      <span key={r.id} title={r.employeeName} className="rounded-full ring-2 ring-info-soft">
                        <Avatar name={r.employeeName} size={26} />
                      </span>
                    ))}
                  </span>
                ) : null}
                <span className="flex flex-wrap gap-1 text-[11px]">
                  {(
                    [
                      ['Tahunan', tCount((c) => c === 'TAHUNAN')],
                      ['Sakit', tCount((c) => c === 'SAKIT')],
                      ['Izin', tCount((c) => !['TAHUNAN', 'SAKIT'].includes(c))],
                    ] as const
                  ).map(([l, v]) => (
                    <span key={l} className="rounded-full bg-surface/70 px-2 py-0.5">
                      {l} <b>{v}</b>
                    </span>
                  ))}
                </span>
              </div>
            }
          />
          <KpiTile
            tone="green"
            icon={<IconCalendar size={14} />}
            label="Cuti 5 minggu ke depan"
            value={weeks.reduce((a, w) => a + w.n, 0)}
            unit="orang-minggu"
            chart={
              <div className="flex items-end gap-1.5" aria-hidden>
                {weeks.map((w, i) => (
                  <span key={i} className="group/w flex flex-1 flex-col items-center gap-0.5" title={`Minggu mulai ${fmtDate(w.a, { short: true, today })}: ${w.n} orang`}>
                    <span className="flex h-8 w-full items-end overflow-hidden rounded-[4px] bg-surface/60">
                      <span
                        className="w-full rounded-[4px] transition-all group-hover/w:opacity-80"
                        style={{
                          height: `${Math.max(8, (w.n / maxWeek) * 100)}%`,
                          background: i === peak && w.n ? '#D93A3A' : '#7DB213',
                        }}
                      />
                    </span>
                    <span className={clsx('text-[9.5px] leading-3', i === peak && w.n ? 'font-bold text-danger' : 'text-muted')}>M{i + 1}</span>
                  </span>
                ))}
              </div>
            }
            footer={
              weeks[peak]!.n ? (
                <span className="font-semibold text-danger">
                  Minggu ke-{peak + 1} paling padat — {weeks[peak]!.n} orang
                </span>
              ) : (
                'belum ada cuti terjadwal'
              )
            }
          />
          <KpiTile
            tone="red"
            icon={<IconAlertCircle size={14} />}
            label="Sisa cuti akan hangus"
            value={lapseDays}
            unit={`hari · ${lapsing.length} orang`}
            aside={<span className="rounded-full bg-surface/70 px-2 py-0.5 text-[11px] font-semibold text-danger">31 Des</span>}
            footer={
              <span className="flex flex-col gap-1.5">
                <span>sisa di atas 6 hari tidak dibawa ke tahun depan</span>
                <button type="button" onClick={() => flash(`Pengingat terkirim ke ${lapsing.length} orang: sisa cuti di atas 6 hari akan hangus.`)} className="flex w-fit items-center gap-1 rounded-full bg-danger px-2.5 py-1 text-[11px] font-semibold text-white transition hover:-translate-y-px hover:shadow-card">
                  <IconBell size={12} /> Ingatkan mereka
                </button>
              </span>
            }
          />
        </div>

        <Notice text={notice} />

        {recording ? (
          <section aria-label="Catat cuti" className={clsx(CARD, 'flex flex-col gap-3 p-4 ring-1 ring-accent-hover/40')}>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-lg bg-lime-tint">
                <IconPencil size={14} />
              </span>
              Catat cuti atas nama karyawan
              <span className="text-xs font-normal text-muted">— untuk cuti yang dikabarkan lewat telepon atau surat; langsung disetujui dan tercatat atas nama HR</span>
            </p>
            <div className="grid gap-2.5 md:grid-cols-[1.4fr_1fr_1fr_1fr_auto] md:items-end">
              <label className="flex flex-col gap-1 text-xs text-muted">
                Karyawan
                <Dropdown
                  label="Karyawan"
                  searchable
                  value={rec.employeeId}
                  onChange={(v) => setRec({ ...rec, employeeId: v })}
                  options={(employees.data ?? []).map((e) => ({
                    value: e.id,
                    label: e.name,
                    description: `${e.positionName} · ${e.branchCode}`,
                  }))}
                />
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
                className="h-10"
                disabled={!rec.employeeId || !rec.from || !rec.to || record.isPending}
                onClick={() =>
                  record.mutate(
                    {
                      employeeId: rec.employeeId,
                      input: {
                        leaveTypeId: rec.leaveTypeId,
                        from: rec.from,
                        to: rec.to,
                        reason: rec.reason || undefined,
                      },
                    },
                    {
                      onSuccess: (r) => (setRecording(false), setSelected(r.employeeId), flash(`${lt.get(rec.leaveTypeId)?.name} ${r.employeeName} dicatat dan langsung disetujui.`)),
                    },
                  )
                }
              >
                <IconCheck size={14} /> Simpan
              </Button>
            </div>
          </section>
        ) : null}

        <section aria-label="Pengajuan cuti" className={clsx(CARD, 'flex min-w-0 flex-col overflow-hidden')}>
          <div className="flex flex-wrap items-center gap-2 border-b border-surface-2 px-3 py-2.5">
            <TabStrip<HrRequestStatus>
              label="Status pengajuan"
              className="min-w-0"
              value={status}
              onChange={setStatus}
              tabs={(
                [
                  ['MENUNGGU', 'Menunggu', '#F2B93B'],
                  ['DISETUJUI', 'Disetujui', '#7DB213'],
                  ['DITOLAK', 'Ditolak', '#D93A3A'],
                ] as const
              ).map(([k, l, c]) => ({
                key: k,
                count: k === 'MENUNGGU' ? waiting.length : leaves.filter((r) => r.status === k).length,
                label: (
                  <>
                    {l}
                    <span aria-hidden className="order-first h-1.5 w-1.5 rounded-full" style={{ background: c }} />
                  </>
                ),
              }))}
            />
            <span className="ml-auto flex items-center gap-1.5 pr-1 text-[11.5px] text-muted">
              <IconInfo size={13} />
              {status === 'MENUNGGU' ? 'yang giliran HR di atas · klik baris untuk melihat saldo' : 'terbaru di atas · klik baris untuk melihat saldo'}
            </span>
          </div>
          <div className="scroll-fancy overflow-x-auto">
            <table className="w-full min-w-[920px] border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-muted">
                  {['KARYAWAN', 'JENIS', 'TANGGAL', 'LAMA', 'SALDO CUTI', 'ALUR PERSETUJUAN', ''].map((h, i) => (
                    <th key={i} className={clsx('border-b border-surface-2 bg-background/60 py-2.5', i === 0 ? 'px-4' : i === 6 ? 'px-4' : 'px-2', i === 3 && 'text-right')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const e = emp.get(r.employeeId);
                  const t = lt.get(r.leave!.leaveTypeId);
                  const [w, wt] = warn(r);
                  const age = today ? daysBetween(r.createdAt.slice(0, 10), today) : 0;
                  const atHrNow = r.waitingFor?.role === 'HR';
                  const sel = selectedId === r.employeeId;
                  const td = clsx('border-b border-surface-2 transition-colors', sel ? 'bg-lime-tint/60' : 'group-hover:bg-background');
                  const left = e?.annualLeft ?? null;
                  return (
                    <Fragment key={r.id}>
                      <tr onClick={() => setSelected(r.employeeId)} className={clsx('group cursor-pointer', sel && 'shadow-[inset_3px_0_0_var(--color-accent-hover)]')} data-testid="leave-row">
                        <td className={clsx(td, 'px-4 py-2.5')}>
                          <span className="flex items-center gap-2.5">
                            <Avatar name={r.employeeName} />
                            <span className="min-w-0">
                              <span className="block font-semibold">{r.employeeName}</span>
                              <span className="block text-[11px] text-muted">{r.employeeJob}</span>
                            </span>
                          </span>
                        </td>
                        <td className={clsx(td, 'px-2 py-2.5')}>
                          <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap" style={{ background: `${t?.color}1F` }}>
                            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: t?.color }} />
                            {t?.name}
                          </span>
                          {r.leave!.attachment ? (
                            <span className="mt-1 flex items-center gap-1 text-[10.5px] text-muted">
                              <IconFile size={11} /> surat terlampir
                            </span>
                          ) : null}
                        </td>
                        <td className={clsx(td, 'px-2 py-2.5 text-xs')}>
                          <span className="flex items-center gap-1.5 font-medium">
                            <IconCalendar size={12} className="text-muted" />
                            {dayName(weekday(r.leave!.from))} {fmtDate(r.leave!.from, { short: true, today })}
                            {r.leave!.to !== r.leave!.from ? ` – ${dayName(weekday(r.leave!.to))} ${fmtDate(r.leave!.to, { short: true, today })}` : ''}
                          </span>
                          {w && w !== 'surat terlampir' ? (
                            <span className={clsx('mt-0.5 flex items-center gap-1 text-[11px]', wt === 'red' ? 'font-semibold text-danger' : wt === 'amber' ? 'text-warning' : 'text-muted')}>
                              {wt !== 'muted' ? <IconAlertCircle size={11} /> : null}
                              {w}
                            </span>
                          ) : null}
                        </td>
                        <td className={clsx(td, 'tabular px-2 py-2.5 text-right whitespace-nowrap')}>
                          <b className="text-[14px]">{String(r.leave!.days).replace('.', ',')}</b> <span className="text-[11px] text-muted">hari</span>
                        </td>
                        <td className={clsx(td, 'px-2 py-2.5 text-xs')}>
                          {t?.deductsAnnual && left !== null ? (
                            <span className="flex flex-col gap-1">
                              <span className="tabular whitespace-nowrap">
                                {r.status === 'MENUNGGU' ? (
                                  <>
                                    {left} → <b className={left - r.leave!.days < 0 ? 'text-danger' : ''}>{left - r.leave!.days}</b> hari
                                  </>
                                ) : (
                                  `sisa ${left} hari`
                                )}
                              </span>
                              <span className="flex h-1 w-20 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                                <span
                                  className="bg-accent-hover"
                                  style={{
                                    width: `${(Math.max(0, r.status === 'MENUNGGU' ? left - r.leave!.days : left) / 12) * 100}%`,
                                  }}
                                />
                                {r.status === 'MENUNGGU' ? (
                                  <span
                                    className="bg-[#F2B93B]"
                                    style={{
                                      width: `${(Math.min(left, r.leave!.days) / 12) * 100}%`,
                                    }}
                                  />
                                ) : null}
                              </span>
                            </span>
                          ) : (
                            <span className="text-muted">tidak dipotong</span>
                          )}
                        </td>
                        <td className={clsx(td, 'px-2 py-2.5 text-[11px]')}>
                          <span className="flex items-center gap-1">
                            {r.steps.map((s, i) => {
                              const done = s.decision === 'SETUJU';
                              const no = s.decision === 'TOLAK';
                              const now = r.status === 'MENUNGGU' && r.waitingFor === s;
                              return (
                                <span key={i} className="flex items-center gap-1">
                                  {i ? <span aria-hidden className={clsx('h-px w-3', done || now ? 'bg-accent-hover' : 'bg-border')} /> : null}
                                  <span className={clsx('flex items-center gap-1 rounded-full px-1.5 py-0.5 font-semibold', done ? 'bg-success-soft text-success' : no ? 'bg-danger-soft text-danger' : now ? 'bg-warning-soft text-warning ring-1 ring-warning/30' : 'bg-surface-2 text-muted')}>
                                    {done ? <IconCheck size={10} /> : no ? <IconClose size={10} /> : now ? <IconClock size={10} /> : null}
                                    {s.role === 'HR' ? 'HR' : 'Atasan'}
                                  </span>
                                </span>
                              );
                            })}
                            {r.status === 'MENUNGGU' ? (
                              <span className={clsx('ml-1.5 whitespace-nowrap', age >= 2 ? 'font-semibold text-danger' : 'text-muted')}>{age === 0 ? 'diajukan hari ini' : age === 1 ? 'sejak kemarin' : `sejak ${age} hari`}</span>
                            ) : (
                              <span className="ml-1.5">
                                <RequestStatusPill status={r.status} />
                              </span>
                            )}
                          </span>
                        </td>
                        <td className={clsx(td, 'px-4 py-2.5 text-right')} onClick={(ev) => ev.stopPropagation()}>
                          {r.status !== 'MENUNGGU' ? null : atHrNow ? (
                            <span className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  decide.mutate(
                                    { id: r.id, as: 'HR', input: { decision: 'SETUJU' } },
                                    {
                                      onSuccess: () => flash(`Cuti ${r.employeeName} disetujui — dikabari lewat HP.`),
                                    },
                                  )
                                }
                                className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card"
                              >
                                <IconCheck size={13} />
                                Setujui
                              </button>
                              <button type="button" onClick={() => (setRejecting(rejecting === r.id ? null : r.id), setWhy(''))} className={clsx('inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold transition hover:-translate-y-px', rejecting === r.id ? 'bg-danger-soft text-danger' : 'bg-background hover:bg-surface hover:shadow-card')}>
                                <IconClose size={12} />
                                Tolak
                              </button>
                            </span>
                          ) : (
                            <span className="flex items-center justify-end gap-1.5 text-[11px] text-muted">
                              menunggu atasan
                              <button
                                type="button"
                                onClick={() =>
                                  remind.mutate(r.id, {
                                    onSuccess: () => flash(`Atasan ${r.employeeName.split(' ')[0]} diingatkan.`),
                                  })
                                }
                                className="inline-flex h-8 items-center gap-1 rounded-full bg-background px-3 text-xs font-semibold text-foreground transition hover:-translate-y-px hover:bg-surface hover:shadow-card"
                              >
                                <IconBell size={12} />
                                Ingatkan
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                      {rejecting === r.id ? (
                        <tr>
                          <td colSpan={7} className="border-b border-surface-2 bg-danger-soft/40 px-4 py-2.5">
                            <form
                              className="flex flex-wrap items-center gap-2"
                              onSubmit={(ev) => {
                                ev.preventDefault();
                                decide.mutate(
                                  { id: r.id, as: 'HR', input: { decision: 'TOLAK', note: why } },
                                  {
                                    onSuccess: () => (setRejecting(null), flash(`Cuti ${r.employeeName} ditolak — alasan dikirim ke HP-nya.`)),
                                  },
                                );
                              }}
                            >
                              <span className="flex items-center gap-1.5 text-xs font-semibold text-danger">
                                <IconAlertCircle size={13} />
                                Alasan menolak
                              </span>
                              <Input aria-label="Alasan menolak" value={why} onChange={(ev) => setWhy(ev.target.value)} placeholder={`mis. "toko kurang orang tgl ${Number(r.leave!.from.slice(8))}, bisa geser?"`} className="h-9 min-w-0 flex-1 text-xs" />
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
                    <td colSpan={7} className="py-12 text-center text-muted">
                      <span className="flex flex-col items-center gap-2">
                        <IconCheckCircle size={22} className="text-success" />
                        {status === 'MENUNGGU' ? 'Tidak ada pengajuan yang menunggu.' : 'Belum ada pengajuan di sini.'}
                      </span>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-label="Kalender cuti tim" className={clsx(CARD, 'min-w-0 overflow-hidden')}>
          <div className="flex flex-wrap items-center gap-2.5 border-b border-surface-2 px-4 py-3">
            <div className="mr-auto">
              <p className="text-sm font-semibold">Kalender cuti tim</p>
              <p className="text-[11.5px] text-muted">siapa yang libur kapan — klik nama untuk melihat saldonya</p>
            </div>
            <span className="flex h-10 items-center gap-1 rounded-full bg-background px-1">
              <button type="button" aria-label="Bulan sebelumnya" onClick={() => setMonthOffset((m) => m - 1)} className={NAV_BTN}>
                <IconChevronRight size={16} className="rotate-180" />
              </button>
              <span className="flex items-center gap-1.5 px-1 text-[13px] font-semibold" data-testid="cal-month">
                <IconCalendar size={14} className="text-muted" />
                {month ? `${monthName(Number(month.slice(5)))} ${month.slice(0, 4)}` : ''}
              </span>
              <button type="button" aria-label="Bulan berikutnya" onClick={() => setMonthOffset((m) => m + 1)} className={NAV_BTN}>
                <IconChevronRight size={16} />
              </button>
            </span>
          </div>
          <div className="flex flex-wrap gap-x-3.5 gap-y-1 border-b border-surface-2 bg-background/50 px-4 py-2 text-[11px] text-muted">
            {[
              ['#7DB213', 'cuti tahunan'],
              ['#2F6FE4', 'sakit'],
              ['#A16207', 'izin lain'],
            ].map(([c, l]) => (
              <span key={l} className="flex items-center gap-1.5">
                <span aria-hidden className="h-2.5 w-4 rounded-[3px]" style={{ background: c }} />
                {l}
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-4 rounded-[3px] border-[1.5px] border-dashed border-accent-hover" />
              masih menunggu
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-danger-soft ring-1 ring-danger/30" />
              libur nasional
            </span>
          </div>
          <div className="scroll-fancy overflow-x-auto" tabIndex={0} role="group" aria-label="Kalender cuti, geser ke samping untuk melihat semua tanggal">
            <div className="min-w-[820px] px-4 pt-2 pb-3">
              <div className="grid grid-cols-[190px_1fr] text-[10px] text-muted">
                <span />
                <span className="grid" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>
                  {dates.map((d) => (
                    <span key={d} title={hol.get(d)?.name} className="flex flex-col items-center">
                      <span className={clsx('flex h-5 w-5 items-center justify-center rounded-full', d === today ? 'bg-primary font-bold text-primary-foreground' : hol.get(d) ? 'font-bold text-danger' : weekday(d) >= 5 ? 'text-muted' : 'text-foreground')}>{Number(d.slice(8))}</span>
                      <span className="text-[8.5px]">{dayName(weekday(d))[0]}</span>
                    </span>
                  ))}
                </span>
              </div>
              {calRows.length === 0 ? (
                <p className="flex items-center justify-center gap-2 py-8 text-center text-xs text-muted">
                  <IconCalendarCheck size={16} /> Tidak ada cuti di bulan ini.
                </p>
              ) : null}
              {calRows.map(({ e, rs }) => (
                <button key={e!.id} type="button" onClick={() => setSelected(e!.id)} className={clsx('group grid h-[34px] w-full grid-cols-[190px_1fr] items-center rounded-lg text-left transition', selectedId === e!.id ? 'bg-lime-tint/70' : 'hover:bg-background')} data-testid="cal-row">
                  <span className="flex min-w-0 items-center gap-2 pr-2 pl-1">
                    <Avatar name={e!.name} size={24} />
                    <span className="min-w-0 truncate text-xs">
                      <b className="font-medium">{e!.name}</b> <span className="font-mono text-[10.5px] text-muted">{e!.branchCode}</span>
                    </span>
                  </span>
                  <span className="relative grid h-[34px]" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>
                    {dates.map((d) => (
                      <span key={d} className={clsx('border-l border-surface-2/70', hol.get(d) ? 'bg-danger-soft/70' : weekday(d) >= 5 && 'bg-background/80', d === today && 'bg-lime-tint')} />
                    ))}
                    {rs.map((r) => {
                      const a = r.leave!.from < dates[0]! ? dates[0]! : r.leave!.from;
                      const b = r.leave!.to > dates[dates.length - 1]! ? dates[dates.length - 1]! : r.leave!.to;
                      const i = dates.indexOf(a);
                      const n = daysBetween(a, b) + 1;
                      const c = TYPE_COLOR(codeOf(r.leave!.leaveTypeId));
                      const pending = r.status === 'MENUNGGU';
                      return (
                        <span
                          key={r.id}
                          title={`${e!.name} · ${lt.get(r.leave!.leaveTypeId)?.name} · ${fmtDate(r.leave!.from)} – ${fmtDate(r.leave!.to)}${pending ? ' · masih menunggu' : ''}`}
                          className="absolute top-[8px] box-border h-[18px] overflow-hidden rounded-md px-1.5 text-[10px] leading-[16px] font-semibold whitespace-nowrap shadow-[0_1px_2px_rgb(15_20_27/0.12)] transition group-hover:top-[7px] group-hover:h-5 group-hover:leading-[18px]"
                          style={{
                            left: `calc(${(i / dates.length) * 100}% + 1px)`,
                            width: `calc(${(n / dates.length) * 100}% - 2px)`,
                            ...(pending
                              ? {
                                  border: `1.5px dashed ${c}`,
                                  background: `${c}1A`,
                                  color: 'var(--color-foreground)',
                                }
                              : { background: c, color: inkOn(c) }),
                          }}
                        >
                          {n > 1 ? lt.get(r.leave!.leaveTypeId)?.name : ''}
                        </span>
                      );
                    })}
                  </span>
                </button>
              ))}
              {calRows.length ? (
                <div className="mt-1 grid grid-cols-[190px_1fr] items-center border-t border-surface-2 pt-2">
                  <span className="pl-1 text-[11px] font-semibold text-muted">Jumlah orang cuti</span>
                  <span className="grid gap-px" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>
                    {perDay.map((n, i) => (
                      <span
                        key={dates[i]}
                        title={`${fmtDate(dates[i]!, { short: true, today })}: ${n} orang cuti`}
                        className="flex h-5 items-center justify-center rounded-[4px] text-[9.5px] font-bold"
                        style={{
                          background: n ? `rgb(125 178 19 / ${0.15 + (n / maxDay) * 0.55})` : 'transparent',
                          color: n ? '#2F4F00' : 'transparent',
                        }}
                      >
                        {n || ''}
                      </span>
                    ))}
                  </span>
                </div>
              ) : null}
            </div>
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
  const dot = (k: string) => (k === 'GRANT' || k === 'CARRY' ? '#7DB213' : k === 'EXPIRE' ? '#D93A3A' : k === 'ADJUST' ? '#4338CA' : '#0F141B');
  return (
    <aside aria-label="Buku saldo cuti" className={clsx(auto && 'max-2xl:hidden', 'fixed inset-y-3 right-3 z-40 flex w-[min(350px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-panel bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_8px_24px_rgb(15_20_27/0.1)] 2xl:sticky 2xl:top-3 2xl:z-auto 2xl:max-h-[calc(100vh-1.5rem)] 2xl:w-[350px] 2xl:shrink-0 2xl:self-start')}>
      <div className="flex flex-col gap-3.5 bg-[linear-gradient(140deg,var(--color-hr-soft),color-mix(in_srgb,var(--color-hr-soft)_40%,var(--color-surface)))] px-[18px] py-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded-full ring-2 ring-surface">
            <Avatar name={e.name} size={42} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold" data-testid="ledger-name">
              {e.name}
            </span>
            <span className="block truncate text-xs text-muted">
              {e.positionName} · masuk {fmtDate(e.joinDate)}
            </span>
          </span>
          <button type="button" aria-label="Tutup buku saldo" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full bg-surface transition hover:shadow-card">
            <IconClose size={15} />
          </button>
        </div>
        {l && l.entries.length ? (
          <div className="flex items-center gap-4 rounded-2xl bg-surface/80 p-3">
            <Ring pct={Math.max(0, Math.min(100, (l.balance / quota) * 100))} size={76} color="#7DB213" label={String(l.balance)} />
            <div className="flex flex-1 flex-col gap-1 text-xs">
              <span className="text-[13px] font-semibold">Cuti tahunan {today.slice(0, 4)}</span>
              <span className="flex justify-between">
                <span className="text-muted">Sisa sekarang</span>
                <b data-testid="ledger-balance">{l.balance} hari</b>
              </span>
              <span className="flex justify-between">
                <span className="text-muted">Sedang diajukan</span>
                <span className={l.pending ? 'font-semibold text-warning' : ''}>{l.pending ? `− ${Math.abs(l.pending)} hari` : '—'}</span>
              </span>
              <span className="flex justify-between border-t border-surface-2 pt-1">
                <span className="text-muted">Kalau disetujui</span>
                <b className="text-success">{l.afterPending} hari</b>
              </span>
            </div>
          </div>
        ) : (
          <p className="flex gap-2 rounded-2xl bg-surface/80 p-3 text-xs text-muted">
            <IconInfo size={14} className="mt-px shrink-0" />
            Belum berhak cuti tahunan — masa kerja belum 12 bulan.
          </p>
        )}
      </div>
      <TabStrip<'saldo' | 'riwayat'>
        label="Isi buku saldo"
        className="border-b border-surface-2 px-3 py-2"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'saldo', label: 'Buku saldo', count: entries.length },
          { key: 'riwayat', label: 'Riwayat cuti', count: requests.length },
        ]}
      />
      <div className="scroll-fancy min-h-0 flex-1 overflow-y-auto px-[18px] py-3">
        {tab === 'saldo' ? (
          <>
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted">SETIAP PERUBAHAN SALDO TERCATAT</p>
            <ul data-testid="ledger-list" className="relative flex flex-col">
              {entries.length ? <span aria-hidden className="absolute top-2 bottom-2 left-[5px] w-px bg-surface-2" /> : null}
              {entries.map((x) => (
                <li key={x.id} className="relative grid grid-cols-[12px_1fr_auto] items-start gap-3 rounded-lg py-2 transition hover:bg-background">
                  <span aria-hidden className={clsx('relative mt-1 h-[11px] w-[11px] rounded-full ring-2 ring-surface', x.kind === 'PENDING' && 'border-2 border-dashed border-warning bg-surface')} style={x.kind === 'PENDING' ? undefined : { background: dot(x.kind) }} />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium">{x.note}</span>
                    <span className="block text-[11px] text-muted">
                      {LEDGER_KINDS[x.kind]} · {fmtDate(x.date, { short: true, today })} · {x.by}
                    </span>
                  </span>
                  <span className={clsx('tabular pr-1 text-right font-bold', x.amount > 0 ? 'text-success' : x.kind === 'EXPIRE' ? 'text-danger' : x.kind === 'PENDING' ? 'text-warning' : '')}>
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
          <ul className="flex flex-col gap-1">
            {requests.map((r) => (
              <li key={r.id} className="flex items-center gap-2.5 rounded-xl px-2 py-2 text-[12.5px] transition hover:bg-background">
                <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-background text-muted">
                  <IconCalendar size={13} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{typeName(r.leave!.leaveTypeId)}</span>
                  <span className="block text-[11px] text-muted">
                    {fmtDate(r.leave!.from, { short: true, today })}
                    {r.leave!.to !== r.leave!.from ? ` – ${fmtDate(r.leave!.to, { short: true, today })}` : ''} · {r.leave!.days} hari
                  </span>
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
              adjust.mutate(
                {
                  employeeId: e.id,
                  leaveTypeId: lookups.data?.leaveTypes.find((t) => t.code === 'TAHUNAN')?.id ?? '',
                  amount,
                  note,
                },
                { onSuccess: () => (setOpen(false), setNote('')) },
              );
            }}
          >
            <span className="flex items-center gap-2 text-xs">
              <span className="text-muted">Ubah saldo</span>
              <button type="button" aria-label="Kurangi setengah hari" onClick={() => setAmount((a) => Math.round((a - 0.5) * 2) / 2 || -0.5)} className="h-8 w-8 rounded-full bg-background transition hover:bg-surface-2">
                −
              </button>
              <span className={clsx('tabular w-12 text-center text-base font-semibold', amount > 0 ? 'text-success' : 'text-danger')} data-testid="adjust-amount">
                {amount > 0 ? '+' : ''}
                {String(amount).replace('.', ',')}
              </span>
              <button type="button" aria-label="Tambah setengah hari" onClick={() => setAmount((a) => Math.round((a + 0.5) * 2) / 2 || 0.5)} className="h-8 w-8 rounded-full bg-background transition hover:bg-surface-2">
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
            <IconPlus size={14} /> Penyesuaian saldo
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
  const approved = ot.filter((r) => r.status === 'DISETUJUI');
  const approvedMin = approved.reduce((a, r) => a + r.overtime!.minutes, 0);
  const actual = (recap.data ?? []).filter((r) => r.totals.overtimeMinutes > 0).sort((a, b) => b.totals.overtimeMinutes - a.totals.overtimeMinutes);
  const actualMin = actual.reduce((a, r) => a + r.totals.overtimeMinutes, 0);
  const maxMin = Math.max(1, ...actual.map((r) => r.totals.overtimeMinutes));
  const approvedBy = new Map<string, number>();
  for (const r of approved) approvedBy.set(r.employeeId, (approvedBy.get(r.employeeId) ?? 0) + r.overtime!.minutes);
  const noRequest = Math.max(0, actual.length - approved.length);
  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 3500);
  };
  return (
    <div className="flex flex-col gap-3">
      <Header mode={mode} setMode={setMode} />
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile tone="ink" icon={<IconHourglass size={14} />} label="Pengajuan menunggu" value={waiting.length} unit="pengajuan" footer="atasan menyetujui dari menu Tim saya" testId="kpi-ot-waiting" />
        <KpiTile
          tone="hr"
          icon={<IconCheckCircle size={14} />}
          label="Lembur disetujui"
          value={Math.round(approvedMin / 60)}
          unit={`jam · ${approved.length} pengajuan`}
          chart={
            <div className="h-2 overflow-hidden rounded-full bg-surface/70">
              <div
                className="h-2 rounded-full bg-hr"
                style={{
                  width: `${actualMin ? Math.min(100, (approvedMin / actualMin) * 100) : 0}%`,
                }}
              />
            </div>
          }
          footer={actualMin ? `${Math.round((approvedMin / actualMin) * 100)}% dari lembur aktual sudah ada pengajuannya` : 'dari pengajuan'}
        />
        <KpiTile tone="amber" icon={<IconTimer size={14} />} label="Lembur aktual bulan ini" value={Math.round(actualMin / 60)} unit={`jam · ${actual.length} orang`} footer="dari absen pulang ≥ 30 menit lewat jadwal" />
        <KpiTile tone="blue" icon={<IconAlertCircle size={14} />} label="Lembur tanpa pengajuan" value={noRequest} unit="orang" footer="perlu dicek sebelum dibayar di Penggajian (HRD-2)" />
      </div>
      <Notice text={notice} />
      <div className="grid items-start gap-3 xl:grid-cols-[1.35fr_1fr]">
        <section aria-label="Pengajuan lembur" className={clsx(CARD, 'overflow-hidden')}>
          <div className="border-b border-surface-2 px-4 py-3">
            <p className="text-sm font-semibold">Pengajuan lembur</p>
            <p className="text-[11.5px] text-muted">diajukan karyawan dari HP, disetujui atasannya</p>
          </div>
          <div className="scroll-fancy overflow-x-auto">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-muted">
                  {['KARYAWAN', 'TANGGAL & JAM', 'KEPERLUAN', 'STATUS', ''].map((h, i) => (
                    <th key={i} className={clsx('border-b border-surface-2 bg-background/60 py-2.5', i === 0 || i === 4 ? 'px-4' : 'px-2')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ot.map((r) => (
                  <tr key={r.id} className="group" data-testid="ot-row">
                    <td className="border-b border-surface-2 px-4 py-2.5 transition-colors group-hover:bg-background">
                      <span className="flex items-center gap-2.5">
                        <Avatar name={r.employeeName} />
                        <span className="min-w-0">
                          <span className="block font-semibold">{r.employeeName}</span>
                          <span className="block text-[11px] text-muted">{r.employeeJob}</span>
                        </span>
                      </span>
                    </td>
                    <td className="border-b border-surface-2 px-2 py-2.5 text-xs transition-colors group-hover:bg-background">
                      <span className="flex items-center gap-1.5 font-medium">
                        <IconCalendar size={12} className="text-muted" />
                        {dayName(weekday(r.overtime!.date))} {fmtDate(r.overtime!.date, { short: true, today })}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-muted">
                        <IconClock size={11} />
                        {r.overtime!.start.replace(':', '.')}–{r.overtime!.end.replace(':', '.')}
                        <span className="rounded-full bg-hr-soft px-1.5 font-sans font-semibold text-foreground">{Math.round(r.overtime!.minutes / 60)} jam</span>
                      </span>
                    </td>
                    <td className="max-w-[220px] border-b border-surface-2 px-2 py-2.5 text-xs text-muted transition-colors group-hover:bg-background">{r.reason}</td>
                    <td className="border-b border-surface-2 px-2 py-2.5 transition-colors group-hover:bg-background">
                      <RequestStatusPill status={r.status} />
                    </td>
                    <td className="border-b border-surface-2 px-4 py-2.5 text-right transition-colors group-hover:bg-background">
                      {r.status === 'MENUNGGU' ? (
                        <button
                          type="button"
                          onClick={() =>
                            remind.mutate(r.id, {
                              onSuccess: () => flash(`Atasan ${r.employeeName.split(' ')[0]} diingatkan.`),
                            })
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-background px-3 text-xs font-semibold transition hover:-translate-y-px hover:bg-surface hover:shadow-card"
                        >
                          <IconBell size={12} />
                          Ingatkan atasan
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {ot.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-muted">
                      Belum ada pengajuan lembur.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
        <section aria-label="Lembur aktual" className={clsx(CARD, 'flex flex-col p-4')}>
          <p className="flex items-center text-sm font-semibold">
            Lembur aktual bulan ini
            <span className="ml-auto text-[11px] font-normal text-muted">10 terbanyak</span>
          </p>
          <p className="mb-3 text-[11.5px] text-muted">dihitung dari absen pulang yang lewat jadwal</p>
          {recap.isLoading ? <p className="text-xs text-muted">Menghitung…</p> : null}
          <div className="flex flex-col gap-0.5">
            {actual.slice(0, 10).map((r, i) => {
              const ok = approvedBy.get(r.employeeId) ?? 0;
              return (
                <div key={r.employeeId} className="grid grid-cols-[18px_26px_minmax(0,9rem)_1fr_38px] items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs transition hover:bg-background" title={`${r.name}: ${Math.round(r.totals.overtimeMinutes / 60)} jam aktual · ${Math.round(ok / 60)} jam diajukan`}>
                  <span className="tabular text-[11px] text-muted">{i + 1}</span>
                  <Avatar name={r.name} size={26} />
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="relative h-2.5 overflow-hidden rounded-full bg-surface-2">
                    <span className="absolute inset-y-0 left-0 rounded-full bg-hr transition-[width] duration-700" style={{ width: `${(r.totals.overtimeMinutes / maxMin) * 100}%` }} />
                    {ok ? (
                      <span
                        className="absolute inset-y-0 left-0 rounded-full bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.55)_0_3px,transparent_3px_6px)]"
                        style={{
                          width: `${(Math.min(ok, r.totals.overtimeMinutes) / maxMin) * 100}%`,
                        }}
                      />
                    ) : null}
                  </span>
                  <span className="tabular text-right font-semibold">{Math.round(r.totals.overtimeMinutes / 60)}j</span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-4 rounded-full bg-hr" />
              lembur aktual
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-4 rounded-full bg-hr bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.55)_0_3px,transparent_3px_6px)]" />
              sudah ada pengajuan
            </span>
          </p>
          <p className="mt-2 flex gap-1.5 rounded-xl bg-background px-3 py-2 text-[11px] text-muted">
            <IconInfo size={12} className="mt-px shrink-0" />
            Jam lembur dihitung dari absen pulang, bukan dari pengajuan. Upahnya dihitung di Penggajian (HRD-2).
          </p>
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
  const waitingN = list.filter((r) => r.status === 'MENUNGGU').length;
  return (
    <div className="flex flex-col gap-3">
      <Header mode={mode} setMode={setMode} />
      <div className="grid gap-2.5 sm:grid-cols-3">
        <KpiTile tone="ink" icon={<IconHourglass size={14} />} label="Menunggu persetujuan HR" value={waitingN} unit="perubahan" />
        <KpiTile tone="green" icon={<IconCheckCircle size={14} />} label="Disetujui" value={list.filter((r) => r.status === 'DISETUJUI').length} unit="perubahan" footer="data baru sudah berlaku" />
        <KpiTile tone="red" icon={<IconClose size={14} />} label="Ditolak" value={list.filter((r) => r.status === 'DITOLAK').length} unit="perubahan" footer="alasan dikirim ke HP karyawan" />
      </div>
      <section aria-label="Perubahan data diri" className={clsx(CARD, 'overflow-hidden')}>
        <div className="flex items-center gap-2 border-b border-surface-2 px-4 py-3">
          <div className="mr-auto">
            <p className="text-sm font-semibold">Perubahan data diri</p>
            <p className="text-[11.5px] text-muted">Diajukan karyawan dari HP. Data baru berlaku setelah disetujui di sini.</p>
          </div>
        </div>
        <div className="scroll-fancy overflow-x-auto">
          <table className="w-full min-w-[680px] border-separate border-spacing-0 text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] font-semibold tracking-wide text-muted">
                {['KARYAWAN', 'DATA', 'LAMA → BARU', 'STATUS', ''].map((h, i) => (
                  <th key={i} className={clsx('border-b border-surface-2 bg-background/60 py-2.5', i === 0 || i === 4 ? 'px-4' : 'px-2')}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="group" data-testid="data-request">
                  <td className="border-b border-surface-2 px-4 py-2.5 transition-colors group-hover:bg-background">
                    <span className="flex items-center gap-2.5">
                      <Avatar name={r.employeeName} />
                      <span className="min-w-0">
                        <span className="block font-semibold">{r.employeeName}</span>
                        <span className="block text-[11px] text-muted">
                          {r.employeeJob} · diajukan {fmtDate(r.createdAt.slice(0, 10), { short: true, today })}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="border-b border-surface-2 px-2 py-2.5 transition-colors group-hover:bg-background">
                    <span className="rounded-full bg-background px-2 py-0.5 text-[11.5px] font-semibold">{r.data!.field}</span>
                  </td>
                  <td className="border-b border-surface-2 px-2 py-2.5 text-xs transition-colors group-hover:bg-background">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-danger-soft/60 px-1.5 py-0.5 text-muted line-through">{r.data!.from || '—'}</span>
                      <IconArrowRight size={12} className="text-muted" />
                      <b className="rounded-md bg-success-soft px-1.5 py-0.5 font-semibold text-foreground">{r.data!.to}</b>
                    </span>
                  </td>
                  <td className="border-b border-surface-2 px-2 py-2.5 transition-colors group-hover:bg-background">
                    <RequestStatusPill status={r.status} />
                  </td>
                  <td className="border-b border-surface-2 px-4 py-2.5 text-right transition-colors group-hover:bg-background">
                    {r.status !== 'MENUNGGU' ? null : rejecting === r.id ? (
                      <span className="flex items-center justify-end gap-1.5">
                        <Input aria-label="Alasan menolak" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Alasan" className="h-8 w-44 text-xs" />
                        <button type="button" disabled={!note.trim()} onClick={() => decide.mutate({ id: r.id, as: 'HR', input: { decision: 'TOLAK', note } }, { onSuccess: () => (setRejecting(null), setNote('')) })} className="h-8 rounded-full bg-danger px-3 text-xs font-semibold text-white disabled:opacity-40">
                          Tolak
                        </button>
                      </span>
                    ) : (
                      <span className="flex justify-end gap-1.5">
                        <button type="button" onClick={() => setRejecting(r.id)} className="inline-flex h-8 items-center gap-1 rounded-full bg-background px-3 text-xs font-semibold transition hover:-translate-y-px hover:bg-surface hover:shadow-card">
                          <IconClose size={12} />
                          Tolak
                        </button>
                        <button type="button" onClick={() => decide.mutate({ id: r.id, as: 'HR', input: { decision: 'SETUJU' } })} className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
                          <IconCheck size={13} />
                          Setujui
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {list.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    Belum ada pengajuan perubahan data.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
