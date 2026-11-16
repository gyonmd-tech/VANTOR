import { z } from 'zod';
import { P } from './permissions';

/**
 * Kantor 3D (M9a, ADR-033): the office layout, the roles that work in it, and the one event
 * language Replay and Live both speak (OF-R04). Pure data — the web builds the scene from it.
 * Units are metres-ish scene units: x to the right, z towards the viewer, floor at y = 0.
 */

// ── Layout ──────────────────────────────────────────────────────────────────

export type OfficeFloor = 'concrete' | 'asphalt' | 'wood' | 'carpet' | 'carpet2' | 'tiles' | 'marble' | 'prayer';
export type OfficeRoomId =
  | 'gudang' | 'armada' | 'toko' | 'purchasing' | 'keuangan' | 'direktur' | 'direktur-lounge'
  | 'rapat' | 'pantry' | 'musholla' | 'lounge' | 'server' | 'koridor' | 'kerja' | 'lobi';
export type OfficeRoom = { id: OfficeRoomId; name: string; x: number; z: number; w: number; d: number; floor: OfficeFloor; /** Page the room opens (Q2: a room links to its module). */ link: OfficeLink | null };
export type OfficeLink = { label: string; path: string; permission: string };
export type OfficeWall = { x: number; z: number; w: number; d: number; h: number; kind: 'wall' | 'partition' | 'glass' };
/** A: fast movers (sold down by the store), B: trip loads (refilled by receipts), C: batches near expiry. */
export type OfficeRack = { id: 'A' | 'B' | 'C'; x: number; z: number; group: 'fast' | 'trip' | 'expiry'; levels: number };
export type OfficeAnchor = 'dock' | 'gate' | 'counter' | 'queue' | 'musholla' | 'meeting-screen' | 'server-racks';

export const OFFICE_SIZE = { w: 52, d: 24 } as const;

export const OFFICE_ROOMS: OfficeRoom[] = [
  { id: 'gudang', name: 'Gudang', x: 0, z: 0, w: 18, d: 14, floor: 'concrete', link: { label: 'Gudang › Stok', path: '/inventory', permission: P.stock.view } },
  { id: 'armada', name: 'Halaman armada', x: 0, z: 14, w: 18, d: 10, floor: 'asphalt', link: { label: 'Distribusi › Trip', path: '/distribution/trips', permission: P.trip.view } },
  { id: 'purchasing', name: 'Purchasing', x: 18, z: 0, w: 7, d: 6, floor: 'wood', link: { label: 'Purchasing › Purchase order', path: '/purchasing/orders', permission: P.purchaseOrder.view } },
  { id: 'keuangan', name: 'Keuangan', x: 18, z: 6, w: 7, d: 6, floor: 'wood', link: { label: 'Keuangan › Kas & bank', path: '/accounting/cash', permission: P.ap.view } },
  { id: 'direktur', name: 'Ruang Direktur', x: 25, z: 0, w: 7, d: 8, floor: 'carpet', link: { label: 'Analitik › Penjualan', path: '/analytics/sales', permission: P.analytics.sales } },
  { id: 'direktur-lounge', name: 'Ruang tunggu Direktur', x: 25, z: 8, w: 7, d: 4, floor: 'wood', link: null },
  { id: 'toko', name: 'Toko', x: 18, z: 12, w: 14, d: 12, floor: 'tiles', link: { label: 'Toko › Sesi kasir', path: '/store/sessions', permission: P.posReport.view } },
  { id: 'rapat', name: 'Ruang rapat', x: 32, z: 0, w: 10, d: 8, floor: 'carpet2', link: { label: 'Analitik › Stok & usulan min/max', path: '/analytics/stock', permission: P.analytics.stock } },
  { id: 'pantry', name: 'Pantry', x: 42, z: 0, w: 6, d: 6, floor: 'tiles', link: null },
  { id: 'musholla', name: 'Musholla', x: 48, z: 0, w: 4, d: 6, floor: 'prayer', link: null },
  { id: 'lounge', name: 'Lounge', x: 42, z: 6, w: 6, d: 6, floor: 'wood', link: null },
  { id: 'server', name: 'Ruang server', x: 48, z: 6, w: 4, d: 6, floor: 'concrete', link: { label: 'Admin › Analitik sistem', path: '/admin', permission: P.system.view } },
  { id: 'koridor', name: 'Koridor', x: 32, z: 8, w: 10, d: 6, floor: 'wood', link: null },
  { id: 'kerja', name: 'Ruang kerja terbuka', x: 42, z: 12, w: 10, d: 12, floor: 'carpet2', link: { label: 'Penjualan › Sales order', path: '/sales/orders', permission: P.salesOrder.view } },
  { id: 'lobi', name: 'Lobi', x: 32, z: 14, w: 10, d: 10, floor: 'marble', link: null },
];

export const OFFICE_WALLS: OfficeWall[] = [
  { x: 0, z: -0.5, w: 52, d: 0.5, h: 4, kind: 'wall' },
  { x: -0.5, z: 0, w: 0.5, d: 14, h: 4, kind: 'wall' },
  { x: 17.8, z: 0, w: 0.4, d: 5, h: 2.4, kind: 'partition' },
  { x: 17.8, z: 7, w: 0.4, d: 5, h: 2.4, kind: 'partition' },
  { x: 18, z: 11.8, w: 4, d: 0.4, h: 1.2, kind: 'partition' },
  { x: 24, z: 11.8, w: 8, d: 0.4, h: 1.2, kind: 'partition' },
  { x: 0, z: 13.8, w: 2, d: 0.4, h: 1, kind: 'partition' },
  { x: 11, z: 13.8, w: 7, d: 0.4, h: 1, kind: 'partition' },
  { x: 24.9, z: 0, w: 0.15, d: 6, h: 2.4, kind: 'glass' },
  { x: 31.8, z: 0, w: 0.4, d: 12, h: 2.4, kind: 'partition' },
  { x: 31.8, z: 12, w: 0.4, d: 5, h: 1.2, kind: 'partition' },
  { x: 31.8, z: 20, w: 0.4, d: 4, h: 1.2, kind: 'partition' },
  { x: 32, z: 7.94, w: 5, d: 0.12, h: 2.4, kind: 'glass' },
  { x: 39, z: 7.94, w: 3, d: 0.12, h: 2.4, kind: 'glass' },
  { x: 41.94, z: 0, w: 0.12, d: 8, h: 2.4, kind: 'glass' },
  { x: 47.85, z: 0, w: 0.3, d: 4, h: 2.4, kind: 'partition' },
  { x: 47.85, z: 5.5, w: 0.3, d: 0.5, h: 2.4, kind: 'partition' },
  { x: 48, z: 5.85, w: 4, d: 0.3, h: 2, kind: 'partition' },
  { x: 47.94, z: 6, w: 0.12, d: 6, h: 2.4, kind: 'glass' },
  { x: 48, z: 11.94, w: 4, d: 0.12, h: 2.4, kind: 'glass' },
];

export const OFFICE_RACKS: OfficeRack[] = [
  { id: 'A', x: 2, z: 10, group: 'fast', levels: 6 },
  { id: 'B', x: 2, z: 6, group: 'trip', levels: 6 },
  { id: 'C', x: 2, z: 2, group: 'expiry', levels: 6 },
];

export const OFFICE_ANCHORS: Record<OfficeAnchor, { x: number; z: number }> = {
  dock: { x: 7.2, z: 16.6 },
  gate: { x: -12, z: 16.6 },
  counter: { x: 24, z: 16.5 },
  queue: { x: 24.4, z: 18.4 },
  musholla: { x: 50, z: 3.2 },
  'meeting-screen': { x: 37, z: 1.4 },
  'server-racks': { x: 50, z: 9.6 },
};

/** The room a scene point lies in (for clicks and the minimap). */
export function roomAt(x: number, z: number): OfficeRoom | null {
  return OFFICE_ROOMS.find((r) => x >= r.x && x < r.x + r.w && z >= r.z && z < r.z + r.d) ?? null;
}

// ── Roles ───────────────────────────────────────────────────────────────────

export const OFFICE_ROLE_IDS = ['dir', 'pur', 'fin', 'kas', 'gud', 'sop', 'sal', 'ops', 'adp', 'adm'] as const;
export type OfficeRoleId = (typeof OFFICE_ROLE_IDS)[number];
export type OfficeAccessory = 'tie' | 'clipboard' | 'glasses' | 'apron' | 'vest' | 'bag' | null;
export type OfficeRole = {
  id: OfficeRoleId;
  label: string;
  /** Name-tag & roster colour. */
  color: string;
  outfit: { shirt: string; hair: string | null; hat: string | null; accessory: OfficeAccessory };
  does: string;
  link: OfficeLink;
  home: { room: OfficeRoomId; x: number; z: number };
};

export const OFFICE_ROLES: OfficeRole[] = [
  { id: 'dir', label: 'Direktur', color: '#A78BFA', outfit: { shirt: '#3A2F6B', hair: '#1A1A1A', hat: null, accessory: 'tie' }, does: 'Memantau omzet, margin, dan piutang. Menyetujui PO besar.', link: { label: 'Analitik › Penjualan', path: '/analytics/sales', permission: P.analytics.sales }, home: { room: 'direktur', x: 28.5, z: 3.2 } },
  { id: 'pur', label: 'Purchasing', color: '#60A5FA', outfit: { shirt: '#2F6FDB', hair: '#2B1D14', hat: null, accessory: 'clipboard' }, does: 'Membuat PO ke supplier saat stok di bawah minimum.', link: { label: 'Purchasing › Purchase order', path: '/purchasing/orders', permission: P.purchaseOrder.view }, home: { room: 'purchasing', x: 20.5, z: 3.4 } },
  { id: 'fin', label: 'Keuangan', color: '#34D399', outfit: { shirt: '#1F9E74', hair: '#6B3F1F', hat: null, accessory: 'glasses' }, does: 'Mencatat setoran toko, membayar supplier, memantau piutang.', link: { label: 'Keuangan › Kas & bank', path: '/accounting/cash', permission: P.ap.view }, home: { room: 'keuangan', x: 20.5, z: 7.8 } },
  { id: 'kas', label: 'Kasir', color: '#F87171', outfit: { shirt: '#F4F4F0', hair: null, hat: '#D63B3B', accessory: 'apron' }, does: 'Melayani pembeli di toko.', link: { label: 'Toko › Sesi kasir', path: '/store/sessions', permission: P.posReport.view }, home: { room: 'toko', x: 24.4, z: 15 } },
  { id: 'gud', label: 'Staf Gudang', color: '#FB923C', outfit: { shirt: '#FF8A1F', hair: null, hat: '#F2C230', accessory: 'vest' }, does: 'Menerima barang, menyusun rak, menyiapkan muatan truk.', link: { label: 'Gudang › Stok', path: '/inventory', permission: P.stock.view }, home: { room: 'gudang', x: 13, z: 8.8 } },
  { id: 'sop', label: 'Sopir', color: '#22D3EE', outfit: { shirt: '#1E5AA8', hair: null, hat: '#1E2A4A', accessory: null }, does: 'Mengantar pesanan grosir ke pelanggan.', link: { label: 'Distribusi › Trip', path: '/distribution/trips', permission: P.trip.view }, home: { room: 'armada', x: 2.4, z: 14.9 } },
  { id: 'sal', label: 'Salesman', color: '#FACC15', outfit: { shirt: '#C99A06', hair: '#3A2A1E', hat: null, accessory: 'bag' }, does: 'Mengunjungi pelanggan dan membawa pesanan baru.', link: { label: 'Penjualan › Sales order', path: '/sales/orders', permission: P.salesOrder.view }, home: { room: 'koridor', x: 33.6, z: 10.6 } },
  { id: 'ops', label: 'Manajer Ops', color: '#F472B6', outfit: { shirt: '#BE185D', hair: '#2B1D14', hat: null, accessory: 'tie' }, does: 'Memimpin rapat harian, menyetujui transfer stok dan usulan min/max.', link: { label: 'Analitik › Stok & usulan min/max', path: '/analytics/stock', permission: P.analytics.stock }, home: { room: 'koridor', x: 40.4, z: 10.6 } },
  { id: 'adp', label: 'Admin Penjualan', color: '#FDBA74', outfit: { shirt: '#C2410C', hair: '#5A3A22', hat: null, accessory: null }, does: 'Mencatat sales order dari salesman dan mencetak faktur.', link: { label: 'Penjualan › Faktur', path: '/sales/invoices', permission: P.salesOrder.view }, home: { room: 'kerja', x: 45.4, z: 15.95 } },
  { id: 'adm', label: 'Admin Sistem', color: '#94A3B8', outfit: { shirt: '#334155', hair: '#14161C', hat: null, accessory: 'glasses' }, does: 'Mengelola pengguna, hak akses, server, dan perangkat kasir.', link: { label: 'Admin › Pengguna', path: '/admin/users', permission: P.user.view }, home: { room: 'server', x: 50, z: 9.6 } },
];

export function officeRole(id: OfficeRoleId): OfficeRole {
  return OFFICE_ROLES.find((r) => r.id === id)!;
}

// ── Events (Replay & Live speak the same language, OF-R04) ─────────────────

export const OFFICE_EVENT_KINDS = [
  /** Live: one receipt (a customer leaves the queue). Replay uses the hourly count instead. */
  'STORE_SALE',
  'STORE_SALES_HOUR',
  'GR_POSTED',
  'TRIP_DEPARTED',
  'TRIP_RETURNED',
  'PO_SUBMITTED',
  'PO_APPROVED',
  'STOCK_BELOW_MIN',
  'SESSION_CLOSED',
  'DEPOSIT_RECEIVED',
  'SO_CREATED',
  'INVOICE_POSTED',
  'KPI_SNAPSHOT',
] as const;
export type OfficeEventKind = (typeof OFFICE_EVENT_KINDS)[number];

const money = z.string().regex(/^-?\d+(\.\d{1,2})?$/);
export const officeKpiSchema = z.object({
  revenue: money,
  receipts: z.number().int().nonnegative(),
  poPending: z.number().int().nonnegative(),
  tripsDone: z.number().int().nonnegative(),
  tripsPlanned: z.number().int().nonnegative(),
  stockCritical: z.number().int().nonnegative(),
});
export type OfficeKpi = z.infer<typeof officeKpiSchema>;

/**
 * One office event. No personal data (OF-R03): codes, document numbers, and figures only.
 * `n`: a count (receipts in the hour, products below minimum, stops on a trip …).
 */
export const officeEventSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(OFFICE_EVENT_KINDS),
  at: z.iso.datetime({ offset: true }),
  branchCode: z.string().max(32).nullable(),
  docNo: z.string().max(64).nullable(),
  n: z.number().int().nonnegative().nullable(),
  amount: money.nullable(),
  kpi: officeKpiSchema.nullable(),
});
export type OfficeEvent = z.infer<typeof officeEventSchema>;

export type OfficeReplayDto = { date: string; storeCode: string | null; refreshedAt: string | null; events: OfficeEvent[] };
export const officeReplayQuerySchema = z.object({ date: z.iso.date(), storeId: z.uuid().optional() });
/** Days that have replay data, with a tag for days worth showing (holidays, Lebaran, payday). */
export type OfficeReplayDay = { date: string; receipts: number; tag: string | null };
export type OfficeReplayDaysDto = { refreshedAt: string | null; stores: { id: string; code: string; name: string }[]; days: OfficeReplayDay[] };

/** National holidays 2025–2026 (the simulator's calendar, spec m8 D2). */
export const OFFICE_HOLIDAYS: Record<string, string> = {
  '2025-12-25': 'Natal', '2025-12-26': 'Cuti bersama Natal', '2026-01-01': 'Tahun Baru', '2026-01-16': 'Isra Mikraj',
  '2026-02-17': 'Tahun Baru Imlek', '2026-03-19': 'Nyepi', '2026-03-20': 'Idulfitri', '2026-03-21': 'Idulfitri',
  '2026-03-23': 'Cuti bersama Idulfitri', '2026-03-24': 'Cuti bersama Idulfitri', '2026-04-03': 'Wafat Isa Almasih',
  '2026-05-01': 'Hari Buruh', '2026-05-14': 'Kenaikan Isa Almasih', '2026-05-27': 'Iduladha', '2026-05-31': 'Waisak',
  '2026-06-01': 'Hari Lahir Pancasila', '2026-06-16': 'Tahun Baru Islam', '2026-08-17': 'Hari Kemerdekaan',
  '2026-08-25': 'Maulid Nabi', '2026-12-25': 'Natal',
};
const LEBARAN = '2026-03-20';

/** A short tag for a replay day: holiday, "H-3 Lebaran", "Ramadan", or "Gajian" (25th / last day). */
export function officeDayTag(date: string): string | null {
  if (OFFICE_HOLIDAYS[date]) return OFFICE_HOLIDAYS[date]!;
  const d = new Date(`${date}T00:00:00Z`);
  const toLebaran = Math.round((Date.parse(`${LEBARAN}T00:00:00Z`) - d.getTime()) / 86_400_000);
  if (toLebaran >= 1 && toLebaran <= 7) return `H-${toLebaran} Lebaran`;
  if (toLebaran >= 8 && toLebaran <= 30) return 'Ramadan';
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  if (d.getUTCDate() === 25 || d.getUTCDate() === last) return 'Gajian';
  return null;
}

// ── Narrator (template, Q4 C) ───────────────────────────────────────────────

/** 3 critical · 2 a document someone acts on · 1 routine paperwork · 0 background figures. */
export type NarrationPriority = 0 | 1 | 2 | 3;
export type Narration = { text: string; role: OfficeRoleId | null; priority: NarrationPriority; at: string };

const hhmm = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' }).format(new Date(iso));

/** Short rupiah: Rp 950 rb, Rp 12,4 jt, Rp 1,2 M. */
export function shortRupiah(amount: string): string {
  const v = Number(amount);
  const a = Math.abs(v);
  const f = (x: number) => x.toFixed(1).replace('.', ',').replace(/,0$/, '');
  const s = a >= 1e9 ? `${f(a / 1e9)} M` : a >= 1e6 ? `${f(a / 1e6)} jt` : a >= 1e3 ? `${Math.round(a / 1e3)} rb` : `${Math.round(a)}`;
  return `${v < 0 ? '−' : ''}Rp ${s}`;
}

/** Busy-hour threshold for a store hour to be worth a line. */
export const BUSY_HOUR_RECEIPTS = 80;

/** The sentence for one event, or null when it is background only. Pure. */
export function narrate(e: OfficeEvent): Narration | null {
  const at = hhmm(e.at);
  const where = e.branchCode ? ` ${e.branchCode}` : '';
  const doc = e.docNo ? ` ${e.docNo}` : '';
  const amt = e.amount ? ` (${shortRupiah(e.amount)})` : '';
  const line = (text: string, role: OfficeRoleId | null, priority: NarrationPriority): Narration => ({ text: `${at} ${text}`, role, priority, at: e.at });
  switch (e.kind) {
    case 'STOCK_BELOW_MIN':
      return line(`${e.n ?? 1} produk di${where || ' gudang'} di bawah minimum. Purchasing menyiapkan PO.`, 'pur', 3);
    case 'PO_SUBMITTED':
      return line(`PO${doc} menunggu persetujuan${amt}.`, 'pur', 2);
    case 'PO_APPROVED':
      return line(`PO${doc} disetujui${amt}.`, 'dir', 2);
    case 'GR_POSTED':
      return line(`Barang supplier diterima di${where || ' gudang'}${doc ? ` (${e.docNo})` : ''}.`, 'gud', 2);
    case 'TRIP_DEPARTED':
      return line(`Truk berangkat mengantar pesanan${e.n ? ` ke ${e.n} pelanggan` : ''}${doc ? ` (${e.docNo})` : ''}.`, 'sop', 2);
    case 'TRIP_RETURNED':
      return line(`Trip${doc} selesai, truk kembali ke gudang.`, 'sop', 2);
    case 'SESSION_CLOSED':
      return line(`Kasir${where} menutup sesi${amt}.`, 'kas', 2);
    case 'DEPOSIT_RECEIVED':
      return line(`Setoran toko${where} diterima Keuangan${amt}.`, 'fin', 2);
    case 'SO_CREATED':
      return line(`Sales order baru${doc}${amt}.`, 'adp', 1);
    case 'INVOICE_POSTED':
      return line(`Faktur${doc} terbit${amt}.`, 'adp', 1);
    case 'STORE_SALES_HOUR':
      return (e.n ?? 0) >= BUSY_HOUR_RECEIPTS ? line(`Jam ramai di${where || ' toko'}: ${e.n} struk dalam sejam.`, 'kas', 0) : null;
    case 'STORE_SALE':
    case 'KPI_SNAPSHOT':
      return null;
  }
}

/**
 * Paces the narrator so a fast Replay stays readable: at most one line per `gapMs` of real time;
 * while waiting, a higher-priority line replaces lower ones and the queue keeps the `max` most
 * important (newest first within a priority). Lines are shown in the order they happened.
 */
export class NarratorQueue {
  private queue: Narration[] = [];
  private last = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly gapMs = 3500,
    private readonly max = 6,
  ) {}

  offer(e: OfficeEvent): void {
    const n = narrate(e);
    if (!n) return;
    this.queue.push(n);
    if (this.queue.length > this.max) {
      // Drop the least important, oldest first.
      let drop = 0;
      for (let i = 1; i < this.queue.length; i++) {
        const a = this.queue[i]!, b = this.queue[drop]!;
        if (a.priority < b.priority || (a.priority === b.priority && a.at < b.at)) drop = i;
      }
      this.queue.splice(drop, 1);
    }
  }

  /** The next line to show at real time `nowMs`, or null (too soon / nothing queued). */
  take(nowMs: number): Narration | null {
    if (!this.queue.length || nowMs - this.last < this.gapMs) return null;
    const top = Math.max(...this.queue.map((q) => q.priority));
    // A critical line jumps the queue; otherwise the oldest of the most important level.
    const i = this.queue.findIndex((q) => q.priority === top);
    const [n] = this.queue.splice(i, 1);
    this.last = nowMs;
    return n!;
  }

  clear(): void {
    this.queue = [];
    this.last = Number.NEGATIVE_INFINITY;
  }

  get size(): number {
    return this.queue.length;
  }
}
