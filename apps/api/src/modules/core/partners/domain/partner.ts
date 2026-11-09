import { DomainError } from '@vantor/domain-kit';

/** CORE-R19: exactly one primary address among active addresses (when there is any). */
export function normalizePrimary<T extends { id: string; isPrimary: boolean; isActive: boolean }>(addresses: T[], preferId?: string): T[] {
  const active = addresses.filter((a) => a.isActive);
  if (active.length === 0) return addresses.map((a) => ({ ...a, isPrimary: false }));
  const wanted = (preferId && active.find((a) => a.id === preferId)) || active.find((a) => a.isPrimary) || active[0]!;
  return addresses.map((a) => ({ ...a, isPrimary: a.id === wanted.id }));
}

/** CORE-R19: a partner is at least a customer or a supplier. */
export function assertHasRole(p: { isCustomer: boolean; isSupplier: boolean }): void {
  if (!p.isCustomer && !p.isSupplier) {
    throw new DomainError('CORE_PARTNER_ROLE_REQUIRED', 'Mitra harus pelanggan, supplier, atau keduanya.');
  }
}
