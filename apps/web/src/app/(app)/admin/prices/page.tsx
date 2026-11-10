'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { P, priceItemInputSchema, type Paginated, type PriceItemInput, type PriceItemInputDto, type ProductDto } from '@vantor/contracts';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown, FormDropdown } from '@/components/dropdown';
import { DateInput } from '@/components/date-picker';
import { DataTable, Modal, Notice, PageHeader, Pager, Tabs, SearchInput } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction, useBranches } from '@/features/admin/api';
import { jakartaToday, usePriceLists, usePrices } from '@/features/master/api';
import { api, ApiError } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { formatDate, formatRupiah } from '@/lib/format';

const dateLabel = (iso: string) => formatDate(`${iso}T00:00:00+07:00`);

export default function PricesPage() {
  const lists = usePriceLists();
  const branches = useBranches();
  const canManage = useCan(P.price.manage);
  const [chosenList, setListId] = useState<string>('');
  const listId = chosenList || lists.data?.[0]?.id || ''; // default to the first list (RETAIL)
  const [branchId, setBranchId] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [scheduling, setScheduling] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const { data, isLoading, error } = usePrices({ priceListId: listId || undefined, branchId: branchId || undefined, q: q || undefined, page });
  const cancel = useAction((id: string) => api(`/pricing/prices/${id}`, { method: 'DELETE' }), [['pricing']]);

  return (
    <>
      <PageHeader
        title="Daftar harga"
        description="Harga per daftar, satuan, cabang, dan jumlah minimum. Harga baru bisa dijadwalkan dengan tanggal berlaku."
        actions={
          <>
            <Link href="/admin/data-hub" className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-3.5 text-sm font-medium hover:bg-background">
              Impor dari Excel
            </Link>
            {canManage ? <Button onClick={() => setScheduling(true)}>+ Jadwalkan harga</Button> : null}
          </>
        }
      />
      {lists.data ? (
        <Tabs<string>
          value={listId}
          onChange={(v) => {
            setListId(v);
            setPage(1);
          }}
          tabs={lists.data.map((l) => ({ key: l.id, label: l.code }))}
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Cari produk" placeholder="Cari kode atau nama produk…" className="max-w-sm flex-1 basis-60" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Dropdown
          label="Cabang"
          variant="filter"
          prefix="Cabang"
          value={branchId}
          onChange={(v) => {
            setBranchId(v);
            setPage(1);
          }}
          options={[{ value: '', label: 'Semua', description: 'Harga umum + khusus cabang' }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.code, description: `${b.name} · umum + khusus cabang` }))]}
        />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => `${r.product.id}|${r.uomCode}|${r.branch?.id ?? '*'}|${r.minQty}`}
        empty="Belum ada harga di daftar ini."
        columns={[
          {
            key: 'product',
            header: 'Produk',
            render: (r) => (
              <Link href={`/products/${r.product.id}`} className="hover:underline">
                <span className="font-mono text-xs text-muted">{r.product.code}</span> {r.product.name}
              </Link>
            ),
          },
          { key: 'uom', header: 'Satuan', render: (r) => r.uomCode },
          { key: 'branch', header: 'Cabang', render: (r) => (r.branch ? <Badge tone="warning">{r.branch.code}</Badge> : <span className="text-muted">Semua</span>) },
          { key: 'min', header: 'Min qty', className: 'tabular text-right', render: (r) => Number(r.minQty) },
          {
            key: 'cur',
            header: 'Harga berlaku',
            className: 'text-right',
            render: (r) =>
              r.current ? (
                <div className="tabular">
                  <span className="font-medium">{formatRupiah(r.current.price)}</span>
                  <p className="text-xs text-muted">sejak {dateLabel(r.current.validFrom)}</p>
                </div>
              ) : (
                <span className="text-muted">—</span>
              ),
          },
          {
            key: 'next',
            header: 'Terjadwal',
            render: (r) =>
              r.next ? (
                <div className="flex items-center gap-2">
                  <div className="tabular">
                    <span className="font-medium text-warning">{formatRupiah(r.next.price)}</span>
                    <p className="text-xs text-muted">mulai {dateLabel(r.next.validFrom)}</p>
                  </div>
                  {canManage ? (
                    <Button
                      variant="ghost"
                      className="text-danger"
                      aria-label={`Batalkan harga terjadwal ${r.product.code}`}
                      onClick={async () => {
                        if (!window.confirm(`Batalkan harga ${formatRupiah(r.next!.price)} mulai ${dateLabel(r.next!.validFrom)}?`)) return;
                        try {
                          await cancel.mutateAsync(r.next!.id);
                          setMessage('Harga terjadwal dibatalkan.');
                        } catch (err) {
                          setMessage(err instanceof ApiError ? err.message : 'Gagal membatalkan.');
                        }
                      }}
                    >
                      Batal
                    </Button>
                  ) : null}
                </div>
              ) : (
                <span className="text-muted">—</span>
              ),
          },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={scheduling} onClose={() => setScheduling(false)} title="Jadwalkan harga">
        {scheduling ? (
          <ScheduleForm
            defaultListId={listId}
            onDone={(msg) => {
              setScheduling(false);
              setMessage(msg);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

function ScheduleForm({ defaultListId, onDone }: { defaultListId: string; onDone: (msg: string) => void }) {
  const uid = useId();
  const lists = usePriceLists();
  const branches = useBranches();
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<ProductDto[]>([]);
  const [product, setProduct] = useState<ProductDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const tomorrow = new Date(Date.parse(`${jakartaToday()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const form = useForm<PriceItemInput, unknown, PriceItemInputDto>({
    resolver: zodResolver(priceItemInputSchema),
    defaultValues: { priceListId: defaultListId, productId: '', uomCode: '', branchId: '', minQty: '1', price: '', validFrom: tomorrow },
  });
  const validFrom = useWatch({ control: form.control, name: 'validFrom' });
  const save = useAction((b: PriceItemInputDto) => api<{ action: string }>('/pricing/prices', { method: 'PUT', body: b }), [['pricing'], ['products']]);

  // Debounced product search for the picker (results are hidden while the query is too short).
  const searching = search.trim().length >= 2;
  useEffect(() => {
    if (!searching) return;
    const t = setTimeout(() => {
      api<Paginated<ProductDto>>('/products', { query: { q: search, pageSize: 8 } })
        .then((r) => setFound(r.data))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [search, searching]);

  const e = form.formState.errors;
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={form.handleSubmit(async (v) => {
        setFormError(null);
        try {
          const r = await save.mutateAsync(v);
          onDone(r.action === 'UNCHANGED' ? 'Harga sama dengan yang sudah ada, tidak ada perubahan.' : `Harga ${product?.code} ${v.uomCode} dijadwalkan mulai ${dateLabel(v.validFrom)}.`);
        } catch (err) {
          applyApiError(err, form.setError, setFormError);
        }
      })}
    >
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Daftar harga" htmlFor={`${uid}-list`}>
        <FormDropdown id={`${uid}-list`} control={form.control} name="priceListId" options={(lists.data ?? []).map((l) => ({ value: l.id, label: l.code, description: l.name }))} />
      </Field>
      <Field label="Produk" htmlFor={`${uid}-product`} error={e.productId?.message}>
        {product ? (
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
            <span>
              <span className="font-mono text-xs text-muted">{product.code}</span> {product.name}
            </span>
            <Button type="button" variant="ghost" onClick={() => { setProduct(null); form.setValue('productId', ''); }}>
              Ganti
            </Button>
          </div>
        ) : (
          <>
            <Input id={`${uid}-product`} placeholder="Ketik kode atau nama…" value={search} onChange={(ev) => setSearch(ev.target.value)} autoComplete="off" />
            {searching && found.length ? (
              <ul className="mt-1 max-h-48 overflow-y-auto rounded-card border border-border p-1">
                {found.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="w-full rounded-[10px] px-3 py-2 text-left text-sm hover:bg-surface-2"
                      onClick={() => {
                        setProduct(p);
                        form.setValue('productId', p.id);
                        form.setValue('uomCode', p.uoms.find((u) => u.isSalesDefault)?.uomCode ?? p.baseUom);
                      }}
                    >
                      <span className="font-mono text-xs text-muted">{p.code}</span> {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Satuan" htmlFor={`${uid}-uom`} error={e.uomCode?.message}>
          <FormDropdown
            id={`${uid}-uom`}
            control={form.control}
            name="uomCode"
            disabled={!product}
            placeholder="Pilih produk dulu"
            options={(product?.uoms ?? []).map((u) => ({ value: u.uomCode, label: u.uomCode, description: u.isBase ? 'Satuan dasar' : `${Number(u.factorToBase)} ${product!.baseUom}` }))}
          />
        </Field>
        <Field label="Cabang" htmlFor={`${uid}-branch`} hint="Harga cabang mengalahkan harga umum">
          <FormDropdown
            id={`${uid}-branch`}
            control={form.control}
            name="branchId"
            options={[{ value: '', label: 'Semua cabang' }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.code, description: b.name }))]}
          />
        </Field>
        <Field label="Jumlah minimum" htmlFor={`${uid}-min`} error={e.minQty?.message} hint="1 = harga normal; 10 = harga mulai 10 satuan">
          <Input id={`${uid}-min`} inputMode="decimal" {...form.register('minQty')} />
        </Field>
        <Field label="Harga (Rp)" htmlFor={`${uid}-price`} error={e.price?.message}>
          <Input id={`${uid}-price`} inputMode="decimal" className="tabular text-right" {...form.register('price')} />
        </Field>
        <Field label="Berlaku mulai" htmlFor={`${uid}-from`} error={e.validFrom?.message} hint={validFrom === jakartaToday() ? 'Langsung berlaku hari ini' : undefined}>
          <DateInput
            id={`${uid}-from`}
            min={jakartaToday()}
            value={validFrom ?? ''}
            invalid={!!e.validFrom}
            onChange={(v) => form.setValue('validFrom', v, { shouldValidate: true, shouldDirty: true })}
          />
        </Field>
      </div>
      <Button type="submit" disabled={form.formState.isSubmitting || !product}>
        Simpan harga
      </Button>
    </form>
  );
}
