'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  barcodeInputSchema,
  P,
  productUomInputSchema,
  UOM_CODES,
  type BarcodeInput,
  type BarcodeInputDto,
  type ProductDto,
  type ProductUomInput,
  type ProductUomInputDto,
} from '@vantor/contracts';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Badge, Button, Card, Field, Input } from '@/components/ui';
import { FormDropdown } from '@/components/dropdown';
import { Checkbox, DataTable, Notice } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { usePriceHistory } from '@/features/master/api';
import { ProductEditForm } from '@/features/products/product-form';
import { productKeys, useProduct, useUpdateProduct } from '@/features/products/api';
import { api, ApiError } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { formatDate, formatRupiah } from '@/lib/format';

export function EditProduct() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, error } = useProduct(id);
  const update = useUpdateProduct(id);
  const canUpdate = useCan(P.product.update);
  const canSeePrices = useCan(P.price.view);
  const [saved, setSaved] = useState(false);

  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !data) return <Alert>{error?.message ?? 'Produk tidak ditemukan.'}</Alert>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">{data.name}</h1>
        <p className="text-sm text-muted">
          {data.code} · {data.category.name}
          {data.brand ? ` · ${data.brand.name}` : ''} · versi {data.version} · diubah {formatDate(data.updatedAt)}
        </p>
      </div>
      {saved ? <Notice>Perubahan tersimpan.</Notice> : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <ProductEditForm
          key={data.version}
          product={data}
          onSubmit={async (v) => {
            setSaved(false);
            // `version` enables optimistic locking: a stale edit gets 409 instead of overwriting.
            await update.mutateAsync({ ...v, version: data.version });
            setSaved(true);
          }}
        />
        <UnitsAndBarcodes product={data} canUpdate={canUpdate} />
      </div>
      {canSeePrices ? <PriceHistory productId={data.id} /> : null}
    </div>
  );
}

function UnitsAndBarcodes({ product, canUpdate }: { product: ProductDto; canUpdate: boolean }) {
  const uid = useId();
  const [error, setError] = useState<string | null>(null);
  const invalidate = [productKeys.all];
  const uomForm = useForm<ProductUomInput, unknown, ProductUomInputDto>({ resolver: zodResolver(productUomInputSchema), defaultValues: { uomCode: '', factorToBase: '' } });
  const barcodeForm = useForm<BarcodeInput, unknown, BarcodeInputDto>({ resolver: zodResolver(barcodeInputSchema), defaultValues: { code: '', uomCode: product.baseUom } });
  const setUom = useAction((b: ProductUomInputDto) => api(`/products/${product.id}/uoms`, { method: 'PUT', body: b }), invalidate);
  const removeUom = useAction((code: string) => api(`/products/${product.id}/uoms/${code}`, { method: 'DELETE' }), invalidate);
  const addBarcode = useAction((b: BarcodeInputDto) => api(`/products/${product.id}/barcodes`, { method: 'POST', body: b }), invalidate);
  const removeBarcode = useAction((bid: string) => api(`/products/${product.id}/barcodes/${bid}`, { method: 'DELETE' }), invalidate);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan.');
    }
  };

  return (
    <Card className="space-y-4 p-6">
      <h2 className="font-semibold">Satuan & barcode</h2>
      {error ? <Alert>{error}</Alert> : null}
      <DataTable
        rows={product.uoms}
        rowKey={(u) => u.id}
        columns={[
          { key: 'uom', header: 'Satuan', render: (u) => <span className="font-medium">{u.uomCode}</span> },
          { key: 'factor', header: 'Isi', className: 'tabular', render: (u) => (u.isBase ? 'dasar' : `${Number(u.factorToBase)} ${product.baseUom}`) },
          {
            key: 'def',
            header: 'Default',
            render: (u) => (
              <span className="flex gap-1">
                {u.isPurchaseDefault ? <Badge>beli</Badge> : null}
                {u.isSalesDefault ? <Badge>jual</Badge> : null}
              </span>
            ),
          },
          {
            key: 'bc',
            header: 'Barcode',
            render: (u) => (
              <span className="flex flex-wrap gap-1">
                {product.barcodes
                  .filter((b) => b.uomCode === u.uomCode)
                  .map((b) => (
                    <span key={b.id} className="inline-flex items-center gap-1 rounded bg-background px-1.5 font-mono text-xs">
                      {b.code}
                      {canUpdate ? (
                        <button type="button" aria-label={`Hapus barcode ${b.code}`} className="text-muted hover:text-danger" onClick={() => run(() => removeBarcode.mutateAsync(b.id))}>
                          ✕
                        </button>
                      ) : null}
                    </span>
                  ))}
              </span>
            ),
          },
          {
            key: 'act',
            header: '',
            render: (u) =>
              canUpdate && !u.isBase ? (
                <Button variant="ghost" className="text-danger" onClick={() => run(() => removeUom.mutateAsync(u.uomCode))} aria-label={`Hapus satuan ${u.uomCode}`}>
                  Hapus
                </Button>
              ) : null,
          },
        ]}
      />
      {canUpdate ? (
        <div className="grid gap-4 md:grid-cols-2">
          <form
            noValidate
            className="space-y-3 rounded-md border border-border p-3"
            onSubmit={uomForm.handleSubmit(async (v) => {
              try {
                await setUom.mutateAsync(v);
                uomForm.reset({ uomCode: '', factorToBase: '', isPurchaseDefault: false, isSalesDefault: false });
              } catch (err) {
                applyApiError(err, uomForm.setError, setError);
              }
            })}
          >
            <p className="text-sm font-medium">Tambah / ubah satuan</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Satuan" htmlFor={`${uid}-u`} error={uomForm.formState.errors.uomCode?.message}>
                <Input id={`${uid}-u`} list={`${uid}-ul`} placeholder="DUS" {...uomForm.register('uomCode')} />
                <datalist id={`${uid}-ul`}>{UOM_CODES.map((c) => <option key={c} value={c} />)}</datalist>
              </Field>
              <Field label={`Isi (${product.baseUom})`} htmlFor={`${uid}-f`} error={uomForm.formState.errors.factorToBase?.message}>
                <Input id={`${uid}-f`} inputMode="decimal" placeholder="40" {...uomForm.register('factorToBase')} />
              </Field>
            </div>
            <Checkbox label="Default saat membeli" {...uomForm.register('isPurchaseDefault')} />
            <Checkbox label="Default saat menjual" {...uomForm.register('isSalesDefault')} />
            <Button type="submit" variant="secondary" disabled={uomForm.formState.isSubmitting}>
              Simpan satuan
            </Button>
          </form>
          <form
            noValidate
            className="space-y-3 rounded-md border border-border p-3"
            onSubmit={barcodeForm.handleSubmit(async (v) => {
              try {
                await addBarcode.mutateAsync(v);
                barcodeForm.reset({ code: '', uomCode: v.uomCode });
              } catch (err) {
                applyApiError(err, barcodeForm.setError, setError);
              }
            })}
          >
            <p className="text-sm font-medium">Tambah barcode</p>
            <Field label="Barcode" htmlFor={`${uid}-b`} error={barcodeForm.formState.errors.code?.message}>
              <Input id={`${uid}-b`} inputMode="numeric" {...barcodeForm.register('code')} />
            </Field>
            <Field label="Untuk satuan" htmlFor={`${uid}-bu`}>
              <FormDropdown id={`${uid}-bu`} control={barcodeForm.control} name="uomCode" options={product.uoms.map((u) => ({ value: u.uomCode, label: u.uomCode, description: u.isBase ? 'Satuan dasar' : `${Number(u.factorToBase)} ${product.baseUom}` }))} />
            </Field>
            <Button type="submit" variant="secondary" disabled={barcodeForm.formState.isSubmitting}>
              Tambah barcode
            </Button>
          </form>
        </div>
      ) : null}
    </Card>
  );
}

const STATUS = { CURRENT: { label: 'Berlaku', tone: 'success' }, SCHEDULED: { label: 'Terjadwal', tone: 'warning' }, PAST: { label: 'Riwayat', tone: 'neutral' } } as const;

function PriceHistory({ productId }: { productId: string }) {
  const { data, isLoading } = usePriceHistory(productId);
  return (
    <Card className="space-y-3 p-6">
      <h2 className="font-semibold">Harga</h2>
      <p className="text-sm text-muted">Harga dijadwalkan dari menu Administrasi → Daftar harga atau lewat Data Hub.</p>
      <DataTable
        rows={data}
        loading={isLoading}
        rowKey={(h) => h.id}
        empty="Belum ada harga."
        columns={[
          { key: 'list', header: 'Daftar', render: (h) => h.priceList.code },
          { key: 'uom', header: 'Satuan', render: (h) => h.uomCode },
          { key: 'branch', header: 'Cabang', render: (h) => h.branch?.code ?? 'Semua' },
          { key: 'min', header: 'Min qty', className: 'tabular text-right', render: (h) => Number(h.minQty) },
          { key: 'price', header: 'Harga', className: 'tabular text-right', render: (h) => formatRupiah(h.price) },
          { key: 'from', header: 'Berlaku mulai', className: 'whitespace-nowrap', render: (h) => formatDate(`${h.validFrom}T00:00:00+07:00`) },
          { key: 'status', header: '', render: (h) => <Badge tone={STATUS[h.status].tone}>{STATUS[h.status].label}</Badge> },
        ]}
      />
    </Card>
  );
}
