import { z } from 'zod';
import { listQuerySchema, moneyString, qtyString } from './common';

/** Permission keys for the product resource (`<module>.<resource>.<action>`). */
export const PRODUCT_PERMISSIONS = {
  view: 'core.product.view',
  create: 'core.product.create',
  update: 'core.product.update',
} as const;

/** Common Indonesian distribution units. Any 2–8 letter code is accepted; these are suggestions. */
export const UOM_CODES = ['PCS', 'PAK', 'DUS', 'BOX', 'RTG', 'LSN', 'BAL', 'KRT', 'SAK', 'KG', 'LTR', 'BTL'] as const;
export const UOM_LABELS: Record<string, string> = {
  PCS: 'Pcs',
  PAK: 'Pak',
  DUS: 'Dus/karton',
  BOX: 'Box',
  RTG: 'Renteng',
  LSN: 'Lusin',
  BAL: 'Bal',
  KRT: 'Krat',
  SAK: 'Sak',
  KG: 'Kg',
  LTR: 'Liter',
  BTL: 'Botol',
};

export const uomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2,8}$/, 'Kode satuan 2–8 huruf, contoh: DUS');

export const productCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/, 'Huruf besar, angka, dan tanda hubung (2–32 karakter)');

/** Barcodes: EAN/UPC digits or internal alphanumeric codes, 4–32 characters. */
export const barcodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{4,32}$/, 'Barcode 4–32 karakter (angka/huruf)');

/** '' or null → null; accepts its own output (round-trip safe, see roundtrip.test.ts). */
const nullableUuid = z
  .union([z.uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const createProductSchema = z.object({
  code: productCodeSchema,
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(150),
  categoryId: z.uuid('Pilih kategori'),
  brandId: nullableUuid,
  baseUom: uomCodeSchema,
  trackBatch: z.boolean().default(false),
  /** M7c: sold per KG at the register (scale or weighed barcode). */
  soldByWeight: z.boolean().default(false),
  /** Optional convenience: barcode of the base unit. */
  barcode: z
    .union([barcodeSchema, z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  /** Optional convenience: RETAIL price of the base unit, valid from today. */
  retailPrice: z
    .union([moneyString.refine((v) => Number(v) >= 0, 'Tidak boleh negatif'), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === undefined ? null : v)),
});
export type CreateProductInput = z.input<typeof createProductSchema>;
export type CreateProductDto = z.output<typeof createProductSchema>;

export const updateProductSchema = z.object({
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(150).optional(),
  categoryId: z.uuid('Pilih kategori').optional(),
  // Omitted = unchanged; '' or null = remove the brand.
  brandId: z.union([z.uuid(), z.literal('').transform(() => null), z.null()]).optional(),
  trackBatch: z.boolean().optional(),
  soldByWeight: z.boolean().optional(),
  isActive: z.boolean().optional(),
  version: z.number().int().min(1),
});
export type UpdateProductInput = z.input<typeof updateProductSchema>;
export type UpdateProductDto = z.output<typeof updateProductSchema>;

export const productListQuerySchema = listQuerySchema.extend({
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  categoryId: z.uuid().optional(),
});
export type ProductListQuery = z.output<typeof productListQuerySchema>;

// ─── Units & barcodes (CORE-R17/R18) ─────────────────────────────────────

export const productUomInputSchema = z.object({
  uomCode: uomCodeSchema,
  factorToBase: qtyString.refine((v) => Number(v) > 1, 'Faktor harus lebih dari 1 (satuan dasar = 1)'),
  isPurchaseDefault: z.boolean().default(false),
  isSalesDefault: z.boolean().default(false),
});
export type ProductUomInput = z.input<typeof productUomInputSchema>;
export type ProductUomInputDto = z.output<typeof productUomInputSchema>;

export const barcodeInputSchema = z.object({ code: barcodeSchema, uomCode: uomCodeSchema });
export type BarcodeInput = z.input<typeof barcodeInputSchema>;
export type BarcodeInputDto = z.output<typeof barcodeInputSchema>;

export type ProductUomDto = {
  id: string;
  uomCode: string;
  factorToBase: string;
  isBase: boolean;
  isPurchaseDefault: boolean;
  isSalesDefault: boolean;
};
export type BarcodeDto = { id: string; code: string; uomCode: string };

export type ProductDto = {
  id: string;
  code: string;
  name: string;
  category: { id: string; code: string; name: string };
  brand: { id: string; code: string; name: string } | null;
  baseUom: string;
  /** RETAIL price of the base unit, all branches, min qty 1, valid today (null if none). */
  retailPrice: string | null;
  trackBatch: boolean;
  soldByWeight: boolean;
  isActive: boolean;
  version: number;
  uoms: ProductUomDto[];
  barcodes: BarcodeDto[];
  createdAt: string;
  updatedAt: string;
};

// ─── Categories & brands ─────────────────────────────────────────────────

export const catalogCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/, 'Huruf besar, angka, tanda hubung (2–32 karakter)');

export const catalogItemInputSchema = z.object({
  code: catalogCodeSchema,
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(80),
  isActive: z.boolean().default(true),
});
export type CatalogItemInput = z.input<typeof catalogItemInputSchema>;
export type CatalogItemInputDto = z.output<typeof catalogItemInputSchema>;
export type CatalogItemDto = { id: string; code: string; name: string; isActive: boolean; productCount: number };
