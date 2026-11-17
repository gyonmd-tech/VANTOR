import type { ApprovalRule } from '@vantor/contracts';
import type {
  AccessLogDto,
  AttendanceDayDto,
  AttendanceEventDto,
  CorrectionRequestInput,
  EmployeeDraftInput,
  CustomFieldDto,
  DecisionInput,
  DepartmentDto,
  DeviceDto,
  HrEmployeeDto,
  HolidayDto,
  HrBranchDto,
  HrRole,
  LeaveLedgerEntryDto,
  LeaveRequestInput,
  LeaveTypeDto,
  MachinePinDto,
  OvertimeRequestInput,
  PositionDto,
  HrRequestDto,
  ScheduleEntryDto,
  ShiftDto,
  SwapRequestInput,
} from '@vantor/contracts';

/**
 * Data layer for the two M10 modules (ADR-039). Pages only talk to these interfaces; the first
 * implementation serves sample data (`mock`), the API one replaces it later with the same shapes.
 */

export type HrLookups = {
  today: string;
  branches: HrBranchDto[];
  departments: DepartmentDto[];
  positions: PositionDto[];
  shifts: ShiftDto[];
  leaveTypes: LeaveTypeDto[];
  holidays: HolidayDto[];
  customFields: CustomFieldDto[];
};

/** A list row: the employee (sensitive fields already masked for the viewer) plus derived facts. */
export type EmployeeRow = HrEmployeeDto & {
  positionName: string;
  level: string;
  departmentName: string;
  branchCode: string;
  supervisorName: string | null;
  tenureMonths: number;
  /** Share of scheduled days attended this month (0–100), null when nothing was scheduled yet. */
  attendancePct: number | null;
  annualLeft: number | null;
  hasAccount: boolean;
};

export type LeaveBalanceView = { entries: LeaveLedgerEntryDto[]; balance: number; pending: number; afterPending: number };

export type HrRequestRow = HrRequestDto & {
  employeeName: string;
  employeeJob: string;
  /** The step waiting now (null when finished). */
  waitingFor: HrRequestDto['steps'][number] | null;
};

export type HrRequestFilter = { status?: HrRequestDto['status']; waitingRole?: 'REKAN' | 'ATASAN' | 'HR'; employeeId?: string; approverId?: string };

export type AttendancePoint = { date: string; scheduled: number; onTime: number; late: number; absent: number; leave: number };
export type AgendaItem = { date: string; kind: 'ULTAH' | 'KONTRAK' | 'PERCOBAAN' | 'LIBUR' | 'PERIODE' | 'DOKUMEN'; title: string; detail: string; employeeId: string | null; urgent: boolean };
export type ScheduleDraft = { changes: { employeeId: string; date: string; from: string | null; to: string | null }[]; publishedAt: string | null };

export type MonthRow = {
  employeeId: string;
  name: string;
  job: string;
  branchId: string;
  branchCode: string;
  days: AttendanceDayDto[];
  totals: { present: number; lateCount: number; lateMinutes: number; absent: number; leave: number; overtimeMinutes: number; forgot: number };
};
export type PeriodState = {
  month: string;
  closed: boolean;
  closedAt: string | null;
  leads: { id: string; name: string; team: string; checked: boolean }[];
  /** `employeeId|date` of absences HR confirmed (kept as alpa, deducted in payroll later). */
  confirmedAbsent: string[];
};

export type HrSettings = {
  attendance: { graceMinutes: number; faceMin: number; requirePhoto: boolean; allowOutside: boolean; offlineMaxHours: number; photoRetentionDays: number; earliestMinutes: number };
  overtime: { maxPerDay: number; maxPerWeek: number; minCounted: number; requireRequest: boolean };
  approval: ApprovalRule;
};
export type HrNotification = { id: string; at: string; title: string; body: string; tone: 'ok' | 'bad' | 'info' | 'warn'; href: string | null };
export type HrSettingsPatch = { attendance?: Partial<HrSettings['attendance']>; overtime?: Partial<HrSettings['overtime']>; approval?: Partial<ApprovalRule> };
export type AccessResolution = { id: string; action: 'WAJAR' | 'CABUT' | 'TANYA'; at: string };

export interface HrdData {
  lookups(): Promise<HrLookups>;
  employees(): Promise<EmployeeRow[]>;
  employee(id: string): Promise<EmployeeRow>;
  /** Saves a new employee (HR-only). Returns the row; NIK duplicates are refused. */
  createEmployee(draft: EmployeeDraftInput & { custom?: Record<string, string | number | boolean | null> }): Promise<EmployeeRow>;
  /** Former employees with this KTP number (re-hire detection on the new-employee form). */
  findByNik(nik: string): Promise<{ id: string; name: string; positionName: string; branchCode: string; active: boolean; leftOn: string | null } | null>;
  /** Preview only: whose eyes the HR pages use (masking differs per role, HR-R01). */
  /** Opens one masked value in full; allowed per role (HR-R01) and always written to the access log. */
  reveal(employeeId: string, kind: 'NIK' | 'REKENING' | 'ALAMAT', reason: string): Promise<string>;
  viewerRole(): Promise<HrRole>;
  setViewerRole(role: HrRole): Promise<HrRole>;
  ledger(employeeId: string, leaveTypeId?: string): Promise<LeaveBalanceView>;
  schedule(from: string, to: string, employeeIds?: string[]): Promise<ScheduleEntryDto[]>;
  /** Unpublished schedule edits (employees see only the published schedule). */
  scheduleDraft(): Promise<ScheduleDraft>;
  setShift(employeeId: string, date: string, shiftId: string | null): Promise<ScheduleDraft>;
  copyWeek(fromMonday: string, toMonday: string, employeeIds: string[]): Promise<ScheduleDraft>;
  publishSchedule(): Promise<ScheduleDraft>;
  attendanceSeries(from: string, to: string): Promise<AttendancePoint[]>;
  /** Monthly recap (`YYYY-MM`): every active employee × every day of the month. */
  monthRecap(month: string): Promise<MonthRow[]>;
  /** HR fills a missing tap (e.g. forgotten clock-out); recorded as a correction, not a device tap. */
  fixDay(employeeId: string, date: string, kind: 'IN' | 'OUT', time: string, reason: string): Promise<void>;
  period(month: string): Promise<PeriodState>;
  setLeadChecked(month: string, leadId: string, checked: boolean): Promise<PeriodState>;
  confirmAbsent(month: string, keys: string[]): Promise<PeriodState>;
  closePeriod(month: string): Promise<PeriodState>;
  agenda(days: number): Promise<AgendaItem[]>;
  days(date: string, employeeIds?: string[]): Promise<AttendanceDayDto[]>;
  daysRange(from: string, to: string, employeeId: string): Promise<AttendanceDayDto[]>;
  events(date: string): Promise<AttendanceEventDto[]>;
  requests(filter?: HrRequestFilter): Promise<HrRequestRow[]>;
  decide(requestId: string, as: 'ATASAN' | 'HR' | 'REKAN', input: DecisionInput): Promise<HrRequestRow>;
  /** HR changes a balance by hand; the reason is required and kept in the ledger (HR-R06). */
  adjustLeave(employeeId: string, leaveTypeId: string, amount: number, note: string): Promise<LeaveBalanceView>;
  /** HR records leave on someone's behalf (e.g. sick leave phoned in); approved immediately. */
  recordLeave(employeeId: string, input: LeaveRequestInput): Promise<HrRequestRow>;
  /** Supervisor reminder for a request waiting at the supervisor step (preview: no message is sent). */
  remind(requestId: string): Promise<void>;
  devices(): Promise<DeviceDto[]>;
  machinePins(): Promise<MachinePinDto[]>;
  mapPin(pin: string, employeeId: string | null): Promise<MachinePinDto>;
  accessLog(): Promise<AccessLogDto[]>;
  accessResolutions(): Promise<AccessResolution[]>;
  resolveAccess(id: string, action: AccessResolution['action']): Promise<AccessResolution[]>;
  settings(): Promise<HrSettings>;
  saveSettings(patch: HrSettingsPatch): Promise<HrSettings>;
  updateLeaveType(id: string, patch: Partial<LeaveTypeDto>): Promise<LeaveTypeDto>;
  updateBranch(id: string, patch: Partial<Pick<HrBranchDto, 'radiusM' | 'methods'>>): Promise<HrBranchDto>;
  addHoliday(h: HolidayDto): Promise<HolidayDto[]>;
  removeHoliday(date: string): Promise<HolidayDto[]>;
  updateShift(id: string, patch: Partial<Pick<ShiftDto, 'name' | 'start' | 'end' | 'breakMinutes'>>): Promise<ShiftDto>;
  createCustomField(f: Omit<CustomFieldDto, 'id' | 'archived' | 'key'>): Promise<CustomFieldDto>;
  archiveCustomField(id: string, archived: boolean): Promise<CustomFieldDto>;
}

export type TapContext = { position: { lat: number; lng: number } | null; faceScore: number | null; online: boolean; outsideReason?: string };
export type TapResult =
  | { ok: true; event: AttendanceEventDto; queued: boolean }
  | { ok: false; problem: 'OUTSIDE'; distanceM: number; branchName: string; radiusM: number }
  | { ok: false; problem: 'FACE'; attempt: number; maxAttempts: number };

export interface AbsensiData {
  me(): Promise<EmployeeRow>;
  mySchedule(from: string, to: string): Promise<ScheduleEntryDto[]>;
  myDays(from: string, to: string): Promise<AttendanceDayDto[]>;
  myToday(): Promise<{ day: AttendanceDayDto; events: AttendanceEventDto[]; shift: ShiftDto | null }>;
  tap(kind: 'IN' | 'OUT', ctx: TapContext): Promise<TapResult>;
  myRequests(): Promise<HrRequestRow[]>;
  submitLeave(input: LeaveRequestInput): Promise<HrRequestRow>;
  submitOvertime(input: OvertimeRequestInput): Promise<HrRequestRow>;
  submitSwap(input: SwapRequestInput): Promise<HrRequestRow>;
  submitCorrection(input: CorrectionRequestInput): Promise<HrRequestRow>;
  /** Supervisor view (Tim saya): people in my scope and what waits for me. */
  team(): Promise<{ members: EmployeeRow[]; today: AttendanceDayDto[]; waiting: HrRequestRow[] }>;
  /** Taps saved on the phone without signal; sends them now (preview: always succeeds). */
  syncQueued(): Promise<number>;
  /** Change of own personal data; applies after HR approves (HR-R03). */
  submitDataChange(field: string, from: string, to: string): Promise<HrRequestRow>;
  /** In-app notifications for me (decisions on my requests, reminders) — newest first. */
  myNotifications(): Promise<HrNotification[]>;
  /** Preview only: act as the colleague in a shift swap (the REKAN step). */
  colleagueDecide(requestId: string, decision: 'SETUJU' | 'TOLAK'): Promise<HrRequestRow>;
  /** Preview only: forget today's taps so the clock-in flow can be tried again. */
  resetToday(): Promise<void>;
}

/** Who the preview acts as (frontend phase only; the API decides this from the session later). */
export type HrPersona = { role: HrRole; employeeName: string };
