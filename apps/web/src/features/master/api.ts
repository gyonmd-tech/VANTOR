'use client';

import type {
  CatalogItemDto,
  DataHubEntityDto,
  ImportJobDto,
  Paginated,
  PartnerDto,
  PriceHistoryDto,
  PriceListDto,
  PriceRowDto,
} from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Query hooks for M1b master data, prices and the Data Hub. */

export const masterKeys = {
  catalog: (kind: 'categories' | 'brands') => ['catalog', kind] as const,
  partners: (q: object) => ['partners', q] as const,
  priceLists: ['pricing', 'lists'] as const,
  prices: (q: object) => ['pricing', 'prices', q] as const,
  priceHistory: (productId: string) => ['pricing', 'history', productId] as const,
  hubEntities: ['data-hub', 'entities'] as const,
  hubJobs: ['data-hub', 'jobs'] as const,
};

export const useCatalog = (kind: 'categories' | 'brands') =>
  useQuery({ queryKey: masterKeys.catalog(kind), queryFn: () => api<CatalogItemDto[]>(`/catalog/${kind}`), staleTime: 60_000 });

export const usePartners = (q: { q?: string; role?: string; page: number }) =>
  useQuery({
    queryKey: masterKeys.partners(q),
    queryFn: () => api<Paginated<PartnerDto>>('/partners', { query: { ...q, pageSize: 20 } }),
    placeholderData: keepPreviousData,
  });

export const usePriceLists = () => useQuery({ queryKey: masterKeys.priceLists, queryFn: () => api<PriceListDto[]>('/pricing/lists'), staleTime: 5 * 60_000 });

export const usePrices = (q: { priceListId?: string; branchId?: string; q?: string; page: number }) =>
  useQuery({
    queryKey: masterKeys.prices(q),
    queryFn: () => api<Paginated<PriceRowDto>>('/pricing/prices', { query: { ...q, pageSize: 50 } }),
    enabled: !!q.priceListId,
    placeholderData: keepPreviousData,
  });

export const usePriceHistory = (productId: string) =>
  useQuery({ queryKey: masterKeys.priceHistory(productId), queryFn: () => api<PriceHistoryDto[]>(`/pricing/products/${productId}/history`) });

export const useHubEntities = () => useQuery({ queryKey: masterKeys.hubEntities, queryFn: () => api<DataHubEntityDto[]>('/data-hub/entities'), staleTime: Infinity });
export const useHubJobs = () => useQuery({ queryKey: masterKeys.hubJobs, queryFn: () => api<ImportJobDto[]>('/data-hub/imports') });

/** Today's business date in Jakarta (YYYY-MM-DD), for date inputs. */
export const jakartaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
