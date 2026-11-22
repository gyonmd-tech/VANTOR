'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useDevices, useHrLookups, useHrSettings, useMachinePins } from '../../data';
import { PreviewBanner } from '../../ui';
import { KolomTambahan, MesinAbsensi } from './fields-devices';
import { AksesSensitif, AlurPersetujuan, AturanAbsen, AturanLembur, JenisCuti, KalenderLibur, ShiftPola } from './sections';
import { SectionMeta } from './shared';
import { IconAlertCircle, IconArrowRight, IconCalendar, IconCheckCircle, IconChevronRight, IconClock, IconColumns, IconFingerprint, IconLeave, IconMapPin, IconSearch, IconShield, IconTimer } from '@/components/icons';

const GROUPS = ['Cuti & waktu kerja', 'Absen & lembur', 'Data & keamanan'] as const;
const SECTIONS = [
  { key: 'jenis-cuti', group: 0, icon: IconLeave, name: 'Jenis cuti & izin', C: JenisCuti },
  { key: 'kalender-libur', group: 0, icon: IconCalendar, name: 'Kalender libur', C: KalenderLibur },
  { key: 'shift', group: 0, icon: IconClock, name: 'Shift & pola kerja', C: ShiftPola },
  { key: 'aturan-absen', group: 1, icon: IconMapPin, name: 'Aturan absen', C: AturanAbsen },
  { key: 'lembur', group: 1, icon: IconTimer, name: 'Lembur', C: AturanLembur },
  { key: 'mesin', group: 1, icon: IconFingerprint, name: 'Mesin absensi', C: MesinAbsensi },
  {
    key: 'persetujuan',
    group: 2,
    icon: IconCheckCircle,
    name: 'Alur persetujuan',
    C: AlurPersetujuan,
  },
  { key: 'kolom', group: 2, icon: IconColumns, name: 'Kolom tambahan', C: KolomTambahan },
  { key: 'akses', group: 2, icon: IconShield, name: 'Akses data sensitif', C: AksesSensitif },
] as const;

export function PengaturanView() {
  const params = useSearchParams();
  const key = params.get('bagian') ?? 'jenis-cuti';
  const active = SECTIONS.find((s) => s.key === key) ?? SECTIONS[0];
  const [q, setQ] = useState('');
  const lookups = useHrLookups();
  const settings = useHrSettings();
  const devices = useDevices();
  const pins = useMachinePins();
  const L = lookups.data;
  const s = settings.data;
  const y = Number(L?.today.slice(0, 4) ?? 0);
  const nextYearEmpty = !!L && !L.holidays.some((h) => h.date.startsWith(String(y + 1)) && !h.name.includes('perkiraan'));
  const offline = (devices.data ?? []).filter((d) => d.status === 'OFFLINE').length;
  const unmapped = (pins.data ?? []).filter((p) => !p.employeeId).length;
  const sub: Record<string, string> = {
    'jenis-cuti': L ? `${L.leaveTypes.filter((t) => t.active).length} jenis aktif · sesuai UU` : '',
    'aturan-absen': s ? `toleransi ${s.attendance.graceMinutes} mnt · radius ${L?.branches[1]?.radiusM ?? 100} m${s.attendance.requirePhoto ? ' · foto' : ''}` : '',
    'kalender-libur': L ? `${L.holidays.filter((h) => h.date.startsWith(String(y)) && h.kind === 'NASIONAL').length} libur nasional ${y}` : '',
    shift: L ? `${L.shifts.length} shift · 6 pola kerja` : '',
    lembur: s ? `maks ${s.overtime.maxPerDay} jam/hari · ${s.overtime.maxPerWeek} jam/minggu` : '',
    persetujuan: s ? `atasan → HR untuk cuti > ${s.approval.hrStepForLeaveOverDays} hari` : '',
    kolom: L ? `${L.customFields.filter((f) => !f.archived).length} kolom khusus perusahaan` : '',
    mesin: devices.data ? `${devices.data.length} mesin · ${offline} offline` : '',
    akses: 'siapa boleh lihat NIK, rekening',
  };
  const flag: Record<string, string | null> = {
    'kalender-libur': nextYearEmpty ? `${y + 1} belum` : null,
    mesin: unmapped || offline ? String(unmapped + offline) : null,
  };
  const issues = [nextYearEmpty ? { key: 'kalender-libur', text: `Kalender libur ${y + 1} belum diisi` } : null, offline ? { key: 'mesin', text: `${offline} mesin absensi offline` } : null, unmapped ? { key: 'mesin', text: `${unmapped} ID mesin belum dipasangkan` } : null].filter((x): x is { key: string; text: string } => !!x);
  const needle = q.trim().toLowerCase();
  const C = active.C;
  const ActiveIcon = active.icon;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <p className="text-xs text-muted">HRD › Pengaturan</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Pengaturan HRD</h1>
        </div>
        <PreviewBanner />
      </div>

      <div className={clsx('flex flex-wrap items-center gap-3 rounded-tile px-4 py-3', issues.length ? 'bg-warning-soft/70' : 'bg-success-soft/70')}>
        <span aria-hidden className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface', issues.length ? 'text-warning' : 'text-success')}>
          {issues.length ? <IconAlertCircle size={18} /> : <IconCheckCircle size={18} />}
        </span>
        <span className="min-w-0">
          <b className="block text-[13.5px]">{issues.length ? `${issues.length} hal perlu perhatian` : 'Semua pengaturan siap dipakai'}</b>
          <span className="block text-xs text-muted">{issues.length ? 'Selesaikan agar jadwal, absen, dan rekap tetap akurat.' : 'Tidak ada yang perlu dibereskan.'}</span>
        </span>
        <span className="flex flex-1 flex-wrap justify-end gap-1.5">
          {issues.map((x) => (
            <Link key={x.text} href={`/hrd/pengaturan?bagian=${x.key}`} className="group flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-xs font-semibold transition hover:-translate-y-px hover:shadow-card">
              {x.text}
              <IconArrowRight size={13} className="text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground" />
            </Link>
          ))}
        </span>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <nav aria-label="Bagian pengaturan" className="flex shrink-0 flex-col gap-2 rounded-tile bg-surface p-2.5 shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)] lg:sticky lg:top-3 lg:w-[268px]">
          <label className="flex h-10 items-center gap-2 rounded-full bg-background px-3.5 text-sm transition focus-within:bg-surface focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_45%,transparent)]">
            <IconSearch size={15} className="text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari pengaturan" aria-label="Cari pengaturan" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted focus-visible:outline-none" />
          </label>
          <div className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {GROUPS.map((g, gi) => {
              const items = SECTIONS.filter((x) => x.group === gi && (!needle || `${x.name} ${sub[x.key]}`.toLowerCase().includes(needle)));
              if (!items.length) return null;
              return (
                <div key={g} className="flex shrink-0 gap-1 lg:flex-col">
                  <p className="hidden px-2.5 pt-2.5 pb-1 text-[10.5px] font-semibold tracking-wide text-muted uppercase lg:block">{g}</p>
                  {items.map((x) => {
                    const on = x.key === active.key;
                    const Icon = x.icon;
                    return (
                      <Link key={x.key} href={`/hrd/pengaturan?bagian=${x.key}`} aria-current={on ? 'page' : undefined} className={clsx('group relative flex shrink-0 items-center gap-2.5 rounded-[14px] px-2.5 py-2 transition', on ? 'bg-primary text-primary-foreground shadow-card' : 'hover:bg-background')}>
                        <span aria-hidden className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition', on ? 'bg-accent text-accent-foreground' : 'bg-background text-foreground/70 group-hover:bg-surface group-hover:shadow-card')}>
                          <Icon size={16} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold whitespace-nowrap">{x.name}</span>
                          <span className={clsx('hidden truncate text-[11px] lg:block', on ? 'text-white/65' : 'text-muted')}>{sub[x.key]}</span>
                        </span>
                        {flag[x.key] ? <span className="rounded-full bg-danger px-1.5 text-[10.5px] font-semibold whitespace-nowrap text-white">{flag[x.key]}</span> : <IconChevronRight size={14} className={clsx('hidden shrink-0 transition lg:block', on ? 'text-white/60' : 'text-muted opacity-0 group-hover:translate-x-0.5 group-hover:opacity-100')} />}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
            {needle && !SECTIONS.some((x) => `${x.name} ${sub[x.key]}`.toLowerCase().includes(needle)) ? <p className="px-2.5 py-3 text-xs text-muted">Tidak ada pengaturan yang cocok.</p> : null}
          </div>
        </nav>
        <div key={active.key} className="flex min-w-0 flex-1 animate-[fadeIn_200ms_ease-out] flex-col gap-3">
          <SectionMeta.Provider value={{ icon: <ActiveIcon size={20} />, group: GROUPS[active.group] }}>
            <C />
          </SectionMeta.Provider>
        </div>
      </div>
    </div>
  );
}
