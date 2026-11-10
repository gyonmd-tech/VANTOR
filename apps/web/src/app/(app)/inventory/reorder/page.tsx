'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { P, reorderRuleInputSchema, type ReorderRowDto, type ReorderRuleInput, type ReorderRuleInputDto } from '@vantor/contracts';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Checkbox, DataTable, Modal, Notice, PageHeader } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { invKeys, useReorder } from '@/features/inventory/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { WarehouseSelect } from '@/features/inventory/ui';
import { api, ApiError } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { formatQty } from '@/lib/format';

/** Reorder points (min/max) and the "perlu dipesan" list (spec C9). */
export default function ReorderPage() {
  const [warehouseId, setWarehouseId] = useState('');
  const [onlyNeeded, setOnlyNeeded] = useState(true);
  const [editing, setEditing] = useState<ReorderRowDto | 'new' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.reorder.manage);
  const { data, isLoading, error } = useReorder({ warehouseId: warehouseId || undefined, onlyNeeded });
  const remove = useAction((id: string) => api(`/inventory/reorder/rules/${id}`, { method: 'DELETE' }), [invKeys.all]);

  return (
    <>
      <PageHeader
        title="Titik pesan ulang"
        description="Min/max per produk per gudang (satuan dasar). Bila stok + barang dalam perjalanan di bawah min, sistem menyarankan pesan sampai max."
        actions={
          canManage ? (
            <>
              <Link href="/admin/data-hub" className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-3.5 text-sm font-medium hover:bg-background">
                Impor dari Excel
              </Link>
              <Button onClick={() => setEditing('new')}>+ Atur min/max</Button>
            </>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-4">
        <WarehouseSelect value={warehouseId} onChange={setWarehouseId} />
        <Checkbox label="Hanya yang perlu dipesan" checked={onlyNeeded} onChange={(e) => setOnlyNeeded(e.target.checked)} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<ReorderRowDto>
        rows={data}
        loading={isLoading}
        rowKey={(r) => r.ruleId}
        empty={onlyNeeded ? 'Tidak ada produk di bawah titik pesan ulang.' : 'Belum ada aturan min/max.'}
        columns={[
          {
            key: 'product',
            header: 'Produk',
            render: (r) => (
              <Link href={`/inventory/stock-card?productId=${r.product.id}&warehouseId=${r.warehouse.id}`} className="hover:underline">
                <span className="font-mono text-xs text-muted">{r.product.code}</span> {r.product.name}
              </Link>
            ),
          },
          { key: 'wh', header: 'Gudang', render: (r) => r.warehouse.code },
          { key: 'min', header: 'Min', className: 'tabular text-right', render: (r) => formatQty(r.minQty) },
          { key: 'max', header: 'Max', className: 'tabular text-right', render: (r) => formatQty(r.maxQty) },
          { key: 'onhand', header: 'Stok', className: 'tabular text-right', render: (r) => formatQty(r.onHand) },
          { key: 'transit', header: 'Dalam perjalanan', className: 'tabular text-right', render: (r) => formatQty(r.inTransit) },
          {
            key: 'suggest',
            header: 'Saran pesan',
            className: 'tabular text-right',
            render: (r) => (Number(r.suggestedQty) > 0 ? <strong className="text-warning">{formatQty(r.suggestedQty)} {r.product.baseUom}</strong> : <span className="text-muted">—</span>),
          },
          ...(canManage
            ? [
                {
                  key: 'act',
                  header: '',
                  render: (r: ReorderRowDto) => (
                    <div className="flex gap-1">
                      <Button variant="ghost" onClick={() => setEditing(r)} aria-label={`Ubah min/max ${r.product.code} ${r.warehouse.code}`}>
                        Ubah
                      </Button>
                      <Button
                        variant="ghost"
                        className="text-danger"
                        aria-label={`Hapus aturan ${r.product.code} ${r.warehouse.code}`}
                        onClick={async () => {
                          if (!window.confirm(`Hapus aturan min/max ${r.product.code} di ${r.warehouse.code}?`)) return;
                          try {
                            await remove.mutateAsync(r.ruleId);
                            setMessage('Aturan dihapus.');
                          } catch (err) {
                            setMessage(err instanceof ApiError ? err.message : 'Gagal menghapus.');
                          }
                        }}
                      >
                        Hapus
                      </Button>
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Atur min/max' : 'Ubah min/max'}>
        {editing ? (
          <RuleForm
            row={editing === 'new' ? null : editing}
            defaultWarehouse={warehouseId}
            onDone={(msg) => {
              setEditing(null);
              setMessage(msg);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

function RuleForm({ row, defaultWarehouse, onDone }: { row: ReorderRowDto | null; defaultWarehouse: string; onDone: (msg: string) => void }) {
  const uid = useId();
  const [product, setProduct] = useState<Pick<PickedProduct, 'id' | 'code' | 'name' | 'baseUom'> | null>(row ? row.product : null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ReorderRuleInput, unknown, ReorderRuleInputDto>({
    resolver: zodResolver(reorderRuleInputSchema),
    defaultValues: {
      productId: row?.product.id ?? '',
      warehouseId: row?.warehouse.id ?? defaultWarehouse,
      minQty: row ? String(Number(row.minQty)) : '',
      maxQty: row ? String(Number(row.maxQty)) : '',
    },
  });
  const save = useAction((b: ReorderRuleInputDto) => api('/inventory/reorder/rules', { method: 'PUT', body: b }), [invKeys.all]);
  const e = form.formState.errors;
  const warehouseId = useWatch({ control: form.control, name: 'warehouseId' });
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={form.handleSubmit(async (v) => {
        setFormError(null);
        try {
          await save.mutateAsync(v);
          onDone(`Min/max ${product?.code} disimpan.`);
        } catch (err) {
          applyApiError(err, form.setError, setFormError);
        }
      })}
    >
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Gudang" htmlFor={`${uid}-w`} error={e.warehouseId?.message}>
        <WarehouseSelect id={`${uid}-w`} allowAll={false} value={warehouseId} onChange={(v) => form.setValue('warehouseId', v, { shouldValidate: true })} />
      </Field>
      <Field label="Produk" htmlFor={`${uid}-p`} error={e.productId?.message}>
        {product ? (
          <p className="rounded-md border border-border px-3 py-2 text-sm">
            <span className="font-mono text-xs text-muted">{product.code}</span> {product.name}
          </p>
        ) : (
          <ProductPicker
            id={`${uid}-p`}
            onPick={(p) => {
              setProduct(p);
              form.setValue('productId', p.id, { shouldValidate: true });
            }}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Min (${product?.baseUom ?? 'satuan dasar'})`} htmlFor={`${uid}-min`} error={e.minQty?.message}>
          <Input id={`${uid}-min`} inputMode="decimal" {...form.register('minQty')} />
        </Field>
        <Field label={`Max (${product?.baseUom ?? 'satuan dasar'})`} htmlFor={`${uid}-max`} error={e.maxQty?.message}>
          <Input id={`${uid}-max`} inputMode="decimal" {...form.register('maxQty')} />
        </Field>
      </div>
      <Button type="submit" disabled={form.formState.isSubmitting || !product}>
        Simpan
      </Button>
    </form>
  );
}
