'use client';

import { ADJUSTMENT_STATUSES, COUNT_STATUSES, TRANSFER_STATUSES } from '@vantor/contracts';
import { Badge, type Tone } from '@/components/ui';
import { Dropdown, type DropdownOption } from '@/components/dropdown';
import { useWarehouses } from './api';

const TONE: Record<string, Tone> = {
  REQUESTED: 'neutral',
  APPROVED: 'accent',
  SHIPPED: 'info',
  RECEIVED: 'success',
  RECEIVED_WITH_VARIANCE: 'warning',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  COUNTING: 'info',
  PENDING_APPROVAL: 'warning',
  POSTED: 'success',
};
const LABELS: Record<'transfer' | 'count' | 'adjustment', Record<string, string>> = {
  transfer: TRANSFER_STATUSES,
  count: COUNT_STATUSES,
  adjustment: ADJUSTMENT_STATUSES,
};

export function StatusBadge({ status, kind }: { status: string; kind: 'transfer' | 'count' | 'adjustment' }) {
  return <Badge tone={TONE[status] ?? 'neutral'}>{LABELS[kind][status] ?? status}</Badge>;
}

/**
 * Warehouses the user may access, grouped (gudang pusat / toko). `allowAll` → a filter pill with
 * "Semua"; otherwise a form field. `variant` overrides that choice.
 */
export function WarehouseSelect({
  id,
  value,
  onChange,
  allowAll = true,
  label = 'Gudang',
  filter,
  variant,
  invalid,
}: {
  id?: string;
  value: string;
  onChange: (id: string) => void;
  allowAll?: boolean;
  label?: string;
  /** Default: only warehouses in the user's branches. */
  filter?: (w: { isStore: boolean; id: string; accessible: boolean }) => boolean;
  variant?: 'filter' | 'field';
  invalid?: boolean;
}) {
  const { data } = useWarehouses();
  const v = variant ?? (allowAll ? 'filter' : 'field');
  const options: DropdownOption[] = [
    ...(allowAll ? [{ value: '', label: v === 'filter' ? 'Semua' : 'Semua gudang' }] : []),
    ...(data ?? [])
      .filter((w) => (filter ? filter(w) : w.accessible))
      .sort((a, b) => Number(a.isStore) - Number(b.isStore) || (a.code < b.code ? -1 : 1))
      .map((w) => ({ value: w.id, label: w.code, description: w.name, group: w.isStore ? 'Toko' : 'Gudang pusat' })),
  ];
  return (
    <Dropdown
      id={id}
      label={id ? undefined : label}
      value={value}
      onChange={onChange}
      options={options}
      variant={v}
      prefix={v === 'filter' ? label : undefined}
      placeholder="Pilih gudang"
      invalid={invalid}
    />
  );
}
