import { DomainError, Quantity, clock } from '@vantor/domain-kit';

/** Pure pricing rules (ADR-012). No I/O, so every rule is unit-tested. */

export const ALL_BRANCHES = '00000000-0000-0000-0000-000000000000';

export type PriceItem = {
  id: string;
  branchId: string; // ALL_BRANCHES = company-wide
  minQty: string;
  price: string;
  validFrom: string; // YYYY-MM-DD
};

/**
 * CORE-R21. Given all items of one (price list, product, unit):
 * 1) per (branch, minQty) take the newest item with validFrom ≤ date;
 * 2) if any branch-specific item applies, company-wide items are ignored;
 * 3) among tiers with minQty ≤ qty take the highest minQty.
 */
export function resolvePrice(
  items: PriceItem[],
  q: { branchId: string | null; qty: string; date: string },
): (PriceItem & { branchSpecific: boolean }) | null {
  const qty = Quantity.of(q.qty);
  const effective = new Map<string, PriceItem>();
  for (const it of items) {
    if (it.validFrom > q.date) continue; // scheduled, not yet valid
    if (it.branchId !== ALL_BRANCHES && it.branchId !== q.branchId) continue;
    const key = `${it.branchId}|${Quantity.of(it.minQty).toString()}`;
    const cur = effective.get(key);
    if (!cur || cur.validFrom < it.validFrom) effective.set(key, it);
  }
  const all = [...effective.values()];
  const branch = all.filter((i) => i.branchId !== ALL_BRANCHES);
  const pool = branch.length > 0 ? branch : all;
  const eligible = pool
    .filter((i) => !qty.raw.lessThan(Quantity.of(i.minQty).raw))
    .sort((a, b) => Quantity.of(b.minQty).raw.comparedTo(Quantity.of(a.minQty).raw));
  const best = eligible[0];
  return best ? { ...best, branchSpecific: best.branchId !== ALL_BRANCHES } : null;
}

/** CORE-R20: prices that took effect before today are history and cannot change. */
export function assertEditable(item: { validFrom: string }, today: string): void {
  if (item.validFrom < today) {
    throw new DomainError(
      'CORE_PRICE_HISTORY_IMMUTABLE',
      `Harga yang berlaku sejak ${item.validFrom} sudah menjadi riwayat. Buat harga baru dengan tanggal berlaku hari ini atau nanti.`,
    );
  }
}

/** Today's business date (Asia/Jakarta) as YYYY-MM-DD. */
export function jakartaToday(now: Date = clock.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
