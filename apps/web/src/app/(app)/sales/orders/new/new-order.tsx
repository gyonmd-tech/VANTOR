'use client';

import { SO_APPROVAL_REASONS, type SoDto, type SoPreviewDto } from '@vantor/contracts';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { EmptyState, PageHeader, Panel, Textarea } from '@/components/kit';
import { useAction } from '@/features/admin/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { WarehouseSelect } from '@/features/inventory/ui';
import { salesKeys } from '@/features/sales/api';
import { CustomerSelect } from '@/features/sales/ui';
import { api, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';

type Line = { product: PickedProduct; uomCode: string; qty: string; discPct: string };

/** New SO, phone-friendly (salesman in the field): live prices, promotions and credit check. */
export function NewOrder() {
  const uid = useId();
  const router = useRouter();
  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [orderDate, setOrderDate] = useState(todayJakarta());
  const [deliveryDate, setDeliveryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction(async (body: object) => {
    const so = await api<SoDto>('/sales/orders', { method: 'POST', body });
    return api<SoDto>(`/sales/orders/${so.id}/submit`, { method: 'POST', body: { version: so.version } });
  }, [salesKeys.all, ['inventory']]);
  const body = () => ({ customerId, warehouseId, orderDate, deliveryDate, notes, lines: lines.map((l) => ({ productId: l.product.id, uomCode: l.uomCode, qty: l.qty, discPct: l.discPct || '0' })) });

  // Live preview (debounced): prices, promotions, credit.
  const key = JSON.stringify(body());
  const ready = !!customerId && !!warehouseId && lines.length > 0 && lines.every((l) => Number(l.qty) > 0);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(key), 350);
    return () => clearTimeout(t);
  }, [key]);
  const pq = useQuery({
    queryKey: ['sales', 'preview', debounced],
    queryFn: () => api<SoPreviewDto>('/sales/orders/preview', { method: 'POST', body: JSON.parse(debounced) }),
    enabled: ready && debounced === key,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const preview = ready ? (pq.data ?? null) : null;
  const previewError = ready && pq.error ? (pq.error instanceof ApiError ? pq.error.message : 'Gagal menghitung harga') : null;

  const add = (p: PickedProduct) => {
    const dus = p.uoms.find((u) => u.uomCode !== p.baseUom)?.uomCode ?? p.baseUom;
    setLines((ls) => (ls.some((l) => l.product.id === p.id) ? ls : [...ls, { product: p, uomCode: dus, qty: '1', discPct: '' }]));
  };
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const pv = (i: number) => preview?.lines.filter((l) => !l.isBonus)[i];

  return (
    <>
      <PageHeader title="Sales order baru" description="Pilih pelanggan & gudang, tambah barang. Harga, promo, dan cek kredit dihitung langsung." />
      <section className="grid gap-3 rounded-panel bg-surface p-5 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Pelanggan" htmlFor={`${uid}-c`}>
          <CustomerSelect id={`${uid}-c`} value={customerId} onChange={setCustomerId} />
        </Field>
        <Field label="Dikirim dari" htmlFor={`${uid}-w`}>
          <WarehouseSelect id={`${uid}-w`} value={warehouseId} onChange={setWarehouseId} allowAll={false} filter={(w) => w.accessible && !w.isStore} />
        </Field>
        <Field label="Tanggal SO" htmlFor={`${uid}-d`}>
          <DateInput id={`${uid}-d`} value={orderDate} onChange={setOrderDate} />
        </Field>
        <Field label="Tanggal kirim" htmlFor={`${uid}-k`}>
          <DateInput id={`${uid}-k`} value={deliveryDate} onChange={setDeliveryDate} clearable placeholder="Secepatnya" />
        </Field>
      </section>

      <Panel title="Barang" subtitle={preview ? `Daftar harga ${preview.priceList.code}` : 'Harga muncul setelah pelanggan & gudang dipilih'}>
        <ProductPicker id={`${uid}-p`} placeholder="Scan atau cari produk…" onPick={add} />
        {lines.length === 0 ? (
          <EmptyState title="Belum ada barang" description="Cari produk di atas untuk menambah." />
        ) : (
          <ul className="space-y-2" aria-label="Baris sales order">
            {lines.map((l, i) => {
              const p = pv(i);
              return (
                <li key={l.product.id} className="grid gap-2 rounded-card bg-surface-2 p-3 sm:grid-cols-[2fr_auto_auto_auto_1fr_auto] sm:items-center">
                  <span className="text-sm">
                    <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
                    {p?.promotion ? <Badge tone="accent">{p.promotion.name}</Badge> : null}
                  </span>
                  <Dropdown label={`Satuan ${l.product.code}`} value={l.uomCode} onChange={(v) => set(i, { uomCode: v })} options={[l.product.baseUom, ...l.product.uoms.map((u) => u.uomCode)].filter((v, k, a) => a.indexOf(v) === k).map((u) => ({ value: u, label: u }))} />
                  <Input aria-label={`Qty ${l.product.code}`} inputMode="decimal" className="h-11 w-24 text-right text-base tabular" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
                  <Input aria-label={`Diskon ${l.product.code}`} inputMode="decimal" placeholder="Disk %" className="h-11 w-24 text-right tabular" value={l.discPct} onChange={(e) => set(i, { discPct: e.target.value })} />
                  <span className="text-right text-sm tabular">
                    {p ? (
                      <>
                        <span className="block font-medium">{formatRupiah(p.amount)}</span>
                        <span className="text-xs text-muted">@ {formatRupiah(String(Number(p.netPrice)))}{Number(p.listPrice ?? 0) !== Number(p.netPrice) ? ` (daftar ${formatRupiah(p.listPrice!)})` : ''}</span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Hapus</Button>
                </li>
              );
            })}
            {(preview?.lines ?? [])
              .filter((l) => l.isBonus)
              .map((b, k) => (
                <li key={`bonus-${k}`} className="flex items-center justify-between rounded-card border border-dashed border-border px-3 py-2 text-sm">
                  <span>
                    <Badge tone="success">Bonus</Badge> {lines.find((l) => l.product.id === b.productId)?.product.name ?? 'Barang promo'} — {Number(b.qty)} {b.uomCode}
                  </span>
                  <span className="text-xs text-muted">{b.promotion?.name}</span>
                </li>
              ))}
          </ul>
        )}
        {previewError ? <Alert>{previewError}</Alert> : null}
      </Panel>

      {preview ? (
        <section className="grid gap-3 lg:grid-cols-[1fr_1fr]">
          <Panel title="Kredit pelanggan">
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted">Limit</dt>
              <dd className="text-right tabular">{preview.credit.termDays === 0 ? 'Tunai' : formatRupiah(preview.credit.limit)}</dd>
              <dt className="text-muted">Eksposur (piutang + SO terbuka)</dt>
              <dd className="text-right tabular">{formatRupiah(preview.credit.exposure)}</dd>
              <dt className="text-muted">Tunggakan tertua</dt>
              <dd className="text-right tabular">{preview.credit.overdueDays > 0 ? `${preview.credit.overdueDays} hari` : '—'}</dd>
            </dl>
            {preview.approvalReasons.length ? (
              <ul className="space-y-1" aria-label="Alasan approval">
                {preview.approvalReasons.map((r) => (
                  <li key={r.code} className="rounded-card bg-warning-soft px-3 py-2 text-sm text-warning">
                    <strong>{SO_APPROVAL_REASONS[r.code]}</strong> — {r.detail}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-card bg-success-soft px-3 py-2 text-sm text-success">Aman — SO langsung terkonfirmasi dan stok dipesan.</p>
            )}
          </Panel>
          <Panel title="Total">
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted">Subtotal</dt>
              <dd className="text-right tabular">{formatRupiah(preview.subtotal)}</dd>
              <dt className="text-muted">PPN</dt>
              <dd className="text-right tabular">{formatRupiah(preview.vatAmount)}</dd>
              <dt className="font-semibold">Total</dt>
              <dd className="text-right text-lg font-semibold tabular">{formatRupiah(preview.total)}</dd>
            </dl>
          </Panel>
        </section>
      ) : null}

      <Field label="Catatan" htmlFor={`${uid}-n`}>
        <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {formError ? <Alert>{formError}</Alert> : null}
      <Button
        className="h-12 w-full sm:w-auto"
        disabled={save.isPending || !preview}
        onClick={async () => {
          setFormError(null);
          try {
            const so = await save.mutateAsync(body());
            router.push(`/sales/orders/${so.id}`);
          } catch (e) {
            setFormError(e instanceof ApiError ? e.message : 'Gagal menyimpan');
          }
        }}
      >
        {preview?.approvalReasons.length ? 'Simpan & ajukan approval' : 'Simpan & konfirmasi'}
      </Button>
    </>
  );
}
