import { DomainError, Money, Quantity } from '@vantor/domain-kit';
import { DENOMINATIONS, PROVIDER_METHODS, type DenominationCount, type MappingKey, type PaymentMethod, type PettyCategory, type RefundMethod } from '@vantor/contracts';

/** Pure POS rules (spec m7-pos, POS-R01..R16, ADR-026). No I/O. */

// ── Prices (same arithmetic as sales M5, kept here: modules share no domain code) ──

/** Net unit price after the promo % then the manual discount %, 4 decimals. */
export function netPrice(listPrice: string, promoPct: string, discPct: string): string {
  return Money.of(listPrice)
    .times(Money.of(1).minus(Money.of(promoPct).dividedBy(100)))
    .times(Money.of(1).minus(Money.of(discPct).dividedBy(100)))
    .raw.toDecimalPlaces(4)
    .toFixed(4);
}

export function lineAmount(net: string, qty: string): string {
  return Money.of(net).times(qty).round().toString();
}

/** Receipt totals; prices may include VAT (company tax setting). Rounded per receipt. */
export function receiptTotals(amounts: string[], vat: { vatRate: string; pricesIncludeVat: boolean }): { subtotal: string; vatAmount: string; total: string } {
  const sum = Money.sum(amounts.map((a) => Money.of(a))).round();
  const rate = Money.of(vat.vatRate).dividedBy(100);
  if (vat.pricesIncludeVat) {
    const subtotal = sum.dividedBy(Money.of(1).plus(rate)).round();
    return { subtotal: subtotal.toString(), vatAmount: sum.minus(subtotal).toString(), total: sum.toString() };
  }
  const vatAmount = sum.times(rate).round();
  return { subtotal: sum.toString(), vatAmount: vatAmount.toString(), total: sum.plus(vatAmount).toString() };
}

// ── Drawer ──

/** Σ pieces × denomination; unknown denominations are refused. */
export function denominationTotal(count: DenominationCount): string {
  let sum = Money.zero();
  for (const [k, n] of Object.entries(count)) {
    const d = Number(k);
    if (!(DENOMINATIONS as readonly number[]).includes(d)) throw new DomainError('POS_DENOMINATION_INVALID', `Pecahan ${k} tidak dikenal`);
    if (!Number.isInteger(n) || n < 0) throw new DomainError('POS_DENOMINATION_INVALID', 'Jumlah lembar/keping harus bilangan bulat ≥ 0');
    sum = sum.plus(Money.of(d).times(n));
  }
  return sum.round().toString();
}

export type DrawerFlows = { openingFloat: string; cashNet: string; cashRefunds: string; drops: string; petty: string; floatIn: string };

/** POS-R13: what should be in the drawer — float + cash sales (net of change) − cash refunds − drops − petty + float top-ups. */
export function expectedDrawer(f: DrawerFlows): string {
  return Money.of(f.openingFloat).plus(f.cashNet).minus(f.cashRefunds).minus(f.drops).minus(f.petty).plus(f.floatIn).round().toString();
}

/** POS-R05: variance = counted − expected; above the limit a note is required and the store head verifies. */
export function drawerVariance(counted: string, expected: string, maxAbs: number, note: string | null): { variance: string; needsVerify: boolean } {
  const v = Money.of(counted).minus(expected).round();
  const abs = v.isNegative() ? Money.zero().minus(v) : v;
  const over = abs.greaterThan(maxAbs);
  if (over && (!note || note.trim().length < 3)) throw new DomainError('POS_VARIANCE_NOTE_REQUIRED', `Selisih laci ${v.format()} melebihi batas ${Money.of(maxAbs).format()} — tulis penjelasannya`);
  return { variance: v.toString(), needsVerify: over };
}

// ── Discount authority (POS-R03) ──

export function discountAuthority(discPct: string, limits: { cashier: number; head: number }): 'NONE' | 'PIN' {
  const pct = Number(discPct);
  if (pct < 0 || pct > 100) throw new DomainError('POS_DISCOUNT_INVALID', 'Diskon 0–100%');
  if (pct <= limits.cashier) return 'NONE';
  if (pct <= limits.head) return 'PIN';
  throw new DomainError('POS_DISCOUNT_TOO_HIGH', `Diskon ${pct}% melebihi batas Kepala Toko (${limits.head}%)`);
}

// ── Payments (POS-R10/R11) ──

export type PaymentLine = { method: PaymentMethod | 'EXCHANGE'; amount: string; providerId?: string | null; reference?: string | null };
export type PaymentResult = { tendered: string; cash: string; cashNet: string; nonCash: string; change: string; credit: string };

/**
 * Non-cash methods (provider, voucher, exchange credit) never exceed the total and never give change;
 * cash covers the rest and gives change; what is still open becomes a bon only when allowed.
 */
export function settlePayments(total: string, payments: PaymentLine[], opts: { allowCredit: boolean }): PaymentResult {
  const t = Money.of(total).round();
  let cash = Money.zero();
  let nonCash = Money.zero();
  for (const p of payments) {
    const a = Money.of(p.amount).round();
    if (!a.greaterThan(0)) throw new DomainError('POS_PAYMENT_INVALID', 'Nominal pembayaran harus lebih dari 0');
    if ((PROVIDER_METHODS as readonly string[]).includes(p.method)) {
      if (!p.providerId) throw new DomainError('POS_PROVIDER_REQUIRED', `Pilih penyedia untuk ${p.method}`);
      if (!p.reference || p.reference.trim().length < 3) throw new DomainError('POS_REFERENCE_REQUIRED', `Isi nomor referensi ${p.method} dari mesin/aplikasi`);
    }
    if (p.method === 'CASH') cash = cash.plus(a);
    else nonCash = nonCash.plus(a);
  }
  if (nonCash.greaterThan(t)) throw new DomainError('POS_PAYMENT_EXCEEDS', 'Pembayaran non-tunai melebihi total — kembalian hanya dari tunai');
  const rest = t.minus(nonCash);
  let change = Money.zero();
  let credit = Money.zero();
  if (cash.greaterThan(rest)) change = cash.minus(rest);
  else if (cash.lessThan(rest)) {
    if (!opts.allowCredit) throw new DomainError('POS_PAYMENT_SHORT', `Pembayaran kurang ${rest.minus(cash).format()}`);
    credit = rest.minus(cash);
  }
  return { tendered: cash.plus(nonCash).toString(), cash: cash.toString(), cashNet: cash.minus(change).toString(), nonCash: nonCash.toString(), change: change.toString(), credit: credit.toString() };
}

// ── Bon (POS-R09) ──

export type CreditCheck = { creditLimit: string; termDays: number; exposure: string; amount: string; overdueDays: number; overdueThreshold: number; tolerancePct: number };

/** OK within the limit, PIN up to the tolerance above it, refused beyond, for cash customers, or with old overdue invoices. */
export function creditDecision(c: CreditCheck): 'OK' | 'PIN' {
  if (c.termDays <= 0 || !Money.of(c.creditLimit).greaterThan(0)) throw new DomainError('POS_CREDIT_NOT_ALLOWED', 'Pelanggan ini tidak punya fasilitas kredit — bayar lunas');
  if (c.overdueDays > c.overdueThreshold) throw new DomainError('POS_CREDIT_OVERDUE', `Ada faktur lewat jatuh tempo ${c.overdueDays} hari — lunasi dulu sebelum bon baru`);
  const after = Money.of(c.exposure).plus(c.amount);
  if (!after.greaterThan(c.creditLimit)) return 'OK';
  const ceiling = Money.of(c.creditLimit).plus(Money.of(c.creditLimit).percent(c.tolerancePct));
  if (!after.greaterThan(ceiling)) return 'PIN';
  throw new DomainError('POS_CREDIT_LIMIT', `Piutang setelah bon ${after.round().format()} melebihi limit ${Money.of(c.creditLimit).format()} + ${c.tolerancePct}%`);
}

// ── Returns (POS-R12) ──

export function assertReturnWindow(saleDate: string, today: string, days: number): void {
  const age = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${saleDate}T00:00:00Z`)) / 86_400_000);
  if (age > days) throw new DomainError('POS_RETURN_EXPIRED', `Struk sudah ${age} hari — batas retur ${days} hari`);
}

export function assertReturnable(line: { qty: string; qtyReturned: string }, requested: string, label: string): void {
  const left = Quantity.of(line.qty).minus(line.qtyReturned);
  if (Quantity.of(requested).greaterThan(left)) throw new DomainError('POS_RETURN_QTY', `${label}: sisa yang bisa diretur ${left.toString()}`);
}

export function assertRefund(method: RefundMethod, sale: { creditAmount: string; hasProvider: boolean }, providerId: string | null): void {
  if (method === 'CREDIT_NOTE' && !Money.of(sale.creditAmount).greaterThan(0)) throw new DomainError('POS_REFUND_INVALID', 'Kurangi bon hanya untuk struk dengan bon');
  if (method === 'ORIGINAL') {
    if (!sale.hasProvider) throw new DomainError('POS_REFUND_INVALID', 'Struk ini tidak dibayar non-tunai — pilih tunai atau voucher');
    if (!providerId) throw new DomainError('POS_PROVIDER_REQUIRED', 'Pilih penyedia untuk pengembalian non-tunai');
  }
}

// ── Settlement (POS-R15) ──

export function mdrAmount(gross: string, pct: string): string {
  return Money.of(gross).percent(pct).round().toString();
}

export function settlementResult(gross: string, pct: string, received: string, reason: string | null): { mdr: string; expectedNet: string; difference: string } {
  const mdr = mdrAmount(gross, pct);
  const expectedNet = Money.of(gross).minus(mdr).round();
  const difference = Money.of(received).minus(expectedNet).round();
  if (!difference.isZero() && (!reason || reason.trim().length < 3)) throw new DomainError('POS_SETTLEMENT_REASON_REQUIRED', `Dana diterima berbeda ${difference.format()} dari seharusnya — tulis alasannya`);
  return { mdr, expectedNet: expectedNet.toString(), difference: difference.toString() };
}

// ── Session journal (ADR-026) ──

export const PETTY_KEYS: Record<PettyCategory, MappingKey> = { SUPPLIES: 'STORE_SUPPLIES', UTILITIES: 'STORE_UTILITIES', TRANSPORT: 'STORE_TRANSPORT', OTHER: 'STORE_OTHER' };

export type JLine = { key?: MappingKey; accountId?: string; branchId: string; partnerId?: string | null; debit: string; credit: string; memo?: string | null };
export type SessionFigures = {
  retailSubtotal: string;
  wholesaleSubtotal: string;
  salesVat: string;
  cashNet: string;
  card: string;
  voucherUsed: string;
  exchangeIn: string;
  credit: { customerId: string; amount: string }[];
  returnSubtotal: string;
  returnVat: string;
  refundCash: string;
  refundCard: string;
  voucherIssued: string;
  exchangeOut: string;
  creditNotes: { customerId: string; amount: string }[];
  salesCost: string;
  returnCost: string;
  drops: string;
  petty: { category: PettyCategory; amount: string }[];
  floatIn: string;
  variance: string;
  counted: string;
};

/**
 * Summary journal of a closed drawer session. With the opening float journal (Dr drawer / Cr safe)
 * the drawer account ends at zero: everything counted goes back to the store safe.
 */
export function sessionJournalLines(f: SessionFigures, branchId: string, safeAccountId: string): JLine[] {
  const out: JLine[] = [];
  const add = (acc: { key: MappingKey } | { accountId: string }, amount: string | Money, side: 'D' | 'C', extra: { partnerId?: string | null; memo?: string } = {}) => {
    const m = Money.of(amount instanceof Money ? amount.toString() : amount).round();
    if (m.isZero()) return;
    // A negative amount flips to the other side.
    const neg = m.isNegative();
    const abs = (neg ? Money.zero().minus(m) : m).toString();
    const debit = (side === 'D') !== neg;
    out.push({ ...acc, branchId, debit: debit ? abs : '0.00', credit: debit ? '0.00' : abs, ...(extra.partnerId ? { partnerId: extra.partnerId } : {}), ...(extra.memo ? { memo: extra.memo } : {}) });
  };
  // Sales: the money side (cash, cards, vouchers, exchange credit, bon) / revenue + VAT.
  add({ key: 'DRAWER_CASH' }, Money.of(f.cashNet).plus(f.exchangeIn), 'D');
  add({ key: 'CARD_RECEIVABLE' }, f.card, 'D');
  add({ key: 'VOUCHER_LIABILITY' }, f.voucherUsed, 'D');
  for (const c of f.credit) add({ key: 'AR' }, c.amount, 'D', { partnerId: c.customerId, memo: 'Bon kasir' });
  add({ key: 'SALES_RETAIL' }, f.retailSubtotal, 'C');
  add({ key: 'SALES_WHOLESALE' }, f.wholesaleSubtotal, 'C');
  add({ key: 'VAT_OUT' }, Money.of(f.salesVat).minus(f.returnVat), 'C');
  // Returns: contra revenue / refunds.
  add({ key: 'SALES_RETURN' }, f.returnSubtotal, 'D');
  add({ key: 'DRAWER_CASH' }, Money.of(f.refundCash).plus(f.exchangeOut), 'C');
  add({ key: 'CARD_RECEIVABLE' }, f.refundCard, 'C');
  add({ key: 'VOUCHER_LIABILITY' }, f.voucherIssued, 'C');
  for (const c of f.creditNotes) add({ key: 'AR' }, c.amount, 'C', { partnerId: c.customerId, memo: 'Nota kredit retur kasir' });
  // Cost of goods (net of goods returned).
  const cogs = Money.of(f.salesCost).minus(f.returnCost);
  add({ key: 'COGS' }, cogs, 'D');
  add({ key: 'INVENTORY' }, cogs, 'C');
  // Cash moves inside the session.
  add({ accountId: safeAccountId }, f.drops, 'D', { memo: 'Ambil uang laci ke brankas' });
  add({ key: 'DRAWER_CASH' }, f.drops, 'C');
  for (const p of f.petty) {
    add({ key: PETTY_KEYS[p.category] }, p.amount, 'D', { memo: 'Kas kecil' });
    add({ key: 'DRAWER_CASH' }, p.amount, 'C');
  }
  add({ key: 'DRAWER_CASH' }, f.floatIn, 'D');
  add({ accountId: safeAccountId }, f.floatIn, 'C', { memo: 'Tambah modal laci' });
  // Variance, then everything counted goes back to the safe.
  add({ key: 'CASH_VARIANCE' }, Money.zero().minus(f.variance), 'D', { memo: 'Selisih laci' });
  add({ key: 'DRAWER_CASH' }, f.variance, 'D');
  add({ accountId: safeAccountId }, f.counted, 'D', { memo: 'Uang laci ke brankas saat sesi ditutup' });
  add({ key: 'DRAWER_CASH' }, f.counted, 'C');
  return out;
}

/** Same account/side/partner lines merged (one line per account in the journal). */
export function mergeLines(lines: JLine[]): JLine[] {
  const by = new Map<string, JLine>();
  for (const l of lines) {
    const k = `${l.key ?? ''}|${l.accountId ?? ''}|${l.partnerId ?? ''}`;
    const prev = by.get(k);
    if (!prev) {
      by.set(k, { ...l });
      continue;
    }
    const net = Money.of(prev.debit).minus(prev.credit).plus(l.debit).minus(l.credit).round();
    prev.debit = net.isNegative() ? '0.00' : net.toString();
    prev.credit = net.isNegative() ? Money.zero().minus(net).toString() : '0.00';
    if (!prev.memo && l.memo) prev.memo = l.memo;
  }
  return [...by.values()].filter((l) => !(Money.of(l.debit).isZero() && Money.of(l.credit).isZero()));
}

export function isBalanced(lines: JLine[]): boolean {
  return Money.sum(lines.map((l) => Money.of(l.debit))).round().equals(Money.sum(lines.map((l) => Money.of(l.credit))).round());
}

// ── Voucher codes ──

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** 12 chars from a random source, readable (no 0/O/1/I), grouped: V-XXXX-XXXX-XXXX. */
export function voucherCode(randomBytes: Uint8Array): string {
  if (randomBytes.length < 12) throw new Error('need 12 random bytes');
  let s = '';
  for (let i = 0; i < 12; i++) s += ALPHABET[randomBytes[i]! % ALPHABET.length];
  return `V-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}
