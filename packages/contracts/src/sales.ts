import { z } from 'zod';
import { moneyString, qtyString } from './common';

/** Sales wholesale + AR (M5, spec 2026-11-11-m5-sales-design). */

export const SO_STATUSES = {
  DRAFT: 'Draf',
  PENDING_APPROVAL: 'Menunggu approval',
  CONFIRMED: 'Terkonfirmasi',
  PARTIAL: 'Terkirim sebagian',
  DELIVERED: 'Terkirim',
  CLOSED: 'Ditutup',
  CANCELLED: 'Dibatalkan',
} as const;
export type SoStatus = keyof typeof SO_STATUSES;
export const DELIVERY_STATUSES = { DRAFT: 'Draf', IN_TRANSIT: 'Dalam perjalanan', DELIVERED: 'Diterima', PARTIAL: 'Diterima sebagian', REJECTED: 'Ditolak', CANCELLED: 'Dibatalkan' } as const;
export type DeliveryStatus = keyof typeof DELIVERY_STATUSES;
export const AR_STATUSES = { OPEN: 'Belum lunas', PAID: 'Lunas' } as const;
export const RECEIPT_METHODS = { TRANSFER: 'Transfer', CASH: 'Tunai', GIRO: 'Giro' } as const;
export type ReceiptMethod = keyof typeof RECEIPT_METHODS;
export const SALES_RETURN_STATUSES = { PENDING_APPROVAL: 'Menunggu approval', APPROVED: 'Disetujui — tunggu barang', RECEIVED: 'Diterima gudang', REJECTED: 'Ditolak' } as const;
export type SalesReturnStatus = keyof typeof SALES_RETURN_STATUSES;
export const PROMO_KINDS = { BONUS: 'Beli N gratis M', DISCOUNT: 'Diskon %' } as const;
export type PromoKind = keyof typeof PROMO_KINDS;
/** Reasons an SO needs the sales manager (SAL-R02..R04). */
export const SO_APPROVAL_REASONS = { CREDIT_LIMIT: 'Melebihi limit kredit', OVERDUE: 'Ada faktur lewat jatuh tempo', DISCOUNT: 'Diskon di atas wewenang' } as const;
export type SoApprovalReason = keyof typeof SO_APPROVAL_REASONS;

const isoDate = z.iso.date('Format tanggal YYYY-MM-DD');
const optionalDate = z
  .union([isoDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v ? v : null));
const optionalUuid = z
  .union([z.uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const positiveQty = qtyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0');
const nonNegQty = z
  .union([qtyString, z.literal('')])
  .optional()
  .transform((v) => (v ? v : '0'))
  .refine((v) => Number(v) >= 0, 'Tidak boleh minus');
const percent = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v) => (v === undefined || v === '' ? '0' : String(v).trim()))
  .refine((v) => /^\d{1,2}(\.\d{1,2})?$/.test(v) && Number(v) < 100, 'Diskon 0–99,99%');

type Ref = { id: string; code: string; name: string };

export const salesListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.string().max(20).optional(),
  customerId: z.uuid().optional(),
  salesmanId: z.uuid().optional(),
  from: z.union([isoDate, z.literal('')]).optional(),
  to: z.union([isoDate, z.literal('')]).optional(),
});
export type SalesListQuery = z.infer<typeof salesListQuerySchema>;

// ── Sales order ──
export const soInputSchema = z.object({
  customerId: z.uuid('Pilih pelanggan'),
  warehouseId: z.uuid('Pilih gudang'),
  orderDate: isoDate,
  deliveryDate: optionalDate,
  notes: optionalText(500),
  lines: z
    .array(z.object({ productId: z.uuid(), uomCode: z.string().trim().toUpperCase().min(1).max(8), qty: positiveQty, discPct: percent }))
    .min(1, 'Minimal satu barang'),
});
export type SoInput = z.input<typeof soInputSchema>;
export const soVersionSchema = z.object({ version: z.coerce.number().int().min(1) });
export const soCloseSchema = z.object({ version: z.coerce.number().int().min(1), reason: z.string().trim().min(3).max(300) });
export const soPreviewSchema = soInputSchema;

export type SoLineDto = {
  id: string;
  lineNo: number;
  product: Ref & { baseUom: string };
  uomCode: string;
  factor: string;
  qty: string;
  listPrice: string;
  promoPct: string;
  discPct: string;
  netPrice: string;
  amount: string;
  promotion: { id: string; code: string; name: string } | null;
  isBonus: boolean;
  qtyShipped: string;
  qtyAccepted: string;
  reservedBase: string;
};
export type SoDto = {
  id: string;
  docNo: string;
  customer: Ref;
  warehouse: Ref;
  salesman: { id: string; name: string } | null;
  priceList: Ref;
  orderDate: string;
  deliveryDate: string | null;
  status: SoStatus;
  vatRate: string;
  grossAmount: string;
  subtotal: string;
  vatAmount: string;
  total: string;
  approvalReasons: { code: SoApprovalReason; detail: string }[];
  notes: string | null;
  closeReason: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  lines: SoLineDto[];
};
export type SoSummaryDto = Omit<SoDto, 'lines'> & { lineCount: number; shippedPct: number };
/** Price & promo preview while typing an SO. */
export type SoPreviewDto = {
  priceList: Ref;
  lines: { productId: string; uomCode: string; qty: string; listPrice: string | null; promoPct: string; discPct: string; netPrice: string; amount: string; promotion: { code: string; name: string } | null; isBonus: boolean; error: string | null }[];
  subtotal: string;
  vatAmount: string;
  total: string;
  credit: { limit: string; exposure: string; overdueDays: number; termDays: number };
  approvalReasons: { code: SoApprovalReason; detail: string }[];
};

// ── Delivery ──
export const deliveryInputSchema = z.object({
  orderId: z.uuid(),
  deliveryDate: isoDate,
  notes: optionalText(500),
  lines: z.array(z.object({ orderLineId: z.uuid(), qty: positiveQty })).min(1, 'Isi minimal satu baris'),
});
export type DeliveryInput = z.input<typeof deliveryInputSchema>;
export const deliveryConfirmSchema = z.object({
  receiverName: z.string().trim().min(2, 'Nama penerima').max(100),
  notes: optionalText(500),
  lines: z.array(z.object({ deliveryLineId: z.uuid(), qtyAccepted: nonNegQty })).min(1),
});
export type DeliveryConfirmInput = z.input<typeof deliveryConfirmSchema>;
export type DeliveryDto = {
  id: string;
  docNo: string;
  order: { id: string; docNo: string };
  customer: Ref;
  warehouse: Ref;
  status: DeliveryStatus;
  deliveryDate: string;
  departedAt: string | null;
  receivedAt: string | null;
  receiverName: string | null;
  notes: string | null;
  invoice: { id: string; docNo: string } | null;
  /** M6: ready to load (pick list done), on an active pick list, planned on a trip. */
  pickedAt: string | null;
  inPickList: boolean;
  inTrip: boolean;
  createdBy: string;
  createdAt: string;
  lines: { id: string; lineNo: number; product: Ref & { baseUom: string }; uomCode: string; qty: string; qtyAccepted: string; qtyRejected: string; isBonus: boolean; picks: { location: string; batchNo: string | null; expiryDate: string | null; qtyBase: string }[] }[];
};
export type DeliverySummaryDto = Omit<DeliveryDto, 'lines'> & { lineCount: number };

// ── Invoice & AR ──
export type SalesInvoiceDto = {
  id: string;
  docNo: string;
  customer: Ref & { address: string | null };
  order: { id: string; docNo: string };
  delivery: { id: string; docNo: string };
  salesman: { id: string; name: string } | null;
  invoiceDate: string;
  dueDate: string;
  vatRate: string;
  subtotal: string;
  vatAmount: string;
  total: string;
  paid: string;
  outstanding: string;
  status: 'OPEN' | 'PAID';
  lines: { id: string; lineNo: number; product: Ref; uomCode: string; qty: string; netPrice: string; amount: string; isBonus: boolean; qtyReturned: string }[];
};
export type SalesInvoiceSummaryDto = Omit<SalesInvoiceDto, 'lines'>;
export const arListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  customerId: z.uuid().optional(),
  salesmanId: z.uuid().optional(),
  bucket: z.enum(['OVERDUE', 'WEEK', 'MONTH', 'LATER']).optional(),
  status: z.enum(['OPEN', 'PAID', 'ALL']).default('OPEN'),
  q: z.string().trim().max(100).optional(),
});
export type ArListQuery = z.infer<typeof arListQuerySchema>;
export type ArItemDto = {
  id: string;
  kind: 'INVOICE' | 'CREDIT_NOTE';
  customer: Ref;
  sourceId: string;
  docNo: string;
  docDate: string;
  dueDate: string;
  amount: string;
  paid: string;
  outstanding: string;
  daysOverdue: number;
  bucket: 'OVERDUE' | 'WEEK' | 'MONTH' | 'LATER' | null;
  salesman: { id: string; name: string } | null;
  status: 'OPEN' | 'PAID';
};
export type ArSummaryDto = { overdue: string; week: string; month: string; later: string; total: string; openCount: number; asOf: string };
export type ArAgingRowDto = { customer: Ref; current: string; d1_30: string; d31_60: string; d61_90: string; over90: string; total: string };

// ── Receipts & deposits ──
export const customerReceiptInputSchema = z
  .object({
    customerId: z.uuid('Pilih pelanggan'),
    method: z.enum(['TRANSFER', 'CASH', 'GIRO']),
    /** Office receipt: the cash/bank account; ignored for GIRO and field collection. */
    cashAccountId: optionalUuid,
    receiptDate: isoDate,
    amount: moneyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0'),
    reference: optionalText(60),
    giroNo: optionalText(40),
    giroBank: optionalText(60),
    giroDueDate: optionalDate,
    notes: optionalText(500),
    /** Empty = oldest first (SAL-R06). */
    allocations: z.array(z.object({ arItemId: z.uuid(), amount: moneyString })).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.method === 'GIRO' && (!v.giroNo || !v.giroDueDate)) ctx.addIssue({ code: 'custom', path: ['giroNo'], message: 'Isi nomor & jatuh tempo giro' });
  });
export type CustomerReceiptInput = z.input<typeof customerReceiptInputSchema>;
export type CustomerReceiptDto = {
  id: string;
  docNo: string;
  customer: Ref;
  method: ReceiptMethod;
  collector: { id: string; name: string } | null;
  cashAccount: { id: string; code: string; name: string };
  receiptDate: string;
  amount: string;
  reference: string | null;
  giroNo: string | null;
  giroBank: string | null;
  giroDueDate: string | null;
  giroCleared: boolean;
  deposit: { id: string; docNo: string } | null;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  allocations: { arItem: { id: string; docNo: string; kind: string }; amount: string }[];
};
export const depositInputSchema = z.object({
  salesmanId: z.uuid('Pilih salesman'),
  cashAccountId: z.uuid('Pilih rekening'),
  depositDate: isoDate,
  receivedCash: moneyString.refine((v) => Number(v) >= 0, 'Tidak boleh minus'),
  reason: optionalText(300),
  receiptIds: z.array(z.uuid()).min(1, 'Pilih tagihan yang disetor'),
});
export type DepositInput = z.input<typeof depositInputSchema>;
export type SalesmanDepositDto = {
  id: string;
  docNo: string;
  salesman: { id: string; name: string };
  cashAccount: { id: string; code: string; name: string };
  depositDate: string;
  expectedCash: string;
  receivedCash: string;
  giroAmount: string;
  shortage: string;
  reason: string | null;
  createdBy: string;
  createdAt: string;
  receipts: { id: string; docNo: string; customer: Ref; method: ReceiptMethod; amount: string }[];
};
export type CollectorBalanceDto = { salesman: { id: string; name: string }; cash: string; giro: string; count: number; oldest: string | null };

// ── Returns ──
export const salesReturnInputSchema = z.object({
  invoiceId: z.uuid('Pilih faktur'),
  reason: z.enum(['RUSAK', 'KEDALUWARSA', 'SALAH_KIRIM', 'LAINNYA']),
  notes: optionalText(500),
  lines: z.array(z.object({ invoiceLineId: z.uuid(), qty: positiveQty })).min(1, 'Isi minimal satu barang'),
});
export type SalesReturnInput = z.input<typeof salesReturnInputSchema>;
export const salesReturnReceiveSchema = z.object({ lines: z.array(z.object({ lineId: z.uuid(), qtyGood: nonNegQty, qtyDamaged: nonNegQty })).min(1) });
export type SalesReturnReceiveInput = z.input<typeof salesReturnReceiveSchema>;
export type SalesReturnDto = {
  id: string;
  docNo: string;
  customer: Ref;
  invoice: { id: string; docNo: string };
  warehouse: Ref;
  status: SalesReturnStatus;
  reason: string;
  notes: string | null;
  subtotal: string;
  vatAmount: string;
  total: string;
  createdBy: string;
  createdAt: string;
  receivedAt: string | null;
  lines: { id: string; lineNo: number; product: Ref; uomCode: string; qty: string; netPrice: string; amount: string; qtyGood: string; qtyDamaged: string }[];
};

// ── Promotions (core/pricing, ADR-021) ──
export const promotionInputSchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(24),
    name: z.string().trim().min(3).max(120),
    kind: z.enum(['BONUS', 'DISCOUNT']),
    priceListId: optionalUuid,
    productId: optionalUuid,
    categoryId: optionalUuid,
    buyQty: nonNegQty,
    buyUom: optionalText(8),
    freeProductId: optionalUuid,
    freeQty: nonNegQty,
    freeUom: optionalText(8),
    discountPct: percent,
    minQty: nonNegQty,
    validFrom: isoDate,
    validTo: isoDate,
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.validTo < v.validFrom) ctx.addIssue({ code: 'custom', path: ['validTo'], message: 'Sampai harus setelah mulai' });
    if (v.kind === 'BONUS') {
      if (!v.productId) ctx.addIssue({ code: 'custom', path: ['productId'], message: 'Pilih produk yang dibeli' });
      if (!(Number(v.buyQty) > 0) || !v.buyUom) ctx.addIssue({ code: 'custom', path: ['buyQty'], message: 'Isi qty & satuan beli' });
      if (!(Number(v.freeQty) > 0) || !v.freeUom) ctx.addIssue({ code: 'custom', path: ['freeQty'], message: 'Isi qty & satuan gratis' });
    } else {
      if (!v.productId && !v.categoryId) ctx.addIssue({ code: 'custom', path: ['productId'], message: 'Pilih produk atau kategori' });
      if (!(Number(v.discountPct) > 0)) ctx.addIssue({ code: 'custom', path: ['discountPct'], message: 'Isi persen diskon' });
    }
  });
export type PromotionInput = z.input<typeof promotionInputSchema>;
export type PromotionDto = {
  id: string;
  code: string;
  name: string;
  kind: PromoKind;
  priceList: Ref | null;
  product: Ref | null;
  category: Ref | null;
  buyQty: string;
  buyUom: string | null;
  freeProduct: Ref | null;
  freeQty: string;
  freeUom: string | null;
  discountPct: string;
  minQty: string;
  validFrom: string;
  validTo: string;
  isActive: boolean;
  /** Human summary, e.g. "Beli 10 DUS gratis 1 DUS". */
  summary: string;
};

// ── Reports ──
export type SalesSummaryDto = {
  monthSales: string;
  monthInvoices: number;
  pendingApproval: number;
  confirmedOpen: number;
  inTransit: number;
  ar: ArSummaryDto;
  undeposited: string;
  girosDue7: number;
  girosDue7Value: string;
};
export const salesReportQuerySchema = z.object({ from: isoDate, to: isoDate, groupBy: z.enum(['customer', 'salesman', 'product']).default('customer') });
export type SalesReportRowDto = { key: string; code: string; name: string; invoices: number; qty: string | null; subtotal: string; returns: string; net: string; cost: string; margin: string };
