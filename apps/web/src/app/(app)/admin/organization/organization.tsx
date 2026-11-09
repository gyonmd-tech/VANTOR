'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BRANCH_KINDS,
  LOCATION_TYPES,
  USER_LOCATION_TYPES,
  P,
  branchInputSchema,
  locationInputSchema,
  warehouseInputSchema,
  type BranchDto,
  type BranchInput,
  type BranchInputDto,
  type LocationInput,
  type LocationInputDto,
  type WarehouseDto,
  type WarehouseInput,
  type WarehouseInputDto,
} from '@vantor/contracts';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Badge, Button, Card, Field, Input, Select } from '@/components/ui';
import { Checkbox, DataTable, Modal, PageHeader } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { keys, useAction, useBranches, useLocations } from '@/features/admin/api';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';

const KIND_LABEL: Record<(typeof BRANCH_KINDS)[number], string> = { OFFICE: 'Kantor', WAREHOUSE: 'Gudang', STORE: 'Toko' };
const LOC_LABEL: Record<(typeof LOCATION_TYPES)[number], string> = {
  STORAGE: 'Penyimpanan',
  DISPLAY: 'Display',
  STAGING: 'Staging',
  QUARANTINE: 'Karantina',
  TRANSIT: 'Dalam perjalanan (sistem)',
};

type Dialog =
  | { kind: 'branch'; branch?: BranchDto }
  | { kind: 'warehouse'; branchId: string; warehouse?: WarehouseDto }
  | { kind: 'locations'; warehouse: WarehouseDto }
  | null;

export function Organization() {
  const { data, isLoading, error } = useBranches();
  const canManage = useCan(P.branch.manage);
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  return (
    <>
      <PageHeader
        title="Organisasi"
        description="Cabang, gudang, dan lokasi rak. Kode dipakai di nomor dokumen."
        actions={canManage ? <Button onClick={() => setDialog({ kind: 'branch' })}>+ Tambah cabang</Button> : undefined}
      />
      {error ? <Alert>{error.message}</Alert> : null}
      {isLoading ? <p className="text-sm text-muted">Memuat…</p> : null}

      <div className="grid gap-3 xl:grid-cols-2">
        {data?.map((b) => (
          <Card key={b.id} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted">{b.code}</p>
                <h2 className="font-semibold">{b.name}</h2>
                <p className="text-xs text-muted">{[b.address, b.phone].filter(Boolean).join(' · ') || 'Alamat belum diisi'}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{KIND_LABEL[b.kind]}</Badge>
                {!b.isActive ? <Badge tone="warning">Nonaktif</Badge> : null}
                {canManage ? (
                  <Button variant="ghost" onClick={() => setDialog({ kind: 'branch', branch: b })} aria-label={`Ubah cabang ${b.code}`}>
                    Ubah
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="mt-3 space-y-1.5 border-t border-border pt-3">
              {b.warehouses.length === 0 ? <p className="text-sm text-muted">Belum ada gudang.</p> : null}
              {b.warehouses.map((w) => (
                <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-mono text-xs text-muted">{w.code}</span> {w.name}{' '}
                    {!w.isActive ? <Badge tone="warning">Nonaktif</Badge> : null}
                  </span>
                  <span className="flex gap-1">
                    <Button variant="secondary" onClick={() => setDialog({ kind: 'locations', warehouse: w })}>
                      {w.locationCount} lokasi
                    </Button>
                    {canManage ? (
                      <Button variant="ghost" onClick={() => setDialog({ kind: 'warehouse', branchId: b.id, warehouse: w })}>
                        Ubah
                      </Button>
                    ) : null}
                  </span>
                </div>
              ))}
              {canManage ? (
                <Button variant="ghost" className="px-0" onClick={() => setDialog({ kind: 'warehouse', branchId: b.id })}>
                  + Tambah gudang
                </Button>
              ) : null}
            </div>
          </Card>
        ))}
      </div>

      <Modal open={dialog?.kind === 'branch'} onClose={close} title={dialog?.kind === 'branch' && dialog.branch ? 'Ubah cabang' : 'Tambah cabang'}>
        {dialog?.kind === 'branch' ? <BranchForm branch={dialog.branch} onDone={close} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'warehouse'} onClose={close} title={dialog?.kind === 'warehouse' && dialog.warehouse ? 'Ubah gudang' : 'Tambah gudang'}>
        {dialog?.kind === 'warehouse' ? <WarehouseForm branches={data ?? []} branchId={dialog.branchId} warehouse={dialog.warehouse} onDone={close} /> : null}
      </Modal>
      <Modal open={dialog?.kind === 'locations'} onClose={close} title={dialog?.kind === 'locations' ? `Lokasi rak · ${dialog.warehouse.code}` : ''} wide>
        {dialog?.kind === 'locations' ? <Locations warehouse={dialog.warehouse} canManage={canManage} /> : null}
      </Modal>
    </>
  );
}

function BranchForm({ branch, onDone }: { branch?: BranchDto; onDone: () => void }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<BranchInput, unknown, BranchInputDto>({
    resolver: zodResolver(branchInputSchema),
    defaultValues: branch
      ? { code: branch.code, name: branch.name, kind: branch.kind, address: branch.address ?? '', phone: branch.phone ?? '', isActive: branch.isActive }
      : { kind: 'STORE', isActive: true },
  });
  const save = useAction((body: BranchInputDto) => api(branch ? `/branches/${branch.id}` : '/branches', { method: branch ? 'PATCH' : 'POST', body }), [keys.branches]);
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await save.mutateAsync(v);
      onDone();
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {formError ? <Alert>{formError}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kode" htmlFor={`${uid}-code`} error={e.code?.message}>
          <Input id={`${uid}-code`} {...form.register('code')} />
        </Field>
        <Field label="Jenis" htmlFor={`${uid}-kind`}>
          <Select id={`${uid}-kind`} {...form.register('kind')}>
            {BRANCH_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Nama" htmlFor={`${uid}-name`} error={e.name?.message}>
        <Input id={`${uid}-name`} {...form.register('name')} />
      </Field>
      <Field label="Alamat" htmlFor={`${uid}-address`} error={e.address?.message}>
        <Input id={`${uid}-address`} {...form.register('address')} />
      </Field>
      <Field label="Telepon" htmlFor={`${uid}-phone`} error={e.phone?.message}>
        <Input id={`${uid}-phone`} inputMode="tel" {...form.register('phone')} />
      </Field>
      <Checkbox label="Aktif" {...form.register('isActive')} />
      <Button type="submit" disabled={form.formState.isSubmitting}>
        Simpan
      </Button>
    </form>
  );
}

function WarehouseForm({ branches, branchId, warehouse, onDone }: { branches: BranchDto[]; branchId: string; warehouse?: WarehouseDto; onDone: () => void }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<WarehouseInput, unknown, WarehouseInputDto>({
    resolver: zodResolver(warehouseInputSchema),
    defaultValues: warehouse ? { branchId: warehouse.branchId, code: warehouse.code, name: warehouse.name, isActive: warehouse.isActive } : { branchId, isActive: true },
  });
  const save = useAction((body: WarehouseInputDto) => api(warehouse ? `/warehouses/${warehouse.id}` : '/warehouses', { method: warehouse ? 'PATCH' : 'POST', body }), [keys.branches]);
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await save.mutateAsync(v);
      onDone();
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Cabang" htmlFor={`${uid}-branch`} error={e.branchId?.message}>
        <Select id={`${uid}-branch`} {...form.register('branchId')}>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} — {b.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kode gudang" htmlFor={`${uid}-code`} error={e.code?.message}>
          <Input id={`${uid}-code`} {...form.register('code')} />
        </Field>
        <Field label="Nama" htmlFor={`${uid}-name`} error={e.name?.message}>
          <Input id={`${uid}-name`} {...form.register('name')} />
        </Field>
      </div>
      <Checkbox label="Aktif" {...form.register('isActive')} />
      <Button type="submit" disabled={form.formState.isSubmitting}>
        Simpan
      </Button>
    </form>
  );
}

function Locations({ warehouse, canManage }: { warehouse: WarehouseDto; canManage: boolean }) {
  const uid = useId();
  const { data, isLoading } = useLocations(warehouse.id);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<LocationInput, unknown, LocationInputDto>({ resolver: zodResolver(locationInputSchema), defaultValues: { type: 'STORAGE', isActive: true } });
  const add = useAction((body: LocationInputDto) => api(`/warehouses/${warehouse.id}/locations`, { method: 'POST', body }), [keys.locations(warehouse.id), keys.branches]);
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await add.mutateAsync(v);
      form.reset({ code: '', name: '', type: v.type, isActive: true });
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <div className="space-y-4">
      <DataTable
        rows={data}
        loading={isLoading}
        rowKey={(l) => l.id}
        empty="Belum ada lokasi."
        columns={[
          { key: 'code', header: 'Kode', render: (l) => <span className="font-mono text-xs">{l.code}</span> },
          { key: 'name', header: 'Nama', render: (l) => l.name },
          { key: 'type', header: 'Jenis', render: (l) => LOC_LABEL[l.type] },
          { key: 'active', header: 'Status', render: (l) => (l.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Nonaktif</Badge>) },
        ]}
      />
      {canManage ? (
        <form onSubmit={submit} className="space-y-3 rounded-md border border-border p-3" noValidate>
          <p className="text-sm font-medium">Tambah lokasi</p>
          {formError ? <Alert>{formError}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Kode" htmlFor={`${uid}-lcode`} error={e.code?.message}>
              <Input id={`${uid}-lcode`} placeholder="A-01-03" {...form.register('code')} />
            </Field>
            <Field label="Nama" htmlFor={`${uid}-lname`} error={e.name?.message}>
              <Input id={`${uid}-lname`} {...form.register('name')} />
            </Field>
            <Field label="Jenis" htmlFor={`${uid}-ltype`}>
              <Select id={`${uid}-ltype`} {...form.register('type')}>
                {USER_LOCATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {LOC_LABEL[t]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Tambah
          </Button>
        </form>
      ) : null}
    </div>
  );
}
