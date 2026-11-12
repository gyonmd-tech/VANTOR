import { z } from 'zod';
import { moneyString, qtyString } from './common';
import { orgCodeSchema } from './organization';

/** Distribution (M6, spec 2026-11-11-m6-distribution-design, ADR-022/023/024). */

export const VEHICLE_KINDS = { TRUCK: 'Truk', BOX: 'Mobil box', PICKUP: 'Pikap', MOTOR: 'Motor' } as const;
export type VehicleKind = keyof typeof VEHICLE_KINDS;
export const EMPLOYEE_POSITIONS = { DRIVER: 'Sopir', HELPER: 'Kenek', OTHER: 'Lainnya' } as const;
export type EmployeePosition = keyof typeof EMPLOYEE_POSITIONS;
export const PICK_STATUSES = { OPEN: 'Baru', PICKING: 'Sedang diambil', PICKED: 'Siap muat', CANCELLED: 'Dibatalkan' } as const;
export type PickStatus = keyof typeof PICK_STATUSES;
export const PICK_LINE_STATUSES = { PENDING: 'Belum diambil', PICKED: 'Diambil', SHORT: 'Kurang' } as const;
export type PickLineStatus = keyof typeof PICK_LINE_STATUSES;
export const TRIP_STATUSES = { PLANNED: 'Direncanakan', DEPARTED: 'Dalam perjalanan', RETURNED: 'Sudah pulang', SETTLED: 'Selesai (ditutup)', CANCELLED: 'Dibatalkan' } as const;
export type TripStatus = keyof typeof TRIP_STATUSES;
export const STOP_KINDS = { DELIVERY: 'Kirim ke pelanggan', TRANSFER: 'Transfer ke toko', RETURN_PICKUP: 'Jemput retur', PO_PICKUP: 'Jemput pembelian' } as const;
export type StopKind = keyof typeof STOP_KINDS;
export const STOP_STATUSES = { PENDING: 'Belum', DONE: 'Selesai', PARTIAL: 'Sebagian', REJECTED: 'Ditolak', FAILED: 'Gagal' } as const;
export type StopStatus = keyof typeof STOP_STATUSES;
export const EXPENSE_KINDS = { BBM: 'BBM', TOL_PARKIR: 'Tol & parkir', LAINNYA: 'Lainnya' } as const;
export type ExpenseKind = keyof typeof EXPENSE_KINDS;
export const EXPENSE_STATUSES = { APPROVED: 'Sah', PENDING_APPROVAL: 'Menunggu approval', REJECTED: 'Ditolak (tanggungan sopir)' } as const;
export type ExpenseStatus = keyof typeof EXPENSE_STATUSES;
export const OFFLINE_OP_KINDS = { STOP_CONFIRM: 'Konfirmasi drop', COLLECTION: 'Tagihan', EXPENSE: 'Biaya' } as const;
export type OfflineOpKind = keyof typeof OFFLINE_OP_KINDS;

/** Size limits of proof images after browser compression (spec m6 Keamanan). */
export const PHOTO_MAX_BYTES = 400_000;
export const SIGNATURE_MAX_BYTES = 100_000;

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
const optionalDate = z
  .union([isoDate, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const nonNegMoney = z
  .union([moneyString, z.literal('')])
  .optional()
  .transform((v) => (v ? v : '0'))
  .refine((v) => Number(v) >= 0, 'Tidak boleh minus');
const positiveMoney = moneyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0');
const nonNegQty = z
  .union([qtyString, z.literal('')])
  .optional()
  .transform((v) => (v ? v : '0'))
  .refine((v) => Number(v) >= 0, 'Tidak boleh minus');
const optionalInt = z
  // '' first: z.coerce.number() would turn an empty field into 0.
  .union([z.literal(''), z.null(), z.coerce.number().int().min(0).max(9_999_999)])
  .optional()
  .transform((v) => (v === '' || v === null || v === undefined ? null : v));
/** A JPEG/PNG/WebP image as a data URL (compressed in the browser). */
const dataUrl = (maxBytes: number) =>
  z
    .string()
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Gambar tidak valid')
    .max(Math.ceil((maxBytes * 4) / 3) + 64, 'Gambar terlalu besar');
const optionalImage = (maxBytes: number) =>
  z
    .union([dataUrl(maxBytes), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null));

// ── Fleet & crew (core) ──
export const vehicleInputSchema = z.object({
  code: orgCodeSchema,
  plateNo: z.string().trim().toUpperCase().min(3, 'Nomor polisi').max(16),
  kind: z.enum(Object.keys(VEHICLE_KINDS) as [VehicleKind, ...VehicleKind[]]),
  branchId: z.uuid('Pilih cabang'),
  capacityCartons: nonNegMoney,
  capacityKg: nonNegMoney,
  isActive: z.boolean().default(true),
});
export type VehicleInput = z.input<typeof vehicleInputSchema>;
export type VehicleDto = { id: string; code: string; plateNo: string; kind: VehicleKind; branch: Ref; capacityCartons: string; capacityKg: string; isActive: boolean };

export const employeeInputSchema = z.object({
  code: orgCodeSchema,
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(120),
  phone: optionalText(32),
  position: z.enum(Object.keys(EMPLOYEE_POSITIONS) as [EmployeePosition, ...EmployeePosition[]]),
  branchId: z.uuid('Pilih cabang'),
  userId: optionalUuid,
  isActive: z.boolean().default(true),
});
export type EmployeeInput = z.input<typeof employeeInputSchema>;
export type EmployeeDto = { id: string; code: string; name: string; phone: string | null; position: EmployeePosition; branch: Ref; user: { id: string; username: string } | null; isActive: boolean };

// ── Pick list ──
export const distListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.string().max(20).optional(),
  warehouseId: z.uuid().optional(),
  from: z.union([isoDate, z.literal('')]).optional(),
  to: z.union([isoDate, z.literal('')]).optional(),
});
export type DistListQuery = z.infer<typeof distListQuerySchema>;

export const pickListInputSchema = z.object({
  warehouseId: z.uuid('Pilih gudang'),
  deliveryIds: z.array(z.uuid()).min(1, 'Pilih minimal satu surat jalan').max(50),
  notes: optionalText(500),
});
export type PickListInput = z.input<typeof pickListInputSchema>;
export const pickSwapSchema = z.object({ locationId: z.uuid('Pilih rak'), batchId: z.uuid('Pilih batch'), reason: z.string().trim().min(3, 'Tulis alasannya').max(200) });
export type PickSwapInput = z.input<typeof pickSwapSchema>;
export const pickShortSchema = z.object({ pickedQtyBase: nonNegQty, reason: z.string().trim().min(3, 'Tulis alasannya').max(200) });
export type PickShortInput = z.input<typeof pickShortSchema>;

export type PickLineDto = {
  id: string;
  lineNo: number;
  delivery: { id: string; docNo: string };
  product: Ref & { baseUom: string };
  location: { id: string; code: string };
  batch: { id: string; batchNo: string | null; expiryDate: string | null };
  qtyBase: string;
  pickedQtyBase: string;
  shortQtyBase: string;
  status: PickLineStatus;
  reason: string | null;
  replaced: boolean;
};
export type PickListDto = {
  id: string;
  docNo: string;
  warehouse: Ref;
  status: PickStatus;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  pickedAt: string | null;
  version: number;
  deliveries: { id: string; docNo: string; customer: Ref }[];
  lines: PickLineDto[];
};
export type PickListSummaryDto = Omit<PickListDto, 'lines' | 'deliveries'> & { deliveryCount: number; lineCount: number; doneCount: number };
export type PickAlternativeDto = { locationId: string; locationCode: string; batchId: string; batchNo: string | null; expiryDate: string | null; availableBase: string };
/** A DRAFT delivery that can go on a pick list (DST-R01). */
export type PickableDeliveryDto = { id: string; docNo: string; customer: Ref; deliveryDate: string; lineCount: number; order: { id: string; docNo: string } };

// ── Trip ──
export const tripStopInputSchema = z.object({ kind: z.enum(Object.keys(STOP_KINDS) as [StopKind, ...StopKind[]]), docId: z.uuid() });
export const tripInputSchema = z.object({
  warehouseId: z.uuid('Pilih gudang'),
  vehicleId: z.uuid('Pilih armada'),
  driverId: z.uuid('Pilih sopir'),
  helperId: optionalUuid,
  tripDate: isoDate,
  cashAdvance: nonNegMoney,
  advanceAccountId: optionalUuid,
  notes: optionalText(500),
  stops: z.array(tripStopInputSchema).min(1, 'Minimal satu drop').max(60),
});
export type TripInput = z.input<typeof tripInputSchema>;
export const tripDepartSchema = z.object({ kmStart: optionalInt });
export const tripReturnSchema = z.object({ kmEnd: optionalInt });

const opMeta = { clientOpId: z.uuid('clientOpId wajib UUID'), occurredAt: z.iso.datetime({ offset: true }).optional() };
const giroFields = { giroNo: optionalText(40), giroBank: optionalText(60), giroDueDate: optionalDate };
const giroComplete = (v: { method: string; giroNo: string | null; giroDueDate: string | null }) => v.method !== 'GIRO' || (!!v.giroNo && !!v.giroDueDate);
const paymentSchema = z
  .object({ method: z.enum(['CASH', 'GIRO']), ...giroFields })
  .refine(giroComplete, { path: ['giroNo'], message: 'Isi nomor & tanggal jatuh tempo giro' });

/** D5: what happened at a stop. DELIVERY needs `lines`; pickups use `pickedUp`; a TRANSFER is just handed over. */
export const stopConfirmSchema = z.object({
  ...opMeta,
  receiverName: optionalText(100),
  reason: optionalText(300),
  lines: z.array(z.object({ deliveryLineId: z.uuid(), qtyAccepted: nonNegQty })).max(200).optional(),
  pickedUp: z.array(z.object({ label: z.string().trim().min(1).max(120), qty: nonNegQty })).max(100).optional(),
  /** COD (DST-R07): how the invoice of this drop was paid — always in full. */
  payment: z.union([paymentSchema, z.null()]).optional(),
  photo: optionalImage(PHOTO_MAX_BYTES),
  signature: optionalImage(SIGNATURE_MAX_BYTES),
  gps: z
    .union([z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000).optional() }), z.null()])
    .optional(),
});
export type StopConfirmInput = z.input<typeof stopConfirmSchema>;
export type StopConfirmDto = z.output<typeof stopConfirmSchema>;

/** D6: the driver collects due invoices of the customer at this drop (oldest first). */
export const stopCollectSchema = z
  .object({ ...opMeta, method: z.enum(['CASH', 'GIRO']), amount: positiveMoney, ...giroFields, notes: optionalText(300) })
  .refine(giroComplete, { path: ['giroNo'], message: 'Isi nomor & tanggal jatuh tempo giro' });
export type StopCollectInput = z.input<typeof stopCollectSchema>;
export type StopCollectDto = z.output<typeof stopCollectSchema>;

export const tripExpenseSchema = z.object({
  ...opMeta,
  kind: z.enum(Object.keys(EXPENSE_KINDS) as [ExpenseKind, ...ExpenseKind[]]),
  amount: positiveMoney,
  notes: optionalText(300),
  photo: optionalImage(PHOTO_MAX_BYTES),
});
export type TripExpenseInput = z.input<typeof tripExpenseSchema>;
export type TripExpenseInputDto = z.output<typeof tripExpenseSchema>;

export const tripSettleSchema = z.object({
  cashAccountId: z.uuid('Pilih rekening penerima setoran'),
  settleDate: isoDate,
  actualDeposit: nonNegMoney,
  reason: optionalText(300),
});
export type TripSettleInput = z.input<typeof tripSettleSchema>;

export type TripStopLineDto = { deliveryLineId: string; product: Ref; uomCode: string; qty: string; qtyAccepted: string; netPrice: string; isBonus: boolean };
export type TripStopDto = {
  id: string;
  seq: number;
  kind: StopKind;
  docId: string;
  docNo: string;
  partnerName: string;
  address: string | null;
  phone: string | null;
  status: StopStatus;
  reason: string | null;
  receiverName: string | null;
  confirmedVia: 'DRIVER' | 'DISPATCHER' | null;
  confirmedAt: string | null;
  gps: { lat: string; lng: string; accuracy: number | null } | null;
  /** DELIVERY only. */
  cod: boolean;
  vat: { rate: string; pricesIncludeVat: boolean } | null;
  lines: TripStopLineDto[];
  /** Other kinds: what is carried / to be collected. */
  items: { label: string; qty: string; uom: string }[];
  pickedUp: { label: string; qty: string }[] | null;
  invoice: { id: string; docNo: string; total: string } | null;
  /** Open invoices of this customer the driver may collect (D6). */
  openInvoices: { docNo: string; dueDate: string; outstanding: string }[];
  attachments: { id: string; kind: 'PHOTO' | 'SIGNATURE' | 'RECEIPT' }[];
  load: { cartons: string; kg: string };
};
export type TripExpenseDto = { id: string; kind: ExpenseKind; amount: string; notes: string | null; status: ExpenseStatus; attachmentId: string | null; occurredAt: string; createdBy: string };
export type TripCollectionDto = { id: string; stopId: string | null; receiptNo: string; customer: Ref; method: 'CASH' | 'GIRO'; amount: string; isCod: boolean };
/** DST-R11: what the driver must hand over. */
export type TripCashDto = { cashAdvance: string; expenseApproved: string; expensePending: string; expenseRejected: string; cashCollected: string; giroCollected: string; expectedDeposit: string };
export type TripSettlementDto = TripCashDto & { id: string; docNo: string; settleDate: string; actualDeposit: string; difference: string; reason: string | null; cashAccount: Ref; settledBy: string };
export type TripDto = {
  id: string;
  docNo: string;
  status: TripStatus;
  tripDate: string;
  warehouse: Ref;
  vehicle: { id: string; code: string; plateNo: string; capacityCartons: string; capacityKg: string };
  driver: { id: string; name: string; phone: string | null; hasLogin: boolean };
  helper: { id: string; name: string } | null;
  cashAdvance: string;
  advanceAccount: Ref | null;
  kmStart: number | null;
  kmEnd: number | null;
  notes: string | null;
  departedAt: string | null;
  returnedAt: string | null;
  settledAt: string | null;
  version: number;
  createdBy: string;
  /** DST-R05: warnings only. */
  load: { cartons: string; kg: string; overCartons: boolean; overKg: boolean };
  stops: TripStopDto[];
  expenses: TripExpenseDto[];
  collections: TripCollectionDto[];
  cash: TripCashDto;
  settlement: TripSettlementDto | null;
};
export type TripSummaryDto = Omit<TripDto, 'stops' | 'expenses' | 'collections' | 'settlement' | 'cash'> & { stopCount: number; doneCount: number; expectedDeposit: string };

/** A document that can become a trip stop. */
export type TripCandidateDto = { kind: StopKind; docId: string; docNo: string; partnerName: string; address: string | null; date: string; cartons: string; kg: string; cod: boolean; note: string | null };

/** ADR-023: answer to a field action. `replayed` = the same clientOpId was already applied. */
export type OfflineOpResult = { clientOpId: string; status: 'APPLIED' | 'CONFLICT'; replayed: boolean; trip: TripDto | null; message: string | null };
export type OfflineConflictDto = { clientOpId: string; kind: OfflineOpKind; trip: { id: string; docNo: string }; user: string; error: string | null; occurredAt: string; receivedAt: string; summary: string; resolved: boolean };

// ── Reports ──
export const distReportQuerySchema = z.object({ from: isoDate, to: isoDate });
export type DistReportQuery = z.infer<typeof distReportQuerySchema>;
export type DeliveryPerformanceRow = { key: string; label: string; full: number; partial: number; failed: number; total: number; onTimePct: number };
export type DeliveryPerformanceDto = { byCustomer: DeliveryPerformanceRow[]; byDriver: DeliveryPerformanceRow[]; totals: { full: number; partial: number; failed: number; total: number } };
export type FleetUtilizationRow = { vehicle: { id: string; code: string; plateNo: string }; trips: number; km: number; avgLoadPct: number; expense: string };
export type TripExpenseReportRow = { trip: { id: string; docNo: string }; tripDate: string; vehicle: string; driver: string; bbm: string; toll: string; other: string; total: string; difference: string | null };
export type DistributionSummaryDto = { pickOpen: number; readyToLoad: number; tripsPlanned: number; tripsOnRoad: number; tripsToSettle: number; conflicts: number; driverCash: string };
