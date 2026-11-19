'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { addDays, weekday, type HrDayStatus } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { SearchInput } from '@/components/kit';
import { useClosePeriod, useConfirmAbsent, useFixDay, useHrLookups, useHrRequests, useMachinePins, useMapPin, useMonthRecap, usePeriod, useSetLeadChecked, type MonthRow } from '../data';
import { avatarColor, dayName, fmtDate, fmtNumber, initialsOf, monthName } from '../format';
import { KpiTile, PreviewBanner, Stepper, type Step } from '../ui';

const CELL: Partial<Record<HrDayStatus, [string, string, string]>> = {
  HADIR: ['', '#7DB21359', 'hadir'],
  BERLANGSUNG: ['', '#7DB21359', 'sedang bekerja'],
  PULANG_CEPAT: ['P', '#F2B93B', 'pulang cepat'],
  TERLAMBAT: ['T', '#F2B93B', 'terlambat'],
  ALPA: ['A', '#D93A3A', 'alpa'],
  CUTI: ['C', '#2F6FE4', 'cuti'],
  SAKIT: ['S', '#6FA0F0', 'sakit'],
  IZIN: ['I', '#6FA0F0', 'izin'],
  LIBUR: ['', 'var(--color-surface-2)', 'libur'],
  LUPA_PULANG: ['!', 'transparent', 'lupa absen pulang'],
};
const PAGE = 20;
const ym = (iso: string) => iso.slice(0, 7);
const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

export function RekapView() {
  const lookups = useHrLookups();
  const L = lookups.data;
  const today = L?.today ?? '';
  const [monthOffset, setMonthOffset] = useState(-1);
  const month = today ? shiftMonth(ym(today), monthOffset) : '';
  const recap = useMonthRecap(month);
  const period = usePeriod(month);
  const reqs = useHrRequests({ status: 'MENUNGGU' });
  const pins = useMachinePins();
  const fix = useFixDay();
  const confirm = useConfirmAbsent();
  const setLead = useSetLeadChecked();
  const close = useClosePeriod();
  const mapPin = useMapPin();
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(true);
  const [page, setPage] = useState(1);
  const [fixing, setFixing] = useState<string | null>(null);
  const [fixTime, setFixTime] = useState('15:05');
  const [fixWhy, setFixWhy] = useState('Lupa absen pulang — dikonfirmasi atasan');

  const rows = useMemo(() => recap.data ?? [], [recap.data]);
  const p = period.data;
  const closed = !!p?.closed;
  const monthEnded = !!month && !!today && shiftMonth(month, 1) <= ym(today);
  const first = month ? `${month}-01` : '';
  const dates = useMemo(() => {
    if (!first) return [] as string[];
    const out: string[] = [];
    for (let d = first; ym(d) === month; d = addDays(d, 1)) out.push(d);
    return out;
  }, [first, month]);

  const forgot = rows.flatMap((r) => r.days.filter((d) => d.status === 'LUPA_PULANG' && d.date <= today).map((d) => ({ r, date: d.date, shiftId: d.shiftId })));
  const absentKeys = rows.flatMap((r) => r.days.filter((d) => d.status === 'ALPA').map((d) => `${r.employeeId}|${d.date}`));
  const unconfirmed = absentKeys.filter((k) => !p?.confirmedAbsent.includes(k));
  const corrections = (reqs.data ?? []).filter((r) => r.kind === 'KOREKSI' && r.correction && ym(r.correction.date) === month);
  const unmapped = (pins.data ?? []).filter((x) => !x.employeeId);
  const blockers = forgot.length + corrections.length + unmapped.length + (unconfirmed.length ? 1 : 0);
  const leadsDone = p ? p.leads.filter((l) => l.checked).length : 0;
  const leadsAll = p?.leads.length ?? 0;
  const canClose = !closed && monthEnded && blockers === 0 && leadsDone === leadsAll;

  const issue = (r: MonthRow) => r.totals.forgot > 0 || r.totals.absent > 0 || r.totals.lateMinutes > 90;
  const filtered = rows.filter((r) => (!branch || r.branchId === branch) && (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!onlyIssues || issue(r)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE);

  const tot = rows.reduce((a, r) => ({ present: a.present + r.totals.present, absent: a.absent + r.totals.absent, late: a.late + r.totals.lateMinutes, lateN: a.lateN + r.totals.lateCount, leave: a.leave + r.totals.leave, ot: a.ot + r.totals.overtimeMinutes, otN: a.otN + (r.totals.overtimeMinutes ? 1 : 0), absentPeople: a.absentPeople + (r.totals.absent ? 1 : 0) }), { present: 0, absent: 0, late: 0, lateN: 0, leave: 0, ot: 0, otN: 0, absentPeople: 0 });
  const rate = tot.present + tot.absent ? (tot.present / (tot.present + tot.absent)) * 100 : 0;
  const mName = month ? `${monthName(Number(month.slice(5)))} ${month.slice(0, 4)}` : '';
  const flow: Step[] = [
    { title: 'Data terkumpul', hint: `HP + ${L ? 3 : 0} mesin · 1–${dates.length} ${monthName(Number(month.slice(5) || 1), false)}`, state: monthEnded ? 'done' : 'now' },
    { title: 'Perbaiki masalah', hint: blockers ? `${blockers} tersisa` : 'beres', state: closed ? 'done' : !monthEnded ? 'todo' : blockers ? 'blocked' : 'done' },
    { title: 'Dicek atasan', hint: `${leadsDone} dari ${leadsAll} atasan`, state: closed ? 'done' : leadsDone === leadsAll ? 'done' : monthEnded ? 'now' : 'todo' },
    { title: 'Kunci & kirim', hint: closed ? 'terkirim ke Penggajian' : 'ke Penggajian', state: closed ? 'done' : canClose ? 'now' : 'todo' },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Kehadiran › Rekap bulanan</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Rekap {mName}</h1>
        </div>
        <PreviewBanner />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-9 items-center gap-1 rounded-full bg-surface px-1">
          <button type="button" aria-label="Bulan sebelumnya" onClick={() => (setMonthOffset((o) => o - 1), setPage(1))} className="h-7 w-7 rounded-full text-muted hover:bg-surface-2">
            ‹
          </button>
          <span className="px-1 text-[13px] font-semibold">{mName}</span>
          <button type="button" aria-label="Bulan berikutnya" disabled={monthOffset >= 0} onClick={() => (setMonthOffset((o) => o + 1), setPage(1))} className="h-7 w-7 rounded-full text-muted hover:bg-surface-2 disabled:opacity-30">
            ›
          </button>
        </span>
        <Dropdown variant="filter" prefix="Cabang" label="Filter cabang" value={branch} onChange={(v) => (setBranch(v), setPage(1))} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(L?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))]} />
        <span className="flex-1" />
        <Button variant="secondary" size="sm" onClick={() => undefined} disabled title="Ekspor tersambung saat backend siap">
          Ekspor ke Excel
        </Button>
        <Button size="sm" disabled={!canClose || close.isPending} onClick={() => close.mutate(month)} title={canClose ? undefined : closed ? 'Sudah dikunci' : !monthEnded ? 'Bulan belum berakhir' : `Selesaikan ${blockers} masalah dan cek atasan dulu`} data-testid="close-period">
          🔒 {closed ? 'Sudah dikunci' : 'Kunci periode'}
        </Button>
      </div>

      {closed ? (
        <p role="status" className="rounded-card bg-success-soft px-4 py-2.5 text-sm text-success" data-testid="period-closed">
          Periode {mName} sudah dikunci{p?.closedAt ? ` · ${fmtDate(p.closedAt.slice(0, 10))} ${p.closedAt.slice(11, 16).replace(':', '.')}` : ''}. Data tidak bisa diubah lagi; koreksi yang telat masuk ke periode berikutnya. Rekap dikirim ke Penggajian (HRD-2).
        </p>
      ) : !monthEnded ? (
        <p className="rounded-card bg-info-soft px-4 py-2.5 text-sm text-info">Bulan ini masih berjalan — periode bisa dikunci setelah {fmtDate(shiftMonth(month, 1) + '-01')}.</p>
      ) : null}

      <section className="rounded-tile bg-surface px-4 py-3" aria-label="Alur tutup periode">
        <Stepper steps={flow} orientation="horizontal" />
      </section>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile tone="ink" label="Tingkat kehadiran" value={`${rate.toFixed(1).replace('.', ',')}%`} />
        <KpiTile tone="amber" label="Total terlambat" value={fmtNumber(tot.late)} unit={`menit · ${tot.lateN}×`} />
        <KpiTile tone="red" label="Alpa" value={tot.absent} unit={`hari · ${tot.absentPeople} orang`} />
        <KpiTile tone="blue" label="Cuti & sakit" value={tot.leave} unit="hari" />
        <KpiTile tone="hr" label="Lembur (≥ 30 mnt)" value={Math.round(tot.ot / 60)} unit={`jam · ${tot.otN} orang`} />
      </div>

      <div className="grid gap-3 2xl:grid-cols-[1fr_330px]">
        <section aria-label="Matriks kehadiran" className="flex min-w-0 flex-col overflow-hidden rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]">
          <div className="flex flex-wrap items-center gap-2 border-b border-surface-2 px-3.5 py-2.5 text-[11px] text-muted">
            <span className="text-[13px] font-semibold text-foreground">
              {rows.length} karyawan × {dates.length} hari
            </span>
            {Object.entries(CELL)
              .filter(([k]) => !['BERLANGSUNG', 'PULANG_CEPAT', 'IZIN'].includes(k))
              .map(([k, [code, bg, label]]) => (
                <span key={k} className="flex items-center gap-1">
                  <span aria-hidden className={clsx('flex h-3.5 w-3.5 items-center justify-center rounded text-[9px] font-bold', k === 'LUPA_PULANG' ? 'text-danger shadow-[inset_0_0_0_1.5px_var(--color-danger)]' : k === 'LIBUR' ? 'text-muted' : 'text-white')} style={{ background: bg }}>
                    {code}
                  </span>
                  {label}
                </span>
              ))}
            <span className="flex-1" />
            <SearchInput label="Cari karyawan" placeholder="Cari" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} className="h-8 w-40 bg-background" />
            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <input type="checkbox" checked={onlyIssues} onChange={(e) => (setOnlyIssues(e.target.checked), setPage(1))} className="h-3.5 w-3.5 accent-[var(--primary)]" />
              Hanya yang bermasalah
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-separate border-spacing-0 text-xs">
              <thead>
                <tr className="text-[10px] text-muted">
                  <th className="sticky left-0 z-[1] w-[150px] bg-surface px-3 py-1.5 text-left text-[11px] font-semibold">KARYAWAN</th>
                  {dates.map((d) => (
                    <th key={d} className={clsx('px-[1px] py-1.5 text-center font-normal', weekday(d) === 6 && 'text-muted')}>
                      {Number(d.slice(8))}
                      <span className="block text-[8.5px]">{dayName(weekday(d))[0]}</span>
                    </th>
                  ))}
                  {['HADIR', 'TELAT', 'ALPA', 'CUTI', 'LEMBUR'].map((h) => (
                    <th key={h} className="px-1 py-1.5 text-right text-[10px] font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recap.isLoading ? (
                  <tr>
                    <td colSpan={dates.length + 6} className="py-10 text-center text-muted">
                      Menghitung rekap…
                    </td>
                  </tr>
                ) : null}
                {shown.map((r) => (
                  <tr key={r.employeeId} className="hover:bg-background" data-testid="recap-row">
                    <td className="sticky left-0 z-[1] border-t border-surface-2 bg-surface px-3.5 py-1">
                      <span className="block max-w-[140px] truncate text-xs font-semibold">{r.name}</span>
                      <span className="block text-[10.5px] text-muted">
                        {r.job} · {r.branchCode}
                      </span>
                    </td>
                    {r.days.map((d) => {
                      const c = d.date > today ? null : CELL[d.status];
                      return (
                        <td key={d.date} className="border-t border-surface-2 px-[1px] py-1">
                          <span title={`${fmtDate(d.date, { short: true, today })} · ${c?.[2] ?? 'belum terjadi'}`} className={clsx('flex h-5 items-center justify-center rounded text-[9.5px] font-bold text-white', d.status === 'LUPA_PULANG' && 'text-danger shadow-[inset_0_0_0_1.5px_var(--color-danger)]', d.status === 'LIBUR' && 'text-muted')} style={{ background: c ? c[1] : 'transparent' }}>
                            {c?.[0] ?? ''}
                          </span>
                        </td>
                      );
                    })}
                    <td className="tabular border-t border-surface-2 px-1.5 text-right font-semibold">{r.totals.present}</td>
                    <td className={clsx('tabular border-t border-surface-2 px-1.5 text-right', r.totals.lateMinutes > 120 && 'font-semibold text-warning')}>{r.totals.lateMinutes ? `${r.totals.lateMinutes}m` : '—'}</td>
                    <td className={clsx('tabular border-t border-surface-2 px-1.5 text-right', r.totals.absent ? 'font-bold text-danger' : 'text-muted')}>{r.totals.absent || '—'}</td>
                    <td className="tabular border-t border-surface-2 px-1.5 text-right">{r.totals.leave || '—'}</td>
                    <td className="tabular border-t border-surface-2 px-1.5 text-right">{r.totals.overtimeMinutes ? `${Math.round(r.totals.overtimeMinutes / 60)}j` : '—'}</td>
                  </tr>
                ))}
                {!recap.isLoading && shown.length === 0 ? (
                  <tr>
                    <td colSpan={dates.length + 6} className="py-10 text-center text-muted">
                      {onlyIssues ? 'Tidak ada yang bermasalah. 🎉' : 'Tidak ada yang cocok.'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-2 border-t border-surface-2 px-3.5 py-2 text-xs text-muted">
            <span>
              {filtered.length} karyawan{onlyIssues ? ' bermasalah' : ''}
            </span>
            <span className="ml-auto">
              {Math.min(page, pages)}/{pages}
            </span>
            <button type="button" aria-label="Halaman sebelumnya" disabled={page <= 1} onClick={() => setPage((x) => x - 1)} className="rounded-full bg-background px-2.5 py-1 disabled:opacity-40">
              ‹
            </button>
            <button type="button" aria-label="Halaman berikutnya" disabled={page >= pages} onClick={() => setPage((x) => x + 1)} className="rounded-full bg-background px-2.5 py-1 disabled:opacity-40">
              ›
            </button>
          </div>
        </section>

        <aside className="grid gap-3 md:grid-cols-2 2xl:flex 2xl:flex-col">
          <section aria-label="Selesaikan sebelum dikunci" className="flex flex-col gap-2 rounded-tile bg-surface p-3.5">
            <p className="flex items-center gap-2 text-sm font-semibold">
              Selesaikan sebelum dikunci
              <span className={clsx('ml-auto rounded-full px-2 text-[11px]', blockers ? 'bg-danger text-white' : 'bg-accent text-accent-foreground')} data-testid="blocker-count">
                {blockers || '✓'}
              </span>
            </p>
            {blockers === 0 ? <p className="text-xs text-muted">Semua beres. {leadsDone < leadsAll ? 'Tinggal menunggu atasan.' : 'Periode siap dikunci.'}</p> : null}

            {forgot.length ? (
              <Blocker n={forgot.length} title="Lupa absen pulang" tone="#D93A3A" detail="jam pulang kosong — isi dari laporan atasan">
                <ul className="mt-1.5 flex flex-col gap-1">
                  {forgot.slice(0, 6).map((f) => {
                    const key = `${f.r.employeeId}|${f.date}`;
                    return (
                      <li key={key} className="rounded-lg bg-surface px-2 py-1.5 text-xs">
                        <span className="flex items-center gap-2">
                          <span className="flex-1">
                            <b>{f.r.name.split(' ').slice(0, 2).join(' ')}</b> · {fmtDate(f.date, { short: true, today })}
                          </span>
                          {!closed ? (
                            <button type="button" onClick={() => setFixing(fixing === key ? null : key)} className="font-semibold underline">
                              Isi jam
                            </button>
                          ) : null}
                        </span>
                        {fixing === key ? (
                          <form
                            className="mt-1.5 flex flex-col gap-1.5"
                            onSubmit={(e) => {
                              e.preventDefault();
                              fix.mutate({ employeeId: f.r.employeeId, date: f.date, kind: 'OUT', time: fixTime, reason: fixWhy }, { onSuccess: () => setFixing(null) });
                            }}
                          >
                            <span className="flex gap-1.5">
                              <Input aria-label="Jam pulang" type="time" value={fixTime} onChange={(e) => setFixTime(e.target.value)} className="h-8 w-28" />
                              <Button size="sm" type="submit" className="h-8">
                                Simpan
                              </Button>
                            </span>
                            <Input aria-label="Alasan koreksi" value={fixWhy} onChange={(e) => setFixWhy(e.target.value)} className="h-8 text-xs" />
                            {fix.error ? <span className="text-danger">{(fix.error as Error).message}</span> : null}
                          </form>
                        ) : null}
                      </li>
                    );
                  })}
                  {forgot.length > 6 ? <li className="text-[11px] text-muted">dan {forgot.length - 6} lagi — pakai filter “Hanya yang bermasalah”.</li> : null}
                </ul>
              </Blocker>
            ) : null}
            {corrections.length ? (
              <Blocker n={corrections.length} title="Koreksi menunggu atasan" tone="#A35F00" detail={corrections.map((c) => c.employeeName.split(' ')[0]).join(', ')}>
                <Link href="/hrd/cuti" className="mt-1 inline-block text-xs font-semibold underline">
                  Buka pengajuan
                </Link>
              </Blocker>
            ) : null}
            {unmapped.length ? (
              <Blocker n={unmapped.length} title="ID mesin belum dipetakan" tone="#A35F00" detail={`${unmapped.reduce((a, x) => a + x.records, 0)} catatan ditahan`}>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {unmapped.map((x) => (
                    <li key={x.pin} className="flex items-center gap-2 rounded-lg bg-surface px-2 py-1.5 text-xs">
                      <span className="font-mono font-semibold">{x.pin}</span>
                      <span className="flex-1 truncate text-muted">{x.nameOnDevice}</span>
                      {x.suggestionId ? (
                        <button type="button" onClick={() => mapPin.mutate({ pin: x.pin, employeeId: x.suggestionId })} className="font-semibold underline">
                          Pakai saran
                        </button>
                      ) : (
                        <button type="button" onClick={() => mapPin.mutate({ pin: x.pin, employeeId: '-' })} className="font-semibold underline" title="Bukan karyawan (mis. akun uji mesin)">
                          Abaikan
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </Blocker>
            ) : null}
            {unconfirmed.length ? (
              <Blocker n={unconfirmed.length} title="Alpa — perlu dikonfirmasi" tone="#5B6270" detail="tanpa kabar; dipotong di penggajian (HRD-2)">
                {!closed ? (
                  <button type="button" onClick={() => confirm.mutate({ month, keys: unconfirmed })} className="mt-1 text-xs font-semibold underline">
                    Konfirmasi semua alpa
                  </button>
                ) : null}
              </Blocker>
            ) : null}
          </section>

          <section aria-label="Dicek atasan" className="flex flex-col gap-2 rounded-tile bg-surface p-3.5">
            <p className="flex text-sm font-semibold">
              Dicek atasan
              <span className="ml-auto text-xs font-normal text-muted">
                {leadsDone} dari {leadsAll}
              </span>
            </p>
            <div className="h-1.5 rounded-full bg-surface-2">
              <div className="h-1.5 rounded-full bg-accent-hover" style={{ width: `${leadsAll ? (leadsDone / leadsAll) * 100 : 0}%` }} />
            </div>
            {(p?.leads ?? []).map((l) => (
              <label key={l.id} className="flex items-center gap-2 text-[12.5px]">
                <span aria-hidden className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-[10px] font-semibold" style={{ background: avatarColor(l.name) }}>
                  {initialsOf(l.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{l.name}</span>
                  <span className="block truncate text-[11px] text-muted">{l.team}</span>
                </span>
                <input type="checkbox" disabled={closed} checked={l.checked} onChange={(e) => setLead.mutate({ month, leadId: l.id, checked: e.target.checked })} aria-label={`${l.name} sudah mengecek`} className="h-4 w-4 accent-[var(--primary)]" />
              </label>
            ))}
            <p className="text-[11px] text-muted">Di backend, atasan menandai sendiri dari Tim saya. Di pratinjau ini HR bisa mencentangnya.</p>
          </section>

          <section className="flex flex-col gap-1.5 rounded-tile bg-primary p-3.5 text-[12.5px] leading-[18px] text-primary-foreground md:col-span-2 2xl:col-span-1">
            <p className="text-[11px] font-semibold text-[#C6EA1E]">SETELAH DIKUNCI</p>
            <p>Data {mName} tidak bisa diubah lagi. Koreksi yang telat masuk ke periode berikutnya.</p>
            <p className="text-white/70">Rekap dikirim ke Penggajian (HRD-2) dan bisa diunduh untuk arsip.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Blocker({ n, title, detail, tone, children }: { n: number; title: string; detail: string; tone: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl px-2.5 py-2" style={{ background: `${tone}12`, boxShadow: `inset 3px 0 0 ${tone}` }}>
      <div className="flex items-center gap-2.5">
        <span className="w-7 text-center text-lg font-bold" style={{ color: `color-mix(in srgb, ${tone} 78%, black)` }}>
          {n}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-semibold">{title}</span>
          <span className="block truncate text-[11px] text-muted">{detail}</span>
        </span>
      </div>
      {children}
    </div>
  );
}
