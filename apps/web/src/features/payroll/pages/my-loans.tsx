'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { LOAN_STATUS_LABEL, type LoanDto, type LoanKind } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Textarea } from '@/components/kit';
import { Segmented } from '@/features/hr/ui';
import { useDeferLoan, useMyLoans, useRequestLoan } from '../data';
import { errText, rp } from '../ui';

const RUNNING = ['DIAJUKAN', 'MENUNGGU_KEUANGAN', 'DISETUJUI', 'CAIR_PROSES', 'BERJALAN'];

/** Ajukan › Kasbon (HP): limits from tenure, the monthly instalment, then supervisor → HR → Finance. */
export function LoanRequestForm() {
  const mine = useMyLoans();
  const send = useRequestLoan();
  const [kind, setKind] = useState<LoanKind>('KASBON');
  const [amount, setAmount] = useState('');
  const [tenor, setTenor] = useState(6);
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState<LoanDto | null>(null);
  const L = mine.data?.limits;
  const max = L ? Number(kind === 'KASBON' ? L.kasbonMax : L.loanMax) : 0;
  const n = Number(amount || 0);
  const months = kind === 'KASBON' ? 1 : tenor;
  const blocked = (mine.data?.loans ?? []).some((l) => l.kind === kind && RUNNING.includes(l.status));
  const valid = n > 0 && n <= max && reason.trim().length >= 3 && !blocked && (kind === 'PINJAMAN' || (L?.kasbonLeft ?? 0) > 0);
  if (sent)
    return (
      <section className="flex flex-col items-center gap-2 rounded-panel bg-surface p-6 text-center" data-testid="loan-sent">
        <p className="text-[22px] font-semibold">{sent.kind === 'KASBON' ? 'Kasbon' : 'Pinjaman'} terkirim</p>
        <p className="text-sm text-muted">Diperiksa atasan, lalu HR, lalu Keuangan. Kabar terbaru muncul di notifikasi dan di menu Gaji.</p>
        <Button size="sm" variant="secondary" onClick={() => (setSent(null), setAmount(''), setReason(''))}>
          Selesai
        </Button>
      </section>
    );
  if (!mine.data) return <p className="text-sm text-muted">{mine.error ? errText(mine.error) : 'Memuat…'}</p>;
  if (!L) return <p className="rounded-card bg-surface p-4 text-sm text-muted">Profil gajimu belum diisi HR, jadi kasbon/pinjaman belum bisa diajukan.</p>;
  return (
    <section className="flex flex-col gap-4 rounded-panel bg-surface/70 p-4" data-testid="loan-form">
      <Segmented
        label="Jenis"
        value={kind}
        onChange={setKind}
        options={[
          { key: 'KASBON', label: 'Kasbon' },
          { key: 'PINJAMAN', label: 'Pinjaman' },
        ]}
      />
      <p className="rounded-card bg-background px-3 py-2 text-xs text-muted">
        {kind === 'KASBON' ? (
          <>
            Maksimal <b className="text-foreground">{rp(L.kasbonMax)}</b>, dipotong sekali di gaji berikutnya. Sisa jatah tahun ini: {L.kasbonLeft}×.
          </>
        ) : max > 0 ? (
          <>
            Maksimal <b className="text-foreground">{rp(L.loanMax)}</b> (masa kerja {Math.floor(L.tenureMonths / 12)} th {L.tenureMonths % 12} bln), dicicil sampai {L.maxTenor} bulan, tanpa bunga.
          </>
        ) : (
          <>Pinjaman bisa diajukan setelah masa kerja 1 tahun. Kasbon tetap bisa.</>
        )}
      </p>
      {blocked ? <p className="rounded-card bg-warning-soft px-3 py-2 text-sm text-warning">Masih ada {kind === 'KASBON' ? 'kasbon' : 'pinjaman'} yang berjalan. Lunasi dulu sebelum mengajukan lagi.</p> : null}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Jumlah (Rp)
        <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="1000000" data-testid="loan-amount" />
        {n > max ? <span className="text-xs text-danger">Melebihi batas {rp(String(max))}.</span> : null}
      </label>
      {kind === 'PINJAMAN' ? (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Tenor: {tenor} bulan
          <input type="range" min={1} max={L.maxTenor} value={tenor} onChange={(e) => setTenor(Number(e.target.value))} aria-label="Tenor dalam bulan" />
        </label>
      ) : null}
      {n > 0 ? (
        <p className="flex items-baseline justify-between rounded-card bg-primary px-4 py-3 text-primary-foreground" data-testid="loan-estimate">
          <span className="text-xs opacity-70">Dipotong per bulan</span>
          <span className="text-lg font-semibold tabular-nums">{rp(String(Math.round(n / months)))}</span>
        </p>
      ) : null}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Keperluan
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. biaya sekolah anak" data-testid="loan-reason" />
      </label>
      {send.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(send.error)}</p> : null}
      <Button disabled={!valid || send.isPending} onClick={() => send.mutate({ kind, amount: String(n), tenor: months, reason: reason.trim() }, { onSuccess: setSent })} data-testid="loan-submit">
        Ajukan {kind === 'KASBON' ? 'kasbon' : 'pinjaman'}
      </Button>
    </section>
  );
}

/** Gaji (HP): running loans — what is left, the next instalments, defer. No PIN: the slip holds the pay itself. */
export function MyLoansCard() {
  const mine = useMyLoans();
  const defer = useDeferLoan();
  const [asking, setAsking] = useState<string | null>(null);
  const [months, setMonths] = useState(1);
  const [why, setWhy] = useState('');
  const loans = (mine.data?.loans ?? []).filter((l) => RUNNING.includes(l.status));
  if (!loans.length) return null;
  return (
    <section className="flex flex-col gap-3 print:hidden" aria-label="Kasbon & pinjaman" data-testid="my-loans">
      {loans.map((l) => {
        const next = l.installments.find((i) => i.status === 'JADWAL');
        return (
          <article key={l.id} className="rounded-panel bg-surface p-4">
            <div className="flex items-center justify-between">
              <p className="font-semibold">{l.kind === 'KASBON' ? 'Kasbon' : 'Pinjaman'}</p>
              <span className={clsx('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', l.status === 'BERJALAN' ? 'bg-info-soft text-info' : 'bg-warning-soft text-warning')}>{LOAN_STATUS_LABEL[l.status]}</span>
            </div>
            {l.status === 'BERJALAN' ? (
              <>
                <p className="mt-2 text-xs text-muted">Sisa</p>
                <p className="text-[24px] leading-8 font-semibold tabular-nums">{rp(l.outstanding)}</p>
                {next ? (
                  <p className="text-xs text-muted">
                    Berikutnya {rp(next.amount)} di gaji {next.dueMonth} · {l.installments.filter((i) => i.status === 'JADWAL').length} cicilan lagi
                  </p>
                ) : null}
                <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="bg-[#7DB213]" style={{ width: `${Math.round(((Number(l.amount) - Number(l.outstanding)) / Math.max(1, Number(l.amount))) * 100)}%` }} />
                </div>
                {l.kind === 'PINJAMAN' ? (
                  asking === l.id ? (
                    <div className="mt-3 flex flex-col gap-2">
                      <Segmented
                        label="Tunda berapa bulan"
                        value={String(months) as '1' | '2'}
                        onChange={(v) => setMonths(Number(v))}
                        options={[
                          { key: '1', label: '1 bulan' },
                          { key: '2', label: '2 bulan' },
                        ]}
                      />
                      <Input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Alasan tunda" aria-label="Alasan tunda" />
                      {defer.error ? <p className="text-xs text-danger">{errText(defer.error)}</p> : null}
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setAsking(null)}>
                          Batal
                        </Button>
                        <Button size="sm" disabled={why.trim().length < 3 || defer.isPending} onClick={() => defer.mutate({ id: l.id, input: { months, reason: why.trim() } }, { onSuccess: () => (setAsking(null), setWhy('')) })}>
                          Ajukan tunda
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="mt-3 text-sm font-semibold text-hr underline" onClick={() => setAsking(l.id)}>
                      Tunda cicilan ({l.defersThisYear}× tahun ini)
                    </button>
                  )
                ) : null}
              </>
            ) : (
              <p className="mt-1 text-sm text-muted">
                {rp(l.amount)} · {l.reason}
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
