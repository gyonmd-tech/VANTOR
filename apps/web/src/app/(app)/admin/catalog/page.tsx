'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { catalogItemInputSchema, P, type CatalogItemDto, type CatalogItemInput, type CatalogItemInputDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Checkbox, DataTable, Modal, PageHeader, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { masterKeys, useCatalog } from '@/features/master/api';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';

type Kind = 'categories' | 'brands';
const LABEL: Record<Kind, string> = { categories: 'kategori', brands: 'merek' };

export default function CatalogPage() {
  const [kind, setKind] = useState<Kind>('categories');
  const [editing, setEditing] = useState<CatalogItemDto | 'new' | null>(null);
  const canManage = useCan(P.category.manage);
  const { data, isLoading, error } = useCatalog(kind);
  return (
    <>
      <PageHeader
        title="Kategori & merek"
        description="Pengelompokan produk. Kategori dan merek baru juga dibuat otomatis saat impor produk."
        actions={canManage ? <Button onClick={() => setEditing('new')}>+ Tambah {LABEL[kind]}</Button> : undefined}
      />
      <Tabs<Kind> value={kind} onChange={setKind} tabs={[{ key: 'categories', label: 'Kategori' }, { key: 'brands', label: 'Merek' }]} />
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable
        rows={data}
        loading={isLoading}
        rowKey={(r) => r.id}
        columns={[
          { key: 'code', header: 'Kode', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
          { key: 'name', header: 'Nama', render: (r) => r.name },
          { key: 'count', header: 'Produk', className: 'tabular text-right', render: (r) => r.productCount },
          { key: 'status', header: 'Status', render: (r) => (r.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Nonaktif</Badge>) },
          { key: 'edit', header: '', render: (r) => (canManage ? <Button variant="ghost" onClick={() => setEditing(r)}>Ubah</Button> : null) },
        ]}
      />
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={`${editing === 'new' ? 'Tambah' : 'Ubah'} ${LABEL[kind]}`}>
        {editing ? <CatalogForm key={editing === 'new' ? 'new' : editing.id} kind={kind} item={editing === 'new' ? null : editing} onDone={() => setEditing(null)} /> : null}
      </Modal>
    </>
  );
}

function CatalogForm({ kind, item, onDone }: { kind: Kind; item: CatalogItemDto | null; onDone: () => void }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CatalogItemInput, unknown, CatalogItemInputDto>({
    resolver: zodResolver(catalogItemInputSchema),
    defaultValues: item ? { code: item.code, name: item.name, isActive: item.isActive } : { isActive: true },
  });
  const save = useAction((b: CatalogItemInputDto) => api(item ? `/catalog/${kind}/${item.id}` : `/catalog/${kind}`, { method: item ? 'PATCH' : 'POST', body: b }), [masterKeys.catalog(kind)]);
  const e = form.formState.errors;
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={form.handleSubmit(async (v) => {
        setFormError(null);
        try {
          await save.mutateAsync(v);
          onDone();
        } catch (err) {
          applyApiError(err, form.setError, setFormError);
        }
      })}
    >
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Kode" htmlFor={`${uid}-code`} error={e.code?.message}>
        <Input id={`${uid}-code`} {...form.register('code')} />
      </Field>
      <Field label="Nama" htmlFor={`${uid}-name`} error={e.name?.message}>
        <Input id={`${uid}-name`} {...form.register('name')} />
      </Field>
      <Checkbox label="Aktif" {...form.register('isActive')} />
      <Button type="submit" disabled={form.formState.isSubmitting}>
        Simpan
      </Button>
    </form>
  );
}
