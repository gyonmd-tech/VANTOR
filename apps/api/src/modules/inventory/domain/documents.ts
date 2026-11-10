import { DomainError, Quantity } from '@vantor/domain-kit';
import type { AdjustmentStatus, CountStatus, TransferStatus } from '@vantor/contracts';

/** Pure status machines of inventory documents (spec m2-inventory C5–C7). */

// ── Transfers (C5, INV-R06) ────────────────────────────────────────────────
export type TransferAction = 'approve' | 'reject' | 'cancel' | 'ship' | 'receive';

const TRANSFER_FROM: Record<TransferAction, TransferStatus[]> = {
  approve: ['REQUESTED'],
  reject: ['REQUESTED'],
  cancel: ['REQUESTED', 'APPROVED'],
  ship: ['APPROVED'],
  receive: ['SHIPPED'],
};

export function assertTransferAction(status: TransferStatus, action: TransferAction): void {
  if (!TRANSFER_FROM[action].includes(status)) {
    throw new DomainError('INV_TRANSFER_INVALID_STATE', `Transfer berstatus ${status} tidak bisa di-${action}`, { status, action });
  }
}

export type ReceiveLine = { lineNo: number; productCode: string; shipped: string; received: string };

/**
 * INV-R06: receiving more than shipped is impossible; any shortfall needs a note and becomes a
 * variance (adjustment through ADJ approval, ADR-014).
 */
export function receiveOutcome(lines: ReceiveLine[], notes: string | null): {
  status: 'RECEIVED' | 'RECEIVED_WITH_VARIANCE';
  variances: { lineNo: number; qty: string }[];
} {
  const variances: { lineNo: number; qty: string }[] = [];
  for (const l of lines) {
    const received = Quantity.of(l.received);
    if (received.isNegative()) throw new DomainError('INV_INVALID_QTY', `Baris ${l.lineNo}: qty tidak boleh minus`);
    if (received.greaterThan(l.shipped)) {
      throw new DomainError('INV_RECEIVE_EXCEEDS_SHIPPED', `Baris ${l.lineNo} (${l.productCode}): diterima melebihi yang dikirim (${Quantity.of(l.shipped).toString()})`, {
        lineNo: l.lineNo,
      });
    }
    const diff = Quantity.of(l.shipped).minus(received);
    if (diff.isPositive()) variances.push({ lineNo: l.lineNo, qty: diff.toString() });
  }
  if (variances.length > 0 && !notes) {
    throw new DomainError('INV_VARIANCE_NOTE_REQUIRED', 'Ada selisih penerimaan: isi catatan penyebabnya');
  }
  return { status: variances.length > 0 ? 'RECEIVED_WITH_VARIANCE' : 'RECEIVED', variances };
}

// ── Stock counts (C6, ADR-014) ─────────────────────────────────────────────
export type CountAction = 'count' | 'submit' | 'cancel' | 'approved' | 'rejected';

const COUNT_FROM: Record<CountAction, CountStatus[]> = {
  count: ['COUNTING'],
  submit: ['COUNTING'],
  cancel: ['COUNTING'],
  approved: ['PENDING_APPROVAL'],
  rejected: ['PENDING_APPROVAL'],
};

export function assertCountAction(status: CountStatus, action: CountAction): void {
  if (!COUNT_FROM[action].includes(status)) {
    throw new DomainError('INV_COUNT_INVALID_STATE', `Opname berstatus ${status} tidak bisa di-${action}`, { status, action });
  }
}

export type CountLine = { locationId: string; productId: string; batchId: string; systemQty: string; countedQty: string | null };

/** Every line must be counted before submitting; returns the non-zero differences (counted − system). */
export function countVariances(lines: CountLine[]): (CountLine & { diff: string })[] {
  const uncounted = lines.filter((l) => l.countedQty === null).length;
  if (uncounted > 0) {
    throw new DomainError('INV_COUNT_INCOMPLETE', `${uncounted} baris belum dihitung`, { uncounted });
  }
  return lines
    .map((l) => ({ ...l, diff: Quantity.of(l.countedQty!).minus(l.systemQty).toString() }))
    .filter((l) => !Quantity.of(l.diff).isZero());
}

// ── Adjustments (C7, INV-R07) ──────────────────────────────────────────────
export function assertAdjustmentPending(status: AdjustmentStatus): void {
  if (status !== 'PENDING_APPROVAL') {
    throw new DomainError('INV_ADJUSTMENT_INVALID_STATE', `Penyesuaian berstatus ${status} sudah diproses`, { status });
  }
}
