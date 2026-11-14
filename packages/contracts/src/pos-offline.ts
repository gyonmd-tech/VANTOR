import { z } from 'zod';
import { moneyString, qtyString } from './common';
import { voidInSchema, drawerEventSchema } from './pos-devices';
import { denominationCountSchema, type OverrideKind, type PosQuickItemsDto, type PosSessionDto, type ProviderMethod, type SaleDto, type TerminalDto } from './pos';

// M7b — offline register (ADR-025, ADR-028).

/** POS-R19: a pack is valid this long after it was made; the register locks afterwards. */
export const OFFLINE_PACK_HOURS = 24;
/** Receipt numbers per block; a new block is requested when ≤ 20 % is left (POS-R20). */
export const NUMBER_RANGE_SIZE = 500;
export const NUMBER_RANGE_REFILL_PCT = 20;
/** Days of this terminal's receipts kept on the device for offline returns (Q5 B). */
export const OFFLINE_RECEIPT_DAYS = 7;

export const SYNC_ISSUE_KINDS = {
  PRICE_DIFF: 'Selisih harga',
  PIN_INVALID: 'PIN offline tidak sah',
  SESSION_CLASH: 'Sesi bentrok',
  RETURN_EXCEEDS: 'Retur melebihi sisa',
  NUMBER_OUT_OF_RANGE: 'Nomor di luar jatah',
  PACK_EXPIRED: 'Paket offline kedaluwarsa',
  REJECTED: 'Tidak bisa diterima',
} as const;
export type SyncIssueKind = keyof typeof SYNC_ISSUE_KINDS;

// ── Offline pack (GET /pos/offline-pack) ──
export type PackProduct = {
  id: string;
  code: string;
  name: string;
  categoryId: string | null;
  baseUom: string;
  isActive: boolean;
  soldByWeight: boolean;
  factors: Record<string, string>;
  barcodes: { code: string; uom: string }[];
};
export type PackPromo = {
  id: string;
  code: string;
  name: string;
  kind: 'BONUS' | 'DISCOUNT';
  productId: string | null;
  categoryId: string | null;
  buyQty: string;
  buyUom: string | null;
  freeProductId: string | null;
  freeQty: string;
  freeUom: string | null;
  discountPct: string;
  minQty: string;
};
/** Prices & promos of the store's RETAIL list; `version` is the hash the server keeps (Q1 B). */
export type PackSnapshot = { version: string; priceListId: string; prices: Record<string, string>; promos: PackPromo[] };
/**
 * PIN material for one user (ADR-028 §7): argon2id parameters & salt of the stored PIN hash, and a
 * random signing key sealed with AES-GCM under the argon2 output. Opening it proves the PIN.
 */
export type PackPin = { salt: string; m: number; t: number; p: number; hashLength: number; iv: string; sealed: string };
export type PackUser = { id: string; username: string; fullName: string; canSell: boolean; canOverride: boolean; pin: PackPin | null };
export type PackRange = { id: string; prefix: string; startNo: number; endNo: number; status: 'ACTIVE' | 'NEXT' };
export type OfflinePackDto = {
  id: string;
  createdAt: string;
  expiresAt: string;
  serverDate: string;
  terminal: TerminalDto;
  store: SaleDto['store'];
  providers: { id: string; code: string; name: string; method: ProviderMethod }[];
  limits: { maxDiscountCashier: number; maxDiscountHead: number; cashDropAt: number; returnPinFrom: number; returnDays: number; drawerVarianceMax: number };
  tax: { vatRate: string; pricesIncludeVat: boolean };
  weighed: { prefix: string; pluLength: number; value: 'WEIGHT' | 'PRICE'; decimals: number };
  products: PackProduct[];
  snapshot: PackSnapshot;
  users: PackUser[];
  ranges: PackRange[];
  day: { id: string; businessDate: string } | null;
  sessions: PosSessionDto[];
  receipts: SaleDto[];
  quick: PosQuickItemsDto;
};

// ── Sync (POST /pos/sync) ──
const uuid = z.uuid();
const positiveQty = qtyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0');
const lineIn = z.object({ productId: uuid, uomCode: z.string().trim().min(1).max(8), qty: positiveQty, discPct: moneyString, weightSource: z.enum(['SCALE', 'MANUAL', 'BARCODE']).nullable().optional() });
/** The register's own figures for a line (kept as-is when they differ from the server, POS-R17). */
const pricedIn = lineIn.extend({
  /** The line id the register gave it (offline returns refer to it before any sync). */
  id: uuid,
  listPrice: moneyString,
  promoPct: moneyString,
  netPrice: z.string().regex(/^-?\d+(\.\d+)?$/),
  amount: moneyString,
  isBonus: z.boolean(),
  promotionId: uuid.nullable(),
});
const payIn = z.object({
  method: z.enum(['CASH', 'QRIS', 'DEBIT', 'CREDIT_CARD', 'EWALLET', 'TRANSFER']),
  providerId: uuid.nullable(),
  reference: z.string().trim().max(60).nullable(),
  amount: moneyString,
});
const docNo = z.string().trim().min(3).max(48);
const note = z.string().trim().max(300).nullable();

export const syncEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('DAY_OPEN'), clientId: uuid, businessDate: z.iso.date() }),
  z.object({ type: z.literal('DAY_CLOSE'), clientId: uuid, dayId: uuid }),
  z.object({ type: z.literal('SESSION_OPEN'), clientId: uuid, dayId: uuid, count: denominationCountSchema }),
  z.object({ type: z.literal('SESSION_CLOSE'), clientId: uuid, sessionId: uuid, count: denominationCountSchema, note }),
  z.object({ type: z.literal('SALE'), clientId: uuid, sessionId: uuid, docNo, lines: z.array(lineIn).min(1).max(200), priced: z.array(pricedIn).min(1).max(400), payments: z.array(payIn).min(1).max(8), total: moneyString, voids: z.array(voidInSchema).max(200).default([]) }),
  z.object({ type: z.literal('VOID'), clientId: uuid, sessionId: uuid, voids: z.array(voidInSchema).min(1).max(200) }),
  z.object({ type: z.literal('DRAWER'), clientId: uuid, sessionId: uuid.nullable(), drawer: drawerEventSchema }),
  z.object({
    type: z.literal('RETURN'),
    clientId: uuid,
    sessionId: uuid,
    docNo,
    saleId: uuid,
    lines: z.array(z.object({ saleLineId: uuid, qty: positiveQty, condition: z.enum(['GOOD', 'DAMAGED']) })).min(1),
    refundMethod: z.enum(['CASH', 'ORIGINAL']),
    refundProviderId: uuid.nullable(),
    refundReference: z.string().trim().max(60).nullable(),
    reason: z.string().trim().min(3).max(300),
    exchange: z.object({ clientId: uuid, docNo, lines: z.array(lineIn).min(1).max(200), priced: z.array(pricedIn).min(1).max(400), payments: z.array(payIn).max(8), total: moneyString }).nullable(),
  }),
  z.object({
    type: z.literal('CASH_MOVE'),
    clientId: uuid,
    sessionId: uuid,
    kind: z.enum(['DROP', 'PETTY', 'FLOAT_IN']),
    amount: moneyString,
    category: z.enum(['SUPPLIES', 'UTILITIES', 'TRANSPORT', 'OTHER']).nullable(),
    notes: note,
    photo: z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).max(540_000).nullable(),
  }),
]);
export type SyncEvent = z.infer<typeof syncEventSchema>;
export type SyncEventType = SyncEvent['type'];

/**
 * One queued event. `payload` is the JSON of a SyncEvent exactly as signed: the server checks
 * `signature` = HMAC-SHA256(user key of the pack, `${payload}|${actorId}|${occurredAt}|${packId}`).
 * `approval` = the store head's PIN on the device: HMAC(approver key, `${clientId}|${kind}|${value}`).
 */
export const syncEnvelopeSchema = z.object({
  payload: z.string().min(2).max(600_000),
  actorId: uuid,
  occurredAt: z.iso.datetime({ offset: true }),
  packId: uuid,
  signature: z.string().regex(/^[0-9a-f]{64}$/),
  approval: z
    .object({ approverId: uuid, kind: z.enum(['DISCOUNT', 'RETURN', 'CASH_DROP', 'PETTY_CASH']), value: z.string().max(40).nullable(), signature: z.string().regex(/^[0-9a-f]{64}$/) })
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});
export type SyncEnvelope = z.input<typeof syncEnvelopeSchema>;
export const syncBatchSchema = z.object({ events: z.array(syncEnvelopeSchema).min(1).max(50), queued: z.number().int().min(0).max(100_000).default(0) });
export type SyncBatchInput = z.input<typeof syncBatchSchema>;

/** OK = stored now · DUPLICATE = stored earlier (same clientId) · RETRY = parent not there yet / transient · REJECTED = kept as a "Perlu dicek" item. */
export type SyncResultDto = { clientId: string; status: 'OK' | 'DUPLICATE' | 'RETRY' | 'REJECTED'; issues: SyncIssueKind[]; message: string | null };
export type SyncBatchDto = { results: SyncResultDto[] };

/** Signed text helpers (the register and the server build the same strings). */
export const signedEventText = (e: { payload: string; actorId: string; occurredAt: string; packId: string }) => `${e.payload}|${e.actorId}|${e.occurredAt}|${e.packId}`;
export const signedApprovalText = (clientId: string, kind: OverrideKind, value: string | null) => `${clientId}|${kind}|${value ?? ''}`;

// ── Perlu dicek ──
export type SyncIssueDto = {
  id: string;
  kind: SyncIssueKind;
  terminal: { id: string; code: string };
  branch: { id: string; code: string; name: string };
  cashier: string | null;
  docNo: string | null;
  entityType: string | null;
  entityId: string | null;
  terminalValue: string | null;
  serverValue: string | null;
  detail: Record<string, unknown> | null;
  status: 'OPEN' | 'RESOLVED';
  note: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
};
export const syncIssueQuerySchema = z.object({
  branchId: z.union([z.uuid(), z.literal('')]).optional().transform((v) => (v ? v : undefined)),
  status: z.enum(['OPEN', 'RESOLVED', '']).optional().transform((v) => (v ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const syncIssueResolveSchema = z.object({ note: z.string().trim().min(3, 'Tulis catatan penyelesaian').max(300) });
export type SyncIssueResolveInput = z.input<typeof syncIssueResolveSchema>;

/** Offline receipt number from a terminal block: `TK-BKS-K1-000501` (ADR-025 §4). */
export const rangeDocNo = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;
export function parseRangeDocNo(docNo: string): { prefix: string; n: number } | null {
  const m = /^(.+)-(\d{6})$/.exec(docNo);
  return m ? { prefix: m[1]!, n: Number(m[2]) } : null;
}
