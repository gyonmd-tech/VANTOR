import { z } from 'zod';
import { leaveRequestSchema, type LeaveLedgerEntryDto } from './hr';

/**
 * M10 B6 — leave & overtime on the server (H6–H8): leave types set by HR, the leave ledger
 * (HR-R06: a balance is only the sum of its rows), HR adjustments and leave recorded by HR,
 * and personal data changes checked by HR.
 */

const md = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Tanggal MM-DD');
export const leaveTypeInputSchema = z.object({
  code: z.string().trim().min(2).max(24).regex(/^[A-Z0-9_]+$/, 'Kode: huruf besar, angka, garis bawah'),
  name: z.string().trim().min(2, 'Isi nama jenis cuti').max(60),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#5B6270'),
  quotaDays: z.number().min(0, 'Jatah tidak valid').max(365, 'Jatah tidak valid').nullable(),
  quotaLabel: z.string().trim().max(40).default(''),
  deductsAnnual: z.boolean().default(false),
  proof: z.string().trim().max(80).default('tidak wajib'),
  appliesTo: z.enum(['SEMUA', 'L', 'P']).default('SEMUA'),
  eligibleAfterMonths: z.number().int().min(0).max(60).default(0),
  prorata: z.boolean().default(false),
  carryMax: z.number().min(0).max(60).default(0),
  carryExpires: md.nullable().default(null),
  allowNegative: z.boolean().default(false),
  allowHalfDay: z.boolean().default(false),
  noticeDays: z.number().int().min(0).max(90).default(0),
  maxConsecutive: z.number().int().min(1).max(365).nullable().default(null),
  active: z.boolean().default(true),
  note: z.string().trim().max(120).default(''),
});
export const leaveTypeUpdateSchema = leaveTypeInputSchema.partial();
export type LeaveTypeInput = z.input<typeof leaveTypeInputSchema>;
export type LeaveTypeUpdateInput = z.input<typeof leaveTypeUpdateSchema>;

export type LeaveBalanceDto = { entries: LeaveLedgerEntryDto[]; balance: number; pending: number; afterPending: number };
export const leaveLedgerQuerySchema = z.object({ employeeId: z.uuid(), leaveTypeId: z.uuid().optional() });

/** HR changes a balance by hand; the reason is required and stays in the ledger (HR-R06). */
export const adjustLeaveSchema = z.object({
  employeeId: z.uuid(),
  leaveTypeId: z.uuid(),
  amount: z
    .number()
    .refine((n) => n !== 0 && Math.abs(n) <= 30 && Math.round(n * 2) === n * 2, 'Jumlah hari harus kelipatan 0,5 — misalnya 1 atau 1,5.'),
  note: z.string().trim().min(5, 'Tulis alasan penyesuaian — tercatat di buku saldo.').max(200),
});
export type AdjustLeaveInput = z.input<typeof adjustLeaveSchema>;

/** HR records leave on someone's behalf (sick leave phoned in); approved at once. */
export const recordLeaveSchema = leaveRequestSchema.and(z.object({ employeeId: z.uuid() }));
export type RecordLeaveInput = z.input<typeof recordLeaveSchema>;

export const DATA_CHANGE_FIELDS = ['Nomor HP', 'Email', 'Alamat', 'Rekening gaji'] as const;
export type DataChangeField = (typeof DATA_CHANGE_FIELDS)[number];
/** Change of own personal data; applies after HR approves (HR-R03). */
export const dataChangeSchema = z
  .object({ field: z.enum(DATA_CHANGE_FIELDS), from: z.string().trim().max(300).default(''), to: z.string().trim().min(3, 'Isi data barunya dulu.').max(300) })
  .refine((v) => v.to !== v.from, { message: 'Datanya masih sama.', path: ['to'] });
export type DataChangeInput = z.input<typeof dataChangeSchema>;
