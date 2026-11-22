'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { annualEntitlement, approvalSteps, carryOver, HR_ROLES, SENSITIVE_KINDS, sensitiveAccess, type ApprovalRule, type HolidayDto, type HrBranchDto, type HrRole, type LeaveTypeDto, type SensitiveKind, type ShiftDto } from '@vantor/contracts';
import { Input } from '@/components/ui';
import { DateInput } from '@/components/date-picker';
import { Dropdown } from '@/components/dropdown';
import { useAddHoliday, useHrLookups, useHrSettings, useRemoveHoliday, useSaveSettings, useUpdateBranch, useUpdateLeaveType, useUpdateShift, type HrSettings } from '../../data';
import { fmtDate } from '../../format';
import { Switch } from '../../ui';
import { Card, countDiff, NumberBox, Row, SaveBar, SectionHead, Toggle } from './shared';
import { IconCheck, IconSun } from '@/components/icons';

const Loading = () => <p className="text-sm text-muted">Memuat…</p>;

// ── 1. Jenis cuti & izin ────────────────────────────────────────────────────────────────────
export function JenisCuti() {
  const lookups = useHrLookups();
  const [sel, setSel] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const update = useUpdateLeaveType();
  if (!lookups.data) return <Loading />;
  const types = lookups.data.leaveTypes;
  const t = types.find((x) => x.id === sel) ?? types.find((x) => x.code === 'TAHUNAN') ?? types[0]!;
  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Jenis cuti & izin" desc="Atur jatah, siapa yang berhak, dan apakah memotong cuti tahunan. Perubahan berlaku untuk pengajuan berikutnya." />
      <p className="flex items-center gap-3 rounded-card bg-lime-tint px-3.5 py-2.5 text-[12.5px]">
        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent font-bold">
          <IconCheck size={14} />
        </span>
        <span>
          <b>Sudah diisi sesuai UU Ketenagakerjaan.</b> <span className="text-muted">Cuti tahunan 12 hari, izin menikah 3 hari, melahirkan 3 bulan, dan lainnya — tinggal disesuaikan dengan kebijakan perusahaan.</span>
        </span>
      </p>
      <div className="grid gap-3 2xl:grid-cols-[1fr_400px]">
        <Card label="Daftar jenis cuti" className="overflow-x-auto p-0">
          <table className="w-full min-w-[540px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="bg-background/70 text-left text-[11px] font-semibold tracking-wide text-muted">
                <th className="px-4 py-2">JENIS</th>
                <th className="px-2 py-2">JATAH</th>
                <th className="px-2 py-2">POTONG TAHUNAN</th>
                <th className="px-2 py-2">UNTUK</th>
                <th className="px-4 py-2 text-center">AKTIF</th>
              </tr>
            </thead>
            <tbody>
              {types.map((x) => (
                <tr key={x.id} onClick={() => (setSel(x.id), setSaved(false))} className={clsx('cursor-pointer transition-colors', (sel ?? t.id) === x.id ? 'bg-lime-tint shadow-[inset_3px_0_0_var(--color-accent-hover)]' : 'hover:bg-background', !x.active && 'text-muted')} data-testid="leave-type-row">
                  <td className="border-t border-surface-2 px-4 py-2">
                    <span className="flex items-center gap-2.5">
                      <span aria-hidden className="h-2.5 w-2.5 rounded" style={{ background: x.color }} />
                      <span>
                        <span className="block font-semibold">{x.name}</span>
                        <span className="block max-w-[240px] truncate text-[11px] text-muted">{[x.note, x.proof !== 'tidak' && x.proof !== '—' ? `bukti: ${x.proof}` : ''].filter(Boolean).join(' · ') || ' '}</span>
                      </span>
                    </span>
                  </td>
                  <td className="border-t border-surface-2 px-2 py-2 font-medium">{x.quotaLabel}</td>
                  <td className="border-t border-surface-2 px-2 py-2">
                    <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold', x.deductsAnnual ? 'bg-warning-soft text-warning' : 'bg-background text-muted')}>{x.deductsAnnual ? 'Ya' : 'Tidak'}</span>
                  </td>
                  <td className="border-t border-surface-2 px-2 py-2 text-xs">{x.appliesTo === 'SEMUA' ? 'semua' : x.appliesTo === 'L' ? 'pria' : 'perempuan'}</td>
                  <td className="border-t border-surface-2 px-4 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                    <span className="inline-flex">
                      <Switch size="sm" label={`${x.name} aktif`} checked={x.active} onChange={(v) => update.mutate({ id: x.id, patch: { active: v } })} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <LeaveTypeEditor key={JSON.stringify(t)} t={t} saved={saved} setSaved={setSaved} />
      </div>
    </div>
  );
}

function LeaveTypeEditor({ t, saved, setSaved }: { t: LeaveTypeDto; saved: boolean; setSaved: (v: boolean) => void }) {
  const update = useUpdateLeaveType();
  const [d, setD] = useState(t);
  const set = <K extends keyof LeaveTypeDto>(k: K, v: LeaveTypeDto[K]) => (setD({ ...d, [k]: v }), setSaved(false));
  const dirty = countDiff(d, t);
  const annual = t.code === 'TAHUNAN';
  const ex = (() => {
    if (!annual || d.quotaDays === null) return [];
    const join = '2026-02-12';
    const e = annualEntitlement({
      joinDate: join,
      year: 2027,
      quotaDays: d.quotaDays,
      eligibleAfterMonths: d.eligibleAfterMonths,
      prorata: d.prorata,
    });
    const c = carryOver(9, d.carryMax);
    return [`Lina masuk 12 Feb 2026 → berhak mulai ${fmtDate(e.eligibleFrom)}, dapat ${e.days} hari di tahun itu${d.prorata ? ' (prorata)' : ''}.`, d.carryMax ? `Dewi sisa 9 hari di akhir tahun → ${c.carried} dibawa, ${c.lapsed} hangus. Yang dibawa hangus ${d.carryExpires ? fmtDate(`2027-${d.carryExpires}`) : 'akhir Maret'}.` : 'Dewi sisa 9 hari di akhir tahun → semua hangus 31 Des.', d.allowNegative ? 'Rizky belum berhak tapi boleh cuti 2 hari → saldo jadi −2.' : 'Rizky belum berhak → pengajuan cuti tahunan ditolak otomatis, disarankan izin tanpa upah.'];
  })();
  return (
    <Card label={`Ubah ${t.name}`} className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl text-white" style={{ background: t.color }}>
          <IconSun size={16} />
        </span>
        <span>
          <span className="block text-base font-semibold" data-testid="leave-type-name">
            {t.name}
          </span>
          <span className="block text-xs text-muted">{t.code}</span>
        </span>
      </div>
      <div>
        {d.quotaDays !== null ? (
          <Row name="Jatah" desc={annual ? 'hari per tahun' : 'hari per kejadian'}>
            <NumberBox label="Jatah hari" value={d.quotaDays} min={0} max={365} onChange={(n) => set('quotaDays', n)} unit="hari" />
          </Row>
        ) : null}
        {annual ? (
          <>
            <Row name="Mulai berhak setelah" desc="masa kerja minimal (UU: 12 bulan)">
              <NumberBox label="Mulai berhak setelah" value={d.eligibleAfterMonths} min={0} max={24} onChange={(n) => set('eligibleAfterMonths', n)} unit="bln" />
            </Row>
            <Row name="Prorata untuk karyawan baru" desc="Tahun pertama setelah berhak, jatah dihitung dari sisa bulan.">
              <Toggle label="Prorata" checked={d.prorata} onChange={(v) => set('prorata', v)} />
            </Row>
            <Row name="Sisa boleh dibawa ke tahun depan" desc="Lewat batas tanggal, sisa yang dibawa hangus otomatis.">
              <Toggle label="Sisa boleh dibawa" checked={d.carryMax > 0} onChange={(v) => set('carryMax', v ? 6 : 0)} />
            </Row>
            {d.carryMax > 0 ? (
              <Row name="Paling banyak dibawa" desc={`hangus ${d.carryExpires ? fmtDate(`2027-${d.carryExpires}`, { short: true, today: '2027-01-01' }) : ''} tahun berikutnya`}>
                <NumberBox label="Paling banyak dibawa" value={d.carryMax} min={1} max={12} onChange={(n) => set('carryMax', n)} unit="hari" />
              </Row>
            ) : null}
            <Row name="Boleh minus (pinjam jatah)" desc="Cuti sebelum jatahnya ada, dipotong dari jatah berikutnya.">
              <Toggle label="Boleh minus" checked={d.allowNegative} onChange={(v) => set('allowNegative', v)} />
            </Row>
            <Row name="Boleh setengah hari" desc="Untuk keperluan singkat, dihitung 0,5 hari.">
              <Toggle label="Setengah hari" checked={d.allowHalfDay} onChange={(v) => set('allowHalfDay', v)} />
            </Row>
          </>
        ) : null}
        <Row name="Diajukan paling lambat" desc="hari sebelum tanggal mulai (0 = boleh mendadak)">
          <NumberBox label="Paling lambat" value={d.noticeDays} min={0} max={60} onChange={(n) => set('noticeDays', n)} unit="hari" />
        </Row>
      </div>
      {ex.length ? (
        <div className="flex flex-col gap-1.5 rounded-card bg-primary px-3.5 py-3 text-[12.5px] leading-[18px] text-primary-foreground" data-testid="leave-examples">
          <span className="text-[11px] font-semibold text-[#C6EA1E]">CONTOH DENGAN ATURAN INI</span>
          {ex.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      ) : null}
      <SaveBar dirty={dirty} saving={update.isPending} saved={saved} error={update.error ? (update.error as Error).message : null} onReset={() => setD(t)} onSave={() => update.mutate({ id: t.id, patch: d }, { onSuccess: () => setSaved(true) })} />
    </Card>
  );
}

// ── 2. Aturan absen ─────────────────────────────────────────────────────────────────────────
export function AturanAbsen() {
  const s = useHrSettings();
  const [saved, setSaved] = useState(false);
  const lookups = useHrLookups();
  if (!s.data || !lookups.data) return <Loading />;
  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Aturan absen" desc="Kapan dihitung telat, seberapa jauh boleh absen dari HP, dan bagaimana foto disimpan." />
      <div className="grid items-start gap-3 2xl:grid-cols-2">
        <AttendanceRules key={JSON.stringify(s.data.attendance)} a={s.data.attendance} saved={saved} setSaved={setSaved} />
        <Card label="Lokasi absen per cabang">
          <p className="mb-2 text-sm font-semibold">Lokasi absen per cabang</p>
          {lookups.data.branches.map((b) => (
            <BranchRow key={JSON.stringify(b)} b={b} />
          ))}
          <p className="mt-2 text-[11.5px] text-muted">Lokasi & foto hanya diambil saat menekan tombol absen — tidak ada pelacakan terus-menerus.</p>
        </Card>
      </div>
    </div>
  );
}

function AttendanceRules({ a, saved, setSaved }: { a: HrSettings['attendance']; saved: boolean; setSaved: (v: boolean) => void }) {
  const save = useSaveSettings();
  const [d, setD] = useState(a);
  const set = <K extends keyof typeof a>(k: K, v: (typeof a)[K]) => (setD({ ...d, [k]: v }), setSaved(false));
  return (
    <Card label="Aturan absen">
      <Row name="Toleransi telat" desc="Telat baru dihitung setelah sekian menit dari jam mulai shift.">
        <NumberBox label="Toleransi telat" value={d.graceMinutes} min={0} max={60} onChange={(n) => set('graceMinutes', n)} unit="menit" />
      </Row>
      <Row name="Paling cepat absen masuk" desc="Tombol absen aktif sekian menit sebelum shift.">
        <NumberBox label="Paling cepat absen" value={d.earliestMinutes} min={0} max={180} onChange={(n) => set('earliestMinutes', n)} unit="menit" />
      </Row>
      <Row name="Wajib foto wajah" desc="Absen dari HP disertai foto; mesin memakai sidik jari atau kartu.">
        <Toggle label="Wajib foto" checked={d.requirePhoto} onChange={(v) => set('requirePhoto', v)} />
      </Row>
      {d.requirePhoto ? (
        <Row name="Kecocokan wajah minimal" desc="Di bawah ini absen tetap tercatat tapi masuk daftar “Perlu dicek”.">
          <NumberBox label="Kecocokan wajah minimal" value={d.faceMin} min={50} max={99} onChange={(n) => set('faceMin', n)} unit="%" />
        </Row>
      ) : null}
      <Row name="Boleh absen di luar lokasi" desc="Untuk tugas lapangan — wajib isi alasan dan dicek atasan.">
        <Toggle label="Boleh di luar lokasi" checked={d.allowOutside} onChange={(v) => set('allowOutside', v)} />
      </Row>
      <Row name="Absen tanpa sinyal disimpan" desc="Batas waktu antrean di HP sebelum dianggap tidak sah.">
        <NumberBox label="Batas antrean tanpa sinyal" value={d.offlineMaxHours} min={1} max={72} onChange={(n) => set('offlineMaxHours', n)} unit="jam" />
      </Row>
      <Row name="Foto absen dihapus otomatis" desc="Masa simpan foto (UU PDP: sesingkat mungkin).">
        <NumberBox label="Masa simpan foto" value={d.photoRetentionDays} min={7} max={365} onChange={(n) => set('photoRetentionDays', n)} unit="hari" />
      </Row>
      <SaveBar dirty={countDiff(d, a)} saving={save.isPending} saved={saved} error={save.error ? (save.error as Error).message : null} onReset={() => setD(a)} onSave={() => save.mutate({ attendance: d }, { onSuccess: () => setSaved(true) })} />
    </Card>
  );
}

function BranchRow({ b }: { b: HrBranchDto }) {
  const update = useUpdateBranch();
  const [r, setR] = useState(b.radiusM);
  return (
    <div className="-mx-2 flex flex-wrap items-center gap-2.5 rounded-xl border-t border-background px-2 py-2.5 transition first:border-0 hover:bg-background/70">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold">{b.name}</span>
        <span className="block font-mono text-[11px] text-muted">
          {b.code} · {b.lat.toFixed(4)}, {b.lng.toFixed(4)}
        </span>
      </span>
      <span className="flex gap-1" role="group" aria-label={`Cara absen ${b.name}`}>
        {(['HP', 'MESIN'] as const).map((m) => {
          const on = b.methods.includes(m);
          return (
            <button
              key={m}
              type="button"
              aria-pressed={on}
              onClick={() =>
                update.mutate({
                  id: b.id,
                  patch: { methods: on ? b.methods.filter((x) => x !== m) : [...b.methods, m] },
                })
              }
              className={clsx('rounded-full px-2.5 py-1 text-[11px] font-semibold transition', on ? 'bg-primary text-primary-foreground hover:opacity-90' : 'bg-surface-2 text-muted hover:bg-background hover:text-foreground')}
            >
              {on ? <IconCheck size={12} className="mr-0.5 inline align-[-1px]" /> : null}
              {m === 'HP' ? 'HP' : 'Mesin'}
            </button>
          );
        })}
      </span>
      <NumberBox label={`Radius ${b.name}`} value={r} min={20} max={1000} step={10} onChange={setR} unit="m" width="w-20" />
      <button type="button" disabled={r === b.radiusM} onClick={() => update.mutate({ id: b.id, patch: { radiusM: r } })} className="h-8 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition enabled:hover:-translate-y-px enabled:hover:shadow-card disabled:opacity-30">
        Simpan
      </button>
      {update.error ? <span className="w-full text-xs text-danger">{(update.error as Error).message}</span> : null}
    </div>
  );
}

// ── 3. Kalender libur ───────────────────────────────────────────────────────────────────────
export function KalenderLibur() {
  const lookups = useHrLookups();
  const add = useAddHoliday();
  const remove = useRemoveHoliday();
  const today = lookups.data?.today ?? '';
  const [year, setYear] = useState(() => Number(today.slice(0, 4)) || 2026);
  const [d, setD] = useState<HolidayDto>({ date: '', name: '', kind: 'PERUSAHAAN' });
  if (!lookups.data) return <Loading />;
  const y = Number(today.slice(0, 4));
  const list = lookups.data.holidays.filter((h) => h.date.startsWith(String(year)));
  const copyFromPrev = () => {
    const prev = lookups.data!.holidays.filter((h) => h.date.startsWith(String(year - 1)) && h.kind !== 'PERUSAHAAN');
    for (const h of prev) add.mutate({ ...h, date: `${year}${h.date.slice(4)}`, name: `${h.name} (perkiraan)` });
  };
  const KIND = {
    NASIONAL: ['Libur nasional', '#D93A3A'],
    CUTI_BERSAMA: ['Cuti bersama', '#A35F00'],
    PERUSAHAAN: ['Libur perusahaan', '#4338CA'],
  } as const;
  return (
    <div className="flex flex-col gap-3">
      <SectionHead
        title="Kalender libur"
        desc="Hari libur tidak dihitung sebagai hari kerja di jadwal, absen, dan cuti. Cuti bersama memotong cuti tahunan."
        actions={
          <span className="flex rounded-full bg-surface-2 p-[3px] text-xs font-medium" role="tablist" aria-label="Tahun">
            {[y, y + 1].map((x) => (
              <button key={x} type="button" role="tab" aria-selected={year === x} onClick={() => setYear(x)} className={clsx('rounded-full px-3.5 py-1.5', year === x ? 'bg-surface shadow-sm' : 'text-muted')}>
                {x}
              </button>
            ))}
          </span>
        }
      />
      {list.length === 0 ? (
        <p className="flex flex-wrap items-center gap-3 rounded-card bg-warning-soft px-3.5 py-2.5 text-[12.5px] text-warning" data-testid="holiday-empty">
          <span className="flex-1">Kalender {year} masih kosong. Jadwal Januari belum bisa memperhitungkan libur.</span>
          <button type="button" onClick={copyFromPrev} className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
            Isi perkiraan dari {year - 1}
          </button>
        </p>
      ) : null}
      <div className="grid gap-3 xl:grid-cols-[1fr_360px]">
        <Card label="Daftar libur" className="p-2">
          <ul data-testid="holiday-list">
            {list.map((h) => (
              <li key={h.date} className="group flex items-center gap-3 rounded-xl border-t border-background px-2 py-2 transition first:border-0 hover:bg-background">
                <span className="w-12 rounded-xl py-1 text-center" style={{ background: `${KIND[h.kind][1]}14`, color: KIND[h.kind][1] }}>
                  <span className="block text-base leading-[18px] font-semibold">{Number(h.date.slice(8))}</span>
                  <span className="block text-[10px] uppercase">{fmtDate(h.date).split(' ')[1]}</span>
                </span>
                <span className="flex-1">
                  <span className="block font-semibold">{h.name}</span>
                  <span className="block text-[11px] text-muted">{KIND[h.kind][0]}</span>
                </span>
                <button type="button" onClick={() => remove.mutate(h.date)} aria-label={`Hapus ${h.name}`} className="h-7 rounded-full bg-background px-2.5 text-xs font-medium opacity-60 transition group-hover:opacity-100 hover:bg-danger-soft hover:text-danger">
                  Hapus
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card label="Tambah libur" className="flex flex-col gap-2.5 self-start">
          <p className="text-sm font-semibold">Tambah libur</p>
          <div className="flex flex-col gap-1 text-xs text-muted">
            Tanggal
            <DateInput label="Tanggal libur" value={d.date} onChange={(v) => setD({ ...d, date: v })} />
          </div>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Nama
            <Input aria-label="Nama libur" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="mis. Ulang tahun perusahaan" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Jenis
            <Dropdown label="Jenis libur" value={d.kind} onChange={(v) => setD({ ...d, kind: v as HolidayDto['kind'] })} options={Object.entries(KIND).map(([k, [l]]) => ({ value: k, label: l }))} />
          </label>
          {add.error ? <p className="text-xs text-danger">{(add.error as Error).message}</p> : null}
          <button
            type="button"
            disabled={!d.date || !d.name.trim() || add.isPending}
            onClick={() =>
              add.mutate(d, {
                onSuccess: () => (setD({ date: '', name: '', kind: 'PERUSAHAAN' }), setYear(Number(d.date.slice(0, 4)))),
              })
            }
            className="h-10 rounded-full bg-primary text-sm font-semibold text-primary-foreground transition enabled:hover:-translate-y-px enabled:hover:shadow-card disabled:opacity-40"
          >
            Tambah ke kalender
          </button>
        </Card>
      </div>
    </div>
  );
}

// ── 4. Shift & pola kerja ───────────────────────────────────────────────────────────────────
export function ShiftPola() {
  const lookups = useHrLookups();
  if (!lookups.data) return <Loading />;
  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Shift & pola kerja" desc="Jam kerja yang dipakai di Jadwal shift. Mengubah jam berlaku untuk jadwal yang belum terbit." />
      <Card label="Daftar shift" className="p-2">
        <div className="grid grid-cols-[1fr_auto] gap-y-0">
          {lookups.data.shifts.map((s) => (
            <ShiftRow key={JSON.stringify(s)} s={s} />
          ))}
        </div>
      </Card>
      <Card label="Pola kerja">
        <p className="mb-2 text-sm font-semibold">Pola kerja</p>
        <ul className="grid gap-2 text-[13px] md:grid-cols-2">
          {[
            ['Shift bergilir toko', 'Pagi & siang bergantian tiap minggu, 2 hari libur bergilir'],
            ['Kantor 5 hari', 'Senin–Jumat 08.00–17.00'],
            ['Gudang 6 hari', 'Senin–Sabtu 08.00–17.00'],
            ['Satpam', 'Pagi & malam bergantian, 1 hari libur per minggu'],
            ['Lapangan', 'Senin–Sabtu 07.30–16.30, boleh absen di luar lokasi'],
            ['Paruh waktu', '4 hari seminggu, shift middle'],
          ].map(([n, d]) => (
            <li key={n} className="rounded-xl bg-background px-3 py-2.5 transition hover:-translate-y-px hover:bg-surface hover:shadow-card hover:ring-1 hover:ring-border">
              <span className="block font-semibold">{n}</span>
              <span className="block text-xs text-muted">{d}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function ShiftRow({ s }: { s: ShiftDto }) {
  const update = useUpdateShift();
  const [d, setD] = useState({
    name: s.name,
    start: s.start,
    end: s.end,
    breakMinutes: s.breakMinutes,
  });
  const dirty = countDiff(d, {
    name: s.name,
    start: s.start,
    end: s.end,
    breakMinutes: s.breakMinutes,
  });
  return (
    <div className="col-span-2 flex flex-wrap items-center gap-2.5 rounded-xl border-t border-background px-2 py-2 transition first:border-0 hover:bg-background/70" data-testid="shift-row">
      <span aria-hidden className="h-8 w-1.5 rounded-full" style={{ background: s.color }} />
      <Input aria-label={`Nama shift ${s.name}`} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className="h-9 w-36" />
      <Input aria-label={`Mulai ${s.name}`} type="time" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} className="h-9 w-28" />
      <span className="text-muted">–</span>
      <Input aria-label={`Selesai ${s.name}`} type="time" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} className="h-9 w-28" />
      <NumberBox label={`Istirahat ${s.name}`} value={d.breakMinutes} min={0} max={120} step={15} onChange={(n) => setD({ ...d, breakMinutes: n })} unit="mnt istirahat" width="w-16" />
      {s.overtime ? <span className="rounded-full bg-ai-soft px-2 py-0.5 text-[11px] font-semibold text-ai-ink">lembur</span> : null}
      {d.end <= d.start ? <span className="text-[11px] text-muted">lewat tengah malam</span> : null}
      <span className="flex-1" />
      <button type="button" disabled={!dirty || update.isPending} onClick={() => update.mutate({ id: s.id, patch: d })} className="h-8 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition enabled:hover:-translate-y-px enabled:hover:shadow-card disabled:opacity-30">
        Simpan
      </button>
    </div>
  );
}

// ── 5. Lembur ───────────────────────────────────────────────────────────────────────────────
export function AturanLembur() {
  const s = useHrSettings();
  const [saved, setSaved] = useState(false);
  if (!s.data) return <Loading />;
  return <OvertimeRules key={JSON.stringify(s.data.overtime)} o={s.data.overtime} saved={saved} setSaved={setSaved} />;
}
function OvertimeRules({ o, saved, setSaved }: { o: HrSettings['overtime']; saved: boolean; setSaved: (v: boolean) => void }) {
  const save = useSaveSettings();
  const [d, setD] = useState(o);
  const set = <K extends keyof typeof o>(k: K, v: (typeof o)[K]) => (setD({ ...d, [k]: v }), setSaved(false));
  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Lembur" desc="Batas lembur mengikuti PP 35/2021: paling lama 4 jam sehari dan 18 jam seminggu. Upah lembur dihitung di HRD-2." />
      <Card label="Aturan lembur" className="max-w-3xl">
        <Row name="Paling lama per hari" desc="Pengajuan di atas batas ini ditolak otomatis.">
          <NumberBox label="Lembur per hari" value={d.maxPerDay} min={1} max={12} onChange={(n) => set('maxPerDay', n)} unit="jam" />
        </Row>
        <Row name="Paling lama per minggu">
          <NumberBox label="Lembur per minggu" value={d.maxPerWeek} min={1} max={40} onChange={(n) => set('maxPerWeek', n)} unit="jam" />
        </Row>
        <Row name="Dihitung mulai" desc="Pulang kurang dari sekian menit lewat jadwal tidak dihitung lembur.">
          <NumberBox label="Lembur dihitung mulai" value={d.minCounted} min={0} max={120} step={5} onChange={(n) => set('minCounted', n)} unit="menit" />
        </Row>
        <Row name="Wajib ada pengajuan" desc="Lembur tanpa pengajuan tetap tercatat, tapi ditandai “Tanpa pengajuan” sebelum dibayar.">
          <Toggle label="Wajib pengajuan" checked={d.requireRequest} onChange={(v) => set('requireRequest', v)} />
        </Row>
        <SaveBar dirty={countDiff(d, o)} saving={save.isPending} saved={saved} error={save.error ? (save.error as Error).message : null} onReset={() => setD(o)} onSave={() => save.mutate({ overtime: d }, { onSuccess: () => setSaved(true) })} />
      </Card>
    </div>
  );
}

// ── 6. Alur persetujuan ─────────────────────────────────────────────────────────────────────
export function AlurPersetujuan() {
  const s = useHrSettings();
  const [saved, setSaved] = useState(false);
  if (!s.data) return <Loading />;
  return <ApprovalEditor key={JSON.stringify(s.data.approval)} a={s.data.approval} saved={saved} setSaved={setSaved} />;
}
function ApprovalEditor({ a, saved, setSaved }: { a: ApprovalRule; saved: boolean; setSaved: (v: boolean) => void }) {
  const save = useSaveSettings();
  const [d, setD] = useState(a);
  const set = <K extends keyof ApprovalRule>(k: K, v: ApprovalRule[K]) => (setD({ ...d, [k]: v }), setSaved(false));
  const LABEL = { REKAN: 'Rekan', ATASAN: 'Atasan', HR: 'HR' } as const;
  const flows: [string, ('REKAN' | 'ATASAN' | 'HR')[]][] = [
    ['Cuti 1 hari', approvalSteps('CUTI', { days: 1, rule: d })],
    [`Cuti ${Math.max(2, d.hrStepForLeaveOverDays + 1)} hari`, approvalSteps('CUTI', { days: Math.max(2, d.hrStepForLeaveOverDays + 1), rule: d })],
    ['Lembur', approvalSteps('LEMBUR', { rule: d })],
    ['Tukar shift', approvalSteps('TUKAR', { rule: d })],
    ['Koreksi absen', approvalSteps('KOREKSI', { rule: d })],
    ['Ubah data diri', approvalSteps('DATA', { rule: d })],
  ];
  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Alur persetujuan" desc="Pengajuan dari Absensi dijawab atasan di Tim saya; HR ikut menjawab kalau aturan di bawah memintanya." />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Card label="Aturan persetujuan">
          <Row name="Cuti panjang perlu HR" desc="Cuti lebih dari sekian hari kerja juga dijawab HR setelah atasan.">
            <NumberBox label="Cuti perlu HR di atas" value={d.hrStepForLeaveOverDays} min={0} max={30} onChange={(n) => set('hrStepForLeaveOverDays', n)} unit="hari" />
          </Row>
          <Row name="Lembur perlu HR" desc="Biasanya cukup atasan.">
            <Toggle label="Lembur perlu HR" checked={d.hrStepForOvertime} onChange={(v) => set('hrStepForOvertime', v)} />
          </Row>
          <Row name="Ubah data diri perlu HR" desc="NIK, rekening, alamat — dicek HR sebelum berlaku.">
            <Toggle label="Ubah data perlu HR" checked={d.hrStepForData} onChange={(v) => set('hrStepForData', v)} />
          </Row>
          <SaveBar dirty={countDiff(d, a)} saving={save.isPending} saved={saved} error={save.error ? (save.error as Error).message : null} onReset={() => setD(a)} onSave={() => save.mutate({ approval: d }, { onSuccess: () => setSaved(true) })} />
        </Card>
        <Card label="Pratinjau alur">
          <p className="mb-2 text-sm font-semibold">Siapa yang menjawab</p>
          <ul className="flex flex-col gap-2" data-testid="approval-preview">
            {flows.map(([n, steps], i) => (
              <li key={i} className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-[13px] transition hover:bg-background">
                <span className="w-32 font-medium">{n}</span>
                <span className="flex flex-wrap items-center gap-1">
                  <span className="rounded-full bg-background px-2 py-0.5 text-xs">Karyawan</span>
                  {steps.map((s, i) => (
                    <span key={i} className="flex items-center gap-1">
                      <span className="text-muted">→</span>
                      <span className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold', s === 'HR' ? 'bg-hr-soft text-hr' : s === 'ATASAN' ? 'bg-primary text-primary-foreground' : 'bg-ai-soft text-ai-ink')}>{LABEL[s]}</span>
                    </span>
                  ))}
                  {steps.length === 0 ? <span className="text-xs text-muted">→ langsung berlaku</span> : null}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11.5px] text-muted">Unit tanpa atasan langsung ke HR. Pengajuan yang tidak dijawab 2 hari diingatkan otomatis.</p>
        </Card>
      </div>
    </div>
  );
}

// ── 9. Akses data sensitif ──────────────────────────────────────────────────────────────────
export function AksesSensitif() {
  const roles: HrRole[] = ['MANAJER_HRD', 'STAF_HRD', 'KEUANGAN', 'ADMIN', 'ATASAN', 'KARYAWAN'];
  const kinds: SensitiveKind[] = ['NIK', 'REKENING', 'GAJI', 'KESEHATAN', 'KOLOM', 'EKSPOR'];
  const V = {
    OPEN: ['Lihat', 'bg-success-soft text-success'],
    REASON: ['Alasan', 'bg-warning-soft text-warning'],
    MASKED: ['••••', 'bg-background text-muted'],
  } as const;
  return (
    <div className="flex flex-col gap-3">
      <SectionHead
        title="Akses data sensitif"
        desc="Siapa boleh membuka NIK, rekening, gaji, data kesehatan, dan kolom bertanda sensitif (UU PDP)."
        actions={
          <Link href="/hrd/log-akses" className="rounded-full bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
            Lihat log akses
          </Link>
        }
      />
      <Card label="Matriks akses" className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-center text-xs" data-testid="access-matrix">
          <thead>
            <tr className="text-[11px] text-muted">
              <th className="py-2 text-left font-semibold">PERAN</th>
              {kinds.map((k) => (
                <th key={k} className="py-2 font-semibold">
                  {SENSITIVE_KINDS[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r} className="transition-colors hover:bg-background/60">
                <td className="border-t border-background py-2 pl-2 text-left text-[13px] font-medium">{HR_ROLES[r]}</td>
                {kinds.map((k) => {
                  const a = r === 'KARYAWAN' ? 'MASKED' : sensitiveAccess(r, k);
                  return (
                    <td key={k} className="border-t border-background px-1 py-2">
                      <span className={clsx('block rounded-lg py-1.5 font-semibold', V[a][1])}>{V[a][0]}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 flex flex-wrap gap-3 text-[11.5px] text-muted">
          <span>
            <b className="text-success">Lihat</b> = terbuka, tercatat di log
          </span>
          <span>
            <b className="text-warning">Alasan</b> = wajib isi alasan setiap membuka
          </span>
          <span>
            <b>••••</b> = selalu tersamar
          </span>
          <span>Karyawan selalu bisa melihat datanya sendiri.</span>
        </p>
        <p className="mt-2 text-[11.5px] text-muted">Hak per peran mengikuti ADR-038 dan diubah lewat Administrasi › Peran & izin saat backend siap.</p>
      </Card>
    </div>
  );
}
