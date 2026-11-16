import { DomainError, Money, Quantity, clock } from '@vantor/domain-kit';

/**
 * Pure stock rules (spec m2-inventory, ADR-004, ADR-013). No I/O: every rule here is unit-tested.
 * Quantities are strings in BASE units with up to 4 decimals; costs are per base unit.
 */

/** "No batch" — stores never track batches; non-batch products use it everywhere (ADR-013). */
export const NIL_BATCH = '00000000-0000-0000-0000-000000000000';

export type WarehouseKind = 'STORE' | 'WAREHOUSE';

/** ADR-013: the warehouse rule set comes from the branch kind (STORE → store; WAREHOUSE/OFFICE → warehouse). */
export function warehouseKind(branchKind: string): WarehouseKind {
  return branchKind === 'STORE' ? 'STORE' : 'WAREHOUSE';
}

/**
 * Which batch a movement is recorded on.
 * - store, or a product without batch tracking → always NIL_BATCH (a given batch is dropped);
 * - warehouse + batch-tracked product → a real batch is required (INV-R02/ADR-013).
 */
export function resolveBatch(input: { kind: WarehouseKind; trackBatch: boolean; batchId: string | null; productCode: string }): string {
  if (input.kind === 'STORE' || !input.trackBatch) return NIL_BATCH;
  if (!input.batchId || input.batchId === NIL_BATCH) {
    throw new DomainError('INV_BATCH_REQUIRED', `Produk ${input.productCode} dilacak per batch: isi nomor batch`, { product: input.productCode });
  }
  return input.batchId;
}

/** INV-R01: a warehouse (and any TRANSIT location) never goes below zero; a store may (shown in Exceptions). */
export function assertBalanceAllowed(input: { kind: WarehouseKind; locationType: string; newQty: string; productCode: string; locationCode: string }): void {
  const mayGoNegative = input.kind === 'STORE' && input.locationType !== 'TRANSIT';
  if (!mayGoNegative && Quantity.of(input.newQty).isNegative()) {
    throw new DomainError(
      'INV_NEGATIVE_STOCK',
      `Stok ${input.productCode} di ${input.locationCode} tidak cukup (akan menjadi ${Quantity.of(input.newQty).toString()})`,
      { product: input.productCode, location: input.locationCode, newQty: Quantity.of(input.newQty).toString() },
    );
  }
}

/**
 * Moving average cost per base unit (ADR-004, INV-R03), 4 decimals.
 * When the company held nothing (or was negative because a store sold ahead of receipt),
 * the old average carries no information → the incoming cost becomes the average.
 */
export function movingAverage(oldQty: string, oldAvg: string, inQty: string, inCost: string): string {
  const q0 = Quantity.of(oldQty);
  const q1 = Quantity.of(inQty);
  if (!q1.isPositive()) throw new RangeError('Incoming qty must be positive');
  if (!q0.isPositive()) return Money.of(inCost).raw.toDecimalPlaces(4).toFixed(4);
  const total = Money.of(oldQty).times(oldAvg).plus(Money.of(inQty).times(inCost));
  return total.dividedBy(q0.plus(q1).toString()).raw.toDecimalPlaces(4).toFixed(4);
}

/** Value of a signed qty at a unit cost, full precision → rounded to 2 decimals (Rupiah). */
export function stockValue(qtyBase: string, unitCost: string): string {
  return Money.of(qtyBase).times(unitCost).round().toString();
}

// ── FEFO (INV-R04) ─────────────────────────────────────────────────────────

export type FefoCandidate = {
  locationId: string;
  locationCode: string;
  batchId: string;
  batchNo: string | null;
  /** YYYY-MM-DD or null (no expiry). */
  expiryDate: string | null;
  qtyOnHand: string;
};
export type FefoPick = { locationId: string; batchId: string; qty: string; expiryDate: string | null };

/** True when the batch is past its expiry date on `today` (the expiry day itself is still sellable). */
export function isExpired(expiryDate: string | null, today: string): boolean {
  return expiryDate !== null && expiryDate < today;
}

/**
 * First-Expired-First-Out: take from the nearest expiry first (no expiry last), then by location
 * code; expired batches and empty balances are skipped. Returns the picks and any shortage.
 */
export function allocateFefo(candidates: FefoCandidate[], qtyBase: string, today: string): { picks: FefoPick[]; shortage: string } {
  let remaining = Quantity.of(qtyBase);
  if (!remaining.isPositive()) return { picks: [], shortage: '0.0000' };
  const usable = candidates
    .filter((c) => Quantity.of(c.qtyOnHand).isPositive() && !isExpired(c.expiryDate, today))
    .sort((a, b) => {
      if (a.expiryDate !== b.expiryDate) {
        if (a.expiryDate === null) return 1;
        if (b.expiryDate === null) return -1;
        return a.expiryDate < b.expiryDate ? -1 : 1;
      }
      if (a.locationCode !== b.locationCode) return a.locationCode < b.locationCode ? -1 : 1;
      return (a.batchNo ?? '') < (b.batchNo ?? '') ? -1 : 1;
    });
  const picks: FefoPick[] = [];
  for (const c of usable) {
    if (!remaining.isPositive()) break;
    const take = Quantity.min(remaining, Quantity.of(c.qtyOnHand));
    picks.push({ locationId: c.locationId, batchId: c.batchId, qty: take.toString(), expiryDate: c.expiryDate });
    remaining = remaining.minus(take);
  }
  return { picks, shortage: remaining.isPositive() ? remaining.toString() : '0.0000' };
}

/** Nearest expiry among picks (kept on the transfer line for stores, ADR-013). */
export function nearestExpiry(picks: { expiryDate: string | null }[]): string | null {
  return picks.reduce<string | null>((min, p) => (p.expiryDate !== null && (min === null || p.expiryDate < min) ? p.expiryDate : min), null);
}

/** Days from `today` to `expiryDate` (both YYYY-MM-DD, UTC-safe). */
export function daysUntil(expiryDate: string, today: string): number {
  return Math.round((Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Reorder suggestion: when on hand + in transit < min, order up to max; else 0. */
export function reorderSuggestion(input: { onHand: string; inTransit: string; minQty: string; maxQty: string }): string {
  const position = Quantity.of(input.onHand).plus(input.inTransit);
  if (!position.lessThan(input.minQty)) return '0.0000';
  return Quantity.of(input.maxQty).minus(position).toString();
}

/** Default rack for an operation: the first active location of the preferred types, by code. */
export function pickDefaultLocation<T extends { code: string; type: string; isActive: boolean }>(locations: T[], preferTypes: string[]): T | null {
  for (const type of preferTypes) {
    const hit = locations.filter((l) => l.isActive && l.type === type).sort((a, b) => (a.code < b.code ? -1 : 1))[0];
    if (hit) return hit;
  }
  return null;
}

/** Today's date in Asia/Jakarta (UTC+7, no DST) as YYYY-MM-DD — expiry and FEFO run on local days. */
export function jakartaToday(now: Date = clock.now()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}
