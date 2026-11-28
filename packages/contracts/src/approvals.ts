import { z } from 'zod';
import { moneyString } from './common';

export const APPROVAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'AUTO_APPROVED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** Document types that can require approval, with Indonesian labels. Modules add theirs here. */
export const APPROVAL_DOC_TYPES = {
  PO: 'Purchase Order',
  SO: 'Sales Order (lewat limit kredit)',
  ADJ: 'Penyesuaian stok',
  JV: 'Jurnal manual',
  PRT: 'Retur pembelian',
  PI: 'Tagihan supplier (tidak cocok)',
  PAY: 'Pembayaran supplier',
  CB: 'Bukti kas/bank',
  SRT: 'Retur penjualan',
  TRIP_EXPENSE: 'Biaya perjalanan (di atas batas)',
  PAYROLL: 'Penggajian (siklus gaji)',
  LOAN: 'Kasbon & pinjaman karyawan',
  TEST: 'Uji aturan (simulasi)',
} as const;
export type ApprovalDocType = keyof typeof APPROVAL_DOC_TYPES;
export const approvalDocTypeSchema = z.enum(
  Object.keys(APPROVAL_DOC_TYPES) as [ApprovalDocType, ...ApprovalDocType[]],
);

export const approvalRuleInputSchema = z.object({
  docType: approvalDocTypeSchema,
  level: z.coerce.number().int().min(1).max(5),
  approverRoleId: z.uuid('Pilih peran penyetuju'),
  minAmount: z
    .union([moneyString, z.literal('').transform(() => null), z.null()])
    .optional()
    .transform((v) => v ?? null),
  branchId: z
    .union([z.uuid(), z.literal('').transform(() => null), z.null()])
    .optional()
    .transform((v) => v ?? null),
  isActive: z.boolean().default(true),
});
export type ApprovalRuleInput = z.input<typeof approvalRuleInputSchema>;
export type ApprovalRuleInputDto = z.output<typeof approvalRuleInputSchema>;

export type ApprovalRuleDto = {
  id: string;
  docType: ApprovalDocType;
  level: number;
  approverRole: { id: string; code: string; name: string };
  minAmount: string | null;
  branch: { id: string; code: string; name: string } | null;
  isActive: boolean;
};

export const decideApprovalSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(500).optional(),
});
export type DecideApprovalInput = z.input<typeof decideApprovalSchema>;
export type DecideApprovalDto = z.output<typeof decideApprovalSchema>;

/** Admin "uji aturan": submits a TEST request so approvers can try the inbox. */
export const testApprovalSchema = z.object({
  amount: moneyString,
  branchId: z.uuid().nullable().default(null),
  description: z.string().trim().min(3).max(200),
});
export type TestApprovalInput = z.input<typeof testApprovalSchema>;
export type TestApprovalDto = z.output<typeof testApprovalSchema>;

export const approvalListQuerySchema = z.object({
  box: z.enum(['mine', 'requested', 'all']).default('mine'),
  status: z.enum(APPROVAL_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ApprovalListQuery = z.output<typeof approvalListQuerySchema>;

export type ApprovalStepDto = {
  level: number;
  approverRole: { code: string; name: string };
  status: 'WAITING' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'SKIPPED';
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
};

export type ApprovalRequestDto = {
  id: string;
  docType: ApprovalDocType;
  docTypeLabel: string;
  docId: string;
  docNo: string;
  amount: string | null;
  branch: { code: string; name: string } | null;
  requester: { id: string; fullName: string };
  status: ApprovalStatus;
  currentLevel: number | null;
  summary: { title: string; lines?: { label: string; value: string }[] };
  createdAt: string;
  decidedAt: string | null;
  steps: ApprovalStepDto[];
  /** True when the current user may approve/reject this request now. */
  canDecide: boolean;
};
