'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { RunDto } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Modal } from '@/components/kit';
import { IconArrowRight, IconCalendar, IconPeople, IconPlus, IconSliders } from '@/components/icons';
import { Segmented, StackBar, tone } from '@/features/hr/ui';
import { useCreateRun, usePayrollAccess, useRuns } from '../data';
import { card, errText, NoAccess, rp, rpShort, RunStatusPill, runName, Stat } from '../ui';
import { BonusModal, ThrProposals } from './bonus';

const ymNow = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
const prevMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};
const lastMonday = () => {
  const d = new Date(Date.now() + 7 * 3_600_000);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7);
  return d.toISOString().slice(0, 10);
};
const BRANCH_COLORS = [tone.hr, tone.lime, tone.blue, tone.amber, tone.green, tone.ai, tone.red, tone.gray];

/** HRD › Penggajian: the next payday, the latest monthly cycle at a glance, and every cycle. */
export function PayrollHomeView() {
  const access = usePayrollAccess();
  const runs = useRuns();
  const [starting, setStarting] = useState(false);
  const [bonus, setBonus] = useState(false);
  const list = useMemo(() => runs.data ?? [], [runs.data]);
  const open = list.find((r) => r.status !== 'DITUTUP' && r.status !== 'DIBAYAR');
  const lastMonthly = list.find((r) => r.kind === 'BULANAN');
  const weekly = list.filter((r) => r.kind === 'MINGGUAN').slice(0, 4);
  if (access.ready && !access.view) return <NoAccess />;

  const t = lastMonthly?.totals;
  const delta = lastMonthly && lastMonthly.previousNet && t ? ((Number(t.net) - Number(lastMonthly.previousNet)) / Number(lastMonthly.previousNet)) * 100 : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Penggajian</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Dasbor penggajian</h1>
        </div>
        <Link href="/hrd/penggajian/profil" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium hover:bg-surface-2">
          <IconPeople size={14} /> Profil gaji
        </Link>
        <Link href="/hrd/penggajian/struktur" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium hover:bg-surface-2">
          <IconSliders size={14} /> Struktur & tarif
        </Link>
        {access.prepare ? (
          <Button size="sm" variant="secondary" onClick={() => setBonus(true)} data-testid="open-bonus">
            Bonus
          </Button>
        ) : null}
        {access.prepare ? (
          <Button size="sm" onClick={() => setStarting(true)} data-testid="start-run">
            <IconPlus size={14} /> Mulai siklus
          </Button>
        ) : null}
      </div>

      <div className="grid gap-3 lg:grid-cols-[1.25fr_1fr]">
        <section className={clsx(card, 'relative overflow-hidden !bg-primary p-5 text-primary-foreground')} data-testid="payroll-hero">
          <div aria-hidden className="pointer-events-none absolute -top-16 -right-16 h-56 w-56 rounded-full bg-[radial-gradient(circle,#7DB21355,transparent_70%)]" />
          {open ? (
            <>
              <p className="text-xs font-semibold tracking-wide uppercase opacity-60">Siklus berjalan</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-semibold">{runName(open)}</h2>
                <RunStatusPill status={open.status} />
              </div>
              <p className="mt-1 text-sm opacity-70">
                {open.no} · {open.totals.people ?? 0} karyawan · {open.kind === 'BULANAN' ? 'bulanan' : 'mingguan (harian)'}
              </p>
              <div className="mt-5 flex flex-wrap items-end gap-6">
                <div>
                  <p className="text-xs opacity-60">Gaji bersih</p>
                  <p className="text-[34px] leading-10 font-semibold tabular-nums">{rpShort(open.totals.net ?? '0')}</p>
                </div>
                <div>
                  <p className="text-xs opacity-60">Biaya perusahaan</p>
                  <p className="text-lg font-semibold tabular-nums">{rpShort(open.totals.employerCost ?? '0')}</p>
                </div>
                {open.totals.flagged ? (
                  <div>
                    <p className="text-xs opacity-60">Perlu dicek</p>
                    <p className="text-lg font-semibold text-[#F2B93B]">{open.totals.flagged} orang</p>
                  </div>
                ) : null}
              </div>
              <Link href={`/hrd/penggajian/${open.id}`} className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-[#7DB213] px-4 text-sm font-semibold text-[#0F141B] transition hover:brightness-105" data-testid="open-run">
                {open.status === 'DRAF' ? 'Lanjutkan: cek & ajukan' : open.status === 'MENUNGGU_PERSETUJUAN' ? 'Lihat status persetujuan' : 'Lanjutkan pembayaran'} <IconArrowRight size={15} />
              </Link>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold tracking-wide uppercase opacity-60">Tidak ada siklus berjalan</p>
              <h2 className="mt-1 text-2xl font-semibold">Siap menggaji {runName({ kind: 'BULANAN', periodFrom: `${prevMonth(ymNow())}-01`, periodTo: `${prevMonth(ymNow())}-28` })}?</h2>
              <p className="mt-1 max-w-md text-sm opacity-70">Siklus bulanan dihitung dari rekap kehadiran yang sudah dikunci HRD. Pekerja harian dihitung per minggu.</p>
              {access.prepare ? (
                <button type="button" onClick={() => setStarting(true)} className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-[#7DB213] px-4 text-sm font-semibold text-[#0F141B] transition hover:brightness-105">
                  <IconPlus size={15} /> Mulai siklus
                </button>
              ) : null}
            </>
          )}
        </section>

        <section className={clsx(card, 'flex flex-col gap-3 p-5')}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Biaya tenaga kerja per cabang</h2>
            <span className="text-xs text-muted">{lastMonthly ? runName(lastMonthly) : '—'}</span>
          </div>
          {t?.byBranch?.length ? (
            <>
              <StackBar height={12} parts={t.byBranch.map((b, i) => ({ label: b.branchCode, value: Number(b.employerCost), color: BRANCH_COLORS[i % BRANCH_COLORS.length]! }))} />
              <ul className="flex flex-col gap-1.5 text-[13px]">
                {t.byBranch.map((b, i) => (
                  <li key={b.branchId} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: BRANCH_COLORS[i % BRANCH_COLORS.length] }} />
                    <span className="font-medium">{b.branchCode}</span>
                    <span className="text-muted">{b.people} orang</span>
                    <span className="ml-auto font-semibold tabular-nums">{rpShort(b.employerCost)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted">Belum ada siklus bulanan.</p>
          )}
        </section>
      </div>

      <ThrProposals />
      {t ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Stat label="Gaji bersih" value={rpShort(t.net)} sub={delta === null ? `${t.people} orang` : `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(1).replace('.', ',')}% dari siklus lalu`} tone="ink" testId="kpi-net" />
          <Stat label="Pendapatan bruto" value={rpShort(t.gross)} sub={`lembur ${rpShort(t.overtime)}`} />
          <Stat label="Iuran BPJS" value={rpShort(String(Number(t.bpjsEmployer) + Number(t.bpjsEmployee)))} sub={`perusahaan ${rpShort(t.bpjsEmployer)}`} />
          <Stat label="PPh 21" value={rpShort(t.pph21)} sub="TER bulanan" />
          <Stat label="Biaya perusahaan" value={rpShort(t.employerCost)} sub="gaji + BPJS perusahaan" />
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[1.6fr_1fr]">
        <section className={clsx(card, 'p-5')}>
          <h2 className="mb-3 text-sm font-semibold">Riwayat siklus</h2>
          <RunTable runs={list} loading={runs.isLoading} />
        </section>
        <section className={clsx(card, 'flex flex-col gap-3 p-5')}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Siklus mingguan · pekerja harian</h2>
            <IconCalendar size={15} className="text-muted" />
          </div>
          {weekly.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {weekly.map((w) => (
                <li key={w.id}>
                  <Link href={`/hrd/penggajian/${w.id}`} className="flex items-center gap-3 py-2.5 text-[13px] hover:text-hr">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{runName(w)}</span>
                      <span className="text-xs text-muted">{w.totals.people ?? 0} orang</span>
                    </span>
                    <span className="font-semibold tabular-nums">{rpShort(w.totals.net ?? '0')}</span>
                    <RunStatusPill status={w.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Belum ada. Dihitung dari absen Senin–Minggu; pekerja harian dengan profil mingguan.</p>
          )}
        </section>
      </div>

      <StartRunModal open={starting} onClose={() => setStarting(false)} />
      <BonusModal open={bonus} onClose={() => setBonus(false)} />
    </div>
  );
}

function RunTable({ runs, loading }: { runs: RunDto[]; loading: boolean }) {
  if (loading) return <p className="text-sm text-muted">Memuat…</p>;
  if (!runs.length) return <p className="text-sm text-muted">Belum ada siklus. Mulai siklus pertama setelah periode kehadiran dikunci.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]" data-testid="run-table">
        <thead>
          <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
            <th className="pb-2">Siklus</th>
            <th className="pb-2 text-right">Orang</th>
            <th className="pb-2 text-right">Gaji bersih</th>
            <th className="pb-2 text-right">Biaya perusahaan</th>
            <th className="pb-2 pl-3">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {runs.map((r) => (
            <tr key={r.id} className="hover:bg-surface-2/60">
              <td className="py-2.5">
                <Link href={`/hrd/penggajian/${r.id}`} className="font-medium hover:text-hr">
                  {runName(r)}
                </Link>
                <span className="block text-xs text-muted">{r.no}</span>
              </td>
              <td className="py-2.5 text-right whitespace-nowrap tabular-nums">{r.totals.people ?? 0}</td>
              <td className="py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">{rp(r.totals.net ?? '0')}</td>
              <td className="py-2.5 text-right whitespace-nowrap tabular-nums text-muted">{rp(r.totals.employerCost ?? '0')}</td>
              <td className="py-2.5 pl-3">
                <RunStatusPill status={r.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StartRunModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const create = useCreateRun();
  const [kind, setKind] = useState<'BULANAN' | 'MINGGUAN' | 'THR'>('BULANAN');
  const [holidayDate, setHolidayDate] = useState('');
  const [payDate, setPayDate] = useState('');
  const [month, setMonth] = useState(prevMonth(ymNow()));
  const [weekStart, setWeekStart] = useState(lastMonday());
  const monday = new Date(`${weekStart}T00:00:00Z`).getUTCDay() === 1;
  const go = () =>
    create.mutate(kind === 'BULANAN' ? { kind, month } : kind === 'THR' ? { kind, holidayDate, payDate } : { kind, weekStart }, {
      onSuccess: (r) => {
        onClose();
        router.push(`/hrd/penggajian/${r.id}`);
      },
    });
  return (
    <Modal open={open} onClose={onClose} title="Mulai siklus penggajian">
      <div className="flex flex-col gap-4">
        <Segmented
          label="Jenis siklus"
          value={kind}
          onChange={setKind}
          options={[
            { key: 'BULANAN', label: 'Bulanan · tetap, kontrak, magang' },
            { key: 'MINGGUAN', label: 'Mingguan · harian' },
            { key: 'THR', label: 'THR' },
          ]}
        />
        {kind === 'BULANAN' ? (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Bulan
            <Input type="month" value={month} max={ymNow()} onChange={(e) => setMonth(e.target.value)} data-testid="run-month" />
            <span className="text-xs font-normal text-muted">Periode kehadiran bulan ini harus sudah dikunci di HRD › Rekap & tutup periode.</span>
          </label>
        ) : kind === 'THR' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Tanggal hari raya
              <Input type="date" value={holidayDate} onChange={(e) => (setHolidayDate(e.target.value), e.target.value && setPayDate(new Date(new Date(`${e.target.value}T00:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10)))} data-testid="thr-holiday" />
              <span className="text-xs font-normal text-muted">Harus ada di kalender libur HRD (mis. Idul Fitri, Natal).</span>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Tanggal bayar
              <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              <span className="text-xs font-normal text-muted">Paling lambat H-7.</span>
            </label>
          </div>
        ) : (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Senin awal minggu
            <Input type="date" value={weekStart} onChange={(e) => setWeekStart(e.target.value)} data-testid="run-week" />
            {!monday ? <span className="text-xs font-normal text-warning">Tanggal ini bukan hari Senin — minggu dihitung 7 hari dari tanggal ini.</span> : <span className="text-xs font-normal text-muted">Senin–Minggu, dari absen pekerja harian.</span>}
          </label>
        )}
        {create.error ? (
          <p role="alert" className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">
            {errText(create.error)}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Batal
          </Button>
          <Button size="sm" onClick={go} disabled={create.isPending || (kind === 'BULANAN' ? !month : kind === 'THR' ? !holidayDate || !payDate : !weekStart)} data-testid="run-create">
            {create.isPending ? 'Menghitung…' : 'Hitung draf'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
