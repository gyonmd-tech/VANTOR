'use client';

import type { MeResponse } from '@vantor/contracts';
import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api } from '@/lib/api';

const noopSubscribe = () => () => {};

/** False during SSR and the hydration render, true afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/**
 * The signed-in user. The server never knows the user (session is checked by the API), so the
 * data is withheld until after hydration: otherwise permission-dependent UI would render
 * differently on server and client and React would throw a hydration mismatch.
 */
export function useMe() {
  const hydrated = useHydrated();
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<MeResponse>('/auth/me'), staleTime: 5 * 60_000 });
  return { ...q, data: hydrated ? q.data : undefined };
}

/** UI-only permission check (hides buttons). The API always re-checks. */
export function useCan(permission: string): boolean {
  const { data } = useMe();
  return data?.permissions.includes(permission) ?? false;
}
