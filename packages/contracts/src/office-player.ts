import type { OfficeEvent, OfficeKpi, OfficeRoleId } from './office';

/**
 * The office player's state (ADR-033 §4): one pure reducer turns OfficeEvents — from Replay or
 * Live alike (OF-R04) — into what the scene shows. Animations (walking, the truck driving) are the
 * scene's business; this only says *what* is true at a moment.
 */
export type TruckPhase = 'docked' | 'loading' | 'out';
export type OfficeBubble = { role: OfficeRoleId; text: string; at: string };

export type OfficeSceneState = {
  /** Scene clock (ISO). */
  at: string;
  /** Carton layers on racks A (fast movers), B (trip loads), C (near expiry): 0–6. */
  racks: { A: number; B: number; C: number };
  receiptsToday: number;
  /** Customers queuing at the counter: 0–4. */
  queue: number;
  poPending: number;
  /** Products under minimum in the warehouse (lamp on the Purchasing desk). */
  critical: number;
  truck: { phase: TruckPhase; since: string; trip: string | null };
  tripsOut: number;
  tripsDone: number;
  ordersToday: number;
  /** Supplier deliveries received and store sessions closed today (day missions). */
  grToday: number;
  sessionsClosed: number;
  /** M10 B7: clock-ins/outs seen today, and the share of staff on leave (their desks stay empty). */
  tapsToday: number;
  onLeavePct: number;
  kpi: OfficeKpi | null;
  /** Newest last; the scene shows those younger than a few seconds of real time. */
  bubbles: OfficeBubble[];
  /** Last thing each role did (status under the name tag). */
  status: Partial<Record<OfficeRoleId, string>>;
};

export function initialSceneState(at: string): OfficeSceneState {
  return {
    at,
    racks: { A: 6, B: 3, C: 4 },
    receiptsToday: 0,
    queue: 1,
    poPending: 0,
    critical: 0,
    truck: { phase: 'docked', since: at, trip: null },
    tripsOut: 0,
    tripsDone: 0,
    ordersToday: 0,
    grToday: 0,
    sessionsClosed: 0,
    tapsToday: 0,
    onLeavePct: 0,
    kpi: null,
    bubbles: [],
    status: {},
  };
}

/** Receipts that empty one layer of rack A (fast movers sold through the store). */
export const RECEIPTS_PER_LAYER = 120;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const MAX_BUBBLES = 12;

/** Apply one event. Pure: returns a new state. */
export function reduceOffice(s: OfficeSceneState, e: OfficeEvent): OfficeSceneState {
  const n: OfficeSceneState = { ...s, at: e.at > s.at ? e.at : s.at, racks: { ...s.racks }, status: { ...s.status } };
  const say = (role: OfficeRoleId, text: string) => {
    n.bubbles = [...s.bubbles, { role, text, at: e.at }].slice(-MAX_BUBBLES);
    n.status[role] = text;
  };
  switch (e.kind) {
    case 'STORE_SALES_HOUR': {
      const k = e.n ?? 0;
      n.receiptsToday = s.receiptsToday + k;
      n.queue = clamp(Math.round(k / 25), 0, 4);
      n.racks.A = clamp(6 - Math.floor(n.receiptsToday / RECEIPTS_PER_LAYER), 1, 6);
      n.status.kas = `${k} struk sejam ini`;
      if (n.queue >= 4) say('kas', 'Antrean panjang!');
      break;
    }
    case 'STORE_SALE':
      n.receiptsToday = s.receiptsToday + 1;
      // Live has no arrivals, only receipts: a short, gently moving queue (stays pure).
      n.queue = 1 + (n.receiptsToday % 3);
      n.racks.A = clamp(6 - Math.floor(n.receiptsToday / RECEIPTS_PER_LAYER), 1, 6);
      n.status.kas = `${n.receiptsToday} struk hari ini`;
      break;
    case 'GR_POSTED':
      n.racks.B = clamp(s.racks.B + 2, 0, 6);
      n.grToday = s.grToday + 1;
      say('gud', 'Barang supplier masuk');
      break;
    case 'TRIP_DEPARTED':
      n.racks.B = clamp(s.racks.B - 1, 0, 6);
      n.tripsOut = s.tripsOut + 1;
      n.truck = { phase: 'loading', since: e.at, trip: e.docNo };
      say('sop', e.n ? `Berangkat · ${e.n} pelanggan` : 'Berangkat trip');
      n.status.gud = 'Memuat truk';
      break;
    case 'TRIP_RETURNED':
      n.tripsOut = Math.max(0, s.tripsOut - 1);
      n.tripsDone = s.tripsDone + 1;
      n.truck = { phase: 'docked', since: e.at, trip: null };
      say('sop', 'Trip selesai');
      break;
    case 'PO_SUBMITTED':
      n.poPending = s.poPending + 1;
      say('pur', 'PO menunggu persetujuan');
      break;
    case 'PO_APPROVED':
      n.poPending = Math.max(0, s.poPending - 1);
      say('dir', 'PO disetujui');
      break;
    case 'STOCK_BELOW_MIN':
      n.critical = e.n ?? 0;
      n.status.pur = `${n.critical} produk di bawah minimum`;
      if (n.critical > 0) say('pur', 'Stok kritis!');
      break;
    case 'SESSION_CLOSED':
      n.queue = 0;
      n.sessionsClosed = s.sessionsClosed + 1;
      say('kas', 'Sesi kasir ditutup');
      say('fin', 'Setoran toko masuk');
      break;
    case 'DEPOSIT_RECEIVED':
      say('fin', 'Setoran diterima');
      break;
    case 'SO_CREATED':
      n.ordersToday = s.ordersToday + 1;
      n.status.adp = `${n.ordersToday} SO dicatat`;
      if (n.ordersToday % 10 === 1) say('sal', 'Order baru masuk');
      break;
    case 'INVOICE_POSTED':
      n.status.adp = 'Mencetak faktur';
      break;
    case 'STAFF_TAP':
      n.tapsToday = s.tapsToday + (e.n ?? 1);
      n.status.hrd = `${n.tapsToday} absen tercatat hari ini`;
      break;
    case 'LEAVE_APPROVED':
      say('hrd', 'Cuti disetujui');
      break;
    case 'SCHEDULE_PUBLISHED':
      say('hrd', 'Jadwal shift terbit');
      break;
    case 'PERIOD_CLOSED':
      say('hrd', `Rekap ${e.docNo ?? ''} dikunci`.trim());
      break;
    case 'PAYROLL_APPROVED':
      say('hrd', 'Gaji disetujui');
      say('fin', 'Siap bayar gaji');
      break;
    case 'PAYROLL_PAID':
      say('fin', 'Gaji ditransfer');
      say('hrd', 'Slip gaji terkirim');
      break;
    case 'STAFF_ON_LEAVE':
      n.onLeavePct = clamp(e.n ?? 0, 0, 100);
      if (n.onLeavePct > 0) n.status.hrd = `${n.onLeavePct}% karyawan cuti hari ini`;
      break;
    case 'KPI_SNAPSHOT':
      n.kpi = e.kpi;
      if (e.kpi) {
        n.poPending = Math.max(n.poPending, 0);
        n.critical = e.kpi.stockCritical || n.critical;
      }
      break;
  }
  return n;
}

/** The state at scene time `at`, folding every event up to it (events sorted by `at`). */
export function sceneAt(events: OfficeEvent[], start: string, at: string): OfficeSceneState {
  let s = initialSceneState(start);
  for (const e of events) {
    if (e.at > at) break;
    s = reduceOffice(s, e);
  }
  return { ...s, at };
}

/** WIB hour of an instant as a fraction (09:30 → 9.5). */
export function wibHour(iso: string): number {
  const d = new Date(iso);
  return ((d.getUTCHours() + 7) % 24) + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
}

/** Day routines that are ambience, not data (OF-R06). */
export const OFFICE_ROUTINES = {
  meeting: [9, 10.5],
  dzuhur: [11.6, 13],
  backup: 15,
  salesOut: [10, 15],
} as const;
