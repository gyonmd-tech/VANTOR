import { z } from 'zod';
import type { WorkspaceId } from './workspaces';

/**
 * Company modules (ADR-037, extended by ADR-039). A module switched off disappears from workspaces,
 * menus, the AI assistant and the 3D office; its data stays. `requires`: modules that must stay on
 * while this one is on (so they cannot be switched off underneath it).
 */
export type ModuleId = 'gudang' | 'purchasing' | 'penjualan' | 'distribusi' | 'toko' | 'kasir' | 'keuangan' | 'analitik' | 'kantor' | 'asisten' | 'hrd' | 'absensi' | 'penggajian';
export type ModuleGroup = 'operasional' | 'uang-orang' | 'wawasan';
export type ModuleDef = {
  id: ModuleId;
  name: string;
  description: string;
  color: string;
  group: ModuleGroup;
  requires: ModuleId[];
  workspaces: WorkspaceId[];
  /** Permission key prefixes this module owns (ADR-037 §1); keys owned by no module are platform. */
  prefixes: string[];
  /** Shown with a "Baru" badge on Administrasi › Modul. */
  isNew?: boolean;
};

export const MODULE_GROUPS: Record<ModuleGroup, { name: string; description: string }> = {
  operasional: { name: 'Operasional', description: 'barang mengalir dari supplier ke pelanggan' },
  'uang-orang': { name: 'Uang & orang', description: 'pembukuan, karyawan, dan absensi' },
  wawasan: { name: 'Wawasan & AI', description: 'opsional, bisa dicoba kapan saja' },
};

export const MODULES: ModuleDef[] = [
  { id: 'gudang', name: 'Gudang', description: 'Stok & perpindahan barang', color: '#1F7A4D', group: 'operasional', requires: [], prefixes: ['inventory.'], workspaces: ['gudang'] },
  { id: 'purchasing', name: 'Purchasing', description: 'Pesan ke supplier sampai dibayar', color: '#C2410C', group: 'operasional', requires: ['gudang', 'keuangan'], prefixes: ['purchasing.'], workspaces: ['purchasing'] },
  { id: 'penjualan', name: 'Penjualan grosir', description: 'Pesanan, faktur, penagihan', color: '#2F5BD3', group: 'operasional', requires: ['gudang', 'keuangan'], prefixes: ['sales.'], workspaces: ['penjualan'] },
  { id: 'distribusi', name: 'Distribusi', description: 'Muat, kirim, setor COD', color: '#B42318', group: 'operasional', requires: ['penjualan'], prefixes: ['distribution.'], workspaces: ['distribusi'] },
  { id: 'toko', name: 'Toko', description: 'Laci kasir dan uang toko', color: '#7DB213', group: 'operasional', requires: ['kasir', 'gudang'], prefixes: ['pos.cash.', 'pos.report.', 'pos.settlement.', 'pos.provider.'], workspaces: ['toko'] },
  { id: 'kasir', name: 'Kasir', description: 'Layar jualan di terminal', color: '#0F141B', group: 'operasional', requires: ['gudang'], prefixes: ['pos.sale.', 'pos.session.', 'pos.override.', 'pos.terminal.'], workspaces: ['kasir'] },
  { id: 'keuangan', name: 'Keuangan', description: 'Jurnal, kas & bank, tutup buku', color: '#6447B5', group: 'uang-orang', requires: [], prefixes: ['accounting.'], workspaces: ['keuangan'] },
  { id: 'hrd', name: 'HRD', description: 'Karyawan, jadwal, kehadiran, cuti & lembur', color: '#A16207', group: 'uang-orang', requires: [], prefixes: ['hr.'], workspaces: ['hrd'], isNew: true },
  { id: 'absensi', name: 'Absensi', description: 'Absen dari HP & mesin, ajukan cuti dan lembur', color: '#4D7C0F', group: 'uang-orang', requires: ['hrd'], prefixes: ['attendance.'], workspaces: ['absensi'], isNew: true },
  { id: 'penggajian', name: 'Penggajian', description: 'Gaji, BPJS, PPh 21, slip & pembayaran', color: '#3F6212', group: 'uang-orang', requires: ['hrd', 'keuangan'], prefixes: ['payroll.'], workspaces: [], isNew: true },
  { id: 'analitik', name: 'Analitik', description: 'Tren dan kinerja', color: '#0F766E', group: 'wawasan', requires: [], prefixes: ['analytics.'], workspaces: ['analitik'] },
  { id: 'asisten', name: 'Asisten AI', description: 'Tanya data perusahaan', color: '#4338CA', group: 'wawasan', requires: [], prefixes: ['assistant.'], workspaces: ['asisten'] },
  { id: 'kantor', name: 'Kantor 3D', description: 'Perusahaan sebagai kantor 3D', color: '#0E7490', group: 'wawasan', requires: [], prefixes: ['office.'], workspaces: ['kantor'] },
];

export const MODULE_BY_ID = Object.fromEntries(MODULES.map((m) => [m.id, m])) as Record<ModuleId, ModuleDef>;

/** Modules that are on and need `id` (it cannot be switched off while any of these is on). */
export function activeDependents(id: ModuleId, isOn: (m: ModuleId) => boolean): ModuleId[] {
  return MODULES.filter((m) => m.requires.includes(id) && isOn(m.id)).map((m) => m.id);
}

/** Modules `id` needs that are off (it cannot be switched on until these are on). */
export function missingRequirements(id: ModuleId, isOn: (m: ModuleId) => boolean): ModuleId[] {
  return MODULE_BY_ID[id].requires.filter((r) => !isOn(r));
}

/** The module that owns a permission key, or null for platform keys (always on). */
export function moduleOfPermission(key: string): ModuleId | null {
  return MODULES.find((m) => m.prefixes.some((p) => key.startsWith(p)))?.id ?? null;
}

/** ADR-037 §3: effective permissions = the role's permissions minus those of modules that are off. */
export function effectivePermissions(permissions: readonly string[], isOn: (m: ModuleId) => boolean): string[] {
  return permissions.filter((k) => {
    const m = moduleOfPermission(k);
    return m === null || isOn(m);
  });
}

// ── Company module switch, server side (ADR-037 §2–4, M10 B1) ─────────────────────────────

export const MODULE_IDS = MODULES.map((m) => m.id) as [ModuleId, ...ModuleId[]];
export const moduleIdSchema = z.enum(MODULE_IDS);
/** Turn some modules on and others off in one change (e.g. HRD + Absensi together). */
export const setModulesSchema = z
  .object({ on: z.array(moduleIdSchema).max(MODULE_IDS.length).default([]), off: z.array(moduleIdSchema).max(MODULE_IDS.length).default([]) })
  .refine((v) => !v.on.some((m) => v.off.includes(m)), { message: 'Modul yang sama tidak bisa dinyalakan dan dimatikan sekaligus.', path: ['on'] })
  .refine((v) => v.on.length + v.off.length > 0, { message: 'Pilih modul yang diubah.', path: ['on'] });
export type SetModulesInput = z.input<typeof setModulesSchema>;
export type CompanyModuleDto = { id: ModuleId; enabled: boolean; changedAt: string | null; changedBy: string | null };
export type ModuleChangeDto = { module: ModuleId; enabled: boolean; at: string; by: string | null };
export type CompanyModulesDto = { modules: CompanyModuleDto[]; history: ModuleChangeDto[] };

const names = (ids: readonly ModuleId[]) => ids.map((i) => MODULE_BY_ID[i].name).join(', ');

/**
 * Apply a change to the set of modules that are off. Refused (ADR-037 §4) when a module that stays
 * on would lose something it needs — the message names both, so the person knows what to do.
 */
export function applyModuleChange(off: readonly ModuleId[], turnOn: readonly ModuleId[], turnOff: readonly ModuleId[]): { off: ModuleId[] } | { error: string } {
  const next = new Set(off);
  for (const m of turnOn) next.delete(m);
  for (const m of turnOff) next.add(m);
  const isOn = (m: ModuleId) => !next.has(m);
  for (const m of MODULES) {
    if (!isOn(m.id)) continue;
    const missing = m.requires.filter((r) => !isOn(r));
    if (!missing.length) continue;
    return turnOn.includes(m.id)
      ? { error: `${m.name} butuh ${names(missing)}. Nyalakan ${names(missing)} juga.` }
      : { error: `${names(missing)} tidak bisa dimatikan selama ${m.name} menyala. Matikan ${m.name} dulu, atau matikan keduanya sekaligus.` };
  }
  return { off: MODULE_IDS.filter((m) => next.has(m)) };
}
