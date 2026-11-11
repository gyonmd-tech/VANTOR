'use client';

import { DELIVERY_STATUSES, RECEIPT_METHODS, SALES_RETURN_STATUSES, SO_STATUSES } from '@vantor/contracts';
import { Badge, type Tone } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { useMe } from '@/features/auth/use-me';
import { useCustomers, useSalesmen } from './api';

const LABELS = { order: SO_STATUSES, delivery: DELIVERY_STATUSES, return: SALES_RETURN_STATUSES, ar: { OPEN: 'Belum lunas', PAID: 'Lunas' } } as const;
const TONE: Record<string, Tone> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  CONFIRMED: 'accent',
  PARTIAL: 'info',
  DELIVERED: 'success',
  CLOSED: 'neutral',
  CANCELLED: 'neutral',
  IN_TRANSIT: 'info',
  REJECTED: 'danger',
  APPROVED: 'accent',
  RECEIVED: 'success',
  OPEN: 'info',
  PAID: 'ink',
};

export function SalesStatus({ kind, status }: { kind: keyof typeof LABELS; status: string }) {
  return <Badge tone={TONE[status] ?? 'neutral'}>{(LABELS[kind] as Record<string, string>)[status] ?? status}</Badge>;
}
export function statusOptions(kind: keyof typeof LABELS) {
  return [{ value: '', label: 'Semua' }, ...Object.entries(LABELS[kind]).map(([value, label]) => ({ value, label }))];
}
export const methodLabel = (m: string) => (RECEIPT_METHODS as Record<string, string>)[m] ?? m;
export const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)) : '—');

/** Wholesale customers; a field salesman only sees his own (SAL-R09). */
export function CustomerSelect({ id, value, onChange, variant = 'field', allowAll }: { id?: string; value: string; onChange: (v: string) => void; variant?: 'field' | 'filter'; allowAll?: boolean }) {
  const { data } = useCustomers();
  const { data: me } = useMe();
  const field = !!me && me.roles.includes('SALESMAN') && !me.roles.some((r) => ['SALES_ADMIN', 'SALES_MANAGER', 'ADMIN'].includes(r));
  const options = [
    ...(allowAll ? [{ value: '', label: 'Semua' }] : []),
    ...(data?.data ?? [])
      .filter((p) => p.isActive && p.customer && (!field || p.customer.salesman?.id === me!.id))
      .map((p) => ({ value: p.id, label: p.code, description: `${p.name}${p.customer?.priceList ? ` · ${p.customer.priceList.code}` : ''}` })),
  ];
  return <Dropdown id={id} label={id ? undefined : 'Pelanggan'} variant={variant} prefix={variant === 'filter' ? 'Pelanggan' : undefined} placeholder="Pilih pelanggan" value={value} onChange={onChange} options={options} searchable />;
}

export function SalesmanSelect({ id, value, onChange, variant = 'field', allowAll }: { id?: string; value: string; onChange: (v: string) => void; variant?: 'field' | 'filter'; allowAll?: boolean }) {
  const { data } = useSalesmen();
  const options = [...(allowAll ? [{ value: '', label: 'Semua' }] : []), ...(data ?? []).map((s) => ({ value: s.id, label: s.name, description: s.username }))];
  return <Dropdown id={id} label={id ? undefined : 'Salesman'} variant={variant} prefix={variant === 'filter' ? 'Salesman' : undefined} placeholder="Pilih salesman" value={value} onChange={onChange} options={options} />;
}

/** True for a salesman who is not also admin/manager (UI mirrors SAL-R09). */
export function useIsFieldSalesman(): boolean {
  const { data: me } = useMe();
  return !!me && me.roles.includes('SALESMAN') && !me.roles.some((r) => ['SALES_ADMIN', 'SALES_MANAGER', 'ADMIN'].includes(r));
}
