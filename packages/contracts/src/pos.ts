import { z } from 'zod';
import { moneyString, qtyString } from './common';
import { orgCodeSchema } from './organization';
import { deviceProfileSchema, voidInSchema, type DeviceProfile } from './pos-devices';

/** POS kasir (M7, spec 2026-11-12-m7-pos-design, ADR-025/026/027). */

export const PAYMENT_METHODS = { CASH: 'Tunai', QRIS: 'QRIS', DEBIT: 'Kartu debit', CREDIT_CARD: 'Kartu kredit', EWALLET: 'E-wallet', TRANSFER: 'Transfer', VOUCHER: 'Voucher', EXCHANGE: 'Tukar barang' } as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
/** Methods that go through a provider (clearing account + MDR, ADR-026). */
export const PROVIDER_METHODS = ['QRIS', 'DEBIT', 'CREDIT_CARD', 'EWALLET', 'TRANSFER'] as const;
export type ProviderMethod = (typeof PROVIDER_METHODS)[number];
export const DAY_STATUSES = { OPEN: 'Buka', CLOSED: 'Tutup' } as const;
export type DayStatus = keyof typeof DAY_STATUSES;
export const SESSION_STATUSES = { OPEN: 'Berjalan', CLOSED: 'Ditutup', VERIFIED: 'Diverifikasi' } as const;
export type SessionStatus = keyof typeof SESSION_STATUSES;
export const REFUND_METHODS = { CASH: 'Tunai', VOUCHER: 'Voucher toko', ORIGINAL: 'Ke metode asal', CREDIT_NOTE: 'Kurangi bon' } as const;
export type RefundMethod = keyof typeof REFUND_METHODS;
export const RETURN_CONDITIONS = { GOOD: 'Bagus — kembali ke rak', DAMAGED: 'Rusak/ED — karantina' } as const;
export type ReturnCondition = keyof typeof RETURN_CONDITIONS;
export const CASH_MOVE_KINDS = { DROP: 'Ambil ke brankas', PETTY: 'Kas kecil', FLOAT_IN: 'Tambah modal' } as const;
export type CashMoveKind = keyof typeof CASH_MOVE_KINDS;
export const PETTY_CATEGORIES = { SUPPLIES: 'ATK & perlengkapan', UTILITIES: 'Listrik, air & telepon', TRANSPORT: 'Transport', OTHER: 'Lain-lain' } as const;
export type PettyCategory = keyof typeof PETTY_CATEGORIES;
export const OVERRIDE_KINDS = { DISCOUNT: 'Diskon', CREDIT_LIMIT: 'Bon melewati limit', RETURN: 'Retur', CASH_DROP: 'Ambil uang laci', PETTY_CASH: 'Kas kecil', VARIANCE: 'Verifikasi selisih' } as const;
export type OverrideKind = keyof typeof OVERRIDE_KINDS;
/** Rupiah notes & coins counted in the drawer (POS-R05). */
export const DENOMINATIONS = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100] as const;
export const RECEIPT_PHOTO_MAX_BYTES = 400_000;

type Ref = { id: string; code: string; name: string };
const isoDate = z.iso.date('Format tanggal YYYY-MM-DD');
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
const nonNegMoney = moneyString.refine((v) => Number(v) >= 0, 'Tidak boleh minus');
const positiveQty = qtyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0');
const percent = z
  .union([moneyString, z.literal('')])
  .optional()
  .transform((v) => (v ? v : '0'))
  .refine((v) => Number(v) >= 0 && Number(v) <= 100, '0–100');
/** Counted drawer: { "100000": 3, "50000": 2, ... } — pieces per denomination. */
export const denominationCountSchema = z.record(z.string().regex(/^\d+$/), z.coerce.number().int().min(0).max(100_000));
export type DenominationCount = Record<string, number>;
const clientId = z.uuid('clientId tidak valid');
const optionalToken = z
  .union([z.string().trim().min(16).max(128), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const dataUrl = (maxBytes: number) =>
  z
    .string()
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Gambar tidak valid')
    .max(Math.ceil((maxBytes * 4) / 3) + 64, 'Gambar terlalu besar');

// ── Master (P1) ──
export const terminalInputSchema = z.object({
  code: orgCodeSchema,
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(80),
  warehouseId: z.uuid('Pilih gudang toko'),
  receiptWidth: z.coerce.number().refine((v) => v === 58 || v === 80, 'Pilih 58 atau 80 mm').default(80),
  isActive: z.boolean().default(true),
  /** M7c: devices of this register (ADR-029 §1). */
  deviceProfile: deviceProfileSchema.optional(),
});
export type TerminalInput = z.input<typeof terminalInputSchema>;
export type TerminalDto = {
  id: string;
  code: string;
  name: string;
  branch: Ref;
  warehouse: Ref;
  location: { id: string; code: string };
  receiptWidth: number;
  deviceProfile: DeviceProfile;
  isActive: boolean;
  activated: boolean;
  activatedAt: string | null;
  activationPending: boolean;
  lastSeenAt: string | null;
  /** M7b: last offline sync, events the device last said were waiting, receipt numbers left. */
  lastSyncAt: string | null;
  queueReported: number;
  numbersLeft: number | null;
  openDay: { id: string; businessDate: string } | null;
  openSession: { id: string; cashier: string } | null;
};
export const terminalActivateSchema = z.object({
  terminalCode: z.string().trim().toUpperCase().min(2).max(24),
  activationCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}$/, 'Kode aktivasi 8 karakter'),
});
export type TerminalActivateInput = z.input<typeof terminalActivateSchema>;

export const providerInputSchema = z.object({
  code: orgCodeSchema,
  name: z.string().trim().min(2).max(80),
  method: z.enum(PROVIDER_METHODS),
  mdrPct: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim() || '0')
    .refine((v) => /^\d{1,2}(\.\d{1,4})?$/.test(v) && Number(v) <= 10, 'MDR 0–10% (maks. 4 desimal)'),
  bankCashAccountId: optionalUuid,
  isActive: z.boolean().default(true),
});
export type ProviderInput = z.input<typeof providerInputSchema>;
export type ProviderDto = { id: string; code: string; name: string; method: ProviderMethod; mdrPct: string; bankCashAccount: { id: string; code: string; name: string } | null; isActive: boolean; unsettled: string };

export const pinSetSchema = z
  .object({
    currentPassword: z.string().min(1, 'Isi kata sandi Anda'),
    pin: z.string().regex(/^\d{6}$/, 'PIN 6 angka'),
    pinConfirm: z.string(),
  })
  .refine((v) => v.pin === v.pinConfirm, { path: ['pinConfirm'], message: 'PIN tidak sama' })
  .refine((v) => !/^(\d)\1{5}$/.test(v.pin) && !['123456', '654321', '012345'].includes(v.pin), { path: ['pin'], message: 'PIN terlalu mudah ditebak' });
export type PinSetInput = z.input<typeof pinSetSchema>;

// ── Override (PIN Kepala Toko) ──
export const overrideRequestSchema = z.object({
  kind: z.enum(Object.keys(OVERRIDE_KINDS) as [OverrideKind, ...OverrideKind[]]),
  username: z.string().trim().min(3, 'Username atasan').max(64),
  pin: z.string().regex(/^\d{6}$/, 'PIN 6 angka'),
  value: optionalText(40),
  context: optionalText(200),
});
export type OverrideRequest = z.input<typeof overrideRequestSchema>;
export type OverrideGrantDto = { token: string; kind: OverrideKind; approver: { id: string; fullName: string }; expiresAt: string; maxDiscountPct: number | null };

// ── Day & drawer session (P2) ──
export const dayOpenSchema = z.object({ clientId });
export const sessionOpenSchema = z.object({ clientId, count: denominationCountSchema });
export type SessionOpenInput = z.input<typeof sessionOpenSchema>;
export const sessionCloseSchema = z.object({ count: denominationCountSchema, note: optionalText(300) });
export type SessionCloseInput = z.input<typeof sessionCloseSchema>;
export const sessionVerifySchema = z.object({ note: optionalText(300) });

export type SessionTotals = {
  sales: number;
  salesTotal: string;
  returns: number;
  returnsTotal: string;
  byMethod: { method: PaymentMethod; provider: string | null; amount: string }[];
  creditTotal: string;
  discountTotal: string;
  cashIn: string;
  change: string;
  cashRefunds: string;
  drops: string;
  petty: string;
  floatIn: string;
  vouchersIssued: string;
  overrides: number;
};
export type PosSessionDto = {
  id: string;
  docNo: string;
  status: SessionStatus;
  terminal: { id: string; code: string; name: string };
  branch: Ref;
  cashier: { id: string; fullName: string };
  businessDate: string;
  openedAt: string;
  closedAt: string | null;
  openingFloat: string;
  openingCount: DenominationCount | null;
  closingCount: DenominationCount | null;
  countedCash: string | null;
  expectedCash: string;
  variance: string | null;
  varianceNote: string | null;
  needsVerify: boolean;
  verifiedBy: string | null;
  verifiedAt: string | null;
  journal: { id: string; entryNo: string } | null;
  totals: SessionTotals;
};
export type PosSessionSummaryDto = Pick<PosSessionDto, 'id' | 'docNo' | 'status' | 'terminal' | 'branch' | 'cashier' | 'businessDate' | 'openedAt' | 'closedAt' | 'expectedCash' | 'countedCash' | 'variance' | 'needsVerify'> & { salesTotal: string; sales: number };

export type PosContextDto = {
  terminal: TerminalDto;
  day: { id: string; businessDate: string; status: DayStatus } | null;
  session: PosSessionDto | null;
  /** Another cashier's session that is still open on this terminal (handover needed). */
  otherSession: { id: string; cashier: string } | null;
  cashier: { id: string; fullName: string; username: string; canOverride: boolean };
  store: Ref;
  providers: { id: string; code: string; name: string; method: ProviderMethod }[];
  limits: { maxDiscountCashier: number; maxDiscountHead: number; cashDropAt: number; returnPinFrom: number; returnDays: number; drawerVarianceMax: number };
  tax: { vatRate: string; pricesIncludeVat: boolean };
  /** M7c: weighed-item barcode format (Pengaturan › Kasir). */
  weighed: { prefix: string; pluLength: number; value: 'WEIGHT' | 'PRICE'; decimals: number };
};

// ── Quick items: the store's best sellers for one-tap selling (register redesign) ──
export type PosQuickItemsDto = { productIds: string[]; categories: { id: string; name: string }[] };

// ── Catalog for the register (cached in the browser for fast scanning) ──
export type PosCatalogItem = {
  productId: string;
  code: string;
  name: string;
  categoryId: string | null;
  baseUom: string;
  /** M7c: sold per KG (scale / weighed barcode). */
  soldByWeight: boolean;
  barcodes: { code: string; uom: string }[];
  uoms: { code: string; factor: string; price: string | null }[];
};

// ── Sale (P3/P4) ──
const saleLine = z.object({
  productId: z.uuid(),
  uomCode: z.string().trim().toUpperCase().min(1).max(8),
  qty: positiveQty,
  discPct: percent,
  overrideToken: optionalToken,
  /** M7c: how the quantity of a weighed item was taken (POS-R26). */
  weightSource: z.enum(['SCALE', 'MANUAL', 'BARCODE']).nullable().optional().transform((v) => v ?? null),
});
const salePayment = z.object({
  method: z.enum(Object.keys(PAYMENT_METHODS) as [PaymentMethod, ...PaymentMethod[]]),
  providerId: optionalUuid,
  reference: optionalText(60),
  amount: positiveMoney,
  voucherCode: optionalText(20),
});
export const salePreviewSchema = z.object({
  customerId: optionalUuid,
  lines: z.array(saleLine).min(1, 'Belum ada barang').max(200),
});
export type SalePreviewInput = z.input<typeof salePreviewSchema>;
export const saleInputSchema = salePreviewSchema.extend({
  clientId,
  payments: z.array(salePayment).max(8).default([]),
  /** Part not paid now becomes a bon (wholesale customer only, POS-R09). */
  credit: z.boolean().default(false),
  creditOverrideToken: optionalToken,
  /** Total the register showed; a different server total → 409 POS_PRICE_CHANGED. */
  expectedTotal: moneyString,
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  /** M7c (POS-R28): lines taken off this cart before payment. */
  voids: z.array(voidInSchema).max(200).default([]),
});
export type SaleInput = z.input<typeof saleInputSchema>;
export type SalePayment = z.input<typeof salePayment>;

export type PricedLineDto = {
  key: number;
  productId: string;
  code: string;
  name: string;
  uomCode: string;
  qty: string;
  listPrice: string;
  promoPct: string;
  discPct: string;
  netPrice: string;
  amount: string;
  isBonus: boolean;
  promotion: { code: string; name: string } | null;
};
export type SalePreviewDto = {
  customer: { id: string; code: string; name: string; priceList: string; creditLimit: string; exposure: string; overdueDays: number; termDays: number } | null;
  lines: PricedLineDto[];
  grossAmount: string;
  discountAmount: string;
  subtotal: string;
  vatAmount: string;
  total: string;
};
export type SaleLineDto = PricedLineDto & { id: string; lineNo: number; qtyReturned: string; factor: string };
export type SalePaymentDto = { method: PaymentMethod; provider: string | null; reference: string | null; amount: string; voucherCode: string | null };
export type SaleDto = {
  id: string;
  docNo: string;
  clientId: string;
  terminal: { id: string; code: string; name: string };
  branch: Ref;
  cashier: { id: string; fullName: string };
  customer: { id: string; code: string; name: string } | null;
  saleDate: string;
  occurredAt: string;
  lines: SaleLineDto[];
  payments: SalePaymentDto[];
  grossAmount: string;
  discountAmount: string;
  subtotal: string;
  vatAmount: string;
  vatRate: string;
  pricesIncludeVat: boolean;
  total: string;
  paidAmount: string;
  changeAmount: string;
  creditAmount: string;
  returnedAmount: string;
  receiptWidth: number;
  store: { name: string; address: string; phone: string; npwp: string };
};
export type SaleSummaryDto = { id: string; docNo: string; occurredAt: string; terminal: string; cashier: string; customer: string | null; total: string; methods: PaymentMethod[]; creditAmount: string; returnedAmount: string };
export const saleListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(30),
  q: z.string().trim().max(60).optional(),
  branchId: z.uuid().optional(),
  sessionId: z.uuid().optional(),
  from: z.union([isoDate, z.literal('')]).optional(),
  to: z.union([isoDate, z.literal('')]).optional(),
});
export type SaleListQuery = z.infer<typeof saleListQuerySchema>;

// ── Return & exchange (P5) ──
export const posReturnInputSchema = z
  .object({
    clientId,
    saleId: z.uuid('Pilih struk'),
    lines: z
      .array(z.object({ saleLineId: z.uuid(), qty: positiveQty, condition: z.enum(['GOOD', 'DAMAGED']) }))
      .min(1, 'Pilih barang yang diretur'),
    refundMethod: z.enum(['CASH', 'VOUCHER', 'ORIGINAL', 'CREDIT_NOTE']),
    refundProviderId: optionalUuid,
    refundReference: optionalText(60),
    reason: z.string().trim().min(3, 'Tulis alasan retur').max(300),
    overrideToken: optionalToken,
    /** Exchange: the new goods, paid first with the return value (rest by `payments`). */
    exchange: z
      .object({ lines: z.array(saleLine).min(1).max(200), payments: z.array(salePayment).max(8).default([]), expectedTotal: moneyString })
      .nullable()
      .optional()
      .transform((v) => v ?? null),
  });
export type PosReturnInput = z.input<typeof posReturnInputSchema>;
export type PosReturnDto = {
  id: string;
  docNo: string;
  /** null = a return without a receipt (M7c, POS-R27). */
  sale: { id: string; docNo: string } | null;
  noReceipt: boolean;
  terminal: { id: string; code: string; name: string };
  branch: Ref;
  cashier: { id: string; fullName: string };
  customer: { id: string; code: string; name: string } | null;
  returnDate: string;
  createdAt: string;
  lines: { id: string; lineNo: number; productId: string; code: string; name: string; uomCode: string; qty: string; netPrice: string; amount: string; condition: ReturnCondition }[];
  subtotal: string;
  vatAmount: string;
  total: string;
  refundMethod: RefundMethod | 'EXCHANGE';
  refundAmount: string;
  refundProvider: string | null;
  voucher: { code: string; amount: string; expiresOn: string } | null;
  exchangeSale: SaleDto | null;
  reason: string;
  receiptWidth: number;
  store: SaleDto['store'];
};

// ── Cash movements (P6) ──
export const cashMoveSchema = z
  .object({
    clientId,
    kind: z.enum(['DROP', 'PETTY', 'FLOAT_IN']),
    amount: positiveMoney,
    category: z.enum(['SUPPLIES', 'UTILITIES', 'TRANSPORT', 'OTHER']).nullable().optional().transform((v) => v ?? null),
    notes: optionalText(300),
    photo: z.union([dataUrl(RECEIPT_PHOTO_MAX_BYTES), z.literal(''), z.null()]).optional().transform((v) => (v ? v : null)),
    overrideToken: optionalToken,
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'PETTY' && !v.category) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Pilih jenis pengeluaran' });
    if (v.kind === 'PETTY' && !v.photo) ctx.addIssue({ code: 'custom', path: ['photo'], message: 'Foto bukti wajib untuk kas kecil' });
  });
export type CashMoveInput = z.input<typeof cashMoveSchema>;
export type CashMoveDto = { id: string; kind: CashMoveKind; category: PettyCategory | null; amount: string; notes: string | null; hasPhoto: boolean; approver: string | null; createdBy: string; createdAt: string };

export const storeDepositSchema = z
  .object({
    branchId: z.uuid('Pilih toko'),
    bankCashAccountId: z.uuid('Pilih rekening bank'),
    depositDate: isoDate,
    amountTaken: positiveMoney,
    amountReceived: nonNegMoney,
    reference: optionalText(60),
    reason: optionalText(300),
  })
  .refine((v) => Number(v.amountTaken) === Number(v.amountReceived) || !!v.reason, { path: ['reason'], message: 'Selisih wajib diberi alasan' });
export type StoreDepositInput = z.input<typeof storeDepositSchema>;
export type StoreDepositDto = { id: string; docNo: string; branch: Ref; bank: { id: string; code: string; name: string }; depositDate: string; amountTaken: string; amountReceived: string; difference: string; reference: string | null; reason: string | null; createdBy: string; createdAt: string };

export const settlementQuerySchema = z.object({ providerId: z.uuid('Pilih penyedia'), dateFrom: isoDate, dateTo: isoDate });
export const settlementInputSchema = z
  .object({
    providerId: z.uuid('Pilih penyedia'),
    dateFrom: isoDate,
    dateTo: isoDate,
    bankCashAccountId: z.uuid('Pilih rekening bank'),
    settleDate: isoDate,
    receivedAmount: nonNegMoney,
    reason: optionalText(300),
  })
  .refine((v) => v.dateFrom <= v.dateTo, { path: ['dateTo'], message: 'Tanggal akhir harus ≥ tanggal awal' });
export type SettlementInput = z.input<typeof settlementInputSchema>;
export type SettlementPreviewDto = { provider: { id: string; code: string; name: string; mdrPct: string }; dateFrom: string; dateTo: string; payments: number; refunds: number; grossAmount: string; mdrAmount: string; expectedNet: string };
export type SettlementDto = SettlementPreviewDto & { id: string; docNo: string; bank: { id: string; code: string; name: string }; settleDate: string; receivedAmount: string; difference: string; reason: string | null; createdAt: string };

// ── Vouchers ──
export type VoucherDto = { id: string; code: string; branch: Ref; amount: string; balance: string; status: 'ACTIVE' | 'USED' | 'EXPIRED'; expiresOn: string; sourceNo: string | null; createdAt: string };

// ── Reports & dashboard (P8) ──
export const posReportQuerySchema = z.object({ branchId: z.uuid().optional(), from: isoDate, to: isoDate });
export type PosReportQuery = z.infer<typeof posReportQuerySchema>;
export type PosReportDto = {
  from: string;
  to: string;
  totals: { sales: number; total: string; returns: string; net: string; avgBasket: string; credit: string; discount: string };
  byHour: { hour: number; sales: number; total: string }[];
  byCashier: { cashier: string; sales: number; total: string; returns: string; overrides: number; variance: string }[];
  byMethod: { method: PaymentMethod; provider: string | null; amount: string }[];
  topProducts: { code: string; name: string; qty: string; amount: string }[];
};
export type PosSummaryDto = {
  date: string;
  salesToday: string;
  salesYesterday: string;
  transactions: number;
  avgBasket: string;
  openSessions: number;
  toVerify: number;
  /** M7c: cashiers flagged by the control report today. */
  flaggedCashiers: number;
  /** M7b: open "Perlu dicek" items from offline registers. */
  syncIssues: number;
  unsettled: string;
  vouchersOutstanding: string;
};
export type OverrideDto = { id: string; kind: OverrideKind; terminal: string; cashier: string; approver: string; value: string | null; context: string | null; createdAt: string; used: boolean };
export const xReportSchema = z.object({ sessionId: z.uuid() });

// ── Day close (Z) ──
export type ZReportDto = {
  terminal: { code: string; name: string };
  branch: Ref;
  businessDate: string;
  sessions: { docNo: string; cashier: string; status: SessionStatus; expectedCash: string; countedCash: string | null; variance: string | null }[];
  totals: SessionTotals;
  closedAt: string | null;
  closedBy: string | null;
};
