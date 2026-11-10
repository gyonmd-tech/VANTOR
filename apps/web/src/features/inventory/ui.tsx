'use client';

import { ADJUSTMENT_STATUSES, COUNT_STATUSES, TRANSFER_STATUSES } from '@vantor/contracts';
import { Badge, Select, type Tone } from '@/components/ui';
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

/** Warehouses the user may access ("Semua gudang" optional). */
export function WarehouseSelect({
  id,
  value,
  onChange,
  allowAll = true,
  label = 'Gudang',
  filter,
}: {
  id?: string;
  value: string;
  onChange: (id: string) => void;
  allowAll?: boolean;
  label?: string;
  /** Default: only warehouses in the user's branches. */
  filter?: (w: { isStore: boolean; id: string; accessible: boolean }) => boolean;
}) {
  const { data } = useWarehouses();
  return (
    <Select id={id} aria-label={id ? undefined : label} className="w-full sm:w-64" value={value} onChange={(e) => onChange(e.target.value)}>
      {allowAll ? <option value="">Semua gudang</option> : <option value="">— pilih gudang —</option>}
      {data?.filter((w) => (filter ? filter(w) : w.accessible)).map((w) => (
        <option key={w.id} value={w.id}>
          {w.code} — {w.name}
          {w.isStore ? ' (toko)' : ''}
        </option>
      ))}
    </Select>
  );
}
