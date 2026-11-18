'use client';

import { effectivePermissions, type MeResponse } from '@vantor/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import { withHrPreview } from '@/features/hr/preview';
import { parseOff, useModulesOffKey } from '@/features/admin/modules/preview-store';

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
  // M10 frontend phase (ADR-039): an admin previews HRD & Absensi on sample data.
  // F9: modules switched off in the Administrasi › Modul preview drop their permissions (ADR-037 §3).
  const offKey = useModulesOffKey();
  const data = useMemo(() => {
    if (!q.data) return undefined;
    const off = parseOff(offKey);
    return { ...q.data, permissions: effectivePermissions(withHrPreview(q.data.permissions), (m) => !off.includes(m)) };
  }, [q.data, offKey]);
  return { ...q, data: hydrated ? data : undefined };
}

/** UI-only permission check (hides buttons). The API always re-checks. */
export function useCan(permission: string): boolean {
  const { data } = useMe();
  return data?.permissions.includes(permission) ?? false;
}
