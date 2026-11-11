import { z } from 'zod';

/** Decimal values travel as strings on the wire to avoid float precision loss. */
export const decimalString = (dp: number) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => new RegExp(`^-?\\d+(\\.\\d{1,${dp}})?$`).test(v), {
      message: `Harus angka dengan maksimal ${dp} desimal`,
    });

export const moneyString = decimalString(2);
export const qtyString = decimalString(4);

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  q: z.string().trim().max(100).optional(),
  sort: z.string().max(50).optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export type Paginated<T> = {
  data: T[];
  meta: { page: number; pageSize: number; total: number };
};

/** RFC 9457 Problem Details, the single error shape returned by the API. */
export type ProblemDetails = {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
  errors?: { path: string; message: string }[];
  /** Extra facts for the UI (e.g. `attemptsLeft`, `retryAfterSec` on login). */
  meta?: Record<string, unknown>;
};
