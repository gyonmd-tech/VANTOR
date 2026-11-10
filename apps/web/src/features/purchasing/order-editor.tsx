'use client';

import { orderInputSchema, type OrderDto } from '@vantor/contracts';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { EmptyState, Textarea } from '@/components/kit';
import { useAction } from '@/features/admin/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { WarehouseSelect } from '@/features/inventory/ui';
import { api, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { fetchLastPrices, purKeys } from './api';
import { SupplierSelect } from './ui';

type Line = {
  key: string;
  product: { id: string; code: string; name: string; baseUom: string };
  uoms: { uomCode: string; factor: string }[];
  uomCode: string;
  qty: string;
  bonusQty: string;
  price: string;
  disc1: string;
  disc2: string;
  disc3: string;
  prLineId: string | null;
  lastFrom?: string;
};

const num = (v: string) => Number(String(v).replace(',', '.')) || 0;
/** Same rule as the API (ADR-015): discounts applied one after another. */
const net = (l: Line) => num(l.price) * (1 - num(l.disc1) / 100) * (1 - num(l.disc2) / 100) * (1 - num(l.disc3) / 100);
const amount = (l: Line) => Math.round(net(l) * num(l.qty) * 100) / 100;
const str = (n: number) => String(Math.round(n * 10000) / 10000);

/** PO editor for a new order or a draft (spec m3 C3). The API recomputes every total. */
export function OrderEditor({ order }: { order: OrderDto | null }) {
  const uid = useId();
  const router = useRouter();
  const [supplierId, setSupplierId] = useState(order?.supplier.id ?? '');
  const [warehouseId, setWarehouseId] = useState(order?.warehouse.id ?? '');
  const [orderDate, setOrderDate] = useState(order?.orderDate ?? todayJakarta());
  const [expectedDate, setExpectedDate] = useState(order?.expectedDate ?? '');
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [lines, setLines] = useState<Line[]>(
    (order?.lines ?? []).map((l) => ({
      key: l.id,
      product: l.product,
      uoms: [{ uomCode: l.uomCode, factor: l.factor }],
      uomCode: l.uomCode,
      qty: str(Number(l.qty)),
      bonusQty: str(Number(l.bonusQty)),
      price: str(Number(l.price)),
      disc1: l.disc1,
      disc2: l.disc2,
      disc3: l.disc3,
      prLineId: l.prLineId,
    })),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useAction(async (submit: boolean) => {
    const body = orderInputSchema.parse({
      supplierId,
      warehouseId,
      orderDate,
      expectedDate,
      notes,
      lines: lines.map((l) => ({ productId: l.product.id, uomCode: l.uomCode, qty: l.qty, bonusQty: l.bonusQty || '0', price: l.price || '0', disc1: l.disc1, disc2: l.disc2, disc3: l.disc3, prLineId: l.prLineId })),
    });
    let o = order
      ? await api<OrderDto>(`/purchasing/orders/${order.id}`, { method: 'PUT', query: { version: order.version }, body })
      : await api<OrderDto>('/purchasing/orders', { method: 'POST', body });
    if (submit) o = await api<OrderDto>(`/purchasing/orders/${o.id}/submit`, { method: 'POST', body: { version: o.version } });
    return o;
  }, [purKeys.all]);

  const add = async (p: PickedProduct) => {
    if (lines.some((l) => l.product.id === p.id)) return;
    const line: Line = { key: `${p.id}-${Date.now()}`, product: p, uoms: p.uoms, uomCode: p.uomCode, qty: '1', bonusQty: '0', price: '', disc1: '0', disc2: '0', disc3: '0', prLineId: null };
    if (supplierId) {
      const all = await fetchLastPrices(supplierId, [p.id]).catch(() => []);
      const last = all.find((x) => x.uomCode === p.uomCode) ?? all[0];
      if (last) Object.assign(line, { uomCode: last.uomCode, price: str(Number(last.price)), disc1: last.disc1, disc2: last.disc2, disc3: last.disc3, lastFrom: last.from });
    }
    setLines((ls) => [...ls, line]);
  };

  const submit = async (andSubmit: boolean) => {
    setFormError(null);
    try {
      const o = await save.mutateAsync(andSubmit);
      router.push(`/purchasing/orders/${o.id}`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Periksa isian: supplier, gudang, tanggal, dan minimal satu barang');
    }
  };

  const subtotal = lines.reduce((s, l) => s + amount(l), 0);
  return (
    <div className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <section className="grid gap-3 rounded-panel bg-surface p-5 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Supplier" htmlFor={`${uid}-s`}>
          <SupplierSelect id={`${uid}-s`} value={supplierId} onChange={setSupplierId} />
        </Field>
        <Field label="Gudang tujuan" htmlFor={`${uid}-w`}>
          <WarehouseSelect id={`${uid}-w`} allowAll={false} value={warehouseId} onChange={setWarehouseId} />
        </Field>
        <Field label="Tanggal PO" htmlFor={`${uid}-d`}>
          <DateInput id={`${uid}-d`} value={orderDate} onChange={setOrderDate} />
        </Field>
        <Field label="Perkiraan datang" htmlFor={`${uid}-e`}>
          <DateInput id={`${uid}-e`} value={expectedDate} onChange={setExpectedDate} min={orderDate} clearable placeholder="Opsional" />
        </Field>
      </section>

      <section className="space-y-3 rounded-panel bg-surface p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-medium">Barang</h2>
          <div className="w-full max-w-md">
            <ProductPicker id={`${uid}-p`} placeholder="Scan atau cari produk untuk ditambah…" onPick={(p) => void add(p)} />
          </div>
        </div>
        {lines.length === 0 ? (
          <EmptyState title="Belum ada barang" description={supplierId ? 'Harga terakhir dari supplier ini diisi otomatis.' : 'Pilih supplier dulu agar harga terakhir terisi otomatis.'} />
        ) : (
          <div className="overflow-x-auto rounded-tile bg-surface-2 p-1.5">
            <table className="w-full min-w-[920px] border-separate border-spacing-y-1 text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="px-2 py-1.5 font-medium">Produk</th>
                  <th className="px-2 py-1.5 font-medium">Qty</th>
                  <th className="px-2 py-1.5 font-medium">Satuan</th>
                  <th className="px-2 py-1.5 font-medium">Bonus</th>
                  <th className="px-2 py-1.5 font-medium">Harga / satuan</th>
                  <th className="px-2 py-1.5 font-medium">Diskon % (bertingkat)</th>
                  <th className="px-2 py-1.5 text-right font-medium">Harga bersih</th>
                  <th className="px-2 py-1.5 text-right font-medium">Jumlah</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key} className="bg-surface">
                    <td className="rounded-l-xl px-2 py-2">
                      <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
                      {l.lastFrom ? <span className="block text-xs text-muted">harga dari {l.lastFrom}</span> : null}
                      {l.prLineId ? <span className="block text-xs text-muted">dari permintaan</span> : null}
                    </td>
                    <td className="px-1 py-2">
                      <Input aria-label={`Qty ${l.product.code}`} inputMode="decimal" className="h-10 w-20 text-right tabular" value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} />
                    </td>
                    <td className="px-1 py-2">
                      <Dropdown label={`Satuan ${l.product.code}`} className="h-10 w-24" value={l.uomCode} onChange={(v) => update(l.key, { uomCode: v })} options={l.uoms.map((u) => ({ value: u.uomCode, label: u.uomCode, description: `${Number(u.factor)} ${l.product.baseUom}` }))} />
                    </td>
                    <td className="px-1 py-2">
                      <Input aria-label={`Bonus ${l.product.code}`} inputMode="decimal" className="h-10 w-16 text-right tabular" value={l.bonusQty} onChange={(e) => update(l.key, { bonusQty: e.target.value })} />
                    </td>
                    <td className="px-1 py-2">
                      <Input aria-label={`Harga ${l.product.code}`} inputMode="decimal" className="h-10 w-28 text-right tabular" value={l.price} onChange={(e) => update(l.key, { price: e.target.value })} />
                    </td>
                    <td className="px-1 py-2">
                      <span className="flex gap-1">
                        {(['disc1', 'disc2', 'disc3'] as const).map((d, i) => (
                          <Input key={d} aria-label={`Diskon ${i + 1} ${l.product.code}`} inputMode="decimal" className="h-10 w-14 px-2 text-right tabular" value={l[d]} onChange={(e) => update(l.key, { [d]: e.target.value })} />
                        ))}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular">{formatRupiah(net(l).toFixed(2))}</td>
                    <td className="px-2 py-2 text-right font-medium tabular">{formatRupiah(amount(l).toFixed(2))}</td>
                    <td className="rounded-r-xl px-1 py-2">
                      <Button variant="ghost" size="sm" aria-label={`Hapus ${l.product.code}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        ✕
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="w-full max-w-md">
            <Field label="Catatan untuk supplier" htmlFor={`${uid}-n`}>
              <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
          <div className="min-w-60 space-y-1 text-right text-sm">
            <p>
              Subtotal <strong className="ml-2 tabular">{formatRupiah(subtotal.toFixed(2))}</strong>
            </p>
            <p className="text-xs text-muted">PPN dihitung dari pengaturan pajak saat disimpan</p>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap gap-2">
        <Button disabled={save.isPending || !lines.length} onClick={() => submit(true)}>
          Simpan & ajukan approval
        </Button>
        <Button variant="secondary" disabled={save.isPending || !lines.length} onClick={() => submit(false)}>
          Simpan draf
        </Button>
      </div>
    </div>
  );
}
