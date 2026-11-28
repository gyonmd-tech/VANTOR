import {
  hrRoleFromCodes,
  type AttendanceDayDto,
  type AttendanceEventDto,
  type AttendancePointDto,
  type DeviceDto,
  type HrBranchDto,
  type HrRequestDto,
  type HrSettingsDto,
  type LeaveBalanceDto,
  type LeaveTypeDto,
  type MachinePinDto,
  type MonthRowDto,
  type PeriodStateDto,
  type TapResultDto,
  type AccessLogDto, type AccountCreatedDto, type CustomFieldDto, type HolidayDto, type ScheduleDraftDto, type ScheduleEntryDto, type ShiftDto, type HrEmployeeRowDto, type HrOrgLookupsDto, type MeResponse, type NikMatchDto, type RevealDto } from '@vantor/contracts';
import { api } from '@/lib/api';
import { mockHrd } from './mock';
import type { AbsensiData, HrdData, HrNotification, HrRequestRow } from './types';

/**
 * HRD over the API: organisation, employees, sensitive data, access log (B3); schedule, shifts and
 * holidays (B4). Leave types, attendance and requests still come from the sample source until B5/B6.
 */
export const apiHrd: Partial<HrdData> = {
  lookups: async () => {
    // HR staff read /hr/lookups; an employee on the phone reads the Absensi subset.
    const org = await api<HrOrgLookupsDto>('/hr/lookups').catch(() => api<HrOrgLookupsDto>('/absensi/lookups'));
    const sample = await mockHrd.lookups();
    return { ...sample, ...org };
  },
  employee: (id) => api<HrEmployeeRowDto>(`/hr/employees/${id}`),
  createEmployee: (draft) => api<HrEmployeeRowDto>('/hr/employees', { method: 'POST', body: draft }),
  createAccount: (employeeId, username) => api<AccountCreatedDto>(`/hr/employees/${employeeId}/account`, { method: 'POST', body: { username } }),
  findByNik: (nik) => api<NikMatchDto | null>('/hr/employees/by-nik', { query: { nik } }),
  reveal: async (employeeId, kind, reason) => (await api<RevealDto>(`/hr/employees/${employeeId}/reveal`, { method: 'POST', body: { field: kind, reason } })).value,
  accessLog: () => api<AccessLogDto[]>('/hr/access-log', { query: { days: 90 } }),
  // Whose eyes the pages use is the signed-in person's own HR role on the API.
  viewerRole: async () => hrRoleFromCodes((await api<MeResponse>('/auth/me')).roles),
  setViewerRole: async () => hrRoleFromCodes((await api<MeResponse>('/auth/me')).roles),
  createCustomField: (f) => api<CustomFieldDto>('/hr/custom-fields', { method: 'POST', body: f }),
  archiveCustomField: (id, archived) => api<CustomFieldDto>(`/hr/custom-fields/${id}`, { method: 'PATCH', body: { archived } }),
  // B4: schedule (HR sees the draft), shifts, holiday calendar.
  schedule: (from, to, employeeIds) => api<ScheduleEntryDto[]>('/hr/schedule', { query: { from, to, ...(employeeIds?.length ? { employeeIds: employeeIds.join(',') } : {}) } }),
  scheduleDraft: () => api<ScheduleDraftDto>('/hr/schedule/draft'),
  setShift: (employeeId, date, shiftId) => api<ScheduleDraftDto>('/hr/schedule', { method: 'PUT', body: { employeeId, date, shiftId } }),
  copyWeek: (fromMonday, toMonday, employeeIds) => api<ScheduleDraftDto>('/hr/schedule/copy-week', { method: 'POST', body: { fromMonday, toMonday, employeeIds } }),
  publishSchedule: () => api<ScheduleDraftDto>('/hr/schedule/publish', { method: 'POST' }),
  updateShift: (id, patch) => api<ShiftDto>(`/hr/shifts/${id}`, { method: 'PATCH', body: patch }),
  addHoliday: (h) => api<HolidayDto[]>('/hr/holidays', { method: 'POST', body: h }),
  removeHoliday: (date) => api<HolidayDto[]>(`/hr/holidays/${date}`, { method: 'DELETE' }),
  // B5: attendance, recap, periods, settings, machines.
  days: (date, employeeIds) => api<AttendanceDayDto[]>('/hr/attendance/days', { query: { date, ...(employeeIds?.length ? { employeeIds: employeeIds.join(',') } : {}) } }),
  daysRange: (from, to, employeeId) => api<AttendanceDayDto[]>('/hr/attendance/range', { query: { from, to, employeeId } }),
  events: (date) => api<AttendanceEventDto[]>('/hr/attendance/events', { query: { date } }),
  attendanceSeries: (from, to) => api<AttendancePointDto[]>('/hr/attendance/series', { query: { from, to } }),
  monthRecap: (month) => api<MonthRowDto[]>(`/hr/attendance/recap/${month}`),
  fixDay: async (employeeId, date, kind, time, reason) => {
    await api<AttendanceEventDto>('/hr/attendance/fix', { method: 'POST', body: { employeeId, date, kind, time, reason } });
  },
  period: (month) => api<PeriodStateDto>(`/hr/periods/${month}`),
  setLeadChecked: (month, leadId, checked) => api<PeriodStateDto>(`/hr/periods/${month}/leads`, { method: 'PUT', body: { leadId, checked } }),
  confirmAbsent: (month, keys) => api<PeriodStateDto>(`/hr/periods/${month}/confirm-absent`, { method: 'POST', body: { keys } }),
  closePeriod: (month) => api<PeriodStateDto>(`/hr/periods/${month}/close`, { method: 'POST' }),
  settings: () => api<HrSettingsDto>('/hr/settings'),
  saveSettings: (patch) => api<HrSettingsDto>('/hr/settings', { method: 'PATCH', body: patch }),
  updateBranch: (id, patch) => api<HrBranchDto>(`/hr/branches/${id}`, { method: 'PATCH', body: patch }),
  devices: () => api<DeviceDto[]>('/hr/devices'),
  machinePins: () => api<MachinePinDto[]>('/hr/machine-pins'),
  mapPin: async (pin, employeeId) => {
    // The page passes the PIN only; find which machine it belongs to.
    const p = (await api<MachinePinDto[]>('/hr/machine-pins')).find((x) => x.pin === pin);
    if (!p) throw new Error('ID mesin tidak ditemukan');
    return api<MachinePinDto>('/hr/machine-pins', { method: 'PUT', body: { deviceId: p.deviceId, pin, employeeId } });
  },
  // B6: leave & overtime. HR staff read the HR routes; an employee falls back to the Absensi ones.
  employees: () => api<HrEmployeeRowDto[]>('/hr/employees').catch(() => api<HrEmployeeRowDto[]>('/absensi/colleagues')),
  ledger: (employeeId, leaveTypeId) =>
    api<LeaveBalanceDto>('/hr/leave/ledger', { query: { employeeId, ...(leaveTypeId ? { leaveTypeId } : {}) } }).catch(() => api<LeaveBalanceDto>('/absensi/leave/balance', { query: leaveTypeId ? { leaveTypeId } : {} })),
  adjustLeave: (employeeId, leaveTypeId, amount, note) => api<LeaveBalanceDto>('/hr/leave/adjust', { method: 'POST', body: { employeeId, leaveTypeId, amount, note } }),
  recordLeave: async (employeeId, input) => toRow(await api<HrRequestDto>('/hr/leave/record', { method: 'POST', body: { ...input, employeeId } })),
  remind: async (requestId) => {
    await api<void>(`/hr/requests/${requestId}/remind`, { method: 'POST' });
  },
  updateLeaveType: (id, patch) => api<LeaveTypeDto>(`/hr/leave-types/${id}`, { method: 'PATCH', body: patch }),
  requests: async (f = {}) => {
    const rows = await api<HrRequestDto[]>('/hr/requests', { query: f.status ? { status: f.status } : {} }).catch(async () => [...(await api<HrRequestDto[]>('/absensi/requests')), ...(await api<HrRequestDto[]>('/absensi/approvals'))]);
    return rows
      .map(toRow)
      .filter((q) => (!f.employeeId || q.employeeId === f.employeeId) && (!f.waitingRole || q.waitingFor?.role === f.waitingRole) && (!f.approverId || q.waitingFor?.approverId === f.approverId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  decide: async (requestId, as, input) => toRow(await api<HrRequestDto>(as === 'HR' ? `/hr/requests/${requestId}/decide` : `/absensi/requests/${requestId}/decide`, { method: 'POST', body: input })),
};

const toRow = (q: HrRequestDto): HrRequestRow => ({ ...q, employeeName: q.employeeName ?? '—', employeeJob: q.employeeJob ?? '—', waitingFor: q.status === 'MENUNGGU' ? (q.steps.find((s) => s.decision === null) ?? null) : null });
const LABEL: Record<string, string> = { CUTI: 'Cuti', LEMBUR: 'Lembur', TUKAR: 'Tukar shift', KOREKSI: 'Koreksi absen', DATA: 'Perubahan data', PINJAMAN: 'Kasbon/pinjaman', TUNDA: 'Tunda cicilan' };
/** In-app notifications derived from my requests (same wording as the sample source). */
function notificationsFrom(reqs: HrRequestDto[], me: HrEmployeeRowDto, bal: LeaveBalanceDto): HrNotification[] {
  const out: HrNotification[] = [];
  for (const q of reqs.map(toRow)) {
    const decided = q.steps.filter((x) => x.decision && x.at);
    const last = decided[decided.length - 1];
    if (q.status === 'DISETUJUI') out.push({ id: `n-${q.id}`, at: last?.at ?? q.createdAt, title: `${LABEL[q.kind]} disetujui 🎉`, body: q.leave ? `${q.leave.days} hari · sisa cuti kamu ${bal.balance} hari.` : q.loan ? 'Lanjut ke Keuangan untuk dicairkan.' : 'Sudah berlaku.', tone: 'ok', href: '/absensi/ajukan' });
    else if (q.status === 'DITOLAK') out.push({ id: `n-${q.id}`, at: last?.at ?? q.createdAt, title: `${LABEL[q.kind]} belum bisa disetujui`, body: last?.note ? `“${last.note}” — mau pilih tanggal lain?` : 'Hubungi atasanmu untuk detailnya.', tone: 'bad', href: '/absensi/ajukan' });
    else if (q.waitingFor) out.push({ id: `n-${q.id}`, at: last?.at ?? q.createdAt, title: last ? `${q.waitingFor.role === 'HR' ? 'Atasan sudah setuju' : 'Rekan sudah setuju'} — ${LABEL[q.kind].toLowerCase()}` : `${LABEL[q.kind]} terkirim`, body: `Menunggu ${q.waitingFor.role === 'HR' ? 'HR' : q.waitingFor.role === 'REKAN' ? 'rekanmu' : 'atasanmu'}. Biasanya dijawab dalam 1 hari.`, tone: 'info', href: '/absensi/ajukan' });
  }
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  if (me.contract && me.contract.end >= today) out.push({ id: 'n-kontrak', at: `${today}T08:00:00+07:00`, title: `Kontrak kamu berakhir ${me.contract.end.slice(8)}/${me.contract.end.slice(5, 7)}`, body: 'HR akan menghubungi kamu minggu ini untuk membicarakan kelanjutannya.', tone: 'warn', href: null });
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/**
 * Absensi over the API (B4–B6): my day, taps, schedule, history, every request (leave, overtime,
 * swap, correction, data change), notifications and Tim saya.
 */
export const apiAbsensi: Partial<AbsensiData> = {
  me: () => api<HrEmployeeRowDto>('/absensi/me'),
  mySchedule: (from, to) => api<ScheduleEntryDto[]>('/absensi/schedule', { query: { from, to } }),
  myDays: (from, to) => api<AttendanceDayDto[]>('/absensi/days', { query: { from, to } }),
  myToday: () => api<{ day: AttendanceDayDto; events: AttendanceEventDto[]; shift: ShiftDto | null }>('/absensi/today'),
  tap: (kind, ctx) => api<TapResultDto>('/absensi/tap', { method: 'POST', body: { kind, position: ctx.position, faceScore: ctx.faceScore, online: ctx.online, attempt: ctx.attempt ?? 1, ...(ctx.outsideReason ? { outsideReason: ctx.outsideReason } : {}) } }),
  myRequests: async () => (await api<HrRequestDto[]>('/absensi/requests')).map(toRow),
  submitSwap: async (input) => toRow(await api<HrRequestDto>('/absensi/requests/swap', { method: 'POST', body: input })),
  submitCorrection: async (input) => toRow(await api<HrRequestDto>('/absensi/requests/correction', { method: 'POST', body: input })),
  submitLeave: async (input) => toRow(await api<HrRequestDto>('/absensi/requests/leave', { method: 'POST', body: input })),
  submitOvertime: async (input) => toRow(await api<HrRequestDto>('/absensi/requests/overtime', { method: 'POST', body: input })),
  submitDataChange: async (field, from, to) => toRow(await api<HrRequestDto>('/absensi/requests/data', { method: 'POST', body: { field, from, to } })),
  colleagueDecide: async (requestId, decision) => toRow(await api<HrRequestDto>(`/absensi/requests/${requestId}/decide`, { method: 'POST', body: decision === 'TOLAK' ? { decision, note: 'Rekan tidak bisa' } : { decision } })),
  myNotifications: async () => {
    const base = notificationsFrom(await api<HrRequestDto[]>('/absensi/requests'), await api<HrEmployeeRowDto>('/absensi/me'), await api<LeaveBalanceDto>('/absensi/leave/balance'));
    // M11 (TD-79): a new payslip shows up as a notification; amounts stay behind the slip PIN.
    const slips = await api<{ slips: { runId: string; label: string; paidAt: string | null; isNew: boolean }[] }>('/absensi/slips').catch(() => ({ slips: [] }));
    const fresh: HrNotification[] = slips.slips.filter((x) => x.isNew).map((x) => ({ id: `slip-${x.runId}`, at: x.paidAt ?? new Date().toISOString(), title: `Slip gaji ${x.label} tersedia`, body: 'Buka dengan PIN slip di Absensi › Gaji.', tone: 'info', href: '/absensi/slip' }));
    return [...fresh, ...base];
  },
  team: async () => {
    const t = await api<{ members: HrEmployeeRowDto[]; today: AttendanceDayDto[]; waiting: HrRequestDto[] }>('/absensi/team');
    return { members: t.members, today: t.today, waiting: t.waiting.map(toRow) };
  },
  // Saved taps are sent by the phone itself (tap with online=false); nothing waits on the server.
  syncQueued: async () => 0,
  resetToday: async () => undefined,
};
