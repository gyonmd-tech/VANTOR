import { DomainError } from '@vantor/domain-kit';

export const SUPER_ROLE_CODE = 'ADMIN';

type Target = { id: string; isActive: boolean; roleIds: string[] };
type Patch = { isActive?: boolean; roleIds?: string[] };

/**
 * CORE-R09: an admin cannot lock themselves out — no self-deactivation and no removing one's own
 * ADMIN role. Pure so it is unit-tested without a database.
 */
export function assertSelfEditAllowed(actorId: string, target: Target, patch: Patch, adminRoleId: string): void {
  if (target.id !== actorId) return;
  if (patch.isActive === false) {
    throw new DomainError('CORE_USER_SELF_DEACTIVATE_FORBIDDEN', 'Anda tidak bisa menonaktifkan akun sendiri.');
  }
  if (patch.roleIds && target.roleIds.includes(adminRoleId) && !patch.roleIds.includes(adminRoleId)) {
    throw new DomainError('CORE_USER_SELF_ADMIN_REMOVAL_FORBIDDEN', 'Anda tidak bisa mencabut peran ADMIN milik sendiri.');
  }
}

/** CORE-R10: sessions must be revoked when a user is deactivated or their access shrinks. */
export function mustRevokeSessions(target: Target, patch: Patch): boolean {
  if (patch.isActive === false && target.isActive) return true;
  if (patch.roleIds && target.roleIds.some((r) => !patch.roleIds!.includes(r))) return true;
  return false;
}

/** CORE-R11: system roles (ADMIN) are read-only; roles still in use cannot be deleted. */
export function assertRoleEditable(role: { isSystem: boolean; code: string }): void {
  if (role.isSystem) {
    throw new DomainError('CORE_ROLE_SYSTEM_READONLY', `Peran ${role.code} adalah peran sistem dan tidak bisa diubah.`);
  }
}

export function assertRoleDeletable(role: { isSystem: boolean; code: string }, usage: { users: number; rules: number }): void {
  assertRoleEditable(role);
  if (usage.users > 0) {
    throw new DomainError('CORE_ROLE_IN_USE_CONFLICT', `Peran masih dipakai ${usage.users} pengguna.`);
  }
  if (usage.rules > 0) {
    throw new DomainError('CORE_ROLE_IN_USE_CONFLICT', `Peran masih dipakai ${usage.rules} aturan approval.`);
  }
}

/** Every requested permission must exist in the code registry. */
export function assertKnownPermissions(requested: string[], known: ReadonlySet<string>): string[] {
  const unknown = requested.filter((p) => !known.has(p));
  if (unknown.length > 0) {
    throw new DomainError('CORE_UNKNOWN_PERMISSION', `Izin tidak dikenal: ${unknown.join(', ')}`);
  }
  return [...new Set(requested)].sort();
}
