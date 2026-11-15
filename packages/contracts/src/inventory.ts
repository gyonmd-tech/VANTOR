import { z } from 'zod';
import { qtyString } from './common';

/** Inventory (M2): stock ledger, transfers, counts, adjustments, reorder (spec 2026-11-09-m2-inventory-design). */

export const MOVEMENT_TYPES = {
  OPENING: 'Stok awal',
  ADJ: 'Penyesuaian',
  TRF_OUT: 'Transfer keluar',
  TRF_IN: 'Transfer masuk',
  GR: 'Penerimaan pembelian',
  DO: 'Pengiriman penjualan',
  POS: 'Penjualan kasir',
  RET: 'Retur',
  MOVE: 'Pindah rak',
  RTW: 'Kembali dari pengiriman',
  SRT: 'Retur penjualan',
  PCK: 'Picking ke staging',
  PRN: 'Retur kasir',
} as const;
export type MovementType = keyof typeof MOVEMENT_TYPES;

export const ADJUSTMENT_REASONS = {
  RUSAK: 'Rusak',
  HILANG: 'Hilang',
  KEDALUWARSA: 'Kedaluwarsa',
  SELISIH: 'Selisih hitung',
  LAINNYA: 'Lainnya',
} as const;
export type AdjustmentReason = keyof typeof ADJUSTMENT_REASONS;
export const adjustmentReasonSchema = z.enum(Object.keys(ADJUSTMENT_REASONS) as [AdjustmentReason, ...AdjustmentReason[]]);

export const TRANSFER_STATUSES = {
  REQUESTED: 'Diminta',
  APPROVED: 'Disetujui',
  SHIPPED: 'Dalam perjalanan',
  RECEIVED: 'Diterima',
  RECEIVED_WITH_VARIANCE: 'Diterima dengan selisih',
  REJECTED: 'Ditolak',
  CANCELLED: 'Dibatalkan',
} as const;
export type TransferStatus = keyof typeof TRANSFER_STATUSES;

export const COUNT_STATUSES = {
  COUNTING: 'Sedang dihitung',
  PENDING_APPROVAL: 'Menunggu approval',
  POSTED: 'Selesai',
  CANCELLED: 'Dibatalkan',
} as const;
export type CountStatus = keyof typeof COUNT_STATUSES;

export const ADJUSTMENT_STATUSES = {
  PENDING_APPROVAL: 'Menunggu approval',
  POSTED: 'Diposting',
  REJECTED: 'Ditolak',
} as const;
export type AdjustmentStatus = keyof typeof ADJUSTMENT_STATUSES;

/** Batch number: optional; '' → null, upper-cased. */
const batchNoSchema = z
  .union([z.string().trim().toUpperCase().max(40), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const dateOrNull = z
  .union([z.iso.date('Format tanggal YYYY-MM-DD'), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const notes = z
  .union([z.string().trim().max(500), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const positiveQty = qtyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0');
const nonNegativeQty = qtyString.refine((v) => Number(v) >= 0, 'Tidak boleh minus');

// ── Queries ────────────────────────────────────────────────────────────────
const optionalUuid = z
  .union([z.uuid(), z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined));

export const stockQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  q: z.string().trim().max(100).optional(),
  warehouseId: optionalUuid,
  locationId: optionalUuid,
  /** 'location' = per rak & batch; 'product' = total per product in the warehouse(s). */
  groupBy: z.enum(['location', 'product']).default('product'),
  includeZero: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});
export type StockQuery = z.output<typeof stockQuerySchema>;

export const stockCardQuerySchema = z.object({
  productId: z.uuid(),
  warehouseId: optionalUuid,
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(100),
});
export type StockCardQuery = z.output<typeof stockCardQuerySchema>;

export const docListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(24).optional(),
  warehouseId: optionalUuid,
});
export type DocListQuery = z.output<typeof docListQuerySchema>;

export const nearExpiryQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(730).default(90),
  warehouseId: optionalUuid,
});
export type NearExpiryQuery = z.output<typeof nearExpiryQuerySchema>;

// ── Transfers ──────────────────────────────────────────────────────────────
export const transferLineInputSchema = z.object({
  productId: z.uuid('Pilih produk'),
  uomCode: z.string().trim().toUpperCase().min(1).max(8),
  qty: positiveQty,
});
export const createTransferSchema = z
  .object({
    fromWarehouseId: z.uuid('Pilih gudang asal'),
    toWarehouseId: z.uuid('Pilih gudang tujuan'),
    notes,
    lines: z.array(transferLineInputSchema).min(1, 'Minimal satu barang').max(200),
  })
  .refine((v) => v.fromWarehouseId !== v.toWarehouseId, { message: 'Gudang asal dan tujuan harus berbeda', path: ['toWarehouseId'] });
export type CreateTransferInput = z.input<typeof createTransferSchema>;
export type CreateTransferDto = z.output<typeof createTransferSchema>;

export const approveTransferSchema = z.object({
  version: z.number().int().min(1),
  /** Approved qty per line in the line's unit; omitted lines keep the requested qty. 0 = not sent. */
  lines: z.array(z.object({ lineId: z.uuid(), qtyApproved: nonNegativeQty })).max(200).default([]),
});
export type ApproveTransferInput = z.input<typeof approveTransferSchema>;
export type ApproveTransferDto = z.output<typeof approveTransferSchema>;

export const versionNoteSchema = z.object({ version: z.number().int().min(1), note: notes });
export type VersionNoteInput = z.input<typeof versionNoteSchema>;
export type VersionNoteDto = z.output<typeof versionNoteSchema>;

export const receiveTransferSchema = z.object({
  version: z.number().int().min(1),
  /** Rack that receives the goods; default: staging, else storage, else display. */
  locationId: optionalUuid,
  /** Received qty per line in BASE units; omitted lines = received as shipped. */
  lines: z.array(z.object({ lineId: z.uuid(), qtyReceived: nonNegativeQty })).max(200).default([]),
  notes,
});
export type ReceiveTransferInput = z.input<typeof receiveTransferSchema>;
export type ReceiveTransferDto = z.output<typeof receiveTransferSchema>;

// ── Stock counts ───────────────────────────────────────────────────────────
export const createCountSchema = z.object({
  warehouseId: z.uuid('Pilih gudang'),
  locationIds: z.array(z.uuid()).min(1, 'Pilih minimal satu rak').max(100),
  notes,
});
export type CreateCountInput = z.input<typeof createCountSchema>;
export type CreateCountDto = z.output<typeof createCountSchema>;

export const countEntriesSchema = z.object({
  entries: z
    .array(
      z.object({
        locationId: z.uuid(),
        productId: z.uuid(),
        /** Existing batch (from the snapshot) or null for no-batch stock. */
        batchId: z.union([z.uuid(), z.null()]).optional().transform((v) => v ?? null),
        countedQty: nonNegativeQty,
      }),
    )
    .min(1)
    .max(500),
});
export type CountEntriesInput = z.input<typeof countEntriesSchema>;
export type CountEntriesDto = z.output<typeof countEntriesSchema>;

// ── Adjustments ────────────────────────────────────────────────────────────
export const adjustmentLineInputSchema = z.object({
  productId: z.uuid('Pilih produk'),
  locationId: z.uuid('Pilih rak'),
  /** Batch number for batch-tracked products in a warehouse (existing, or new for an increase). */
  batchNo: batchNoSchema,
  expiryDate: dateOrNull,
  /** Signed qty in BASE units: negative = reduce. */
  qtyBase: qtyString.refine((v) => Number(v) !== 0, 'Tidak boleh 0'),
});
export const createAdjustmentSchema = z.object({
  warehouseId: z.uuid('Pilih gudang'),
  reason: adjustmentReasonSchema,
  notes: z.string().trim().min(3, 'Jelaskan alasannya').max(500),
  lines: z.array(adjustmentLineInputSchema).min(1, 'Minimal satu baris').max(200),
});
export type CreateAdjustmentInput = z.input<typeof createAdjustmentSchema>;
export type CreateAdjustmentDto = z.output<typeof createAdjustmentSchema>;

// ── Reorder ────────────────────────────────────────────────────────────────
export const reorderRuleInputSchema = z
  .object({
    productId: z.uuid('Pilih produk'),
    warehouseId: z.uuid('Pilih gudang'),
    minQty: nonNegativeQty,
    maxQty: nonNegativeQty,
  })
  .refine((v) => Number(v.maxQty) >= Number(v.minQty), { message: 'Maks harus ≥ min', path: ['maxQty'] });
export type ReorderRuleInput = z.input<typeof reorderRuleInputSchema>;
export type ReorderRuleInputDto = z.output<typeof reorderRuleInputSchema>;

// ── DTOs ───────────────────────────────────────────────────────────────────
export type ProductBrief = { id: string; code: string; name: string; baseUom: string };
export type WarehouseBrief = { id: string; code: string; name: string; branchCode: string; isStore: boolean };

export type StockRowDto = {
  product: ProductBrief;
  warehouse: WarehouseBrief;
  location: { id: string; code: string; type: string } | null;
  batch: { id: string; batchNo: string; expiryDate: string | null } | null;
  qtyOnHand: string;
  /** Only with inventory.stock.view_cost. */
  avgCost?: string;
  value?: string;
};

export type StockMovementDto = {
  id: string;
  occurredAt: string;
  movementType: MovementType;
  sourceType: string;
  sourceId: string;
  sourceNo: string;
  warehouseCode: string;
  locationCode: string;
  batchNo: string | null;
  qtyBase: string;
  balanceAfter: string;
  unitCost?: string;
};
export type StockCardDto = {
  product: ProductBrief;
  openingQty: string;
  closingQty: string;
  movements: StockMovementDto[];
  meta: { page: number; pageSize: number; total: number };
};

export type TransferLineDto = {
  id: string;
  lineNo: number;
  product: ProductBrief;
  uomCode: string;
  factor: string;
  qtyRequested: string;
  qtyApproved: string | null;
  qtyShipped: string | null;
  qtyReceived: string | null;
  nearestExpiry: string | null;
};
export type TransferDto = {
  id: string;
  docNo: string;
  origin: 'REQUEST' | 'PUSH';
  status: TransferStatus;
  from: WarehouseBrief;
  to: WarehouseBrief;
  notes: string | null;
  receiveNotes: string | null;
  varianceAdjId: string | null;
  createdAt: string;
  approvedAt: string | null;
  shippedAt: string | null;
  receivedAt: string | null;
  requestedBy: string;
  version: number;
  lines: TransferLineDto[];
};
export type TransferSummaryDto = Omit<TransferDto, 'lines' | 'receiveNotes'> & { lineCount: number };

export type CountLineDto = {
  id: string;
  location: { id: string; code: string };
  product: ProductBrief;
  batch: { id: string; batchNo: string; expiryDate: string | null } | null;
  systemQty: string;
  countedQty: string | null;
  countedAt: string | null;
};
export type CountDto = {
  id: string;
  docNo: string;
  warehouse: WarehouseBrief;
  status: CountStatus;
  notes: string | null;
  adjId: string | null;
  createdAt: string;
  submittedAt: string | null;
  postedAt: string | null;
  locations: { id: string; code: string }[];
  lines: CountLineDto[];
};
export type CountSummaryDto = Omit<CountDto, 'lines'> & { lineCount: number; countedCount: number };

export type AdjustmentLineDto = {
  lineNo: number;
  product: ProductBrief;
  location: { id: string; code: string };
  batchNo: string | null;
  qtyBase: string;
  unitCost?: string;
};
export type AdjustmentDto = {
  id: string;
  docNo: string;
  warehouse: WarehouseBrief;
  reason: AdjustmentReason;
  sourceType: 'MANUAL' | 'COUNT' | 'TRANSFER';
  sourceId: string | null;
  status: AdjustmentStatus;
  totalValue?: string;
  notes: string | null;
  createdAt: string;
  postedAt: string | null;
  lines: AdjustmentLineDto[];
};
export type AdjustmentSummaryDto = Omit<AdjustmentDto, 'lines'> & { lineCount: number };

export type StockExceptionDto = {
  kind: 'NEGATIVE' | 'EXPIRED';
  product: ProductBrief;
  warehouse: WarehouseBrief;
  location: { id: string; code: string };
  batch: { batchNo: string; expiryDate: string | null } | null;
  qtyOnHand: string;
};
export type NearExpiryDto = {
  product: ProductBrief;
  warehouse: WarehouseBrief;
  location: { id: string; code: string };
  batch: { batchNo: string; expiryDate: string };
  daysLeft: number;
  qtyOnHand: string;
};

export type ReorderRowDto = {
  ruleId: string;
  product: ProductBrief;
  warehouse: WarehouseBrief;
  minQty: string;
  maxQty: string;
  onHand: string;
  inTransit: string;
  /** max − (on hand + in transit), when on hand + in transit < min; else '0'. */
  suggestedQty: string;
};

// ── Dashboard summary (design system v1: role dashboards) ─────────────────
export const summaryQuerySchema = z.object({
  warehouseId: optionalUuid,
  days: z.coerce.number().int().min(1).max(365).default(30),
});
export type SummaryQuery = z.output<typeof summaryQuerySchema>;

export type InventorySummaryDto = {
  warehouses: WarehouseBrief[];
  /** Only with inventory.stock.view_cost. */
  value?: string;
  valueByWarehouse?: { warehouse: WarehouseBrief; value: string }[];
  skuInStock: number;
  reorderNeeded: number;
  nearExpiry30: number;
  expired: number;
  negative: number;
  /** Transfers created in the period touching the warehouses, by stage reached. */
  flow: { requested: number; approved: number; shipped: number; received: number; variance: number; days: number };
  inTransit: number;
  /** Open transfers (requested/approved/shipped), oldest first. */
  openTransfers: (Pick<TransferSummaryDto, 'id' | 'docNo' | 'status' | 'from' | 'to' | 'createdAt' | 'lineCount'> & { incoming: boolean })[];
  openCounts: { id: string; docNo: string; warehouse: WarehouseBrief; locations: string[]; counted: number; total: number }[];
  topNearExpiry: { product: ProductBrief; warehouseCode: string; locationCode: string; daysLeft: number; qtyOnHand: string }[];
  topReorder: { product: ProductBrief; warehouseCode: string; onHand: string; minQty: string }[];
  topNegative: { product: ProductBrief; warehouseCode: string; locationCode: string; qtyOnHand: string }[];
};

// ── M8: forecast-based min/max proposals (ADR-031, spec D8) ──
export const REORDER_PROPOSAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'SUPERSEDED'] as const;
export type ReorderProposalStatus = (typeof REORDER_PROPOSAL_STATUSES)[number];
export const reorderProposalBatchSchema = z.object({
  runId: z.string().trim().min(1).max(48),
  proposals: z
    .array(
      z.object({
        productId: z.uuid(),
        warehouseId: z.uuid(),
        proposedMin: z.string().regex(/^\d+(\.\d{1,4})?$/),
        proposedMax: z.string().regex(/^\d+(\.\d{1,4})?$/),
        dailyForecast: z.string().regex(/^\d+(\.\d{1,4})?$/),
        leadTimeDays: z.number().int().min(0).max(120),
        abc: z.enum(['A', 'B', 'C']).nullable(),
        xyz: z.enum(['X', 'Y', 'Z']).nullable(),
        reason: z.string().trim().min(3).max(200),
      }),
    )
    .min(1)
    .max(2000),
});
export type ReorderProposalBatch = z.input<typeof reorderProposalBatchSchema>;
export const reorderProposalQuerySchema = z.object({
  status: z.enum(REORDER_PROPOSAL_STATUSES).default('PENDING'),
  warehouseId: z.union([z.uuid(), z.literal('')]).optional().transform((v) => v || undefined),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export const reorderProposalDecisionSchema = z.object({ ids: z.array(z.uuid()).min(1).max(500), decision: z.enum(['APPROVE', 'REJECT']) });
export type ReorderProposalDecision = z.input<typeof reorderProposalDecisionSchema>;
export type ReorderProposalDto = {
  id: string;
  product: ProductBrief;
  warehouse: WarehouseBrief;
  currentMin: string | null;
  currentMax: string | null;
  proposedMin: string;
  proposedMax: string;
  dailyForecast: string;
  leadTimeDays: number;
  abc: string | null;
  xyz: string | null;
  reason: string;
  status: ReorderProposalStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
};
