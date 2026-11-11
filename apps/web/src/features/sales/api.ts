'use client';

import type {
  ArAgingRowDto,
  ArItemDto,
  ArSummaryDto,
  CollectorBalanceDto,
  CustomerReceiptDto,
  DeliveryDto,
  DeliverySummaryDto,
  Paginated,
  PartnerDto,
  PromotionDto,
  SalesInvoiceDto,
  SalesInvoiceSummaryDto,
  SalesReportRowDto,
  SalesReturnDto,
  SalesSummaryDto,
  SalesmanDepositDto,
  SoDto,
  SoSummaryDto,
} from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Query hooks for the Sales area (M5). */
export const salesKeys = {
  all: ['sales'] as const,
  of: (kind: string, q: object = {}) => ['sales', kind, q] as const,
};
type Q = Record<string, string | number | boolean | undefined>;
const clean = (q: Q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined && v !== false)) as Q;
const list = <T>(kind: string, url: string, pageSize = 20) => (q: Q, enabled = true) =>
  useQuery({ queryKey: salesKeys.of(kind, q), queryFn: () => api<Paginated<T>>(url, { query: clean({ pageSize, ...q }) }), placeholderData: keepPreviousData, enabled });
const one = <T>(kind: string, url: string) => (id: string | null) => useQuery({ queryKey: salesKeys.of(kind, { id }), queryFn: () => api<T>(`${url}/${id}`), enabled: !!id });

export const useOrders = list<SoSummaryDto>('orders', '/sales/orders');
export const useOrder = one<SoDto>('order', '/sales/orders');
export const useDeliveries = list<DeliverySummaryDto>('deliveries', '/sales/deliveries');
export const useDelivery = one<DeliveryDto>('delivery', '/sales/deliveries');
export const useInvoices = list<SalesInvoiceSummaryDto>('invoices', '/sales/invoices');
export const useInvoice = one<SalesInvoiceDto>('invoice', '/sales/invoices');
export const useArItems = list<ArItemDto>('ar', '/sales/ar', 50);
export const useReceipts = list<CustomerReceiptDto>('receipts', '/sales/receipts');
export const useDeposits = list<SalesmanDepositDto>('deposits', '/sales/deposits');
export const useReturns = list<SalesReturnDto>('returns', '/sales/returns');

export const useArSummary = () => useQuery({ queryKey: salesKeys.of('ar-summary'), queryFn: () => api<ArSummaryDto>('/sales/ar/summary') });
export const useArAging = (enabled = true) => useQuery({ queryKey: salesKeys.of('ar-aging'), queryFn: () => api<ArAgingRowDto[]>('/sales/ar/aging'), enabled });
export const useCollectorBalances = () => useQuery({ queryKey: salesKeys.of('balances'), queryFn: () => api<CollectorBalanceDto[]>('/sales/collector-balances') });
export const useSalesmen = (enabled = true) => useQuery({ queryKey: salesKeys.of('salesmen'), queryFn: () => api<{ id: string; name: string; username: string }[]>('/sales/salesmen'), staleTime: 5 * 60_000, enabled });
export const usePromotions = () => useQuery({ queryKey: salesKeys.of('promotions'), queryFn: () => api<PromotionDto[]>('/pricing/promotions') });
export const useSalesSummary = (enabled: boolean) => useQuery({ queryKey: salesKeys.of('summary'), queryFn: () => api<SalesSummaryDto>('/sales/summary'), enabled, refetchInterval: 60_000 });
export const useSalesReport = (q: { from: string; to: string; groupBy: string }) =>
  useQuery({ queryKey: salesKeys.of('report', q), queryFn: () => api<SalesReportRowDto[]>('/sales/reports/sales', { query: q }), placeholderData: keepPreviousData });

/** Customers (wholesale), with their salesman — a salesman only picks his own (SAL-R09). */
export const useCustomers = () =>
  useQuery({ queryKey: ['partners', 'customers'], queryFn: () => api<Paginated<PartnerDto>>('/partners', { query: { role: 'customer', pageSize: 200 } }), staleTime: 5 * 60_000 });
