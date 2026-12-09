'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { addDays, employeeDraftSchema, PTKP_CODES, RELIGIONS, RELIGION_LABEL, type EmploymentType } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput } from '@/components/date-picker';
import { useHydrated } from '@/features/auth/use-me';
import type { EmployeeCreateInput } from '@vantor/contracts';
import { useCreateEmployee, useEmployees, useFindByNik, useHrLookups } from '../../data';
import { avatarColor, fmtDate, initialsOf } from '../../format';
import { PreviewBanner, Ring, Stepper, Switch, type Step } from '../../ui';
import { IconCheck, IconChevronRight, IconLock } from '@/components/icons';

const KEY = 'vantor.hr.employee-draft';
type Draft = {
  name: string;
  gender: 'L' | 'P' | '';
  birthDate: string;
  phone: string;
  email: string;
  nik: string;
  address: string;
  departmentId: string;
  positionId: string;
  branchId: string;
  supervisorId: string;
  joinDate: string;
  employmentType: EmploymentType;
  contractEnd: string;
  school: string;
  methods: ('HP' | 'MESIN')[];
  machinePin: string;
  custom: Record<string, string>;
  docs: Record<string, string>;
  ptkp: string;
  religion: string;
  npwp: string;
  bpjsKes: string;
  bpjsTk: string;
  bank: string;
  account: string;
  accountName: string;
  emergencyName: string;
  emergencyRelation: string;
  emergencyPhone: string;
  invite: boolean;
  savedAt: string | null;
};
const EMPTY: Draft = { name: '', gender: '', birthDate: '', phone: '', email: '', nik: '', address: '', departmentId: '', positionId: '', branchId: '', supervisorId: '', joinDate: '', employmentType: 'PKWT', contractEnd: '', school: '', methods: ['HP'], machinePin: '', custom: {}, docs: {}, ptkp: 'TK/0', religion: '', npwp: '', bpjsKes: '', bpjsTk: '', bank: '', account: '', accountName: '', emergencyName: '', emergencyRelation: '', emergencyPhone: '', invite: true, savedAt: null };

const STEPS = [
  { title: 'Data diri', hint: 'identitas, kontak, alamat' },
  { title: 'Pekerjaan', hint: 'penempatan & status' },
  { title: 'Kontrak & dokumen', hint: 'KTP, ijazah, kontrak' },
  { title: 'Keluarga & pajak', hint: 'PTKP, NPWP, BPJS' },
  { title: 'Rekening', hint: 'untuk penggajian' },
  { title: 'Kontak darurat', hint: 'boleh diisi nanti' },
  { title: 'Akun & akses', hint: 'undang lewat WhatsApp' },
];

export function KaryawanBaruView() {
  const hydrated = useHydrated();
  // The draft lives in this browser; the form mounts after hydration so it can read it directly.
  return hydrated ? <Wizard /> : <p className="text-sm text-muted">Memuat formulir…</p>;
}

function readDraft(): Draft {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Draft>) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

function Wizard() {
  const router = useRouter();
  const lookups = useHrLookups();
  const employees = useEmployees();
  const create = useCreateEmployee();
  const [d, setD] = useState<Draft>(readDraft);
  const [step, setStep] = useState(() => (readDraft().name ? 1 : 0));
  const [tried, setTried] = useState<Set<number>>(new Set());
  const [rehire, setRehire] = useState<'ask' | 'used' | 'no'>('ask');
  const dup = useFindByNik(d.nik);
  const L = lookups.data;
  const today = L?.today ?? '';

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) =>
    setD((prev) => {
      const next = { ...prev, [k]: v, savedAt: new Date().toTimeString().slice(0, 5).replace(':', '.') };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* storage blocked: the draft only lives in memory */
      }
      return next;
    });

  const positions = (L?.positions ?? []).filter((p) => !d.departmentId || p.departmentId === d.departmentId);
  const position = L?.positions.find((p) => p.id === d.positionId);
  const branch = L?.branches.find((b) => b.id === d.branchId);
  const suggestedLead = useMemo(() => {
    const emps = employees.data ?? [];
    if (d.departmentId === 'dp-toko' && d.branchId) return emps.find((e) => e.branchId === d.branchId && e.positionName === 'Kepala Toko');
    const head = L?.departments.find((x) => x.id === d.departmentId)?.headEmployeeId;
    return emps.find((e) => e.id === head);
  }, [employees.data, d.departmentId, d.branchId, L]);
  const supervisorId = d.supervisorId || suggestedLead?.id || '';
  const nextCode = `EMP-${String((employees.data?.length ?? 128) + 15).padStart(4, '0')}`;
  const contractEnd = d.contractEnd || (d.joinDate ? addDays(d.joinDate, 364) : '');
  const customFields = (L?.customFields ?? []).filter((f) => !f.archived && f.type !== 'DOC' && f.section === 'PEKERJAAN' && (!f.positionIds.length || f.positionIds.includes(d.positionId)));
  const docFields = (L?.customFields ?? []).filter((f) => !f.archived && f.type === 'DOC' && (!f.positionIds.length || f.positionIds.includes(d.positionId)));

  // Validation per step (only shown after "Lanjut" was pressed on that step).
  const errors = (i: number): Record<string, string> => {
    const e: Record<string, string> = {};
    if (i === 0) {
      if (d.name.trim().length < 2) e.name = 'Isi nama lengkap';
      if (!d.gender) e.gender = 'Pilih jenis kelamin';
      if (!d.birthDate) e.birthDate = 'Isi tanggal lahir';
      if (!/^[0-9+\-\s]{8,20}$/.test(d.phone)) e.phone = 'Nomor HP tidak valid';
      if (!/^\d{16}$/.test(d.nik)) e.nik = 'NIK KTP harus 16 angka';
      else if (dup.data?.active) e.nik = `NIK ini sudah dipakai ${dup.data.name} (aktif)`;
    }
    if (i === 1) {
      if (!d.departmentId) e.departmentId = 'Pilih departemen';
      if (!d.positionId) e.positionId = 'Pilih jabatan';
      if (!d.branchId) e.branchId = 'Pilih cabang';
      if (!d.joinDate) e.joinDate = 'Isi tanggal masuk';
      if (!d.methods.length) e.methods = 'Pilih minimal satu cara absen';
      if (d.methods.includes('MESIN') && !/^\d{1,8}$/.test(d.machinePin)) e.machinePin = 'Isi ID di mesin (angka)';
      for (const f of customFields) if (f.required && !d.custom[f.key]) e[`custom.${f.key}`] = `Isi ${f.label.toLowerCase()}`;
    }
    return e;
  };
  const errs = tried.has(step) ? errors(step) : {};
  const go = (to: number) => {
    if (to > step && Object.keys(errors(step)).length) {
      setTried((t) => new Set(t).add(step));
      return;
    }
    setStep(to);
  };

  const checks: { label: string; ok: boolean }[] = [
    { label: 'Identitas & KTP', ok: !Object.keys(errors(0)).length },
    { label: 'Penempatan', ok: !Object.keys(errors(1)).length },
    { label: 'Foto KTP & kontrak', ok: !!d.docs.ktp },
    { label: 'NPWP & PTKP', ok: !!d.npwp },
    { label: 'Rekening bank', ok: !!d.bank && d.account.length >= 6 },
    { label: 'Kontak darurat', ok: !!d.emergencyName && !!d.emergencyPhone },
  ];
  const pct = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100);
  const steps: Step[] = STEPS.map((s, i) => ({ ...s, state: i === step ? 'now' : i < 2 ? (Object.keys(errors(i)).length ? 'todo' : 'done') : i === 2 ? (d.docs.ktp ? 'done' : 'todo') : i === 3 ? (d.npwp ? 'done' : 'todo') : i === 4 ? (d.account ? 'done' : 'todo') : i === 5 ? (d.emergencyName ? 'done' : 'todo') : 'todo' }));

  const save = () => {
    for (const i of [0, 1]) if (Object.keys(errors(i)).length) return (setTried((t) => new Set(t).add(i)), setStep(i));
    const draft = {
      name: d.name,
      gender: d.gender as 'L' | 'P',
      birthDate: d.birthDate,
      phone: d.phone,
      email: d.email,
      nik: d.nik,
      branchId: d.branchId,
      departmentId: d.departmentId,
      positionId: d.positionId,
      supervisorId: supervisorId || null,
      joinDate: d.joinDate,
      employmentType: d.employmentType,
      religion: (d.religion || null) as EmployeeCreateInput['religion'],
      contractEnd: d.employmentType === 'PKWT' ? contractEnd : null,
      methods: d.methods,
      machinePin: d.methods.includes('MESIN') ? d.machinePin : null,
    };
    const parsed = employeeDraftSchema.safeParse(draft);
    if (!parsed.success) return;
    create.mutate(
      { ...draft, custom: d.custom, address: d.address, npwp: d.npwp, ptkp: d.ptkp as EmployeeCreateInput['ptkp'], bankName: d.bank, bankAccount: d.account.replace(/\D/g, '') },
      {
        onSuccess: (row) => {
          try {
            localStorage.removeItem(KEY);
          } catch {
            /* nothing to clear */
          }
          router.push(`/hrd/karyawan?buka=${row.id}`);
        },
      },
    );
  };

  const EMP: { key: EmploymentType; name: string; sub: string }[] = [
    { key: 'PKWTT', name: 'Tetap', sub: 'PKWTT' },
    { key: 'PKWT', name: 'Kontrak', sub: 'PKWT' },
    { key: 'HARIAN', name: 'Harian / lepas', sub: 'dibayar per hari' },
    { key: 'MAGANG', name: 'Magang', sub: 'sekolah / kampus' },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <Link href="/hrd/karyawan" aria-label="Kembali ke daftar karyawan" className="flex h-9 w-9 items-center justify-center rounded-full bg-surface">
          <IconChevronRight size={16} className="rotate-180" />
        </Link>
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Karyawan › Tambah</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Karyawan baru</h1>
        </div>
        {d.savedAt ? (
          <span className="flex items-center gap-1.5 text-xs text-success" data-testid="draft-saved">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-success" />
            Draf tersimpan otomatis · {d.savedAt}
          </span>
        ) : null}
        <PreviewBanner />
      </div>

      <div className="grid gap-3 lg:grid-cols-[214px_1fr] 2xl:grid-cols-[214px_1fr_300px]">
        <nav aria-label="Langkah" className="rounded-tile bg-surface px-3 py-3.5">
          <Stepper steps={steps} onSelect={go} />
        </nav>

        <section aria-label={STEPS[step]!.title} className="flex min-h-[560px] flex-col overflow-hidden rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]">
          <div className="px-[22px] pt-4">
            <p className="text-xs text-muted">
              Langkah {step + 1} dari {STEPS.length}
            </p>
            <h2 className="text-lg font-semibold">{STEPS[step]!.title === 'Pekerjaan' ? 'Pekerjaan & penempatan' : STEPS[step]!.title}</h2>
          </div>
          <div className="flex flex-1 flex-col gap-4 px-[22px] py-3.5">
            {step === 0 ? (
              <>
                <Grid>
                  <F label="Nama lengkap (sesuai KTP)" id="name" error={errs.name} wide>
                    <Input id="name" value={d.name} onChange={(e) => set('name', e.target.value)} aria-invalid={!!errs.name} placeholder="mis. Andini Putri" />
                  </F>
                  <F label="Jenis kelamin" id="gender" error={errs.gender}>
                    <Choice
                      value={d.gender}
                      onChange={(v) => set('gender', v as 'L' | 'P')}
                      options={[
                        ['L', 'Laki-laki'],
                        ['P', 'Perempuan'],
                      ]}
                      label="Jenis kelamin"
                    />
                  </F>
                  <F label="Tanggal lahir" id="birthDate" error={errs.birthDate}>
                    <DateInput id="birthDate" value={d.birthDate} onChange={(v) => set('birthDate', v)} max={today} invalid={!!errs.birthDate} />
                  </F>
                  <F label="No. HP (WhatsApp)" id="phone" error={errs.phone}>
                    <Input id="phone" inputMode="tel" value={d.phone} onChange={(e) => set('phone', e.target.value)} aria-invalid={!!errs.phone} placeholder="0812…" />
                  </F>
                  <F label="Email (boleh kosong)" id="email">
                    <Input id="email" type="email" value={d.email} onChange={(e) => set('email', e.target.value)} />
                  </F>
                  <F label="NIK KTP" id="nik" error={errs.nik} hint="16 angka — dicocokkan dengan data karyawan lama">
                    <Input id="nik" inputMode="numeric" maxLength={16} value={d.nik} onChange={(e) => (set('nik', e.target.value.replace(/\D/g, '')), setRehire('ask'))} aria-invalid={!!errs.nik} className="font-mono" />
                  </F>
                  <F label="Alamat domisili" id="address" wide>
                    <Input id="address" value={d.address} onChange={(e) => set('address', e.target.value)} placeholder="Jalan, RT/RW, kelurahan, kota" />
                  </F>
                </Grid>
              </>
            ) : step === 1 ? (
              <>
                <Grid>
                  <F label="Departemen" id="dept" error={errs.departmentId}>
                    <Dropdown id="dept" value={d.departmentId} onChange={(v) => (set('departmentId', v), set('positionId', ''), set('supervisorId', ''))} invalid={!!errs.departmentId} options={(L?.departments ?? []).map((x) => ({ value: x.id, label: x.name }))} />
                  </F>
                  <F label="Jabatan" id="pos" error={errs.positionId} hint={position ? `level ikut jabatan: ${position.level}` : undefined}>
                    <Dropdown id="pos" value={d.positionId} onChange={(v) => set('positionId', v)} invalid={!!errs.positionId} placeholder={d.departmentId ? 'Pilih…' : 'Pilih departemen dulu'} disabled={!d.departmentId} options={positions.map((p) => ({ value: p.id, label: p.name, description: `level ${p.level}` }))} />
                  </F>
                  <F label="Cabang" id="branch" error={errs.branchId}>
                    <Dropdown id="branch" value={d.branchId} onChange={(v) => (set('branchId', v), set('supervisorId', ''))} invalid={!!errs.branchId} options={(L?.branches ?? []).map((b) => ({ value: b.id, label: `${b.code} · ${b.name}` }))} />
                  </F>
                  <F label="Atasan langsung" id="lead" hint={suggestedLead && !d.supervisorId ? 'otomatis dari unit — bisa diganti' : undefined}>
                    <Dropdown id="lead" value={supervisorId} onChange={(v) => set('supervisorId', v)} searchable options={(employees.data ?? []).filter((e) => /Kepala|Manajer|Direktur/.test(e.positionName)).map((e) => ({ value: e.id, label: e.name, description: `${e.positionName} · ${e.branchCode}` }))} />
                  </F>
                  <F label="Tanggal masuk" id="join" error={errs.joinDate}>
                    <DateInput id="join" value={d.joinDate} onChange={(v) => set('joinDate', v)} invalid={!!errs.joinDate} />
                  </F>
                  <F label="NIK karyawan" id="code" hint="dibuat otomatis">
                    <Input id="code" value={nextCode} readOnly className="bg-background font-mono" />
                  </F>
                </Grid>
                <div>
                  <p className="mb-2 text-[13px] font-semibold">Status kepegawaian</p>
                  <div role="radiogroup" aria-label="Status kepegawaian" className="grid gap-1.5 sm:grid-cols-4">
                    {EMP.map((o) => (
                      <button key={o.key} type="button" role="radio" aria-checked={d.employmentType === o.key} onClick={() => set('employmentType', o.key)} className={clsx('h-[50px] rounded-card px-3 text-left', d.employmentType === o.key ? 'bg-primary text-primary-foreground' : 'border border-border bg-surface')}>
                        <span className="block text-[13px] font-semibold">{o.name}</span>
                        <span className={clsx('block text-[11px]', d.employmentType === o.key ? 'text-white/70' : 'text-muted')}>{o.sub}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-2.5 grid gap-x-3 gap-y-2.5 rounded-card bg-background p-3 sm:grid-cols-3" data-testid="employment-fields">
                    {d.employmentType === 'PKWT' ? (
                      <>
                        <ReadOnly label="Kontrak ke-" value="1" />
                        <ReadOnly label="Mulai" value={fmtDate(d.joinDate || null)} />
                        <div>
                          <p className="mb-1 text-xs text-muted">Selesai</p>
                          <DateInput label="Kontrak selesai" value={contractEnd} onChange={(v) => set('contractEnd', v)} min={d.joinDate || undefined} />
                        </div>
                        <Note>Total PKWT paling lama 5 tahun. HR diingatkan 30 hari sebelum habis.</Note>
                      </>
                    ) : d.employmentType === 'PKWTT' ? (
                      <>
                        <ReadOnly label="Masa percobaan" value="3 bulan" />
                        <ReadOnly label="Percobaan selesai" value={d.joinDate ? fmtDate(addDays(d.joinDate, 89)) : '—'} />
                        <ReadOnly label="Ingatkan HR" value="14 hari sebelum" />
                        <Note>Masa percobaan paling lama 3 bulan dan hanya untuk karyawan tetap.</Note>
                      </>
                    ) : d.employmentType === 'HARIAN' ? (
                      <>
                        <ReadOnly label="Hari kerja / bulan" value="di bawah 21" />
                        <div>
                          <p className="mb-1 text-xs text-muted">Berlaku s.d.</p>
                          <DateInput label="Berlaku sampai" value={contractEnd} onChange={(v) => set('contractEnd', v)} />
                        </div>
                        <ReadOnly label="Upah" value="diatur di HRD-2" />
                        <Note>Kalau bekerja 21 hari atau lebih selama 3 bulan berturut-turut, statusnya berubah jadi PKWT.</Note>
                      </>
                    ) : (
                      <>
                        <div className="sm:col-span-2">
                          <p className="mb-1 text-xs text-muted">Asal sekolah / kampus</p>
                          <Input aria-label="Asal sekolah atau kampus" value={d.school} onChange={(e) => set('school', e.target.value)} placeholder="mis. SMK Negeri 2 Bekasi" className="h-9" />
                        </div>
                        <div>
                          <p className="mb-1 text-xs text-muted">Selesai</p>
                          <DateInput label="Magang selesai" value={contractEnd} onChange={(v) => set('contractEnd', v)} />
                        </div>
                        <Note>Perjanjian magang wajib ada — unggah di langkah Kontrak & dokumen.</Note>
                      </>
                    )}
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="flex flex-col gap-2 rounded-card border border-surface-2 p-3 text-[13px]">
                    <p className="font-semibold">Absen & jadwal</p>
                    <div className="flex items-center justify-between">
                      <span className="text-muted">Cara absen</span>
                      <span className="flex gap-1" role="group" aria-label="Cara absen">
                        {(['HP', 'MESIN'] as const).map((m) => (
                          <button key={m} type="button" aria-pressed={d.methods.includes(m)} onClick={() => set('methods', d.methods.includes(m) ? d.methods.filter((x) => x !== m) : [...d.methods, m])} className={clsx('rounded-full px-2.5 py-1 text-[11px] font-semibold', d.methods.includes(m) ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted')}>
                            {d.methods.includes(m) ? <IconCheck size={13} /> : null}
                            {m === 'HP' ? 'HP' : 'Mesin'}
                          </button>
                        ))}
                      </span>
                    </div>
                    {errs.methods ? <p className="text-xs text-danger">{errs.methods}</p> : null}
                    {d.methods.includes('MESIN') ? (
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-muted">ID di mesin</span>
                        <Input aria-label="ID di mesin" inputMode="numeric" value={d.machinePin} onChange={(e) => set('machinePin', e.target.value.replace(/\D/g, ''))} aria-invalid={!!errs.machinePin} className="h-8 w-24 font-mono" />
                      </label>
                    ) : null}
                    {errs.machinePin ? <p className="text-xs text-danger">{errs.machinePin}</p> : null}
                    <div className="flex justify-between">
                      <span className="text-muted">Lokasi absen HP</span>
                      <b className="font-medium">{branch ? `${branch.name} · ${branch.radiusM} m` : '—'}</b>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 rounded-card border border-surface-2 p-3 text-[13px]">
                    <p className="flex items-center gap-1.5 font-semibold">
                      Kolom perusahaan <span className="rounded-full bg-surface-2 px-2 text-[10.5px] font-normal text-muted">kolom tambahan</span>
                    </p>
                    {customFields.length === 0 ? <p className="text-xs text-muted">Tidak ada kolom tambahan untuk jabatan ini.</p> : null}
                    {customFields.map((f) => (
                      <label key={f.key} className="flex items-center justify-between gap-2">
                        <span className="text-muted">
                          {f.label}
                          {f.required ? <span className="text-danger"> *</span> : null}
                        </span>
                        {f.type === 'BOOL' ? (
                          <Switch size="sm" label={f.label} checked={d.custom[f.key] === 'Ya'} onChange={(v) => set('custom', { ...d.custom, [f.key]: v ? 'Ya' : 'Tidak' })} />
                        ) : f.type === 'CHOICE' ? (
                          <Dropdown label={f.label} value={d.custom[f.key] ?? ''} onChange={(v) => set('custom', { ...d.custom, [f.key]: v })} options={f.options.map((o) => ({ value: o, label: o }))} className="w-32" invalid={!!errs[`custom.${f.key}`]} />
                        ) : (
                          <Input aria-label={f.label} value={d.custom[f.key] ?? ''} onChange={(e) => set('custom', { ...d.custom, [f.key]: e.target.value })} className="h-8 w-40" aria-invalid={!!errs[`custom.${f.key}`]} />
                        )}
                      </label>
                    ))}
                    {Object.entries(errs)
                      .filter(([k]) => k.startsWith('custom.'))
                      .map(([k, v]) => (
                        <p key={k} className="text-xs text-danger">
                          {v}
                        </p>
                      ))}
                  </div>
                </div>
              </>
            ) : step === 2 ? (
              <div className="flex flex-col gap-2">
                {[{ key: 'ktp', label: 'Foto KTP', must: true }, { key: 'kk', label: 'Kartu Keluarga', must: false }, { key: 'ijazah', label: 'Ijazah terakhir', must: false }, { key: 'kontrak', label: d.employmentType === 'MAGANG' ? 'Perjanjian magang' : 'Kontrak kerja (ditandatangani)', must: d.employmentType !== 'PKWTT' }, ...docFields.map((f) => ({ key: f.key, label: f.label, must: f.required }))].map((doc) => (
                  <label key={doc.key} className="flex cursor-pointer items-center gap-3 rounded-card bg-background px-3.5 py-2.5 text-[13px]">
                    <span aria-hidden className="flex h-9 w-8 items-center justify-center rounded-md bg-surface text-[9px] font-bold text-muted">
                      {d.docs[doc.key] ? <IconCheck size={14} /> : 'FILE'}
                    </span>
                    <span className="flex-1">
                      <span className="block font-semibold">
                        {doc.label}
                        {doc.must ? <span className="text-danger"> *</span> : null}
                      </span>
                      <span className="block text-xs text-muted">{d.docs[doc.key] ?? 'foto atau PDF, maks 5 MB'}</span>
                    </span>
                    <span className="rounded-full bg-surface px-3 py-1 text-xs font-semibold">{d.docs[doc.key] ? 'Ganti' : 'Pilih file'}</span>
                    <input type="file" accept="image/*,application/pdf" className="sr-only" aria-label={doc.label} onChange={(e) => e.target.files?.[0] && set('docs', { ...d.docs, [doc.key]: e.target.files[0].name })} />
                  </label>
                ))}
                <p className="text-xs text-muted">Di pratinjau ini hanya nama file yang dicatat — file tidak diunggah ke mana pun.</p>
              </div>
            ) : step === 3 ? (
              <Grid>
                <F label="Status PTKP" id="ptkp" hint="TK = tidak kawin, K = kawin, angka = tanggungan">
                  <Dropdown id="ptkp" value={d.ptkp} onChange={(v) => set('ptkp', v)} options={PTKP_CODES.map((c) => ({ value: c, label: c }))} />
                </F>
                <F label="Agama (opsional)" id="religion" hint="Hanya untuk THR per hari raya">
                  <Dropdown id="religion" value={d.religion} onChange={(v) => set('religion', v)} options={[{ value: '', label: 'Belum diisi' }, ...RELIGIONS.map((r) => ({ value: r, label: RELIGION_LABEL[r] }))]} />
                </F>
                <F label="NPWP (boleh menyusul)" id="npwp">
                  <Input id="npwp" inputMode="numeric" value={d.npwp} onChange={(e) => set('npwp', e.target.value.replace(/[^\d.-]/g, ''))} className="font-mono" />
                </F>
                <F label="No. BPJS Kesehatan" id="bpjsk">
                  <Input id="bpjsk" inputMode="numeric" value={d.bpjsKes} onChange={(e) => set('bpjsKes', e.target.value.replace(/\D/g, ''))} className="font-mono" />
                </F>
                <F label="No. BPJS Ketenagakerjaan" id="bpjst">
                  <Input id="bpjst" inputMode="numeric" value={d.bpjsTk} onChange={(e) => set('bpjsTk', e.target.value.replace(/\D/g, ''))} className="font-mono" />
                </F>
              </Grid>
            ) : step === 4 ? (
              <Grid>
                <F label="Bank" id="bank">
                  <Dropdown id="bank" value={d.bank} onChange={(v) => set('bank', v)} options={['BCA', 'Mandiri', 'BRI', 'BNI', 'BSI', 'CIMB Niaga', 'Lainnya'].map((b) => ({ value: b, label: b }))} />
                </F>
                <F label="Nomor rekening" id="acc">
                  <Input id="acc" inputMode="numeric" value={d.account} onChange={(e) => set('account', e.target.value.replace(/\D/g, ''))} className="font-mono" />
                </F>
                <F label="Nama pemilik rekening" id="accname" hint={d.accountName && d.name && d.accountName.toLowerCase() !== d.name.toLowerCase() ? 'Beda dengan nama karyawan — pastikan benar' : 'biasanya sama dengan nama di KTP'} wide>
                  <Input id="accname" value={d.accountName} onChange={(e) => set('accountName', e.target.value)} placeholder={d.name} />
                </F>
                <p className="flex items-start gap-1.5 text-xs text-muted sm:col-span-2">
                  <IconLock size={13} className="mt-px shrink-0" /> Rekening disamarkan untuk semua orang kecuali Manajer HRD, dan setiap kali dibuka tercatat di log.
                </p>
              </Grid>
            ) : step === 5 ? (
              <Grid>
                <F label="Nama" id="ecn">
                  <Input id="ecn" value={d.emergencyName} onChange={(e) => set('emergencyName', e.target.value)} />
                </F>
                <F label="Hubungan" id="ecr">
                  <Dropdown id="ecr" value={d.emergencyRelation} onChange={(v) => set('emergencyRelation', v)} options={['Orang tua', 'Suami / istri', 'Saudara', 'Anak', 'Lainnya'].map((x) => ({ value: x, label: x }))} />
                </F>
                <F label="No. HP" id="ecp">
                  <Input id="ecp" inputMode="tel" value={d.emergencyPhone} onChange={(e) => set('emergencyPhone', e.target.value)} />
                </F>
              </Grid>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex items-start gap-3 rounded-card bg-background p-3.5">
                  <span className="flex-1">
                    <span className="block font-semibold">Buatkan akun & undang lewat WhatsApp</span>
                    <span className="block text-[13px] text-muted">Satu pesan berisi tautan masuk, tanpa kata sandi. Karyawan langsung bisa absen dan mengajukan cuti dari HP.</span>
                  </span>
                  <Switch label="Buatkan akun" checked={d.invite} onChange={(v) => set('invite', v)} />
                </div>
                <div className="rounded-card border border-surface-2 p-3.5 text-[13px]">
                  <p className="mb-2 font-semibold">Ringkasan</p>
                  <dl className="grid grid-cols-[140px_1fr] gap-y-1.5">
                    <dt className="text-muted">Nama</dt>
                    <dd>{d.name || '—'}</dd>
                    <dt className="text-muted">Jabatan</dt>
                    <dd>
                      {position?.name ?? '—'} · {branch?.code ?? '—'}
                    </dd>
                    <dt className="text-muted">Status</dt>
                    <dd>{EMP.find((e) => e.key === d.employmentType)!.name}</dd>
                    <dt className="text-muted">Mulai kerja</dt>
                    <dd>{fmtDate(d.joinDate || null)}</dd>
                    <dt className="text-muted">Akun</dt>
                    <dd>{d.invite ? 'diundang setelah disimpan' : 'tidak dibuat sekarang'}</dd>
                  </dl>
                </div>
                {create.error ? (
                  <p role="alert" className="rounded-card bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                    {(create.error as Error).message}
                  </p>
                ) : null}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 border-t border-surface-2 px-[22px] py-3">
            <Button variant="secondary" size="sm" disabled={step === 0} onClick={() => go(step - 1)}>
              <IconChevronRight size={15} className="rotate-180" /> {step > 0 ? STEPS[step - 1]!.title : 'Kembali'}
            </Button>
            <span className="flex-1 text-center text-xs text-muted">Bisa dilanjutkan nanti — draf tetap tersimpan</span>
            {step < STEPS.length - 1 ? (
              <Button size="sm" onClick={() => go(step + 1)}>
                Lanjut: {STEPS[step + 1]!.title} <IconChevronRight size={15} />
              </Button>
            ) : (
              <Button size="sm" variant="accent" onClick={save} disabled={create.isPending}>
                {create.isPending ? 'Menyimpan…' : 'Simpan karyawan'}
              </Button>
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-3 lg:col-span-2 2xl:col-span-1">
          <section className="overflow-hidden rounded-tile bg-surface">
            <div className="h-16 bg-[linear-gradient(120deg,#A16207,#F2B93B)]" />
            <div className="-mt-[30px] flex flex-col gap-1 px-4 pb-4">
              <span aria-hidden className="flex h-[60px] w-[60px] items-center justify-center rounded-full border-[3px] border-surface text-lg font-semibold" style={{ background: d.name ? avatarColor(d.name) : 'var(--color-background)' }}>
                {d.name ? initialsOf(d.name) : '+'}
              </span>
              <span className="mt-1 text-base font-semibold" data-testid="preview-name">
                {d.name || 'Nama karyawan'}
              </span>
              <span className="text-[13px] text-muted">{[position?.name, branch?.name, d.joinDate ? `mulai ${fmtDate(d.joinDate, { short: true, today })}` : null].filter(Boolean).join(' · ') || 'Jabatan · cabang'}</span>
              <span className="mt-1 flex gap-1.5">
                <span className="rounded-full bg-background px-2 py-0.5 font-mono text-[11px]">{nextCode}</span>
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">{EMP.find((e) => e.key === d.employmentType)!.name}</span>
              </span>
            </div>
          </section>
          <section className="flex flex-col gap-2 rounded-tile bg-surface px-4 py-3.5">
            <div className="flex items-center gap-3">
              <Ring pct={pct} color="#7DB213" />
              <span>
                <span className="block font-semibold">Kelengkapan data</span>
                <span className="block text-xs text-muted">{checks.filter((c) => !c.ok).length ? `${checks.filter((c) => !c.ok).length} hal lagi` : 'lengkap'}</span>
              </span>
            </div>
            {checks.map((c) => (
              <div key={c.label} className="flex items-center gap-2 text-[12.5px]">
                <span aria-hidden className={clsx('flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold', c.ok ? 'bg-accent' : 'border-[1.5px] border-border')}>
                  {c.ok ? <IconCheck size={12} /> : null}
                </span>
                <span className={c.ok ? 'text-muted' : 'font-medium'}>{c.label}</span>
              </div>
            ))}
          </section>
          {dup.data && !dup.data.active && rehire === 'ask' ? (
            <section className="flex flex-col gap-2 rounded-tile bg-warning-soft px-3.5 py-3" data-testid="rehire">
              <p className="font-semibold text-warning">Mungkin pernah kerja di sini</p>
              <p className="text-[12.5px] leading-[18px] text-warning">
                NIK KTP sama dengan <b>{dup.data.name}</b> — {dup.data.positionName.toLowerCase()} {dup.data.branchCode}
                {dup.data.leftOn ? `, keluar ${fmtDate(dup.data.leftOn)}` : ''}.
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => (setRehire('used'), set('departmentId', 'dp-toko'), set('positionId', L?.positions.find((p) => p.name === dup.data!.positionName)?.id ?? ''))} className="h-[30px] rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground">
                  Pakai data lama
                </button>
                <button type="button" onClick={() => setRehire('no')} className="h-[30px] rounded-full bg-surface px-3 text-xs">
                  Bukan orang yang sama
                </button>
              </div>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-x-3 gap-y-3 sm:grid-cols-2">{children}</div>;

function F({ label, id, error, hint, wide, children }: { label: string; id: string; error?: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={clsx('flex flex-col gap-1', wide && 'sm:col-span-2')}>
      <label htmlFor={id} className="text-xs text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

function Choice({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-11 gap-1 rounded-field bg-background p-1">
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={clsx('flex-1 rounded-lg text-[13px]', value === v ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted')}>
          {l}
        </button>
      ))}
    </div>
  );
}

const ReadOnly = ({ label, value }: { label: string; value: string }) => (
  <div>
    <p className="mb-1 text-xs text-muted">{label}</p>
    <p className="flex h-9 items-center rounded-[10px] bg-surface px-3 text-[13px] font-medium">{value}</p>
  </div>
);
const Note = ({ children }: { children: ReactNode }) => <p className="text-xs leading-[17px] text-muted sm:col-span-3">{children}</p>;
