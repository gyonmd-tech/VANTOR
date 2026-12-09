import { z } from 'zod';
import { moneyString } from './common';

/** Accounting (M4): COA, auto journals, AP, payments, cash/bank, manual journals, periods, reports (spec 2026-11-10-m4-accounting-design). */

export const ACCOUNT_TYPES = { ASSET: 'Aset', LIABILITY: 'Kewajiban', EQUITY: 'Ekuitas', REVENUE: 'Pendapatan', EXPENSE: 'Beban' } as const;
export type AccountType = keyof typeof ACCOUNT_TYPES;

/** Report sections (SAK EP). The account type decides the normal balance; the group decides where it shows. */
export const REPORT_GROUPS = {
  CURRENT_ASSET: { label: 'Aset lancar', type: 'ASSET' },
  FIXED_ASSET: { label: 'Aset tidak lancar', type: 'ASSET' },
  CURRENT_LIABILITY: { label: 'Kewajiban jangka pendek', type: 'LIABILITY' },
  LONG_LIABILITY: { label: 'Kewajiban jangka panjang', type: 'LIABILITY' },
  EQUITY: { label: 'Ekuitas', type: 'EQUITY' },
  REVENUE: { label: 'Pendapatan usaha', type: 'REVENUE' },
  COGS: { label: 'Harga pokok penjualan', type: 'EXPENSE' },
  OPEX: { label: 'Beban operasional', type: 'EXPENSE' },
  OTHER_INCOME: { label: 'Pendapatan lain-lain', type: 'REVENUE' },
  OTHER_EXPENSE: { label: 'Beban lain-lain', type: 'EXPENSE' },
} as const;
export type ReportGroup = keyof typeof REPORT_GROUPS;

/** Posting keys (ADR-017): which account an automatic journal uses. */
export const MAPPING_KEYS = {
  INVENTORY: 'Persediaan',
  GRNI: 'Utang belum ditagih (GRNI)',
  AP: 'Utang usaha',
  VAT_IN: 'PPN masukan',
  PRICE_VARIANCE: 'Selisih harga beli',
  STOCK_VARIANCE: 'Beban selisih persediaan',
  OPENING_EQUITY: 'Ekuitas saldo awal',
  BANK_FEE: 'Beban administrasi bank',
  PURCHASE_DISCOUNT: 'Potongan pembelian',
  RETAINED_EARNINGS: 'Laba ditahan',
  AR: 'Piutang usaha',
  SALES_WHOLESALE: 'Penjualan grosir',
  SALES_RETURN: 'Retur & potongan penjualan',
  VAT_OUT: 'PPN keluaran',
  COGS: 'Harga pokok penjualan',
  CASH_VARIANCE: 'Beban selisih kas',
  EMPLOYEE_RECEIVABLE: 'Piutang karyawan',
  DELIVERY_FUEL: 'Beban BBM pengiriman',
  DELIVERY_TOLL: 'Beban tol & parkir pengiriman',
  DELIVERY_OTHER: 'Beban pengiriman lain-lain',
  OTHER_INCOME: 'Pendapatan lain-lain',
  SALES_RETAIL: 'Penjualan retail',
  DRAWER_CASH: 'Kas laci kasir',
  CARD_RECEIVABLE: 'Piutang EDC/QRIS',
  VOUCHER_LIABILITY: 'Utang voucher',
  MDR_FEE: 'Beban MDR',
  STORE_SUPPLIES: 'Beban ATK & perlengkapan toko',
  STORE_UTILITIES: 'Beban listrik, air & telepon toko',
  STORE_TRANSPORT: 'Beban transport toko',
  STORE_OTHER: 'Beban lain-lain toko',
  SALARY_EXPENSE: 'Beban gaji & tunjangan',
  OVERTIME_EXPENSE: 'Beban lembur',
  BPJS_EXPENSE: 'Beban BPJS perusahaan',
  TAX_ALLOWANCE_EXPENSE: 'Beban tunjangan PPh 21',
  SALARY_PAYABLE: 'Utang gaji',
  BPJS_PAYABLE: 'Utang BPJS',
  PPH21_PAYABLE: 'Utang PPh 21',
  BONUS_EXPENSE: 'Beban THR & bonus',
} as const;
export type MappingKey = keyof typeof MAPPING_KEYS;

export const JOURNAL_SOURCE_TYPES = {
  OPENING: 'Saldo awal stok',
  STOCK_ADJUSTMENT: 'Penyesuaian stok',
  STOCK_TRANSFER: 'Transfer stok',
  GOODS_RECEIPT: 'Penerimaan barang',
  PURCHASE_RETURN: 'Retur pembelian',
  SUPPLIER_INVOICE: 'Tagihan supplier',
  SUPPLIER_PAYMENT: 'Pembayaran supplier',
  CASH_VOUCHER: 'Bukti kas/bank',
  MANUAL: 'Jurnal manual',
  SALES_DELIVERY: 'Pengiriman penjualan',
  SALES_INVOICE: 'Faktur penjualan',
  SALES_RETURN: 'Retur penjualan',
  CUSTOMER_RECEIPT: 'Pelunasan pelanggan',
  SALESMAN_DEPOSIT: 'Setoran salesman',
  TRIP_ADVANCE: 'Uang jalan trip',
  TRIP_SETTLEMENT: 'Tutup trip',
  POS_SESSION: 'Ringkasan sesi kasir',
  POS_DEPOSIT: 'Setoran toko',
  POS_SETTLEMENT: 'Pencairan EDC/QRIS',
  PAYROLL: 'Penggajian',
  PAYROLL_PAYMENT: 'Pembayaran gaji',
  LOAN_DISBURSEMENT: 'Pencairan kasbon/pinjaman',
  LOAN_REPAYMENT: 'Pelunasan kasbon/pinjaman',
} as const;
export type JournalSourceType = keyof typeof JOURNAL_SOURCE_TYPES;

export const PAYMENT_STATUSES = { PENDING_APPROVAL: 'Menunggu approval', POSTED: 'Diposting', REJECTED: 'Ditolak' } as const;
export type PaymentStatus = keyof typeof PAYMENT_STATUSES;
export const VOUCHER_KINDS = { OUT: 'Kas keluar', IN: 'Kas masuk', TRANSFER: 'Transfer antar rekening' } as const;
export type VoucherKind = keyof typeof VOUCHER_KINDS;
export const AP_BUCKETS = { OVERDUE: 'Lewat jatuh tempo', WEEK: '≤ 7 hari', MONTH: '8–30 hari', LATER: '> 30 hari' } as const;
export type ApBucket = keyof typeof AP_BUCKETS;

/** Q5: cash vouchers at or above this amount need the finance manager (seeded approval rule). */
export const CASH_VOUCHER_APPROVAL_MIN = 5_000_000;

const isoDate = z.iso.date('Format tanggal YYYY-MM-DD');
const optionalDate = z
  .union([isoDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : undefined));
const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v ? v : null));
const optionalUuid = z
  .union([z.uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const positiveMoney = moneyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0');
const nonNegativeMoney = z
  .union([moneyString, z.literal('')])
  .optional()
  .transform((v) => (v ? v : '0'))
  .refine((v) => Number(v) >= 0, 'Tidak boleh minus');
const boolParam = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((v) => v === true || v === 'true' || v === '1');

export type Ref = { id: string; code: string; name: string };

// ── COA ──
export const accountInputSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d-\d{4}(\.\d{1,3})?$/, 'Format kode 1-1100 atau 6-1100.01'),
  name: z.string().trim().min(2).max(120),
  reportGroup: z.enum(Object.keys(REPORT_GROUPS) as [ReportGroup, ...ReportGroup[]]),
  parentId: optionalUuid,
  isPostable: z.boolean().default(true),
  isActive: z.boolean().default(true),
});
export type AccountInput = z.input<typeof accountInputSchema>;

export type AccountDto = {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  reportGroup: ReportGroup;
  parentId: string | null;
  isPostable: boolean;
  isActive: boolean;
  /** Has journal lines: type & postable flag are locked. */
  used: boolean;
};

export const mappingsInputSchema = z.object({
  mappings: z.array(z.object({ key: z.enum(Object.keys(MAPPING_KEYS) as [MappingKey, ...MappingKey[]]), accountId: z.uuid() })).min(1),
});
export type MappingDto = { key: MappingKey; label: string; account: Ref | null };

// ── Journals ──
export const journalListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  q: z.string().trim().max(100).optional(),
  from: optionalDate,
  to: optionalDate,
  sourceType: z.string().max(32).optional(),
  accountId: z.uuid().optional(),
  branchId: z.uuid().optional(),
  redirected: boolParam,
});
export type JournalListQuery = z.infer<typeof journalListQuerySchema>;

export type JournalLineDto = {
  lineNo: number;
  account: Ref;
  branch: { id: string; code: string } | null;
  partner: Ref | null;
  debit: string;
  credit: string;
  memo: string | null;
};
export type JournalDto = {
  id: string;
  entryNo: string;
  entryDate: string;
  kind: 'AUTO' | 'MANUAL';
  sourceType: string;
  sourceId: string | null;
  sourceNo: string | null;
  description: string;
  total: string;
  status: 'POSTED' | 'REVERSED';
  reversalOfId: string | null;
  redirectedFrom: string | null;
  createdAt: string;
  lines: JournalLineDto[];
};
export type JournalSummaryDto = Omit<JournalDto, 'lines'>;

const manualLine = z
  .object({
    accountId: z.uuid('Pilih akun'),
    branchId: optionalUuid,
    debit: nonNegativeMoney,
    credit: nonNegativeMoney,
    memo: optionalText(200),
  })
  .refine((l) => (Number(l.debit) > 0) !== (Number(l.credit) > 0), 'Isi debit atau kredit (salah satu)');
export const manualJournalInputSchema = z.object({
  entryDate: isoDate,
  description: z.string().trim().min(3).max(300),
  lines: z.array(manualLine).min(2, 'Minimal 2 baris'),
});
export type ManualJournalInput = z.input<typeof manualJournalInputSchema>;
export const reverseJournalSchema = z.object({ entryDate: isoDate, description: optionalText(300) });

export type ManualJournalDto = {
  id: string;
  docNo: string;
  entryDate: string;
  description: string;
  status: PaymentStatus;
  total: string;
  reversalOf: { id: string; entryNo: string } | null;
  journalId: string | null;
  createdBy: string;
  createdAt: string;
  lines: { lineNo: number; account: Ref; branch: { id: string; code: string } | null; debit: string; credit: string; memo: string | null }[];
};

// ── Periods ──
export const periodSchema = z.object({ year: z.coerce.number().int().min(2000).max(2100), month: z.coerce.number().int().min(1).max(12) });
export const reopenPeriodSchema = periodSchema.extend({ reason: z.string().trim().min(5, 'Tulis alasan (min. 5 huruf)').max(300) });
export type PeriodDto = {
  id: string;
  year: number;
  month: number;
  label: string;
  status: 'OPEN' | 'CLOSED';
  closedAt: string | null;
  closedBy: string | null;
  journalCount: number;
  redirectedCount: number;
};
export type ChecklistItemDto = { key: string; label: string; ok: boolean; blocking: boolean; detail: string };
export type PeriodChecklistDto = { period: PeriodDto; items: ChecklistItemDto[]; canClose: boolean };

// ── Cash & bank ──
export const cashAccountInputSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(16),
  name: z.string().trim().min(2).max(100),
  kind: z.enum(['CASH', 'BANK']),
  branchId: z.uuid('Pilih cabang'),
  bankName: optionalText(60),
  accountNo: optionalText(40),
  isActive: z.boolean().default(true),
});
export type CashAccountInput = z.input<typeof cashAccountInputSchema>;
export type CashAccountDto = {
  id: string;
  code: string;
  name: string;
  /** GIRO & SALESMAN are system accounts (ADR-020): money not in an office account yet. */
  kind: 'CASH' | 'BANK' | 'GIRO' | 'SALESMAN' | 'DRIVER';
  branch: { id: string; code: string; name: string };
  bankName: string | null;
  accountNo: string | null;
  isActive: boolean;
  account: Ref;
  balance: string;
};

export const cashVoucherInputSchema = z
  .object({
    kind: z.enum(['OUT', 'IN', 'TRANSFER']),
    cashAccountId: z.uuid('Pilih rekening'),
    toCashAccountId: optionalUuid,
    voucherDate: isoDate,
    amount: z
      .union([moneyString, z.literal('')])
      .optional()
      .transform((v) => (v ? v : undefined)),
    partyName: optionalText(100),
    reference: optionalText(60),
    description: z.string().trim().min(3).max(300),
    lines: z
      .array(z.object({ accountId: z.uuid('Pilih akun'), branchId: z.uuid('Pilih cabang'), amount: positiveMoney, memo: optionalText(200) }))
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'TRANSFER') {
      if (!v.toCashAccountId) ctx.addIssue({ code: 'custom', path: ['toCashAccountId'], message: 'Pilih rekening tujuan' });
      else if (v.toCashAccountId === v.cashAccountId) ctx.addIssue({ code: 'custom', path: ['toCashAccountId'], message: 'Rekening tujuan harus berbeda' });
      if (!v.amount || Number(v.amount) <= 0) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Isi nilai transfer' });
    } else if (v.lines.length === 0) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Isi minimal satu baris' });
  });
export type CashVoucherInput = z.input<typeof cashVoucherInputSchema>;

export type CashVoucherDto = {
  id: string;
  docNo: string;
  kind: VoucherKind;
  cashAccount: { id: string; code: string; name: string };
  toCashAccount: { id: string; code: string; name: string } | null;
  voucherDate: string;
  amount: string;
  partyName: string | null;
  reference: string | null;
  description: string;
  status: PaymentStatus;
  journalId: string | null;
  createdBy: string;
  createdAt: string;
  lines: { lineNo: number; account: Ref; branch: { id: string; code: string }; amount: string; memo: string | null }[];
};

export const accountingListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  q: z.string().trim().max(100).optional(),
  status: z.string().max(20).optional(),
  kind: z.string().max(12).optional(),
  supplierId: z.uuid().optional(),
  cashAccountId: z.uuid().optional(),
  from: optionalDate,
  to: optionalDate,
});
export type AccountingListQuery = z.infer<typeof accountingListQuerySchema>;

export const cashBookQuerySchema = z.object({ cashAccountId: z.uuid(), from: isoDate, to: isoDate });
export type CashBookDto = {
  account: CashAccountDto;
  from: string;
  to: string;
  opening: string;
  rows: { date: string; entryId: string; entryNo: string; sourceType: string; sourceNo: string | null; description: string; in: string; out: string; balance: string }[];
  totalIn: string;
  totalOut: string;
  closing: string;
};

// ── AP & payments ──
export const apListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  supplierId: z.uuid().optional(),
  bucket: z.enum(['OVERDUE', 'WEEK', 'MONTH', 'LATER']).optional(),
  status: z.enum(['OPEN', 'PAID', 'ALL']).default('OPEN'),
  q: z.string().trim().max(100).optional(),
});
export type ApListQuery = z.infer<typeof apListQuerySchema>;
export type ApItemDto = {
  id: string;
  kind: 'INVOICE' | 'DEBIT_NOTE';
  supplier: Ref;
  sourceId: string;
  docNo: string;
  supplierInvoiceNo: string | null;
  docDate: string;
  dueDate: string;
  amount: string;
  paid: string;
  outstanding: string;
  /** Positive = days past due; negative = days until due. */
  daysOverdue: number;
  bucket: ApBucket | null;
  status: 'OPEN' | 'PAID';
};
export type ApSummaryDto = { overdue: string; week: string; month: string; later: string; total: string; openCount: number; asOf: string };
export type ApAgingRowDto = { supplier: Ref; current: string; d1_30: string; d31_60: string; d61_90: string; over90: string; total: string };

export const paymentInputSchema = z.object({
  supplierId: z.uuid('Pilih supplier'),
  cashAccountId: z.uuid('Pilih rekening'),
  paymentDate: isoDate,
  reference: optionalText(60),
  bankFee: nonNegativeMoney,
  discount: nonNegativeMoney,
  notes: optionalText(500),
  allocations: z
    .array(z.object({ apItemId: z.uuid(), amount: moneyString.refine((v) => Number(v) !== 0, 'Tidak boleh 0') }))
    .min(1, 'Pilih minimal satu tagihan'),
});
export type PaymentInput = z.input<typeof paymentInputSchema>;
export type PaymentDto = {
  id: string;
  docNo: string;
  supplier: Ref;
  cashAccount: { id: string; code: string; name: string };
  paymentDate: string;
  reference: string | null;
  status: PaymentStatus;
  allocated: string;
  bankFee: string;
  discount: string;
  amount: string;
  notes: string | null;
  journalId: string | null;
  createdBy: string;
  createdAt: string;
  allocations: { apItem: ApItemDto; amount: string }[];
};
export type PaymentSummaryDto = Omit<PaymentDto, 'allocations'> & { allocationCount: number };

// ── Reports ──
export const reportQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  branchId: z.uuid().optional(),
  /** One column per branch (Q3). */
  byBranch: boolParam,
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export const ledgerQuerySchema = z.object({ accountId: z.uuid(), from: isoDate, to: isoDate, branchId: z.uuid().optional() });

export type ReportColumn = { key: string; label: string };
export type ReportRow = { account: Ref; values: string[] };
export type ReportSection = { group: ReportGroup; label: string; rows: ReportRow[]; totals: string[] };

export type TrialBalanceDto = {
  from: string;
  to: string;
  rows: { account: Ref & { type: AccountType; reportGroup: ReportGroup }; opening: string; debit: string; credit: string; closing: string }[];
  totals: { debit: string; credit: string; openingDebit: string; openingCredit: string; closingDebit: string; closingCredit: string };
  balanced: boolean;
};
export type ProfitLossDto = {
  from: string;
  to: string;
  columns: ReportColumn[];
  sections: ReportSection[];
  grossProfit: string[];
  operatingIncome: string[];
  netIncome: string[];
};
export type BalanceSheetDto = {
  asOf: string;
  columns: ReportColumn[];
  assets: ReportSection[];
  liabilities: ReportSection[];
  equity: ReportSection[];
  currentEarnings: string[];
  totalAssets: string[];
  totalLiabilitiesEquity: string[];
  balanced: boolean;
};
export type LedgerDto = {
  account: Ref & { type: AccountType };
  from: string;
  to: string;
  opening: string;
  rows: { date: string; entryId: string; entryNo: string; sourceType: string; sourceNo: string | null; description: string; branch: string | null; debit: string; credit: string; balance: string }[];
  totalDebit: string;
  totalCredit: string;
  closing: string;
};
export type CashFlowDto = {
  from: string;
  to: string;
  opening: string;
  sections: { key: 'OPERATING' | 'INVESTING' | 'FINANCING' | 'INTERNAL'; label: string; rows: { label: string; amount: string }[]; total: string }[];
  netChange: string;
  closing: string;
};

export type AccountingSummaryDto = {
  cashBalance: string;
  ap: ApSummaryDto;
  netIncomeMonth: string;
  pendingApprovals: number;
  failedEvents: number;
  redirectedOpen: number;
};

export type ReplayResultDto = { events: number; posted: number; skipped: number; failed: { eventId: string; type: string; error: string }[] };
