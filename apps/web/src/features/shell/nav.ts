'use client';

import { P } from '@vantor/contracts';
import { useHydrated, useMe } from '@/features/auth/use-me';
import { useApprovalCount } from '@/features/admin/api';
import { useActiveWorkspace } from '@/features/workspace/workspace';
import type { WorkspaceId } from '@vantor/contracts';

/** One page in the menu. `exact`: active only on that path (module landing pages). */
/** `module`: also hidden while that company module is switched off (for pages whose permission belongs to another module). */
export type NavLeaf = { href: string; label: string; perm?: string; exact?: boolean; caption?: string; module?: import('@vantor/contracts').ModuleId };
/** A sidebar entry: a page, a module with sub-pages, or a module not built yet. */
export type NavNode = {
  key: string;
  label: string;
  icon: IconName;
  href?: string;
  badge?: number;
  children?: NavLeaf[];
  soon?: string;
};
export type NavSection = { title?: string; items: NavNode[] };
export type IconName = 'dashboard' | 'check' | 'tag' | 'box' | 'cart' | 'calc' | 'book' | 'trend' | 'cube' | 'ai' | 'store' | 'truck' | 'pos' | 'settings' | 'user' | 'people' | 'clock';

export const INVENTORY_PAGES: NavLeaf[] = [
  { href: '/inventory', label: 'Stok', perm: P.stock.view, exact: true },
  { href: '/inventory/stock-card', label: 'Kartu stok', perm: P.stock.view },
  { href: '/inventory/transfers', label: 'Transfer', perm: P.stock.view },
  { href: '/inventory/counts', label: 'Stock opname', perm: P.stock.view },
  { href: '/inventory/adjustments', label: 'Penyesuaian', perm: P.stock.view },
  { href: '/inventory/exceptions', label: 'Pengecualian & ED', perm: P.stock.view },
  { href: '/inventory/reorder', label: 'Titik pesan ulang', perm: P.stock.view },
];

export const PURCHASING_PAGES: NavLeaf[] = [
  { href: '/purchasing/requests', label: 'Permintaan (PR)', perm: P.purchaseOrder.view },
  { href: '/purchasing/orders', label: 'Purchase order', perm: P.purchaseOrder.view },
  { href: '/purchasing/receipts', label: 'Penerimaan barang', perm: P.purchaseOrder.view },
  { href: '/purchasing/returns', label: 'Retur pembelian', perm: P.purchaseOrder.view },
  { href: '/purchasing/invoices', label: 'Tagihan supplier', perm: P.purchaseOrder.view },
  { href: '/purchasing/outstanding', label: 'PO outstanding', perm: P.purchaseOrder.view },
];

export const SALES_PAGES: NavLeaf[] = [
  { href: '/sales/orders', label: 'Sales order', perm: P.salesOrder.view, caption: 'Order' },
  { href: '/sales/deliveries', label: 'Surat jalan', perm: P.salesOrder.view, caption: 'Order' },
  { href: '/sales/invoices', label: 'Faktur', perm: P.salesOrder.view, caption: 'Order' },
  { href: '/sales/returns', label: 'Retur penjualan', perm: P.salesOrder.view, caption: 'Order' },
  { href: '/sales/receivables', label: 'Piutang & penagihan', perm: P.salesOrder.view, caption: 'Piutang' },
  { href: '/sales/deposits', label: 'Setoran salesman', perm: P.salesOrder.view, caption: 'Piutang' },
  { href: '/sales/promotions', label: 'Promo', perm: P.price.view, caption: 'Lainnya' },
  { href: '/sales/reports', label: 'Laporan penjualan', perm: P.ar.view, caption: 'Lainnya' },
];

export const DISTRIBUTION_PAGES: NavLeaf[] = [
  { href: '/distribution/pick-lists', label: 'Pick list', perm: P.picklist.view, caption: 'Gudang' },
  { href: '/distribution/trips', label: 'Trip pengiriman', perm: P.trip.view, caption: 'Pengiriman' },
  { href: '/distribution/fleet', label: 'Armada & kru', perm: P.trip.view, caption: 'Pengiriman' },
  { href: '/distribution/reports', label: 'Laporan distribusi', perm: P.distReport.view, caption: 'Lainnya' },
];

/** Store back-office (M7, spec m7 P1/P6/P8). */
export const STORE_PAGES: NavLeaf[] = [
  { href: '/store/sessions', label: 'Sesi kasir & struk', perm: P.posReport.view, caption: 'Kasir' },
  { href: '/store/money', label: 'Uang toko', perm: P.posReport.view, caption: 'Uang' },
  { href: '/store/reports', label: 'Laporan toko', perm: P.posReport.view, caption: 'Uang' },
  { href: '/store/terminals', label: 'Terminal & pembayaran', perm: P.posReport.view, caption: 'Pengaturan' },
];

export const ACCOUNTING_PAGES: NavLeaf[] = [
  { href: '/accounting/payables', label: 'Utang & jatuh tempo', perm: P.ap.view, caption: 'Utang' },
  { href: '/accounting/payments', label: 'Pembayaran supplier', perm: P.ap.view, caption: 'Utang' },
  { href: '/accounting/cash', label: 'Kas & bank', perm: P.ap.view, caption: 'Kas' },
  { href: '/accounting/journals', label: 'Jurnal', perm: P.accReport.view, caption: 'Buku besar' },
  { href: '/accounting/reports', label: 'Laporan keuangan', perm: P.accReport.view, caption: 'Buku besar' },
  { href: '/accounting/periods', label: 'Periode & tutup buku', perm: P.accReport.view, caption: 'Buku besar' },
  { href: '/accounting/coa', label: 'Daftar akun', perm: P.accReport.view, caption: 'Buku besar' },
];

/** Analitik (M8, ADR-031): one page per topic, each with its own permission. */
export const ANALYTICS_PAGES: NavLeaf[] = [
  { href: '/analytics/sales', label: 'Penjualan', perm: P.analytics.sales },
  { href: '/analytics/stock', label: 'Stok', perm: P.analytics.stock },
  { href: '/analytics/finance', label: 'Piutang & kas', perm: P.analytics.finance },
  { href: '/analytics/store', label: 'Toko & kasir', perm: P.analytics.store },
  { href: '/analytics/delivery', label: 'Pengiriman', perm: P.analytics.delivery },
];

/** M10 HRD (ADR-039): the HR back office. */
export const HRD_PAGES: NavLeaf[] = [
  { href: '/hrd', label: 'Dasbor HRD', perm: P.hr.view, exact: true, caption: 'Umum' },
  { href: '/hrd/karyawan', label: 'Karyawan', perm: P.hr.view, caption: 'Orang' },
  { href: '/hrd/organisasi', label: 'Organisasi', perm: P.hr.view, caption: 'Orang' },
  { href: '/hrd/jadwal', label: 'Jadwal shift', perm: P.hr.schedule, caption: 'Waktu kerja' },
  { href: '/hrd/kehadiran', label: 'Kehadiran', perm: P.hr.attendance, caption: 'Waktu kerja' },
  { href: '/hrd/rekap', label: 'Rekap & tutup periode', perm: P.hr.attendance, caption: 'Waktu kerja' },
  { href: '/hrd/cuti', label: 'Cuti & lembur', perm: P.hr.decide, caption: 'Waktu kerja' },
  { href: '/hrd/penggajian', label: 'Siklus gaji', perm: P.payroll.view, exact: true, caption: 'Penggajian' },
  { href: '/hrd/penggajian/profil', label: 'Profil gaji', perm: P.payroll.view, caption: 'Penggajian' },
  { href: '/hrd/penggajian/pinjaman', label: 'Kasbon & pinjaman', perm: P.payroll.view, caption: 'Penggajian' },
  { href: '/hrd/penggajian/laporan', label: 'Laporan & pajak', perm: P.payroll.view, caption: 'Penggajian' },
  { href: '/hrd/penggajian/struktur', label: 'Struktur & tarif', perm: P.payroll.view, caption: 'Penggajian' },
  { href: '/hrd/pengaturan', label: 'Pengaturan HRD', perm: P.hr.settings, caption: 'Pengaturan' },
  { href: '/hrd/log-akses', label: 'Log akses data', perm: P.hr.audit, caption: 'Pengaturan' },
  { href: '/hrd/mulai', label: 'Panduan mulai', perm: P.hr.settings, caption: 'Pengaturan' },
];

/** M10 Absensi (ADR-039): an employee's own attendance & requests; Tim saya for supervisors. */
export const ABSENSI_PAGES: NavLeaf[] = [
  { href: '/absensi', label: 'Absen', perm: P.attendance.self, exact: true, caption: 'Saya' },
  { href: '/absensi/jadwal', label: 'Jadwal saya', perm: P.attendance.self, caption: 'Saya' },
  { href: '/absensi/riwayat', label: 'Riwayat absen', perm: P.attendance.self, caption: 'Saya' },
  { href: '/absensi/ajukan', label: 'Ajukan', perm: P.attendance.self, caption: 'Saya' },
  { href: '/absensi/slip', label: 'Slip gaji', perm: P.attendance.self, module: 'penggajian', caption: 'Saya' },
  { href: '/absensi/saya', label: 'Data saya', perm: P.attendance.self, caption: 'Saya' },
  { href: '/absensi/tim', label: 'Tim saya', perm: P.attendance.team, caption: 'Atasan' },
];

/** Which workspace each sidebar module belongs to (ADR-032). */
const NODE_WORKSPACE: Record<string, WorkspaceId> = {
  products: 'gudang',
  inventory: 'gudang',
  purchasing: 'purchasing',
  accounting: 'keuangan',
  sales: 'penjualan',
  distribution: 'distribusi',
  driver: 'distribusi',
  pos: 'kasir',
  store: 'toko',
  analytics: 'analitik',
  office: 'kantor',
  assistant: 'asisten',
  hrd: 'hrd',
  absensi: 'absensi',
  admin: 'admin',
};

/** Administrasi pages (spec M1a/M1b), with the caption of their sub-group. */
export const ADMIN_PAGES: NavLeaf[] = [
  { href: '/admin', label: 'Ringkasan', perm: P.system.view, exact: true, caption: 'Umum' },
  { href: '/admin/organization', label: 'Organisasi', perm: P.branch.view, caption: 'Umum' },
  { href: '/admin/users', label: 'Pengguna', perm: P.user.view, caption: 'Akses' },
  { href: '/admin/roles', label: 'Peran & izin', perm: P.user.view, caption: 'Akses' },
  { href: '/admin/modules', label: 'Modul', perm: P.system.view, caption: 'Konfigurasi' },
  { href: '/admin/settings', label: 'Pengaturan', perm: P.setting.view, caption: 'Konfigurasi' },
  { href: '/admin/numbering', label: 'Penomoran dokumen', perm: P.numbering.manage, caption: 'Konfigurasi' },
  { href: '/admin/approval-rules', label: 'Aturan approval', perm: P.approvalRule.manage, caption: 'Konfigurasi' },
  { href: '/admin/assistant', label: 'Asisten AI', perm: P.assistant.settings, caption: 'Konfigurasi' },
  { href: '/admin/catalog', label: 'Kategori & merek', perm: P.product.view, caption: 'Master data' },
  { href: '/admin/partners', label: 'Mitra', perm: P.partner.view, caption: 'Master data' },
  { href: '/admin/prices', label: 'Daftar harga', perm: P.price.view, caption: 'Master data' },
  { href: '/admin/data-hub', label: 'Data Hub', perm: P.datahub.import, caption: 'Master data' },
  { href: '/admin/system', label: 'Analitik sistem', perm: P.system.view, caption: 'Sistem' },
  { href: '/admin/audit', label: 'Audit log', perm: P.audit.view, caption: 'Sistem' },
];

export const isLeafActive = (pathname: string | null, l: NavLeaf) =>
  !!pathname && (l.exact ? pathname === l.href : pathname === l.href || pathname.startsWith(`${l.href}/`));
export const isNodeActive = (pathname: string | null, n: NavNode) =>
  n.children ? n.children.some((c) => isLeafActive(pathname, c)) : !!n.href && isLeafActive(pathname, { href: n.href, label: n.label });

/** The menu the current user may see (permissions decide; the API checks again). */
export function useNavTree(): { sections: NavSection[]; pending: number } {
  const { active, all } = useActiveWorkspace();
  const { data: me } = useMe();
  const hydrated = useHydrated();
  const count = useApprovalCount();
  const perms = new Set(me?.permissions ?? []);
  const off = new Set(me?.modulesOff ?? []);
  const can = (l: NavLeaf) => (!l.perm || perms.has(l.perm)) && !(l.module && off.has(l.module));
  const pending = hydrated ? (count.data?.pending ?? 0) : 0;
  const inventory = INVENTORY_PAGES.filter(can);
  const admin = ADMIN_PAGES.filter(can);
  const purchasing = PURCHASING_PAGES.filter(can);
  const accounting = ACCOUNTING_PAGES.filter(can);
  const sales = perms.has(P.salesOrder.view) ? SALES_PAGES.filter(can) : [];
  const distribution = DISTRIBUTION_PAGES.filter(can);
  const store = STORE_PAGES.filter(can);
  const analytics = ANALYTICS_PAGES.filter(can);
  const hrd = HRD_PAGES.filter(can);
  const absensi = ABSENSI_PAGES.filter(can);

  const sections: NavSection[] = [
    {
      items: [
        { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/dashboard' },
        { key: 'approvals', label: 'Approval', icon: 'check', href: '/approvals', badge: pending },
      ],
    },
    {
      title: 'Operasional',
      items: [
        ...(perms.has(P.product.view) ? [{ key: 'products', label: 'Produk', icon: 'tag' as const, href: '/products' }] : []),
        ...(inventory.length ? [{ key: 'inventory', label: 'Inventory', icon: 'box' as const, children: inventory }] : []),
        ...(purchasing.length ? [{ key: 'purchasing', label: 'Purchasing', icon: 'cart' as const, children: purchasing }] : []),
        ...(accounting.length ? [{ key: 'accounting', label: 'Keuangan', icon: 'book' as const, children: accounting }] : []),
        ...(sales.length ? [{ key: 'sales', label: 'Penjualan', icon: 'store' as const, children: sales }] : []),
        ...(distribution.length ? [{ key: 'distribution', label: 'Distribusi', icon: 'truck' as const, children: distribution }] : []),
        ...(perms.has(P.trip.drive) ? [{ key: 'driver', label: 'Halaman sopir', icon: 'truck' as const, href: '/driver' }] : []),
        ...(perms.has(P.posSale.create) ? [{ key: 'pos', label: 'Kasir', icon: 'pos' as const, href: '/pos' }] : []),
        ...(store.length ? [{ key: 'store', label: 'Toko', icon: 'store' as const, children: store }] : []),
        ...(analytics.length ? [{ key: 'analytics', label: 'Analitik', icon: 'trend' as const, children: analytics }] : []),
        ...(perms.has(P.office.view) ? [{ key: 'office', label: 'Kantor 3D', icon: 'cube' as const, href: '/office' }] : []),
        ...(perms.has(P.assistant.use) ? [{ key: 'assistant', label: 'Asisten AI', icon: 'ai' as const, href: '/assistant' }] : []),
        ...(hrd.length ? [{ key: 'hrd', label: 'HRD', icon: 'people' as const, children: hrd }] : []),
        ...(absensi.length ? [{ key: 'absensi', label: 'Absensi', icon: 'clock' as const, children: absensi }] : []),
      ],
    },
    {
      title: 'Ruang kerja',
      items: [
        ...(admin.length ? [{ key: 'admin', label: 'Administrasi', icon: 'settings' as const, children: admin }] : []),
        { key: 'account', label: 'Profil saya', icon: 'user', href: '/account' },
      ],
    },
  ];
  // With several workspaces, the menu shows only the active one's modules (shared pages stay).
  if (all.length > 1 && active) {
    for (const s of sections) s.items = s.items.filter((n) => !NODE_WORKSPACE[n.key] || NODE_WORKSPACE[n.key] === active.id);
  }
  return { sections: sections.filter((s) => s.items.length), pending };
}
