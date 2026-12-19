import { z } from 'zod';
import { P } from './permissions';

/**
 * Workspaces (ADR-032): the sidebar and the home page follow the kind of work a person is doing.
 * A workspace is display only — every endpoint still checks its own permission (DP-R05).
 * `opens`: any one of these permissions makes the workspace available; `paths`: the URL prefixes
 * that belong to it (the active workspace follows the page you open).
 */
export type WorkspaceIcon = 'box' | 'cart' | 'doc' | 'truck' | 'store' | 'pos' | 'book' | 'trend' | 'gear' | 'office' | 'chat' | 'people' | 'clock';
export type WorkspaceDef = {
  id: WorkspaceId;
  name: string;
  short: string;
  description: string;
  color: string;
  /** Text on the card color (the lime card is light). */
  ink: '#FFFFFF' | '#0F141B';
  icon: WorkspaceIcon;
  home: string;
  /** Per-permission homes, first held wins (else `home`): for workspaces whose pages each need their own permission. */
  homes?: [permission: string, href: string][];
  opens: string[];
  paths: string[];
  /**
   * Counted when choosing where to land after signing in (ADR-032 §4). A workspace everyone has
   * (Asisten AI) is not — a cashier still lands on the register (M9b Q5).
   */
  landing?: false;
};

export const WORKSPACE_IDS = ['gudang', 'purchasing', 'penjualan', 'distribusi', 'toko', 'kasir', 'keuangan', 'analitik', 'kantor', 'asisten', 'hrd', 'absensi', 'admin'] as const;
export type WorkspaceId = (typeof WORKSPACE_IDS)[number];

export const WORKSPACES: WorkspaceDef[] = [
  { id: 'gudang', name: 'Gudang', short: 'Gudang', description: 'Atur stok dan perpindahan barang antar gudang & toko', color: '#1F7A4D', ink: '#FFFFFF', icon: 'box', home: '/inventory', opens: [P.transfer.request, P.transfer.manage, P.count.manage, P.adjustment.create], paths: ['/inventory', '/products', '/distribution/pick-lists'] },
  { id: 'purchasing', name: 'Purchasing', short: 'Purchasing', description: 'Pesan barang ke supplier sampai tagihannya dibayar', color: '#C2410C', ink: '#FFFFFF', icon: 'cart', home: '/purchasing/orders', opens: [P.purchaseOrder.view], paths: ['/purchasing'] },
  { id: 'penjualan', name: 'Penjualan grosir', short: 'Penjualan', description: 'Pesanan pelanggan grosir, faktur, dan penagihan', color: '#2F5BD3', ink: '#FFFFFF', icon: 'doc', home: '/sales/orders', opens: [P.salesOrder.view], paths: ['/sales'] },
  { id: 'distribusi', name: 'Distribusi', short: 'Distribusi', description: 'Antar barang ke pelanggan: muat, kirim, setor COD', color: '#B42318', ink: '#FFFFFF', icon: 'truck', home: '/distribution/trips', opens: [P.trip.view], paths: ['/distribution'] },
  { id: 'toko', name: 'Toko', short: 'Toko', description: 'Pantau toko: kasir, laci, dan uang toko', color: '#C6EA1E', ink: '#0F141B', icon: 'store', home: '/store/sessions', opens: [P.posReport.view], paths: ['/store'] },
  { id: 'kasir', name: 'Kasir', short: 'Kasir', description: 'Layar jualan di terminal toko', color: '#0F141B', ink: '#FFFFFF', icon: 'pos', home: '/pos', opens: [P.posSale.create], paths: ['/pos'] },
  { id: 'keuangan', name: 'Keuangan', short: 'Keuangan', description: 'Jurnal, kas & bank, dan tutup buku bulanan', color: '#6447B5', ink: '#FFFFFF', icon: 'book', home: '/accounting/payables', homes: [[P.ap.view, '/accounting/payables'], [P.accReport.view, '/accounting/journals']], opens: [P.ap.view, P.accReport.view], paths: ['/accounting'] },
  { id: 'analitik', name: 'Analitik', short: 'Analitik', description: 'Tren penjualan, stok, piutang, dan kinerja', color: '#0F766E', ink: '#FFFFFF', icon: 'trend', home: '/analytics/sales', homes: [[P.analytics.sales, '/analytics/sales'], [P.analytics.stock, '/analytics/stock'], [P.analytics.finance, '/analytics/finance'], [P.analytics.store, '/analytics/store'], [P.analytics.delivery, '/analytics/delivery']], opens: [P.analytics.sales, P.analytics.stock, P.analytics.finance, P.analytics.store, P.analytics.delivery], paths: ['/analytics'] },
  { id: 'kantor', name: 'Kantor 3D', short: 'Kantor 3D', description: 'Lihat perusahaan bekerja: putar ulang hari atau pantau langsung', color: '#0E7490', ink: '#FFFFFF', icon: 'office', home: '/office', opens: [P.office.view], paths: ['/office'] },
  { id: 'asisten', name: 'Asisten AI', short: 'Asisten AI', description: 'Tanya data perusahaan: penjualan, stok, piutang, dokumen', color: '#4338CA', ink: '#FFFFFF', icon: 'chat', home: '/assistant', opens: [P.assistant.use], paths: ['/assistant'], landing: false },
  { id: 'hrd', name: 'HRD', short: 'HRD', description: 'Karyawan, organisasi, jadwal, kehadiran, cuti & lembur', color: '#A16207', ink: '#FFFFFF', icon: 'people', home: '/hrd', homes: [[P.hr.view, '/hrd'], [P.hr.attendance, '/hrd/kehadiran'], [P.hr.decide, '/hrd/cuti']], opens: [P.hr.view, P.hr.attendance, P.hr.decide], paths: ['/hrd'] },
  { id: 'absensi', name: 'Absensi', short: 'Absensi', description: 'Absen, jadwal, dan pengajuan kamu — paling enak dari HP', color: '#4D7C0F', ink: '#FFFFFF', icon: 'clock', home: '/absensi', opens: [P.attendance.self, P.attendance.team], paths: ['/absensi'] },
  { id: 'admin', name: 'Administrasi', short: 'Admin', description: 'Pengguna, hak akses, dan pengaturan', color: '#BE185D', ink: '#FFFFFF', icon: 'gear', home: '/admin', opens: [P.system.view, P.user.view, P.setting.view, P.branch.view], paths: ['/admin'] },
];

/** Workspaces a person may open (pure; used by the API and the web), `home` set to the first page they may see. */
export function workspacesFor(permissions: Iterable<string>): WorkspaceDef[] {
  const has = new Set(permissions);
  return WORKSPACES.filter((w) => w.opens.some((p) => has.has(p))).map((w) => {
    const home = w.homes?.find(([p]) => has.has(p))?.[1];
    return home && home !== w.home ? { ...w, home } : w;
  });
}

/** The workspace a path belongs to (longest matching prefix), or null for shared pages. */
export function workspaceOfPath(path: string): WorkspaceId | null {
  let best: { id: WorkspaceId; len: number } | null = null;
  for (const w of WORKSPACES) {
    for (const p of w.paths) {
      if ((path === p || path.startsWith(`${p}/`)) && (!best || p.length > best.len)) best = { id: w.id, len: p.length };
    }
  }
  return best?.id ?? null;
}

/**
 * Where to go after signing in (ADR-032 §4): an explicit `next` wins; one workspace → it; several and
 * "open the last one" with a still-allowed last workspace → it; otherwise the workspace picker.
 */
export function landingAfterLogin(o: { next: string | null; permissions: Iterable<string>; lastWorkspace: string | null; openLast: boolean }): string {
  if (o.next && o.next.startsWith('/') && !o.next.startsWith('//') && o.next !== '/start') return o.next;
  const all = workspacesFor(o.permissions);
  const ws = all.filter((w) => w.landing !== false);
  if (ws.length === 0) return all[0]?.home ?? '/account';
  if (ws.length === 1) return ws[0]!.home;
  const last = ws.find((w) => w.id === o.lastWorkspace);
  return o.openLast && last ? last.home : '/start';
}

export const workspacePrefSchema = z.object({
  lastWorkspace: z.enum(WORKSPACE_IDS).nullable().optional(),
  openLastOnLogin: z.boolean().optional(),
});
export type WorkspacePrefInput = z.input<typeof workspacePrefSchema>;
export type WorkspacePrefDto = { lastWorkspace: WorkspaceId | null; openLastOnLogin: boolean };
