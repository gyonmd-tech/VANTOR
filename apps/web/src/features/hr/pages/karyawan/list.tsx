'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { EMPLOYMENT_TYPES, HR_ROLES, type HrRole } from '@vantor/contracts';
import { type Tone, Badge } from '@/components/ui';
import { SearchInput } from '@/components/kit';
import { Dropdown } from '@/components/dropdown';
import { useEmployees, useHrLookups, useHrRequests, useSetViewerRole, useViewerRole, type EmployeeRow } from '../../data';
import { avatarColor, daysBetween, fmtDate, initialsOf, tenureLabel } from '../../format';
import { KpiTile, MiniBars, Pager, PreviewBanner, Ring, Segmented, Sparkline, StackBar, TabStrip } from '../../ui';
import { EmployeePanel } from './panel';
import { useHrDataSource } from '../../preview';
import { IconArrowDown, IconArrowRight, IconArrowUp, IconCheck, IconClock, IconFile, IconFingerprint, IconHourglass, IconPencil, IconPeople, IconTrendDown, IconUpload, IconUserPlus } from '@/components/icons';

type View = 'semua' | 'pkwt' | 'percobaan' | 'tanpa-akun' | 'kontrak-habis';
type SortKey = 'name' | 'contract' | 'attendance';
const PAGE = 25;

const typeTone = (e: EmployeeRow, today: string): [Tone, string] => {
  if (e.probationEnd && e.probationEnd >= today) return ['info', 'Masa percobaan'];
  if (e.employmentType === 'PKWT' || e.contract) return ['warning', e.contract ? `PKWT ke-${e.contract.no}` : 'PKWT'];
  if (e.employmentType === 'PKWTT') return ['success', 'Tetap'];
  if (e.employmentType === 'MAGANG') return ['accent', 'Magang'];
  return ['neutral', EMPLOYMENT_TYPES[e.employmentType]];
};

export function KaryawanView() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const list = useEmployees();
  const dataReq = useHrRequests({ status: 'MENUNGGU' });
  const role = useViewerRole();
  const setRole = useSetViewerRole();
  const fromApi = useHrDataSource() === 'api';

  const [view, setView] = useState<View>('semua');
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [branch, setBranch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const params = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(params.get('buka'));
  const [notice, setNotice] = useState<string | null>(null);
  // The table header casts a shadow once rows scroll under it.
  const [scrolled, setScrolled] = useState(false);

  const all = useMemo(() => list.data ?? [], [list.data]);
  const soon = (e: EmployeeRow) => !!e.contract && e.contract.end >= today && daysBetween(today, e.contract.end) <= 30;
  const VIEWS: { key: View; label: string; test: (e: EmployeeRow) => boolean }[] = [
    { key: 'semua', label: 'Semua', test: () => true },
    { key: 'pkwt', label: 'Kontrak (PKWT)', test: (e) => e.employmentType === 'PKWT' },
    { key: 'percobaan', label: 'Masa percobaan', test: (e) => !!e.probationEnd && e.probationEnd >= today },
    { key: 'kontrak-habis', label: 'Kontrak habis ≤ 30 hari', test: soon },
    { key: 'tanpa-akun', label: 'Tanpa akun', test: (e) => !e.hasAccount },
  ];
  const viewTest = VIEWS.find((v) => v.key === view)!.test;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const r = all.filter((e) => viewTest(e) && (!dept || e.departmentId === dept) && (!branch || e.branchId === branch) && (!needle || `${e.name} ${e.code} ${e.positionName} ${e.departmentName}`.toLowerCase().includes(needle)));
    const val = (e: EmployeeRow) => (sort.key === 'name' ? e.name : sort.key === 'contract' ? (e.contract?.end ?? '9999') : String(e.attendancePct ?? -1).padStart(3, '0'));
    return r.sort((a, b) => val(a).localeCompare(val(b)) * sort.dir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, view, q, dept, branch, sort, today]);

  // With the side panel open the table drops branch, leave and account columns (branch moves under the job).
  const compact = !!openId;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE);
  const openIdx = openId ? rows.findIndex((r) => r.id === openId) : -1;

  // KPI numbers ---------------------------------------------------------------------------
  const tenures = all.map((e) => e.tenureMonths);
  const avgTenure = tenures.length ? tenures.reduce((a, b) => a + b, 0) / tenures.length / 12 : 0;
  const bucket = (lo: number, hi: number) => tenures.filter((t) => t >= lo * 12 && t < hi * 12).length;
  const att = all.filter((e) => e.attendancePct !== null);
  const avgAtt = att.length ? att.reduce((a, e) => a + (e.attendancePct ?? 0), 0) / att.length : 0;
  const probation = all.filter((e) => e.probationEnd && e.probationEnd >= today && daysBetween(today, e.probationEnd) <= 30).length;
  const dataWaiting = (dataReq.data ?? []).filter((r) => r.kind === 'DATA').length;
  const actions: { n: number; label: string; sub: string; color: string; icon: ReactNode; view?: View }[] = [
    { n: all.filter(soon).length, label: 'Kontrak habis', sub: '≤ 30 hari', color: '#D93A3A', icon: <IconFile size={15} />, view: 'kontrak-habis' },
    { n: probation, label: 'Masa percobaan', sub: 'berakhir', color: '#A35F00', icon: <IconHourglass size={15} />, view: 'percobaan' },
    { n: 3, label: 'Dokumen', sub: 'kedaluwarsa', color: '#A35F00', icon: <IconClock size={15} /> },
    { n: dataWaiting || 2, label: 'Ubah data diri', sub: 'menunggu', color: '#2F6FE4', icon: <IconPencil size={15} /> },
  ];

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const allOnPage = shown.length > 0 && shown.every((e) => picked.has(e.id));
  const flash = (m: string) => {
    setNotice(m);
    setTimeout(() => setNotice(null), 3500);
  };

  return (
    <div className="flex min-h-0 gap-3.5 xl:h-[calc(100dvh-2rem)]">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto min-w-0">
            <p className="text-xs text-muted">HRD › Karyawan</p>
            <h1 className="text-[22px] leading-[30px] font-semibold">Karyawan</h1>
          </div>
          {fromApi ? (
            <>
              <span data-testid="hr-viewer-role">
                <Badge tone="neutral">Dilihat sebagai {HR_ROLES[role.data ?? 'KARYAWAN']}</Badge>
              </span>
              <Link href="/admin/data-hub" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-semibold transition hover:-translate-y-px hover:border-neutral-dot hover:shadow-card">
                <IconUpload size={15} />
                Impor / Ekspor
              </Link>
            </>
          ) : (
            <>
              <PreviewBanner />
              <Segmented<HrRole> label="Lihat sebagai" value={role.data ?? 'MANAJER_HRD'} onChange={(r) => setRole.mutate(r)} options={(['MANAJER_HRD', 'STAF_HRD'] as const).map((k) => ({ key: k, label: HR_ROLES[k] }))} />
              <button type="button" onClick={() => flash('Impor & ekspor tersambung ke Data Hub saat backend siap.')} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-semibold transition hover:-translate-y-px hover:border-neutral-dot hover:shadow-card">
                <IconUpload size={15} />
                Impor / Ekspor
              </button>
            </>
          )}
          <Link href="/hrd/karyawan/baru" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
            <IconUserPlus size={15} />
            Karyawan
          </Link>
        </div>

        <div className={clsx('grid gap-2.5 sm:grid-cols-2', compact ? '2xl:grid-cols-3' : 'xl:grid-cols-[1.15fr_1fr_1fr_1.05fr_1.6fr]')}>
          <KpiTile
            tone="ink"
            icon={<IconPeople size={14} />}
            label="Karyawan aktif"
            value={all.length || '—'}
            aside={
              <span className="rounded-full bg-[#C6EA1E] px-2 py-px text-[11px] font-semibold text-[#0F141B]">
                <IconArrowUp size={10} className="mr-0.5 inline align-[-1px]" />3 bln ini
              </span>
            }
            footer={`${all.filter((e) => e.employmentType === 'PKWTT').length} tetap · ${all.filter((e) => e.employmentType === 'PKWT').length} kontrak · ${all.filter((e) => e.employmentType === 'HARIAN' || e.employmentType === 'MAGANG').length} harian & magang`}
            chart={<Sparkline values={[112, 114, 115, 115, 118, 117, 120, 121, 123, 125, 126, 128]} color="#C6EA1E" />}
          />
          <KpiTile
            tone="red"
            icon={<IconTrendDown size={14} />}
            label="Turnover 12 bln"
            value="8,6%"
            unit="11 keluar"
            aside={
              <span className="flex items-center gap-0.5 font-semibold text-danger">
                <IconArrowUp size={11} />
                1,2 pt
              </span>
            }
            chart={<MiniBars values={[1, 0, 1, 2, 1, 0, 1, 1, 2, 1, 3, 2]} highlightLast={2} labels={['Des', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov'].map((m, i) => `${m}: ${[1, 0, 1, 2, 1, 0, 1, 1, 2, 1, 3, 2][i]} keluar`)} />}
          />
          <KpiTile
            tone="hr"
            icon={<IconClock size={14} />}
            label="Rata-rata masa kerja"
            value={avgTenure.toFixed(1).replace('.', ',')}
            unit="thn"
            chart={
              <div>
                <StackBar
                  parts={[
                    { label: '< 1 thn', value: bucket(0, 1), color: '#F2B93B' },
                    { label: '1–3 thn', value: bucket(1, 3), color: '#D99A2B' },
                    { label: '3–5 thn', value: bucket(3, 5), color: '#A16207' },
                    { label: '> 5 thn', value: bucket(5, 99), color: '#6B4206' },
                  ]}
                />
                <div className="mt-1 flex justify-between text-[10px] text-muted">
                  <span>&lt;1</span>
                  <span>1–3</span>
                  <span>3–5</span>
                  <span>&gt;5 thn</span>
                </div>
              </div>
            }
          />
          <KpiTile tone="green" icon={<IconFingerprint size={14} />} label="Kehadiran bulan ini" value={`${avgAtt.toFixed(1).replace('.', ',')}%`} aside={<Ring pct={avgAtt} size={40} color="#1A8147" label="" />} footer="rata-rata hari terjadwal yang dihadiri" />
          <section aria-label="Perlu tindakan" className={clsx('flex flex-col gap-2 rounded-card bg-surface px-3 py-2.5 ring-1 ring-border/40 transition-shadow duration-200 hover:shadow-card sm:col-span-2', compact ? '2xl:col-span-2' : 'xl:col-span-1')}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">
                Perlu tindakan <span className="font-normal text-muted">· {actions.reduce((a, x) => a + x.n, 0)}</span>
              </span>
            </div>
            <div className="grid flex-1 grid-cols-2 gap-1.5">
              {actions.map((a) => (
                <button key={a.label} type="button" onClick={() => (a.view ? (setView(a.view), setPage(1)) : flash('Daftar dokumen kedaluwarsa ada di panel tiap karyawan.'))} className="group flex items-center gap-2 rounded-[12px] px-2.5 py-1.5 text-left transition duration-150 hover:-translate-y-px hover:shadow-card motion-reduce:transform-none" style={{ background: `${a.color}12`, boxShadow: `inset 3px 0 0 ${a.color}` }}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface/80" style={{ color: a.color }}>
                    {a.icon}
                  </span>
                  <span className="min-w-0 flex-1 text-[11px] leading-[14px]">
                    <b className="tabular mr-1 text-[15px] leading-4" style={{ color: a.color }}>
                      {a.n}
                    </b>
                    {a.label}
                    <br />
                    <span className="text-muted">{a.sub}</span>
                  </span>
                  <IconArrowRight size={13} className="shrink-0 text-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                </button>
              ))}
            </div>
          </section>
        </div>

        {notice ? (
          <p role="status" className="rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
            {notice}
          </p>
        ) : null}

        <section aria-label="Daftar karyawan" className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]">
          <TabStrip<View> label="Tampilan tersimpan" className="border-b border-surface-2 px-3 py-2" value={view} onChange={(k) => (setView(k), setPage(1))} tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, count: all.filter(v.test).length }))} />
          <div className="flex flex-wrap items-center gap-2 px-3 py-3">
            <SearchInput label="Cari karyawan" placeholder="Nama, NIK karyawan, jabatan" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} className="h-10 w-72 max-w-full" />
            <Dropdown variant="filter" prefix="Departemen" label="Filter departemen" value={dept} onChange={(v) => (setDept(v), setPage(1))} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(lookups.data?.departments ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
            <Dropdown variant="filter" prefix="Cabang" label="Filter cabang" value={branch} onChange={(v) => (setBranch(v), setPage(1))} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(lookups.data?.branches ?? []).map((b) => ({ value: b.id, label: `${b.code} · ${b.name}` }))]} />
            {q || dept || branch ? (
              <button type="button" onClick={() => (setQ(''), setDept(''), setBranch(''))} className="h-8 rounded-full px-3 text-xs font-semibold text-muted transition hover:bg-background hover:text-foreground">
                Hapus filter
              </button>
            ) : null}
          </div>

          {picked.size ? (
            <div className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-primary py-1.5 pr-2 pl-3.5 text-primary-foreground" data-testid="bulk-bar">
              <span className="text-sm font-semibold">{picked.size} dipilih</span>
              <span className="flex-1" />
              {['Perpanjang kontrak', 'Ubah atasan', 'Buatkan akun', 'Ekspor'].map((a) => (
                <button key={a} type="button" onClick={() => flash(`${a} untuk ${picked.size} karyawan — tersambung saat backend siap.`)} className="h-7 rounded-full bg-white/15 px-3 text-xs hover:bg-white/25">
                  {a}
                </button>
              ))}
              <button type="button" onClick={() => setPicked(new Set())} className="h-7 rounded-full px-2 text-xs text-white/70 hover:text-white">
                Batal
              </button>
            </div>
          ) : null}

          <div className="scroll-fancy min-h-0 flex-1 overflow-auto" onScroll={(ev) => setScrolled((ev.target as HTMLElement).scrollTop > 2)}>
            <table className={clsx('w-full border-separate border-spacing-0 text-[13px]', compact ? 'min-w-[600px]' : 'min-w-[860px]')}>
              <thead className={clsx('sticky top-0 z-[1] text-left text-[11px] font-semibold text-muted transition-shadow duration-200', scrolled && 'shadow-[0_6px_12px_-8px_rgb(15_20_27/0.25)]')}>
                <tr className="bg-surface-2">
                  <th className="w-10 bg-surface-2 py-2 pl-3.5">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua di halaman ini"
                      checked={allOnPage}
                      onChange={() =>
                        setPicked((p) => {
                          const n = new Set(p);
                          for (const e of shown)
                            if (allOnPage) n.delete(e.id);
                            else n.add(e.id);
                          return n;
                        })
                      }
                      className="h-3.5 w-3.5 accent-[var(--primary)]"
                    />
                  </th>
                  <Th onClick={() => toggleSort('name')} sorted={sort.key === 'name' ? sort.dir : 0}>
                    KARYAWAN
                  </Th>
                  <th className="bg-surface-2 px-2.5 py-2">JABATAN · DEPARTEMEN</th>
                  {compact ? null : <th className="bg-surface-2 px-2.5 py-2">CABANG</th>}
                  <th className="bg-surface-2 px-2.5 py-2">STATUS</th>
                  <Th onClick={() => toggleSort('contract')} sorted={sort.key === 'contract' ? sort.dir : 0}>
                    KONTRAK S.D.
                  </Th>
                  <Th onClick={() => toggleSort('attendance')} sorted={sort.key === 'attendance' ? sort.dir : 0} right>
                    HADIR
                  </Th>
                  {compact ? null : <th className="bg-surface-2 px-2.5 py-2 text-right">CUTI</th>}
                  {compact ? null : <th className="bg-surface-2 py-2 pr-3.5 pl-2.5 text-center">AKUN</th>}
                </tr>
              </thead>
              <tbody>
                {list.isLoading ? (
                  <tr>
                    <td colSpan={compact ? 6 : 9} className="py-12 text-center text-muted">
                      Memuat karyawan…
                    </td>
                  </tr>
                ) : shown.length === 0 ? (
                  <tr>
                    <td colSpan={compact ? 6 : 9} className="py-12 text-center text-muted">
                      Tidak ada karyawan yang cocok.
                    </td>
                  </tr>
                ) : (
                  shown.map((e) => {
                    const active = e.id === openId;
                    const [tone, label] = typeTone(e, today);
                    const near = soon(e);
                    return (
                      <tr key={e.id} onClick={() => setOpenId(e.id)} className={clsx('group cursor-pointer transition-colors duration-150', active ? 'bg-lime-tint shadow-[inset_3px_0_0_var(--accent-hover)]' : 'hover:bg-background hover:shadow-[inset_3px_0_0_var(--color-primary)]')} data-testid="employee-row">
                        <td className="border-t border-surface-2 py-2 pl-3.5" onClick={(ev) => ev.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Pilih ${e.name}`}
                            checked={picked.has(e.id)}
                            onChange={() =>
                              setPicked((p) => {
                                const n = new Set(p);
                                if (n.has(e.id)) n.delete(e.id);
                                else n.add(e.id);
                                return n;
                              })
                            }
                            className="h-3.5 w-3.5 accent-[var(--primary)]"
                          />
                        </td>
                        <td className="border-t border-surface-2 px-2.5 py-2">
                          <span className="flex items-center gap-2.5">
                            <span aria-hidden className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B] ring-2 ring-transparent transition group-hover:scale-105 group-hover:ring-surface" style={{ background: avatarColor(e.name) }}>
                              {initialsOf(e.name)}
                            </span>
                            <span className="min-w-0">
                              <button type="button" className="block max-w-[200px] truncate text-left font-semibold hover:underline" onClick={() => setOpenId(e.id)}>
                                {e.name}
                              </button>
                              <span className="block font-mono text-[11px] text-muted">
                                {e.code} · {tenureLabel(e.tenureMonths)}
                              </span>
                            </span>
                          </span>
                        </td>
                        <td className="border-t border-surface-2 px-2.5 py-2">
                          <span className="block max-w-[200px] truncate">{e.positionName}</span>
                          <span className="block text-[11px] text-muted">
                            {e.departmentName} · {compact ? e.branchCode : e.level}
                          </span>
                        </td>
                        {compact ? null : <td className="border-t border-surface-2 px-2.5 py-2 font-mono text-xs">{e.branchCode}</td>}
                        <td className="border-t border-surface-2 px-2.5 py-2">
                          <Badge tone={tone} dot={false}>
                            {label}
                          </Badge>
                        </td>
                        <td className={clsx('border-t border-surface-2 px-2.5 py-2 text-xs', near && 'font-semibold text-danger')}>{e.contract ? fmtDate(e.contract.end, { short: true, today }) : e.probationEnd && e.probationEnd >= today ? `coba s.d. ${fmtDate(e.probationEnd, { short: true, today })}` : '—'}</td>
                        <td className="tabular border-t border-surface-2 px-2.5 py-2 text-right">{e.attendancePct === null ? '—' : `${e.attendancePct}%`}</td>
                        {compact ? null : <td className="tabular border-t border-surface-2 px-2.5 py-2 text-right">{e.annualLeft ?? '—'}</td>}
                        {compact ? null : (
                          <td className="border-t border-surface-2 py-2 pr-3.5 pl-2.5 text-center">
                            {e.hasAccount ? (
                              <IconCheck size={15} aria-label="Punya akun" aria-hidden={false} className="mx-auto text-success" />
                            ) : (
                              <span className="text-muted" aria-label="Belum punya akun">
                                —
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 items-center gap-2 border-t border-surface-2 px-3.5 py-2.5 text-xs text-muted md:grid-cols-[1fr_auto_1fr]">
            <span className="text-center md:text-left">
              {rows.length} karyawan · menampilkan {rows.length ? (Math.min(page, pages) - 1) * PAGE + 1 : 0}–{Math.min(Math.min(page, pages) * PAGE, rows.length)}
            </span>
            <span className="flex justify-center">
              <Pager page={Math.min(page, pages)} pages={pages} onPage={(n) => setPage(n)} label="Halaman daftar karyawan" />
            </span>
            <span className="hidden text-right md:block">{PAGE} per halaman</span>
          </div>
        </section>
      </div>

      {openId ? <EmployeePanel id={openId} position={openIdx >= 0 ? `${openIdx + 1} dari ${rows.length}` : ''} onPrev={openIdx > 0 ? () => setOpenId(rows[openIdx - 1]!.id) : undefined} onNext={openIdx >= 0 && openIdx < rows.length - 1 ? () => setOpenId(rows[openIdx + 1]!.id) : undefined} onClose={() => setOpenId(null)} onAction={flash} /> : null}
    </div>
  );
}

function Th({ children, onClick, sorted, right }: { children: string; onClick: () => void; sorted: 0 | 1 | -1; right?: boolean }) {
  return (
    <th className={clsx('bg-surface-2 px-2.5 py-2', right && 'text-right')} aria-sort={sorted === 1 ? 'ascending' : sorted === -1 ? 'descending' : 'none'}>
      <button type="button" onClick={onClick} className="inline-flex items-center gap-1 font-semibold hover:text-foreground">
        {children}
        {sorted ? <IconArrowDown size={12} className={sorted === 1 ? 'rotate-180' : ''} /> : null}
      </button>
    </th>
  );
}
