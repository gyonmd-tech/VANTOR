'use client';

import type { MeResponse } from '@sinergi/contracts';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: () => api<MeResponse>('/auth/me'), staleTime: 5 * 60_000 });
}

/** UI-only permission check (hides buttons). The API always re-checks. */
export function useCan(permission: string): boolean {
  const { data } = useMe();
  return data?.permissions.includes(permission) ?? false;
}
