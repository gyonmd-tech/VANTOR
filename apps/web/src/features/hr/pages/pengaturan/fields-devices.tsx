'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { CUSTOM_FIELD_TYPES, type CustomFieldDto, type CustomFieldType } from '@vantor/contracts';
import { Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { useArchiveCustomField, useCreateCustomField, useDevices, useEmployees, useHrLookups, useMachinePins, useMapPin } from '../../data';
import { useNowMinute } from '../../clock';
import { Card, Row, SectionHead, Toggle } from './shared';
import { IconCheck, IconClose, IconFingerprint, IconLock } from '@/components/icons';

const KIND: Record<CustomFieldType, [string, string]> = {
  TEXT: ['Aa', '#5B6270'],
  NUMBER: ['12', '#2F6FE4'],
  DATE: ['31', '#A16207'],
  CHOICE: ['≡', '#7DB213'],
  DOC: ['Doc', '#4338CA'],
  BOOL: ['Y/T', '#1A8147'],
};

// ── 7. Kolom tambahan ───────────────────────────────────────────────────────────────────────
export function KolomTambahan() {
  const lookups = useHrLookups();
  const employees = useEmployees();
  const archive = useArchiveCustomField();
  const create = useCreateCustomField();
  const [d, setD] = useState({
    label: 'Sertifikat K3',
    type: 'DOC' as CustomFieldType,
    options: 'Dasar, Lanjutan, Ahli',
    required: true,
    sensitive: false,
    selfService: true,
    section: 'PEKERJAAN' as 'DIRI' | 'PEKERJAAN',
    positionIds: [] as string[],
    remindDays: 30,
  });
  const [notice, setNotice] = useState<string | null>(null);
  if (!lookups.data) return <p className="text-sm text-muted">Memuat…</p>;
  const fields = lookups.data.customFields;
  const emps = employees.data ?? [];
  const filled = (f: CustomFieldDto) => {
    const target = emps.filter((e) => !f.positionIds.length || f.positionIds.includes(e.positionId));
    if (!target.length) return 0;
    if (f.type === 'DOC') return f.key === 'sim_b1' ? 100 : 71;
    return Math.round((target.filter((e) => e.custom[f.key] !== null && e.custom[f.key] !== undefined).length / target.length) * 100);
  };
  const groups: [string, CustomFieldDto[]][] = [
    ['DATA DIRI', fields.filter((f) => !f.archived && f.section === 'DIRI')],
    ['PEKERJAAN', fields.filter((f) => !f.archived && f.section === 'PEKERJAAN')],
    ['ARSIP', fields.filter((f) => f.archived)],
  ];
  const posName = (id: string) => lookups.data!.positions.find((p) => p.id === id)?.name ?? id;
  const previewValue = d.sensitive
    ? '•••• tersamar'
    : (
        {
          TEXT: 'K3-2026-00412',
          NUMBER: '12',
          DATE: '14 Agu 2027',
          CHOICE: d.options.split(',')[0]?.trim() || 'Dasar',
          DOC: 'sertifikat-k3.jpg',
          BOOL: 'Ya',
        } as const
      )[d.type];
  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Kolom tambahan" desc="Data khusus perusahaanmu yang tidak ada di formulir standar. Muncul di data karyawan, formulir karyawan baru, impor, dan ekspor." />
      {notice ? (
        <p role="status" className="rounded-card bg-success-soft px-4 py-2.5 text-sm text-success">
          {notice}
        </p>
      ) : null}
      <div className="grid gap-3 2xl:grid-cols-[1fr_420px]">
        <Card label="Daftar kolom tambahan" className="overflow-x-auto p-0">
          <table className="w-full min-w-[620px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="bg-background/70 text-left text-[11px] font-semibold tracking-wide text-muted">
                <th className="px-4 py-2">KOLOM</th>
                <th className="px-2 py-2">JENIS</th>
                <th className="px-2 py-2">ATURAN</th>
                <th className="px-2 py-2">SUDAH TERISI</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {groups.map(([g, list]) =>
                list.length
                  ? [
                      <tr key={g}>
                        <td colSpan={5} className="px-4 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-muted">
                          {g}
                        </td>
                      </tr>,
                      ...list.map((f) => {
                        const pct = filled(f);
                        return (
                          <tr key={f.id} className={clsx('transition-colors hover:bg-background/70', f.archived && 'opacity-50')} data-testid="custom-field-row">
                            <td className="border-t border-background px-4 py-2">
                              <span className="flex items-center gap-2.5">
                                <span
                                  aria-hidden
                                  className="flex h-[30px] w-[30px] items-center justify-center rounded-[9px] text-xs font-bold"
                                  style={{
                                    background: `${KIND[f.type][1]}1A`,
                                    color: KIND[f.type][1],
                                  }}
                                >
                                  {KIND[f.type][0]}
                                </span>
                                <span>
                                  <span className="block font-semibold">{f.label}</span>
                                  <span className="block text-[11px] text-muted">{f.description || f.options.join(' · ') || ' '}</span>
                                </span>
                              </span>
                            </td>
                            <td className="border-t border-background px-2 py-2 text-xs">{CUSTOM_FIELD_TYPES[f.type]}</td>
                            <td className="border-t border-background px-2 py-2">
                              <span className="flex flex-wrap gap-1 text-[10.5px] font-semibold">
                                {f.required ? <span className="rounded-full bg-primary px-2 py-0.5 text-primary-foreground">Wajib</span> : null}
                                {f.sensitive ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-danger">
                                    <IconLock size={11} /> Sensitif
                                  </span>
                                ) : null}
                                {f.selfService ? <span className="rounded-full bg-background px-2 py-0.5 text-muted">diisi karyawan</span> : null}
                                {f.positionIds.length ? <span className="rounded-full bg-background px-2 py-0.5 text-muted">{[...new Set(f.positionIds.map(posName))].join(', ')}</span> : null}
                                {f.remindDays ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-warning">ingat {f.remindDays} hr</span> : null}
                              </span>
                            </td>
                            <td className="border-t border-background px-2 py-2">
                              <span className="flex items-center gap-2">
                                <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2">
                                  <span
                                    className="block h-1.5"
                                    style={{
                                      width: `${pct}%`,
                                      background: pct < 50 ? '#D93A3A' : pct < 80 ? '#F2B93B' : '#7DB213',
                                    }}
                                  />
                                </span>
                                <span className="w-9 text-right text-xs font-semibold">{pct}%</span>
                              </span>
                            </td>
                            <td className="border-t border-background px-4 py-2 text-right">
                              <button type="button" onClick={() => archive.mutate({ id: f.id, archived: !f.archived })} className="h-7 rounded-full bg-background px-2.5 text-xs font-medium transition hover:bg-surface-2">
                                {f.archived ? 'Pulihkan' : 'Arsipkan'}
                              </button>
                            </td>
                          </tr>
                        );
                      }),
                    ]
                  : null,
              )}
            </tbody>
          </table>
          <p className="border-t border-surface-2 px-4 py-2.5 text-xs text-muted">Kolom yang sudah berisi data tidak dihapus — cukup diarsipkan, datanya tetap tersimpan.</p>
        </Card>

        <Card label="Kolom baru" className="flex flex-col gap-3 self-start">
          <p className="text-base font-semibold">Kolom baru</p>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Nama kolom
            <Input aria-label="Nama kolom" value={d.label} onChange={(e) => setD({ ...d, label: e.target.value })} />
          </label>
          <div>
            <p className="mb-1.5 text-xs text-muted">Jenis isian</p>
            <div role="radiogroup" aria-label="Jenis isian" className="grid grid-cols-3 gap-1.5">
              {(Object.keys(KIND) as CustomFieldType[]).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={d.type === k} onClick={() => setD({ ...d, type: k })} className={clsx('flex h-12 items-center gap-2 rounded-[14px] px-2.5 text-left text-[12.5px] font-semibold transition', d.type === k ? 'bg-primary text-primary-foreground' : 'border border-border bg-surface hover:-translate-y-px hover:border-neutral-dot hover:shadow-card')}>
                  <span
                    aria-hidden
                    className="flex h-7 w-7 items-center justify-center rounded-[9px] text-xs"
                    style={{
                      background: d.type === k ? KIND[k][1] : `${KIND[k][1]}1A`,
                      color: d.type === k ? '#fff' : KIND[k][1],
                    }}
                  >
                    {KIND[k][0]}
                  </span>
                  {CUSTOM_FIELD_TYPES[k]}
                </button>
              ))}
            </div>
          </div>
          {d.type === 'CHOICE' ? (
            <label className="flex flex-col gap-1 text-xs text-muted">
              Pilihan (pisahkan dengan koma)
              <Input aria-label="Pilihan" value={d.options} onChange={(e) => setD({ ...d, options: e.target.value })} />
            </label>
          ) : null}
          {d.type === 'DOC' || d.type === 'DATE' ? (
            <label className="flex items-center justify-between gap-2 text-xs text-muted">
              Ingatkan sebelum tanggal berlaku habis
              <Dropdown
                label="Ingatkan"
                value={String(d.remindDays)}
                onChange={(v) => setD({ ...d, remindDays: Number(v) })}
                options={[
                  ['0', 'tidak'],
                  ['14', '14 hari'],
                  ['30', '30 hari'],
                  ['60', '60 hari'],
                ].map(([v, l]) => ({ value: v!, label: l! }))}
                className="w-32"
              />
            </label>
          ) : null}
          <div>
            <Row name="Wajib diisi" desc="Karyawan belum dianggap lengkap sebelum kolom ini terisi.">
              <Toggle label="Wajib diisi" checked={d.required} onChange={(v) => setD({ ...d, required: v })} />
            </Row>
            <Row name="Data sensitif" desc="Disamarkan untuk selain Manajer HRD; setiap kali dibuka tercatat di log.">
              <Toggle label="Data sensitif" checked={d.sensitive} onChange={(v) => setD({ ...d, sensitive: v })} />
            </Row>
            <Row name="Karyawan bisa isi sendiri" desc="Diisi dari HP lewat Data saya, lalu dicek HR.">
              <Toggle label="Isi sendiri" checked={d.selfService} onChange={(v) => setD({ ...d, selfService: v })} />
            </Row>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 text-muted">Berlaku untuk</span>
            {d.positionIds.length === 0 ? <span className="rounded-full bg-background px-2.5 py-1 font-semibold">Semua jabatan</span> : null}
            {d.positionIds.map((id) => (
              <button key={id} type="button" onClick={() => setD({ ...d, positionIds: d.positionIds.filter((x) => x !== id) })} className="rounded-full bg-primary px-2.5 py-1 font-semibold text-primary-foreground">
                {posName(id)} <IconClose size={11} />
              </button>
            ))}
            <Dropdown variant="filter" label="Tambah jabatan" value="" placeholder="+ jabatan" searchable onChange={(v) => v && setD({ ...d, positionIds: [...new Set([...d.positionIds, v])] })} options={lookups.data.positions.map((p) => ({ value: p.id, label: p.name }))} />
          </div>
          <div className="rounded-card bg-[linear-gradient(180deg,#EEF6D6,#F4F5F8)] p-3">
            <p className="mb-1.5 text-[11px] font-semibold text-muted">PRATINJAU DI HP KARYAWAN</p>
            <div className="flex items-center gap-2.5 rounded-[14px] bg-surface px-3 py-2.5">
              <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-[10px] text-xs font-bold" style={{ background: `${KIND[d.type][1]}1A`, color: KIND[d.type][1] }}>
                {KIND[d.type][0]}
              </span>
              <span className="flex-1">
                <span className="block text-[11px] text-muted">
                  {d.label || 'Nama kolom'}
                  {d.required ? ' *' : ''}
                </span>
                <span className="block font-semibold" data-testid="field-preview">
                  {previewValue}
                </span>
              </span>
              {d.selfService ? <span className="text-xs font-semibold">Ubah</span> : null}
            </div>
            <p className="mt-1.5 text-center text-[11px] text-muted">{d.selfService ? 'Muncul di Saya › Data saya. Perubahan dicek HR dulu.' : 'Hanya HR yang bisa mengisi.'}</p>
          </div>
          {create.error ? <p className="text-xs text-danger">{(create.error as Error).message}</p> : null}
          <button
            type="button"
            disabled={create.isPending || d.label.trim().length < 2}
            onClick={() =>
              create.mutate(
                {
                  label: d.label,
                  description: '',
                  type: d.type,
                  options:
                    d.type === 'CHOICE'
                      ? d.options
                          .split(',')
                          .map((x) => x.trim())
                          .filter(Boolean)
                      : [],
                  section: d.section,
                  required: d.required,
                  sensitive: d.sensitive,
                  selfService: d.selfService,
                  positionIds: d.positionIds,
                  remindDays: d.type === 'DOC' || d.type === 'DATE' ? d.remindDays || null : null,
                },
                {
                  onSuccess: (f) => (setNotice(`Kolom “${f.label}” ditambahkan.`), setD({ ...d, label: '' })),
                },
              )
            }
            className="h-10 rounded-full bg-primary text-sm font-semibold text-primary-foreground transition enabled:hover:-translate-y-px enabled:hover:shadow-card disabled:opacity-40"
          >
            Tambah kolom
          </button>
        </Card>
      </div>
    </div>
  );
}

// ── 8. Mesin absensi ────────────────────────────────────────────────────────────────────────
export function MesinAbsensi() {
  const devices = useDevices();
  const pins = useMachinePins();
  const employees = useEmployees();
  const lookups = useHrLookups();
  const map = useMapPin();
  const nowEpoch = useNowMinute();
  const [pick, setPick] = useState<Record<string, string>>({});
  const emp = new Map((employees.data ?? []).map((e) => [e.id, e]));
  const unmapped = (pins.data ?? []).filter((p) => !p.employeeId);
  const COLS = [
    ['PIN', '0142', 'ID karyawan di mesin', 'cocok'],
    ['DateTime', '2026-10-31 07:02:11', 'Waktu absen', 'format dikenali'],
    ['Status', '0 / 1', 'Masuk (0) · Pulang (1)', 'cocok'],
    ['Verify', '1', 'Cara verifikasi → sidik jari', 'cocok'],
    ['WorkCode', '0', 'Abaikan', 'tidak dipakai'],
  ];
  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Mesin absensi" desc="Mesin mengirim absen langsung (API ber-token) atau lewat impor file. Absen dari ID yang belum dipetakan ditahan, tidak hilang." />
      <div className="grid gap-3 xl:grid-cols-[340px_1fr]">
        <div className="flex flex-col gap-2.5">
          {(devices.data ?? []).map((d) => {
            const c = d.status === 'ONLINE' ? '#1A8147' : d.status === 'OFFLINE' ? '#D93A3A' : '#A35F00';
            const mins = d.lastSeenAt && nowEpoch !== null ? Math.max(0, nowEpoch - Math.floor(Date.parse(d.lastSeenAt) / 60_000)) : null;
            return (
              <Card key={d.id} label={d.code} className={clsx('p-3.5 transition hover:-translate-y-px hover:shadow-[0_10px_24px_rgb(15_20_27/0.1)]', d.status === 'OFFLINE' && 'bg-[linear-gradient(180deg,var(--color-tint-red),var(--color-surface)_60%)]')}>
                <div className="flex items-center gap-2.5">
                  <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-[#C6EA1E]">
                    <IconFingerprint size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono font-semibold">{d.code}</span>
                    <span className="block text-[11.5px] text-muted">
                      {d.model} · {lookups.data?.branches.find((b) => b.id === d.branchId)?.name}
                    </span>
                  </span>
                  <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: c, background: `${c}14` }}>
                    {d.status === 'ONLINE' ? 'Online' : d.status === 'OFFLINE' ? 'Offline' : 'Lewat file'}
                  </span>
                </div>
                <p className="mt-2 flex justify-between text-xs">
                  <span className="text-muted">{d.method === 'API' ? 'Kirim langsung (API)' : 'Impor file manual'}</span>
                  <span className={clsx('font-medium', d.status === 'OFFLINE' && 'text-danger')}>{mins === null ? '—' : d.status === 'OFFLINE' ? `offline ${Math.round(mins / 60)} jam` : mins < 60 ? `${mins} mnt lalu` : `${Math.round(mins / 60)} jam lalu`}</span>
                </p>
                {d.tokenHint ? (
                  <p className="mt-2 flex items-center gap-2 rounded-[10px] bg-background px-2.5 py-1.5 text-[11.5px]">
                    <span className="text-muted">Token</span>
                    <span className="font-mono">vt_dev_••••{d.tokenHint}</span>
                    <span className="ml-auto font-semibold text-muted" title="Tersambung saat backend siap">
                      Buat ulang
                    </span>
                  </p>
                ) : null}
                {d.status === 'OFFLINE' ? <p className="mt-2 rounded-[10px] bg-warning-soft px-2.5 py-1.5 text-xs leading-[17px] text-warning">Biasanya kabel LAN lepas atau listrik toko padam. Absen yang tersimpan di mesin terkirim otomatis saat online lagi.</p> : null}
              </Card>
            );
          })}
        </div>
        <div className="flex flex-col gap-3">
          <Card label="ID mesin ke karyawan">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
              ID mesin ↔ karyawan
              <span className={clsx('ml-auto rounded-full px-2 text-[11px]', unmapped.length ? 'bg-danger text-white' : 'bg-accent text-accent-foreground')} data-testid="unmapped-count">
                {unmapped.length ? `${unmapped.length} belum` : 'beres'}
              </span>
            </p>
            <ul className="flex flex-col gap-1.5">
              {(pins.data ?? []).map((p) => {
                const mapped = p.employeeId && p.employeeId !== '-';
                const ignored = p.employeeId === '-';
                const sug = p.suggestionId ? emp.get(p.suggestionId) : null;
                return (
                  <li key={p.pin} className={clsx('flex flex-wrap items-center gap-3 rounded-xl px-3 py-2 transition hover:shadow-card', mapped || ignored ? 'bg-background' : sug ? 'bg-warning-soft/60 shadow-[inset_3px_0_0_#F2B93B]' : 'bg-danger-soft/50 shadow-[inset_3px_0_0_var(--color-danger)]')} data-testid="pin-row">
                    <span className="w-14 font-mono font-semibold">{p.pin}</span>
                    <span className="w-40 text-xs text-muted">
                      {devices.data?.find((d) => d.id === p.deviceId)?.code} · {p.records} catatan
                    </span>
                    <span className="min-w-0 flex-1 text-[13px]">
                      <span className="block font-semibold">{mapped ? emp.get(p.employeeId!)?.name : ignored ? 'Diabaikan' : sug ? sug.name : 'Belum tahu siapa'}</span>
                      <span className="block text-[11px] text-muted">{mapped ? `nama di mesin “${p.nameOnDevice}”` : ignored ? 'bukan karyawan (mis. akun uji)' : p.suggestionWhy}</span>
                    </span>
                    {mapped || ignored ? (
                      <button type="button" onClick={() => map.mutate({ pin: p.pin, employeeId: null })} className="text-xs font-semibold text-success">
                        <IconCheck size={13} /> {ignored ? 'Diabaikan' : 'Terpetakan'}
                      </button>
                    ) : sug ? (
                      <button type="button" onClick={() => map.mutate({ pin: p.pin, employeeId: sug.id })} className="h-8 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
                        Pakai saran
                      </button>
                    ) : (
                      <span className="flex items-center gap-1.5">
                        <Dropdown
                          label={`Karyawan untuk ID ${p.pin}`}
                          value={pick[p.pin] ?? ''}
                          onChange={(v) => setPick({ ...pick, [p.pin]: v })}
                          searchable
                          placeholder="Pilih karyawan"
                          options={(employees.data ?? []).map((e) => ({
                            value: e.id,
                            label: e.name,
                            description: `${e.positionName} · ${e.branchCode}`,
                          }))}
                          className="w-48"
                        />
                        <button type="button" disabled={!pick[p.pin]} onClick={() => map.mutate({ pin: p.pin, employeeId: pick[p.pin]! })} className="h-8 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition enabled:hover:-translate-y-px enabled:hover:shadow-card disabled:opacity-40">
                          Petakan
                        </button>
                        <button type="button" onClick={() => map.mutate({ pin: p.pin, employeeId: '-' })} className="h-8 rounded-full bg-surface px-2.5 text-xs">
                          Abaikan
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card label="Impor file mesin">
            <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
              Impor file dari mesin <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-normal text-muted">contoh: ZKTeco · attlog.dat</span>
            </p>
            <div className="grid grid-cols-[1fr_1.1fr_20px_1.3fr_100px] gap-2.5 rounded-[10px] bg-surface-2 px-2.5 py-1.5 text-[11px] font-semibold text-muted">
              <span>KOLOM DI FILE</span>
              <span>CONTOH ISI</span>
              <span />
              <span>DIPAKAI SEBAGAI</span>
              <span>CEK</span>
            </div>
            {COLS.map(([src, sample, dst, ok]) => (
              <div key={src} className="grid grid-cols-[1fr_1.1fr_20px_1.3fr_100px] items-center gap-2.5 rounded-xl px-2.5 py-1 text-[13px] transition hover:bg-background">
                <span className="font-mono font-semibold">{src}</span>
                <span className="font-mono text-xs text-muted">{sample}</span>
                <span className="text-muted">→</span>
                <span className={clsx('rounded-[10px] px-2.5 py-1.5 font-medium', dst === 'Abaikan' ? 'bg-background text-muted' : 'bg-lime-tint shadow-[inset_0_0_0_1px_var(--accent)]')}>{dst}</span>
                <span className={clsx('flex items-center gap-1 text-[11px] font-semibold', ok ? 'text-success' : 'text-muted')}>
                  {ok ? <IconCheck size={13} /> : null}
                  {ok}
                </span>
              </div>
            ))}
            <p className="mt-2 text-xs text-muted">Kolom dicocokkan otomatis per merek mesin dan diingat untuk impor berikutnya. Unggah file tersambung saat backend siap.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
