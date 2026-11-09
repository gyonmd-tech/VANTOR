import { z } from 'zod';
import { moneyString, qtyString } from './common';
import { uomCodeSchema } from './products';

export type PriceListDto = { id: string; code: string; name: string; channel: 'RETAIL' | 'WHOLESALE'; isActive: boolean };

/** Calendar date 'YYYY-MM-DD' (business date, Asia/Jakarta). */
export const businessDateSchema = z.iso.date('Format tanggal YYYY-MM-DD');

export const priceItemInputSchema = z.object({
  priceListId: z.uuid('Pilih daftar harga'),
  productId: z.uuid('Pilih produk'),
  uomCode: uomCodeSchema,
  branchId: z
    .union([z.uuid(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  minQty: qtyString.refine((v) => Number(v) >= 1, 'Minimal 1').default('1'),
  price: moneyString.refine((v) => Number(v) >= 0, 'Tidak boleh negatif'),
  validFrom: businessDateSchema,
});
export type PriceItemInput = z.input<typeof priceItemInputSchema>;
export type PriceItemInputDto = z.output<typeof priceItemInputSchema>;

export const priceListQuerySchema = z.object({
  priceListId: z.uuid(),
  branchId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type PriceListQuery = z.output<typeof priceListQuerySchema>;

/** One price key (product × unit × branch × min qty) with its current and next scheduled price. */
export type PriceRowDto = {
  product: { id: string; code: string; name: string };
  uomCode: string;
  branch: { id: string; code: string } | null;
  minQty: string;
  current: { price: string; validFrom: string } | null;
  next: { id: string; price: string; validFrom: string } | null;
};

export type PriceHistoryDto = {
  id: string;
  priceList: { code: string };
  uomCode: string;
  branch: { code: string } | null;
  minQty: string;
  price: string;
  validFrom: string;
  status: 'PAST' | 'CURRENT' | 'SCHEDULED';
};

export const resolvePriceQuerySchema = z.object({
  priceListId: z.uuid(),
  productId: z.uuid(),
  uomCode: uomCodeSchema,
  branchId: z.uuid().optional(),
  qty: qtyString.default('1'),
  date: businessDateSchema.optional(),
});
export type ResolvePriceQuery = z.output<typeof resolvePriceQuerySchema>;
export type ResolvedPriceDto = {
  price: string;
  validFrom: string;
  minQty: string;
  branchSpecific: boolean;
} | null;
