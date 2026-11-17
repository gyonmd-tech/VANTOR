import { P } from '@vantor/contracts';

/**
 * Frontend phase of M10 (ADR-039): HRD & Absensi run on sample data. They are visible only when the
 * sample source is on — `NEXT_PUBLIC_HR_DATA=mock`, or by default in development — and only to
 * people who can see the whole system (owner/admin), so real employees never see half-built pages.
 */
const flag = process.env.NEXT_PUBLIC_HR_DATA;
export const HR_DATA_SOURCE: 'mock' | 'api' | 'off' = flag === 'mock' || flag === 'api' || flag === 'off' ? flag : process.env.NODE_ENV === 'production' ? 'off' : 'mock';

/** Permissions the preview adds for an admin while the API does not grant them yet. */
export const HR_PREVIEW_PERMISSIONS: string[] = [...Object.values(P.hr), ...Object.values(P.attendance)];

export function withHrPreview(permissions: string[]): string[] {
  if (HR_DATA_SOURCE !== 'mock' || !permissions.includes(P.system.view)) return permissions;
  const set = new Set(permissions);
  for (const p of HR_PREVIEW_PERMISSIONS) set.add(p);
  return [...set];
}
