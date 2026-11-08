'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { createProductSchema, UOM_CODES, type CreateProductInput, type ProductDto } from '@sinergi/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Button, Card, Field, Input, Select } from '@/components/ui';
import { ApiError } from '@/lib/api';

type Props = {
  initial?: ProductDto;
  submitLabel: string;
  onSubmit: (values: CreateProductInput) => Promise<unknown>;
};

/**
 * One form for create and edit. Validation uses the same Zod schema as the API, so client and
 * server rules can never drift (docs/foundation/05 §7). Code and base UoM lock after creation (CORE-R02).
 */
export function ProductForm({ initial, submitLabel, onSubmit }: Props) {
  const isEdit = !!initial;
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateProductInput>({
    resolver: zodResolver(createProductSchema),
    defaultValues: initial
      ? { ...initial, barcode: initial.barcode ?? '', baseUom: initial.baseUom }
      : { baseUom: 'PCS', trackBatch: false, retailPrice: '' },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (e) {
      if (!(e instanceof ApiError)) return setFormError('Tidak dapat terhubung ke server.');
      const fields = e.fieldErrors;
      for (const [path, message] of Object.entries(fields)) setError(path as keyof CreateProductInput, { message });
      if (e.problem.code === 'CORE_DUPLICATE_PRODUCT_CODE') setError('code', { message: e.message });
      else if (e.problem.code === 'CORE_DUPLICATE_BARCODE') setError('barcode', { message: e.message });
      else if (Object.keys(fields).length === 0) setFormError(e.message);
    }
  });

  const err = (k: keyof CreateProductInput) => errors[k]?.message as string | undefined;

  return (
    <Card className="max-w-2xl p-6">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {formError ? <Alert>{formError}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kode produk" htmlFor="code" error={err('code')} hint={isEdit ? 'Kode tidak bisa diubah.' : 'Contoh: MIE-GORENG-85'}>
            <Input id="code" disabled={isEdit} aria-invalid={!!errors.code} {...register('code')} />
          </Field>
          <Field label="Barcode (opsional)" htmlFor="barcode" error={err('barcode')}>
            <Input id="barcode" inputMode="numeric" aria-invalid={!!errors.barcode} {...register('barcode')} />
          </Field>
        </div>
        <Field label="Nama produk" htmlFor="name" error={err('name')}>
          <Input id="name" aria-invalid={!!errors.name} {...register('name')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Kategori" htmlFor="category" error={err('category')}>
            <Input id="category" aria-invalid={!!errors.category} {...register('category')} />
          </Field>
          <Field label="Satuan dasar" htmlFor="baseUom" error={err('baseUom')} hint={isEdit ? 'Terkunci (CORE-R02).' : undefined}>
            <Select id="baseUom" disabled={isEdit} {...register('baseUom')}>
              {UOM_CODES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Harga retail (Rp)" htmlFor="retailPrice" error={err('retailPrice')}>
            <Input id="retailPrice" inputMode="decimal" className="tabular text-right" aria-invalid={!!errors.retailPrice} {...register('retailPrice')} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" {...register('trackBatch')} />
          Lacak batch &amp; tanggal kedaluwarsa
        </label>
        <div className="flex gap-2 border-t border-border pt-5">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Menyimpan…' : submitLabel}
          </Button>
          <Link href="/products" className="inline-flex h-9 items-center rounded-md px-3.5 text-sm text-muted hover:text-foreground">
            Batal
          </Link>
        </div>
      </form>
    </Card>
  );
}
