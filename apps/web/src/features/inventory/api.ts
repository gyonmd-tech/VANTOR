'use client';

import type {
  AdjustmentDto,
  AdjustmentSummaryDto,
  CountDto,
  CountSummaryDto,
  NearExpiryDto,
  Paginated,
  ReorderRowDto,
  StockCardDto,
  StockExceptionDto,
  StockRowDto,
  TransferDto,
  TransferSummaryDto,
  WarehouseBrief,
} from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Query hooks for the Inventory area (M2). */

export type WarehouseWithLocations = WarehouseBrief & { accessible: boolean; locations: { id: string; code: string; type: string }[] };
export type ScanResult = {
  product: { id: string; code: string; name: string; baseUom: string };
  uomCode: string;
  factor: string;
  trackBatch: boolean;
  uoms: { uomCode: string; factor: string }[];
};
export type BatchOption = { id: string; batchNo: string; expiryDate: string | null; locationId: string | null; qtyOnHand: string };

export const invKeys = {
  all: ['inventory'] as const,
  warehouses: ['inventory', 'warehouses'] as const,
  stock: (q: object) => ['inventory', 'stock', q] as const,
  card: (q: object) => ['inventory', 'card', q] as const,
  transfers: (q: object) => ['inventory', 'transfers', q] as const,
  transfer: (id: string) => ['inventory', 'transfer', id] as const,
  counts: (q: object) => ['inventory', 'counts', q] as const,
  count: (id: string) => ['inventory', 'count', id] as const,
  adjustments: (q: object) => ['inventory', 'adjustments', q] as const,
  adjustment: (id: string) => ['inventory', 'adjustment', id] as const,
  exceptions: (w: string) => ['inventory', 'exceptions', w] as const,
  nearExpiry: (q: object) => ['inventory', 'near-expiry', q] as const,
  reorder: (q: object) => ['inventory', 'reorder', q] as const,
};

export const useWarehouses = () =>
  useQuery({ queryKey: invKeys.warehouses, queryFn: () => api<WarehouseWithLocations[]>('/inventory/warehouses'), staleTime: 5 * 60_000 });

export const useStock = (q: { warehouseId?: string; q?: string; groupBy: 'product' | 'location'; page: number }) =>
  useQuery({
    queryKey: invKeys.stock(q),
    queryFn: () => api<Paginated<StockRowDto>>('/inventory/stock', { query: { ...q, pageSize: 50 } }),
    placeholderData: keepPreviousData,
  });

export const useStockCard = (q: { productId: string; warehouseId?: string; from?: string; to?: string; page: number }) =>
  useQuery({
    queryKey: invKeys.card(q),
    queryFn: () => api<StockCardDto>('/inventory/stock-card', { query: { ...q, pageSize: 100 } }),
    enabled: !!q.productId,
    placeholderData: keepPreviousData,
  });

type DocQuery = { status?: string; warehouseId?: string; q?: string; page: number };

export const useTransfers = (q: DocQuery) =>
  useQuery({ queryKey: invKeys.transfers(q), queryFn: () => api<Paginated<TransferSummaryDto>>('/inventory/transfers', { query: { ...q, pageSize: 20 } }), placeholderData: keepPreviousData });
export const useTransfer = (id: string) => useQuery({ queryKey: invKeys.transfer(id), queryFn: () => api<TransferDto>(`/inventory/transfers/${id}`), enabled: !!id });

export const useCounts = (q: DocQuery) =>
  useQuery({ queryKey: invKeys.counts(q), queryFn: () => api<Paginated<CountSummaryDto>>('/inventory/counts', { query: { ...q, pageSize: 20 } }), placeholderData: keepPreviousData });
export const useCount = (id: string) => useQuery({ queryKey: invKeys.count(id), queryFn: () => api<CountDto>(`/inventory/counts/${id}`), enabled: !!id });

export const useAdjustments = (q: DocQuery) =>
  useQuery({
    queryKey: invKeys.adjustments(q),
    queryFn: () => api<Paginated<AdjustmentSummaryDto>>('/inventory/adjustments', { query: { ...q, pageSize: 20 } }),
    placeholderData: keepPreviousData,
  });
export const useAdjustment = (id: string | null) =>
  useQuery({ queryKey: invKeys.adjustment(id ?? ''), queryFn: () => api<AdjustmentDto>(`/inventory/adjustments/${id}`), enabled: !!id });

export const useExceptions = (warehouseId: string) =>
  useQuery({ queryKey: invKeys.exceptions(warehouseId), queryFn: () => api<StockExceptionDto[]>('/inventory/exceptions', { query: { warehouseId } }) });
export const useNearExpiry = (q: { days: number; warehouseId?: string }) =>
  useQuery({ queryKey: invKeys.nearExpiry(q), queryFn: () => api<NearExpiryDto[]>('/inventory/near-expiry', { query: q }) });

export const useReorder = (q: { warehouseId?: string; onlyNeeded: boolean }) =>
  useQuery({ queryKey: invKeys.reorder(q), queryFn: () => api<ReorderRowDto[]>('/inventory/reorder', { query: { ...q, onlyNeeded: String(q.onlyNeeded) } }) });

export const scanCode = (code: string) => api<ScanResult>('/inventory/scan', { query: { code } });
export const fetchBatches = (productId: string, warehouseId: string) => api<BatchOption[]>('/inventory/batches', { query: { productId, warehouseId } });
