'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { JKK_RISKS, RELIGION_LABEL, RELIGIONS, type BpjsEnrolmentInput, type PayProfileRowDto, type Religion } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { SearchInput, Textarea } from '@/components/kit';
import { IconClose, IconPencil } from '@/components/icons';
import { avatarColor, initialsOf } from '@/features/hr/format';
import { Segmented } from '@/features/hr/ui';
import {
  useGrades,
  usePayProfiles,
  usePayrollAccess,
  useProfileHistory,
  useSaveProfile,
  useSetReligion,
  usePriorIncome,
  useAddPriorIncome,
  useDeletePriorIncome,
} from '../data';
import { card, errText, Masked, NoAccess, rp } from '../ui';

const BPJS_LABEL: [keyof Omit<BpjsEnrolmentInput, 'risk'>, string][] = [
  ['kesehatan', 'Kesehatan'],
  ['jht', 'JHT'],
  ['jkk', 'JKK'],
  ['jkm', 'JKM'],
  ['jp', 'JP'],
];
const FULL: BpjsEnrolmentInput = { kesehatan: true, jht: true, jkk: true, jkm: true, jp: true, risk: 'SANGAT_RENDAH' };
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/** HRD › Penggajian › Profil gaji: each employee's grade, pay and BPJS, with dated history (spec P3). */
export function PayProfilesView() {
  const access = usePayrollAccess();
  const rows = usePayProfiles();
  const grades = useGrades();
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'ALL' | 'EMPTY'>('ALL');
  const [sel, setSel] = useState<string | null>(null);
  const list = useMemo(() => rows.data ?? [], [rows.data]);
  const shown = list.filter((r) => (!q || `${r.name} ${r.code} ${r.positionName} ${r.branchCode}`.toLowerCase().includes(q.toLowerCase())) && (only === 'ALL' || !r.profile));
  const empty = list.filter((r) => !r.profile).length;
  const selected = list.find((r) => r.employeeId === sel) ?? null;
  const masked = list.some((r) => r.profile && r.profile.basic === null && r.profile.dailyWage === null);
  if (access.ready && !access.view) return <NoAccess />;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-xs text-muted">
          <Link href="/hrd/penggajian" className="hover:text-foreground">
            HRD › Penggajian
          </Link>{' '}
          › Profil gaji
        </p>
        <h1 className="text-[22px] leading-[30px] font-semibold">Profil gaji karyawan</h1>
      </div>
      {empty ? (
        <p role="status" className="rounded-card bg-warning-soft px-4 py-3 text-sm text-warning">
          {empty} karyawan aktif belum punya profil gaji — gajinya dihitung nol dan ditandai di siklus.
        </p>
      ) : null}
      <div className={clsx('grid gap-3', selected && 'xl:grid-cols-[1fr_400px]')}>
        <section className={clsx(card, 'flex min-w-0 flex-col gap-3 p-4')}>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput label="Cari karyawan" placeholder="Cari nama, kode, jabatan…" value={q} onChange={(e) => setQ(e.target.value)} className="w-64" />
            <Segmented
              label="Saring"
              value={only}
              onChange={setOnly}
              options={[
                { key: 'ALL', label: `Semua (${list.length})` },
                { key: 'EMPTY', label: `Belum ada profil (${empty})` },
              ]}
            />
          </div>
          {masked ? <Masked /> : null}
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-testid="profile-table">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
                  <th className="pb-2">Karyawan</th>
                  <th className="pb-2">Golongan</th>
                  <th className="pb-2 text-right">Gaji pokok / upah harian</th>
                  <th className="pb-2 pl-3">PPh 21</th>
                  <th className="pb-2">Berlaku</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((r) => (
                  <tr key={r.employeeId} onClick={() => setSel(r.employeeId === sel ? null : r.employeeId)} className={clsx('cursor-pointer', sel === r.employeeId ? 'bg-hr-soft' : 'hover:bg-surface-2/60')} data-testid="profile-row">
                    <td className="py-2.5">
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(r.name) }}>
                          {initialsOf(r.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{r.name}</span>
                          <span className="block truncate text-xs text-muted">
                            {r.positionName} · {r.branchCode} · {r.employmentType}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="py-2.5">{r.profile ? `Gol. ${r.profile.gradeCode}` : <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger">belum ada</span>}</td>
                    <td className="py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">{r.profile ? (r.profile.frequency === 'WEEKLY' ? `${rp(r.profile.dailyWage)} /hari` : rp(r.profile.basic)) : '—'}</td>
                    <td className="py-2.5 pl-3 text-muted">{r.profile ? (r.profile.taxMethod === 'GROSS' ? 'gross' : 'gross-up') : '—'}</td>
                    <td className="py-2.5 text-xs text-muted">{r.profile?.effectiveFrom ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!shown.length ? <p className="py-6 text-center text-sm text-muted">{rows.isLoading ? 'Memuat…' : 'Tidak ada karyawan yang cocok.'}</p> : null}
          </div>
        </section>
        {selected ? <ProfilePanel key={selected.employeeId} row={selected} grades={grades.data ?? []} canEdit={access.settings} onClose={() => setSel(null)} /> : null}
      </div>
    </div>
  );
}

function ProfilePanel({ row, grades, canEdit, onClose }: { row: PayProfileRowDto; grades: { id: string; code: string; name: string; frequency: 'MONTHLY' | 'WEEKLY'; taxMethod: 'GROSS' | 'GROSS_UP' }[]; canEdit: boolean; onClose: () => void }) {
  const history = useProfileHistory(row.employeeId);
  const save = useSaveProfile();
  const p = row.profile;
  const [editing, setEditing] = useState(!p && canEdit);
  const [gradeId, setGradeId] = useState(p?.gradeId ?? grades.find((g) => g.frequency === (row.employmentType === 'HARIAN' ? 'WEEKLY' : 'MONTHLY'))?.id ?? '');
  const grade = grades.find((g) => g.id === gradeId);
  const [amount, setAmount] = useState(String(Math.round(Number((p?.frequency === 'WEEKLY' ? p?.dailyWage : p?.basic) ?? 0)) || ''));
  const [from, setFrom] = useState(today());
  const [taxMethod, setTaxMethod] = useState<'GROSS' | 'GROSS_UP'>(p?.taxMethod ?? 'GROSS');
  const [bpjs, setBpjs] = useState<BpjsEnrolmentInput>(p?.bpjs ?? FULL);
  const [reason, setReason] = useState(p ? '' : 'Profil awal');
  const weekly = grade?.frequency === 'WEEKLY';
  const valid = !!grade && Number(amount) > 0 && reason.trim().length >= 3;
  const submit = () =>
    save.mutate(
      { employeeId: row.employeeId, effectiveFrom: from, gradeId, frequency: grade!.frequency, taxMethod, basic: weekly ? null : `${amount}.00`, dailyWage: weekly ? `${amount}.00` : null, overrides: p?.overrides ?? {}, bpjs, reason: reason.trim() },
      { onSuccess: () => (setEditing(false), setReason('')) },
    );
  return (
    <aside className={clsx(card, 'flex h-fit flex-col gap-4 p-5 xl:sticky xl:top-4')} aria-label={`Profil gaji ${row.name}`} data-testid="profile-panel">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-[#0F141B]" style={{ background: avatarColor(row.name) }}>
          {initialsOf(row.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{row.name}</p>
          <p className="text-xs text-muted">
            {row.positionName} · {row.departmentName} · {row.branchCode}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Tutup" className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-2">
          <IconClose size={15} />
        </button>
      </div>

      {editing ? (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Golongan
            <select className="h-11 rounded-field border border-border bg-surface px-3 text-sm" value={gradeId} onChange={(e) => (setGradeId(e.target.value), setTaxMethod(grades.find((g) => g.id === e.target.value)?.taxMethod ?? 'GROSS'))} data-testid="profile-grade">
              <option value="">Pilih golongan…</option>
              {grades.map((g) => (
                <option key={g.id} value={g.id}>
                  Gol. {g.code} · {g.name} ({g.frequency === 'MONTHLY' ? 'bulanan' : 'mingguan'})
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {weekly ? 'Upah harian (Rp)' : 'Gaji pokok (Rp)'}
              <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} data-testid="profile-amount" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Berlaku sejak
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
          </div>
          <Segmented
            label="Metode PPh 21"
            value={taxMethod}
            onChange={setTaxMethod}
            options={[
              { key: 'GROSS', label: 'Gross (dipotong dari gaji)' },
              { key: 'GROSS_UP', label: 'Gross-up (ditanggung)' },
            ]}
          />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Kepesertaan BPJS</legend>
            <div className="flex flex-wrap gap-1.5">
              {BPJS_LABEL.map(([k, l]) => (
                <button key={k} type="button" aria-pressed={bpjs[k]} onClick={() => setBpjs({ ...bpjs, [k]: !bpjs[k] })} className={clsx('h-8 rounded-full px-3 text-xs font-semibold', bpjs[k] ? 'bg-primary text-primary-foreground' : 'bg-background text-muted')}>
                  {l}
                </button>
              ))}
            </div>
            <select aria-label="Tingkat risiko JKK" className="h-9 w-fit rounded-field border border-border bg-surface px-2 text-[13px]" value={bpjs.risk} onChange={(e) => setBpjs({ ...bpjs, risk: e.target.value as BpjsEnrolmentInput['risk'] })}>
              {JKK_RISKS.map((r) => (
                <option key={r} value={r}>
                  Risiko JKK: {r.replace('_', ' ').toLowerCase()}
                </option>
              ))}
            </select>
          </fieldset>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Alasan perubahan
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. kenaikan tahunan, promosi" data-testid="profile-reason" />
          </label>
          {save.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(save.error)}</p> : null}
          <div className="flex justify-end gap-2">
            {p ? (
              <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>
                Batal
              </Button>
            ) : null}
            <Button size="sm" disabled={!valid || save.isPending} onClick={submit} data-testid="profile-save">
              Simpan profil
            </Button>
          </div>
        </div>
      ) : p ? (
        <>
          <div className="rounded-card bg-primary p-4 text-primary-foreground">
            <p className="text-xs opacity-60">{p.frequency === 'WEEKLY' ? 'Upah harian' : 'Gaji pokok'}</p>
            <p className="text-[26px] leading-8 font-semibold tabular-nums">{rp(p.frequency === 'WEEKLY' ? p.dailyWage : p.basic)}</p>
            <p className="text-xs opacity-60">
              Gol. {p.gradeCode} · {p.frequency === 'WEEKLY' ? 'mingguan' : 'bulanan'} · PPh 21 {p.taxMethod === 'GROSS' ? 'gross' : 'gross-up'}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BPJS_LABEL.map(([k, l]) => (
              <span key={k} className={clsx('rounded-full px-2.5 py-0.5 text-xs font-semibold', p.bpjs[k] ? 'bg-success-soft text-success' : 'bg-surface-2 text-muted line-through')}>
                {l}
              </span>
            ))}
          </div>
          {canEdit ? (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)} data-testid="profile-edit">
              <IconPencil size={14} /> Ubah gaji
            </Button>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-muted">Belum ada profil gaji.</p>
      )}

      <ReligionField row={row} canEdit={canEdit} />
      <PriorIncome employeeId={row.employeeId} />
      <div>
        <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Riwayat</p>
        <ol className="flex flex-col gap-3 border-l-2 border-border pl-4">
          {(history.data ?? []).map((h) => (
            <li key={h.id} className="relative text-[13px]">
              <span className="absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full bg-hr" />
              <p className="font-medium">
                {h.effectiveFrom} · Gol. {h.gradeCode}
              </p>
              <p className="text-xs text-muted">
                {h.frequency === 'WEEKLY' ? `${rp(h.dailyWage)} /hari` : rp(h.basic)} · {h.reason}
              </p>
            </li>
          ))}
          {!history.data?.length ? <li className="text-xs text-muted">{history.isLoading ? 'Memuat…' : 'Belum ada.'}</li> : null}
        </ol>
      </div>
    </aside>
  );
}

/** Religion for THR per holiday (v0.12.3, T1) — kept on the HR employee. */
function ReligionField({ row, canEdit }: { row: PayProfileRowDto; canEdit: boolean }) {
  const set = useSetReligion();
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      Agama (untuk THR)
      <select className="h-10 rounded-field border border-border bg-surface px-3 text-sm" disabled={!canEdit || set.isPending} value={row.religion ?? ''} onChange={(e) => set.mutate({ employeeId: row.employeeId, religion: (e.target.value || null) as Religion | null })} data-testid="profile-religion">
        <option value="">Belum diisi</option>
        {RELIGIONS.map((r) => (
          <option key={r} value={r}>
            {RELIGION_LABEL[r]}
          </option>
        ))}
      </select>
      {set.error ? <span className="text-xs text-danger">{set.error instanceof Error ? set.error.message : 'Gagal menyimpan.'}</span> : null}
    </label>
  );
}

/** Profil gaji › Pajak (v0.12.4 R6): income from an earlier employer this year, from their 1721-A1. */
function PriorIncome({ employeeId }: { employeeId: string }) {
  const access = usePayrollAccess();
  const year = Number(today().slice(0, 4));
  const list = usePriorIncome(employeeId, year);
  const add = useAddPriorIncome();
  const del = useDeletePriorIncome();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    employer: '',
    fromMonth: '1',
    toMonth: '6',
    neto: '',
    withheld: '',
  });
  const can = access.prepare && access.amounts;
  const rows = list.data ?? [];
  return (
    <div className="flex flex-col gap-2" data-testid="prior-income">
      <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">
        Pajak · pemberi kerja sebelumnya {year}
      </p>
      {rows.length ? (
        <ul className="flex flex-col gap-1.5 text-[13px]">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              <span className="flex-1">
                {r.employer} · bln {r.fromMonth}–{r.toMonth}
                <span className="block text-xs text-muted">
                  Neto {rp(r.neto)} · PPh 21 {rp(r.withheld)}
                </span>
              </span>
              {can ? (
                <button
                  type="button"
                  className="text-xs text-danger hover:underline"
                  onClick={() => del.mutate(r.id)}
                >
                  Hapus
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">
          Tidak ada. Isi bila karyawan pindah dari perusahaan lain tahun ini (dari 1721-A1 lamanya)
          — dipakai di hitungan pajak Desember.
        </p>
      )}
      {can && !open ? (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() => setOpen(true)}
          data-testid="prior-add"
        >
          Tambah
        </Button>
      ) : null}
      {open ? (
        <div className="grid grid-cols-2 gap-2 rounded-card bg-surface-2 p-3">
          <label className="col-span-2 flex flex-col gap-1 text-xs text-muted">
            Nama pemberi kerja
            <input
              className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
              value={f.employer}
              onChange={(e) => setF({ ...f, employer: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Dari bulan
            <input
              type="number"
              min={1}
              max={12}
              className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
              value={f.fromMonth}
              onChange={(e) => setF({ ...f, fromMonth: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Sampai bulan
            <input
              type="number"
              min={1}
              max={12}
              className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
              value={f.toMonth}
              onChange={(e) => setF({ ...f, toMonth: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Penghasilan neto (Rp)
            <input
              inputMode="numeric"
              className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
              value={f.neto}
              onChange={(e) => setF({ ...f, neto: e.target.value.replace(/\D/g, '') })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            PPh 21 dipotong (Rp)
            <input
              inputMode="numeric"
              className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm text-foreground"
              value={f.withheld}
              onChange={(e) => setF({ ...f, withheld: e.target.value.replace(/\D/g, '') })}
            />
          </label>
          {add.error ? (
            <p role="alert" className="col-span-2 text-xs text-danger">
              {add.error instanceof Error ? add.error.message : 'Gagal menyimpan.'}
            </p>
          ) : null}
          <div className="col-span-2 flex gap-2">
            <Button
              size="sm"
              disabled={add.isPending || f.employer.trim().length < 2 || !f.neto || !f.withheld}
              onClick={() =>
                add.mutate(
                  {
                    employeeId,
                    year,
                    employer: f.employer.trim(),
                    npwp: null,
                    fromMonth: Number(f.fromMonth),
                    toMonth: Number(f.toMonth),
                    neto: `${f.neto}.00`,
                    withheld: `${f.withheld}.00`,
                    slipNo: null,
                  },
                  {
                    onSuccess: () => (
                      setOpen(false),
                      setF({ employer: '', fromMonth: '1', toMonth: '6', neto: '', withheld: '' })
                    ),
                  },
                )
              }
            >
              Simpan
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Batal
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
