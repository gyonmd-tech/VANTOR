import { z } from 'zod';
import { listQuerySchema, moneyString } from './common';

export const CUSTOMER_CLASSES = ['RETAIL', 'WARUNG', 'MINIMARKET', 'AGEN'] as const;
export const CUSTOMER_CLASS_LABELS: Record<(typeof CUSTOMER_CLASSES)[number], string> = {
  RETAIL: 'Retail (perorangan)',
  WARUNG: 'Warung',
  MINIMARKET: 'Minimarket',
  AGEN: 'Agen',
};

/** Optional text: '' → null, accepts null (round-trip safe). */
const optText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v ? v : null));

export const partnerCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/, 'Huruf besar, angka, tanda hubung (2–32 karakter)');

export const customerProfileSchema = z.object({
  customerClass: z.enum(CUSTOMER_CLASSES),
  priceListId: z
    .union([z.uuid(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  creditLimit: moneyString.refine((v) => Number(v) >= 0, 'Tidak boleh negatif').default('0'),
  paymentTermDays: z.coerce.number().int().min(0).max(180).default(0),
  /** M5: field salesman (a user with the Salesman role). */
  salesmanId: z
    .union([z.uuid(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  /** M6 (DST-R07): pays on delivery; the drop is only accepted together with its payment. */
  cod: z.boolean().default(false),
});

export const supplierProfileSchema = z.object({
  paymentTermDays: z.coerce.number().int().min(0).max(180).default(30),
  leadTimeDays: z.coerce.number().int().min(0).max(90).default(3),
  /** ADR-016: accepted over-delivery per GR line, in % (0–10). */
  overReceiptPct: z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => (v === undefined || v === '' ? '0' : String(v).trim()))
    .refine((v) => /^\d{1,2}(\.\d{1,2})?$/.test(v) && Number(v) <= 10, 'Toleransi 0–10%'),
});

export const partnerInputSchema = z
  .object({
    code: partnerCodeSchema,
    name: z.string().trim().min(2, 'Minimal 2 karakter').max(150),
    isCustomer: z.boolean().default(false),
    isSupplier: z.boolean().default(false),
    phone: optText(32),
    email: z
      .union([z.email('Email tidak valid'), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    npwp: z
      .union([z.string().trim().regex(/^\d{15,16}$/, 'NPWP 15–16 digit'), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    notes: optText(500),
    isActive: z.boolean().default(true),
    customer: customerProfileSchema.nullable().optional().transform((v) => v ?? null),
    supplier: supplierProfileSchema.nullable().optional().transform((v) => v ?? null),
  })
  .refine((v) => v.isCustomer || v.isSupplier, { path: ['isCustomer'], message: 'Pilih minimal pelanggan atau supplier' })
  .refine((v) => !v.isCustomer || v.customer, { path: ['customer'], message: 'Profil pelanggan wajib diisi' })
  .refine((v) => !v.isSupplier || v.supplier, { path: ['supplier'], message: 'Profil supplier wajib diisi' });
export type PartnerInput = z.input<typeof partnerInputSchema>;
export type PartnerInputDto = z.output<typeof partnerInputSchema>;

export const partnerListQuerySchema = listQuerySchema.extend({
  role: z.enum(['customer', 'supplier']).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type PartnerListQuery = z.output<typeof partnerListQuerySchema>;

export const addressInputSchema = z.object({
  label: z.string().trim().min(2, 'Contoh: Toko utama, Gudang 2').max(40),
  recipient: optText(120),
  phone: optText(32),
  address: z.string().trim().min(5, 'Alamat minimal 5 karakter').max(300),
  city: optText(80),
  isPrimary: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type AddressInput = z.input<typeof addressInputSchema>;
export type AddressInputDto = z.output<typeof addressInputSchema>;

export type AddressDto = {
  id: string;
  label: string;
  recipient: string | null;
  phone: string | null;
  address: string;
  city: string | null;
  isPrimary: boolean;
  isActive: boolean;
};

export type PartnerDto = {
  id: string;
  code: string;
  name: string;
  isCustomer: boolean;
  isSupplier: boolean;
  phone: string | null;
  email: string | null;
  npwp: string | null;
  notes: string | null;
  isActive: boolean;
  version: number;
  customer: {
    customerClass: (typeof CUSTOMER_CLASSES)[number];
    priceList: { id: string; code: string; name: string } | null;
    creditLimit: string;
    paymentTermDays: number;
    salesman: { id: string; name: string } | null;
    cod: boolean;
  } | null;
  supplier: { paymentTermDays: number; leadTimeDays: number; overReceiptPct: string } | null;
  addresses: AddressDto[];
};
