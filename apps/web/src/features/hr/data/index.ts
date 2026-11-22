'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CorrectionRequestInput, CustomFieldDto, EmployeeCreateInput, HolidayDto, HrBranchDto, HrRole, LeaveTypeDto, ShiftDto, DecisionInput, LeaveRequestInput, OvertimeRequestInput, SwapRequestInput } from '@vantor/contracts';
import { mockAbsensi, mockHrd } from './mock';
import { apiAbsensi, apiHrd } from './api';
import { HR_DATA_SOURCE } from '../preview';
import type { AbsensiData, AccessResolution, HrdData, HrRequestFilter, HrSettingsPatch, TapContext } from './types';

export * from './types';

/**
 * The data source behind HRD & Absensi pages (ADR-039). `NEXT_PUBLIC_HR_DATA=api` switches the
 * parts the API already serves (B3: organisation, employees, sensitive data, access log); the rest
 * stays on the sample source until its backend task lands.
 */
export const hrd: HrdData = HR_DATA_SOURCE === 'api' ? { ...mockHrd, ...apiHrd } : mockHrd;
export const absensi: AbsensiData = HR_DATA_SOURCE === 'api' ? { ...mockAbsensi, ...apiAbsensi } : mockAbsensi;

const K = {
  all: ['hr'] as const,
  lookups: ['hr', 'lookups'] as const,
  employees: ['hr', 'employees'] as const,
  employee: (id: string) => ['hr', 'employee', id] as const,
  ledger: (id: string, t?: string) => ['hr', 'ledger', id, t ?? 'lt-tahunan'] as const,
  schedule: (from: string, to: string) => ['hr', 'schedule', from, to] as const,
  days: (date: string) => ['hr', 'days', date] as const,
  daysRange: (from: string, to: string, id: string) => ['hr', 'days-range', from, to, id] as const,
  events: (date: string) => ['hr', 'events', date] as const,
  requests: (f: HrRequestFilter) => ['hr', 'requests', f] as const,
  devices: ['hr', 'devices'] as const,
  pins: ['hr', 'pins'] as const,
  accessLog: ['hr', 'access-log'] as const,
  resolutions: ['hr', 'access-resolutions'] as const,
  settings: ['hr', 'settings'] as const,
  me: ['hr', 'me'] as const,
  mySchedule: (from: string, to: string) => ['hr', 'me', 'schedule', from, to] as const,
  myDays: (from: string, to: string) => ['hr', 'me', 'days', from, to] as const,
  myToday: ['hr', 'me', 'today'] as const,
  myRequests: ['hr', 'me', 'requests'] as const,
  team: ['hr', 'team'] as const,
  notifications: ['hr', 'me', 'notifications'] as const,
  viewer: ['hr', 'viewer'] as const,
  draft: ['hr', 'schedule-draft'] as const,
  series: (from: string, to: string) => ['hr', 'series', from, to] as const,
  agenda: (days: number) => ['hr', 'agenda', days] as const,
  recap: (month: string) => ['hr', 'recap', month] as const,
  period: (month: string) => ['hr', 'period', month] as const,
  nik: (nik: string) => ['hr', 'nik', nik] as const,
};

// Lookups never change during a session; everything else refreshes after any HR mutation.
export const useHrLookups = () => useQuery({ queryKey: K.lookups, queryFn: () => hrd.lookups(), staleTime: Infinity });
export const useEmployees = () => useQuery({ queryKey: K.employees, queryFn: () => hrd.employees() });
export const useEmployee = (id: string | null) => useQuery({ queryKey: K.employee(id ?? ''), queryFn: () => hrd.employee(id!), enabled: !!id });
export const useLeaveLedger = (employeeId: string | null, leaveTypeId?: string) => useQuery({ queryKey: K.ledger(employeeId ?? '', leaveTypeId), queryFn: () => hrd.ledger(employeeId!, leaveTypeId), enabled: !!employeeId });
export const useSchedule = (from: string, to: string) => useQuery({ queryKey: K.schedule(from, to), queryFn: () => hrd.schedule(from, to), enabled: !!from && !!to });
export const useAttendanceDays = (date: string) => useQuery({ queryKey: K.days(date), queryFn: () => hrd.days(date), enabled: !!date });
export const useAttendanceRange = (from: string, to: string, employeeId: string | null) => useQuery({ queryKey: K.daysRange(from, to, employeeId ?? ''), queryFn: () => hrd.daysRange(from, to, employeeId!), enabled: !!employeeId });
export const useAttendanceEvents = (date: string) => useQuery({ queryKey: K.events(date), queryFn: () => hrd.events(date) });
export const useHrRequests = (f: HrRequestFilter = {}) => useQuery({ queryKey: K.requests(f), queryFn: () => hrd.requests(f) });
export const useDevices = () => useQuery({ queryKey: K.devices, queryFn: () => hrd.devices() });
export const useMachinePins = () => useQuery({ queryKey: K.pins, queryFn: () => hrd.machinePins() });
export const useAccessLog = () => useQuery({ queryKey: K.accessLog, queryFn: () => hrd.accessLog() });

export const useScheduleDraft = () => useQuery({ queryKey: K.draft, queryFn: () => hrd.scheduleDraft() });
export const useAttendanceSeries = (from: string, to: string) => useQuery({ queryKey: K.series(from, to), queryFn: () => hrd.attendanceSeries(from, to), enabled: !!from });
export const useAgenda = (days = 30) => useQuery({ queryKey: K.agenda(days), queryFn: () => hrd.agenda(days) });
export const useMonthRecap = (month: string) => useQuery({ queryKey: K.recap(month), queryFn: () => hrd.monthRecap(month), enabled: !!month });
export const usePeriod = (month: string) => useQuery({ queryKey: K.period(month), queryFn: () => hrd.period(month), enabled: !!month });
export const useViewerRole = () => useQuery({ queryKey: K.viewer, queryFn: () => hrd.viewerRole() });
export const useFindByNik = (nik: string) => useQuery({ queryKey: K.nik(nik), queryFn: () => hrd.findByNik(nik), enabled: /^\d{16}$/.test(nik) });
export const useAccessResolutions = () => useQuery({ queryKey: K.resolutions, queryFn: () => hrd.accessResolutions() });
export const useHrSettings = () => useQuery({ queryKey: K.settings, queryFn: () => hrd.settings() });
export const useMyEmployee = () => useQuery({ queryKey: K.me, queryFn: () => absensi.me() });
export const useMySchedule = (from: string, to: string) => useQuery({ queryKey: K.mySchedule(from, to), queryFn: () => absensi.mySchedule(from, to) });
export const useMyDays = (from: string, to: string) => useQuery({ queryKey: K.myDays(from, to), queryFn: () => absensi.myDays(from, to) });
export const useMyToday = () => useQuery({ queryKey: K.myToday, queryFn: () => absensi.myToday(), refetchInterval: 60_000 });
export const useMyRequests = () => useQuery({ queryKey: K.myRequests, queryFn: () => absensi.myRequests() });
export const useMyNotifications = () => useQuery({ queryKey: K.notifications, queryFn: () => absensi.myNotifications() });
export const useMyTeam = () => useQuery({ queryKey: K.team, queryFn: () => absensi.team() });

function useHrMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: K.all, predicate: (q) => q.queryKey[1] !== 'lookups' }) });
}
export const useCreateEmployee = () => useHrMutation((d: EmployeeCreateInput) => hrd.createEmployee(d));
export const useCreateAccount = () => useHrMutation(({ employeeId, username }: { employeeId: string; username: string }) => hrd.createAccount(employeeId, username));
export const useReveal = () => useHrMutation(({ employeeId, kind, reason }: { employeeId: string; kind: 'NIK' | 'REKENING' | 'ALAMAT'; reason: string }) => hrd.reveal(employeeId, kind, reason));
export const useSetShift = () => useHrMutation(({ employeeId, date, shiftId }: { employeeId: string; date: string; shiftId: string | null }) => hrd.setShift(employeeId, date, shiftId));
export const useCopyWeek = () => useHrMutation(({ from, to, ids }: { from: string; to: string; ids: string[] }) => hrd.copyWeek(from, to, ids));
export const usePublishSchedule = () => useHrMutation(() => hrd.publishSchedule());
export const useFixDay = () => useHrMutation(({ employeeId, date, kind, time, reason }: { employeeId: string; date: string; kind: 'IN' | 'OUT'; time: string; reason: string }) => hrd.fixDay(employeeId, date, kind, time, reason));
export const useSetLeadChecked = () => useHrMutation(({ month, leadId, checked }: { month: string; leadId: string; checked: boolean }) => hrd.setLeadChecked(month, leadId, checked));
export const useConfirmAbsent = () => useHrMutation(({ month, keys }: { month: string; keys: string[] }) => hrd.confirmAbsent(month, keys));
export const useClosePeriod = () => useHrMutation((month: string) => hrd.closePeriod(month));
export const useAdjustLeave = () => useHrMutation(({ employeeId, leaveTypeId, amount, note }: { employeeId: string; leaveTypeId: string; amount: number; note: string }) => hrd.adjustLeave(employeeId, leaveTypeId, amount, note));
export const useRecordLeave = () => useHrMutation(({ employeeId, input }: { employeeId: string; input: LeaveRequestInput }) => hrd.recordLeave(employeeId, input));
export const useRemind = () => useHrMutation((id: string) => hrd.remind(id));
/** Settings edits also change lookups (leave types, branches, shifts, holidays, fields), so refresh everything. */
function useHrSettingMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: K.all }) });
}
export const useResolveAccess = () => useHrMutation(({ id, action }: { id: string; action: AccessResolution['action'] }) => hrd.resolveAccess(id, action));
export const useSaveSettings = () => useHrSettingMutation((patch: HrSettingsPatch) => hrd.saveSettings(patch));
export const useUpdateLeaveType = () => useHrSettingMutation(({ id, patch }: { id: string; patch: Partial<LeaveTypeDto> }) => hrd.updateLeaveType(id, patch));
export const useUpdateBranch = () => useHrSettingMutation(({ id, patch }: { id: string; patch: Partial<Pick<HrBranchDto, 'radiusM' | 'methods'>> }) => hrd.updateBranch(id, patch));
export const useAddHoliday = () => useHrSettingMutation((h: HolidayDto) => hrd.addHoliday(h));
export const useRemoveHoliday = () => useHrSettingMutation((date: string) => hrd.removeHoliday(date));
export const useUpdateShift = () => useHrSettingMutation(({ id, patch }: { id: string; patch: Partial<Pick<ShiftDto, 'name' | 'start' | 'end' | 'breakMinutes'>> }) => hrd.updateShift(id, patch));
export const useCreateCustomField = () => useHrSettingMutation((f: Omit<CustomFieldDto, 'id' | 'archived' | 'key'>) => hrd.createCustomField(f));
export const useArchiveCustomField = () => useHrSettingMutation(({ id, archived }: { id: string; archived: boolean }) => hrd.archiveCustomField(id, archived));
export const useSetViewerRole = () => useHrMutation((role: HrRole) => hrd.setViewerRole(role));
export const useDecide = () => useHrMutation(({ id, as, input }: { id: string; as: 'ATASAN' | 'HR' | 'REKAN'; input: DecisionInput }) => hrd.decide(id, as, input));
export const useMapPin = () => useHrMutation(({ pin, employeeId }: { pin: string; employeeId: string | null }) => hrd.mapPin(pin, employeeId));
export const useTap = () => useHrMutation(({ kind, ctx }: { kind: 'IN' | 'OUT'; ctx: TapContext }) => absensi.tap(kind, ctx));
export const useSubmitDataChange = () => useHrMutation(({ field, from, to }: { field: string; from: string; to: string }) => absensi.submitDataChange(field, from, to));
export const useColleagueDecide = () => useHrMutation(({ id, decision }: { id: string; decision: 'SETUJU' | 'TOLAK' }) => absensi.colleagueDecide(id, decision));
export const useSyncQueued = () => useHrMutation(() => absensi.syncQueued());
export const useResetToday = () => useHrMutation(() => absensi.resetToday());
export const useSubmitLeave = () => useHrMutation((i: LeaveRequestInput) => absensi.submitLeave(i));
export const useSubmitOvertime = () => useHrMutation((i: OvertimeRequestInput) => absensi.submitOvertime(i));
export const useSubmitSwap = () => useHrMutation((i: SwapRequestInput) => absensi.submitSwap(i));
export const useSubmitCorrection = () => useHrMutation((i: CorrectionRequestInput) => absensi.submitCorrection(i));
