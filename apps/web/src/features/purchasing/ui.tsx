'use client';

import { INVOICE_STATUSES, ORDER_STATUSES, PURCHASE_RETURN_STATUSES, REQUEST_STATUSES } from '@vantor/contracts';
import { Badge, type Tone } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { useSuppliers } from './api';

const LABELS = { request: REQUEST_STATUSES, order: ORDER_STATUSES, return: PURCHASE_RETURN_STATUSES, invoice: INVOICE_STATUSES } as const;
const TONE: Record<string, Tone> = {
  DRAFT: 'neutral',
  SUBMITTED: 'warning',
  PARTIAL: 'info',
  DONE: 'success',
  PENDING_APPROVAL: 'warning',
  APPROVED: 'accent',
  RECEIVED: 'success',
  CLOSED: 'neutral',
  CANCELLED: 'neutral',
  POSTED: 'success',
  REJECTED: 'danger',
  READY: 'success',
  PAID: 'ink',
};

export function PurStatus({ kind, status }: { kind: keyof typeof LABELS; status: string }) {
  return <Badge tone={TONE[status] ?? 'neutral'}>{(LABELS[kind] as Record<string, string>)[status] ?? status}</Badge>;
}

export function statusOptions(kind: keyof typeof LABELS) {
  return [{ value: '', label: 'Semua' }, ...Object.entries(LABELS[kind]).map(([value, label]) => ({ value, label }))];
}

/** Supplier picker (active suppliers, code + name). */
export function SupplierSelect({ id, value, onChange, variant = 'field', allowAll }: { id?: string; value: string; onChange: (v: string) => void; variant?: 'field' | 'filter'; allowAll?: boolean }) {
  const { data } = useSuppliers();
  const options = [
    ...(allowAll ? [{ value: '', label: 'Semua' }] : []),
    ...(data?.data ?? []).filter((p) => p.isActive).map((p) => ({ value: p.id, label: p.code, description: p.name })),
  ];
  return (
    <Dropdown
      id={id}
      label={id ? undefined : 'Supplier'}
      variant={variant}
      prefix={variant === 'filter' ? 'Supplier' : undefined}
      placeholder="Pilih supplier"
      value={value}
      onChange={onChange}
      options={options}
    />
  );
}
