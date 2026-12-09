import { DomainError, Money } from '@vantor/domain-kit';
import type { JournalSourceType, MappingKey } from '@vantor/contracts';

/**
 * Pure posting rules (ADR-017): business facts → a balanced journal draft.
 * Accounts are given as posting keys (resolved through account_mappings) or as explicit ids.
 */
export type DraftLine = {
  key?: MappingKey;
  accountId?: string;
  branchId: string | null;
  partnerId?: string | null;
  debit: string;
  credit: string;
  memo?: string | null;
};
export type JournalDraft = {
  date: string; // YYYY-MM-DD (Asia/Jakarta)
  sourceType: JournalSourceType;
  sourceId: string | null;
  sourceNo: string | null;
  description: string;
  lines: DraftLine[];
};

type Acc = { key: MappingKey } | { accountId: string };
type Amount = Money | string;

/** One line on the natural side: positive → debit, negative → credit. Zero → nothing. */
export function signed(acc: Acc, amount: Amount, branchId: string | null, extra: { partnerId?: string | null; memo?: string | null } = {}): DraftLine[] {
  const m = Money.of(amount).round();
  if (m.isZero()) return [];
  const abs = m.isNegative() ? Money.zero().minus(m) : m;
  return [{ ...acc, branchId, partnerId: extra.partnerId ?? null, memo: extra.memo ?? null, debit: m.isNegative() ? '0.00' : abs.toString(), credit: m.isNegative() ? abs.toString() : '0.00' }];
}
const dr = (acc: Acc, amount: Amount, branchId: string | null, extra?: { partnerId?: string | null; memo?: string | null }) => signed(acc, Money.of(amount), branchId, extra);
const cr = (acc: Acc, amount: Amount, branchId: string | null, extra?: { partnerId?: string | null; memo?: string | null }) => signed(acc, Money.zero().minus(Money.of(amount)), branchId, extra);

export function totals(lines: DraftLine[]): { debit: Money; credit: Money } {
  return {
    debit: Money.sum(lines.map((l) => Money.of(l.debit))),
    credit: Money.sum(lines.map((l) => Money.of(l.credit))),
  };
}

/** ACC-R01. Also rejects an empty journal and one-sided lines. */
export function assertBalanced(lines: DraftLine[]): Money {
  for (const l of lines) {
    const d = Money.of(l.debit);
    const c = Money.of(l.credit);
    if (d.isNegative() || c.isNegative() || (!d.isZero() && !c.isZero())) throw new DomainError('ACC_UNBALANCED', 'Setiap baris jurnal hanya berisi debit atau kredit, tidak minus.');
  }
  const t = totals(lines);
  if (!t.debit.equals(t.credit)) throw new DomainError('ACC_UNBALANCED', `Jurnal tidak seimbang: debit ${t.debit.toString()} ≠ kredit ${t.credit.toString()}.`);
  if (t.debit.isZero()) throw new DomainError('ACC_UNBALANCED', 'Jurnal tanpa nilai.');
  return t.debit;
}

/** Event timestamp → accounting date in Asia/Jakarta (UTC+7, no DST). */
export function jakartaDate(iso: string | Date): string {
  const t = typeof iso === 'string' ? new Date(iso).getTime() : iso.getTime();
  return new Date(t + 7 * 3600_000).toISOString().slice(0, 10);
}

// ── Stock (inventory.StockPosted) ──

export type StockLine = { warehouseId: string; qtyBase: string; unitCost: string };
const STOCK_SOURCES: Record<string, { source: JournalSourceType; counter: MappingKey | null; label: string }> = {
  OPENING: { source: 'OPENING', counter: 'OPENING_EQUITY', label: 'Saldo awal stok' },
  ADJ: { source: 'STOCK_ADJUSTMENT', counter: 'STOCK_VARIANCE', label: 'Penyesuaian stok' },
  TRF_OUT: { source: 'STOCK_TRANSFER', counter: null, label: 'Transfer stok keluar' },
  TRF_IN: { source: 'STOCK_TRANSFER', counter: null, label: 'Transfer stok masuk' },
  MOVE: { source: 'STOCK_TRANSFER', counter: null, label: 'Pindah rak' },
  // M6 (ADR-022): rack → STAGING inside one warehouse, same value → no journal.
  PCK: { source: 'STOCK_TRANSFER', counter: null, label: 'Picking ke staging' },
  // M5 (ADR-019): goods to customers & back — stock side only; money side comes from sales events.
  DO: { source: 'SALES_DELIVERY', counter: 'COGS', label: 'Pengiriman' },
  RTW: { source: 'SALES_DELIVERY', counter: 'COGS', label: 'Barang ditolak kembali' },
  SRT: { source: 'SALES_RETURN', counter: 'COGS', label: 'Retur penjualan masuk' },
};
/** Movement types journaled from purchasing events instead (ADR-017 §3). */
export const STOCK_TYPES_FROM_PURCHASING = new Set(['GR', 'RET']);
/** M7 (ADR-026): register sales & returns (source = the POS module) — their cost is in the drawer-session summary journal. */
export const STOCK_SOURCES_SUMMARIZED = new Set(['POS', 'PRN']);

/**
 * Inventory value change per branch, counter-booked to the movement type's key (opening equity,
 * stock variance) at the same branch. Transfers net to zero overall but move value between branches;
 * a transfer inside one branch gives no journal (null).
 */
export function stockJournal(
  e: { movementType: string; sourceType?: string; sourceId: string; sourceNo: string; date: string; lines: StockLine[] },
  branchOf: (warehouseId: string) => string,
): JournalDraft | null {
  if (STOCK_TYPES_FROM_PURCHASING.has(e.movementType)) return null;
  if (e.sourceType && STOCK_SOURCES_SUMMARIZED.has(e.sourceType) && (e.movementType === 'POS' || e.movementType === 'PRN')) return null;
  const rule = STOCK_SOURCES[e.movementType] ?? { source: 'STOCK_ADJUSTMENT' as const, counter: 'STOCK_VARIANCE' as const, label: `Pergerakan stok ${e.movementType}` };
  const byBranch = new Map<string, Money>();
  for (const l of e.lines) {
    const b = branchOf(l.warehouseId);
    byBranch.set(b, (byBranch.get(b) ?? Money.zero()).plus(Money.of(l.qtyBase).times(l.unitCost)));
  }
  const lines: DraftLine[] = [];
  let net = Money.zero();
  for (const [branchId, raw] of [...byBranch.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const v = raw.round();
    net = net.plus(v);
    lines.push(...signed({ key: 'INVENTORY' }, v, branchId));
    if (rule.counter) lines.push(...signed({ key: rule.counter }, Money.zero().minus(v), branchId));
  }
  // A transfer can differ by a few cents after per-branch rounding: book it as stock variance.
  if (!rule.counter && !net.isZero()) lines.push(...signed({ key: 'STOCK_VARIANCE' }, Money.zero().minus(net), [...byBranch.keys()].sort()[0]!));
  if (lines.length === 0) return null;
  return { date: e.date, sourceType: rule.source, sourceId: e.sourceId, sourceNo: e.sourceNo, description: `${rule.label} ${e.sourceNo}`, lines };
}

// ── Purchasing ──

export function goodsReceiptJournal(e: { receiptId: string; docNo: string; date: string; value: string; branchId: string; supplierId: string; supplierName: string }): JournalDraft | null {
  if (Money.of(e.value).isZero()) return null; // only bonus goods (cost 0)
  return {
    date: e.date,
    sourceType: 'GOODS_RECEIPT',
    sourceId: e.receiptId,
    sourceNo: e.docNo,
    description: `Penerimaan barang ${e.docNo} — ${e.supplierName}`,
    lines: [...dr({ key: 'INVENTORY' }, e.value, e.branchId), ...cr({ key: 'GRNI' }, e.value, e.branchId, { partnerId: e.supplierId })],
  };
}

export type InvoicePostingInfo = {
  invoiceId: string;
  docNo: string;
  supplierInvoiceNo: string;
  supplierId: string;
  supplierName: string;
  date: string;
  /** PKP: input VAT is a separate asset; non-PKP: VAT is already in the GR cost. */
  isPkp: boolean;
  vatAmount: string;
  total: string;
  /** GR value of the invoiced quantity, per branch (cost basis used when the goods were received). */
  grValueByBranch: { branchId: string; value: string }[];
  /** Branch that carries the AP line (largest GR value). */
  apBranchId: string;
};

/** Dr GRNI (GR value) + Dr VAT in (PKP) ± price variance / Cr AP (total). */
export function supplierInvoiceJournal(i: InvoicePostingInfo): JournalDraft {
  const lines: DraftLine[] = [];
  let gr = Money.zero();
  for (const g of i.grValueByBranch) {
    gr = gr.plus(Money.of(g.value).round());
    lines.push(...dr({ key: 'GRNI' }, g.value, g.branchId, { partnerId: i.supplierId }));
  }
  const vat = i.isPkp ? Money.of(i.vatAmount).round() : Money.zero();
  lines.push(...dr({ key: 'VAT_IN' }, vat, i.apBranchId));
  const total = Money.of(i.total).round();
  lines.push(...signed({ key: 'PRICE_VARIANCE' }, total.minus(gr).minus(vat), i.apBranchId, { memo: 'Selisih tagihan vs nilai penerimaan' }));
  lines.push(...cr({ key: 'AP' }, total, i.apBranchId, { partnerId: i.supplierId, memo: i.supplierInvoiceNo }));
  return { date: i.date, sourceType: 'SUPPLIER_INVOICE', sourceId: i.invoiceId, sourceNo: i.docNo, description: `Tagihan ${i.supplierInvoiceNo} (${i.docNo}) — ${i.supplierName}`, lines };
}

export type ReturnPostingInfo = {
  returnId: string;
  docNo: string;
  supplierId: string;
  supplierName: string;
  date: string;
  branchId: string;
  isPkp: boolean;
  vatRate: string;
  /** Value that left the stock ledger (moving average at the time). */
  stockValue: string;
  /** GR value of the part not invoiced yet → reduces GRNI. */
  uninvoicedGrValue: string;
  /** Invoice price (DPP) of the part already invoiced → debit note to AP (+ VAT for PKP). */
  invoicedDpp: string;
};

export function debitNoteAmount(r: Pick<ReturnPostingInfo, 'isPkp' | 'vatRate' | 'invoicedDpp'>): { dpp: Money; vat: Money; total: Money } {
  const dpp = Money.of(r.invoicedDpp).round();
  const vat = r.isPkp ? dpp.percent(r.vatRate).round() : Money.zero();
  return { dpp, vat, total: dpp.plus(vat) };
}

/** Dr GRNI (uninvoiced) + Dr AP (debit note) / Cr VAT in (PKP) / Cr Inventory (stock value) ± variance. */
export function purchaseReturnJournal(r: ReturnPostingInfo): JournalDraft | null {
  const dn = debitNoteAmount(r);
  const grni = Money.of(r.uninvoicedGrValue).round();
  const stock = Money.of(r.stockValue).round();
  const lines: DraftLine[] = [
    ...dr({ key: 'GRNI' }, grni, r.branchId, { partnerId: r.supplierId }),
    ...dr({ key: 'AP' }, dn.total, r.branchId, { partnerId: r.supplierId, memo: 'Nota debit retur' }),
    ...cr({ key: 'VAT_IN' }, dn.vat, r.branchId),
    ...cr({ key: 'INVENTORY' }, stock, r.branchId),
  ];
  // What the supplier owes back vs the stock value that left: the difference is a purchase price variance.
  lines.push(...signed({ key: 'PRICE_VARIANCE' }, stock.plus(dn.vat).minus(grni).minus(dn.total), r.branchId, { memo: 'Selisih nilai retur' }));
  if (lines.length === 0) return null;
  return { date: r.date, sourceType: 'PURCHASE_RETURN', sourceId: r.returnId, sourceNo: r.docNo, description: `Retur pembelian ${r.docNo} — ${r.supplierName}`, lines };
}

// ── Sales (M5): the money side; goods & HPP come from StockPosted DO/RTW/SRT ──

export type SalesMoney = { documentId: string; docNo: string; customerId: string; customerName: string; branchId: string; date: string; subtotal: string; vatAmount: string; total: string };

/** Dr AR (total) / Cr wholesale sales (excl. VAT) + Cr VAT out. */
export function salesInvoiceJournal(e: SalesMoney): JournalDraft {
  return {
    date: e.date,
    sourceType: 'SALES_INVOICE',
    sourceId: e.documentId,
    sourceNo: e.docNo,
    description: `Faktur ${e.docNo} — ${e.customerName}`,
    lines: [...dr({ key: 'AR' }, e.total, e.branchId, { partnerId: e.customerId }), ...cr({ key: 'SALES_WHOLESALE' }, e.subtotal, e.branchId), ...cr({ key: 'VAT_OUT' }, e.vatAmount, e.branchId)],
  };
}

/** Dr sales returns + Dr VAT out / Cr AR (credit note). */
export function salesReturnJournal(e: SalesMoney): JournalDraft {
  return {
    date: e.date,
    sourceType: 'SALES_RETURN',
    sourceId: e.documentId,
    sourceNo: e.docNo,
    description: `Retur penjualan ${e.docNo} — ${e.customerName}`,
    lines: [...dr({ key: 'SALES_RETURN' }, e.subtotal, e.branchId), ...dr({ key: 'VAT_OUT' }, e.vatAmount, e.branchId), ...cr({ key: 'AR' }, e.total, e.branchId, { partnerId: e.customerId, memo: 'Nota kredit' })],
  };
}

// ── Finance documents ──

export function paymentJournal(p: {
  paymentId: string;
  docNo: string;
  date: string;
  supplierId: string;
  supplierName: string;
  cashAccountId: string;
  cashBranchId: string;
  allocated: string;
  bankFee: string;
  discount: string;
  reference: string | null;
}): JournalDraft {
  const cash = Money.of(p.allocated).plus(p.bankFee).minus(p.discount);
  if (cash.isNegative()) throw new DomainError('ACC_PAYMENT_NEGATIVE', 'Potongan lebih besar dari yang dibayar.');
  return {
    date: p.date,
    sourceType: 'SUPPLIER_PAYMENT',
    sourceId: p.paymentId,
    sourceNo: p.docNo,
    description: `Pembayaran ${p.docNo} — ${p.supplierName}${p.reference ? ` (${p.reference})` : ''}`,
    lines: [
      ...dr({ key: 'AP' }, p.allocated, p.cashBranchId, { partnerId: p.supplierId }),
      ...dr({ key: 'BANK_FEE' }, p.bankFee, p.cashBranchId, { memo: 'Biaya transfer' }),
      ...cr({ accountId: p.cashAccountId }, cash, p.cashBranchId),
      ...cr({ key: 'PURCHASE_DISCOUNT' }, p.discount, p.cashBranchId, { memo: 'Potongan dari supplier' }),
    ],
  };
}

export function cashVoucherJournal(v: {
  voucherId: string;
  docNo: string;
  kind: 'OUT' | 'IN' | 'TRANSFER';
  date: string;
  description: string;
  cashAccountId: string;
  cashBranchId: string;
  toCashAccountId?: string | null;
  toCashBranchId?: string | null;
  amount: string;
  lines: { accountId: string; branchId: string; amount: string; memo: string | null }[];
}): JournalDraft {
  const head = { date: v.date, sourceType: 'CASH_VOUCHER' as const, sourceId: v.voucherId, sourceNo: v.docNo, description: `${v.docNo} — ${v.description}` };
  if (v.kind === 'TRANSFER') {
    return { ...head, lines: [...dr({ accountId: v.toCashAccountId! }, v.amount, v.toCashBranchId ?? v.cashBranchId), ...cr({ accountId: v.cashAccountId }, v.amount, v.cashBranchId)] };
  }
  const total = Money.sum(v.lines.map((l) => Money.of(l.amount))).round();
  const counter = v.lines.flatMap((l) => (v.kind === 'OUT' ? dr : cr)({ accountId: l.accountId }, l.amount, l.branchId, { memo: l.memo }));
  const cash = (v.kind === 'OUT' ? cr : dr)({ accountId: v.cashAccountId }, total, v.cashBranchId);
  return { ...head, lines: v.kind === 'OUT' ? [...counter, ...cash] : [...cash, ...counter] };
}

/** Reversal: same accounts, debit and credit swapped (ACC-R02 correction path). */
export function reversalLines<T extends { debit: string; credit: string }>(lines: T[]): T[] {
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}

/** Payroll approved (ADR-041 §6): expenses per branch ↔ salary, BPJS and PPh 21 payables. */
export function payrollRunJournal(e: {
  runId: string;
  runNo: string;
  date: string;
  byBranch: { branchId: string; departmentName?: string; salary: string; overtime: string; bonus?: string; taxAllowance: string; bpjsEmployer: string; pph21: string; bpjsPayable: string; receivable: string; net: string }[];
}): JournalDraft | null {
  // Expenses per branch × department (memo names the department); payables summed per branch.
  const expenses = e.byBranch.flatMap((b) => {
    const memo = b.departmentName ? { memo: `Dept. ${b.departmentName}` } : {};
    return [
      ...signed({ key: 'SALARY_EXPENSE' }, b.salary, b.branchId, memo),
      ...signed({ key: 'OVERTIME_EXPENSE' }, b.overtime, b.branchId, memo),
      ...signed({ key: 'BONUS_EXPENSE' }, b.bonus ?? '0', b.branchId, memo),
      ...signed({ key: 'TAX_ALLOWANCE_EXPENSE' }, b.taxAllowance, b.branchId, memo),
      ...signed({ key: 'BPJS_EXPENSE' }, b.bpjsEmployer, b.branchId, memo),
    ];
  });
  const branches = new Map<string, { net: Money; pph21: Money; bpjs: Money; receivable: Money }>();
  for (const b of e.byBranch) {
    const t = branches.get(b.branchId) ?? { net: Money.zero(), pph21: Money.zero(), bpjs: Money.zero(), receivable: Money.zero() };
    branches.set(b.branchId, { net: t.net.plus(b.net), pph21: t.pph21.plus(b.pph21), bpjs: t.bpjs.plus(b.bpjsPayable), receivable: t.receivable.plus(b.receivable) });
  }
  const payables = [...branches.entries()].flatMap(([branchId, t]) => [
    ...signed({ key: 'SALARY_PAYABLE' }, Money.zero().minus(t.net), branchId),
    ...signed({ key: 'PPH21_PAYABLE' }, Money.zero().minus(t.pph21), branchId),
    ...signed({ key: 'BPJS_PAYABLE' }, Money.zero().minus(t.bpjs), branchId),
    ...signed({ key: 'EMPLOYEE_RECEIVABLE' }, Money.zero().minus(t.receivable), branchId),
  ]);
  const lines = [...expenses, ...payables];
  if (!lines.length) return null;
  return { date: e.date, sourceType: 'PAYROLL', sourceId: e.runId, sourceNo: e.runNo, description: `Penggajian ${e.runNo}`, lines };
}

/** Salaries paid out: salary payable per branch ↔ the cash/bank account. */
export function payrollPaymentJournal(e: { paymentId: string; runNo: string; stage: number; date: string; cashAccountId: string; cashBranchId: string; byBranch: { branchId: string; amount: string }[] }): JournalDraft | null {
  const total = Money.sum(e.byBranch.map((b) => Money.of(b.amount))).round();
  if (total.isZero()) return null;
  return {
    date: e.date,
    sourceType: 'PAYROLL_PAYMENT',
    sourceId: e.paymentId,
    sourceNo: e.runNo,
    description: `Pembayaran gaji ${e.runNo} tahap ${e.stage}`,
    lines: [...e.byBranch.flatMap((b) => dr({ key: 'SALARY_PAYABLE' }, b.amount, b.branchId)), ...cr({ accountId: e.cashAccountId }, total, e.cashBranchId)],
  };
}

/** Kasbon/loan disbursed (receivable ↑, cash ↓) or repaid early (cash ↑, receivable ↓) — v0.12.2. */
export function payrollLoanJournal(e: { kind: 'DISBURSED' | 'REPAID'; refId: string; refNo: string; date: string; cashAccountId: string; cashBranchId: string; byBranch: { branchId: string; amount: string }[] }): JournalDraft | null {
  const total = Money.sum(e.byBranch.map((b) => Money.of(b.amount))).round();
  if (total.isZero()) return null;
  const out = e.kind === 'DISBURSED';
  const receivable = e.byBranch.flatMap((b) => (out ? dr : cr)({ key: 'EMPLOYEE_RECEIVABLE' }, b.amount, b.branchId));
  const cash = (out ? cr : dr)({ accountId: e.cashAccountId }, total, e.cashBranchId);
  return { date: e.date, sourceType: out ? 'LOAN_DISBURSEMENT' : 'LOAN_REPAYMENT', sourceId: e.refId, sourceNo: e.refNo, description: `${out ? 'Pencairan kasbon/pinjaman' : 'Pelunasan kasbon/pinjaman'} ${e.refNo}`, lines: out ? [...receivable, ...cash] : [...cash, ...receivable] };
}

