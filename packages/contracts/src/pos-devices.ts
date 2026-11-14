import { z } from 'zod';
import { moneyString, qtyString } from './common';

// M7c — register devices & cashier controls (spec m7c-pos-devices, ADR-027/029).

// ── Device profile per terminal (C1) ──
export const PRINTER_KINDS = { BROWSER: 'Browser (dialog cetak)', KIOSK: 'Browser senyap (mode kiosk)', ESCPOS_USB: 'Printer ESC/POS — USB', ESCPOS_SERIAL: 'Printer ESC/POS — serial', SIMULATOR: 'Simulator' } as const;
export type PrinterKind = keyof typeof PRINTER_KINDS;
export const DISPLAY_KINDS = { OFF: 'Tidak ada', WINDOW: 'Monitor kedua', PAIRED: 'Perangkat terpisah (QR)' } as const;
export type DisplayKind = keyof typeof DISPLAY_KINDS;
export const SCALE_KINDS = { NONE: 'Tidak ada', SERIAL: 'Timbangan serial/USB', SIMULATOR: 'Simulator' } as const;
export type ScaleKind = keyof typeof SCALE_KINDS;
export const EDC_KINDS = { NONE: 'Tidak ada (ketik referensi)', SIMULATOR: 'Simulator' } as const;
export type EdcKind = keyof typeof EDC_KINDS;

export const deviceProfileSchema = z.object({
  printer: z
    .object({
      kind: z.enum(Object.keys(PRINTER_KINDS) as [PrinterKind, ...PrinterKind[]]).default('BROWSER'),
      cut: z.boolean().default(true),
      drawerOnCash: z.boolean().default(true),
    })
    .default({ kind: 'BROWSER', cut: true, drawerOnCash: true }),
  display: z.object({ kind: z.enum(Object.keys(DISPLAY_KINDS) as [DisplayKind, ...DisplayKind[]]).default('OFF') }).default({ kind: 'OFF' }),
  scale: z
    .object({ kind: z.enum(Object.keys(SCALE_KINDS) as [ScaleKind, ...ScaleKind[]]).default('NONE'), baudRate: z.coerce.number().int().min(1200).max(115200).default(9600) })
    .default({ kind: 'NONE', baudRate: 9600 }),
  edc: z.object({ kind: z.enum(Object.keys(EDC_KINDS) as [EdcKind, ...EdcKind[]]).default('NONE') }).default({ kind: 'NONE' }),
});
export type DeviceProfile = z.output<typeof deviceProfileSchema>;
export const DEFAULT_DEVICE_PROFILE: DeviceProfile = deviceProfileSchema.parse({});

// ── Return without a receipt (C10, POS-R27) ──
export const noReceiptQuoteSchema = z.object({ productId: z.uuid(), uomCode: z.string().trim().min(1).max(8) });
export type NoReceiptQuoteDto = { productId: string; code: string; name: string; uomCode: string; unitPrice: string; source: 'MIN_30D' | 'RETAIL'; limits: { maxAmount: number; perDay: number; usedToday: number } };
export const noReceiptReturnSchema = z.object({
  clientId: z.uuid(),
  lines: z
    .array(z.object({ productId: z.uuid(), uomCode: z.string().trim().min(1).max(8), qty: qtyString.refine((v) => Number(v) > 0, 'Harus lebih dari 0'), condition: z.enum(['GOOD', 'DAMAGED']) }))
    .min(1, 'Pilih barang')
    .max(20),
  refundMethod: z.enum(['CASH', 'VOUCHER']),
  reason: z.string().trim().min(5, 'Tulis alasan (min. 5 huruf)').max(300),
  overrideToken: z.string().trim().min(16).max(128),
});
export type NoReceiptReturnInput = z.input<typeof noReceiptReturnSchema>;

// ── Voids (C11, POS-R28) ──
export const VOID_KINDS = { LINE: 'Hapus baris', QTY: 'Kurangi qty', CART: 'Batal keranjang' } as const;
export type VoidKind = keyof typeof VOID_KINDS;
export const voidInSchema = z.object({
  clientId: z.uuid(),
  kind: z.enum(['LINE', 'QTY', 'CART']),
  productId: z.uuid().nullable(),
  uomCode: z.string().trim().max(8).nullable(),
  qty: qtyString,
  amount: moneyString,
  lines: z.number().int().min(0).max(500).default(1),
  occurredAt: z.iso.datetime({ offset: true }),
});
export type VoidIn = z.input<typeof voidInSchema>;
export const voidBatchSchema = z.object({ voids: z.array(voidInSchema).min(1).max(200) });

// ── Drawer opened (POS-R24) ──
export const drawerEventSchema = z.object({ reason: z.enum(['SALE', 'CASH_MOVE', 'RETURN', 'TEST']), ref: z.string().trim().max(48).nullable(), occurredAt: z.iso.datetime({ offset: true }) });
export type DrawerEventInput = z.input<typeof drawerEventSchema>;

// ── Control report (C12) ──
export const CONTROL_FLAGS = { VOIDS: 'Void banyak', NO_RECEIPT: 'Retur tanpa struk banyak', DISCOUNT: 'Diskon manual tinggi', VARIANCE: 'Selisih laci berulang', MANUAL_WEIGHT: 'Berat timbang manual' } as const;
export type ControlFlag = keyof typeof CONTROL_FLAGS;
export const controlQuerySchema = z.object({
  branchId: z.union([z.uuid(), z.literal('')]).optional().transform((v) => (v ? v : undefined)),
  from: z.iso.date(),
  to: z.iso.date(),
  flaggedOnly: z.union([z.boolean(), z.enum(['true', 'false'])]).optional().transform((v) => v === true || v === 'true'),
});
export type ControlRowDto = {
  date: string;
  branch: { id: string; code: string; name: string };
  cashier: { id: string; fullName: string };
  sessions: number;
  sales: number;
  salesTotal: string;
  voids: number;
  voidAmount: string;
  cartCancels: number;
  maxVoidsInSession: number;
  noReceiptReturns: number;
  noReceiptAmount: string;
  manualDiscounts: number;
  discountAmount: string;
  discountPct: string;
  overrides: number;
  manualWeights: number;
  variance: string;
  variances7d: number;
  flags: ControlFlag[];
};
export type ControlVoidDto = { id: string; kind: VoidKind; product: string | null; qty: string; amount: string; lines: number; occurredAt: string; terminal: string; offline: boolean };
export type ControlDetailDto = { voids: ControlVoidDto[]; noReceiptReturns: { id: string; docNo: string; total: string; reason: string; approver: string | null; createdAt: string }[] };

// ── Customer display (C4/C5) ──
export type DisplayLine = { name: string; qty: string; uom: string; amount: string; note: string | null; isBonus: boolean };
export type DisplaySnapshot = {
  state: 'IDLE' | 'CART' | 'PAY' | 'PAID';
  store: string;
  lines: DisplayLine[];
  saving: string;
  total: string;
  paid: string | null;
  change: string | null;
  message: string | null;
  at: string;
};
export const displaySnapshotSchema = z.object({
  state: z.enum(['IDLE', 'CART', 'PAY', 'PAID']),
  store: z.string().max(120),
  lines: z.array(z.object({ name: z.string().max(150), qty: z.string().max(20), uom: z.string().max(8), amount: z.string().max(20), note: z.string().max(80).nullable(), isBonus: z.boolean() })).max(200),
  saving: z.string().max(20),
  total: z.string().max(20),
  paid: z.string().max(20).nullable(),
  change: z.string().max(20).nullable(),
  message: z.string().max(120).nullable(),
  at: z.string().max(40),
});
export type DisplayPairDto = { code: string; expiresAt: string };
export const displayClaimSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, 'Kode 6 karakter') });
export type DisplayClaimDto = { token: string; terminal: { code: string; name: string }; store: string; expiresAt: string };
