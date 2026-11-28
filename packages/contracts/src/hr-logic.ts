import type { HrDayStatus, HrRole, LeaveLedgerEntryDto, SensitiveKind } from './hr';

/**
 * Pure HR rules shared by the mock data source (web, ADR-039) and the API later, so both compute
 * the same attendance and leave numbers. No I/O, no clock: callers pass "now".
 */

/** `HH:MM` → minutes after midnight. */
export function hm(t: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) throw new Error(`Jam tidak valid: ${t}`);
  return Number(m[1]) * 60 + Number(m[2]);
}
/** Minutes after midnight → `HH.MM` (Indonesian display; may exceed 24h for next-day times). */
export function fmtHm(min: number): string {
  const d = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(d / 60)).padStart(2, '0')}.${String(d % 60).padStart(2, '0')}`;
}

export type ShiftWindow = { start: string; end: string; breakMinutes: number };
/** Shift as minutes relative to the schedule date; a shift ending at/before it starts crosses midnight. */
export function shiftWindow(s: ShiftWindow): { start: number; end: number } {
  const start = hm(s.start);
  let end = hm(s.end);
  if (end <= start) end += 1440;
  return { start, end };
}

export type DayInput = {
  shift: ShiftWindow | null;
  /** Taps as minutes relative to the schedule date's midnight (next-day taps > 1440). */
  events: { kind: 'IN' | 'OUT'; minute: number }[];
  leave: 'CUTI' | 'SAKIT' | 'IZIN' | null;
  holiday: boolean;
  /** Minutes relative to the same midnight; omit for a day that is fully over. */
  now?: number;
  /** Late only counts after this many minutes (rule "toleransi"). */
  graceMinutes?: number;
};
export type DayResult = { status: HrDayStatus; inMinute: number | null; outMinute: number | null; lateMinutes: number; earlyMinutes: number; workedMinutes: number; overtimeMinutes: number };

/**
 * Daily status from schedule × taps × leave × holiday (ADR-038). Taps before the shift window opens
 * (more than 4 h early) or long after it closes are ignored for the window but still counted as work
 * on a day without a shift (overtime on a day off).
 */
export function computeAttendanceDay(d: DayInput): DayResult {
  const grace = d.graceMinutes ?? 0;
  const empty = { inMinute: null, outMinute: null, lateMinutes: 0, earlyMinutes: 0, workedMinutes: 0, overtimeMinutes: 0 };
  if (d.leave) return { status: d.leave, ...empty };

  const ins = d.events.filter((e) => e.kind === 'IN').map((e) => e.minute);
  const outs = d.events.filter((e) => e.kind === 'OUT').map((e) => e.minute);
  const firstIn = ins.length ? Math.min(...ins) : null;
  const lastOut = firstIn === null ? null : outs.filter((o) => o > firstIn).reduce<number | null>((a, b) => (a === null || b > a ? b : a), null);

  if (!d.shift || d.holiday) {
    const worked = firstIn !== null && lastOut !== null ? lastOut - firstIn : 0;
    return { status: 'LIBUR', ...empty, inMinute: firstIn, outMinute: lastOut, workedMinutes: worked, overtimeMinutes: worked };
  }

  const w = shiftWindow(d.shift);
  const over = d.now === undefined || d.now >= w.end;
  if (firstIn === null) {
    if (d.now !== undefined && d.now < w.start) return { status: 'BELUM_MULAI', ...empty };
    return { status: over ? 'ALPA' : 'BELUM_ABSEN', ...empty };
  }

  const lateRaw = Math.max(0, firstIn - w.start);
  const late = lateRaw > grace ? lateRaw : 0;
  if (lastOut === null) {
    const status: HrDayStatus = over ? 'LUPA_PULANG' : 'BERLANGSUNG';
    return { status, ...empty, inMinute: firstIn, lateMinutes: late };
  }
  const early = Math.max(0, w.end - lastOut);
  const span = lastOut - Math.max(firstIn, w.start);
  const breakTaken = span > 5 * 60 ? d.shift.breakMinutes : 0;
  const worked = Math.max(0, span - breakTaken);
  const overtime = Math.max(0, lastOut - w.end);
  const status: HrDayStatus = late > 0 ? 'TERLAMBAT' : early > 0 ? 'PULANG_CEPAT' : 'HADIR';
  return { status, inMinute: firstIn, outMinute: lastOut, lateMinutes: late, earlyMinutes: early, workedMinutes: worked, overtimeMinutes: overtime };
}

// ── Leave balance (HR-R06: only through the ledger) ─────────────────────────────────────────
/** Balance on a date: every posted entry up to that date; pending requests are reported apart. */
export function leaveBalance(entries: Pick<LeaveLedgerEntryDto, 'date' | 'amount' | 'kind'>[], asOf: string): { balance: number; pending: number; afterPending: number } {
  let balance = 0;
  let pending = 0;
  for (const e of entries) {
    if (e.kind === 'PENDING') pending += e.amount;
    else if (e.date <= asOf) balance += e.amount;
  }
  const r = (n: number) => Math.round(n * 2) / 2;
  return { balance: r(balance), pending: r(pending), afterPending: r(balance + pending) };
}

const addMonths = (iso: string, months: number): string => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

/**
 * Annual entitlement for a calendar year. Eligible after `eligibleAfterMonths` of service; in the
 * year eligibility starts, prorata gives quota × (whole months left after the eligibility month) / 12.
 */
export function annualEntitlement(o: { joinDate: string; year: number; quotaDays: number; eligibleAfterMonths: number; prorata: boolean }): { eligibleFrom: string; days: number } {
  const eligibleFrom = addMonths(o.joinDate, o.eligibleAfterMonths);
  const ey = Number(eligibleFrom.slice(0, 4));
  if (o.year < ey) return { eligibleFrom, days: 0 };
  if (o.year > ey || !o.prorata) return { eligibleFrom, days: o.quotaDays };
  const monthsLeft = 12 - Number(eligibleFrom.slice(5, 7));
  return { eligibleFrom, days: Math.floor((o.quotaDays * monthsLeft) / 12) };
}

/** Year-end: how much of the remaining balance is carried (capped) and how much lapses now. */
export function carryOver(remaining: number, carryMax: number): { carried: number; lapsed: number } {
  const carried = Math.max(0, Math.min(remaining, carryMax));
  return { carried, lapsed: Math.max(0, remaining - carried) };
}

/** Working days a leave from → to takes, given which dates are work days for this person. */
export function leaveDays(from: string, to: string, isWorkday: (date: string) => boolean, halfDay = false): { calendarDays: number; workDays: number } {
  let calendarDays = 0;
  let workDays = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    calendarDays++;
    if (isWorkday(d)) workDays++;
  }
  return { calendarDays, workDays: halfDay && workDays === 1 ? 0.5 : workDays };
}

export function addDays(iso: string, n: number): string {
  const t = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
/** 0 = Senin … 6 = Minggu. */
export function weekday(iso: string): number {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))).getUTCDay();
  return (d + 6) % 7;
}

// ── Location (HR-R04: radius checked from the tap's position) ───────────────────────────────
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

// ── Masking & who sees what (HR-R01) ────────────────────────────────────────────────────────
export function maskNik(nik: string): string {
  const d = nik.replace(/\D/g, '');
  return d.length < 8 ? '••••' : `${d.slice(0, 4)} •••• •••• ${d.slice(-4)}`;
}
export function maskTail(value: string, keep = 4): string {
  const d = value.replace(/\s/g, '');
  return d.length <= keep ? '••••' : `•••• ${d.slice(-keep)}`;
}
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return d.length < 8 ? '••••' : `${d.slice(0, 4)} •••• ${d.slice(-4)}`;
}

export type SensitiveAccess = 'OPEN' | 'REASON' | 'MASKED';
const ACCESS: Record<HrRole, Partial<Record<SensitiveKind, SensitiveAccess>>> = {
  MANAJER_HRD: { NIK: 'OPEN', REKENING: 'OPEN', GAJI: 'OPEN', KESEHATAN: 'OPEN', KOLOM: 'OPEN', EKSPOR: 'REASON' },
  STAF_HRD: { NIK: 'REASON', KESEHATAN: 'REASON', KOLOM: 'REASON' },
  KEUANGAN: { REKENING: 'REASON', GAJI: 'REASON' },
  ADMIN: { NIK: 'REASON', REKENING: 'REASON', EKSPOR: 'REASON' },
  ATASAN: {},
  KARYAWAN: {},
};
/** How a role sees a kind of sensitive data about someone else (the employee always sees their own). */
/**
 * The HR role a person acts as for sensitive data (ADR-040), from their role codes. The strongest
 * wins: Manajer HRD > Staf HRD > finance > Admin > Atasan > Karyawan.
 */
export function hrRoleFromCodes(codes: readonly string[]): HrRole {
  const has = (c: string) => codes.includes(c);
  if (has('MANAJER_HRD')) return 'MANAJER_HRD';
  if (has('STAF_HRD')) return 'STAF_HRD';
  if (codes.some((c) => c === 'FINANCE_MANAGER' || c === 'FINANCE_STAFF' || c === 'ACCOUNTANT')) return 'KEUANGAN';
  if (has('ADMIN')) return 'ADMIN';
  if (has('ATASAN')) return 'ATASAN';
  return 'KARYAWAN';
}

export function sensitiveAccess(role: HrRole, kind: SensitiveKind): SensitiveAccess {
  return ACCESS[role][kind] ?? 'MASKED';
}

// ── Approval flow (ADR-039: Absensi submits → supervisor → HR when the rule asks) ───────────
export type ApprovalRule = { hrStepForLeaveOverDays: number; hrStepForOvertime: boolean; hrStepForData: boolean };
export const DEFAULT_APPROVAL_RULE: ApprovalRule = { hrStepForLeaveOverDays: 3, hrStepForOvertime: false, hrStepForData: true };
/** The steps a new request goes through, in order. */
export function approvalSteps(kind: 'CUTI' | 'LEMBUR' | 'TUKAR' | 'KOREKSI' | 'DATA' | 'PINJAMAN' | 'TUNDA', o: { days?: number; rule?: ApprovalRule }): ('REKAN' | 'ATASAN' | 'HR')[] {
  const rule = o.rule ?? DEFAULT_APPROVAL_RULE;
  // Kasbon/loans and deferrals: the supervisor, then HR; Finance follows in the Approval inbox.
  if (kind === 'PINJAMAN' || kind === 'TUNDA') return ['ATASAN', 'HR'];
  if (kind === 'DATA') return rule.hrStepForData ? ['HR'] : [];
  if (kind === 'TUKAR') return ['REKAN', 'ATASAN'];
  if (kind === 'LEMBUR') return rule.hrStepForOvertime ? ['ATASAN', 'HR'] : ['ATASAN'];
  if (kind === 'CUTI') return (o.days ?? 0) > rule.hrStepForLeaveOverDays ? ['ATASAN', 'HR'] : ['ATASAN'];
  return ['ATASAN'];
}
