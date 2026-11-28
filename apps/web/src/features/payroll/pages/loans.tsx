'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BANK_FORMATS, LOAN_STATUS_LABEL, type BankFormat, type HrRequestDto, type LoanDto, type LoanStatus } from '@vantor/contracts';
import { api } from '@/lib/api';
import { Button, Input } from '@/components/ui';
import { Modal } from '@/components/kit';
import { IconClose, IconDownload } from '@/components/icons';
import { avatarColor, initialsOf } from '@/features/hr/format';
import { Segmented, TabStrip } from '@/features/hr/ui';
import { downloadBankFile, useCashAccounts, useDecideLoanRequest, useDisburseLoans, useLoanLeavers, useLoans, useMarkDisbursement, usePayrollAccess, usePrepayLoan } from '../data';
import { card, errText, Masked, NoAccess, rp, rpShort, Stat } from '../ui';

type Tab = 'hr' | 'siap' | 'proses' | 'berjalan' | 'selesai';
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const TONE: Record<LoanStatus, string> = {
  DIAJUKAN: 'bg-surface-2 text-muted',
  MENUNGGU_KEUANGAN: 'bg-warning-soft text-warning',
  DISETUJUI: 'bg-info-soft text-info',
  CAIR_PROSES: 'bg-hr-soft text-hr',
  BERJALAN: 'bg-success-soft text-success',
  LUNAS: 'bg-surface-2 text-foreground',
  DITOLAK: 'bg-danger-soft text-danger',
  DIBATALKAN: 'bg-surface-2 text-muted',
};

/** HRD › Penggajian › Kasbon & pinjaman (v0.12.2): HR's step, disbursement, loan cards, early repayment. */
export function LoansView() {
  const access = usePayrollAccess();
  const all = useLoans();
  const leavers = useLoanLeavers();
  const hrQueue = useQuery({ queryKey: ['payroll', 'loan-requests'], queryFn: () => api<HrRequestDto[]>('/hr/requests', { query: { status: 'MENUNGGU' } }), enabled: access.view });
  const [tab, setTab] = useState<Tab>('hr');
  const [sel, setSel] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [disbursing, setDisbursing] = useState(false);
  const loans = useMemo(() => all.data ?? [], [all.data]);
  const waitingHr = (hrQueue.data ?? []).filter((r) => (r.kind === 'PINJAMAN' || r.kind === 'TUNDA') && r.steps.find((s) => s.decision === null)?.role === 'HR');
  const by = (s: LoanStatus[]) => loans.filter((l) => s.includes(l.status));
  const ready = by(['DISETUJUI']);
  const running = by(['BERJALAN']);
  const groups: Record<Tab, LoanDto[]> = { hr: [], siap: ready, proses: by(['CAIR_PROSES']), berjalan: running, selesai: by(['LUNAS', 'DITOLAK', 'DIBATALKAN']) };
  const selected = loans.find((l) => l.id === sel) ?? null;
  const masked = loans.some((l) => l.amount === null);
  if (access.ready && !access.view) return <NoAccess />;
  const outstanding = running.reduce((a, l) => a + Number(l.outstanding ?? 0), 0);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-xs text-muted">
          <Link href="/hrd/penggajian" className="hover:text-foreground">
            HRD › Penggajian
          </Link>{' '}
          › Kasbon & pinjaman
        </p>
        <h1 className="text-[22px] leading-[30px] font-semibold">Kasbon & pinjaman karyawan</h1>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Sisa piutang karyawan" value={masked ? '•••' : rpShort(String(outstanding))} sub={`${running.length} pinjaman berjalan`} tone="ink" testId="loan-outstanding" />
        <Stat label="Perlu keputusan HR" value={waitingHr.length} sub="kasbon, pinjaman, tunda" tone={waitingHr.length ? 'warn' : undefined} />
        <Stat label="Menunggu Keuangan" value={by(['MENUNGGU_KEUANGAN']).length} sub="di kotak Approval" />
        <Stat label="Siap dicairkan" value={ready.length} sub={`${groups.proses.length} sedang diproses`} />
      </div>
      {(leavers.data ?? []).length ? (
        <p role="status" className="rounded-card bg-danger-soft px-4 py-3 text-sm text-danger" data-testid="loan-leavers">
          {leavers.data!.length} pinjaman milik karyawan yang sudah keluar masih tersisa — tagih atau catat pelunasannya di tab Berjalan.
        </p>
      ) : null}
      {masked ? <Masked /> : null}
      <TabStrip
        label="Kelompok pinjaman"
        value={tab}
        onChange={(t) => (setTab(t), setSel(null), setPicked(new Set()))}
        tabs={[
          { key: 'hr', label: 'Perlu HR', count: waitingHr.length },
          { key: 'siap', label: 'Siap dicairkan', count: ready.length },
          { key: 'proses', label: 'Pencairan diproses', count: groups.proses.length },
          { key: 'berjalan', label: 'Berjalan', count: running.length },
          { key: 'selesai', label: 'Selesai', count: groups.selesai.length },
        ]}
      />
      {tab === 'hr' ? (
        <HrQueue rows={waitingHr} />
      ) : (
        <div className={clsx('grid gap-3', selected && 'xl:grid-cols-[1fr_400px]')}>
          <section className={clsx(card, 'flex min-w-0 flex-col gap-3 p-4')}>
            {tab === 'siap' && access.pay ? (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted">{picked.size ? `${picked.size} dipilih` : 'Pilih yang akan dicairkan'}</span>
                <span className="flex-1" />
                <Button size="sm" disabled={!picked.size} onClick={() => setDisbursing(true)} data-testid="loan-disburse">
                  Cairkan
                </Button>
              </div>
            ) : null}
            {tab === 'proses' ? <ProcessList loans={groups.proses} canPay={access.pay} /> : <LoanTable rows={groups[tab]} pickable={tab === 'siap' && access.pay} picked={picked} setPicked={setPicked} onOpen={(id) => setSel(id === sel ? null : id)} active={sel} />}
          </section>
          {selected ? <LoanPanel l={selected} canPay={access.pay} onClose={() => setSel(null)} /> : null}
        </div>
      )}
      <DisburseModal open={disbursing} ids={[...picked]} onClose={() => (setDisbursing(false), setPicked(new Set()), setTab('proses'))} />
    </div>
  );
}

function HrQueue({ rows }: { rows: HrRequestDto[] }) {
  const decide = useDecideLoanRequest();
  const [note, setNote] = useState<Record<string, string>>({});
  if (!rows.length) return <p className={clsx(card, 'p-6 text-sm text-muted')}>Tidak ada pengajuan kasbon/pinjaman yang menunggu HR.</p>;
  return (
    <ul className="flex flex-col gap-2" data-testid="loan-hr-queue">
      {rows.map((r) => (
        <li key={r.id} className={clsx(card, 'flex flex-wrap items-center gap-3 p-4')}>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">
              {r.employeeName} · {r.kind === 'TUNDA' ? 'Tunda cicilan' : r.loan?.kind === 'KASBON' ? 'Kasbon' : 'Pinjaman'}
            </span>
            <span className="block text-xs text-muted">
              {r.loan ? `${rp(r.loan.amount)}${r.loan.kind === 'PINJAMAN' ? ` · ${r.loan.tenor} bulan` : ''}` : r.deferral ? `${r.deferral.months} bulan mulai ${r.deferral.fromMonth}` : ''} · {r.reason} · atasan sudah setuju
            </span>
          </span>
          <Input className="h-9 w-48" placeholder="Catatan (wajib jika tolak)" value={note[r.id] ?? ''} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} aria-label={`Catatan untuk ${r.employeeName}`} />
          <Button size="sm" variant="secondary" disabled={decide.isPending || !(note[r.id] ?? '').trim()} onClick={() => decide.mutate({ id: r.id, decision: 'TOLAK', note: note[r.id] })}>
            Tolak
          </Button>
          <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'SETUJU', note: note[r.id] || undefined })} data-testid="loan-hr-approve">
            Setujui
          </Button>
        </li>
      ))}
      {decide.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(decide.error)}</p> : null}
    </ul>
  );
}

function LoanTable({ rows, pickable, picked, setPicked, onOpen, active }: { rows: LoanDto[]; pickable: boolean; picked: Set<string>; setPicked: (s: Set<string>) => void; onOpen: (id: string) => void; active: string | null }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">Kosong.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]" data-testid="loan-table">
        <thead>
          <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
            {pickable ? <th className="w-8 pb-2" /> : null}
            <th className="pb-2">Karyawan</th>
            <th className="pb-2">Jenis</th>
            <th className="pb-2 text-right">Jumlah</th>
            <th className="pb-2 text-right">Sisa</th>
            <th className="pb-2 pl-3">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((l) => (
            <tr key={l.id} className={clsx('cursor-pointer', active === l.id ? 'bg-hr-soft' : 'hover:bg-surface-2/60')} onClick={() => onOpen(l.id)} data-testid="loan-row">
              {pickable ? (
                <td className="py-2.5" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" aria-label={`Pilih ${l.name}`} checked={picked.has(l.id)} onChange={() => setPicked(new Set(picked.has(l.id) ? [...picked].filter((x) => x !== l.id) : [...picked, l.id]))} />
                </td>
              ) : null}
              <td className="py-2.5">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(l.name) }}>
                    {initialsOf(l.name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{l.name}</span>
                    <span className="block truncate text-xs text-muted">
                      {l.branchCode} · {l.reason}
                    </span>
                  </span>
                </span>
              </td>
              <td className="py-2.5">{l.kind === 'KASBON' ? 'Kasbon' : `Pinjaman · ${l.tenor} bln`}</td>
              <td className="py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">{rp(l.amount)}</td>
              <td className="py-2.5 text-right whitespace-nowrap tabular-nums">{l.status === 'BERJALAN' ? rp(l.outstanding) : '—'}</td>
              <td className="py-2.5 pl-3">
                <span className={clsx('rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', TONE[l.status])}>{LOAN_STATUS_LABEL[l.status]}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProcessList({ loans, canPay }: { loans: LoanDto[]; canPay: boolean }) {
  const mark = useMarkDisbursement();
  const [format, setFormat] = useState<BankFormat>('BCA');
  const [reason, setReason] = useState('');
  const [dlErr, setDlErr] = useState<string | null>(null);
  const batches = new Map<string, LoanDto[]>();
  for (const l of loans) if (l.disbursement) batches.set(l.disbursement.id, [...(batches.get(l.disbursement.id) ?? []), l]);
  if (!batches.size) return <p className="py-6 text-center text-sm text-muted">Tidak ada pencairan yang sedang diproses.</p>;
  return (
    <div className="flex flex-col gap-4">
      {[...batches.entries()].map(([id, ls]) => (
        <article key={id} className="rounded-card border border-border p-3" data-testid="loan-batch">
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm font-semibold">
              Pencairan {ls[0]!.disbursement!.method === 'TRANSFER' ? 'transfer' : 'tunai'} · {ls.length} orang · {rp(String(ls.reduce((a, l) => a + Number(l.amount ?? 0), 0)))}
            </p>
            {canPay && ls[0]!.disbursement!.method === 'TRANSFER' ? (
              <>
                <select aria-label="Format file bank" className="h-9 rounded-full border border-border bg-surface px-3 text-[13px]" value={format} onChange={(e) => setFormat(e.target.value as BankFormat)}>
                  {BANK_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f === 'CSV' ? 'CSV umum' : f}
                    </option>
                  ))}
                </select>
                <Button variant="secondary" size="sm" onClick={() => downloadBankFile(id, format, 'payroll/loans/disbursements').then(() => setDlErr(null), (e: unknown) => setDlErr(errText(e)))} data-testid="loan-download">
                  <IconDownload size={14} /> Unduh file bank
                </Button>
              </>
            ) : null}
          </div>
          <ul className="mt-2 divide-y divide-border text-[13px]">
            {ls.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-2">
                <span className="flex-1">{l.name}</span>
                <span className="font-semibold tabular-nums">{rp(l.amount)}</span>
              </li>
            ))}
          </ul>
          {canPay ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Input className="h-9 w-64" placeholder="Alasan bila gagal" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Alasan gagal" />
              <span className="flex-1" />
              <Button size="sm" variant="secondary" disabled={reason.trim().length < 3 || mark.isPending} onClick={() => mark.mutate({ id, input: { loanIds: ls.map((l) => l.id), status: 'GAGAL', reason } })}>
                <IconClose size={14} /> Tandai gagal
              </Button>
              <Button size="sm" disabled={mark.isPending} onClick={() => mark.mutate({ id, input: { loanIds: ls.map((l) => l.id), status: 'CAIR' } })} data-testid="loan-mark-cair">
                Tandai sudah cair
              </Button>
            </div>
          ) : null}
          {dlErr || mark.error ? <p className="mt-2 rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{dlErr ?? errText(mark.error)}</p> : null}
        </article>
      ))}
    </div>
  );
}

function LoanPanel({ l, canPay, onClose }: { l: LoanDto; canPay: boolean; onClose: () => void }) {
  const cash = useCashAccounts(canPay && l.status === 'BERJALAN');
  const prepay = usePrepayLoan();
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState('');
  const chosen = account || cash.data?.[0]?.id || '';
  return (
    <aside className={clsx(card, 'flex h-fit flex-col gap-4 p-5 xl:sticky xl:top-4')} aria-label={`Kartu pinjaman ${l.name}`} data-testid="loan-panel">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{l.name}</p>
          <p className="text-xs text-muted">
            {l.kind === 'KASBON' ? 'Kasbon' : `Pinjaman ${l.tenor} bulan`} · diajukan {l.requestedAt.slice(0, 10)}
            {l.disbursedAt ? ` · cair ${l.disbursedAt}` : ''}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Tutup" className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-2">
          <IconClose size={15} />
        </button>
      </div>
      <div className="rounded-card bg-primary p-4 text-primary-foreground">
        <p className="text-xs opacity-60">Sisa</p>
        <p className="text-[26px] leading-8 font-semibold tabular-nums">{rp(l.status === 'BERJALAN' ? l.outstanding : l.amount)}</p>
        <p className="text-xs opacity-60">dari {rp(l.amount)} · tunda {l.defersThisYear}× tahun ini</p>
      </div>
      {l.installments.length ? (
        <ol className="flex flex-col gap-1.5 text-[13px]">
          {l.installments.map((i) => (
            <li key={i.seq} className="flex items-center gap-2">
              <span className={clsx('h-2.5 w-2.5 rounded-full', i.status === 'JADWAL' ? 'bg-border' : 'bg-[#7DB213]')} />
              <span className="flex-1">
                {i.seq}. {i.dueMonth}
                {i.runNo ? <span className="text-xs text-muted"> · {i.runNo}</span> : null}
              </span>
              <span className="text-xs text-muted">{i.status === 'JADWAL' ? 'terjadwal' : i.status === 'TERPOTONG' ? 'dipotong gaji' : 'dilunasi'}</span>
              <span className="w-28 text-right tabular-nums">{rp(i.amount)}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {canPay && l.status === 'BERJALAN' ? (
        <div className="flex flex-col gap-2 rounded-card bg-background p-3">
          <p className="text-sm font-semibold">Catat pelunasan</p>
          <Input inputMode="numeric" placeholder={`Maks ${l.outstanding ?? ''}`} value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} aria-label="Jumlah pelunasan" data-testid="loan-prepay-amount" />
          <select aria-label="Rekening penerima" className="h-10 rounded-field border border-border bg-surface px-3 text-sm" value={chosen} onChange={(e) => setAccount(e.target.value)}>
            {(cash.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>
          {prepay.error ? <p className="text-xs text-danger">{errText(prepay.error)}</p> : null}
          <Button size="sm" disabled={!Number(amount) || !chosen || prepay.isPending} onClick={() => prepay.mutate({ id: l.id, input: { amount, date: today(), cashAccountId: chosen } }, { onSuccess: () => setAmount('') })} data-testid="loan-prepay">
            Simpan pelunasan
          </Button>
          <p className="text-xs text-muted">Dipotong dari cicilan terakhir: masa pinjaman lebih pendek, cicilan bulanan tetap.</p>
        </div>
      ) : null}
    </aside>
  );
}

function DisburseModal({ open, ids, onClose }: { open: boolean; ids: string[]; onClose: () => void }) {
  const cash = useCashAccounts(open);
  const disburse = useDisburseLoans();
  const [method, setMethod] = useState<'TRANSFER' | 'TUNAI'>('TRANSFER');
  const [date, setDate] = useState(today());
  const [account, setAccount] = useState('');
  const accounts = (cash.data ?? []).filter((a) => (method === 'TRANSFER' ? a.kind === 'BANK' : a.kind === 'CASH'));
  const chosen = accounts.some((a) => a.id === account) ? account : (accounts[0]?.id ?? '');
  const done = () => (disburse.reset(), onClose());
  return (
    <Modal open={open} onClose={done} title={`Cairkan ${ids.length} kasbon/pinjaman`}>
      <div className="flex flex-col gap-3">
        <Segmented
          label="Cara cair"
          value={method}
          onChange={setMethod}
          options={[
            { key: 'TRANSFER', label: 'Transfer (file bank)' },
            { key: 'TUNAI', label: 'Tunai dari kas' },
          ]}
        />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Rekening sumber
          <select className="h-11 rounded-field border border-border bg-surface px-3 text-sm" value={chosen} onChange={(e) => setAccount(e.target.value)} data-testid="loan-account">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Tanggal
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {disburse.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(disburse.error)}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={done}>
            Batal
          </Button>
          <Button size="sm" disabled={!chosen || disburse.isPending} onClick={() => disburse.mutate({ loanIds: ids, date, cashAccountId: chosen, method }, { onSuccess: done })} data-testid="loan-disburse-create">
            Buat pencairan
          </Button>
        </div>
      </div>
    </Modal>
  );
}
