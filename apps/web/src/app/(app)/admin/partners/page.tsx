'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  addressInputSchema,
  CUSTOMER_CLASS_LABELS,
  CUSTOMER_CLASSES,
  P,
  partnerInputSchema,
  type AddressDto,
  type AddressInput,
  type AddressInputDto,
  type PartnerDto,
  type PartnerInput,
  type PartnerInputDto,
} from '@vantor/contracts';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { FormDropdown } from '@/components/dropdown';
import { Checkbox, DataTable, Modal, PageHeader, Pager, Tabs, Textarea, SearchInput } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { usePartners, usePriceLists } from '@/features/master/api';
import { useSalesmen } from '@/features/sales/api';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { formatRupiah } from '@/lib/format';

type Role = '' | 'customer' | 'supplier';

export default function PartnersPage() {
  const canManage = useCan(P.partner.manage);
  const [role, setRole] = useState<Role>('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = usePartners({ q: q || undefined, role: role || undefined, page });
  const [editing, setEditing] = useState<PartnerDto | 'new' | null>(null);
  // Show the freshest copy of the partner being edited (the list refetches after each save).
  const current: PartnerDto | null = editing && editing !== 'new' ? (data?.data.find((p) => p.id === editing.id) ?? editing) : null;

  return (
    <>
      <PageHeader
        title="Mitra"
        description="Pelanggan dan supplier. Satu mitra bisa keduanya, dan pelanggan bisa punya banyak alamat kirim."
        actions={canManage ? <Button onClick={() => setEditing('new')}>+ Tambah mitra</Button> : undefined}
      />
      <Tabs<Role>
        value={role}
        onChange={(r) => {
          setRole(r);
          setPage(1);
        }}
        tabs={[
          { key: '', label: 'Semua' },
          { key: 'customer', label: 'Pelanggan' },
          { key: 'supplier', label: 'Supplier' },
        ]}
      />
      <SearchInput label="Cari mitra" placeholder="Cari kode, nama, atau telepon…" className="max-w-sm flex-1 basis-60" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable
        rows={data?.data}
        loading={isLoading}
        rowKey={(p) => p.id}
        columns={[
          {
            key: 'name',
            header: 'Mitra',
            render: (p) => (
              <div>
                <button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => setEditing(p)}>
                  {p.name}
                </button>
                <p className="font-mono text-xs text-muted">{p.code}</p>
              </div>
            ),
          },
          {
            key: 'role',
            header: 'Peran',
            render: (p) => (
              <span className="flex flex-wrap gap-1">
                {p.isCustomer ? <Badge tone="success">Pelanggan</Badge> : null}
                {p.isSupplier ? <Badge>Supplier</Badge> : null}
              </span>
            ),
          },
          { key: 'class', header: 'Kelas / harga', render: (p) => (p.customer ? <span className="text-xs">{CUSTOMER_CLASS_LABELS[p.customer.customerClass]} · {p.customer.priceList?.code ?? '—'}</span> : '—') },
          { key: 'credit', header: 'Limit kredit', className: 'tabular text-right', render: (p) => (p.customer ? formatRupiah(p.customer.creditLimit) : '—') },
          { key: 'addr', header: 'Alamat utama', render: (p) => <span className="line-clamp-2 max-w-72 text-xs text-muted">{p.addresses.find((a) => a.isPrimary)?.address ?? '—'}</span> },
          { key: 'status', header: 'Status', render: (p) => (p.isActive ? <Badge tone="success">Aktif</Badge> : <Badge tone="warning">Nonaktif</Badge>) },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Tambah mitra' : `Mitra · ${current?.name ?? ''}`} wide>
        {editing === 'new' ? (
          <PartnerForm partner={null} readOnly={!canManage} onSaved={(p) => setEditing(p)} />
        ) : current ? (
          <div className="space-y-6">
            <PartnerForm key={current.version} partner={current} readOnly={!canManage} onSaved={(p) => setEditing(p)} />
            <Addresses partner={current} readOnly={!canManage} onSaved={(p) => setEditing(p)} />
          </div>
        ) : null}
      </Modal>
    </>
  );
}

function PartnerForm({ partner, readOnly, onSaved }: { partner: PartnerDto | null; readOnly: boolean; onSaved: (p: PartnerDto) => void }) {
  const uid = useId();
  const lists = usePriceLists();
  const canSeeSales = useCan(P.salesOrder.view);
  const salesmen = useSalesmen(canSeeSales);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PartnerInput, unknown, PartnerInputDto>({
    resolver: zodResolver(partnerInputSchema),
    defaultValues: partner
      ? {
          code: partner.code,
          name: partner.name,
          isCustomer: partner.isCustomer,
          isSupplier: partner.isSupplier,
          phone: partner.phone ?? '',
          email: partner.email ?? '',
          npwp: partner.npwp ?? '',
          notes: partner.notes ?? '',
          isActive: partner.isActive,
          customer: partner.customer
            ? { customerClass: partner.customer.customerClass, priceListId: partner.customer.priceList?.id ?? '', creditLimit: partner.customer.creditLimit, paymentTermDays: partner.customer.paymentTermDays, salesmanId: partner.customer.salesman?.id ?? '', cod: partner.customer.cod }
            : null,
          supplier: partner.supplier,
        }
      : { isCustomer: true, isActive: true, customer: { customerClass: 'WARUNG', priceListId: '', creditLimit: '0', paymentTermDays: 0 }, supplier: null },
  });
  const isCustomer = useWatch({ control: form.control, name: 'isCustomer' });
  const isSupplier = useWatch({ control: form.control, name: 'isSupplier' });
  const save = useAction(
    (b: PartnerInputDto) => api<PartnerDto>(partner ? `/partners/${partner.id}` : '/partners', { method: partner ? 'PUT' : 'POST', body: b, query: partner ? { version: partner.version } : undefined }),
    [['partners']],
  );
  const e = form.formState.errors;

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={form.handleSubmit(async (v) => {
        setFormError(null);
        try {
          onSaved(await save.mutateAsync(v));
        } catch (err) {
          applyApiError(err, form.setError, setFormError);
        }
      })}
    >
      {formError ? <Alert>{formError}</Alert> : null}
      <fieldset disabled={readOnly} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Kode" htmlFor={`${uid}-code`} error={e.code?.message}>
            <Input id={`${uid}-code`} disabled={!!partner} {...form.register('code')} />
          </Field>
          <Field label="Nama" htmlFor={`${uid}-name`} error={e.name?.message}>
            <Input id={`${uid}-name`} {...form.register('name')} />
          </Field>
          <Field label="Telepon" htmlFor={`${uid}-phone`} error={e.phone?.message}>
            <Input id={`${uid}-phone`} inputMode="tel" {...form.register('phone')} />
          </Field>
          <Field label="Email" htmlFor={`${uid}-email`} error={e.email?.message}>
            <Input id={`${uid}-email`} type="email" {...form.register('email')} />
          </Field>
          <Field label="NPWP" htmlFor={`${uid}-npwp`} error={e.npwp?.message}>
            <Input id={`${uid}-npwp`} inputMode="numeric" {...form.register('npwp')} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-6">
          <Checkbox
            label="Pelanggan"
            {...form.register('isCustomer', {
              onChange: (ev: React.ChangeEvent<HTMLInputElement>) => {
                if (ev.target.checked && !form.getValues('customer')) form.setValue('customer', { customerClass: 'WARUNG', priceListId: '', creditLimit: '0', paymentTermDays: 0 });
              },
            })}
          />
          <Checkbox
            label="Supplier"
            {...form.register('isSupplier', {
              onChange: (ev: React.ChangeEvent<HTMLInputElement>) => {
                if (ev.target.checked && !form.getValues('supplier')) form.setValue('supplier', { paymentTermDays: 30, leadTimeDays: 3, overReceiptPct: '0' });
              },
            })}
          />
          <Checkbox label="Aktif" {...form.register('isActive')} />
        </div>
        {e.isCustomer?.message ? <p className="text-xs text-danger">{e.isCustomer.message}</p> : null}
        {isCustomer ? (
          <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
            <p className="text-sm font-medium sm:col-span-2">Profil pelanggan</p>
            <Field label="Kelas" htmlFor={`${uid}-class`}>
              <FormDropdown id={`${uid}-class`} control={form.control} name="customer.customerClass" options={CUSTOMER_CLASSES.map((c) => ({ value: c, label: CUSTOMER_CLASS_LABELS[c] }))} />
            </Field>
            <Field label="Daftar harga" htmlFor={`${uid}-pl`}>
              <FormDropdown
                id={`${uid}-pl`}
                control={form.control}
                name="customer.priceListId"
                options={[{ value: '', label: 'Bawaan sesuai kelas' }, ...(lists.data ?? []).map((l) => ({ value: l.id, label: l.code, description: l.name }))]}
              />
            </Field>
            <Field label="Limit kredit (Rp)" htmlFor={`${uid}-cl`} error={e.customer?.creditLimit?.message}>
              <Input id={`${uid}-cl`} inputMode="decimal" className="tabular text-right" {...form.register('customer.creditLimit')} />
            </Field>
            <Field label="Termin (hari)" htmlFor={`${uid}-term`} error={e.customer?.paymentTermDays?.message}>
              <Input id={`${uid}-term`} type="number" min={0} {...form.register('customer.paymentTermDays')} />
            </Field>
            <div className="sm:col-span-2">
              <Checkbox label="Pelanggan COD — barang hanya diserahkan bila dibayar saat diterima (tanpa cek limit kredit)" {...form.register('customer.cod')} />
            </div>
            {canSeeSales ? (
              <Field label="Salesman" htmlFor={`${uid}-sm`}>
                <FormDropdown id={`${uid}-sm`} control={form.control} name="customer.salesmanId" options={[{ value: '', label: 'Tanpa salesman' }, ...(salesmen.data ?? []).map((s) => ({ value: s.id, label: s.name, description: s.username }))]} />
              </Field>
            ) : null}
          </div>
        ) : null}
        {isSupplier ? (
          <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
            <p className="text-sm font-medium sm:col-span-2">Profil supplier</p>
            <Field label="Termin bayar (hari)" htmlFor={`${uid}-sterm`}>
              <Input id={`${uid}-sterm`} type="number" min={0} {...form.register('supplier.paymentTermDays')} />
            </Field>
            <Field label="Lead time kirim (hari)" htmlFor={`${uid}-lead`}>
              <Input id={`${uid}-lead`} type="number" min={0} {...form.register('supplier.leadTimeDays')} />
            </Field>
            <Field label="Toleransi lebih-kirim (%)" htmlFor={`${uid}-tol`} hint="Kelebihan kirim yang masih diterima saat GR (0–10)">
              <Input id={`${uid}-tol`} inputMode="decimal" {...form.register('supplier.overReceiptPct')} />
            </Field>
          </div>
        ) : null}
        <Field label="Catatan" htmlFor={`${uid}-notes`}>
          <Textarea id={`${uid}-notes`} {...form.register('notes')} />
        </Field>
        {!readOnly ? (
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Simpan mitra
          </Button>
        ) : null}
      </fieldset>
    </form>
  );
}

function Addresses({ partner, readOnly, onSaved }: { partner: PartnerDto; readOnly: boolean; onSaved: (p: PartnerDto) => void }) {
  const uid = useId();
  const [editing, setEditing] = useState<AddressDto | 'new' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const target = editing && editing !== 'new' ? editing : null;
  const form = useForm<AddressInput, unknown, AddressInputDto>({ resolver: zodResolver(addressInputSchema) });
  const save = useAction(
    (b: AddressInputDto) =>
      api<PartnerDto>(target ? `/partners/${partner.id}/addresses/${target.id}` : `/partners/${partner.id}/addresses`, { method: target ? 'PATCH' : 'POST', body: b }),
    [['partners']],
  );
  const open = (a: AddressDto | 'new') => {
    setFormError(null);
    form.reset(a === 'new' ? { label: '', address: '', recipient: '', phone: '', city: '', isPrimary: partner.addresses.length === 0, isActive: true } : { ...a, recipient: a.recipient ?? '', phone: a.phone ?? '', city: a.city ?? '' });
    setEditing(a);
  };
  const e = form.formState.errors;
  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Alamat ({partner.addresses.length})</h3>
        {!readOnly ? (
          <Button variant="secondary" onClick={() => open('new')}>
            + Tambah alamat
          </Button>
        ) : null}
      </div>
      <ul className="space-y-2">
        {partner.addresses.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-border p-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium">
                {a.label} {a.isPrimary ? <Badge tone="success">Utama</Badge> : null} {!a.isActive ? <Badge tone="warning">Nonaktif</Badge> : null}
              </p>
              <p className="text-muted">{[a.address, a.city].filter(Boolean).join(', ')}</p>
              {a.recipient || a.phone ? <p className="text-xs text-muted">{[a.recipient, a.phone].filter(Boolean).join(' · ')}</p> : null}
            </div>
            {!readOnly ? (
              <Button variant="ghost" onClick={() => open(a)}>
                Ubah
              </Button>
            ) : null}
          </li>
        ))}
        {partner.addresses.length === 0 ? <li className="text-sm text-muted">Belum ada alamat.</li> : null}
      </ul>
      {editing ? (
        <form
          noValidate
          className="space-y-3 rounded-md border border-border p-3"
          onSubmit={form.handleSubmit(async (v) => {
            setFormError(null);
            try {
              onSaved(await save.mutateAsync(v));
              setEditing(null);
            } catch (err) {
              applyApiError(err, form.setError, setFormError);
            }
          })}
        >
          <p className="text-sm font-medium">{target ? `Ubah alamat "${target.label}"` : 'Alamat baru'}</p>
          {formError ? <Alert>{formError}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Label" htmlFor={`${uid}-label`} error={e.label?.message} hint="Contoh: Toko utama, Gudang 2">
              <Input id={`${uid}-label`} {...form.register('label')} />
            </Field>
            <Field label="Kota" htmlFor={`${uid}-city`}>
              <Input id={`${uid}-city`} {...form.register('city')} />
            </Field>
            <Field label="Penerima" htmlFor={`${uid}-rcp`}>
              <Input id={`${uid}-rcp`} {...form.register('recipient')} />
            </Field>
            <Field label="Telepon" htmlFor={`${uid}-tel`}>
              <Input id={`${uid}-tel`} inputMode="tel" {...form.register('phone')} />
            </Field>
          </div>
          <Field label="Alamat" htmlFor={`${uid}-addr`} error={e.address?.message}>
            <Textarea id={`${uid}-addr`} {...form.register('address')} />
          </Field>
          <div className="flex flex-wrap gap-6">
            <Checkbox label="Alamat utama" {...form.register('isPrimary')} />
            <Checkbox label="Aktif" {...form.register('isActive')} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={form.formState.isSubmitting}>
              Simpan alamat
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Batal
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
