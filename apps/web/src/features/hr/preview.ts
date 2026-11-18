import { useSyncExternalStore } from 'react';
import { P } from '@vantor/contracts';

/**
 * Frontend phase of M10 (ADR-039): HRD & Absensi run on sample data. They are visible only when the
 * sample source is on — `NEXT_PUBLIC_HR_DATA=mock`, or by default in development — and only to
 * people who can see the whole system (owner/admin), so real employees never see half-built pages.
 */
const flag = process.env.NEXT_PUBLIC_HR_DATA;
const built: 'mock' | 'api' | 'off' = flag === 'mock' || flag === 'api' || flag === 'off' ? flag : process.env.NODE_ENV === 'production' ? 'off' : 'mock';

/**
 * Phase B (B3+): outside production a browser can switch HRD between the sample data and the API
 * without restarting the dev server — `localStorage['vantor.hr.data'] = 'api' | 'mock'` — so the
 * parts the API already serves can be tried on real data. `off` builds cannot be switched on.
 */
function runtime(): 'mock' | 'api' | null {
  if (built === 'off' || process.env.NODE_ENV === 'production' || typeof window === 'undefined') return null;
  try {
    const v = window.localStorage.getItem('vantor.hr.data');
    return v === 'api' || v === 'mock' ? v : null;
  } catch {
    return null;
  }
}
export const HR_DATA_SOURCE: 'mock' | 'api' | 'off' = runtime() ?? built;

const noop = () => () => {};
/**
 * The source for rendering: the build value while hydrating (the server cannot see localStorage),
 * then the browser's choice — avoids a hydration mismatch when the runtime switch is set.
 */
export function useHrDataSource(): 'mock' | 'api' | 'off' {
  return useSyncExternalStore(noop, () => HR_DATA_SOURCE, () => built);
}

/** Permissions the preview adds for an admin while the API does not grant them yet. */
export const HR_PREVIEW_PERMISSIONS: string[] = [...Object.values(P.hr), ...Object.values(P.attendance)];

export function withHrPreview(permissions: string[]): string[] {
  if (HR_DATA_SOURCE !== 'mock' || !permissions.includes(P.system.view)) return permissions;
  const set = new Set(permissions);
  for (const p of HR_PREVIEW_PERMISSIONS) set.add(p);
  return [...set];
}
