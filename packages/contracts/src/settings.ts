import { z } from 'zod';

const opt = (max: number) => z.string().trim().max(max).default('');

/**
 * One Zod schema per settings key (ADR-009). The API rejects unknown keys and invalid values;
 * `parse({})` yields the defaults used before a key has ever been saved.
 */
export const SETTINGS_SCHEMAS = {
  'company.profile': z.object({
    legalName: z.string().trim().min(2).max(150).default('PT Sumber Makmur Distribusi'),
    tradeName: opt(150),
    npwp: z
      .string()
      .trim()
      .regex(/^(\d{15,16})?$/, 'NPWP 15–16 digit tanpa titik')
      .default(''),
    address: opt(300),
    phone: opt(32),
    email: z.union([z.email('Email tidak valid'), z.literal('')]).default(''),
  }),
  tax: z.object({
    vatRate: z
      .string()
      .trim()
      .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Contoh: 11 atau 11.00')
      .default('11'),
    pricesIncludeVat: z.boolean().default(false),
    isPkp: z.boolean().default(true),
  }),
  /** M5: discount authority per role (SAL-R04) and the overdue threshold (SAL-R03). */
  sales: z.object({
    maxDiscountSalesman: z.coerce.number().min(0).max(100).default(2),
    maxDiscountAdmin: z.coerce.number().min(0).max(100).default(5),
    overdueDays: z.coerce.number().int().min(0).max(365).default(30),
  }),
  /** M6: a trip expense at or above this amount needs the operations manager (DST-R10). */
  distribution: z.object({
    expenseApprovalMin: z.coerce.number().min(0).max(1_000_000_000).default(500000),
  }),
  /** M7: cashier authority & store cash rules (POS-R03/R05/R09/R12/R14). */
  pos: z.object({
    maxDiscountCashier: z.coerce.number().min(0).max(100).default(5),
    maxDiscountHead: z.coerce.number().min(0).max(100).default(10),
    drawerVarianceMax: z.coerce.number().min(0).max(100_000_000).default(50000),
    cashDropAt: z.coerce.number().min(0).max(1_000_000_000).default(3000000),
    returnPinFrom: z.coerce.number().min(0).max(1_000_000_000).default(100000),
    returnDays: z.coerce.number().int().min(0).max(365).default(7),
    voucherDays: z.coerce.number().int().min(1).max(3650).default(90),
    creditTolerancePct: z.coerce.number().min(0).max(100).default(10),
    // M7c — returns without a receipt (POS-R27)
    noReceiptMax: z.coerce.number().min(0).max(1_000_000_000).default(200000),
    noReceiptPerDay: z.coerce.number().int().min(0).max(100).default(3),
    // M7c — weighed-item barcodes (EAN-13, Q2 C)
    weighedPrefix: z.string().trim().regex(/^\d{1,2}$/, '1–2 angka').default('2'),
    weighedPluLength: z.coerce.number().int().min(4).max(6).default(5),
    weighedValue: z.enum(['WEIGHT', 'PRICE']).default('WEIGHT'),
    weighedDecimals: z.coerce.number().int().min(0).max(3).default(3),
    // M7c — cashier control thresholds (Q3 B)
    controlVoidsPerSession: z.coerce.number().int().min(0).max(1000).default(5),
    controlNoReceiptPerDay: z.coerce.number().int().min(0).max(100).default(3),
    controlDiscountPct: z.coerce.number().min(0).max(100).default(3),
    controlVarianceRepeat: z.coerce.number().int().min(1).max(30).default(2),
  }),
} as const;

export type SettingKey = keyof typeof SETTINGS_SCHEMAS;
export const SETTING_KEYS = Object.keys(SETTINGS_SCHEMAS) as SettingKey[];
export type SettingValue<K extends SettingKey> = z.output<(typeof SETTINGS_SCHEMAS)[K]>;

export const settingKeySchema = z.enum(SETTING_KEYS as [SettingKey, ...SettingKey[]]);

export type SettingDto<K extends SettingKey = SettingKey> = {
  key: K;
  value: SettingValue<K>;
  version: number; // 0 = never saved (defaults)
  updatedAt: string | null;
};

export const saveSettingSchema = z.object({
  value: z.unknown(),
  version: z.number().int().min(0),
});
export type SaveSettingInput = z.input<typeof saveSettingSchema>;
