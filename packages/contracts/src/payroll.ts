import { z } from 'zod';
import { moneyString } from './common';
import { RELIGIONS, type Religion } from './hr';

/**
 * M11 HRD-2 Penggajian (spec 2026-11-22, ADR-041). The engine lives in @vantor/payroll-core; these are
 * the wire shapes for settings, runs and payments. Amounts are money strings ("4800000.00").
 */

export const PAY_FREQUENCIES = ['MONTHLY', 'WEEKLY'] as const;
export type PayFrequency = (typeof PAY_FREQUENCIES)[number];
export const TAX_METHODS = ['GROSS', 'GROSS_UP'] as const;
export type PayTaxMethod = (typeof TAX_METHODS)[number];
export const COMPONENT_KINDS = ['FIXED', 'PER_DAY'] as const;
export type PayComponentKind = (typeof COMPONENT_KINDS)[number];
export const JKK_RISKS = ['SANGAT_RENDAH', 'RENDAH', 'SEDANG', 'TINGGI', 'SANGAT_TINGGI'] as const;
export const RUN_KINDS = ['BULANAN', 'MINGGUAN', 'THR', 'BONUS'] as const;
export type PayRunKind = (typeof RUN_KINDS)[number];
export const RUN_STATUSES = ['DRAF', 'MENUNGGU_PERSETUJUAN', 'DISETUJUI', 'DIBAYAR_SEBAGIAN', 'DIBAYAR', 'DITUTUP'] as const;
export type PayRunStatus = (typeof RUN_STATUSES)[number];
export const PAY_ITEM_STATUSES = ['TERTUNDA', 'DIBAYAR', 'GAGAL'] as const;
export type PayItemStatus = (typeof PAY_ITEM_STATUSES)[number];
export const BANK_FORMATS = ['BCA', 'MANDIRI', 'BRI', 'BNI', 'CSV'] as const;
export type BankFormat = (typeof BANK_FORMATS)[number];

export const RUN_STATUS_LABEL: Record<PayRunStatus, string> = {
  DRAF: 'Draf',
  MENUNGGU_PERSETUJUAN: 'Menunggu persetujuan',
  DISETUJUI: 'Disetujui',
  DIBAYAR_SEBAGIAN: 'Dibayar sebagian',
  DIBAYAR: 'Dibayar',
  DITUTUP: 'Ditutup',
};

/** Approval document type for a payroll run (ADR-010 engine). */
export const PAYROLL_DOC_TYPE = 'PAYROLL';

const code = z.string().trim().regex(/^[A-Z0-9_]{2,24}$/, 'Kode huruf besar, angka, atau garis bawah (2–24).');
const label = z.string().trim().min(2, 'Nama minimal 2 huruf.').max(80);
const money = moneyString;

// ── Struktur gaji ─────────────────────────────────────────────────────────────────────────────
export const componentInputSchema = z.object({ code, label, kind: z.enum(COMPONENT_KINDS), amount: money });
export type ComponentInput = z.infer<typeof componentInputSchema>;

export const gradeInputSchema = z.object({
  code: z.string().trim().regex(/^[A-Z0-9]{1,8}$/, 'Kode golongan 1–8 huruf/angka.'),
  name: label,
  frequency: z.enum(PAY_FREQUENCIES),
  taxMethod: z.enum(TAX_METHODS),
  components: z.array(componentInputSchema).max(20),
});
export type GradeInput = z.infer<typeof gradeInputSchema>;
export type GradeDto = GradeInput & { id: string; people: number };

// ── Profil gaji per karyawan ──────────────────────────────────────────────────────────────────
export const bpjsEnrolmentSchema = z.object({
  kesehatan: z.boolean(),
  jht: z.boolean(),
  jkk: z.boolean(),
  jkm: z.boolean(),
  jp: z.boolean(),
  risk: z.enum(JKK_RISKS),
});
export type BpjsEnrolmentInput = z.infer<typeof bpjsEnrolmentSchema>;

export const payProfileInputSchema = z
  .object({
    employeeId: z.uuid(),
    effectiveFrom: z.iso.date(),
    gradeId: z.uuid(),
    frequency: z.enum(PAY_FREQUENCIES),
    taxMethod: z.enum(TAX_METHODS),
    /** Monthly basic pay (MONTHLY) — overrides the grade's POKOK. */
    basic: money.nullable(),
    /** Daily wage (WEEKLY). */
    dailyWage: money.nullable(),
    /** Per-person values for other grade components, by component code. */
    overrides: z.record(z.string(), money).default({}),
    bpjs: bpjsEnrolmentSchema,
    reason: z.string().trim().min(3, 'Tulis alasan perubahan.').max(200),
  })
  .refine((p) => (p.frequency === 'WEEKLY' ? p.dailyWage !== null : p.basic !== null), { message: 'Isi gaji pokok (bulanan) atau upah harian (mingguan).', path: ['basic'] });
export type PayProfileInput = z.infer<typeof payProfileInputSchema>;

export type PayProfileDto = {
  id: string;
  employeeId: string;
  effectiveFrom: string;
  gradeId: string;
  gradeCode: string;
  frequency: PayFrequency;
  taxMethod: PayTaxMethod;
  /** Null when the viewer may not see amounts (PY-R01). */
  basic: string | null;
  dailyWage: string | null;
  overrides: Record<string, string> | null;
  bpjs: BpjsEnrolmentInput;
  reason: string;
  createdAt: string;
};

/** One active employee with their current salary profile (null = not set up yet). */
export type PayProfileRowDto = { employeeId: string; code: string; name: string; branchCode: string; departmentName: string; positionName: string; employmentType: string; religion: Religion | null; profile: PayProfileDto | null };

// ── Pengaturan ───────────────────────────────────────────────────────────────────────────────
export const payrollSettingsSchema = z.object({
  absentDivisor: z.int().min(0).max(31),
  latePerMinute: money,
  netFloorPct: z.int().min(0).max(100),
  /** A line is flagged when net pay moves more than this % against the previous run. */
  varianceAlertPct: z.int().min(1).max(100),
  workWeek: z.union([z.literal(5), z.literal(6)]),
  /** Day of month the monthly payroll is paid (1–31; later than the month's end = last day). */
  payDay: z.int().min(1).max(31),
  /** Staff with no shift in the period (they do not clock in): per-day allowances count every workday employed. */
  fullDaysWhenUnscheduled: z.boolean().default(true),
  /** THR (v0.12.3, T2): holiday per religion by keyword in the HR holiday calendar, paid N days before, proposed M days ahead. */
  thr: z
    .object({
      payDaysBefore: z.int().min(0).max(30),
      proposeDaysAhead: z.int().min(7).max(90),
      holidays: z.array(z.object({ religion: z.enum(RELIGIONS), keyword: z.string().trim().min(3).max(40) })).max(12),
    })
    .default({ payDaysBefore: 7, proposeDaysAhead: 30, holidays: [{ religion: 'ISLAM', keyword: 'Idul Fitri' }, { religion: 'KRISTEN', keyword: 'Natal' }, { religion: 'KATOLIK', keyword: 'Natal' }, { religion: 'HINDU', keyword: 'Nyepi' }, { religion: 'BUDDHA', keyword: 'Waisak' }, { religion: 'KONGHUCU', keyword: 'Imlek' }] }),
  /** Kasbon & loan rules (v0.12.2, Q1 B). */
  loans: z
    .object({
      kasbonPct: z.int().min(0).max(100),
      kasbonPerYear: z.int().min(0).max(99),
      loanTiers: z.array(z.object({ minMonths: z.int().min(0).max(600), multiple: z.number().min(0).max(24) })).min(1).max(8),
      maxTenor: z.int().min(1).max(60),
      deferPerYear: z.int().min(0).max(12),
      deferMaxMonths: z.int().min(1).max(6),
    })
    .default({ kasbonPct: 50, kasbonPerYear: 2, loanTiers: [{ minMonths: 0, multiple: 0 }, { minMonths: 12, multiple: 2 }, { minMonths: 36, multiple: 4 }], maxTenor: 12, deferPerYear: 2, deferMaxMonths: 2 }),
});
export type PayrollSettings = z.infer<typeof payrollSettingsSchema>;
export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = { absentDivisor: 25, latePerMinute: '1000.00', netFloorPct: 60, varianceAlertPct: 15, workWeek: 6, payDay: 28, fullDaysWhenUnscheduled: true, thr: { payDaysBefore: 7, proposeDaysAhead: 30, holidays: [{ religion: 'ISLAM', keyword: 'Idul Fitri' }, { religion: 'KRISTEN', keyword: 'Natal' }, { religion: 'KATOLIK', keyword: 'Natal' }, { religion: 'HINDU', keyword: 'Nyepi' }, { religion: 'BUDDHA', keyword: 'Waisak' }, { religion: 'KONGHUCU', keyword: 'Imlek' }] }, loans: { kasbonPct: 50, kasbonPerYear: 2, loanTiers: [{ minMonths: 0, multiple: 0 }, { minMonths: 12, multiple: 2 }, { minMonths: 36, multiple: 4 }], maxTenor: 12, deferPerYear: 2, deferMaxMonths: 2 } };

export type TaxTableDto = { version: string; effectiveFrom: string; active: boolean; createdAt: string; data: unknown };

// ── Siklus ───────────────────────────────────────────────────────────────────────────────────
const targetList = z.array(z.object({ employeeId: z.uuid(), amount: z.string().regex(/^\d+(\.\d{1,2})?$/) })).max(2000);
export const runCreateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('BULANAN'), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Bulan YYYY-MM') }),
  z.object({ kind: z.literal('MINGGUAN'), weekStart: z.iso.date() }),
  /** THR for one holiday (date in the HR holiday calendar). */
  z.object({ kind: z.literal('THR'), holidayDate: z.iso.date(), payDate: z.iso.date() }),
  /** Bonus from a rule over a period; `targets` = per-person values for a TARGET rule. */
  z.object({ kind: z.literal('BONUS'), ruleId: z.uuid(), from: z.iso.date(), to: z.iso.date(), payDate: z.iso.date(), targets: targetList.default([]) }),
]);
export type RunCreateInput = z.infer<typeof runCreateSchema>;

export const adjustmentInputSchema = z.object({
  employeeId: z.uuid(),
  code: z.string().trim().regex(/^[A-Z0-9_]{2,24}$/).default('PENYESUAIAN'),
  label,
  /** Positive = earning (bonus); negative = deduction. */
  amount: z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'Jumlah tidak valid.'),
  taxable: z.boolean(),
  reason: z.string().trim().min(3, 'Tulis alasannya.').max(200),
});
export type AdjustmentInput = z.infer<typeof adjustmentInputSchema>;
export type PayAdjustmentDto = { id: string; employeeId: string; code: string; label: string; amount: string | null; taxable: boolean; reason: string; createdAt: string };

export const PAY_CHECKS = ['SELISIH_NAIK', 'SELISIH_TURUN', 'REKENING_KOSONG', 'BERSIH_RENDAH', 'KARYAWAN_BARU', 'KARYAWAN_KELUAR', 'PROFIL_KOSONG', 'CICILAN_DITUNDA'] as const;
export type PayCheck = (typeof PAY_CHECKS)[number];
export const PAY_CHECK_LABEL: Record<PayCheck, string> = {
  SELISIH_NAIK: 'Naik dari siklus lalu',
  SELISIH_TURUN: 'Turun dari siklus lalu',
  REKENING_KOSONG: 'Rekening kosong',
  BERSIH_RENDAH: 'Gaji bersih di bawah batas',
  KARYAWAN_BARU: 'Karyawan baru',
  KARYAWAN_KELUAR: 'Karyawan keluar',
  PROFIL_KOSONG: 'Profil gaji belum ada',
  CICILAN_DITUNDA: 'Cicilan ditunda',
};

export type PayslipLineDto = { code: string; label: string; kind: 'EARNING' | 'DEDUCTION' | 'EMPLOYER'; amount: string; note?: string };

export type RunLineDto = {
  employeeId: string;
  name: string;
  job: string;
  branchCode: string;
  departmentName: string;
  checks: PayCheck[];
  checked: boolean;
  /** Present/absent/overtime summary used for the payslip (not sensitive). */
  attendance: { present: number; absent: number; lateMinutes: number; overtimeHours: number };
  /** Null when the viewer may not see amounts. */
  amounts: { earnings: string; pph21: string; bpjsEmployee: string; bpjsEmployer: string; deductions: string; net: string; previousNet: string | null } | null;
  lines: PayslipLineDto[] | null;
  warnings: string[];
};

export type RunTotalsDto = {
  people: number;
  gross: string;
  net: string;
  pph21: string;
  bpjsEmployee: string;
  bpjsEmployer: string;
  overtime: string;
  employerCost: string;
  flagged: number;
  byBranch: { branchId: string; branchCode: string; people: number; gross: string; employerCost: string }[];
};

export type RunDto = {
  id: string;
  no: string;
  kind: PayRunKind;
  periodFrom: string;
  periodTo: string;
  status: PayRunStatus;
  tariffVersion: string;
  totals: RunTotalsDto;
  previousNet: string | null;
  createdAt: string;
  submittedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  /** Why the last approval was rejected (run is back in DRAF). */
  rejectNote: string | null;
  meta: RunMetaDto;
};
/** `approverGaps`: approval levels whose role has no active user — a submission would wait forever (TD-75). */
/** What a THR/BONUS run is about (null for salary runs). */
export type RunMetaDto = { title: string; holidayName?: string; religions?: Religion[]; ruleId?: string; ruleName?: string; payDate?: string; from?: string; to?: string } | null;
export type RunDetailDto = RunDto & { lines: RunLineDto[]; amountsVisible: boolean; approverGaps: string[] };

// ── Pembayaran ───────────────────────────────────────────────────────────────────────────────
export const payPaymentCreateSchema = z.object({
  /** Who is paid in this stage (empty = everyone still unpaid). */
  employeeIds: z.array(z.uuid()).default([]),
  date: z.iso.date(),
  /** Bank/cash account the money leaves from (Accounting cash account). */
  cashAccountId: z.uuid(),
  method: z.enum(['TRANSFER', 'TUNAI']),
});
export type PayPaymentCreateInput = z.infer<typeof payPaymentCreateSchema>;

export const payPaymentMarkSchema = z.object({
  employeeIds: z.array(z.uuid()).min(1),
  status: z.enum(['DIBAYAR', 'GAGAL']),
  reason: z.string().trim().max(200).optional(),
});
export type PayPaymentMarkInput = z.infer<typeof payPaymentMarkSchema>;

export type PayPaymentItemDto = { employeeId: string; name: string; bankName: string | null; accountMasked: string | null; amount: string | null; status: PayItemStatus; reason: string | null; paidAt: string | null };
export type PayCashAccountDto = { id: string; code: string; name: string; kind: string };
export type PayPaymentDto = { id: string; runId: string; stage: number; date: string; method: 'TRANSFER' | 'TUNAI'; cashAccountId: string; items: PayPaymentItemDto[]; createdAt: string };

// ── Slip gaji di Absensi (C6) ────────────────────────────────────────────────────────────────
const pin = z.string().regex(/^\d{6}$/, 'PIN 6 angka.');
export const slipPinSetSchema = z.object({ pin, currentPin: pin.optional() });
export type SlipPinSetInput = z.infer<typeof slipPinSetSchema>;
export const slipOpenSchema = z.object({ pin });
export type SlipOpenInput = z.infer<typeof slipOpenSchema>;

/** One payslip in the employee's list (no amounts until opened with the PIN). */
export type MySlipDto = { runId: string; no: string; kind: PayRunKind; label: string; periodFrom: string; periodTo: string; paidAt: string | null; isNew: boolean };
export type MySlipsDto = { hasPin: boolean; lockedUntil: string | null; slips: MySlipDto[] };
export type MySlipDetailDto = MySlipDto & {
  name: string;
  job: string;
  bank: string | null;
  attendance: { present: number; absent: number; lateMinutes: number; overtimeHours: number };
  lines: PayslipLineDto[];
  earnings: string;
  deductions: string;
  pph21: string;
  pph21Rate: number | null;
  bpjsEmployer: string;
  net: string;
  /** Net pay of up to six earlier paid cycles of the same kind, oldest first. */
  history: { label: string; net: string }[];
};

// ── Kasbon & pinjaman (v0.12.2) ──────────────────────────────────────────────────────────────
export const LOAN_KINDS = ['KASBON', 'PINJAMAN'] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];
/** LN-R03. */
export const LOAN_STATUSES = ['DIAJUKAN', 'MENUNGGU_KEUANGAN', 'DISETUJUI', 'CAIR_PROSES', 'BERJALAN', 'LUNAS', 'DITOLAK', 'DIBATALKAN'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];
export const LOAN_STATUS_LABEL: Record<LoanStatus, string> = {
  DIAJUKAN: 'Diajukan (atasan/HR)',
  MENUNGGU_KEUANGAN: 'Menunggu Keuangan',
  DISETUJUI: 'Disetujui, belum cair',
  CAIR_PROSES: 'Pencairan diproses',
  BERJALAN: 'Berjalan',
  LUNAS: 'Lunas',
  DITOLAK: 'Ditolak',
  DIBATALKAN: 'Dibatalkan',
};
export const LOAN_DOC_TYPE = 'LOAN';

export const loanRequestSchema = z
  .object({
    kind: z.enum(LOAN_KINDS),
    amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Jumlah tidak valid.'),
    tenor: z.int().min(1).max(60),
    reason: z.string().trim().min(3, 'Tulis keperluannya.').max(200),
  })
  .refine((v) => v.kind === 'PINJAMAN' || v.tenor === 1, { message: 'Kasbon dilunasi sekali potong (tenor 1).', path: ['tenor'] });
export type LoanRequestInput = z.infer<typeof loanRequestSchema>;

export const loanDeferSchema = z.object({ months: z.int().min(1).max(6), reason: z.string().trim().min(3).max(200) });
export type LoanDeferInput = z.infer<typeof loanDeferSchema>;

export const loanDisburseSchema = z.object({ loanIds: z.array(z.uuid()).min(1), date: z.iso.date(), cashAccountId: z.uuid(), method: z.enum(['TRANSFER', 'TUNAI']) });
export type LoanDisburseInput = z.infer<typeof loanDisburseSchema>;
export const loanDisburseMarkSchema = z.object({ loanIds: z.array(z.uuid()).min(1), status: z.enum(['CAIR', 'GAGAL']), reason: z.string().trim().max(200).optional() });
export type LoanDisburseMarkInput = z.infer<typeof loanDisburseMarkSchema>;
export const loanPrepaySchema = z.object({ amount: z.string().regex(/^\d+(\.\d{1,2})?$/), date: z.iso.date(), cashAccountId: z.uuid(), note: z.string().trim().max(200).optional() });
export type LoanPrepayInput = z.infer<typeof loanPrepaySchema>;

export type LoanInstallmentDto = { seq: number; dueMonth: string; amount: string | null; status: 'JADWAL' | 'TERPOTONG' | 'LUNAS_CEPAT'; runNo: string | null };
export type LoanDto = {
  id: string;
  employeeId: string;
  name: string;
  branchCode: string;
  kind: LoanKind;
  status: LoanStatus;
  /** Null when the viewer may not see amounts (PY-R01). */
  amount: string | null;
  outstanding: string | null;
  tenor: number;
  reason: string;
  requestedAt: string;
  disbursedAt: string | null;
  disbursement: { id: string; method: 'TRANSFER' | 'TUNAI'; status: 'PROSES' | 'CAIR' | 'GAGAL'; reason: string | null } | null;
  installments: LoanInstallmentDto[];
  defersThisYear: number;
};
export type MyLoansDto = { loans: LoanDto[]; limits: { kasbonMax: string; loanMax: string; maxTenor: number; kasbonLeft: number; tenureMonths: number } | null };

// ── THR & bonus (v0.12.3) ────────────────────────────────────────────────────────────────────
export const BONUS_KINDS = ['MULTIPLE', 'ATTENDANCE', 'TARGET', 'SALES'] as const;
export type BonusKind = (typeof BONUS_KINDS)[number];
export const BONUS_KIND_LABEL: Record<BonusKind, string> = { MULTIPLE: '× bulan gaji', ATTENDANCE: 'Kehadiran penuh', TARGET: 'Insentif target', SALES: 'Insentif penjualan' };

export const bonusRuleInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('MULTIPLE'), name: label, config: z.object({ multiples: z.record(z.string(), z.number().min(0).max(24)), minTenureMonths: z.int().min(0).max(600) }) }),
  z.object({ kind: z.literal('ATTENDANCE'), name: label, config: z.object({ amount: money, noLate: z.boolean() }) }),
  z.object({ kind: z.literal('TARGET'), name: label, config: z.object({ note: z.string().trim().max(200).default('') }) }),
  z.object({ kind: z.literal('SALES'), name: label, config: z.object({ group: z.enum(['SALESMAN', 'KASIR']), tiers: z.array(z.object({ from: z.number().min(0), pct: z.number().min(0).max(100) })).min(1).max(10) }) }),
]);
export type BonusRuleInput = z.infer<typeof bonusRuleInputSchema>;
export type BonusRuleDto = BonusRuleInput & { id: string; active: boolean; createdAt: string };

export const bonusPreviewSchema = z.object({ ruleId: z.uuid(), from: z.iso.date(), to: z.iso.date(), targets: targetList.default([]) });
export type BonusPreviewInput = z.infer<typeof bonusPreviewSchema>;
/** One person in a bonus preview: why and how much (amount null when the viewer may not see amounts). */
export type BonusPreviewRowDto = { employeeId: string; name: string; branchCode: string; basis: string; amount: string | null };
export type BonusPreviewDto = { rule: BonusRuleDto; rows: BonusPreviewRowDto[]; total: string | null; skipped: { name: string; reason: string }[] };
export const bonusToMonthlySchema = bonusPreviewSchema.extend({ runId: z.uuid() });
export type BonusToMonthlyInput = z.infer<typeof bonusToMonthlySchema>;

/** A holiday coming up that has no THR cycle yet (T3). */
export type ThrProposalDto = { holidayDate: string; holidayName: string; religions: Religion[]; payDate: string; people: number; missingReligion: number; runId: string | null };
