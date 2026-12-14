'use client';

import clsx from 'clsx';
import { useState } from 'react';
import type { A1DetailDto, MySlipsDto } from '@vantor/contracts';
import type { MySlipDetailDto } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { IconDownload, IconLock } from '@/components/icons';
import { PhoneScreen } from '@/features/hr/pages/absensi/shell';
import { downloadMyTaxSlip, useMySlips, useOpenSlip, useOpenTaxSlip, useSetSlipPin } from '../data';
import { errText, rp } from '../ui';
import { MyLoansCard } from './my-loans';

const WIB = (iso: string | null) => (iso ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date(iso)) : '—');

/** Absensi › Gaji: the employee's own payslips on the phone, opened with a 6-digit PIN (spec P12). */
export function MySlipView() {
  const list = useMySlips();
  const open = useOpenSlip();
  const [pin, setPin] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [slips, setSlips] = useState<Record<string, MySlipDetailDto>>({});
  const data = list.data;
  const current = pick ?? data?.slips[0]?.runId ?? null;
  const shown = current ? slips[current] : undefined;
  const unlock = (runId: string, p: string) => open.mutate({ runId, pin: p }, { onSuccess: (d) => (setPin(p), setSlips((s) => ({ ...s, [runId]: d }))) });
  const choose = (runId: string) => {
    setPick(runId);
    if (pin && !slips[runId]) unlock(runId, pin);
  };

  return (
    <PhoneScreen tint="#EEF6D6" label="Slip gaji">
      <header className="flex items-center justify-between print:hidden">
        <h1 className="text-[22px] leading-7 font-semibold">Slip gaji</h1>
        {shown ? (
          <Button variant="secondary" size="sm" onClick={() => window.print()} data-testid="slip-print">
            <IconDownload size={14} /> Simpan PDF
          </Button>
        ) : null}
      </header>

      <MyLoansCard />
      {!data ? (
        <p className="text-sm text-muted">{list.error ? errText(list.error) : 'Memuat…'}</p>
      ) : !data.hasPin ? (
        <PinSetup />
      ) : !data.slips.length ? (
        <p className="rounded-card bg-surface p-5 text-sm text-muted" data-testid="slip-empty">
          Belum ada slip. Slip muncul di sini setelah gajimu ditandai dibayar.
        </p>
      ) : (
        <>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 print:hidden" role="tablist" aria-label="Periode slip">
            {data.slips.map((s) => (
              <button key={s.runId} type="button" role="tab" aria-selected={s.runId === current} onClick={() => choose(s.runId)} className={clsx('relative h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold whitespace-nowrap transition', s.runId === current ? 'bg-primary text-primary-foreground' : 'bg-surface text-muted')}>
                {s.label}
                {s.isNew ? <span aria-label="baru" className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#7DB213] ring-2 ring-background" /> : null}
              </button>
            ))}
          </div>
          {shown ? (
            <SlipCard d={shown} />
          ) : (
            <PinPad
              key={current}
              title={data.slips.find((s) => s.runId === current)?.label ?? ''}
              locked={data.lockedUntil}
              busy={open.isPending}
              error={open.error ? errText(open.error) : null}
              onSubmit={(p) => current && unlock(current, p)}
            />
          )}
        </>
      )}
      {data?.hasPin && data.taxSlips.length ? (
        <TaxSlips items={data.taxSlips} pin={pin} onPin={setPin} locked={data.lockedUntil} />
      ) : null}
    </PhoneScreen>
  );
}

/** v0.12.4 R4: the employee's 1721-A1 per year, behind the same slip PIN; PDF download. */
function TaxSlips({
  items,
  pin,
  onPin,
  locked,
}: {
  items: MySlipsDto['taxSlips'];
  pin: string | null;
  onPin: (p: string) => void;
  locked: string | null;
}) {
  const open = useOpenTaxSlip();
  const [pick, setPick] = useState<string | null>(null);
  const [docs, setDocs] = useState<Record<string, A1DetailDto>>({});
  const [dlErr, setDlErr] = useState<string | null>(null);
  const unlock = (id: string, p: string) =>
    open.mutate(
      { id, pin: p },
      { onSuccess: (d) => (onPin(p), setDocs((x) => ({ ...x, [id]: d }))) },
    );
  const choose = (id: string) => {
    setPick(id === pick ? null : id);
    if (id !== pick && pin && !docs[id]) unlock(id, pin);
  };
  const d = pick ? docs[pick] : undefined;
  return (
    <section
      className="flex flex-col gap-3 rounded-panel bg-surface p-4 print:hidden"
      data-testid="tax-slips"
    >
      <div>
        <h2 className="text-base font-semibold">Bukti potong pajak (1721-A1)</h2>
        <p className="text-xs text-muted">
          Untuk lapor SPT Tahunan. Dibuka dengan PIN slip yang sama.
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={t.id === pick}
            onClick={() => choose(t.id)}
            className={clsx(
              'relative h-9 rounded-full px-3.5 text-[13px] font-semibold',
              t.id === pick ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted',
            )}
            data-testid={`tax-slip-${t.year}`}
          >
            Tahun {t.year}
            {t.revision ? ` · pembetulan ${t.revision}` : ''}
            {t.isNew ? (
              <span
                aria-label="baru"
                className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#7DB213] ring-2 ring-background"
              />
            ) : null}
          </button>
        ))}
      </div>
      {pick && !d ? (
        <PinPad
          key={pick}
          title={`1721-A1 tahun ${items.find((t) => t.id === pick)?.year ?? ''}`}
          locked={locked}
          busy={open.isPending}
          error={open.error ? errText(open.error) : null}
          onSubmit={(p) => unlock(pick, p)}
        />
      ) : null}
      {d ? (
        <div className="flex flex-col gap-2 text-sm" data-testid="tax-slip-detail">
          <p className="text-xs text-muted">
            No. {d.no} · masa {String(d.months.from).padStart(2, '0')}–
            {String(d.months.to).padStart(2, '0')}/{d.year} · {d.withholder.name}
          </p>
          {(
            [
              ['Penghasilan bruto setahun', d.form.f8],
              ['Penghasilan neto', d.form.f15],
              ['PPh 21 setahun', d.form.f18],
              ['Sudah dipotong', d.form.f21],
              [
                Number(d.form.f22) < 0 ? 'Lebih dipotong (dikembalikan)' : 'Kurang dipotong',
                d.form.f22.replace('-', ''),
              ],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex justify-between border-b border-border pb-1.5">
              <span className="text-muted">{k}</span>
              <span className="tabular font-medium">{rp(v)}</span>
            </div>
          ))}
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() =>
              pin &&
              downloadMyTaxSlip(d.id, pin).then(
                () => setDlErr(null),
                (e: unknown) => setDlErr(errText(e)),
              )
            }
            data-testid="tax-slip-pdf"
          >
            <IconDownload size={14} /> Unduh PDF
          </Button>
          {dlErr ? (
            <p role="alert" className="text-xs text-danger">
              {dlErr}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function PinDots({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex justify-center gap-3" aria-label={label}>
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className={clsx('h-3.5 w-3.5 rounded-full transition', i < value.length ? 'bg-primary' : 'bg-border')} />
      ))}
    </div>
  );
}

function Keypad({ onKey }: { onKey: (k: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
        k ? (
          <button key={i} type="button" onClick={() => onKey(k)} aria-label={k === '⌫' ? 'Hapus' : k} className="h-14 rounded-[18px] bg-surface text-xl font-semibold shadow-[0_1px_2px_rgb(15_20_27/0.06)] active:scale-95">
            {k}
          </button>
        ) : (
          <span key={i} />
        ),
      )}
    </div>
  );
}

function PinPad({ title, locked, busy, error, onSubmit }: { title: string; locked: string | null; busy: boolean; error: string | null; onSubmit: (pin: string) => void }) {
  const [v, setV] = useState('');
  const key = (k: string) => {
    if (busy) return;
    if (k === '⌫') return setV((x) => x.slice(0, -1));
    const next = (v + k).slice(0, 6);
    setV(next);
    if (next.length === 6) {
      onSubmit(next);
      setV('');
    }
  };
  return (
    <section className="flex flex-col gap-5 rounded-panel bg-surface/70 p-5" data-testid="slip-pin">
      <div className="text-center">
        <span className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-primary text-[#C6EA1E]">
          <IconLock size={20} />
        </span>
        <p className="font-semibold">Masukkan PIN slip</p>
        <p className="text-xs text-muted">untuk membuka slip {title}</p>
      </div>
      <PinDots value={v} label="PIN" />
      {locked ? <p className="rounded-card bg-danger-soft px-3 py-2 text-center text-sm text-danger">PIN terkunci sementara karena terlalu sering salah.</p> : null}
      {error ? (
        <p role="alert" className="rounded-card bg-danger-soft px-3 py-2 text-center text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Keypad onKey={key} />
      <input aria-label="PIN slip" inputMode="numeric" autoComplete="off" className="sr-only" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={(e) => e.key === 'Enter' && v.length === 6 && (onSubmit(v), setV(''))} data-testid="slip-pin-input" />
      <p className="text-center text-xs text-muted">Lupa PIN? Minta HR mereset, lalu buat PIN baru.</p>
    </section>
  );
}

function PinSetup() {
  const save = useSetSlipPin();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const confirming = first.length === 6;
  const mismatch = confirming && second.length === 6 && second !== first;
  const key = (k: string) => {
    const set = confirming ? setSecond : setFirst;
    const cur = confirming ? second : first;
    if (k === '⌫') return set(cur.slice(0, -1));
    const next = (cur + k).slice(0, 6);
    set(next);
    if (confirming && next.length === 6 && next === first) save.mutate({ pin: next });
  };
  return (
    <section className="flex flex-col gap-5 rounded-panel bg-surface/70 p-5" data-testid="slip-pin-setup">
      <div className="text-center">
        <p className="font-semibold">{confirming ? 'Ulangi PIN' : 'Buat PIN slip gaji'}</p>
        <p className="text-xs text-muted">6 angka, hanya kamu yang tahu. Dipakai setiap membuka slip.</p>
      </div>
      <PinDots value={confirming ? second : first} label={confirming ? 'Ulangi PIN' : 'PIN baru'} />
      {mismatch ? (
        <p role="alert" className="rounded-card bg-danger-soft px-3 py-2 text-center text-sm text-danger">
          PIN tidak sama.{' '}
          <button type="button" className="underline" onClick={() => (setFirst(''), setSecond(''))}>
            Ulangi dari awal
          </button>
        </p>
      ) : null}
      {save.error ? (
        <p role="alert" className="rounded-card bg-danger-soft px-3 py-2 text-center text-sm text-danger">
          {errText(save.error)}{' '}
          <button type="button" className="underline" onClick={() => (setFirst(''), setSecond(''), save.reset())}>
            Coba lagi
          </button>
        </p>
      ) : null}
      <Keypad onKey={key} />
      <input aria-label={confirming ? 'Ulangi PIN slip' : 'PIN slip baru'} inputMode="numeric" autoComplete="off" className="sr-only" value={confirming ? second : first} onChange={(e) => key(e.target.value.replace(/\D/g, '').slice(-1) || '⌫')} data-testid="slip-pin-new" />
    </section>
  );
}

function SlipCard({ d }: { d: MySlipDetailDto }) {
  const earn = d.lines.filter((l) => l.kind === 'EARNING');
  const ded = d.lines.filter((l) => l.kind === 'DEDUCTION');
  const prev = d.history[d.history.length - 1];
  const diff = prev ? Number(d.net) - Number(prev.net) : null;
  const max = Math.max(1, ...d.history.map((h) => Number(h.net)), Number(d.net));
  return (
    <article className="flex flex-col gap-4" data-testid="slip-card">
      <p className="hidden text-sm print:block">
        Slip gaji {d.label} · {d.name} · {d.job} · {d.no}
      </p>
      <section className="rounded-panel bg-primary p-5 text-primary-foreground">
        <p className="text-xs opacity-60">Gaji bersih · dibayar {WIB(d.paidAt)}</p>
        <p className="text-[32px] leading-10 font-semibold tabular-nums" data-testid="slip-net">
          {rp(d.net)}
        </p>
        {diff !== null ? (
          <p className="text-xs opacity-70">
            {diff >= 0 ? '▲' : '▼'} {rp(String(Math.abs(diff)))} dari {prev!.label}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
          {d.bank ? <span className="rounded-full bg-white/10 px-2.5 py-1">{d.bank}</span> : null}
          <span className="rounded-full bg-white/10 px-2.5 py-1">{d.attendance.present} hari hadir</span>
          {d.attendance.overtimeHours ? <span className="rounded-full bg-white/10 px-2.5 py-1">{d.attendance.overtimeHours} jam lembur</span> : null}
          {d.pph21Rate !== null ? <span className="rounded-full bg-white/10 px-2.5 py-1">PPh 21 TER {String(d.pph21Rate).replace('.', ',')}%</span> : null}
        </div>
      </section>
      <Block title="Pendapatan" total={d.earnings} rows={earn} />
      <Block title="Potongan" total={d.deductions} rows={ded} negative />
      <p className="rounded-card bg-surface px-4 py-3 text-xs text-muted">
        Perusahaan juga membayar iuran BPJS untukmu sebesar <span className="font-semibold text-foreground">{rp(d.bpjsEmployer)}</span> (tidak memotong gaji).
      </p>
      {d.history.length ? (
        <section className="rounded-panel bg-surface p-4 print:hidden">
          <p className="mb-3 text-xs font-semibold text-muted">Gaji bersih sebelumnya</p>
          <div className="flex h-24 items-end gap-2">
            {[...d.history, { label: d.label, net: d.net }].map((h, i, all) => (
              <div key={h.label} className="flex flex-1 flex-col items-center gap-1">
                <div className={clsx('w-full rounded-t-[8px]', i === all.length - 1 ? 'bg-[#7DB213]' : 'bg-surface-2')} style={{ height: `${(Number(h.net) / max) * 80}px` }} title={rp(h.net)} />
                <span className="text-[10px] text-muted">{h.label.split(' ')[0]?.slice(0, 3)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}

function Block({ title, total, rows, negative }: { title: string; total: string; rows: { code: string; label: string; amount: string; note?: string }[]; negative?: boolean }) {
  return (
    <section className="rounded-panel bg-surface p-4">
      <p className="mb-2 flex justify-between text-[11px] font-semibold tracking-wide text-muted uppercase">
        <span>{title}</span>
        <span className="tabular-nums">{rp(total)}</span>
      </p>
      <ul className="flex flex-col gap-2 text-[13px]">
        {rows.map((r) => (
          <li key={r.code} className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1">
              {r.label}
              {r.note ? <span className="text-xs text-muted"> · {r.note}</span> : null}
            </span>
            <span className={clsx('whitespace-nowrap tabular-nums', negative && 'text-danger')}>
              {negative ? '−' : ''}
              {rp(r.amount)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
