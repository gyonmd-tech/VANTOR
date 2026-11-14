'use client';

import type {
  ControlDetailDto,
  ControlRowDto,
  OverrideDto,
  Paginated,
  PosCatalogItem,
  PosContextDto,
  PosReportDto,
  PosSessionDto,
  PosSessionSummaryDto,
  PosSummaryDto,
  ProviderDto,
  SaleDto,
  SaleSummaryDto,
  SettlementDto,
  StoreDepositDto,
  TerminalDto,
  VoucherDto,
  ZReportDto,
} from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api } from '@/lib/api';

// ── The activated device (ADR-025 §3): kept in this browser only ──
export type PosDevice = { terminalId: string; token: string; code: string };
const KEY = 'vantor.pos.device';
const listeners = new Set<() => void>();
const readRaw = () => {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};
export function setDevice(d: PosDevice | null): void {
  try {
    if (d) localStorage.setItem(KEY, JSON.stringify(d));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: activation lasts for this tab only */
  }
  listeners.forEach((l) => l());
}
export function useDevice(): PosDevice | null {
  const raw = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readRaw,
    () => '',
  );
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PosDevice;
  } catch {
    return null;
  }
}
export function deviceHeaders(d: PosDevice | null): Record<string, string> {
  return d ? { 'x-pos-terminal': d.terminalId, 'x-pos-device': d.token } : {};
}
/** A register call (device headers added). */
export function posApi<T>(d: PosDevice | null, path: string, opts: Parameters<typeof api>[1] = {}): Promise<T> {
  return api<T>(path, { ...opts, headers: { ...deviceHeaders(d), ...opts.headers } });
}

export const posKeys = {
  all: ['pos'] as const,
  of: (kind: string, q: object = {}) => ['pos', kind, q] as const,
};
type Q = Record<string, string | number | boolean | undefined>;
const clean = (q: Q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined && v !== false)) as Q;

// ── Register ──
export const usePosContext = (d: PosDevice | null) => useQuery({ queryKey: posKeys.of('context', { t: d?.terminalId }), queryFn: () => posApi<PosContextDto>(d, '/pos/context'), enabled: !!d, retry: false, refetchInterval: 60_000 });
export const useCatalog = (d: PosDevice | null) => useQuery({ queryKey: posKeys.of('catalog', { t: d?.terminalId }), queryFn: () => posApi<PosCatalogItem[]>(d, '/pos/catalog'), enabled: !!d, staleTime: 5 * 60_000, refetchInterval: 10 * 60_000 });

// ── Store back-office ──
export const useTerminals = (branchId?: string) => useQuery({ queryKey: posKeys.of('terminals', { branchId }), queryFn: () => api<TerminalDto[]>('/store/terminals', { query: clean({ branchId }) }) });
export const useProviders = (enabled = true) => useQuery({ queryKey: posKeys.of('providers'), queryFn: () => api<ProviderDto[]>('/store/providers'), enabled });
export const useStoreSessions = (q: Q) => useQuery({ queryKey: posKeys.of('sessions', q), queryFn: () => api<Paginated<PosSessionSummaryDto>>('/store/sessions', { query: clean({ pageSize: 30, ...q }) }), placeholderData: keepPreviousData });
export const useStoreSession = (id: string | null) => useQuery({ queryKey: posKeys.of('session', { id }), queryFn: () => api<PosSessionDto>(`/store/sessions/${id}`), enabled: !!id });
export const useZReport = (dayId: string | null) => useQuery({ queryKey: posKeys.of('z', { dayId }), queryFn: () => api<ZReportDto>(`/store/days/${dayId}/z`), enabled: !!dayId });
export const useStoreSales = (q: Q) => useQuery({ queryKey: posKeys.of('sales', q), queryFn: () => api<Paginated<SaleSummaryDto>>('/store/sales', { query: clean({ pageSize: 30, ...q }) }), placeholderData: keepPreviousData });
export const useStoreSale = (id: string | null) => useQuery({ queryKey: posKeys.of('sale', { id }), queryFn: () => api<SaleDto>(`/store/sales/${id}`), enabled: !!id });
export const useVouchers = (q: Q) => useQuery({ queryKey: posKeys.of('vouchers', q), queryFn: () => api<Paginated<VoucherDto>>('/store/vouchers', { query: clean({ pageSize: 30, ...q }) }), placeholderData: keepPreviousData });
export const useDeposits = (q: Q) => useQuery({ queryKey: posKeys.of('deposits', q), queryFn: () => api<Paginated<StoreDepositDto>>('/store/deposits', { query: clean({ pageSize: 20, ...q }) }), placeholderData: keepPreviousData });
export const useSettlements = (q: Q, enabled = true) => useQuery({ queryKey: posKeys.of('settlements', q), queryFn: () => api<Paginated<SettlementDto>>('/store/settlements', { query: clean({ pageSize: 20, ...q }) }), placeholderData: keepPreviousData, enabled });
export const useStoreBanks = (enabled = true) => useQuery({ queryKey: posKeys.of('banks'), queryFn: () => api<{ id: string; code: string; name: string }[]>('/store/banks'), enabled });
export const useSafe = (branchId: string) => useQuery({ queryKey: posKeys.of('safe', { branchId }), queryFn: () => api<{ account: { id: string; code: string; name: string }; balance: string }>('/store/safe', { query: { branchId } }), enabled: !!branchId });
export const usePosReport = (q: { branchId?: string; from: string; to: string }) => useQuery({ queryKey: posKeys.of('report', q), queryFn: () => api<PosReportDto>('/store/reports/sales', { query: clean(q) }), placeholderData: keepPreviousData });
export const useOverrides = (q: { branchId?: string; from: string; to: string }) => useQuery({ queryKey: posKeys.of('overrides', q), queryFn: () => api<OverrideDto[]>('/store/reports/overrides', { query: clean(q) }) });
export const useControl = (q: { branchId?: string; from: string; to: string; flaggedOnly?: boolean }) => useQuery({ queryKey: posKeys.of('control', q), queryFn: () => api<ControlRowDto[]>('/store/control', { query: clean({ ...q, flaggedOnly: q.flaggedOnly ? 'true' : undefined }) }), placeholderData: keepPreviousData });
export const useControlDetail = (q: { branchId: string; cashierId: string; date: string } | null) => useQuery({ queryKey: posKeys.of('control-detail', q ?? {}), queryFn: () => api<ControlDetailDto>('/store/control/detail', { query: q! }), enabled: !!q });
export const usePosSummary = (enabled = true) => useQuery({ queryKey: posKeys.of('summary'), queryFn: () => api<PosSummaryDto>('/store/summary'), enabled, refetchInterval: 60_000 });
