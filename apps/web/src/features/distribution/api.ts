'use client';

import type {
  DeliveryPerformanceDto,
  DistributionSummaryDto,
  EmployeeDto,
  FleetUtilizationRow,
  OfflineConflictDto,
  Paginated,
  PickAlternativeDto,
  PickListDto,
  PickListSummaryDto,
  PickableDeliveryDto,
  TripCandidateDto,
  TripDto,
  TripExpenseReportRow,
  TripSummaryDto,
  VehicleDto,
} from '@vantor/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Query hooks for the Distribution area (M6). */
export const distKeys = {
  all: ['distribution'] as const,
  of: (kind: string, q: object = {}) => ['distribution', kind, q] as const,
};
type Q = Record<string, string | number | boolean | undefined>;
const clean = (q: Q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined && v !== false)) as Q;

export const useVehicles = (enabled = true) => useQuery({ queryKey: distKeys.of('vehicles'), queryFn: () => api<VehicleDto[]>('/vehicles'), enabled });
export const useEmployees = (enabled = true) => useQuery({ queryKey: distKeys.of('employees'), queryFn: () => api<EmployeeDto[]>('/employees'), enabled });
export const useDriverUsers = (enabled: boolean) => useQuery({ queryKey: distKeys.of('driver-users'), queryFn: () => api<{ id: string; username: string; fullName: string }[]>('/employees/driver-users'), enabled });

export const usePickLists = (q: Q) => useQuery({ queryKey: distKeys.of('pick-lists', q), queryFn: () => api<Paginated<PickListSummaryDto>>('/distribution/pick-lists', { query: clean({ pageSize: 20, ...q }) }), placeholderData: keepPreviousData });
export const usePickList = (id: string | null) => useQuery({ queryKey: distKeys.of('pick-list', { id }), queryFn: () => api<PickListDto>(`/distribution/pick-lists/${id}`), enabled: !!id });
export const usePickable = (warehouseId: string, enabled: boolean) =>
  useQuery({ queryKey: distKeys.of('pickable', { warehouseId }), queryFn: () => api<PickableDeliveryDto[]>('/distribution/pickable-deliveries', { query: { warehouseId } }), enabled: enabled && !!warehouseId });
export const usePickAlternatives = (id: string, lineId: string | null) =>
  useQuery({ queryKey: distKeys.of('alternatives', { id, lineId }), queryFn: () => api<PickAlternativeDto[]>(`/distribution/pick-lists/${id}/lines/${lineId}/alternatives`), enabled: !!lineId });

export const useTrips = (q: Q) => useQuery({ queryKey: distKeys.of('trips', q), queryFn: () => api<Paginated<TripSummaryDto>>('/distribution/trips', { query: clean({ pageSize: 20, ...q }) }), placeholderData: keepPreviousData });
export const useTrip = (id: string | null) => useQuery({ queryKey: distKeys.of('trip', { id }), queryFn: () => api<TripDto>(`/distribution/trips/${id}`), enabled: !!id });
export const useTripCandidates = (warehouseId: string, exceptTripId?: string) =>
  useQuery({ queryKey: distKeys.of('candidates', { warehouseId, exceptTripId }), queryFn: () => api<TripCandidateDto[]>('/distribution/trip-candidates', { query: { warehouseId, exceptTripId } }), enabled: !!warehouseId });
export const useConflicts = (enabled: boolean) => useQuery({ queryKey: distKeys.of('conflicts'), queryFn: () => api<OfflineConflictDto[]>('/distribution/offline-conflicts'), enabled, refetchInterval: 60_000 });
export const useDistributionSummary = (enabled: boolean) => useQuery({ queryKey: distKeys.of('summary'), queryFn: () => api<DistributionSummaryDto>('/distribution/summary'), enabled, refetchInterval: 60_000 });

type Range = { from: string; to: string };
export const usePerformance = (q: Range) => useQuery({ queryKey: distKeys.of('r-performance', q), queryFn: () => api<DeliveryPerformanceDto>('/distribution/reports/delivery-performance', { query: q }), placeholderData: keepPreviousData });
export const useFleetReport = (q: Range) => useQuery({ queryKey: distKeys.of('r-fleet', q), queryFn: () => api<FleetUtilizationRow[]>('/distribution/reports/fleet-utilization', { query: q }), placeholderData: keepPreviousData });
export const useExpenseReport = (q: Range) => useQuery({ queryKey: distKeys.of('r-expenses', q), queryFn: () => api<TripExpenseReportRow[]>('/distribution/reports/expenses', { query: q }), placeholderData: keepPreviousData });
export const useOfficeCashAccounts = (enabled = true) =>
  useQuery({ queryKey: distKeys.of('cash-accounts'), queryFn: () => api<{ id: string; code: string; name: string; kind: string }[]>('/distribution/cash-accounts'), staleTime: 5 * 60_000, enabled });
