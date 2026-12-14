'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PAY_CHECK_LABEL, type PayCheck, type RunDetailDto, type RunLineDto } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Checkbox, Modal, SearchInput, Textarea } from '@/components/kit';
import { IconAlertCircle, IconCheck, IconCheckCircle, IconClose, IconInfo, IconLock, IconPlus, IconRefresh } from '@/components/icons';
import { avatarColor, initialsOf } from '@/features/hr/format';
import { Segmented, Stepper, TabStrip, type Step } from '@/features/hr/ui';
import { useAddAdjustment, useAdjustments, useCheckLine, useCloseRun, useDeleteRun, usePayrollAccess, useRecalculate, useRemoveAdjustment, useRun, useSubmitRun, useWithdrawRun } from '../data';
import { card, errText, Masked, NoAccess, rp, rpShort, RunStatusPill, runName, Stat } from '../ui';
import { PaymentsTab } from './payments';

const FLAG_TONE: Partial<Record<PayCheck, string>> = { REKENING_KOSONG: 'bg-danger-soft text-danger', BERSIH_RENDAH: 'bg-danger-soft text-danger', PROFIL_KOSONG: 'bg-danger-soft text-danger', SELISIH_NAIK: 'bg-warning-soft text-warning', SELISIH_TURUN: 'bg-warning-soft text-warning' };
const PAID = ['DISETUJUI', 'DIBAYAR_SEBAGIAN', 'DIBAYAR', 'DITUTUP'];

function steps(r: RunDetailDto): Step[] {
  const order = ['DRAF', 'MENUNGGU_PERSETUJUAN', 'DISETUJUI', 'DIBAYAR_SEBAGIAN', 'DIBAYAR', 'DITUTUP'];
  const at = order.indexOf(r.status);
  const open = r.lines.filter((l) => l.checks.length && !l.checked).length;
  return [
    { title: 'Hitung', hint: `${r.totals.people ?? 0} orang`, state: 'done' },
    { title: 'Cek selisih', hint: open ? `${open} belum dicek` : 'semua dicek', state: at > 0 || !open ? 'done' : 'now' },
    { title: 'Persetujuan', hint: r.approvedAt ? 'disetujui' : r.submittedAt && at === 1 ? 'menunggu' : 'HRD → Keuangan', state: at >= 2 ? 'done' : at === 1 ? 'now' : 'todo' },
    { title: 'Pembayaran', hint: r.status === 'DIBAYAR_SEBAGIAN' ? 'sebagian' : at >= 4 ? 'lunas' : 'transfer / tunai', state: at >= 4 ? 'done' : at >= 2 ? 'now' : 'todo' },
    { title: 'Tutup', hint: r.status === 'DITUTUP' ? 'selesai' : 'arsip', state: at === 5 ? 'done' : at === 4 ? 'now' : 'todo' },
  ];
}

/** One payroll cycle: review every payslip, adjust, submit for approval, then pay (spec P5–P8). */
export function PayrollRunView({ id }: { id: string }) {
  const router = useRouter();
  const access = usePayrollAccess();
  const run = useRun(id);
  const recalc = useRecalculate();
  const submit = useSubmitRun();
  const close = useCloseRun();
  const del = useDeleteRun();
  const withdraw = useWithdrawRun();
  const [tab, setTab] = useState<'gaji' | 'bayar' | 'penyesuaian'>('gaji');
  const [flag, setFlag] = useState<'' | 'OPEN' | PayCheck>('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [adjFor, setAdjFor] = useState<string | null>(null);
  const r = run.data;
  const lines = useMemo(() => r?.lines ?? [], [r]);
  const shown = useMemo(
    () => lines.filter((l) => (!q || `${l.name} ${l.job} ${l.branchCode}`.toLowerCase().includes(q.toLowerCase())) && (!flag || (flag === 'OPEN' ? l.checks.length > 0 && !l.checked : l.checks.includes(flag)))),
    [lines, q, flag],
  );
  if (access.ready && !access.view) return <NoAccess />;
  if (run.error) return <p className="rounded-card bg-danger-soft p-4 text-sm text-danger">{errText(run.error)}</p>;
  if (!r) return <p className="p-4 text-sm text-muted">Memuat siklus…</p>;

  const draft = r.status === 'DRAF';
  const unchecked = lines.filter((l) => l.checks.length && !l.checked).length;
  const flagCounts = new Map<PayCheck, number>();
  for (const l of lines) for (const c of l.checks) flagCounts.set(c, (flagCounts.get(c) ?? 0) + 1);
  const delta = r.previousNet ? ((Number(r.totals.net) - Number(r.previousNet)) / Number(r.previousNet)) * 100 : null;
  const busy = recalc.isPending || submit.isPending || close.isPending || del.isPending || withdraw.isPending;
  const err = recalc.error ?? submit.error ?? close.error ?? del.error ?? withdraw.error;
  const selected = lines.find((l) => l.employeeId === sel) ?? null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="mr-auto min-w-0">
          <p className="text-xs text-muted">
            <Link href="/hrd/penggajian" className="hover:text-foreground">
              HRD › Penggajian
            </Link>{' '}
            › Siklus
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] leading-[30px] font-semibold" data-testid="run-title">
              Penggajian {runName(r)}
            </h1>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-xs text-muted">{r.no}</span>
            <RunStatusPill status={r.status} />
          </div>
          <p className="text-xs text-muted">
            {r.kind === 'BULANAN' ? 'Bulanan · dari rekap kehadiran yang dikunci' : r.kind === 'MINGGUAN' ? 'Mingguan · pekerja harian' : r.kind === 'THR' ? `THR · bayar ${r.meta?.payDate ?? r.periodTo} · PPh selisih TER, tanpa BPJS` : `Bonus · periode ${r.meta?.from ?? ''} – ${r.meta?.to ?? ''} · bayar ${r.meta?.payDate ?? r.periodTo}`} · tarif TER & BPJS versi {r.tariffVersion}
          </p>
        </div>
        {draft && access.prepare ? (
          <>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => del.mutate(r.id, { onSuccess: () => router.push('/hrd/penggajian') })}>
              Hapus draf
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => recalc.mutate(r.id)} data-testid="recalc">
              <IconRefresh size={14} /> Hitung ulang
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setAdjFor('')}>
              <IconPlus size={14} /> Penyesuaian
            </Button>
            <Button size="sm" disabled={busy || unchecked > 0} title={unchecked ? `${unchecked} baris bertanda belum dicek` : undefined} onClick={() => submit.mutate(r.id)} data-testid="submit-run">
              <IconCheck size={14} /> Kirim untuk disetujui
            </Button>
          </>
        ) : null}
        {r.status === 'MENUNGGU_PERSETUJUAN' && access.prepare ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => withdraw.mutate(r.id)} data-testid="withdraw-run">
            Tarik pengajuan
          </Button>
        ) : null}
        {r.status === 'DIBAYAR' && access.pay ? (
          <Button size="sm" disabled={busy} onClick={() => close.mutate(r.id)} data-testid="close-run">
            <IconLock size={14} /> Tutup siklus
          </Button>
        ) : null}
      </div>

      {r.approverGaps.length && (draft || r.status === 'MENUNGGU_PERSETUJUAN') ? (
        <p role="alert" className="flex items-start gap-2 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger" data-testid="approver-gaps">
          <IconAlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>
            Belum ada pengguna untuk penyetuju {r.approverGaps.join(', ')} — pengajuan tidak akan bisa diputuskan. Beri peran itu ke seseorang di Administrasi › Pengguna, atau ubah aturan approval PAYROLL.
          </span>
        </p>
      ) : null}
      {r.needsRecalc ? (
        <p
          role="alert"
          className="flex flex-wrap items-start gap-2 rounded-card bg-warning-soft px-4 py-3 text-sm text-warning"
          data-testid="needs-recalc"
        >
          <IconAlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">
            {r.needsRecalc}{' '}
            {draft
              ? 'Siklus ini belum bisa diajukan sebelum dihitung ulang.'
              : r.status === 'MENUNGGU_PERSETUJUAN'
                ? 'Tarik kembali pengajuan lalu hitung ulang.'
                : 'Siklus ini sudah disetujui — 1721-A1 akan diterbitkan pembetulan setelah THR/bonus itu dibayar.'}
          </span>
          {draft && access.prepare ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => recalc.mutate(r.id)}
              data-testid="recalc-banner"
            >
              Hitung ulang
            </Button>
          ) : null}
        </p>
      ) : null}
      {r.rejectNote && draft ? (
        <p role="status" className="flex items-start gap-2 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger">
          <IconAlertCircle size={16} className="mt-0.5 shrink-0" /> Ditolak saat persetujuan: {r.rejectNote}. Perbaiki lalu kirim ulang.
        </p>
      ) : null}
      {r.status === 'MENUNGGU_PERSETUJUAN' ? (
        <p role="status" className="flex items-start gap-2 rounded-card bg-warning-soft px-4 py-3 text-sm text-warning" data-testid="waiting-approval">
          <IconInfo size={16} className="mt-0.5 shrink-0" /> Menunggu persetujuan di kotak Approval (Manajer HRD → Manajer Keuangan{Number(r.totals.net) >= 500_000_000 ? ' → Direktur' : ''}). Siklus terkunci selama menunggu.
        </p>
      ) : null}
      {err ? (
        <p role="alert" className="rounded-card bg-danger-soft px-4 py-3 text-sm text-danger">
          {errText(err)}
        </p>
      ) : null}

      <section className={clsx(card, 'px-5 py-4')}>
        <Stepper orientation="horizontal" steps={steps(r)} />
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Stat label="Gaji bersih" value={rpShort(r.totals.net)} sub={delta === null ? `${r.totals.people} orang` : `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(1).replace('.', ',')}% · ${r.totals.people} orang`} tone="ink" testId="run-net" />
        <Stat label="Pendapatan bruto" value={rpShort(r.totals.gross)} sub={`lembur ${rpShort(r.totals.overtime)}`} />
        <Stat label="Iuran BPJS" value={rpShort(String(Number(r.totals.bpjsEmployer) + Number(r.totals.bpjsEmployee)))} sub={`perusahaan ${rpShort(r.totals.bpjsEmployer)} · karyawan ${rpShort(r.totals.bpjsEmployee)}`} />
        <Stat label="PPh 21" value={rpShort(r.totals.pph21)} sub="dipotong dari gaji" />
        <Stat label="Perlu dicek" value={`${unchecked} orang`} sub={`${r.totals.flagged} bertanda · ${r.totals.flagged - unchecked} sudah dicek`} tone={unchecked ? 'warn' : undefined} />
      </div>

      <TabStrip
        label="Bagian siklus"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'gaji', label: 'Daftar gaji', count: lines.length },
          { key: 'penyesuaian', label: 'Penyesuaian' },
          ...(PAID.includes(r.status) ? [{ key: 'bayar' as const, label: 'Pembayaran' }] : []),
        ]}
      />

      {tab === 'gaji' ? (
        <div className={clsx('grid gap-3', selected && 'xl:grid-cols-[1fr_380px]')}>
          <section className={clsx(card, 'flex min-w-0 flex-col gap-3 p-4')}>
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput label="Cari karyawan" placeholder="Cari nama, jabatan, cabang…" value={q} onChange={(e) => setQ(e.target.value)} className="w-64" />
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Saring tanda">
                <FlagChip on={flag === ''} onClick={() => setFlag('')} label="Semua" count={lines.length} />
                <FlagChip on={flag === 'OPEN'} onClick={() => setFlag('OPEN')} label="Belum dicek" count={unchecked} testId="flag-open" />
                {[...flagCounts.entries()].map(([k, n]) => (
                  <FlagChip key={k} on={flag === k} onClick={() => setFlag(k)} label={PAY_CHECK_LABEL[k]} count={n} />
                ))}
              </div>
            </div>
            {!r.amountsVisible ? <Masked /> : null}
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]" data-testid="pay-lines">
                <thead>
                  <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
                    <th className="pb-2">Karyawan</th>
                    <th className="pb-2 text-right">Pendapatan</th>
                    <th className="pb-2 text-right">Potongan</th>
                    <th className="pb-2 text-right">Gaji bersih</th>
                    <th className="pb-2 text-right">vs lalu</th>
                    <th className="pb-2 pl-3">Cek</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shown.map((l) => (
                    <Row key={l.employeeId} l={l} active={sel === l.employeeId} onOpen={() => setSel(l.employeeId === sel ? null : l.employeeId)} />
                  ))}
                </tbody>
              </table>
              {!shown.length ? <p className="py-6 text-center text-sm text-muted">Tidak ada baris yang cocok.</p> : null}
            </div>
          </section>
          {selected ? <LinePanel r={r} l={selected} canEdit={draft && access.prepare} onClose={() => setSel(null)} onAdjust={() => setAdjFor(selected.employeeId)} /> : null}
        </div>
      ) : tab === 'penyesuaian' ? (
        <AdjustmentsTab r={r} canEdit={draft && access.prepare} onAdd={() => setAdjFor('')} />
      ) : (
        <PaymentsTab r={r} />
      )}

      <AdjustmentModal r={r} employeeId={adjFor} onClose={() => setAdjFor(null)} />
    </div>
  );
}

function FlagChip({ on, onClick, label, count, testId }: { on: boolean; onClick: () => void; label: string; count: number; testId?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testId} className={clsx('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition', on ? 'bg-primary text-primary-foreground' : 'bg-background text-muted hover:text-foreground')}>
      {label}
      <span className={clsx('rounded-full px-1.5 text-[11px]', on ? 'bg-white/20' : 'bg-surface-2')}>{count}</span>
    </button>
  );
}

function Row({ l, active, onOpen }: { l: RunLineDto; active: boolean; onOpen: () => void }) {
  const a = l.amounts;
  const delta = a?.previousNet && Number(a.previousNet) ? ((Number(a.net) - Number(a.previousNet)) / Number(a.previousNet)) * 100 : null;
  return (
    <tr className={clsx('cursor-pointer transition', active ? 'bg-hr-soft' : 'hover:bg-surface-2/60')} onClick={onOpen} data-testid="pay-line">
      <td className="py-2.5">
        <span className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(l.name) }}>
            {initialsOf(l.name)}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{l.name}</span>
            <span className="block truncate text-xs text-muted">
              {l.job} · {l.branchCode}
            </span>
          </span>
        </span>
      </td>
      <td className="py-2.5 text-right whitespace-nowrap tabular-nums">{rp(a?.earnings)}</td>
      <td className="py-2.5 text-right whitespace-nowrap tabular-nums text-muted">{a ? rp(a.deductions) : '•••'}</td>
      <td className="py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">{rp(a?.net)}</td>
      <td className={clsx('py-2.5 text-right text-xs tabular-nums', delta === null ? 'text-muted' : Math.abs(delta) > 15 ? 'font-semibold text-warning' : 'text-muted')}>{delta === null ? '—' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1).replace('.', ',')}%`}</td>
      <td className="py-2.5 pl-3">
        <span className="flex flex-wrap items-center gap-1">
          {l.checks.length === 0 ? <span className="text-xs text-muted">—</span> : l.checked ? <IconCheckCircle size={16} className="text-success" aria-label="Sudah dicek" /> : null}
          {l.checks.slice(0, 2).map((c) => (
            <span key={c} className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', FLAG_TONE[c] ?? 'bg-info-soft text-info')}>
              {PAY_CHECK_LABEL[c]}
            </span>
          ))}
          {l.checks.length > 2 ? <span className="text-[11px] text-muted">+{l.checks.length - 2}</span> : null}
        </span>
      </td>
    </tr>
  );
}

function LinePanel({ r, l, canEdit, onClose, onAdjust }: { r: RunDetailDto; l: RunLineDto; canEdit: boolean; onClose: () => void; onAdjust: () => void }) {
  const check = useCheckLine();
  const earn = l.lines?.filter((x) => x.kind === 'EARNING') ?? [];
  const ded = l.lines?.filter((x) => x.kind === 'DEDUCTION') ?? [];
  const er = l.lines?.filter((x) => x.kind === 'EMPLOYER') ?? [];
  return (
    <aside className={clsx(card, 'flex h-fit flex-col gap-4 p-5 xl:sticky xl:top-4')} aria-label={`Rincian ${l.name}`} data-testid="line-panel">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-[#0F141B]" style={{ background: avatarColor(l.name) }}>
          {initialsOf(l.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{l.name}</p>
          <p className="text-xs text-muted">
            {l.job} · {l.departmentName} · {l.branchCode}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Tutup rincian" className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-2">
          <IconClose size={15} />
        </button>
      </div>
      <div className="rounded-card bg-primary p-4 text-primary-foreground">
        <p className="text-xs opacity-60">Gaji bersih {runName(r)}</p>
        <p className="text-[26px] leading-8 font-semibold tabular-nums" data-testid="panel-net">
          {rp(l.amounts?.net)}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [l.attendance.present, 'hari hadir'],
          [l.attendance.overtimeHours, 'jam lembur'],
          [l.attendance.absent, 'alpa'],
        ].map(([v, k]) => (
          <div key={k} className="rounded-card bg-background py-2">
            <p className="text-lg font-semibold tabular-nums">{v}</p>
            <p className="text-[11px] text-muted">{k}</p>
          </div>
        ))}
      </div>
      {l.lines ? (
        <>
          <SlipBlock title="Pendapatan" rows={earn} />
          <SlipBlock title="Potongan" rows={ded} negative />
          {er.length ? (
            <p className="flex justify-between rounded-card bg-background px-3 py-2 text-xs text-muted">
              <span>Ditanggung perusahaan (BPJS)</span>
              <span className="font-semibold text-foreground tabular-nums">{rp(String(er.reduce((a, x) => a + Number(x.amount), 0)))}</span>
            </p>
          ) : null}
        </>
      ) : (
        <Masked />
      )}
      {l.warnings.length ? (
        <ul className="flex flex-col gap-1 rounded-card bg-warning-soft px-3 py-2 text-xs text-warning">
          {l.warnings.map((w) => (
            <li key={w}>• {w}</li>
          ))}
        </ul>
      ) : null}
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={onAdjust}>
            <IconPlus size={14} /> Penyesuaian
          </Button>
          {l.checks.length ? (
            <Button size="sm" variant={l.checked ? 'secondary' : 'primary'} disabled={check.isPending} onClick={() => check.mutate({ runId: r.id, employeeId: l.employeeId, checked: !l.checked })} data-testid="mark-checked">
              <IconCheck size={14} /> {l.checked ? 'Batalkan tanda cek' : 'Tandai sudah dicek'}
            </Button>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}

function SlipBlock({ title, rows, negative }: { title: string; rows: { code: string; label: string; amount: string; note?: string }[]; negative?: boolean }) {
  if (!rows.length) return null;
  const total = rows.reduce((a, x) => a + Number(x.amount), 0);
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</p>
      <ul className="flex flex-col gap-1.5 text-[13px]">
        {rows.map((x) => (
          <li key={x.code} className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1">
              {x.label}
              {x.note ? <span className="block text-[11px] text-muted">{x.note}</span> : null}
            </span>
            <span className={clsx('tabular-nums', negative && 'text-danger')}>
              {negative ? '−' : ''}
              {rp(x.amount)}
            </span>
          </li>
        ))}
        <li className="flex justify-between border-t border-border pt-1.5 font-semibold">
          <span>Jumlah</span>
          <span className="tabular-nums">
            {negative ? '−' : ''}
            {rp(String(total))}
          </span>
        </li>
      </ul>
    </div>
  );
}

function AdjustmentsTab({ r, canEdit, onAdd }: { r: RunDetailDto; canEdit: boolean; onAdd: () => void }) {
  const adj = useAdjustments(r.id);
  const remove = useRemoveAdjustment();
  const who = new Map(r.lines.map((l) => [l.employeeId, l.name]));
  return (
    <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">Bonus manual, potongan lain, atau koreksi periode lalu. Setiap penyesuaian wajib beralasan dan tercatat.</p>
        {canEdit ? (
          <Button size="sm" variant="secondary" onClick={onAdd}>
            <IconPlus size={14} /> Tambah
          </Button>
        ) : null}
      </div>
      {adj.data?.length ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
              <th className="pb-2">Karyawan</th>
              <th className="pb-2">Penyesuaian</th>
              <th className="pb-2">Alasan</th>
              <th className="pb-2 text-right">Jumlah</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {adj.data.map((a) => (
              <tr key={a.id}>
                <td className="py-2">{who.get(a.employeeId) ?? '—'}</td>
                <td className="py-2">
                  {a.label} <span className="text-xs text-muted">{a.taxable ? '· kena pajak' : '· tidak kena pajak'}</span>
                </td>
                <td className="py-2 text-muted">{a.reason}</td>
                <td className={clsx('py-2 text-right font-semibold whitespace-nowrap tabular-nums', a.amount?.startsWith('-') && 'text-danger')}>{a.amount === null ? '•••' : rp(a.amount)}</td>
                <td className="py-2 text-right">
                  {canEdit ? (
                    <button type="button" className="text-xs text-danger hover:underline" disabled={remove.isPending} onClick={() => remove.mutate({ runId: r.id, id: a.id })}>
                      Hapus
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="py-4 text-sm text-muted">{adj.isLoading ? 'Memuat…' : 'Belum ada penyesuaian.'}</p>
      )}
    </section>
  );
}

function AdjustmentModal({ r, employeeId, onClose }: { r: RunDetailDto; employeeId: string | null; onClose: () => void }) {
  const add = useAddAdjustment();
  const [emp, setEmp] = useState('');
  const [sign, setSign] = useState<'PLUS' | 'MINUS'>('PLUS');
  const [label, setLabel] = useState('Bonus');
  const [amount, setAmount] = useState('');
  const [taxable, setTaxable] = useState(true);
  const [reason, setReason] = useState('');
  const open = employeeId !== null;
  const target = emp || employeeId || '';
  const code = (label.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'PENYESUAIAN').slice(0, 24).padEnd(2, '_');
  const valid = !!target && Number(amount) > 0 && label.trim().length >= 2 && reason.trim().length >= 3;
  const done = () => {
    setEmp('');
    setAmount('');
    setReason('');
    add.reset();
    onClose();
  };
  return (
    <Modal open={open} onClose={done} title="Tambah penyesuaian">
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Karyawan
          <select className="h-11 rounded-field border border-border bg-surface px-3 text-sm" value={target} onChange={(e) => setEmp(e.target.value)} data-testid="adj-employee">
            <option value="">Pilih karyawan…</option>
            {r.lines.map((l) => (
              <option key={l.employeeId} value={l.employeeId}>
                {l.name} · {l.branchCode}
              </option>
            ))}
          </select>
        </label>
        <Segmented
          label="Jenis"
          value={sign}
          onChange={(v) => (setSign(v), setLabel(v === 'PLUS' ? 'Bonus' : 'Potongan lain'), setTaxable(v === 'PLUS'))}
          options={[
            { key: 'PLUS', label: 'Tambahan (bonus, koreksi kurang bayar)' },
            { key: 'MINUS', label: 'Potongan' },
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Nama di slip
            <Input value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Jumlah (Rp)
            <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="500000" data-testid="adj-amount" />
          </label>
        </div>
        <Checkbox label="Kena PPh 21 (ikut dihitung di bruto)" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Alasan
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. bonus target penjualan Oktober" data-testid="adj-reason" />
        </label>
        {add.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(add.error)}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={done}>
            Batal
          </Button>
          <Button size="sm" disabled={!valid || add.isPending} onClick={() => add.mutate({ runId: r.id, input: { employeeId: target, code, label: label.trim(), amount: `${sign === 'MINUS' ? '-' : ''}${amount}`, taxable, reason: reason.trim() } }, { onSuccess: done })} data-testid="adj-save">
            Simpan & hitung ulang
          </Button>
        </div>
      </div>
    </Modal>
  );
}
