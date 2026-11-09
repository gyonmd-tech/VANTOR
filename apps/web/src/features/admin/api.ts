'use client';

import type {
  ApprovalListQuery,
  ApprovalRequestDto,
  ApprovalRuleDto,
  AuditLogDto,
  BranchDto,
  DocumentFormatDto,
  LocationDto,
  OutboxEventDto,
  Paginated,
  PermissionDto,
  RoleDto,
  SessionDto,
  SettingDto,
  SettingKey,
  SystemOverviewDto,
  UserDto,
} from '@vantor/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Query hooks for the admin area & approvals inbox. One place, so keys stay consistent. */

export const keys = {
  branches: ['branches'] as const,
  locations: (wid: string) => ['locations', wid] as const,
  users: (q: object) => ['users', q] as const,
  roles: ['roles'] as const,
  permissions: ['permissions'] as const,
  settings: ['settings'] as const,
  formats: ['document-formats'] as const,
  rules: ['approval-rules'] as const,
  approvals: (q: object) => ['approvals', q] as const,
  approvalCount: ['approvals', 'count'] as const,
  overview: ['system', 'overview'] as const,
  events: (q: object) => ['system', 'events', q] as const,
  sessions: ['system', 'sessions'] as const,
  audit: (q: object) => ['audit', q] as const,
};

export const useBranches = () => useQuery({ queryKey: keys.branches, queryFn: () => api<BranchDto[]>('/branches') });
export const useLocations = (wid: string | null) =>
  useQuery({ queryKey: keys.locations(wid ?? ''), queryFn: () => api<LocationDto[]>(`/warehouses/${wid}/locations`), enabled: !!wid });

export const useUsers = (q: { q?: string; page: number; isActive?: string }) =>
  useQuery({ queryKey: keys.users(q), queryFn: () => api<Paginated<UserDto>>('/users', { query: { ...q, pageSize: 20 } }), placeholderData: keepPreviousData });
export const useRoles = (enabled = true) => useQuery({ queryKey: keys.roles, queryFn: () => api<RoleDto[]>('/roles'), enabled });
export const usePermissions = () => useQuery({ queryKey: keys.permissions, queryFn: () => api<PermissionDto[]>('/permissions'), staleTime: Infinity });

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: () => api<SettingDto[]>('/settings') });
export const useFormats = () => useQuery({ queryKey: keys.formats, queryFn: () => api<DocumentFormatDto[]>('/document-formats') });
export const useRules = () => useQuery({ queryKey: keys.rules, queryFn: () => api<ApprovalRuleDto[]>('/approval-rules') });

export const useApprovals = (q: Partial<ApprovalListQuery>) =>
  useQuery({ queryKey: keys.approvals(q), queryFn: () => api<Paginated<ApprovalRequestDto>>('/approvals', { query: q }), placeholderData: keepPreviousData });
export const useApprovalCount = () =>
  useQuery({ queryKey: keys.approvalCount, queryFn: () => api<{ pending: number }>('/approvals/count'), refetchInterval: 60_000 });

export const useOverview = () => useQuery({ queryKey: keys.overview, queryFn: () => api<SystemOverviewDto>('/system/overview'), refetchInterval: 30_000 });
export const useEvents = (q: { status: string; page: number }) =>
  useQuery({ queryKey: keys.events(q), queryFn: () => api<Paginated<OutboxEventDto>>('/system/events', { query: { ...q, pageSize: 20 } }), placeholderData: keepPreviousData });
export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: () => api<SessionDto[]>('/system/sessions') });
export const useAudit = (q: Record<string, string | number | undefined>) =>
  useQuery({ queryKey: keys.audit(q), queryFn: () => api<Paginated<AuditLogDto>>('/audit-logs', { query: { ...q, pageSize: 30 } }), placeholderData: keepPreviousData });

/**
 * Generic mutation that invalidates the given query prefixes on success.
 * `useSave(['branches'])((body) => api(...))`.
 */
export function useAction<TBody, TResult = unknown>(fn: (body: TBody) => Promise<TResult>, invalidate: QueryKey[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k })));
    },
  });
}

export function settingOf<K extends SettingKey>(list: SettingDto[] | undefined, key: K): SettingDto<K> | undefined {
  return list?.find((s) => s.key === key) as SettingDto<K> | undefined;
}
