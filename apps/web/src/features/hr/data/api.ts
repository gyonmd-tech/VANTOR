import { hrRoleFromCodes, type AccessLogDto, type AccountCreatedDto, type CustomFieldDto, type HrEmployeeRowDto, type HrOrgLookupsDto, type MeResponse, type NikMatchDto, type RevealDto } from '@vantor/contracts';
import { api } from '@/lib/api';
import { mockHrd } from './mock';
import type { HrdData } from './types';

/**
 * HRD over the API (M10 B3): organisation, employees, sensitive data and the access log. Shifts,
 * leave types and holidays still come from the sample source until B4/B6 serve them.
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
};
