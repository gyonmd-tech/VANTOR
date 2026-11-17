import type { WorkspaceId } from './workspaces';

/**
 * Company modules (ADR-037, extended by ADR-039). A module switched off disappears from workspaces,
 * menus, the AI assistant and the 3D office; its data stays. `requires`: modules that must stay on
 * while this one is on (so they cannot be switched off underneath it).
 */
export type ModuleId = 'gudang' | 'purchasing' | 'penjualan' | 'distribusi' | 'toko' | 'kasir' | 'keuangan' | 'analitik' | 'kantor' | 'asisten' | 'hrd' | 'absensi';
export type ModuleGroup = 'operasional' | 'uang-orang' | 'wawasan';
export type ModuleDef = {
  id: ModuleId;
  name: string;
  description: string;
  color: string;
  group: ModuleGroup;
  requires: ModuleId[];
  workspaces: WorkspaceId[];
  /** Shown with a "Baru" badge on Administrasi › Modul. */
  isNew?: boolean;
};

export const MODULE_GROUPS: Record<ModuleGroup, { name: string; description: string }> = {
  operasional: { name: 'Operasional', description: 'barang mengalir dari supplier ke pelanggan' },
  'uang-orang': { name: 'Uang & orang', description: 'pembukuan, karyawan, dan absensi' },
  wawasan: { name: 'Wawasan & AI', description: 'opsional, bisa dicoba kapan saja' },
};

export const MODULES: ModuleDef[] = [
  { id: 'gudang', name: 'Gudang', description: 'Stok & perpindahan barang', color: '#1F7A4D', group: 'operasional', requires: [], workspaces: ['gudang'] },
  { id: 'purchasing', name: 'Purchasing', description: 'Pesan ke supplier sampai dibayar', color: '#C2410C', group: 'operasional', requires: ['gudang', 'keuangan'], workspaces: ['purchasing'] },
  { id: 'penjualan', name: 'Penjualan grosir', description: 'Pesanan, faktur, penagihan', color: '#2F5BD3', group: 'operasional', requires: ['gudang', 'keuangan'], workspaces: ['penjualan'] },
  { id: 'distribusi', name: 'Distribusi', description: 'Muat, kirim, setor COD', color: '#B42318', group: 'operasional', requires: ['penjualan'], workspaces: ['distribusi'] },
  { id: 'toko', name: 'Toko', description: 'Laci kasir dan uang toko', color: '#7DB213', group: 'operasional', requires: ['kasir', 'gudang'], workspaces: ['toko'] },
  { id: 'kasir', name: 'Kasir', description: 'Layar jualan di terminal', color: '#0F141B', group: 'operasional', requires: ['gudang'], workspaces: ['kasir'] },
  { id: 'keuangan', name: 'Keuangan', description: 'Jurnal, kas & bank, tutup buku', color: '#6447B5', group: 'uang-orang', requires: [], workspaces: ['keuangan'] },
  { id: 'hrd', name: 'HRD', description: 'Karyawan, jadwal, kehadiran, cuti & lembur', color: '#A16207', group: 'uang-orang', requires: [], workspaces: ['hrd'], isNew: true },
  { id: 'absensi', name: 'Absensi', description: 'Absen dari HP & mesin, ajukan cuti dan lembur', color: '#4D7C0F', group: 'uang-orang', requires: ['hrd'], workspaces: ['absensi'], isNew: true },
  { id: 'analitik', name: 'Analitik', description: 'Tren dan kinerja', color: '#0F766E', group: 'wawasan', requires: [], workspaces: ['analitik'] },
  { id: 'asisten', name: 'Asisten AI', description: 'Tanya data perusahaan', color: '#4338CA', group: 'wawasan', requires: [], workspaces: ['asisten'] },
  { id: 'kantor', name: 'Kantor 3D', description: 'Perusahaan sebagai kantor 3D', color: '#0E7490', group: 'wawasan', requires: [], workspaces: ['kantor'] },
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
