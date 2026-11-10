'use client';

import type { InventorySummaryDto } from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const useInventorySummary = (warehouseId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['inventory', 'summary', warehouseId],
    queryFn: () => api<InventorySummaryDto>('/inventory/summary', { query: { warehouseId } }),
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
