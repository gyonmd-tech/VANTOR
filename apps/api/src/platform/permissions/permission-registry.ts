/** A permission declared in code by a module's `public/permissions.ts`. */
export type PermissionDef = { key: string; description: string; /** false = not granted to ADMIN automatically */ admin?: boolean };

const KEY = /^[a-z]+\.[a-z_]+\.[a-z_]+$/;

/** Validates and de-duplicates module permission lists. Pure, so it is unit-tested. */
export function collectPermissions(...groups: PermissionDef[][]): PermissionDef[] {
  const seen = new Map<string, PermissionDef>();
  for (const p of groups.flat()) {
    if (!KEY.test(p.key)) throw new Error(`Invalid permission key: ${p.key}`);
    if (seen.has(p.key)) throw new Error(`Duplicate permission key: ${p.key}`);
    seen.set(p.key, p);
  }
  return [...seen.values()];
}
