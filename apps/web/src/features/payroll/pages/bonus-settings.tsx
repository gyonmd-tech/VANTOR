'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { BONUS_KIND_LABEL, BONUS_KINDS, RELIGION_LABEL, RELIGIONS, type BonusKind, type BonusRuleDto, type BonusRuleInput, type PayrollSettings, type Religion } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { IconPlus } from '@/components/icons';
import { Switch } from '@/features/hr/ui';
import { useArchiveBonusRule, useBonusRules, useGrades, usePayrollSettings, useSaveBonusRule, useSaveSettings } from '../data';
import { card, errText, rp } from '../ui';

const blank = (kind: BonusKind): BonusRuleInput =>
  kind === 'MULTIPLE'
    ? { kind, name: 'Bonus tahunan', config: { multiples: {}, minTenureMonths: 12 } }
    : kind === 'ATTENDANCE'
      ? { kind, name: 'Bonus kehadiran penuh', config: { amount: '300000.00', noLate: true } }
      : kind === 'TARGET'
        ? { kind, name: 'Insentif target', config: { note: '' } }
        : { kind, name: 'Insentif salesman', config: { group: 'SALESMAN', tiers: [{ from: 0, pct: 0 }, { from: 50_000_000, pct: 1 }, { from: 100_000_000, pct: 2 }] } };

function describe(r: BonusRuleDto): string {
  if (r.kind === 'MULTIPLE') return `${Object.entries(r.config.multiples).map(([g, m]) => `Gol. ${g} ${String(m).replace('.', ',')}×`).join(' · ') || 'belum ada golongan'} · masa kerja ≥ ${r.config.minTenureMonths} bln`;
  if (r.kind === 'ATTENDANCE') return `${rp(r.config.amount)} bila tanpa alpa${r.config.noLate ? ' & telat' : ''}`;
  if (r.kind === 'TARGET') return 'nilai per orang diisi saat membuat bonus';
  return `${r.config.group === 'SALESMAN' ? 'Salesman (faktur − retur)' : 'Kasir (struk − retur)'} · ${r.config.tiers.map((t) => `≥ ${rp(String(t.from))}: ${String(t.pct).replace('.', ',')}%`).join(' · ')}`;
}

/** Struktur & tarif › Bonus & THR: bonus rules (T5) and the THR holidays per religion (T2). */
export function BonusSettings({ canEdit }: { canEdit: boolean }) {
  const rules = useBonusRules();
  const archive = useArchiveBonusRule();
  const [draft, setDraft] = useState<(BonusRuleInput & { id: string | null }) | null>(null);
  return (
    <div className="grid gap-3 lg:grid-cols-[1.3fr_1fr]">
      <section className={clsx(card, 'flex flex-col gap-3 p-5')} data-testid="bonus-rules">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">Aturan bonus</h2>
          {canEdit
            ? BONUS_KINDS.map((k) => (
                <Button key={k} size="sm" variant="ghost" onClick={() => setDraft({ id: null, ...blank(k) })} data-testid={`bonus-new-${k}`}>
                  <IconPlus size={13} /> {BONUS_KIND_LABEL[k]}
                </Button>
              ))
            : null}
        </div>
        {(rules.data ?? []).map((r) => (
          <article key={r.id} className="flex items-start gap-3 rounded-card bg-background p-3 text-[13px]">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">
                {r.name} <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-muted">{BONUS_KIND_LABEL[r.kind]}</span>
              </span>
              <span className="block text-xs text-muted">{describe(r)}</span>
            </span>
            {canEdit ? (
              <span className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setDraft({ ...(r as BonusRuleInput), id: r.id })}>
                  Ubah
                </Button>
                <Button size="sm" variant="ghost" className="text-danger" disabled={archive.isPending} onClick={() => archive.mutate(r.id)}>
                  Arsipkan
                </Button>
              </span>
            ) : null}
          </article>
        ))}
        {!rules.data?.length ? <p className="text-sm text-muted">{rules.isLoading ? 'Memuat…' : 'Belum ada aturan bonus.'}</p> : null}
        {draft ? <RuleEditor draft={draft} setDraft={setDraft} /> : null}
      </section>
      <ThrSettings canEdit={canEdit} />
    </div>
  );
}

function RuleEditor({ draft, setDraft }: { draft: BonusRuleInput & { id: string | null }; setDraft: (d: (BonusRuleInput & { id: string | null }) | null) => void }) {
  const save = useSaveBonusRule();
  const grades = useGrades();
  const num = (v: string) => Number(v.replace(/[^\d.]/g, '') || 0);
  const set = (config: object) => setDraft({ ...draft, config } as BonusRuleInput & { id: string | null });
  return (
    <div className="flex flex-col gap-3 rounded-card border border-border p-3" data-testid="bonus-editor">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Nama aturan ({BONUS_KIND_LABEL[draft.kind]})
        <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} data-testid="bonus-name" />
      </label>
      {draft.kind === 'MULTIPLE' ? (
        <>
          <p className="text-sm font-medium">Kelipatan gaji pokok per golongan</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(grades.data ?? [])
              .filter((g) => g.frequency === 'MONTHLY')
              .map((g) => (
                <label key={g.id} className="flex items-center gap-2 text-[13px]">
                  <span className="w-16">Gol. {g.code}</span>
                  <Input className="h-9 w-20" inputMode="decimal" value={String(draft.config.multiples[g.code] ?? 0)} onChange={(e) => set({ ...draft.config, multiples: { ...draft.config.multiples, [g.code]: num(e.target.value) } })} aria-label={`Kelipatan Gol. ${g.code}`} />×
                </label>
              ))}
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            Masa kerja minimal
            <Input className="h-9 w-20" inputMode="numeric" value={String(draft.config.minTenureMonths)} onChange={(e) => set({ ...draft.config, minTenureMonths: num(e.target.value) })} /> bulan
          </label>
        </>
      ) : draft.kind === 'ATTENDANCE' ? (
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            Nominal Rp
            <Input className="h-9 w-32" inputMode="numeric" value={String(Math.round(Number(draft.config.amount)))} onChange={(e) => set({ ...draft.config, amount: `${num(e.target.value)}.00` })} />
          </label>
          <span className="flex items-center gap-2 text-sm">
            <Switch label="Juga tanpa telat" checked={draft.config.noLate} onChange={(v) => set({ ...draft.config, noLate: v })} /> tanpa telat juga
          </span>
        </div>
      ) : draft.kind === 'TARGET' ? (
        <p className="text-xs text-muted">Nilai per orang ditempel dari Excel (kode karyawan, jumlah) saat membuat bonus.</p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm font-medium">
            Kelompok
            <select className="h-9 rounded-field border border-border bg-surface px-2 text-sm" value={draft.config.group} onChange={(e) => set({ ...draft.config, group: e.target.value })}>
              <option value="SALESMAN">Salesman (faktur − retur)</option>
              <option value="KASIR">Kasir (struk − retur)</option>
            </select>
          </label>
          <table className="w-full max-w-sm text-[13px]">
            <thead>
              <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
                <th className="pb-1">Omzet mulai (Rp)</th>
                <th className="pb-1">Tarif lapis ini</th>
              </tr>
            </thead>
            <tbody>
              {draft.config.tiers.map((t, i) => (
                <tr key={i}>
                  <td className="py-1 pr-2">
                    <Input className="h-9" inputMode="numeric" value={String(t.from)} onChange={(e) => set({ ...draft.config, tiers: draft.config.tiers.map((x, j) => (j === i ? { ...x, from: num(e.target.value) } : x)) })} aria-label={`Omzet lapis ${i + 1}`} />
                  </td>
                  <td className="py-1">
                    <span className="flex items-center gap-1">
                      <Input className="h-9 w-20" inputMode="decimal" value={String(t.pct)} onChange={(e) => set({ ...draft.config, tiers: draft.config.tiers.map((x, j) => (j === i ? { ...x, pct: num(e.target.value) } : x)) })} aria-label={`Tarif lapis ${i + 1}`} />%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted">Bertingkat marginal: tiap lapis omzet mendapat tarifnya sendiri.</p>
        </>
      )}
      {save.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(save.error)}</p> : null}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => setDraft(null)}>
          Batal
        </Button>
        <Button size="sm" disabled={save.isPending || draft.name.trim().length < 2} onClick={() => save.mutate({ id: draft.id, input: { kind: draft.kind, name: draft.name, config: draft.config } as BonusRuleInput }, { onSuccess: () => setDraft(null) })} data-testid="bonus-save">
          Simpan aturan
        </Button>
      </div>
    </div>
  );
}

function ThrSettings({ canEdit }: { canEdit: boolean }) {
  const s = usePayrollSettings();
  const save = useSaveSettings();
  const [f, setF] = useState<PayrollSettings | null>(null);
  const v = f ?? s.data;
  if (!v) return <p className={clsx(card, 'p-6 text-sm text-muted')}>Memuat…</p>;
  const T = v.thr;
  const set = (p: Partial<PayrollSettings['thr']>) => setF({ ...v, thr: { ...T, ...p } });
  const keyword = (r: Religion) => T.holidays.find((h) => h.religion === r)?.keyword ?? '';
  const setKeyword = (r: Religion, k: string) => set({ holidays: [...T.holidays.filter((h) => h.religion !== r), ...(k.trim().length >= 3 ? [{ religion: r, keyword: k }] : [])] });
  return (
    <section className={clsx(card, 'flex flex-col gap-3 p-5')} data-testid="thr-settings">
      <h2 className="text-sm font-semibold">THR per hari raya</h2>
      <p className="text-xs text-muted">Hari raya dikenali dari namanya di kalender libur HRD. Masa kerja ≥ 12 bulan = 1× upah (pokok + tunjangan tetap), kurang dari itu prorata, &lt; 1 bulan tidak dapat.</p>
      <table className="w-full text-[13px]">
        <tbody>
          {RELIGIONS.map((r) => (
            <tr key={r}>
              <td className="w-24 py-1">{RELIGION_LABEL[r]}</td>
              <td className="py-1">
                <Input className="h-9" disabled={!canEdit} value={keyword(r)} onChange={(e) => setKeyword(r, e.target.value)} aria-label={`Kata kunci hari raya ${RELIGION_LABEL[r]}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          Bayar H-
          <Input className="h-9 w-16" inputMode="numeric" disabled={!canEdit} value={String(T.payDaysBefore)} onChange={(e) => set({ payDaysBefore: Number(e.target.value.replace(/\D/g, '') || 0) })} />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          Usulan muncul
          <Input className="h-9 w-16" inputMode="numeric" disabled={!canEdit} value={String(T.proposeDaysAhead)} onChange={(e) => set({ proposeDaysAhead: Number(e.target.value.replace(/\D/g, '') || 0) })} /> hari sebelumnya
        </label>
      </div>
      {save.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(save.error)}</p> : null}
      {canEdit ? (
        <div className="flex justify-end">
          <Button size="sm" disabled={!f || save.isPending} onClick={() => save.mutate(v, { onSuccess: () => setF(null) })} data-testid="thr-save">
            Simpan pengaturan THR
          </Button>
        </div>
      ) : null}
    </section>
  );
}
