'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  COMPONENT_KINDS,
  type GradeDto,
  type GradeInput,
  type PayrollSettings,
} from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { IconPlus } from '@/components/icons';
import { Segmented, Switch, TabStrip } from '@/features/hr/ui';
import { TaxWithholder } from './tax-settings';
import {
  useGrades,
  usePayrollAccess,
  usePayrollSettings,
  useSaveGrade,
  useSaveSettings,
  useTaxTables,
} from '../data';
import { card, errText, NoAccess, rp } from '../ui';
import { BonusSettings } from './bonus-settings';

type Tariffs = {
  version: string;
  ptkp: { self: number; married: number; perDependant: number; maxDependants: number };
  ter: Record<'A' | 'B' | 'C', { upTo: number | null; rate: number }[]>;
  bpjs: { kesehatan: { employer: number; employee: number; wageCap: number }; jht: { employer: number; employee: number }; jkk: Record<string, number>; jkm: { employer: number }; jp: { employer: number; employee: number; wageCap: number } };
};
const pct = (n: number) => `${String(n).replace('.', ',')}%`;
const rpN = (n: number) => rp(String(n));

/** Pengaturan › Penggajian: salary structure per grade, statutory tariffs, and the calculation rules. */
export function PayrollSettingsView() {
  const access = usePayrollAccess();
  const [tab, setTab] = useState<
    'struktur' | 'tarif' | 'aturan' | 'pinjaman' | 'bonus' | 'pemotong'
  >(useSearchParams().get('tab') === 'pemotong' ? 'pemotong' : 'struktur');
  if (access.ready && !access.view) return <NoAccess />;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-xs text-muted">
          <Link href="/hrd/penggajian" className="hover:text-foreground">
            HRD › Penggajian
          </Link>{' '}
          › Pengaturan
        </p>
        <h1 className="text-[22px] leading-[30px] font-semibold">Struktur gaji, tarif & aturan</h1>
      </div>
      <TabStrip
        label="Pengaturan penggajian"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'struktur', label: 'Struktur gaji' },
          { key: 'tarif', label: 'Tarif BPJS & PPh 21' },
          { key: 'aturan', label: 'Aturan hitung' },
          { key: 'pinjaman', label: 'Kasbon & pinjaman' },
          { key: 'bonus', label: 'Bonus & THR' },
          { key: 'pemotong', label: 'Pemotong pajak' },
        ]}
      />
      {tab === 'struktur' ? (
        <Structure canEdit={access.settings} />
      ) : tab === 'tarif' ? (
        <TariffView />
      ) : tab === 'pinjaman' ? (
        <LoanRules canEdit={access.settings} />
      ) : tab === 'bonus' ? (
        <BonusSettings canEdit={access.settings} />
      ) : tab === 'pemotong' ? (
        <TaxWithholder canEdit={access.settings} />
      ) : (
        <Rules canEdit={access.settings} />
      )}
    </div>
  );
}

function Structure({ canEdit }: { canEdit: boolean }) {
  const grades = useGrades();
  const [cur, setCur] = useState<string | null>(null);
  const [draft, setDraft] = useState<(GradeInput & { id: string | null }) | null>(null);
  const list = grades.data ?? [];
  const g = list.find((x) => x.id === cur) ?? list[0] ?? null;
  const edit = (x: GradeDto | null) => setDraft(x ? { id: x.id, code: x.code, name: x.name, frequency: x.frequency, taxMethod: x.taxMethod, components: x.components } : { id: null, code: '', name: '', frequency: 'MONTHLY', taxMethod: 'GROSS', components: [{ code: 'POKOK', label: 'Gaji pokok', kind: 'FIXED', amount: '0.00' }] });
  return (
    <div className="grid gap-3 lg:grid-cols-[280px_1fr]">
      <div className="flex flex-col gap-2">
        {list.map((x) => (
          <button key={x.id} type="button" onClick={() => (setCur(x.id), setDraft(null))} className={clsx(card, 'p-4 text-left transition', g?.id === x.id && !draft ? 'ring-2 ring-hr' : 'hover:-translate-y-px')} data-testid="grade-card">
            <span className="flex items-center justify-between text-[11px] font-semibold tracking-wide text-muted uppercase">
              Gol. {x.code}
              <span>{x.people} orang</span>
            </span>
            <span className="mt-0.5 block font-semibold">{x.name}</span>
            <span className="text-xs text-muted">
              {x.frequency === 'MONTHLY' ? 'bulanan' : 'mingguan'} · PPh 21 {x.taxMethod === 'GROSS' ? 'gross' : 'gross-up'}
            </span>
          </button>
        ))}
        {canEdit ? (
          <Button variant="secondary" size="sm" onClick={() => edit(null)} data-testid="add-grade">
            <IconPlus size={14} /> Golongan
          </Button>
        ) : null}
        {!list.length && !grades.isLoading ? <p className="text-sm text-muted">Belum ada golongan.</p> : null}
      </div>
      {draft ? (
        <GradeEditor draft={draft} setDraft={setDraft} onDone={(id) => (setCur(id), setDraft(null))} />
      ) : g ? (
        <section className={clsx(card, 'flex flex-col gap-3 p-5')}>
          <div className="flex items-center gap-2">
            <h2 className="mr-auto text-sm font-semibold">
              Komponen · Gol. {g.code} {g.name}
            </h2>
            {canEdit ? (
              <Button variant="secondary" size="sm" onClick={() => edit(g)}>
                Ubah
              </Button>
            ) : null}
          </div>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
                <th className="pb-2">Komponen</th>
                <th className="pb-2">Dasar hitung</th>
                <th className="pb-2 text-right">Nilai bawaan</th>
                <th className="pb-2 pl-3">BPJS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {g.components.map((c) => (
                <tr key={c.code}>
                  <td className="py-2.5">
                    <span className="font-medium">{c.label}</span> <span className="font-mono text-[11px] text-muted">{c.code}</span>
                  </td>
                  <td className="py-2.5 text-muted">{c.kind === 'FIXED' ? 'tetap per bulan' : 'per hari hadir'}</td>
                  <td className="py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">{rp(c.amount)}</td>
                  <td className="py-2.5 pl-3 text-xs text-muted">{c.kind === 'FIXED' ? 'ikut upah BPJS' : 'tidak'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted">Gaji pokok per orang diisi di profil gaji karyawan; nilai di sini bawaan golongan. Perubahan tidak mengubah siklus yang sudah disetujui. Lembur dan potongan alpa/telat dihitung otomatis dari kehadiran.</p>
        </section>
      ) : null}
    </div>
  );
}

function GradeEditor({ draft, setDraft, onDone }: { draft: GradeInput & { id: string | null }; setDraft: (d: (GradeInput & { id: string | null }) | null) => void; onDone: (id: string) => void }) {
  const save = useSaveGrade();
  const set = (p: Partial<GradeInput>) => setDraft({ ...draft, ...p });
  const setC = (i: number, p: Partial<GradeInput['components'][number]>) => set({ components: draft.components.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  return (
    <section className={clsx(card, 'flex flex-col gap-3 p-5')} data-testid="grade-editor">
      <h2 className="text-sm font-semibold">{draft.id ? `Ubah Gol. ${draft.code}` : 'Golongan baru'}</h2>
      <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Kode
          <Input value={draft.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="II" data-testid="grade-code" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Nama
          <Input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Staf toko" data-testid="grade-name" />
        </label>
      </div>
      <div className="flex flex-wrap gap-3">
        <Segmented
          label="Frekuensi"
          value={draft.frequency}
          onChange={(v) => set({ frequency: v })}
          options={[
            { key: 'MONTHLY', label: 'Bulanan' },
            { key: 'WEEKLY', label: 'Mingguan (harian)' },
          ]}
        />
        <Segmented
          label="Metode PPh 21"
          value={draft.taxMethod}
          onChange={(v) => set({ taxMethod: v })}
          options={[
            { key: 'GROSS', label: 'Gross' },
            { key: 'GROSS_UP', label: 'Gross-up' },
          ]}
        />
      </div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
            <th className="pb-2">Kode</th>
            <th className="pb-2">Nama di slip</th>
            <th className="pb-2">Dasar</th>
            <th className="pb-2">Nilai (Rp)</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {draft.components.map((c, i) => (
            <tr key={i}>
              <td className="py-1 pr-2">
                <Input className="h-9" value={c.code} onChange={(e) => setC(i, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} />
              </td>
              <td className="py-1 pr-2">
                <Input className="h-9" value={c.label} onChange={(e) => setC(i, { label: e.target.value })} />
              </td>
              <td className="py-1 pr-2">
                <select className="h-9 rounded-field border border-border bg-surface px-2 text-[13px]" value={c.kind} onChange={(e) => setC(i, { kind: e.target.value as (typeof COMPONENT_KINDS)[number] })}>
                  <option value="FIXED">tetap</option>
                  <option value="PER_DAY">per hadir</option>
                </select>
              </td>
              <td className="py-1 pr-2">
                <Input className="h-9 text-right" inputMode="numeric" value={String(Math.round(Number(c.amount)))} onChange={(e) => setC(i, { amount: `${Number(e.target.value.replace(/\D/g, '') || 0)}.00` })} />
              </td>
              <td className="py-1">
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => set({ components: draft.components.filter((_, j) => j !== i) })}>
                  Hapus
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div>
        <Button variant="ghost" size="sm" onClick={() => set({ components: [...draft.components, { code: '', label: '', kind: 'FIXED', amount: '0.00' }] })}>
          <IconPlus size={14} /> Komponen
        </Button>
      </div>
      {save.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(save.error)}</p> : null}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => setDraft(null)}>
          Batal
        </Button>
        <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ id: draft.id, input: { code: draft.code, name: draft.name, frequency: draft.frequency, taxMethod: draft.taxMethod, components: draft.components } }, { onSuccess: (g) => onDone(g.id) })} data-testid="grade-save">
          Simpan golongan
        </Button>
      </div>
    </section>
  );
}

function TariffView() {
  const tables = useTaxTables();
  const t = tables.data?.find((x) => x.active);
  const d = t?.data as Tariffs | undefined;
  if (!d) return <p className={clsx(card, 'p-6 text-sm text-muted')}>{tables.isLoading ? 'Memuat…' : 'Belum ada tabel tarif.'}</p>;
  const bp = d.bpjs;
  const rows: [string, string, string, string][] = [
    ['BPJS Kesehatan', pct(bp.kesehatan.employer), pct(bp.kesehatan.employee), rpN(bp.kesehatan.wageCap)],
    ['JHT · Jaminan Hari Tua', pct(bp.jht.employer), pct(bp.jht.employee), 'tanpa batas'],
    ['JKK · Kecelakaan Kerja', `${pct(bp.jkk.SANGAT_RENDAH ?? 0)}–${pct(bp.jkk.SANGAT_TINGGI ?? 0)}`, '—', 'per tingkat risiko'],
    ['JKM · Kematian', pct(bp.jkm.employer), '—', 'tanpa batas'],
    ['JP · Jaminan Pensiun', pct(bp.jp.employer), pct(bp.jp.employee), rpN(bp.jp.wageCap)],
  ];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <section className={clsx(card, 'flex flex-col gap-3 p-5')} data-testid="tariff-bpjs">
        <div>
          <h2 className="text-sm font-semibold">BPJS · versi {t!.version}</h2>
          <p className="text-xs text-muted">Persen dari upah (gaji pokok + tunjangan tetap). Setiap siklus menyimpan versi yang dipakainya.</p>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
              <th className="pb-2">Program</th>
              <th className="pb-2 text-right">Perusahaan</th>
              <th className="pb-2 text-right">Karyawan</th>
              <th className="pb-2 text-right">Batas upah</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(([n, er, ee, cap]) => (
              <tr key={n}>
                <td className="py-2">{n}</td>
                <td className="py-2 text-right tabular-nums">{er}</td>
                <td className="py-2 text-right tabular-nums">{ee}</td>
                <td className="py-2 text-right text-muted tabular-nums">{cap}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-muted">
          PTKP setahun: diri sendiri {rpN(d.ptkp.self)}, kawin +{rpN(d.ptkp.married)}, per tanggungan +{rpN(d.ptkp.perDependant)} (maks {d.ptkp.maxDependants}).
        </p>
      </section>
      <section className={clsx(card, 'flex flex-col gap-3 p-5')}>
        <div>
          <h2 className="text-sm font-semibold">PPh 21 · TER bulanan (PP 58/2023)</h2>
          <p className="text-xs text-muted">Kategori dipilih otomatis dari PTKP: A (TK/0, TK/1, K/0), B (TK/2, TK/3, K/1, K/2), C (K/3). Desember atau bulan keluar dihitung setahun dengan Pasal 17.</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['A', 'B', 'C'] as const).map((k) => (
            <div key={k} className="rounded-card bg-background p-3">
              <p className="text-lg font-semibold">TER {k}</p>
              <p className="text-xs text-muted">{d.ter[k].length} baris · 0% s.d. {rpN(d.ter[k].find((b) => b.rate > 0) ? (d.ter[k][d.ter[k].findIndex((b) => b.rate > 0) - 1]?.upTo ?? 0) : 0)}</p>
            </div>
          ))}
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
              <th className="pb-2">Bruto bulanan (TER A)</th>
              <th className="pb-2 text-right">Tarif</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {d.ter.A.slice(0, 10).map((b, i) => (
              <tr key={i}>
                <td className="py-1.5 text-muted">
                  {i === 0 ? 's.d.' : `${rpN((d.ter.A[i - 1]!.upTo ?? 0) + 1)} –`} {b.upTo === null ? 'ke atas' : rpN(b.upTo)}
                </td>
                <td className="py-1.5 text-right font-semibold whitespace-nowrap tabular-nums">{pct(b.rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Rules({ canEdit }: { canEdit: boolean }) {
  const s = usePayrollSettings();
  const save = useSaveSettings();
  const [f, setF] = useState<PayrollSettings | null>(null);
  const v = f ?? s.data;
  if (!v) return <p className={clsx(card, 'p-6 text-sm text-muted')}>Memuat…</p>;
  const set = (p: Partial<PayrollSettings>) => setF({ ...v, ...p });
  const num = (k: keyof PayrollSettings, label: string, hint: string, suffix?: string) => (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      <span className="flex items-center gap-2">
        <Input className="w-28" inputMode="numeric" disabled={!canEdit} value={String(v[k])} onChange={(e) => set({ [k]: Number(e.target.value.replace(/\D/g, '') || 0) } as Partial<PayrollSettings>)} />
        {suffix ? <span className="text-xs text-muted">{suffix}</span> : null}
      </span>
      <span className="text-xs font-normal text-muted">{hint}</span>
    </label>
  );
  return (
    <section className={clsx(card, 'flex max-w-3xl flex-col gap-4 p-5')} data-testid="payroll-rules">
      <div className="grid gap-4 sm:grid-cols-2">
        {num('absentDivisor', 'Pembagi potongan alpa', 'Potongan per hari alpa = gaji pokok ÷ angka ini. 0 = alpa tidak dipotong.', 'hari')}
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Potongan telat per menit
          <Input className="w-36" inputMode="numeric" disabled={!canEdit} value={String(Math.round(Number(v.latePerMinute)))} onChange={(e) => set({ latePerMinute: `${Number(e.target.value.replace(/\D/g, '') || 0)}.00` })} />
          <span className="text-xs font-normal text-muted">Setelah toleransi telat di pengaturan HRD. 0 = tidak dipotong.</span>
        </label>
        {num('netFloorPct', 'Batas bawah gaji bersih', 'Cicilan kasbon tidak boleh membuat gaji bersih di bawah persen ini dari bruto; sisanya ditunda.', '%')}
        {num('varianceAlertPct', 'Tandai selisih di atas', 'Baris ditandai bila gaji bersih naik/turun lebih dari ini dibanding siklus lalu.', '%')}
        {num('payDay', 'Tanggal gajian bulanan', 'Untuk kalender & pengingat. Lewat akhir bulan = hari terakhir.')}
        <div className="flex flex-col gap-1.5 text-sm font-medium">
          Staf tanpa jadwal shift
          <Switch label="Tunjangan harian dihitung dari hari kerja kalender" checked={v.fullDaysWhenUnscheduled} disabled={!canEdit} onChange={(x) => set({ fullDaysWhenUnscheduled: x })} />
          <span className="text-xs font-normal text-muted">Untuk staf yang tidak absen (mis. kantor tanpa jadwal): uang makan dll. dihitung dari hari kerja di bulan itu. Mati = hanya hari hadir tercatat.</span>
        </div>
        <div className="flex flex-col gap-1.5 text-sm font-medium">
          Hari kerja seminggu
          <Segmented
            label="Hari kerja seminggu"
            value={String(v.workWeek) as '5' | '6'}
            onChange={(x) => canEdit && set({ workWeek: Number(x) as 5 | 6 })}
            options={[
              { key: '6', label: '6 hari' },
              { key: '5', label: '5 hari' },
            ]}
          />
          <span className="text-xs font-normal text-muted">Dipakai untuk upah lembur hari libur dan upah bulanan pekerja harian (×25 / ×21).</span>
        </div>
      </div>
      {save.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(save.error)}</p> : null}
      {save.isSuccess && !f ? <p className="rounded-card bg-success-soft px-3 py-2 text-sm text-success">Aturan tersimpan. Berlaku untuk siklus yang dihitung setelah ini.</p> : null}
      {canEdit ? (
        <div className="flex justify-end">
          <Button size="sm" disabled={!f || save.isPending} onClick={() => save.mutate(v, { onSuccess: () => setF(null) })} data-testid="rules-save">
            Simpan aturan
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function LoanRules({ canEdit }: { canEdit: boolean }) {
  const s = usePayrollSettings();
  const save = useSaveSettings();
  const [f, setF] = useState<PayrollSettings | null>(null);
  const v = f ?? s.data;
  if (!v) return <p className={clsx(card, 'p-6 text-sm text-muted')}>Memuat…</p>;
  const L = v.loans;
  const set = (p: Partial<PayrollSettings['loans']>) => setF({ ...v, loans: { ...L, ...p } });
  const n = (label: string, value: number, on: (x: number) => void, suffix: string, hint: string) => (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      <span className="flex items-center gap-2">
        <Input className="w-24" inputMode="numeric" disabled={!canEdit} value={String(value)} onChange={(e) => on(Number(e.target.value.replace(/[^\d.]/g, '') || 0))} />
        <span className="text-xs text-muted">{suffix}</span>
      </span>
      <span className="text-xs font-normal text-muted">{hint}</span>
    </label>
  );
  return (
    <section className={clsx(card, 'flex max-w-3xl flex-col gap-4 p-5')} data-testid="loan-rules">
      <div className="grid gap-4 sm:grid-cols-2">
        {n('Batas kasbon', L.kasbonPct, (x) => set({ kasbonPct: x }), '% gaji pokok', 'Dipotong sekali di gaji berikutnya.')}
        {n('Kasbon per tahun', L.kasbonPerYear, (x) => set({ kasbonPerYear: x }), 'kali', 'Jatah pengajuan kasbon dalam satu tahun kalender.')}
        {n('Tenor pinjaman maksimal', L.maxTenor, (x) => set({ maxTenor: x }), 'bulan', 'Tanpa bunga; cicilan = pokok ÷ tenor.')}
        {n('Tunda cicilan per tahun', L.deferPerYear, (x) => set({ deferPerYear: x }), 'kali', 'Diajukan karyawan, disetujui atasan lalu HR.')}
        {n('Lama tunda maksimal', L.deferMaxMonths, (x) => set({ deferMaxMonths: x }), 'bulan', 'Per pengajuan tunda.')}
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold">Plafon pinjaman menurut masa kerja</p>
        <table className="w-full max-w-md text-[13px]">
          <thead>
            <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
              <th className="pb-2">Masa kerja mulai</th>
              <th className="pb-2">Plafon (× gaji pokok)</th>
            </tr>
          </thead>
          <tbody>
            {L.loanTiers.map((t, i) => (
              <tr key={i}>
                <td className="py-1 pr-2">
                  <Input className="h-9 w-24" inputMode="numeric" disabled={!canEdit} value={String(t.minMonths)} onChange={(e) => set({ loanTiers: L.loanTiers.map((x, j) => (j === i ? { ...x, minMonths: Number(e.target.value.replace(/\D/g, '') || 0) } : x)) })} aria-label={`Masa kerja tingkat ${i + 1} (bulan)`} />
                </td>
                <td className="py-1">
                  <Input className="h-9 w-24" inputMode="decimal" disabled={!canEdit} value={String(t.multiple)} onChange={(e) => set({ loanTiers: L.loanTiers.map((x, j) => (j === i ? { ...x, multiple: Number(e.target.value.replace(/[^\d.]/g, '') || 0) } : x)) })} aria-label={`Plafon tingkat ${i + 1}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-muted">Masa kerja dalam bulan. Plafon 0 = belum boleh meminjam.</p>
      </div>
      {save.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(save.error)}</p> : null}
      {canEdit ? (
        <div className="flex justify-end">
          <Button size="sm" disabled={!f || save.isPending} onClick={() => save.mutate(v, { onSuccess: () => setF(null) })} data-testid="loan-rules-save">
            Simpan aturan pinjaman
          </Button>
        </div>
      ) : null}
    </section>
  );
}

