'use client';

import { COUNT_STATUSES, P, type CountStatus, type CountSummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Field } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Checkbox, DataTable, Modal, PageHeader, Pager, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { invKeys, useCounts, useWarehouses } from '@/features/inventory/api';
import { StatusBadge, WarehouseSelect } from '@/features/inventory/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** Stock counts per warehouse & rack (spec C6, ADR-014). */
export default function CountsPage() {
  const [status, setStatus] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const canManage = useCan(P.count.manage);
  const { data, isLoading, error } = useCounts({ status: status || undefined, warehouseId: warehouseId || undefined, page });

  return (
    <>
      <PageHeader
        title="Stock opname"
        description="Rak yang sedang dihitung dikunci: tidak bisa menerima atau mengeluarkan stok sampai opname selesai. Selisih diajukan sebagai penyesuaian dan butuh approval."
        actions={canManage ? <Button onClick={() => setCreating(true)}>+ Mulai opname</Button> : null}
      />
      <div className="flex flex-wrap gap-2">
        <Dropdown
          label="Status"
          variant="filter"
          prefix="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[{ value: '', label: 'Semua' }, ...(Object.keys(COUNT_STATUSES) as CountStatus[]).map((s) => ({ value: s, label: COUNT_STATUSES[s] }))]}
        />
        <WarehouseSelect value={warehouseId} onChange={(v) => { setWarehouseId(v); setPage(1); }} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<CountSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(c) => c.id}
        empty="Belum ada opname."
        columns={[
          {
            key: 'no',
            header: 'Nomor',
            render: (c) => (
              <Link href={`/inventory/counts/${c.id}`} className="font-mono text-xs font-medium hover:underline">
                {c.docNo}
              </Link>
            ),
          },
          { key: 'wh', header: 'Gudang', render: (c) => c.warehouse.code },
          { key: 'racks', header: 'Rak', render: (c) => <span className="font-mono text-xs">{c.locations.map((l) => l.code).join(', ')}</span> },
          { key: 'progress', header: 'Dihitung', className: 'tabular text-right', render: (c) => `${c.countedCount}/${c.lineCount}` },
          { key: 'status', header: 'Status', render: (c) => <StatusBadge kind="count" status={c.status} /> },
          { key: 'at', header: 'Dibuat', render: (c) => <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(c.createdAt)}</span> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating} onClose={() => setCreating(false)} title="Mulai stock opname">
        {creating ? <CreateCount onCreated={() => setCreating(false)} /> : null}
      </Modal>
    </>
  );
}

/** Closes the modal before navigating (see TransferForm). */
function CreateCount({ onCreated }: { onCreated: () => void }) {
  const uid = useId();
  const router = useRouter();
  const warehouses = useWarehouses();
  const [warehouseId, setWarehouseId] = useState('');
  const [racks, setRacks] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction((body: object) => api<{ id: string }>('/inventory/counts', { method: 'POST', body }), [invKeys.all]);
  const locations = warehouses.data?.find((w) => w.id === warehouseId)?.locations.filter((l) => l.type !== 'TRANSIT') ?? [];

  return (
    <div className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Gudang" htmlFor={`${uid}-w`}>
        <WarehouseSelect
          id={`${uid}-w`}
          allowAll={false}
          value={warehouseId}
          onChange={(v) => {
            setWarehouseId(v);
            setRacks([]);
          }}
        />
      </Field>
      {locations.length ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Rak yang dihitung</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {locations.map((l) => (
              <Checkbox
                key={l.id}
                label={<span className="font-mono text-xs">{l.code}</span>}
                checked={racks.includes(l.id)}
                onChange={(e) => setRacks((r) => (e.target.checked ? [...r, l.id] : r.filter((x) => x !== l.id)))}
              />
            ))}
          </div>
        </fieldset>
      ) : null}
      <Field label="Catatan" htmlFor={`${uid}-n`}>
        <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <Button
        disabled={save.isPending || racks.length === 0}
        onClick={async () => {
          setFormError(null);
          try {
            const r = await save.mutateAsync({ warehouseId, locationIds: racks, notes });
            onCreated();
            router.push(`/inventory/counts/${r.id}`);
          } catch (err) {
            setFormError(err instanceof ApiError ? err.message : 'Gagal memulai opname');
          }
        }}
      >
        Kunci rak & mulai hitung
      </Button>
    </div>
  );
}
