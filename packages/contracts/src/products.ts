import { z } from 'zod';
import { listQuerySchema, moneyString } from './common';

/** Permission keys for the product resource (`<module>.<resource>.<action>`). */
export const PRODUCT_PERMISSIONS = {
  view: 'core.product.view',
  create: 'core.product.create',
  update: 'core.product.update',
} as const;

export const UOM_CODES = ['PCS', 'PAK', 'DUS', 'KG', 'LTR', 'BOX'] as const;

export const productCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/, 'Huruf besar, angka, dan tanda hubung (2–32 karakter)');

const productFields = z.object({
  code: productCodeSchema,
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(150),
  category: z.string().trim().min(2).max(60),
  baseUom: z.enum(UOM_CODES),
  barcode: z
    .string()
    .trim()
    .regex(/^\d{8,14}$/, 'Barcode 8–14 digit')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  retailPrice: moneyString.refine((v) => Number(v) >= 0, 'Tidak boleh negatif'),
  trackBatch: z.boolean(),
});

export const createProductSchema = productFields.extend({ trackBatch: z.boolean().default(false) });
export type CreateProductInput = z.input<typeof createProductSchema>;
export type CreateProductDto = z.output<typeof createProductSchema>;

// Built from fields without defaults so a partial update never resets omitted fields.
export const updateProductSchema = productFields
  .omit({ code: true, baseUom: true }) // CORE-R02: base UoM is immutable once stock exists
  .partial()
  .extend({
    // On update, an empty barcode means "clear it" (null); omitted means "leave unchanged".
    barcode: z
      .union([z.string().trim().regex(/^\d{8,14}$/, 'Barcode 8–14 digit'), z.literal('').transform(() => null), z.null()])
      .optional(),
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
});
export type ProductListQuery = z.output<typeof productListQuerySchema>;

export type ProductDto = {
  id: string;
  code: string;
  name: string;
  category: string;
  baseUom: (typeof UOM_CODES)[number];
  barcode: string | null;
  retailPrice: string;
  trackBatch: boolean;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
};
