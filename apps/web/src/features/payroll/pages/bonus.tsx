'use client';

import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BONUS_KIND_LABEL, RELIGION_LABEL, type BonusPreviewDto, type ThrProposalDto } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Modal, Textarea } from '@/components/kit';
import { Segmented } from '@/features/hr/ui';
import { useBonusRules, useBonusToMonthly, useCreateRun, usePayProfiles, usePayrollAccess, usePreviewBonus, useRuns, useThrProposals } from '../data';
import { card, errText, rp, rpShort, runName } from '../ui';

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const shift = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** Dashboard card: holidays coming up without a THR cycle (T3). */
export function ThrProposals() {
  const access = usePayrollAccess();
  const p = useThrProposals();
  const create = useCreateRun();
  const router = useRouter();
  const list = (p.data ?? []).filter((x) => !x.runId);
  if (!list.length) return null;
  return (
    <section className={clsx(card, 'flex flex-col gap-3 border-l-4 border-[#7DB213] p-5')} data-testid="thr-proposals">
      <div>
        <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">Usulan THR</p>
        <h2 className="text-sm font-semibold">Hari raya dalam 30 hari ke depan</h2>
      </div>
      <ul className="flex flex-col gap-2">
        {list.map((x: ThrProposalDto) => (
          <li key={x.holidayDate} className="flex flex-wrap items-center gap-3 rounded-card bg-background px-3 py-2.5 text-[13px]">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{x.holidayName}</span>
              <span className="block text-xs text-muted">
                {x.holidayDate} · bayar paling lambat {x.payDate} · {x.people} karyawan ({x.religions.map((r) => RELIGION_LABEL[r]).join(', ')})
                {x.missingReligion ? <span className="text-warning"> · {x.missingReligion} karyawan belum diisi agamanya</span> : null}
              </span>
            </span>
            {access.prepare ? (
              <Button size="sm" disabled={create.isPending} onClick={() => create.mutate({ kind: 'THR', holidayDate: x.holidayDate, payDate: x.payDate }, { onSuccess: (r) => router.push(`/hrd/penggajian/${r.id}`) })} data-testid="thr-create">
                Buat siklus THR
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {create.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(create.error)}</p> : null}
    </section>
  );
}

/** Bonus from a rule (T6): period, targets, preview, then its own BONUS cycle or a draft monthly cycle. */
export function BonusModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const rules = useBonusRules();
  const profiles = usePayProfiles();
  const runs = useRuns();
  const preview = usePreviewBonus();
  const create = useCreateRun();
  const toMonthly = useBonusToMonthly();
  const [ruleId, setRuleId] = useState('');
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today());
  const [payDate, setPayDate] = useState(shift(today(), 7));
  const [targetsText, setTargetsText] = useState('');
  const [mode, setMode] = useState<'BONUS' | 'BULANAN'>('BONUS');
  const [monthlyId, setMonthlyId] = useState('');
  const rule = (rules.data ?? []).find((r) => r.id === ruleId) ?? (rules.data ?? [])[0];
  const drafts = (runs.data ?? []).filter((r) => r.kind === 'BULANAN' && r.status === 'DRAF');
  const byCode = new Map((profiles.data ?? []).map((p) => [p.code.toUpperCase(), p.employeeId]));
  const parsed = targetsText
    .split(/\r?\n/)
    .map((l) => l.split(/[,;\t]/).map((x) => x.trim()))
    .filter((c) => c.length >= 2 && c[0])
    .map((c) => ({ code: c[0]!.toUpperCase(), amount: c[1]!.replace(/\D/g, '') }));
  const unknown = parsed.filter((x) => !byCode.has(x.code)).map((x) => x.code);
  const targets = parsed.filter((x) => byCode.has(x.code) && Number(x.amount) > 0).map((x) => ({ employeeId: byCode.get(x.code)!, amount: x.amount }));
  const input = rule ? { ruleId: rule.id, from, to, targets } : null;
  const p: BonusPreviewDto | undefined = preview.data;
  const done = () => {
    preview.reset();
    create.reset();
    toMonthly.reset();
    onClose();
  };
  const err = preview.error ?? create.error ?? toMonthly.error;
  return (
    <Modal open={open} onClose={done} title="Bonus dari aturan" wide>
      {!rules.data?.length ? (
        <p className="text-sm text-muted">Belum ada aturan bonus. Buat dulu di Struktur & tarif › Bonus & THR.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Aturan
            <select className="h-11 rounded-field border border-border bg-surface px-3 text-sm" value={rule?.id ?? ''} onChange={(e) => (setRuleId(e.target.value), preview.reset())} data-testid="bonus-rule">
              {rules.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {BONUS_KIND_LABEL[r.kind]}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Periode dari
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              sampai
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Tanggal bayar
              <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </label>
          </div>
          {rule?.kind === 'TARGET' ? (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Nilai target per orang
              <Textarea rows={4} value={targetsText} onChange={(e) => setTargetsText(e.target.value)} placeholder={'Tempel dari Excel: kode karyawan, jumlah\nEMP-0012, 750000'} data-testid="bonus-targets" />
              <span className="text-xs font-normal text-muted">
                {targets.length} orang dikenali{unknown.length ? <span className="text-danger"> · kode tidak dikenal: {unknown.slice(0, 5).join(', ')}</span> : null}
              </span>
            </label>
          ) : null}
          <div className="flex justify-end">
            <Button variant="secondary" size="sm" disabled={!input || preview.isPending} onClick={() => input && preview.mutate(input)} data-testid="bonus-preview">
              Pratinjau
            </Button>
          </div>
          {p ? (
            <section className="rounded-card border border-border p-3" data-testid="bonus-preview-table">
              <p className="mb-2 flex justify-between text-sm font-semibold">
                <span>{p.rows.length} orang dapat bonus</span>
                <span className="tabular-nums">{rpShort(p.total)}</span>
              </p>
              <ul className="max-h-56 divide-y divide-border overflow-y-auto text-[13px]">
                {p.rows.map((r) => (
                  <li key={r.employeeId} className="flex items-baseline gap-2 py-1.5">
                    <span className="min-w-0 flex-1">
                      {r.name} <span className="text-xs text-muted">· {r.branchCode} · {r.basis}</span>
                    </span>
                    <span className="font-semibold whitespace-nowrap tabular-nums">{rp(r.amount)}</span>
                  </li>
                ))}
              </ul>
              {p.skipped.length ? <p className="mt-2 text-xs text-muted">Tidak dapat: {p.skipped.slice(0, 6).map((s) => `${s.name} (${s.reason})`).join('; ')}</p> : null}
            </section>
          ) : null}
          {p && p.rows.length ? (
            <>
              <Segmented
                label="Dibayar lewat"
                value={mode}
                onChange={setMode}
                options={[
                  { key: 'BONUS', label: 'Siklus bonus tersendiri' },
                  { key: 'BULANAN', label: `Ikut siklus bulanan draf (${drafts.length})` },
                ]}
              />
              {mode === 'BULANAN' ? (
                <select aria-label="Siklus bulanan draf" className="h-11 rounded-field border border-border bg-surface px-3 text-sm" value={monthlyId || drafts[0]?.id || ''} onChange={(e) => setMonthlyId(e.target.value)}>
                  {drafts.map((r) => (
                    <option key={r.id} value={r.id}>
                      {runName(r)} · {r.no}
                    </option>
                  ))}
                </select>
              ) : null}
            </>
          ) : null}
          {err ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(err)}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={done}>
              Batal
            </Button>
            {p && p.rows.length && input ? (
              mode === 'BONUS' ? (
                <Button size="sm" disabled={create.isPending} onClick={() => create.mutate({ kind: 'BONUS', ...input, payDate }, { onSuccess: (r) => (done(), router.push(`/hrd/penggajian/${r.id}`)) })} data-testid="bonus-create">
                  Buat siklus bonus
                </Button>
              ) : (
                <Button size="sm" disabled={toMonthly.isPending || !(monthlyId || drafts[0])} onClick={() => toMonthly.mutate({ ...input, runId: monthlyId || drafts[0]!.id }, { onSuccess: (r) => (done(), router.push(`/hrd/penggajian/${r.id}`)) })} data-testid="bonus-to-monthly">
                  Masukkan ke siklus bulanan
                </Button>
              )
            ) : null}
          </div>
        </div>
      )}
    </Modal>
  );
}
