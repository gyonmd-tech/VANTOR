'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  createProductSchema,
  updateProductSchema,
  UOM_CODES,
  UOM_LABELS,
  type CreateProductDto,
  type CreateProductInput,
  type ProductDto,
  type UpdateProductDto,
  type UpdateProductInput,
} from '@vantor/contracts';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useForm, type Control, type FieldValues, type Path } from 'react-hook-form';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { FormDropdown } from '@/components/dropdown';
import { Checkbox } from '@/components/kit';
import { useCatalog } from '@/features/master/api';
import { applyApiError } from '@/lib/form-errors';

/** Category & brand pickers shared by the create and edit forms. */
function CatalogSelects<T extends FieldValues>({ uid, control, categoryError }: { uid: string; control: Control<T>; categoryError?: string }) {
  const categories = useCatalog('categories');
  const brands = useCatalog('brands');
  return (
    <>
      <Field label="Kategori" htmlFor={`${uid}-category`} error={categoryError}>
        <FormDropdown
          id={`${uid}-category`}
          control={control}
          name={'categoryId' as Path<T>}
          placeholder="Pilih kategori…"
          options={(categories.data ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.name, description: c.code }))}
        />
      </Field>
      <Field label="Merek (opsional)" htmlFor={`${uid}-brand`}>
        <FormDropdown
          id={`${uid}-brand`}
          control={control}
          name={'brandId' as Path<T>}
          options={[{ value: '', label: 'Tanpa merek' }, ...(brands.data ?? []).filter((b) => b.isActive).map((b) => ({ value: b.id, label: b.name }))]}
        />
      </Field>
    </>
  );
}

/** Create form. Validation is the same Zod schema the API uses (docs/foundation/05 §7). */
export function ProductCreateForm({ onSubmit }: { onSubmit: (values: CreateProductDto) => Promise<unknown> }) {
  // Unique ids: Next.js keeps visited routes mounted (hidden), so fixed ids would clash.
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CreateProductInput, unknown, CreateProductDto>({
    resolver: zodResolver(createProductSchema),
    defaultValues: { baseUom: 'PCS', trackBatch: false, soldByWeight: false, retailPrice: '', barcode: '', categoryId: '', brandId: '' },
  });
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
      form.reset(); // the hidden page would otherwise show the last product when reopened
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <Card className="max-w-2xl p-6">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {formError ? <Alert>{formError}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kode produk" htmlFor={`${uid}-code`} error={e.code?.message} hint="Contoh: MIE-GORENG-85">
            <Input id={`${uid}-code`} {...form.register('code')} />
          </Field>
          <Field label="Nama produk" htmlFor={`${uid}-name`} error={e.name?.message}>
            <Input id={`${uid}-name`} {...form.register('name')} />
          </Field>
          <CatalogSelects uid={uid} control={form.control} categoryError={e.categoryId?.message} />
          <Field label="Satuan dasar" htmlFor={`${uid}-uom`} error={e.baseUom?.message} hint="Satuan terkecil; tidak bisa diubah setelah dibuat">
            <Input id={`${uid}-uom`} list={`${uid}-uoms`} {...form.register('baseUom')} />
            <datalist id={`${uid}-uoms`}>
              {UOM_CODES.map((u) => (
                <option key={u} value={u}>
                  {UOM_LABELS[u]}
                </option>
              ))}
            </datalist>
          </Field>
          <Field label="Barcode satuan dasar (opsional)" htmlFor={`${uid}-barcode`} error={e.barcode?.message}>
            <Input id={`${uid}-barcode`} inputMode="numeric" {...form.register('barcode')} />
          </Field>
          <Field label="Harga retail (Rp)" htmlFor={`${uid}-price`} error={e.retailPrice?.message} hint="Opsional; berlaku mulai hari ini di daftar harga Retail">
            <Input id={`${uid}-price`} inputMode="decimal" className="tabular text-right" {...form.register('retailPrice')} />
          </Field>
        </div>
        <Checkbox label="Lacak batch & tanggal kedaluwarsa" {...form.register('trackBatch')} />
        <Checkbox label="Dijual per timbang (kg) di kasir" {...form.register('soldByWeight')} />
        <div className="flex gap-2 border-t border-border pt-5">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? 'Menyimpan…' : 'Simpan produk'}
          </Button>
          <Link href="/products" className="inline-flex h-9 items-center rounded-md px-3.5 text-sm text-muted hover:text-foreground">
            Batal
          </Link>
        </div>
      </form>
    </Card>
  );
}

/** Edit form: code and base unit are immutable (CORE-R02); prices live in the price lists. */
export function ProductEditForm({ product, onSubmit }: { product: ProductDto; onSubmit: (values: UpdateProductDto) => Promise<unknown> }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<UpdateProductInput, unknown, UpdateProductDto>({
    resolver: zodResolver(updateProductSchema),
    defaultValues: {
      name: product.name,
      categoryId: product.category.id,
      brandId: product.brand?.id ?? '',
      trackBatch: product.trackBatch,
      soldByWeight: product.soldByWeight,
      isActive: product.isActive,
      version: product.version,
    },
  });
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <Card className="p-6">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {formError ? <Alert>{formError}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kode produk" htmlFor={`${uid}-code`} hint={`Kode & satuan dasar (${product.baseUom}) tidak bisa diubah.`}>
            <Input id={`${uid}-code`} value={product.code} disabled readOnly />
          </Field>
          <Field label="Nama produk" htmlFor={`${uid}-name`} error={e.name?.message}>
            <Input id={`${uid}-name`} {...form.register('name')} />
          </Field>
          <CatalogSelects uid={uid} control={form.control} categoryError={e.categoryId?.message} />
        </div>
        <div className="space-y-2">
          <Checkbox label="Lacak batch & tanggal kedaluwarsa" {...form.register('trackBatch')} />
          <Checkbox label="Dijual per timbang (kg) di kasir" {...form.register('soldByWeight')} />
          <Checkbox label="Aktif (bisa dipakai di transaksi)" {...form.register('isActive')} />
        </div>
        <div className="flex gap-2 border-t border-border pt-5">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Simpan perubahan
          </Button>
          <Link href="/products" className="inline-flex h-9 items-center rounded-md px-3.5 text-sm text-muted hover:text-foreground">
            Kembali
          </Link>
        </div>
      </form>
    </Card>
  );
}
