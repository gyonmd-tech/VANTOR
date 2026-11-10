import { z } from 'zod';

export const BRANCH_KINDS = ['OFFICE', 'WAREHOUSE', 'STORE'] as const;
export const LOCATION_TYPES = ['STORAGE', 'DISPLAY', 'STAGING', 'QUARANTINE', 'TRANSIT'] as const;
/** TRANSIT is managed by the system (one per warehouse, INV-R09); users pick from these. */
export const USER_LOCATION_TYPES = ['STORAGE', 'DISPLAY', 'STAGING', 'QUARANTINE'] as const;

export const orgCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,15}$/, 'Huruf besar, angka, tanda hubung (2–16 karakter)');

/**
 * Optional free text: '' → null. Accepts null as input too, so the parsed output can be validated
 * again by the API (client parses with the same schema before sending).
 */
const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v ? v : null));

export const branchInputSchema = z.object({
  code: orgCodeSchema,
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(150),
  kind: z.enum(BRANCH_KINDS),
  address: optionalText(300),
  phone: optionalText(32),
  isActive: z.boolean().default(true),
});
export type BranchInput = z.input<typeof branchInputSchema>;
export type BranchInputDto = z.output<typeof branchInputSchema>;

export const warehouseInputSchema = z.object({
  branchId: z.uuid('Pilih cabang'),
  code: orgCodeSchema,
  name: z.string().trim().min(2, 'Minimal 2 karakter').max(150),
  isActive: z.boolean().default(true),
});
export type WarehouseInput = z.input<typeof warehouseInputSchema>;
export type WarehouseInputDto = z.output<typeof warehouseInputSchema>;

export const locationInputSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{0,31}$/, 'Contoh: A-01-03'),
  name: z.string().trim().min(1).max(120),
  type: z.enum(USER_LOCATION_TYPES),
  isActive: z.boolean().default(true),
});
export type LocationInput = z.input<typeof locationInputSchema>;
export type LocationInputDto = z.output<typeof locationInputSchema>;

export type LocationDto = {
  id: string;
  warehouseId: string;
  code: string;
  name: string;
  type: (typeof LOCATION_TYPES)[number];
  isActive: boolean;
};
export type WarehouseDto = {
  id: string;
  branchId: string;
  code: string;
  name: string;
  isActive: boolean;
  locationCount: number;
};
export type BranchDto = {
  id: string;
  code: string;
  name: string;
  kind: (typeof BRANCH_KINDS)[number];
  address: string | null;
  phone: string | null;
  isActive: boolean;
  warehouses: WarehouseDto[];
};
