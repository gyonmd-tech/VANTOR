'use client';

import type { SessionStatus } from '@vantor/contracts';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui';
import { api } from '@/lib/api';

export type StoreRef = { id: string; code: string; name: string; warehouses: { id: string; code: string; name: string }[] };
export const useStores = () => useQuery({ queryKey: ['pos', 'stores'], queryFn: () => api<StoreRef[]>('/store/stores'), staleTime: 5 * 60_000 });

export function SessionBadge({ status, needsVerify }: { status: SessionStatus; needsVerify?: boolean }) {
  if (status === 'OPEN') return <Badge tone="info">Berjalan</Badge>;
  if (status === 'VERIFIED') return <Badge tone="success">Diverifikasi</Badge>;
  return needsVerify ? <Badge tone="warning">Perlu verifikasi</Badge> : <Badge tone="neutral">Ditutup</Badge>;
}

/** Store filter used by every Toko page (only stores the user may see). */
export function StoreFilter({ value, onChange, stores }: { value: string; onChange: (v: string) => void; stores: StoreRef[] | undefined }) {
  return (
    <select aria-label="Toko" className="h-10 rounded-field border border-border bg-surface px-3 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Semua toko</option>
      {(stores ?? []).map((s) => (
        <option key={s.id} value={s.id}>
          {s.code} · {s.name}
        </option>
      ))}
    </select>
  );
}
