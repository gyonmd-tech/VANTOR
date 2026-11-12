import { DomainError, Money, Quantity } from '@vantor/domain-kit';
import type { ExpenseKind, ExpenseStatus, PickLineStatus, PickStatus, StopKind, StopStatus, TripStatus } from '@vantor/contracts';

/** Pure distribution rules (spec m6-distribution, DST-R01..R12). No I/O. */

// ── Pick list ──

/** D2: walk the warehouse once — by rack code, then product, then batch. */
export function sortPickLines<T extends { locationCode: string; productCode: string; batchNo: string | null }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => a.locationCode.localeCompare(b.locationCode) || a.productCode.localeCompare(b.productCode) || (a.batchNo ?? '').localeCompare(b.batchNo ?? ''));
}

export function pickListStatus(lines: { status: PickLineStatus }[]): Exclude<PickStatus, 'CANCELLED'> {
  const pending = lines.filter((l) => l.status === 'PENDING').length;
  if (pending === 0) return 'PICKED';
  return pending === lines.length ? 'OPEN' : 'PICKING';
}

export type SwapCheck = {
  sameProduct: boolean;
  sameWarehouse: boolean;
  locationType: string;
  locationActive: boolean;
  /** YYYY-MM-DD or null (no expiry). */
  expiryDate: string | null;
  deliveryDate: string;
  /** On hand − reserved of the candidate rack & batch. */
  availableBase: string;
  qtyBase: string;
  reason: string | null;
};

/** DST-R02: same product & warehouse, a normal rack, not expired on the delivery date, enough free stock, a reason. */
export function validateSwap(c: SwapCheck): void {
  if (!c.reason || c.reason.trim().length < 3) throw new DomainError('DST_SWAP_REASON_REQUIRED', 'Tulis alasan mengganti batch/rak');
  if (!c.sameProduct) throw new DomainError('DST_SWAP_INVALID', 'Pengganti harus produk yang sama');
  if (!c.sameWarehouse) throw new DomainError('DST_SWAP_INVALID', 'Pengganti harus dari gudang yang sama');
  if (!c.locationActive || c.locationType === 'TRANSIT' || c.locationType === 'QUARANTINE' || c.locationType === 'STAGING') {
    throw new DomainError('DST_SWAP_INVALID', 'Rak pengganti tidak bisa dipakai (staging/karantina/transit/nonaktif)');
  }
  if (c.expiryDate !== null && c.expiryDate < c.deliveryDate) throw new DomainError('DST_SWAP_EXPIRED', `Batch pengganti kedaluwarsa ${c.expiryDate}, sebelum tanggal kirim ${c.deliveryDate}`);
  if (Quantity.of(c.availableBase).lessThan(c.qtyBase)) {
    throw new DomainError('DST_SWAP_INSUFFICIENT', `Stok tersedia di rak pengganti ${Quantity.of(c.availableBase).toString()}, perlu ${Quantity.of(c.qtyBase).toString()}`);
  }
}

/** "Kurang": what was really taken must be 0..planned; the rest is short. */
export function splitShort(qtyBase: string, pickedQtyBase: string): { picked: string; short: string } {
  const picked = Quantity.of(pickedQtyBase);
  if (picked.isNegative() || !picked.lessThan(qtyBase)) throw new DomainError('DST_SHORT_INVALID', `Qty diambil harus kurang dari ${Quantity.of(qtyBase).toString()} (kalau lengkap, pakai "Diambil")`);
  return { picked: picked.toString(), short: Quantity.of(qtyBase).minus(picked).toString() };
}

// ── Load vs capacity (DST-R05) ──

export function loadCheck(load: { cartons: string; kg: string }, capacity: { cartons: string; kg: string }): { overCartons: boolean; overKg: boolean } {
  // A capacity of 0 means "not recorded": nothing to warn about.
  const over = (v: string, cap: string) => Money.of(cap).greaterThan(0) && Money.of(v).greaterThan(cap);
  return { overCartons: over(load.cartons, capacity.cartons), overKg: over(load.kg, capacity.kg) };
}

/** Cartons = qty of lines sold in a pack unit (not the base unit); kg = base qty × weight per base unit. */
export function lineLoad(l: { qty: string; factor: string; isBaseUom: boolean; weightKg: string }): { cartons: string; kg: string } {
  const base = Quantity.of(l.qty).toBase(l.factor);
  return { cartons: l.isBaseUom ? '0.00' : Money.of(l.qty).round().toString(), kg: Money.of(base.toString()).times(l.weightKg).round().toString() };
}

export function sumLoad(items: { cartons: string; kg: string }[]): { cartons: string; kg: string } {
  return { cartons: Money.sum(items.map((i) => Money.of(i.cartons))).toString(), kg: Money.sum(items.map((i) => Money.of(i.kg))).toString() };
}

// ── Trip & stop state machines ──

export type TripAction = 'edit' | 'cancel' | 'depart' | 'confirmStop' | 'collect' | 'expense' | 'return' | 'settle';
const TRIP_ACTIONS: Record<TripAction, TripStatus[]> = {
  edit: ['PLANNED'],
  cancel: ['PLANNED'],
  depart: ['PLANNED'],
  confirmStop: ['DEPARTED'],
  collect: ['DEPARTED'],
  expense: ['DEPARTED', 'RETURNED'],
  return: ['DEPARTED'],
  settle: ['RETURNED'],
};
const TRIP_ACTION_LABEL: Record<TripAction, string> = {
  edit: 'diubah',
  cancel: 'dibatalkan',
  depart: 'diberangkatkan',
  confirmStop: 'dikonfirmasi drop-nya',
  collect: 'dicatat tagihannya',
  expense: 'dicatat biayanya',
  return: 'ditandai pulang',
  settle: 'ditutup',
};

/** `_CONFLICT` → HTTP 409, which the driver queue treats as "rejected by the server" (ADR-023). */
export function assertTripAction(status: TripStatus, action: TripAction): void {
  if (!TRIP_ACTIONS[action].includes(status)) {
    throw new DomainError('DST_TRIP_STATE_CONFLICT', `Trip berstatus ${status} tidak bisa ${TRIP_ACTION_LABEL[action]}`);
  }
}

export function assertStopPending(status: StopStatus): void {
  if (status !== 'PENDING') throw new DomainError('DST_STOP_STATE_CONFLICT', 'Drop ini sudah dikonfirmasi');
}

/** Stop result of a delivery from accepted quantities. */
export function deliveryStopStatus(lines: { qty: string; qtyAccepted: string }[]): Extract<StopStatus, 'DONE' | 'PARTIAL' | 'REJECTED'> {
  for (const l of lines) {
    const a = Quantity.of(l.qtyAccepted);
    if (a.isNegative() || a.greaterThan(l.qty)) throw new DomainError('DST_ACCEPTED_INVALID', `Qty diterima harus 0 – ${Quantity.of(l.qty).toString()}`);
  }
  const accepted = lines.reduce((s, l) => s.plus(l.qtyAccepted), Quantity.zero());
  if (accepted.isZero()) return 'REJECTED';
  return lines.every((l) => Quantity.of(l.qtyAccepted).equals(l.qty)) ? 'DONE' : 'PARTIAL';
}

/** Pickups: something collected → DONE, nothing → FAILED. A transfer is simply handed over. */
export function pickupStopStatus(kind: Exclude<StopKind, 'DELIVERY'>, pickedUp: { qty: string }[]): Extract<StopStatus, 'DONE' | 'FAILED'> {
  if (kind === 'TRANSFER') return 'DONE';
  return pickedUp.some((p) => Quantity.of(p.qty).isPositive()) ? 'DONE' : 'FAILED';
}

/** DST-R06: partial / rejected / failed needs a reason. */
export function assertReason(status: StopStatus, reason: string | null): void {
  if (status !== 'DONE' && (!reason || reason.trim().length < 3)) throw new DomainError('DST_REASON_REQUIRED', 'Tulis alasan (diterima sebagian / ditolak / gagal)');
}

/** DST-R07: a COD customer receives goods ⇔ the drop is paid; a rejected drop carries no payment. */
export function assertCod(input: { cod: boolean; status: StopStatus; hasPayment: boolean }): void {
  const received = input.status === 'DONE' || input.status === 'PARTIAL';
  if (input.cod && received && !input.hasPayment) {
    throw new DomainError('DST_COD_PAYMENT_REQUIRED', 'Pelanggan COD: barang hanya diserahkan bila dibayar. Catat pembayaran, atau tolak dengan alasan "tidak bayar".');
  }
  if (!received && input.hasPayment) throw new DomainError('DST_PAYMENT_WITHOUT_GOODS', 'Drop ditolak tidak boleh disertai pembayaran');
  if (!input.cod && input.hasPayment) throw new DomainError('DST_PAYMENT_NOT_COD', 'Pembayaran saat terima hanya untuk pelanggan COD; pakai "Tagih" untuk faktur jatuh tempo');
}

// ── Expenses & settlement (DST-R10, DST-R11) ──

export function expenseNeedsApproval(amount: string, approvalMin: number): boolean {
  return !Money.of(amount).lessThan(approvalMin);
}

export const EXPENSE_KEYS = { BBM: 'DELIVERY_FUEL', TOL_PARKIR: 'DELIVERY_TOLL', LAINNYA: 'DELIVERY_OTHER' } as const satisfies Record<ExpenseKind, string>;

export type CashPosition = {
  cashAdvance: string;
  expenseApproved: string;
  expensePending: string;
  expenseRejected: string;
  cashCollected: string;
  giroCollected: string;
  /** DST-R11: cash advance − approved expenses + cash collected. */
  expectedDeposit: string;
};

export function cashPosition(input: { cashAdvance: string; expenses: { amount: string; status: ExpenseStatus }[]; collections: { method: string; amount: string }[] }): CashPosition {
  const sum = (s: ExpenseStatus) => Money.sum(input.expenses.filter((e) => e.status === s).map((e) => Money.of(e.amount)));
  const approved = sum('APPROVED');
  const cash = Money.sum(input.collections.filter((c) => c.method !== 'GIRO').map((c) => Money.of(c.amount)));
  const giro = Money.sum(input.collections.filter((c) => c.method === 'GIRO').map((c) => Money.of(c.amount)));
  return {
    cashAdvance: Money.of(input.cashAdvance).toString(),
    expenseApproved: approved.toString(),
    expensePending: sum('PENDING_APPROVAL').toString(),
    expenseRejected: sum('REJECTED').toString(),
    cashCollected: cash.toString(),
    giroCollected: giro.toString(),
    expectedDeposit: Money.of(input.cashAdvance).minus(approved).plus(cash).toString(),
  };
}

/**
 * Closing a trip: every expense decided, a difference needs a reason. `difference` = actual − what was
 * due. When the approved expenses exceed the advance + cash collected, nothing is due and the office
 * reimburses the driver (`reimburse`).
 */
export function settle(pos: CashPosition, actualDeposit: string, reason: string | null): { difference: string; shortage: string; excess: string; reimburse: string } {
  if (Money.of(pos.expensePending).greaterThan(0)) throw new DomainError('DST_EXPENSE_PENDING', 'Masih ada biaya yang menunggu approval Manajer Operasional');
  const actual = Money.of(actualDeposit).round();
  if (actual.isNegative()) throw new DomainError('DST_DEPOSIT_INVALID', 'Setoran tidak boleh minus');
  const expected = Money.of(pos.expectedDeposit);
  const due = expected.isNegative() ? Money.zero() : expected;
  const diff = actual.minus(due);
  const abs = diff.isNegative() ? Money.zero().minus(diff) : diff;
  if (!diff.isZero() && (!reason || reason.trim().length < 3)) {
    throw new DomainError('DST_SETTLE_REASON_REQUIRED', `Setoran ${diff.isNegative() ? 'kurang' : 'lebih'} ${abs.format()} — tulis alasannya`);
  }
  return {
    difference: diff.toString(),
    shortage: diff.isNegative() ? abs.toString() : '0.00',
    excess: diff.greaterThan(0) ? diff.toString() : '0.00',
    reimburse: expected.isNegative() ? Money.zero().minus(expected).toString() : '0.00',
  };
}

// ── Proof images (spec m6 Keamanan) ──

const MAGIC: [mime: string, bytes: number[]][] = [
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  ['image/webp', [0x52, 0x49, 0x46, 0x46]],
];

/** Decode a browser data URL; the content must really be the image it claims to be and fit the limit. */
export function decodeImage(dataUrl: string, maxBytes: number): { mime: string; data: Buffer } {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new DomainError('DST_IMAGE_INVALID', 'Gambar tidak valid');
  const data = Buffer.from(m[2]!, 'base64');
  if (data.length === 0 || data.length > maxBytes) throw new DomainError('DST_IMAGE_TOO_LARGE', `Gambar melebihi ${Math.round(maxBytes / 1000)} KB`);
  const magic = MAGIC.find(([mime]) => mime === m[1])![1];
  if (!magic.every((b, i) => data[i] === b)) throw new DomainError('DST_IMAGE_INVALID', 'Isi berkas bukan gambar yang sah');
  return { mime: m[1]!, data };
}
