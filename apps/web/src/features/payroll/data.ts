'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  P,
  type A1DetailDto,
  type A1ListDto,
  type BpjsReportDto,
  type CompareReportDto,
  type CostReportDto,
  type LaborCostCardDto,
  type PayReportGroup,
  type Pph21MonthDto,
  type PriorIncomeDto,
  type PriorIncomeInput,
  type TaxIssuesDto,
  type TaxSettingsDto,
  type TaxSettingsInput,
  type TrendReportDto,
  type AdjustmentInput,
  type BankFormat,
  type BonusPreviewDto,
  type BonusPreviewInput,
  type BonusRuleDto,
  type BonusRuleInput,
  type BonusToMonthlyInput,
  type GradeDto,
  type LoanDeferInput,
  type Religion,
  type ThrProposalDto,
  type LoanDisburseInput,
  type LoanDisburseMarkInput,
  type LoanDto,
  type LoanPrepayInput,
  type LoanRequestInput,
  type LoanStatus,
  type MyLoansDto,
  type MySlipDetailDto,
  type MySlipsDto,
  type SlipPinSetInput,
  type GradeInput,
  type PayAdjustmentDto,
  type PayCashAccountDto,
  type PayPaymentCreateInput,
  type PayPaymentDto,
  type PayPaymentMarkInput,
  type PayProfileDto,
  type PayProfileInput,
  type PayProfileRowDto,
  type PayrollSettings,
  type RunCreateInput,
  type RunDetailDto,
  type RunDto,
  type TaxTableDto,
} from '@vantor/contracts';
import { api } from '@/lib/api';
import { useMe } from '@/features/auth/use-me';

/** Penggajian (M11, ADR-041) over the API. Every query lives under ['payroll'] so a mutation refreshes the module. */
const K = {
  all: ['payroll'] as const,
  runs: ['payroll', 'runs'] as const,
  run: (id: string) => ['payroll', 'run', id] as const,
  adjustments: (id: string) => ['payroll', 'run', id, 'adjustments'] as const,
  payments: (id: string) => ['payroll', 'run', id, 'payments'] as const,
  settings: ['payroll', 'settings'] as const,
  grades: ['payroll', 'grades'] as const,
  tariffs: ['payroll', 'tariffs'] as const,
  profiles: ['payroll', 'profiles'] as const,
  history: (id: string) => ['payroll', 'profile', id] as const,
  cash: ['payroll', 'cash-accounts'] as const,
};

export const useRuns = () => useQuery({ queryKey: K.runs, queryFn: () => api<RunDto[]>('/payroll/runs') });
export const useRun = (id: string) => useQuery({ queryKey: K.run(id), queryFn: () => api<RunDetailDto>(`/payroll/runs/${id}`), enabled: !!id });
export const useAdjustments = (id: string) => useQuery({ queryKey: K.adjustments(id), queryFn: () => api<PayAdjustmentDto[]>(`/payroll/runs/${id}/adjustments`), enabled: !!id });
export const usePayments = (id: string, enabled = true) => useQuery({ queryKey: K.payments(id), queryFn: () => api<PayPaymentDto[]>(`/payroll/runs/${id}/payments`), enabled: !!id && enabled });
export const usePayrollSettings = () => useQuery({ queryKey: K.settings, queryFn: () => api<PayrollSettings>('/payroll/settings') });
export const useGrades = () => useQuery({ queryKey: K.grades, queryFn: () => api<GradeDto[]>('/payroll/grades') });
export const useTaxTables = () => useQuery({ queryKey: K.tariffs, queryFn: () => api<TaxTableDto[]>('/payroll/tax-tables') });
export const usePayProfiles = () => useQuery({ queryKey: K.profiles, queryFn: () => api<PayProfileRowDto[]>('/payroll/profiles') });
export const useProfileHistory = (id: string | null) => useQuery({ queryKey: K.history(id ?? ''), queryFn: () => api<PayProfileDto[]>(`/payroll/profiles/${id}`), enabled: !!id });
export const useCashAccounts = (enabled: boolean) => useQuery({ queryKey: K.cash, queryFn: () => api<PayCashAccountDto[]>('/payroll/cash-accounts'), enabled, staleTime: 300_000 });

function usePayrollMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: K.all }) });
}
export const useCreateRun = () => usePayrollMutation((i: RunCreateInput) => api<RunDetailDto>('/payroll/runs', { method: 'POST', body: i }));
export const useDeleteRun = () => usePayrollMutation((id: string) => api<void>(`/payroll/runs/${id}`, { method: 'DELETE' }));
export const useRecalculate = () => usePayrollMutation((id: string) => api<RunDetailDto>(`/payroll/runs/${id}/recalculate`, { method: 'POST' }));
export const useAddAdjustment = () => usePayrollMutation(({ runId, input }: { runId: string; input: AdjustmentInput }) => api<RunDetailDto>(`/payroll/runs/${runId}/adjustments`, { method: 'POST', body: input }));
export const useRemoveAdjustment = () => usePayrollMutation(({ runId, id }: { runId: string; id: string }) => api<RunDetailDto>(`/payroll/runs/${runId}/adjustments/${id}`, { method: 'DELETE' }));
export const useCheckLine = () => usePayrollMutation(({ runId, employeeId, checked }: { runId: string; employeeId: string; checked: boolean }) => api<void>(`/payroll/runs/${runId}/lines/${employeeId}/check`, { method: 'POST', body: { checked } }));
export const useSubmitRun = () => usePayrollMutation((id: string) => api<RunDetailDto>(`/payroll/runs/${id}/submit`, { method: 'POST' }));
export const useWithdrawRun = () => usePayrollMutation((id: string) => api<RunDetailDto>(`/payroll/runs/${id}/withdraw`, { method: 'POST' }));
export const useCloseRun = () => usePayrollMutation((id: string) => api<RunDetailDto>(`/payroll/runs/${id}/close`, { method: 'POST' }));
export const useCreatePayment = () => usePayrollMutation(({ runId, input }: { runId: string; input: PayPaymentCreateInput }) => api<PayPaymentDto[]>(`/payroll/runs/${runId}/payments`, { method: 'POST', body: input }));
export const useMarkPayment = () => usePayrollMutation(({ paymentId, input }: { paymentId: string; input: PayPaymentMarkInput }) => api<PayPaymentDto[]>(`/payroll/payments/${paymentId}/mark`, { method: 'POST', body: input }));
export const useSaveSettings = () => usePayrollMutation((s: PayrollSettings) => api<PayrollSettings>('/payroll/settings', { method: 'PUT', body: s }));
export const useSaveGrade = () => usePayrollMutation(({ id, input }: { id: string | null; input: GradeInput }) => api<GradeDto>(id ? `/payroll/grades/${id}` : '/payroll/grades', { method: id ? 'PUT' : 'POST', body: input }));
export const useSaveProfile = () => usePayrollMutation((i: PayProfileInput) => api<PayProfileDto>('/payroll/profiles', { method: 'POST', body: i }));

/** Absensi › Gaji: the signed-in employee's own payslips (amounts only after the PIN). */
export const useMySlips = () => useQuery({ queryKey: ['payroll', 'my-slips'], queryFn: () => api<MySlipsDto>('/absensi/slips') });
export const useSetSlipPin = () => usePayrollMutation((i: SlipPinSetInput) => api<void>('/absensi/slips/pin', { method: 'PUT', body: i }));
export function useOpenSlip() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ runId, pin }: { runId: string; pin: string }) => api<MySlipDetailDto>(`/absensi/slips/${runId}/open`, { method: 'POST', body: { pin } }), onSettled: () => qc.invalidateQueries({ queryKey: ['payroll', 'my-slips'] }) });
}
export const useResetSlipPin = () => usePayrollMutation((employeeId: string) => api<void>(`/payroll/slip-pins/${employeeId}`, { method: 'DELETE' }));

/** Kasbon & pinjaman (v0.12.2). */
export const useMyLoans = () => useQuery({ queryKey: ['payroll', 'my-loans'], queryFn: () => api<MyLoansDto>('/absensi/loans') });
export const useRequestLoan = () => usePayrollMutation((i: LoanRequestInput) => api<LoanDto>('/absensi/loans', { method: 'POST', body: i }));
export const useDeferLoan = () => usePayrollMutation(({ id, input }: { id: string; input: LoanDeferInput }) => api<void>(`/absensi/loans/${id}/defer`, { method: 'POST', body: input }));
export const useLoans = (status?: LoanStatus) => useQuery({ queryKey: ['payroll', 'loans', status ?? 'all'], queryFn: () => api<LoanDto[]>('/payroll/loans', { query: { status } }) });
export const useLoanLeavers = () => useQuery({ queryKey: ['payroll', 'loans', 'leavers'], queryFn: () => api<LoanDto[]>('/payroll/loans/leavers') });
export const useDisburseLoans = () => usePayrollMutation((i: LoanDisburseInput) => api<{ id: string }>('/payroll/loans/disbursements', { method: 'POST', body: i }));
export const useMarkDisbursement = () => usePayrollMutation(({ id, input }: { id: string; input: LoanDisburseMarkInput }) => api<void>(`/payroll/loans/disbursements/${id}/mark`, { method: 'POST', body: input }));
export const usePrepayLoan = () => usePayrollMutation(({ id, input }: { id: string; input: LoanPrepayInput }) => api<void>(`/payroll/loans/${id}/prepay`, { method: 'POST', body: input }));
/** HR's step on a kasbon/loan or deferral request (the shared HR request decision). */
export const useDecideLoanRequest = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, decision, note }: { id: string; decision: 'SETUJU' | 'TOLAK'; note?: string }) => api(`/absensi/requests/${id}/decide`, { method: 'POST', body: { decision, note } }), onSuccess: () => qc.invalidateQueries() });
};

/** THR & bonus (v0.12.3). */
export const useThrProposals = () => useQuery({ queryKey: ['payroll', 'thr-proposals'], queryFn: () => api<ThrProposalDto[]>('/payroll/thr/proposals') });
export const useBonusRules = () => useQuery({ queryKey: ['payroll', 'bonus-rules'], queryFn: () => api<BonusRuleDto[]>('/payroll/bonus-rules') });
export const useSaveBonusRule = () => usePayrollMutation(({ id, input }: { id: string | null; input: BonusRuleInput }) => api<BonusRuleDto>(id ? `/payroll/bonus-rules/${id}` : '/payroll/bonus-rules', { method: id ? 'PUT' : 'POST', body: input }));
export const useArchiveBonusRule = () => usePayrollMutation((id: string) => api<void>(`/payroll/bonus-rules/${id}`, { method: 'DELETE' }));
export const usePreviewBonus = () => useMutation({ mutationFn: (i: BonusPreviewInput) => api<BonusPreviewDto>('/payroll/bonus/preview', { method: 'POST', body: i }) });
export const useBonusToMonthly = () => usePayrollMutation((i: BonusToMonthlyInput) => api<RunDetailDto>('/payroll/bonus/to-monthly', { method: 'POST', body: i }));
/** Religion lives on the HR employee (needs hr.employee.manage). */
export const useSetReligion = () => usePayrollMutation(({ employeeId, religion }: { employeeId: string; religion: Religion | null }) => api(`/hr/employees/${employeeId}`, { method: 'PATCH', body: { religion } }));

/** Bank upload file: fetched with the session cookie, saved by the browser (never stored server-side). */
export async function downloadBankFile(paymentId: string, format: BankFormat, path = 'payroll/payments'): Promise<void> {
  const res = await fetch(`/api/v1/${path}/${paymentId}/file?format=${format}`, { credentials: 'include' });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? 'File bank gagal dibuat.');
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `gaji-${format.toLowerCase()}.csv`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** v0.12.4 laporan & pajak tahunan. */
export const useTaxSettings = () =>
  useQuery({
    queryKey: ['payroll', 'tax-settings'],
    queryFn: () => api<TaxSettingsDto>('/payroll/tax/settings'),
  });
export const useSaveTaxSettings = () =>
  usePayrollMutation((i: TaxSettingsInput) =>
    api<TaxSettingsDto>('/payroll/tax/settings', { method: 'PUT', body: i }),
  );
export const useTaxIssues = (year: number, month?: string, branchId?: string) =>
  useQuery({
    queryKey: ['payroll', 'tax-issues', year, month ?? '', branchId ?? ''],
    queryFn: () =>
      api<TaxIssuesDto>('/payroll/tax/issues', { query: { year: String(year), month, branchId } }),
  });
export const usePph21Month = (month: string, branchId?: string) =>
  useQuery({
    queryKey: ['payroll', 'pph21', month, branchId ?? ''],
    queryFn: () => api<Pph21MonthDto>('/payroll/tax/pph21', { query: { month, branchId } }),
  });
export const useA1List = (year: number) =>
  useQuery({
    queryKey: ['payroll', 'a1', year],
    queryFn: () => api<A1ListDto>('/payroll/tax/a1', { query: { year: String(year) } }),
  });
export const useIssueA1 = () =>
  usePayrollMutation((year: number) =>
    api<{ issued: number; revised: number; skipped: number }>('/payroll/tax/a1/issue', {
      method: 'POST',
      body: { year },
    }),
  );
export const usePriorIncome = (employeeId: string | null, year: number) =>
  useQuery({
    queryKey: ['payroll', 'prior', employeeId ?? '', year],
    queryFn: () =>
      api<PriorIncomeDto[]>('/payroll/tax/prior', {
        query: { employeeId: employeeId ?? '', year: String(year) },
      }),
    enabled: !!employeeId,
  });
export const useAddPriorIncome = () =>
  usePayrollMutation((i: PriorIncomeInput) =>
    api<PriorIncomeDto[]>('/payroll/tax/prior', { method: 'POST', body: i }),
  );
export const useDeletePriorIncome = () =>
  usePayrollMutation((id: string) => api<void>(`/payroll/tax/prior/${id}`, { method: 'DELETE' }));
export const useCostReport = (from: string, to: string, group: PayReportGroup) =>
  useQuery({
    queryKey: ['payroll', 'report-cost', from, to, group],
    queryFn: () => api<CostReportDto>('/payroll/reports/cost', { query: { from, to, group } }),
  });
export const useBpjsReport = (from: string, to: string) =>
  useQuery({
    queryKey: ['payroll', 'report-bpjs', from, to],
    queryFn: () => api<BpjsReportDto>('/payroll/reports/bpjs', { query: { from, to } }),
  });
export const useCompareReport = (month: string, against: 'prev' | 'yoy', group: PayReportGroup) =>
  useQuery({
    queryKey: ['payroll', 'report-compare', month, against, group],
    queryFn: () =>
      api<CompareReportDto>('/payroll/reports/compare', { query: { month, against, group } }),
  });
export const useTrendReport = (to: string) =>
  useQuery({
    queryKey: ['payroll', 'report-trend', to],
    queryFn: () => api<TrendReportDto>('/payroll/reports/trend', { query: { to } }),
  });
export const useLaborCostCard = (enabled = true) =>
  useQuery({
    queryKey: ['payroll', 'report-card'],
    queryFn: () => api<LaborCostCardDto>('/payroll/reports/card'),
    enabled,
    staleTime: 60_000,
  });

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** GET a generated file (Excel, PDF, ZIP) with the session cookie and save it; nothing is stored server-side. */
export async function downloadFile(
  path: string,
  query: Record<string, string | undefined> = {},
  fallback = 'unduhan',
): Promise<void> {
  const qs = new URLSearchParams(
    Object.entries(query).filter((e): e is [string, string] => !!e[1]),
  ).toString();
  const res = await fetch(`/api/v1/${path}${qs ? `?${qs}` : ''}`, { credentials: 'include' });
  if (!res.ok)
    throw new Error((await res.json().catch(() => null))?.detail ?? 'Berkas gagal dibuat.');
  saveBlob(
    await res.blob(),
    /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallback,
  );
}

/** The employee's own 1721-A1 (opened with the slip PIN). */
export function useOpenTaxSlip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, pin }: { id: string; pin: string }) =>
      api<A1DetailDto>(`/absensi/slips/tax/${id}/open`, { method: 'POST', body: { pin } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['payroll', 'my-slips'] }),
  });
}
export async function downloadMyTaxSlip(id: string, pin: string): Promise<void> {
  const csrf = document.cookie.match(/(?:^|; )csrf=([^;]+)/)?.[1];
  const res = await fetch(`/api/v1/absensi/slips/tax/${id}/pdf`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(csrf ? { 'x-csrf-token': decodeURIComponent(csrf) } : {}),
    },
    body: JSON.stringify({ pin }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? 'PDF gagal dibuat.');
  saveBlob(
    await res.blob(),
    /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? '1721-A1.pdf',
  );
}

/** What the signed-in person may do in Penggajian. */
export function usePayrollAccess() {
  const { data: me } = useMe();
  const has = (k: string) => me?.permissions.includes(k) ?? false;
  return { ready: !!me, view: has(P.payroll.view), prepare: has(P.payroll.prepare), amounts: has(P.payroll.amounts), pay: has(P.payroll.pay), settings: has(P.payroll.settings) };
}
