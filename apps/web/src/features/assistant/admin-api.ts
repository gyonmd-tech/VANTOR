'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AiSettingsDto, AiSettingsInput, AssistantLogDetailDto, AssistantLogRow, AssistantTestResult, AssistantUsageDto, Paginated } from '@vantor/contracts';
import { api } from '@/lib/api';

export type LogFilter = { userId: string; from: string; to: string; feedback: '' | 'down'; page: number };

export const useAiSettings = (enabled = true) => useQuery({ queryKey: ['assistant-admin', 'settings'], queryFn: () => api<AiSettingsDto>('/assistant/settings'), enabled });
export const useAiUsage = (enabled = true) => useQuery({ queryKey: ['assistant-admin', 'usage'], queryFn: () => api<AssistantUsageDto>('/assistant/usage'), enabled });

export const useAiLogs = (f: LogFilter, enabled = true) =>
  useQuery({
    queryKey: ['assistant-admin', 'logs', f],
    queryFn: () => api<Paginated<AssistantLogRow>>('/assistant/logs', { query: { ...f, pageSize: 30 } }),
    enabled,
    placeholderData: keepPreviousData,
  });

export const useAiLogDetail = (id: string | null) => useQuery({ queryKey: ['assistant-admin', 'log', id], queryFn: () => api<AssistantLogDetailDto>(`/assistant/logs/${id}`), enabled: !!id });

export function useSaveAiSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AiSettingsInput) => api<AiSettingsDto>('/assistant/settings', { method: 'PUT', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['assistant-admin'] });
      void qc.invalidateQueries({ queryKey: ['assistant'] });
    },
  });
}

export const useTestAi = () => useMutation({ mutationFn: (body: AiSettingsInput) => api<AssistantTestResult>('/assistant/settings/test', { method: 'POST', body }) });

export function useDeleteAiLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/assistant/logs/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['assistant-admin'] }),
  });
}
