import { z } from 'zod';

export const RESET_PERIODS = ['MONTHLY', 'YEARLY', 'NEVER'] as const;

/** Allowed tokens: {TYPE} {BRANCH} {YYYY} {YY} {MM} {SEQ:n} (n = 3..8). Must contain exactly one {SEQ:n}. */
export const numberPatternSchema = z
  .string()
  .trim()
  .min(5)
  .max(80)
  .refine((p) => (p.match(/\{SEQ:[3-8]\}/g) ?? []).length === 1, 'Wajib berisi tepat satu {SEQ:n} (n 3–8)')
  .refine(
    (p) => (p.match(/\{[^}]*\}/g) ?? []).every((t) => /^\{(TYPE|BRANCH|YYYY|YY|MM|SEQ:[3-8])\}$/.test(t)),
    'Token yang boleh: {TYPE} {BRANCH} {YYYY} {YY} {MM} {SEQ:n}',
  )
  .refine((p) => /^[A-Za-z0-9/{}:._-]+$/.test(p), 'Hanya huruf, angka, dan / . _ -');

export const updateDocumentFormatSchema = z.object({
  name: z.string().trim().min(2).max(80),
  pattern: numberPatternSchema,
  resetPeriod: z.enum(RESET_PERIODS),
});
export type UpdateDocumentFormatInput = z.input<typeof updateDocumentFormatSchema>;
export type UpdateDocumentFormatDto = z.output<typeof updateDocumentFormatSchema>;

export type DocumentFormatDto = {
  docType: string;
  name: string;
  pattern: string;
  resetPeriod: (typeof RESET_PERIODS)[number];
  /** Example of the next number for the first active branch, today. */
  preview: string;
};
