'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  A1_LABEL,
  BPJS_PROGRAM_LABEL,
  BPJS_PROGRAMS,
  COST_COMPONENT_LABEL,
  COST_COMPONENTS,
  type CostComponent,
  type PayReportGroup,
} from '@vantor/contracts';
import { Button } from '@/components/ui';
import { IconDownload } from '@/components/icons';
import { Segmented, TabStrip } from '@/features/hr/ui';
import { Chip, Columns, Table } from '@/features/analytics/ui';
import {
  downloadFile,
  useA1List,
  useBpjsReport,
  useCompareReport,
  useCostReport,
  useIssueA1,
  usePayrollAccess,
  usePph21Month,
  useTaxIssues,
  useTaxSettings,
  useTrendReport,
} from '../data';
import { card, errText, Masked, NoAccess, rp, rpShort, Stat } from '../ui';

type Tab = 'ringkasan' | 'biaya' | 'bpjs' | 'pph21' | 'a1';
const TABS: Tab[] = ['ringkasan', 'biaya', 'bpjs', 'pph21', 'a1'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const now = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
function addMonths(m: string, n: number): string {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
}
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const GROUPS: { key: PayReportGroup; label: string }[] = [
  { key: 'branch', label: 'Cabang' },
  { key: 'department', label: 'Departemen' },
  { key: 'grade', label: 'Golongan' },
];

/** HRD › Penggajian › Laporan (v0.12.4 R3, R4, R7): biaya tenaga kerja, BPJS, PPh 21 masa, 1721-A1. */
export function PayrollReportsView() {
  const access = usePayrollAccess();
  const initial = useSearchParams().get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.includes(initial) ? initial : 'ringkasan');
  if (access.ready && !access.view) return <NoAccess />;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-xs text-muted">
          <Link href="/hrd/penggajian" className="hover:text-foreground">
            HRD › Penggajian
          </Link>{' '}
          › Laporan
        </p>
        <h1 className="text-[22px] leading-[30px] font-semibold">Laporan penggajian & pajak</h1>
        <p className="text-sm text-muted">
          Hanya siklus yang sudah disetujui, dihitung menurut bulan pembayaran.
        </p>
      </div>
      <TabStrip
        label="Jenis laporan"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'ringkasan', label: 'Ringkasan' },
          { key: 'biaya', label: 'Biaya gaji' },
          { key: 'bpjs', label: 'BPJS' },
          { key: 'pph21', label: 'PPh 21 masa' },
          { key: 'a1', label: 'Bukti potong 1721-A1' },
        ]}
      />
      {!access.amounts && access.ready ? <Masked /> : null}
      {tab === 'ringkasan' ? (
        <Summary />
      ) : tab === 'biaya' ? (
        <Cost amounts={access.amounts} />
      ) : tab === 'bpjs' ? (
        <Bpjs />
      ) : tab === 'pph21' ? (
        <Pph21 amounts={access.amounts} />
      ) : (
        <A1 amounts={access.amounts} prepare={access.prepare} />
      )}
    </div>
  );
}

function MonthField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <input
        id={id}
        type="month"
        value={value}
        max={now()}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
      />
    </label>
  );
}

function Download({
  label,
  run,
  disabled,
  testId,
}: {
  label: string;
  run: () => Promise<void>;
  disabled?: boolean;
  testId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || busy}
        onClick={() => {
          setBusy(true);
          run().then(
            () => (setErr(null), setBusy(false)),
            (e: unknown) => (setErr(errText(e)), setBusy(false)),
          );
        }}
        data-testid={testId}
      >
        <IconDownload size={15} aria-hidden /> {busy ? 'Menyiapkan…' : label}
      </Button>
      {err ? (
        <span role="alert" className="max-w-[360px] text-right text-xs text-danger">
          {err}
        </span>
      ) : null}
    </span>
  );
}

function Summary() {
  const to = addMonths(now(), -1);
  const trend = useTrendReport(to);
  const cmp = useCompareReport(to, 'prev', 'branch');
  const pts = trend.data?.points ?? [];
  const last = [...pts].reverse().find((p) => p.people > 0) ?? null;
  const masked = trend.data && !trend.data.amountsVisible;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          label={`Biaya tenaga kerja ${last ? monthLabel(last.month) : ''}`}
          value={masked ? '•••' : rpShort(last?.total ?? '0')}
          tone="ink"
          testId="report-last-total"
        />
        <Stat label="Karyawan dibayar" value={last?.people ?? 0} />
        <Stat label="Biaya per orang" value={masked ? '•••' : rpShort(last?.perPerson ?? '0')} />
        <Stat
          label="Selisih besar bulan ini"
          value={cmp.data?.highlights.length ?? 0}
          sub={`vs ${monthLabel(addMonths(to, -1))}`}
          tone={cmp.data?.highlights.length ? 'warn' : undefined}
        />
      </div>
      <section className={clsx(card, 'flex flex-col gap-2 p-4')}>
        <h2 className="text-base font-medium">Tren 12 bulan</h2>
        {masked ? (
          <p className="text-sm text-muted">
            Jumlah karyawan per bulan:{' '}
            {pts.map((p) => `${monthLabel(p.month)} ${p.people}`).join(' · ')}
          </p>
        ) : (
          <Columns
            label="Biaya tenaga kerja per bulan"
            data={pts.map((p) => ({
              key: p.month,
              label: MONTHS[Number(p.month.slice(5, 7)) - 1]!,
              values: [Number(p.total ?? 0)],
            }))}
            series={[{ name: 'Total biaya', color: 'var(--color-hr, #6d5bd0)' }]}
            height={160}
            format={(n) => rpShort(String(n))}
            highlight={(k) => k === last?.month}
          />
        )}
      </section>
      <section className={clsx(card, 'flex flex-col gap-2 p-4')} data-testid="report-highlights">
        <h2 className="text-base font-medium">
          Sorotan {monthLabel(to)} vs {monthLabel(addMonths(to, -1))}
        </h2>
        {(cmp.data?.highlights ?? []).length ? (
          <ul className="flex flex-col gap-1.5 text-sm">
            {cmp.data!.highlights.map((h) => (
              <li key={`${h.key}-${h.component}`} className="flex flex-wrap items-center gap-2">
                <Chip tone={Number(h.diff) > 0 ? 'amber' : 'blue'}>{h.label}</Chip>
                <span>{h.cause}</span>
                <span className="tabular text-muted">
                  {rp(h.previous)} → {rp(h.current)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">
            {masked
              ? 'Sorotan butuh izin melihat nominal.'
              : 'Tidak ada perubahan di atas 20% dan Rp1 jt.'}
          </p>
        )}
      </section>
    </div>
  );
}

function Range({
  from,
  to,
  setFrom,
  setTo,
  children,
}: {
  from: string;
  to: string;
  setFrom: (v: string) => void;
  setTo: (v: string) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <MonthField
        label="Dari bulan"
        value={from}
        onChange={(v) => (setFrom(v), v > to && setTo(v))}
      />
      <MonthField
        label="Sampai bulan"
        value={to}
        onChange={(v) => (setTo(v), v < from && setFrom(v))}
      />
      <span className="flex-1" />
      {children}
    </div>
  );
}

function Cost({ amounts }: { amounts: boolean }) {
  const [from, setFrom] = useState(addMonths(now(), -3));
  const [to, setTo] = useState(addMonths(now(), -1));
  const [group, setGroup] = useState<PayReportGroup>('branch');
  const [view, setView] = useState<'rekap' | 'banding'>('rekap');
  const r = useCostReport(from, to, group);
  const cmp = useCompareReport(to, 'prev', group);
  const comps: CostComponent[] = [...COST_COMPONENTS];
  return (
    <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
      <Range from={from} to={to} setFrom={setFrom} setTo={setTo}>
        <Segmented label="Kelompokkan per" value={group} onChange={setGroup} options={GROUPS} />
        <Segmented
          label="Tampilan"
          value={view}
          onChange={setView}
          options={[
            { key: 'rekap', label: 'Rekap' },
            { key: 'banding', label: 'Banding bulan lalu' },
          ]}
        />
        <Download
          label="Excel"
          disabled={!amounts}
          run={() =>
            downloadFile('payroll/reports/cost.xlsx', { from, to, group }, 'biaya-gaji.xlsx')
          }
          testId="cost-xlsx"
        />
      </Range>
      {view === 'rekap' ? (
        <div data-testid="cost-table">
          <Table
            cols={[
              GROUPS.find((g) => g.key === group)!.label,
              'Orang',
              ...comps.map((c) => COST_COMPONENT_LABEL[c]),
              'Rata-rata',
            ]}
            align={['left', 'right', ...comps.map(() => 'right' as const), 'right']}
            rows={[...(r.data?.rows ?? []), ...(r.data?.rows.length ? [r.data.total] : [])].map(
              (x) => [
                x.key === 'total' ? <strong key="t">Total</strong> : x.label,
                x.people,
                ...comps.map((c) => rp(x.amounts?.[c] ?? null)),
                rp(x.average),
              ],
            )}
          />
        </div>
      ) : (
        <Table
          cols={[
            'Kelompok',
            'Komponen',
            monthLabel(addMonths(to, -1)),
            monthLabel(to),
            'Selisih',
            '%',
          ]}
          align={['left', 'left', 'right', 'right', 'right', 'right']}
          rows={(cmp.data?.rows ?? []).map((x) => [
            x.label,
            COST_COMPONENT_LABEL[x.component],
            rp(x.previous),
            rp(x.current),
            x.flagged ? (
              <Chip key="d" tone="amber">
                {rp(x.diff)}
              </Chip>
            ) : (
              rp(x.diff)
            ),
            x.pct === null ? '—' : `${String(x.pct).replace('.', ',')}%`,
          ])}
        />
      )}
    </section>
  );
}

function Bpjs() {
  const [from, setFrom] = useState(addMonths(now(), -1));
  const [to, setTo] = useState(addMonths(now(), -1));
  const r = useBpjsReport(from, to);
  const rows = [...(r.data?.rows ?? []), ...(r.data?.rows.length ? [r.data.total] : [])];
  return (
    <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
      <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
      <p className="text-sm text-muted">
        Iuran per program: bagian perusahaan / bagian karyawan. Cocokkan dengan tagihan BPJS dan
        jurnal utang BPJS.
      </p>
      <Table
        cols={['Cabang', 'Orang', ...BPJS_PROGRAMS.map((p) => BPJS_PROGRAM_LABEL[p])]}
        align={['left', 'right', ...BPJS_PROGRAMS.map(() => 'right' as const)]}
        rows={rows.map((x) => [
          x.branchCode === 'Total' ? <strong key="t">Total</strong> : x.branchCode,
          x.people,
          ...BPJS_PROGRAMS.map((p) =>
            x.employer ? `${rp(x.employer[p])} / ${rp(x.employee![p])}` : '•••',
          ),
        ])}
      />
    </section>
  );
}

function Issues({ year, month, branchId }: { year: number; month?: string; branchId?: string }) {
  const q = useTaxIssues(year, month, branchId);
  if (!q.data || q.data.ready)
    return q.data ? (
      <p className="rounded-card bg-success-soft px-4 py-2.5 text-sm text-success">
        Data pajak lengkap — siap diunggah ke Coretax.
      </p>
    ) : null;
  const top = q.data.issues.slice(0, 8);
  return (
    <div
      role="status"
      className="rounded-card bg-warning-soft px-4 py-3 text-sm text-warning"
      data-testid="tax-issues"
    >
      <p className="font-medium">
        Data pajak belum lengkap ({q.data.issues.length}) — unduhan Coretax dan penerbitan 1721-A1
        ditahan.
      </p>
      <ul className="mt-1 list-disc pl-5">
        {top.map((i, k) => (
          <li key={k}>
            {i.employeeName ? (
              <>
                <Link href="/hrd/penggajian/profil" className="underline">
                  {i.employeeName}
                </Link>{' '}
                — {i.label}
              </>
            ) : (
              <>
                {i.label}
                {i.branchCode ? ` (${i.branchCode})` : ''} —{' '}
                <Link href="/hrd/penggajian/struktur?tab=pemotong" className="underline">
                  isi di Pemotong pajak
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
      {q.data.issues.length > top.length ? (
        <p className="mt-1">…dan {q.data.issues.length - top.length} lainnya.</p>
      ) : null}
    </div>
  );
}

function Pph21({ amounts }: { amounts: boolean }) {
  const [month, setMonth] = useState(addMonths(now(), -1));
  const [branchId, setBranchId] = useState('');
  const settings = useTaxSettings();
  const m = usePph21Month(month, branchId || undefined);
  const issues = useTaxIssues(Number(month.slice(0, 4)), month, branchId || undefined);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
        <div className="flex flex-wrap items-end gap-3">
          <MonthField label="Masa pajak" value={month} onChange={setMonth} />
          <label htmlFor={id} className="flex flex-col gap-1 text-xs text-muted">
            Cabang (NITKU)
            <select
              id={id}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
            >
              <option value="">Semua cabang</option>
              {(settings.data?.branches ?? []).map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          </label>
          <span className="flex-1" />
          <Download
            label="Rekap Excel"
            disabled={!amounts}
            run={() =>
              downloadFile(
                'payroll/tax/pph21/rekap.xlsx',
                { month, branchId: branchId || undefined },
                'pph21.xlsx',
              )
            }
          />
          <Download
            label="Templat Coretax (BPMP)"
            disabled={!amounts || !issues.data?.ready || !m.data?.rows.length}
            run={() =>
              downloadFile(
                'payroll/tax/pph21/bpmp.xlsx',
                { month, branchId: branchId || undefined },
                'bpmp.xlsx',
              )
            }
            testId="bpmp-xlsx"
          />
        </div>
        <Issues year={Number(month.slice(0, 4))} month={month} branchId={branchId || undefined} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat
            label="Karyawan"
            value={m.data?.totals.people ?? 0}
            sub={m.data?.runs.length ? m.data.runs.join(', ') : 'belum ada siklus disetujui'}
          />
          <Stat label="Penghasilan bruto" value={rpShort(m.data?.totals.gross)} />
          <Stat
            label="PPh 21 dipotong"
            value={rpShort(m.data?.totals.pph21)}
            tone="ink"
            testId="pph21-total"
          />
        </div>
      </section>
      <section className={clsx(card, 'p-4')}>
        <Table
          cols={['Karyawan', 'Cabang', 'PTKP', 'Metode', 'Bruto', 'Tarif', 'PPh 21']}
          align={['left', 'left', 'left', 'left', 'right', 'left', 'right']}
          rows={(m.data?.rows ?? []).map((r) => [
            <span key="n">
              {r.name} <span className="text-muted">{r.code}</span>
            </span>,
            r.branchCode,
            r.ptkp,
            r.method === 'GROSS_UP' ? 'Gross-up' : 'Gross',
            rp(r.gross),
            r.annual ? (
              <Chip key="r" tone="blue">
                {r.rate}
              </Chip>
            ) : (
              r.rate
            ),
            rp(r.pph21),
          ])}
        />
        <p className="mt-2 text-xs text-muted">
          Desember dan bulan keluar memakai hitungan setahun (Pasal 17); angka negatif = kelebihan
          potong yang dikembalikan di slip. Pegawai harian/mingguan (BP21) tidak termasuk.
        </p>
      </section>
    </div>
  );
}

function A1({ amounts, prepare }: { amounts: boolean; prepare: boolean }) {
  const [year, setYear] = useState(() => {
    const m = now();
    return Number(m.slice(5, 7)) <= 2 ? Number(m.slice(0, 4)) - 1 : Number(m.slice(0, 4));
  });
  const l = useA1List(year);
  const issue = useIssueA1();
  const [msg, setMsg] = useState<string | null>(null);
  const id = useId();
  const slips = l.data?.slips ?? [];
  return (
    <div className="flex flex-col gap-3">
      <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor={id} className="flex flex-col gap-1 text-xs text-muted">
            Tahun pajak
            <input
              id={id}
              type="number"
              min={2020}
              max={2100}
              value={year}
              onChange={(e) => Number(e.target.value) >= 2020 && setYear(Number(e.target.value))}
              className="h-9 w-28 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
            />
          </label>
          <span className="flex-1" />
          {prepare && amounts ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={issue.isPending}
              onClick={() =>
                issue.mutate(year, {
                  onSuccess: (r) =>
                    setMsg(
                      `${r.issued} terbit, ${r.revised} pembetulan${r.skipped ? `, ${r.skipped} belum bisa` : ''}.`,
                    ),
                  onError: (e) => setMsg(errText(e)),
                })
              }
              data-testid="a1-issue"
            >
              Terbitkan yang siap
            </Button>
          ) : null}
          <Download
            label="Templat Coretax (BPA1)"
            disabled={!amounts || !slips.length}
            run={() =>
              downloadFile('payroll/tax/a1/bpa1.xlsx', { year: String(year) }, 'bpa1.xlsx')
            }
            testId="bpa1-xlsx"
          />
          <Download
            label="Semua PDF (ZIP)"
            disabled={!amounts || !slips.length}
            run={() =>
              downloadFile('payroll/tax/a1/all.zip', { year: String(year) }, '1721-A1.zip')
            }
            testId="a1-zip"
          />
        </div>
        {msg ? (
          <p role="status" className="text-sm text-muted">
            {msg}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat
            label="Sudah terbit"
            value={slips.length}
            sub={`${slips.filter((s) => s.revision > 0).length} pembetulan`}
            tone="ink"
            testId="a1-issued"
          />
          <Stat
            label="Belum terbit"
            value={l.data?.pending.length ?? 0}
            tone={l.data?.pending.length ? 'warn' : undefined}
          />
          <Stat
            label="PPh 21 setahun"
            value={
              amounts
                ? rpShort(String(slips.reduce((a, s) => a + Number(s.form?.f18 ?? 0), 0)))
                : '•••'
            }
          />
        </div>
        <p className="text-xs text-muted">
          1721-A1 terbit otomatis saat gaji Desember (atau gaji terakhir karyawan keluar) dibayar
          dan datanya lengkap. Perubahan sesudahnya menerbitkan pembetulan dengan nomor yang sama.
        </p>
      </section>
      {(l.data?.pending ?? []).length ? (
        <section className={clsx(card, 'flex flex-col gap-2 p-4')} data-testid="a1-pending">
          <h2 className="text-base font-medium">Belum terbit</h2>
          <Table
            cols={['Karyawan', 'Cabang', 'Alasan']}
            rows={l.data!.pending.map((p) => [p.name, p.branchCode, p.reason])}
          />
        </section>
      ) : null}
      <section className={clsx(card, 'p-4')}>
        <Table
          cols={[
            'Nomor',
            'Karyawan',
            'Cabang',
            'Masa',
            A1_LABEL.f8.replace(/ \(.*\)/, ''),
            'PPh 21 terutang',
            'Kurang (lebih)',
            '',
          ]}
          align={['left', 'left', 'left', 'left', 'right', 'right', 'right', 'right']}
          rows={slips.map((s) => [
            <span key="no" className="whitespace-nowrap">
              {s.no} {s.revision ? <Chip tone="amber">Pembetulan {s.revision}</Chip> : null}
            </span>,
            s.name,
            s.branchCode,
            `${String(s.months.from).padStart(2, '0')}–${String(s.months.to).padStart(2, '0')}`,
            rp(s.form?.f8),
            rp(s.form?.f20),
            rp(s.form?.f22),
            amounts ? (
              <Download
                key="pdf"
                label="PDF"
                run={() => downloadFile(`payroll/tax/a1/${s.id}/pdf`, {}, '1721-A1.pdf')}
              />
            ) : null,
          ])}
        />
      </section>
    </div>
  );
}
