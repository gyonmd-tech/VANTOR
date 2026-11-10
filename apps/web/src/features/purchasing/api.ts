'use client';

import type {
  InvoiceDto,
  InvoiceSummaryDto,
  LastPriceDto,
  OpenReceiptLineDto,
  OpenRequestLineDto,
  OrderDto,
  OrderSummaryDto,
  OutstandingRowDto,
  Paginated,
  PartnerDto,
  PurchasingSummaryDto,
  ReceiptDto,
  ReceiptSummaryDto,
  RequestDto,
  RequestSummaryDto,
  ReturnDto,
  ReturnSummaryDto,
} from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Query hooks for the Purchasing area (M3). */

export const purKeys = {
  all: ['purchasing'] as const,
  list: (kind: string, q: object) => ['purchasing', kind, q] as const,
  one: (kind: string, id: string) => ['purchasing', kind, 'one', id] as const,
};

type ListQ = { status?: string; supplierId?: string; warehouseId?: string; q?: string; page: number };
const list = <T>(kind: string, url: string) => (q: ListQ) =>
  useQuery({ queryKey: purKeys.list(kind, q), queryFn: () => api<Paginated<T>>(url, { query: { ...q, pageSize: 20 } }), placeholderData: keepPreviousData });
const one = <T>(kind: string, url: string) => (id: string | null) =>
  useQuery({ queryKey: purKeys.one(kind, id ?? ''), queryFn: () => api<T>(`${url}/${id}`), enabled: !!id });

export const useRequests = list<RequestSummaryDto>('requests', '/purchasing/requests');
export const useRequest = one<RequestDto>('requests', '/purchasing/requests');
export const useOrders = list<OrderSummaryDto>('orders', '/purchasing/orders');
export const useOrder = one<OrderDto>('orders', '/purchasing/orders');
export const useReceipts = list<ReceiptSummaryDto>('receipts', '/purchasing/receipts');
export const useReceipt = one<ReceiptDto>('receipts', '/purchasing/receipts');
export const useReturns = list<ReturnSummaryDto>('returns', '/purchasing/returns');
export const useReturn = one<ReturnDto>('returns', '/purchasing/returns');
export const useInvoices = list<InvoiceSummaryDto>('invoices', '/purchasing/invoices');
export const useInvoice = one<InvoiceDto>('invoices', '/purchasing/invoices');

export const useOpenRequestLines = (warehouseId: string, enabled = true) =>
  useQuery({ queryKey: purKeys.list('open-requests', { warehouseId }), queryFn: () => api<OpenRequestLineDto[]>('/purchasing/requests/open-lines', { query: { warehouseId } }), enabled });

export const useOpenReceiptLines = (supplierId: string, purpose: 'invoice' | 'return') =>
  useQuery({
    queryKey: purKeys.list('open-receipts', { supplierId, purpose }),
    queryFn: () => api<OpenReceiptLineDto[]>('/purchasing/receipts/open-lines', { query: { supplierId, purpose } }),
    enabled: !!supplierId,
  });

export const useOutstanding = (q: { warehouseId?: string; supplierId?: string }) =>
  useQuery({ queryKey: purKeys.list('outstanding', q), queryFn: () => api<OutstandingRowDto[]>('/purchasing/orders/outstanding', { query: q }) });

export const usePurchasingSummary = (enabled: boolean) =>
  useQuery({ queryKey: purKeys.list('summary', {}), queryFn: () => api<PurchasingSummaryDto>('/purchasing/summary'), enabled, refetchInterval: 60_000 });

/** Suppliers (needs core.partner.view; purchasing & finance roles have it). */
export const useSuppliers = (enabled = true) =>
  useQuery({
    queryKey: ['partners', 'suppliers'],
    queryFn: () => api<Paginated<PartnerDto>>('/partners', { query: { role: 'supplier', pageSize: 200 } }),
    enabled,
    staleTime: 5 * 60_000,
  });

export const fetchLastPrices = (supplierId: string, productIds: string[]) =>
  productIds.length ? api<LastPriceDto[]>('/purchasing/last-prices', { query: { supplierId, productIds: productIds.join(',') } }) : Promise.resolve([] as LastPriceDto[]);
