import { z } from 'zod';
import type { AttendanceDayDto, AttendanceEventDto, AttendanceMethod } from './hr';
import { DEFAULT_APPROVAL_RULE, type ApprovalRule } from './hr-logic';

/**
 * M10 B5 — attendance on the server (H5): HR settings, branch locations, phone taps, attendance
 * machines, HR fixes, monthly recap and closing a period.
 */

// ── HR settings (Pengaturan HRD) ─────────────────────────────────────────────────────────────
export type HrAttendanceRules = { graceMinutes: number; faceMin: number; requirePhoto: boolean; allowOutside: boolean; offlineMaxHours: number; photoRetentionDays: number; earliestMinutes: number };
export type HrOvertimeRules = { maxPerDay: number; maxPerWeek: number; minCounted: number; requireRequest: boolean };
export type HrSettingsDto = { attendance: HrAttendanceRules; overtime: HrOvertimeRules; approval: ApprovalRule };
export const DEFAULT_HR_SETTINGS: HrSettingsDto = {
  attendance: { graceMinutes: 5, faceMin: 80, requirePhoto: true, allowOutside: true, offlineMaxHours: 24, photoRetentionDays: 90, earliestMinutes: 60 },
  overtime: { maxPerDay: 4, maxPerWeek: 18, minCounted: 30, requireRequest: true },
  approval: { ...DEFAULT_APPROVAL_RULE },
};
export const hrSettingsPatchSchema = z
  .object({
    attendance: z
      .object({
        graceMinutes: z.number().int().min(0, 'Toleransi telat 0–60 menit.').max(60, 'Toleransi telat 0–60 menit.'),
        faceMin: z.number().int().min(50, 'Skor wajah minimal 50–99%.').max(99, 'Skor wajah minimal 50–99%.'),
        requirePhoto: z.boolean(),
        allowOutside: z.boolean(),
        offlineMaxHours: z.number().int().min(1).max(72),
        photoRetentionDays: z.number().int().min(7).max(365),
        earliestMinutes: z.number().int().min(0).max(240),
      })
      .partial()
      .optional(),
    overtime: z.object({ maxPerDay: z.number().int().min(1).max(12), maxPerWeek: z.number().int().min(1).max(60), minCounted: z.number().int().min(0).max(120), requireRequest: z.boolean() }).partial().optional(),
    approval: z.object({ hrStepForLeaveOverDays: z.number().int().min(0).max(30), hrStepForOvertime: z.boolean(), hrStepForData: z.boolean() }).partial().optional(),
  })
  .strict();
export type HrSettingsPatch = z.input<typeof hrSettingsPatchSchema>;

/** Where and how a branch takes attendance. */
export const branchAttendanceSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    radiusM: z.number().int().min(20, 'Radius 20–1000 m.').max(1000, 'Radius 20–1000 m.'),
    methods: z.array(z.enum(['HP', 'MESIN'])).min(1, 'Pilih minimal satu cara absen.'),
  })
  .partial();
export type BranchAttendanceInput = { lat?: number; lng?: number; radiusM?: number; methods?: AttendanceMethod[] };

// ── Phone taps (Absensi) ─────────────────────────────────────────────────────────────────────
export const tapSchema = z.object({
  kind: z.enum(['IN', 'OUT']),
  position: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable(),
  /** 0–1 from the phone's face check; null when the phone could not check. */
  faceScore: z.number().min(0).max(1).nullable(),
  online: z.boolean(),
  outsideReason: z.string().trim().min(3, 'Tulis alasan absen di luar lokasi').max(200).optional(),
  /** Taps saved without signal carry the moment of the tap. */
  at: z.iso.datetime({ offset: true }).optional(),
  /** Which face attempt this is (the phone allows 3, then HR reviews). */
  attempt: z.number().int().min(1).max(3).default(1),
  /** Selfie as a JPEG data URL (kept `photoRetentionDays`, then deleted). */
  photo: z
    .string()
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, 'Foto harus JPEG')
    .max(400_000, 'Foto terlalu besar')
    .optional(),
});
export type TapInput = z.input<typeof tapSchema>;
export type TapResultDto =
  | { ok: true; event: AttendanceEventDto; queued: boolean }
  | { ok: false; problem: 'OUTSIDE'; distanceM: number; branchName: string; radiusM: number }
  | { ok: false; problem: 'FACE'; attempt: number; maxAttempts: number };

// ── HR views ─────────────────────────────────────────────────────────────────────────────────
export type AttendancePointDto = { date: string; scheduled: number; onTime: number; late: number; absent: number; leave: number };
export type MonthRowDto = {
  employeeId: string;
  name: string;
  job: string;
  branchId: string;
  branchCode: string;
  days: AttendanceDayDto[];
  totals: { present: number; lateCount: number; lateMinutes: number; absent: number; leave: number; overtimeMinutes: number; forgot: number };
};
export type PeriodStateDto = {
  month: string;
  closed: boolean;
  closedAt: string | null;
  leads: { id: string; name: string; team: string; checked: boolean }[];
  /** `employeeId|date` of absences HR confirmed (kept as alpa, deducted in payroll later). */
  confirmedAbsent: string[];
};
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Bulan YYYY-MM');
/** HR fills a missing tap; kept as a correction (source KOREKSI), never as a device tap. */
export const fixDaySchema = z.object({
  employeeId: z.uuid(),
  date: z.iso.date(),
  kind: z.enum(['IN', 'OUT']),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Jamnya belum benar — tulis seperti 08.30.'),
  reason: z.string().trim().min(3, 'Tulis alasan koreksi').max(200),
});
export type FixDayInput = z.input<typeof fixDaySchema>;
export const leadCheckSchema = z.object({ leadId: z.uuid(), checked: z.boolean() });
export const confirmAbsentSchema = z.object({ keys: z.array(z.string().regex(/^[0-9a-f-]{36}\|\d{4}-\d{2}-\d{2}$/)).min(1).max(2000) });

// ── Attendance machines ──────────────────────────────────────────────────────────────────────
export const deviceInputSchema = z.object({
  code: z.string().trim().min(2).max(24),
  model: z.string().trim().min(2).max(60),
  branchId: z.uuid(),
  method: z.enum(['API', 'FILE']),
});
export type DeviceInput = z.input<typeof deviceInputSchema>;
/** The token is shown once, when created or rotated (only a hash is stored). */
export type DeviceTokenDto = { deviceId: string; token: string };
export const mapPinSchema = z.object({ deviceId: z.uuid(), pin: z.string().trim().min(1).max(16), employeeId: z.uuid().nullable() });
export type MapPinInput = z.input<typeof mapPinSchema>;
const punch = z.object({
  pin: z.string().trim().min(1).max(16),
  /** ISO with offset, or `YYYY-MM-DD HH:MM[:SS]` in WIB (what machines print). */
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/),
  kind: z.enum(['IN', 'OUT']).nullable().default(null),
  name: z.string().trim().max(60).optional(),
});
/** Receiving API (`x-device-token`): what a machine pushes. Duplicates are ignored. */
export const machinePushSchema = z.object({ records: z.array(punch).min(1).max(5000) });
export type MachinePushInput = z.input<typeof machinePushSchema>;
/** File import: CSV `pin,waktu[,status][,nama]` or ZKTeco `attlog.dat` (tab-separated). */
/** Max ±1,9 MB so it fits the API's 2 MB request limit (~45.000 taps — a month for 100+ people). */
export const machineImportSchema = z.object({ deviceId: z.uuid(), format: z.enum(['CSV', 'ZK_ATTLOG']), content: z.string().min(1).max(1_900_000, 'File terlalu besar (maks ±1,9 MB) — impor per bulan.') });
export type MachineImportInput = z.input<typeof machineImportSchema>;
export type MachineIngestDto = { received: number; added: number; duplicates: number; unmapped: number; rejected: { line: number; reason: string }[] };
