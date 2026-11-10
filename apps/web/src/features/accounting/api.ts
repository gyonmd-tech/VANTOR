'use client';

import type {
  AccountDto,
  AccountingSummaryDto,
  ApAgingRowDto,
  ApItemDto,
  ApSummaryDto,
  BalanceSheetDto,
  CashAccountDto,
  CashBookDto,
  CashFlowDto,
  CashVoucherDto,
  JournalDto,
  JournalSummaryDto,
  LedgerDto,
  ManualJournalDto,
  MappingDto,
  Paginated,
  PaymentDto,
  PaymentSummaryDto,
  PeriodChecklistDto,
  PeriodDto,
  ProfitLossDto,
  TrialBalanceDto,
} from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Query hooks for the Finance area (M4). */
export const accKeys = {
  all: ['accounting'] as const,
  of: (kind: string, q: object = {}) => ['accounting', kind, q] as const,
};

type Q = Record<string, string | number | boolean | undefined>;
const clean = (q: Q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined && v !== false)) as Q;

export const useAccounts = (enabled = true) => useQuery({ queryKey: accKeys.of('accounts'), queryFn: () => api<AccountDto[]>('/accounting/accounts'), enabled, staleTime: 60_000 });
export const usePostableAccounts = () => useQuery({ queryKey: accKeys.of('accounts-postable'), queryFn: () => api<AccountDto[]>('/accounting/accounts/postable'), staleTime: 60_000 });
export const useMappings = () => useQuery({ queryKey: accKeys.of('mappings'), queryFn: () => api<MappingDto[]>('/accounting/mappings') });

export const useApItems = (q: Q) =>
  useQuery({ queryKey: accKeys.of('ap', q), queryFn: () => api<Paginated<ApItemDto>>('/accounting/ap', { query: clean({ pageSize: 50, ...q }) }), placeholderData: keepPreviousData });
export const useApSummary = (enabled = true) => useQuery({ queryKey: accKeys.of('ap-summary'), queryFn: () => api<ApSummaryDto>('/accounting/ap/summary'), enabled });
export const useApAging = () => useQuery({ queryKey: accKeys.of('ap-aging'), queryFn: () => api<ApAgingRowDto[]>('/accounting/ap/aging') });

export const usePayments = (q: Q) =>
  useQuery({ queryKey: accKeys.of('payments', q), queryFn: () => api<Paginated<PaymentSummaryDto>>('/accounting/payments', { query: clean({ pageSize: 20, ...q }) }), placeholderData: keepPreviousData });
export const usePayment = (id: string | null) => useQuery({ queryKey: accKeys.of('payment', { id }), queryFn: () => api<PaymentDto>(`/accounting/payments/${id}`), enabled: !!id });

export const useCashAccounts = () => useQuery({ queryKey: accKeys.of('cash-accounts'), queryFn: () => api<CashAccountDto[]>('/accounting/cash-accounts') });
export const useVouchers = (q: Q) =>
  useQuery({ queryKey: accKeys.of('vouchers', q), queryFn: () => api<Paginated<CashVoucherDto>>('/accounting/cash-vouchers', { query: clean({ pageSize: 20, ...q }) }), placeholderData: keepPreviousData });
export const useCashBook = (q: { cashAccountId: string; from: string; to: string }) =>
  useQuery({ queryKey: accKeys.of('cash-book', q), queryFn: () => api<CashBookDto>('/accounting/cash-book', { query: q }), enabled: !!q.cashAccountId && !!q.from && !!q.to });

export const useJournals = (q: Q) =>
  useQuery({ queryKey: accKeys.of('journals', q), queryFn: () => api<Paginated<JournalSummaryDto>>('/accounting/journals', { query: clean({ pageSize: 30, ...q }) }), placeholderData: keepPreviousData });
export const useJournal = (id: string | null) => useQuery({ queryKey: accKeys.of('journal', { id }), queryFn: () => api<JournalDto>(`/accounting/journals/${id}`), enabled: !!id });
export const useManualJournals = (q: Q) =>
  useQuery({ queryKey: accKeys.of('manual', q), queryFn: () => api<Paginated<ManualJournalDto>>('/accounting/manual-journals', { query: clean({ pageSize: 20, ...q }) }), placeholderData: keepPreviousData });

export const usePeriods = () => useQuery({ queryKey: accKeys.of('periods'), queryFn: () => api<PeriodDto[]>('/accounting/periods') });
export const useChecklist = (p: { year: number; month: number } | null) =>
  useQuery({ queryKey: accKeys.of('checklist', p ?? {}), queryFn: () => api<PeriodChecklistDto>('/accounting/periods/checklist', { query: p! }), enabled: !!p });

type RQ = { from: string; to: string; branchId?: string; byBranch?: boolean };
const report = <T>(path: string) => (q: RQ, enabled = true) =>
  useQuery({ queryKey: accKeys.of(path, q), queryFn: () => api<T>(`/accounting/reports/${path}`, { query: clean(q) }), enabled: enabled && !!q.from && !!q.to, placeholderData: keepPreviousData });
export const useTrialBalance = report<TrialBalanceDto>('trial-balance');
export const useProfitLoss = report<ProfitLossDto>('profit-loss');
export const useBalanceSheet = report<BalanceSheetDto>('balance-sheet');
export const useCashFlow = report<CashFlowDto>('cash-flow');
export const useLedger = (q: { accountId: string; from: string; to: string; branchId?: string }) =>
  useQuery({ queryKey: accKeys.of('ledger', q), queryFn: () => api<LedgerDto>('/accounting/reports/ledger', { query: clean(q) }), enabled: !!q.accountId, placeholderData: keepPreviousData });

export const useAccountingSummary = (enabled: boolean) =>
  useQuery({ queryKey: accKeys.of('summary'), queryFn: () => api<AccountingSummaryDto>('/accounting/summary'), enabled, refetchInterval: 60_000 });
