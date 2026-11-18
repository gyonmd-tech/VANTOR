'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useDevices, useHrLookups, useHrSettings, useMachinePins } from '../../data';
import { PreviewBanner } from '../../ui';
import { KolomTambahan, MesinAbsensi } from './fields-devices';
import { AksesSensitif, AlurPersetujuan, AturanAbsen, AturanLembur, JenisCuti, KalenderLibur, ShiftPola } from './sections';

const SECTIONS = [
  { key: 'jenis-cuti', icon: '📅', name: 'Jenis cuti & izin', C: JenisCuti },
  { key: 'aturan-absen', icon: '📍', name: 'Aturan absen', C: AturanAbsen },
  { key: 'kalender-libur', icon: '🎌', name: 'Kalender libur', C: KalenderLibur },
  { key: 'shift', icon: '🕑', name: 'Shift & pola kerja', C: ShiftPola },
  { key: 'lembur', icon: '⏱', name: 'Lembur', C: AturanLembur },
  { key: 'persetujuan', icon: '✓', name: 'Alur persetujuan', C: AlurPersetujuan },
  { key: 'kolom', icon: '▤', name: 'Kolom tambahan', C: KolomTambahan },
  { key: 'mesin', icon: '⌗', name: 'Mesin absensi', C: MesinAbsensi },
  { key: 'akses', icon: '🔒', name: 'Akses data sensitif', C: AksesSensitif },
] as const;

export function PengaturanView() {
  const params = useSearchParams();
  const key = params.get('bagian') ?? 'jenis-cuti';
  const active = SECTIONS.find((s) => s.key === key) ?? SECTIONS[0];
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
  const flag: Record<string, string | null> = { 'kalender-libur': nextYearEmpty ? `${y + 1} belum` : null, mesin: unmapped || offline ? String(unmapped + offline) : null };
  const C = active.C;
  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <nav aria-label="Bagian pengaturan" className="flex shrink-0 flex-col gap-1 lg:w-[236px]">
        <p className="text-xs text-muted">HRD › Pengaturan</p>
        <h1 className="mb-2 text-[22px] leading-[30px] font-semibold">Pengaturan HRD</h1>
        <div className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {SECTIONS.map((x) => (
            <Link key={x.key} href={`/hrd/pengaturan?bagian=${x.key}`} aria-current={x.key === active.key ? 'page' : undefined} className={clsx('flex shrink-0 items-center gap-2.5 rounded-[14px] px-2.5 py-2', x.key === active.key ? 'bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]' : 'hover:bg-surface/60')}>
              <span aria-hidden className={clsx('flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] text-sm', x.key === active.key ? 'bg-accent' : 'bg-surface-2')}>
                {x.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold whitespace-nowrap">{x.name}</span>
                <span className="hidden truncate text-[11px] text-muted lg:block">{sub[x.key]}</span>
              </span>
              {flag[x.key] ? <span className="rounded-full bg-danger-soft px-1.5 text-[10.5px] font-semibold whitespace-nowrap text-danger">{flag[x.key]}</span> : null}
            </Link>
          ))}
        </div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col gap-3 lg:pt-1">
        <div className="flex justify-end">
          <PreviewBanner />
        </div>
        <C />
      </div>
    </div>
  );
}
