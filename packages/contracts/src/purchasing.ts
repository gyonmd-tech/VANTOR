import { z } from 'zod';
import { moneyString, qtyString } from './common';

/** Purchasing (M3): PR → PO → GR → return → supplier invoice (spec 2026-11-10-m3-purchasing-design). */

export const REQUEST_STATUSES = { DRAFT: 'Draf', SUBMITTED: 'Diajukan', PARTIAL: 'Sebagian di-PO', DONE: 'Selesai di-PO', CANCELLED: 'Dibatalkan' } as const;
export type RequestStatus = keyof typeof REQUEST_STATUSES;

export const ORDER_STATUSES = {
  DRAFT: 'Draf',
  PENDING_APPROVAL: 'Menunggu approval',
  APPROVED: 'Disetujui',
  PARTIAL: 'Diterima sebagian',
  RECEIVED: 'Diterima penuh',
  CLOSED: 'Ditutup',
  CANCELLED: 'Dibatalkan',
} as const;
export type OrderStatus = keyof typeof ORDER_STATUSES;

export const PURCHASE_RETURN_STATUSES = { PENDING_APPROVAL: 'Menunggu approval', POSTED: 'Diposting', REJECTED: 'Ditolak' } as const;
export type PurchaseReturnStatus = keyof typeof PURCHASE_RETURN_STATUSES;

export const RETURN_REASONS = { RUSAK: 'Rusak', KEDALUWARSA: 'Kedaluwarsa', SALAH_KIRIM: 'Salah kirim', LAINNYA: 'Lainnya' } as const;
export type ReturnReason = keyof typeof RETURN_REASONS;

export const INVOICE_STATUSES = { PENDING_APPROVAL: 'Menunggu approval', READY: 'Siap bayar', REJECTED: 'Ditolak', PAID: 'Lunas' } as const;
export type InvoiceStatus = keyof typeof INVOICE_STATUSES;

/** ADR-016: a line whose net price differs more than this from the PO needs approval. */
export const PRICE_TOLERANCE_PCT = 1;

const notes = z
  .union([z.string().trim().max(500), z.null()])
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
const isoDate = z.iso.date('Format tanggal YYYY-MM-DD');
const optionalDate = z
  .union([isoDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const positiveQty = qtyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0');
const nonNegativeQty = qtyString.refine((v) => Number(v) >= 0, 'Tidak boleh minus');
const percent = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v) => (v === undefined || v === '' ? '0' : String(v).trim()))
  .refine((v) => /^\d{1,2}(\.\d{1,2})?$/.test(v) && Number(v) < 100, 'Diskon 0–99,99%');
const uom = z.string().trim().toUpperCase().min(1).max(8);

export const purchasingListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(24).optional(),
  supplierId: z
    .union([z.uuid(), z.literal('')])
    .optional()
    .transform((v) => v || undefined),
  warehouseId: z
    .union([z.uuid(), z.literal('')])
    .optional()
    .transform((v) => v || undefined),
});
export type PurchasingListQuery = z.output<typeof purchasingListQuerySchema>;

// ── Purchase requests ──────────────────────────────────────────────────────
export const requestInputSchema = z.object({
  warehouseId: z.uuid('Pilih gudang'),
  notes,
  lines: z
    .array(z.object({ productId: z.uuid('Pilih produk'), uomCode: uom, qty: positiveQty, note: optionalText(200) }))
    .min(1, 'Minimal satu barang')
    .max(300),
});
export type RequestInput = z.input<typeof requestInputSchema>;
export type RequestInputDto = z.output<typeof requestInputSchema>;

export const versionSchema = z.object({ version: z.number().int().min(1) });
export type VersionDto = z.output<typeof versionSchema>;

// ── Purchase orders ────────────────────────────────────────────────────────
export const orderLineInputSchema = z.object({
  productId: z.uuid('Pilih produk'),
  uomCode: uom,
  qty: positiveQty,
  bonusQty: nonNegativeQty.optional().transform((v) => v ?? '0'),
  price: qtyString.refine((v) => Number(v) >= 0, 'Harga tidak boleh minus'),
  disc1: percent,
  disc2: percent,
  disc3: percent,
  prLineId: optionalUuid,
});
export const orderInputSchema = z.object({
  supplierId: z.uuid('Pilih supplier'),
  warehouseId: z.uuid('Pilih gudang'),
  orderDate: isoDate,
  expectedDate: optionalDate,
  notes,
  lines: z.array(orderLineInputSchema).min(1, 'Minimal satu barang').max(300),
});
export type OrderInput = z.input<typeof orderInputSchema>;
export type OrderInputDto = z.output<typeof orderInputSchema>;

export const fromRequestsSchema = z.object({
  supplierId: z.uuid('Pilih supplier'),
  warehouseId: z.uuid('Pilih gudang'),
  prLineIds: z.array(z.uuid()).min(1, 'Pilih minimal satu baris permintaan').max(300),
});
export type FromRequestsDto = z.output<typeof fromRequestsSchema>;

export const closeOrderSchema = z.object({ version: z.number().int().min(1), reason: z.string().trim().min(3, 'Isi alasannya').max(300) });
export type CloseOrderDto = z.output<typeof closeOrderSchema>;

export const lastPricesQuerySchema = z.object({
  supplierId: z.uuid(),
  productIds: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.uuid()).max(300)),
});
export type LastPricesQuery = z.output<typeof lastPricesQuerySchema>;

// ── Goods receipts ─────────────────────────────────────────────────────────
export const receiptInputSchema = z.object({
  orderId: z.uuid(),
  deliveryNo: optionalText(60),
  notes,
  /** Rack for accepted goods; default staging → storage. */
  locationId: optionalUuid,
  lines: z
    .array(
      z.object({
        orderLineId: z.uuid(),
        qtyAccepted: nonNegativeQty,
        qtyQuarantine: nonNegativeQty.optional().transform((v) => v ?? '0'),
        qtyRejected: nonNegativeQty.optional().transform((v) => v ?? '0'),
        bonusQty: nonNegativeQty.optional().transform((v) => v ?? '0'),
        batchNo: z
          .union([z.string().trim().toUpperCase().max(40), z.null()])
          .optional()
          .transform((v) => (v ? v : null)),
        expiryDate: optionalDate,
      }),
    )
    .min(1)
    .max(300),
});
export type ReceiptInput = z.input<typeof receiptInputSchema>;
export type ReceiptInputDto = z.output<typeof receiptInputSchema>;

// ── Purchase returns ───────────────────────────────────────────────────────
export const returnInputSchema = z.object({
  reason: z.enum(Object.keys(RETURN_REASONS) as [ReturnReason, ...ReturnReason[]]),
  notes,
  lines: z
    .array(z.object({ receiptLineId: z.uuid(), locationId: z.uuid('Pilih rak'), qty: positiveQty }))
    .min(1, 'Minimal satu baris')
    .max(200),
});
export type ReturnInput = z.input<typeof returnInputSchema>;
export type ReturnInputDto = z.output<typeof returnInputSchema>;

// ── Supplier invoices ──────────────────────────────────────────────────────
export const invoiceInputSchema = z.object({
  supplierId: z.uuid('Pilih supplier'),
  supplierInvoiceNo: z.string().trim().min(1, 'Isi nomor tagihan supplier').max(60),
  taxInvoiceNo: optionalText(40),
  invoiceDate: isoDate,
  /** Default: invoice date + supplier payment term. */
  dueDate: optionalDate,
  notes,
  lines: z
    .array(z.object({ receiptLineId: z.uuid(), qty: positiveQty, netPrice: qtyString.refine((v) => Number(v) >= 0, 'Harga tidak boleh minus') }))
    .min(1, 'Minimal satu baris')
    .max(300),
});
export type InvoiceInput = z.input<typeof invoiceInputSchema>;
export type InvoiceInputDto = z.output<typeof invoiceInputSchema>;

// ── DTOs ───────────────────────────────────────────────────────────────────
type Brief = { id: string; code: string; name: string };
type ProductRef = Brief & { baseUom: string };
export type WarehouseRef = { id: string; code: string; name: string };

export type RequestLineDto = { id: string; lineNo: number; product: ProductRef; uomCode: string; factor: string; qty: string; qtyOrdered: string; note: string | null };
export type RequestDto = {
  id: string;
  docNo: string;
  status: RequestStatus;
  warehouse: WarehouseRef;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  submittedAt: string | null;
  version: number;
  lines: RequestLineDto[];
};
export type RequestSummaryDto = Omit<RequestDto, 'lines'> & { lineCount: number };
/** An open PR line for building a PO. */
export type OpenRequestLineDto = RequestLineDto & { requestId: string; docNo: string; warehouse: WarehouseRef; remaining: string };

export type OrderLineDto = {
  id: string;
  lineNo: number;
  product: ProductRef;
  uomCode: string;
  factor: string;
  qty: string;
  bonusQty: string;
  price: string;
  disc1: string;
  disc2: string;
  disc3: string;
  netPrice: string;
  amount: string;
  qtyReceived: string;
  bonusReceived: string;
  prLineId: string | null;
  prDocNo: string | null;
};
export type OrderDto = {
  id: string;
  docNo: string;
  status: OrderStatus;
  supplier: Brief & { paymentTermDays: number; overReceiptPct: string };
  warehouse: WarehouseRef;
  orderDate: string;
  expectedDate: string | null;
  notes: string | null;
  vatRate: string;
  pricesIncludeVat: boolean;
  isPkp: boolean;
  /** M6: collected by our own truck (a trip stop). */
  pickupByFleet: boolean;
  subtotal: string;
  vatAmount: string;
  total: string;
  closeReason: string | null;
  createdBy: string;
  createdAt: string;
  approvedAt: string | null;
  closedAt: string | null;
  version: number;
  lines: OrderLineDto[];
  receipts: { id: string; docNo: string; receivedAt: string; value: string }[];
};
export type OrderSummaryDto = Pick<OrderDto, 'id' | 'docNo' | 'status' | 'supplier' | 'warehouse' | 'orderDate' | 'expectedDate' | 'total' | 'createdAt' | 'version'> & {
  lineCount: number;
  receivedPct: number;
};
export type LastPriceDto = { productId: string; uomCode: string; price: string; disc1: string; disc2: string; disc3: string; netPrice: string; from: string; at: string };

export type ReceiptLineDto = {
  id: string;
  lineNo: number;
  orderLineId: string;
  product: ProductRef;
  uomCode: string;
  factor: string;
  qtyAccepted: string;
  qtyQuarantine: string;
  qtyRejected: string;
  bonusQty: string;
  netPrice: string;
  batchNo: string | null;
  expiryDate: string | null;
  qtyReturned: string;
  qtyInvoiced: string;
};
export type ReceiptDto = {
  id: string;
  docNo: string;
  order: { id: string; docNo: string };
  supplier: Brief;
  warehouse: WarehouseRef;
  deliveryNo: string | null;
  notes: string | null;
  value: string;
  createdBy: string;
  receivedAt: string;
  lines: ReceiptLineDto[];
};
export type ReceiptSummaryDto = Omit<ReceiptDto, 'lines'> & { lineCount: number };
/** A received line that can still be returned or invoiced. */
export type OpenReceiptLineDto = ReceiptLineDto & {
  receiptId: string;
  receiptDocNo: string;
  orderDocNo: string;
  receivedAt: string;
  invoiceable: string;
  returnable: string;
  quarantineLocation: { id: string; code: string } | null;
  acceptedLocation: { id: string; code: string } | null;
};

export type ReturnLineDto = { lineNo: number; receiptLineId: string; product: ProductRef; location: { id: string; code: string }; batchNo: string | null; uomCode: string; qty: string; netPrice: string; amount: string };
export type ReturnDto = {
  id: string;
  docNo: string;
  status: PurchaseReturnStatus;
  supplier: Brief;
  warehouse: WarehouseRef;
  reason: ReturnReason;
  notes: string | null;
  value: string;
  createdBy: string;
  createdAt: string;
  postedAt: string | null;
  lines: ReturnLineDto[];
};
export type ReturnSummaryDto = Omit<ReturnDto, 'lines'> & { lineCount: number };

export type InvoiceLineDto = {
  lineNo: number;
  receiptLineId: string;
  receiptDocNo: string;
  orderDocNo: string;
  product: ProductRef;
  uomCode: string;
  qty: string;
  netPrice: string;
  amount: string;
  poNetPrice: string;
  mismatch: string | null;
};
export type InvoiceDto = {
  id: string;
  docNo: string;
  status: InvoiceStatus;
  supplier: Brief;
  supplierInvoiceNo: string;
  taxInvoiceNo: string | null;
  invoiceDate: string;
  dueDate: string;
  vatRate: string;
  subtotal: string;
  vatAmount: string;
  total: string;
  mismatchCount: number;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  lines: InvoiceLineDto[];
};
export type InvoiceSummaryDto = Omit<InvoiceDto, 'lines'> & { lineCount: number };

export type OutstandingRowDto = {
  orderId: string;
  docNo: string;
  supplier: Brief;
  warehouse: WarehouseRef;
  orderDate: string;
  expectedDate: string | null;
  product: ProductRef;
  uomCode: string;
  qty: string;
  qtyReceived: string;
  remaining: string;
  value: string;
  late: boolean;
};

export type PurchasingSummaryDto = {
  pendingApproval: number;
  openOrders: number;
  openValue: string;
  receivedToday: number;
  lateOrders: number;
  invoicesDue7: number;
  invoicesDue7Value: string;
  invoicesPending: number;
  submittedRequests: number;
};
