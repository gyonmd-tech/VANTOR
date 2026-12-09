import { z } from 'zod';

/**
 * M10 HRD & Absensi (ADR-038, ADR-039). Shapes shared by the web (mock data source first) and the
 * API later. Dates are ISO `YYYY-MM-DD`; times of day are `HH:MM`; instants are ISO strings.
 */

// ── People & organisation ────────────────────────────────────────────────────────────────────
export const EMPLOYMENT_TYPES = { PKWTT: 'Tetap', PKWT: 'Kontrak', HARIAN: 'Harian / lepas', MAGANG: 'Magang' } as const;
export type EmploymentType = keyof typeof EMPLOYMENT_TYPES;
export const ATTENDANCE_METHODS = { HP: 'HP', MESIN: 'Mesin' } as const;
export type AttendanceMethod = keyof typeof ATTENDANCE_METHODS;
/** Religion — only for THR per holiday (M11 v0.12.3, T1). */
export const RELIGIONS = ['ISLAM', 'KRISTEN', 'KATOLIK', 'HINDU', 'BUDDHA', 'KONGHUCU'] as const;
export type Religion = (typeof RELIGIONS)[number];
export const RELIGION_LABEL: Record<Religion, string> = { ISLAM: 'Islam', KRISTEN: 'Kristen', KATOLIK: 'Katolik', HINDU: 'Hindu', BUDDHA: 'Buddha', KONGHUCU: 'Konghucu' };
export const PTKP_CODES = ['TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3'] as const;
export type PtkpCode = (typeof PTKP_CODES)[number];

export type HrBranchDto = { id: string; code: string; name: string; lat: number; lng: number; radiusM: number; methods: AttendanceMethod[] };
export type DepartmentDto = { id: string; name: string; parentId: string | null; color: string; headEmployeeId: string | null };
export type PositionDto = { id: string; name: string; level: string; departmentId: string; seats: number };

/** Sensitive fields (HR-R01) — present in full only for allowed viewers; otherwise masked strings. */
export type EmployeeSensitive = { nik: string; npwp: string | null; bankName: string; bankAccount: string; address: string; ptkp: PtkpCode };

export type HrEmployeeDto = {
  id: string;
  code: string;
  name: string;
  gender: 'L' | 'P';
  birthDate: string;
  phone: string;
  email: string | null;
  branchId: string;
  departmentId: string;
  positionId: string;
  /** Direct supervisor (ADR-038: supervisors come from role + scope; this is the primary one). */
  supervisorId: string | null;
  employmentType: EmploymentType;
  /** Optional; used only for THR per holiday. */
  religion?: Religion | null;
  joinDate: string;
  /** PKWT: contract number in sequence, start and end. */
  contract: { no: number; start: string; end: string } | null;
  /** PKWTT probation end (max 3 months). */
  probationEnd: string | null;
  active: boolean;
  userId: string | null;
  methods: AttendanceMethod[];
  machinePin: string | null;
  workPatternId: string;
  sensitive: EmployeeSensitive;
  custom: Record<string, string | number | boolean | null>;
};

export const employeeDraftSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 huruf').max(120),
  gender: z.enum(['L', 'P']),
  birthDate: z.iso.date(),
  phone: z.string().trim().regex(/^[0-9+\-\s]{8,20}$/, 'Nomor HP tidak valid'),
  email: z.union([z.email('Email tidak valid'), z.literal('')]).optional(),
  nik: z.string().regex(/^\d{16}$/, 'NIK KTP harus 16 angka'),
  branchId: z.string().min(1, 'Pilih cabang'),
  departmentId: z.string().min(1, 'Pilih departemen'),
  positionId: z.string().min(1, 'Pilih jabatan'),
  supervisorId: z.string().nullable(),
  joinDate: z.iso.date(),
  employmentType: z.enum(['PKWTT', 'PKWT', 'HARIAN', 'MAGANG']),
  contractEnd: z.iso.date().nullable().optional(),
  methods: z.array(z.enum(['HP', 'MESIN'])).min(1, 'Pilih minimal satu cara absen'),
  machinePin: z.string().regex(/^\d{1,8}$/).nullable().optional(),
  religion: z.enum(RELIGIONS).nullable().optional(),
});
export type EmployeeDraftInput = z.input<typeof employeeDraftSchema>;

// ── B3: employees & organisation over the API ─────────────────────────────────────────────────
const customValue = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
/** The new-employee form: the draft plus the sensitive & custom data it collects (all optional). */
export const employeeCreateSchema = employeeDraftSchema.extend({
  address: z.string().trim().max(300).default(''),
  npwp: z.union([z.string().trim().regex(/^[0-9.\-]{15,20}$/, 'NPWP 15–16 angka'), z.literal('')]).default(''),
  ptkp: z.enum(PTKP_CODES).default('TK/0'),
  bankName: z.string().trim().max(60).default(''),
  bankAccount: z.union([z.string().trim().regex(/^\d{6,30}$/, 'Nomor rekening 6–30 angka'), z.literal('')]).default(''),
  custom: z.record(z.string().max(48), customValue).default({}),
});
export type EmployeeCreateInput = z.input<typeof employeeCreateSchema>;
export const employeeUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().regex(/^[0-9+\-\s]{8,20}$/, 'Nomor HP tidak valid').optional(),
  email: z.union([z.email('Email tidak valid'), z.literal('')]).optional(),
  branchId: z.uuid().optional(),
  departmentId: z.uuid().optional(),
  positionId: z.uuid().optional(),
  supervisorId: z.uuid().nullable().optional(),
  employmentType: z.enum(['PKWTT', 'PKWT', 'HARIAN', 'MAGANG']).optional(),
  contractEnd: z.iso.date().nullable().optional(),
  probationEnd: z.iso.date().nullable().optional(),
  methods: z.array(z.enum(['HP', 'MESIN'])).min(1).optional(),
  machinePin: z.string().regex(/^\d{1,8}$/).nullable().optional(),
  active: z.boolean().optional(),
  leftOn: z.iso.date().nullable().optional(),
  religion: z.enum(RELIGIONS).nullable().optional(),
  custom: z.record(z.string().max(48), customValue).optional(),
});
export type EmployeeUpdateInput = z.input<typeof employeeUpdateSchema>;
export const departmentInputSchema = z.object({
  code: z.string().trim().min(1).max(24).regex(/^[A-Za-z0-9-]+$/, 'Huruf, angka, dan tanda minus'),
  name: z.string().trim().min(2, 'Nama minimal 2 huruf').max(120),
  parentId: z.uuid().nullable().default(null),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#A16207'),
  headEmployeeId: z.uuid().nullable().default(null),
});
export type DepartmentInput = z.input<typeof departmentInputSchema>;
export const departmentUpdateSchema = departmentInputSchema.partial();
export const positionInputSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 huruf').max(120),
  level: z.string().trim().min(1).max(24),
  departmentId: z.uuid(),
  seats: z.number().int().min(0).max(999).default(1),
});
export type PositionInput = z.input<typeof positionInputSchema>;
export const positionUpdateSchema = positionInputSchema.partial();
export const customFieldInputSchema = z
  .object({
    label: z.string().trim().min(2, 'Nama kolom minimal 2 huruf').max(80),
    description: z.string().trim().max(200).default(''),
    type: z.enum(['TEXT', 'NUMBER', 'DATE', 'CHOICE', 'DOC', 'BOOL']),
    options: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    section: z.enum(['DIRI', 'PEKERJAAN']).default('DIRI'),
    required: z.boolean().default(false),
    sensitive: z.boolean().default(false),
    selfService: z.boolean().default(false),
    positionIds: z.array(z.uuid()).max(100).default([]),
    remindDays: z.number().int().min(1).max(365).nullable().default(null),
  })
  .refine((v) => v.type !== 'CHOICE' || v.options.length >= 2, { message: 'Pilihan butuh minimal 2 isian', path: ['options'] });
export type CustomFieldInput = z.input<typeof customFieldInputSchema>;
/** "Buatkan akun": a new username (temporary password returned once) or link an existing user. */
export const createAccountSchema = z.union([z.object({ username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,63}$/, 'Huruf kecil, angka, titik, garis bawah (3–64 karakter)') }), z.object({ userId: z.uuid() })]);
export type CreateAccountInput = z.input<typeof createAccountSchema>;
export type AccountCreatedDto = { userId: string; username: string; temporaryPassword: string | null };
/** A list row: the employee (sensitive fields masked) plus derived facts. */
export type HrEmployeeRowDto = HrEmployeeDto & {
  positionName: string;
  level: string;
  departmentName: string;
  branchCode: string;
  supervisorName: string | null;
  tenureMonths: number;
  /** Share of scheduled days attended this month (0–100); null until attendance runs on the API (B5). */
  attendancePct: number | null;
  /** Annual leave left; null until the leave ledger runs on the API (B6). */
  annualLeft: number | null;
  hasAccount: boolean;
};
export type NikMatchDto = { id: string; name: string; positionName: string; branchCode: string; active: boolean; leftOn: string | null };
/** Organisation lookups served by the API (shifts, leave types and holidays follow in B4/B6). */
export type HrOrgLookupsDto = { today: string; branches: HrBranchDto[]; departments: DepartmentDto[]; positions: PositionDto[]; customFields: CustomFieldDto[]; shifts: ShiftDto[]; holidays: HolidayDto[]; leaveTypes?: LeaveTypeDto[] };


// ── Custom fields (H2) ───────────────────────────────────────────────────────────────────────
export const CUSTOM_FIELD_TYPES = { TEXT: 'Teks', NUMBER: 'Angka', DATE: 'Tanggal', CHOICE: 'Pilihan', DOC: 'Dokumen', BOOL: 'Ya / Tidak' } as const;
export type CustomFieldType = keyof typeof CUSTOM_FIELD_TYPES;
export type CustomFieldDto = {
  id: string;
  key: string;
  label: string;
  description: string;
  type: CustomFieldType;
  options: string[];
  section: 'DIRI' | 'PEKERJAAN';
  required: boolean;
  sensitive: boolean;
  selfService: boolean;
  /** Empty = everyone; otherwise only these positions. */
  positionIds: string[];
  /** DOC/DATE: remind this many days before the stored date. */
  remindDays: number | null;
  archived: boolean;
};

// ── Shifts, schedules, holidays (H4) ─────────────────────────────────────────────────────────
export type ShiftDto = { id: string; code: string; name: string; start: string; end: string; breakStart: string | null; breakMinutes: number; color: string; overtime?: boolean; archived?: boolean };
export type ScheduleEntryDto = { employeeId: string; date: string; shiftId: string | null };
export type HolidayDto = { date: string; name: string; kind: 'NASIONAL' | 'CUTI_BERSAMA' | 'PERUSAHAAN' };
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Jamnya belum benar — tulis seperti 08.30.');
export const shiftInputSchema = z.object({
  code: z.string().trim().min(1).max(8).regex(/^[A-Za-z0-9]+$/, 'Kode: huruf/angka'),
  name: z.string().trim().min(2, 'Isi nama shift').max(40),
  start: hhmm,
  end: hhmm,
  breakStart: hhmm.nullable().default(null),
  breakMinutes: z.number().int().min(0).max(240).default(60),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#5B6270'),
  overtime: z.boolean().default(false),
});
export const shiftUpdateSchema = shiftInputSchema.partial().extend({ archived: z.boolean().optional() });
export type ShiftInput = z.input<typeof shiftInputSchema>;
export type ShiftUpdateInput = z.input<typeof shiftUpdateSchema>;
export const holidayInputSchema = z.object({ date: z.iso.date(), name: z.string().trim().min(2, 'Isi nama libur').max(80), kind: z.enum(['NASIONAL', 'CUTI_BERSAMA', 'PERUSAHAAN']) });
export type HolidayInput = z.input<typeof holidayInputSchema>;
/** One cell of the schedule editor (HR draft; employees see it only after "Terbitkan"). */
export const scheduleSetSchema = z.object({ employeeId: z.uuid(), date: z.iso.date(), shiftId: z.uuid().nullable() });
export type ScheduleSetInput = z.input<typeof scheduleSetSchema>;
const isMonday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1;
export const copyWeekSchema = z
  .object({ fromMonday: z.iso.date(), toMonday: z.iso.date(), employeeIds: z.array(z.uuid()).min(1).max(500) })
  .refine((v) => isMonday(v.fromMonday) && isMonday(v.toMonday), { message: 'Minggu dimulai hari Senin', path: ['fromMonday'] })
  .refine((v) => v.fromMonday !== v.toMonday, { message: 'Pilih minggu lain', path: ['toMonday'] });
export type CopyWeekInput = z.input<typeof copyWeekSchema>;
/** Unpublished edits (from = what employees see now, to = the draft) and the last publish time. */
export type ScheduleDraftDto = { changes: { employeeId: string; date: string; from: string | null; to: string | null }[]; publishedAt: string | null };

// ── Attendance (H5) ──────────────────────────────────────────────────────────────────────────
export type AttendanceSource = 'HP' | 'MESIN' | 'KOREKSI';
export type AttendanceEventDto = {
  id: string;
  employeeId: string;
  at: string;
  kind: 'IN' | 'OUT';
  source: AttendanceSource;
  deviceId: string | null;
  distanceM: number | null;
  faceScore: number | null;
  /** Saved on the phone without signal, sent later; `at` is still the moment of the tap. */
  queued: boolean;
  outsideReason: string | null;
};

export const HR_DAY_STATUSES = {
  HADIR: 'Hadir',
  TERLAMBAT: 'Terlambat',
  PULANG_CEPAT: 'Pulang cepat',
  BERLANGSUNG: 'Sedang bekerja',
  LUPA_PULANG: 'Lupa absen pulang',
  BELUM_ABSEN: 'Belum absen',
  BELUM_MULAI: 'Belum mulai',
  ALPA: 'Alpa',
  CUTI: 'Cuti',
  SAKIT: 'Sakit',
  IZIN: 'Izin',
  LIBUR: 'Libur',
} as const;
export type HrDayStatus = keyof typeof HR_DAY_STATUSES;
export type AttendanceDayDto = {
  employeeId: string;
  date: string;
  shiftId: string | null;
  status: HrDayStatus;
  inAt: string | null;
  outAt: string | null;
  lateMinutes: number;
  earlyMinutes: number;
  workedMinutes: number;
  overtimeMinutes: number;
};

export type DeviceDto = {
  id: string;
  code: string;
  model: string;
  branchId: string;
  method: 'API' | 'FILE';
  status: 'ONLINE' | 'OFFLINE' | 'FILE';
  lastSeenAt: string | null;
  tokenHint: string | null;
};
export type MachinePinDto = { pin: string; deviceId: string; employeeId: string | null; nameOnDevice: string; records: number; suggestionId: string | null; suggestionWhy: string | null };

// ── Leave (H6) ───────────────────────────────────────────────────────────────────────────────
export type LeaveTypeDto = {
  id: string;
  code: string;
  name: string;
  color: string;
  /** Days per year (null = per evidence, e.g. sick leave). */
  quotaDays: number | null;
  quotaLabel: string;
  deductsAnnual: boolean;
  proof: string;
  appliesTo: 'SEMUA' | 'L' | 'P';
  eligibleAfterMonths: number;
  prorata: boolean;
  carryMax: number;
  /** `MM-DD` the carried days expire in the next year. */
  carryExpires: string | null;
  allowNegative: boolean;
  allowHalfDay: boolean;
  noticeDays: number;
  maxConsecutive: number | null;
  active: boolean;
  note: string;
};
export const LEDGER_KINDS = { GRANT: 'Jatah', CARRY: 'Sisa dibawa', USE: 'Dipakai', EXPIRE: 'Hangus', ADJUST: 'Penyesuaian', PENDING: 'Menunggu' } as const;
export type LedgerKind = keyof typeof LEDGER_KINDS;
export type LeaveLedgerEntryDto = { id: string; employeeId: string; leaveTypeId: string; date: string; amount: number; kind: LedgerKind; note: string; by: string; requestId: string | null };

// ── Requests & approvals (H6–H9) ─────────────────────────────────────────────────────────────
export const REQUEST_KINDS = { CUTI: 'Cuti & izin', LEMBUR: 'Lembur', TUKAR: 'Tukar shift', KOREKSI: 'Koreksi absen', DATA: 'Ubah data diri', PINJAMAN: 'Kasbon & pinjaman', TUNDA: 'Tunda cicilan' } as const;
export type HrRequestKind = keyof typeof REQUEST_KINDS;
export type ApprovalStepRole = 'REKAN' | 'ATASAN' | 'HR';
export type ApprovalStep = { role: ApprovalStepRole; approverId: string | null; decision: 'SETUJU' | 'TOLAK' | null; at: string | null; note: string | null };
export type HrRequestStatus = 'MENUNGGU' | 'DISETUJUI' | 'DITOLAK' | 'DIBATALKAN';

export type HrRequestDto = {
  id: string;
  kind: HrRequestKind;
  employeeId: string;
  createdAt: string;
  status: HrRequestStatus;
  steps: ApprovalStep[];
  reason: string | null;
  leave?: { leaveTypeId: string; from: string; to: string; days: number; halfDay: boolean; attachment: string | null };
  overtime?: { date: string; start: string; end: string; minutes: number };
  swap?: { date: string; withEmployeeId: string; myShiftId: string | null; theirShiftId: string | null };
  correction?: { date: string; kind: 'IN' | 'OUT'; time: string; why: string };
  data?: { field: string; from: string; to: string };
  /** M11 v0.12.2: a kasbon/loan request (decided by the supervisor and HR, then Finance in Approval). */
  loan?: { loanId: string; kind: 'KASBON' | 'PINJAMAN'; amount: string; tenor: number };
  /** M11 v0.12.2: postpone a loan's instalments. */
  deferral?: { loanId: string; months: number; fromMonth: string };
  /** Filled by the API for lists (who asked, their job). */
  employeeName?: string;
  employeeJob?: string;
};

export const leaveRequestSchema = z
  .object({
    leaveTypeId: z.string().min(1, 'Pilih jenis'),
    from: z.iso.date(),
    to: z.iso.date(),
    halfDay: z.boolean().default(false),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.to >= v.from, { message: 'Tanggal selesai sebelum tanggal mulai', path: ['to'] });
export const overtimeRequestSchema = z
  .object({ date: z.iso.date(), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/), reason: z.string().trim().min(3, 'Tulis untuk apa').max(300) })
  .refine((v) => v.end !== v.start, { message: 'Jam selesai sama dengan jam mulai', path: ['end'] });
export const swapRequestSchema = z.object({ date: z.iso.date(), withEmployeeId: z.string().min(1, 'Pilih rekan'), reason: z.string().trim().max(300).optional() });
export const correctionRequestSchema = z.object({ date: z.iso.date(), kind: z.enum(['IN', 'OUT']), time: z.string().regex(/^\d{2}:\d{2}$/), why: z.string().min(1) });
export const decisionSchema = z.object({ decision: z.enum(['SETUJU', 'TOLAK']), note: z.string().trim().max(300).optional() }).refine((v) => v.decision === 'SETUJU' || !!v.note, { message: 'Tulis alasan menolak', path: ['note'] });
export type LeaveRequestInput = z.input<typeof leaveRequestSchema>;
export type OvertimeRequestInput = z.input<typeof overtimeRequestSchema>;
export type SwapRequestInput = z.input<typeof swapRequestSchema>;
export type CorrectionRequestInput = z.input<typeof correctionRequestSchema>;
export type DecisionInput = z.input<typeof decisionSchema>;

// ── Sensitive data access (HR-R01) ───────────────────────────────────────────────────────────
export const SENSITIVE_KINDS = { NIK: 'NIK', REKENING: 'Rekening', GAJI: 'Gaji', KESEHATAN: 'Kesehatan', KOLOM: 'Kolom sensitif', EKSPOR: 'Ekspor' } as const;
export type SensitiveKind = keyof typeof SENSITIVE_KINDS;
export const HR_ROLES = { MANAJER_HRD: 'Manajer HRD', STAF_HRD: 'Staf HRD', KEUANGAN: 'Staf Keuangan', ATASAN: 'Atasan', ADMIN: 'Administrator', KARYAWAN: 'Karyawan' } as const;
export type HrRole = keyof typeof HR_ROLES;
/** Fields that can be opened in full one at a time (ADR-040), and the access kind each falls under. */
export const SENSITIVE_FIELDS = { NIK: 'NIK', NPWP: 'NIK', ALAMAT: 'NIK', REKENING: 'REKENING' } as const satisfies Record<string, SensitiveKind>;
export type SensitiveField = keyof typeof SENSITIVE_FIELDS;
export const revealSchema = z.object({
  field: z.enum(['NIK', 'NPWP', 'ALAMAT', 'REKENING']),
  reason: z.string().trim().max(300).optional(),
});
export type RevealInput = z.input<typeof revealSchema>;
export type RevealDto = { field: SensitiveField; value: string };
/** Built-in HR roles (created at startup when missing, ADR-040 §5). */
export const HR_ROLE_DEFS = [
  { code: 'MANAJER_HRD', name: 'Manajer HRD', description: 'Mengelola seluruh data HRD, membuka data sensitif, mengatur HRD', permissions: ['hr.employee.view', 'hr.employee.manage', 'hr.sensitive.view', 'hr.schedule.manage', 'hr.attendance.view', 'hr.request.decide', 'hr.settings.manage', 'hr.access_log.view', 'attendance.self.use', 'attendance.team.view', 'assistant.chat.use'] },
  { code: 'STAF_HRD', name: 'Staf HRD', description: 'Mengelola karyawan, jadwal, kehadiran, cuti; data sensitif dengan alasan', permissions: ['hr.employee.view', 'hr.employee.manage', 'hr.sensitive.view', 'hr.schedule.manage', 'hr.attendance.view', 'hr.request.decide', 'attendance.self.use', 'assistant.chat.use'] },
  { code: 'ATASAN', name: 'Atasan', description: 'Melihat tim dalam cakupannya dan menyetujui pengajuan tahap atasan', permissions: ['attendance.self.use', 'attendance.team.view', 'assistant.chat.use'] },
  { code: 'KARYAWAN', name: 'Karyawan', description: 'Absen, jadwal, dan pengajuan sendiri dari ruang kerja Absensi', permissions: ['attendance.self.use', 'assistant.chat.use'] },
] as const;
export type AccessLogDto = { id: string; at: string; actorName: string; actorRole: HrRole; kind: SensitiveKind; subject: string; reason: string | null; from: string; unusual: string | null };
