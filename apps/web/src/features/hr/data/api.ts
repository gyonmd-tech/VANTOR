import { hrRoleFromCodes, type AccessLogDto, type AccountCreatedDto, type CustomFieldDto, type HolidayDto, type ScheduleDraftDto, type ScheduleEntryDto, type ShiftDto, type HrEmployeeRowDto, type HrOrgLookupsDto, type MeResponse, type NikMatchDto, type RevealDto } from '@vantor/contracts';
import { api } from '@/lib/api';
import { mockHrd } from './mock';
import type { HrdData } from './types';

/**
 * HRD over the API: organisation, employees, sensitive data, access log (B3); schedule, shifts and
 * holidays (B4). Leave types, attendance and requests still come from the sample source until B5/B6.
 */
export const apiHrd: Partial<HrdData> = {
  lookups: async () => {
    const [org, sample] = await Promise.all([api<HrOrgLookupsDto>('/hr/lookups'), mockHrd.lookups()]);
    return { ...sample, ...org };
  },
  employees: () => api<HrEmployeeRowDto[]>('/hr/employees'),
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
};
