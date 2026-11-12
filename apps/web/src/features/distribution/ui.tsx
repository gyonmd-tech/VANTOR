'use client';

import { EXPENSE_STATUSES, PICK_LINE_STATUSES, PICK_STATUSES, STOP_KINDS, STOP_STATUSES, TRIP_STATUSES, type TripCashDto, type TripStopDto } from '@vantor/contracts';
import { Badge, type Tone } from '@/components/ui';
import { formatRupiah } from '@/lib/format';

const LABELS = { pick: PICK_STATUSES, pickLine: PICK_LINE_STATUSES, trip: TRIP_STATUSES, stop: STOP_STATUSES, expense: EXPENSE_STATUSES } as const;
const TONE: Record<string, Tone> = {
  OPEN: 'neutral',
  PICKING: 'info',
  PICKED: 'success',
  CANCELLED: 'neutral',
  PENDING: 'neutral',
  SHORT: 'warning',
  PLANNED: 'accent',
  DEPARTED: 'info',
  RETURNED: 'warning',
  SETTLED: 'ink',
  DONE: 'success',
  PARTIAL: 'warning',
  REJECTED: 'danger',
  FAILED: 'danger',
  APPROVED: 'success',
  PENDING_APPROVAL: 'warning',
};

export function DistStatus({ kind, status }: { kind: keyof typeof LABELS; status: string }) {
  return <Badge tone={TONE[status] ?? 'neutral'}>{(LABELS[kind] as Record<string, string>)[status] ?? status}</Badge>;
}
export function statusOptions(kind: keyof typeof LABELS) {
  return [{ value: '', label: 'Semua' }, ...Object.entries(LABELS[kind]).map(([value, label]) => ({ value, label }))];
}
export const stopKindLabel = (k: string) => (STOP_KINDS as Record<string, string>)[k] ?? k;
export const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)) : '—');

/**
 * Estimated invoice of a delivery stop from accepted quantities (what a COD customer pays). The
 * server computes the real invoice; this mirrors its rounding for whole-rupiah prices.
 */
export function estimateInvoice(stop: Pick<TripStopDto, 'lines' | 'vat'>, accepted: Record<string, string>): number {
  const sum = stop.lines.reduce((s, l) => s + Math.round(Number(l.netPrice) * Number(accepted[l.deliveryLineId] ?? l.qty) * 100) / 100, 0);
  if (!stop.vat || stop.vat.pricesIncludeVat) return Math.round(sum * 100) / 100;
  return Math.round((sum + Math.round(sum * Number(stop.vat.rate)) / 100) * 100) / 100;
}

/** DST-R11 at a glance: advance − approved expenses + cash collected = what the driver hands over. */
export function CashSummary({ cash }: { cash: TripCashDto }) {
  const row = (label: string, value: string, sign = '') => (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular">{sign}{formatRupiah(value)}</dd>
    </div>
  );
  return (
    <dl className="space-y-1 rounded-card bg-surface-2 p-3 text-sm" aria-label="Perhitungan setoran">
      {row('Uang jalan', cash.cashAdvance)}
      {row('Biaya sah', cash.expenseApproved, '− ')}
      {row('Tagihan tunai', cash.cashCollected, '+ ')}
      <div className="flex justify-between gap-3 border-t border-border pt-1 font-medium">
        <dt>Wajib setor tunai</dt>
        <dd className="tabular">{formatRupiah(cash.expectedDeposit)}</dd>
      </div>
      {Number(cash.giroCollected) > 0 ? row('Giro diserahkan (terpisah)', cash.giroCollected) : null}
      {Number(cash.expensePending) > 0 ? <p className="text-xs text-warning">Biaya menunggu approval: {formatRupiah(cash.expensePending)}</p> : null}
      {Number(cash.expenseRejected) > 0 ? <p className="text-xs text-muted">Biaya ditolak (tanggungan sopir): {formatRupiah(cash.expenseRejected)}</p> : null}
    </dl>
  );
}
