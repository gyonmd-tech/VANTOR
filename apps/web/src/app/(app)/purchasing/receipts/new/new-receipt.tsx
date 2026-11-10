'use client';

import type { OrderSummaryDto, Paginated, ReceiptDto } from '@vantor/contracts';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput } from '@/components/date-picker';
import { PageHeader, Textarea } from '@/components/kit';
import { useAction } from '@/features/admin/api';
import { useWarehouses } from '@/features/inventory/api';
import { purKeys, useOrder } from '@/features/purchasing/api';
import { api, ApiError } from '@/lib/api';
import { formatQty } from '@/lib/format';

type LineState = { accepted: string; quarantine: string; rejected: string; bonus: string; batchNo: string; expiryDate: string };
const EMPTY: LineState = { accepted: '', quarantine: '', rejected: '', bonus: '', batchNo: '', expiryDate: '' };
const n = (v: string) => Number(String(v).replace(',', '.')) || 0;

/** Phone-friendly goods receipt for one PO (spec m3 C6): one card per PO line. */
export function NewReceipt() {
  const uid = useId();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const orderId = params.get('orderId') ?? '';
  const open = useQuery({
    queryKey: purKeys.list('orders', { receivable: true }),
    queryFn: async () => {
      const [a, p] = await Promise.all([
        api<Paginated<OrderSummaryDto>>('/purchasing/orders', { query: { status: 'APPROVED', pageSize: 100 } }),
        api<Paginated<OrderSummaryDto>>('/purchasing/orders', { query: { status: 'PARTIAL', pageSize: 100 } }),
      ]);
      return [...a.data, ...p.data];
    },
  });
  const { data: o } = useOrder(orderId || null);
  const warehouses = useWarehouses();
  const racks = warehouses.data?.find((w) => w.id === o?.warehouse.id)?.locations.filter((l) => l.type !== 'TRANSIT' && l.type !== 'QUARANTINE') ?? [];
  const [state, setState] = useState<Record<string, LineState>>({});
  const [deliveryNo, setDeliveryNo] = useState('');
  const [locationId, setLocationId] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction((body: object) => api<ReceiptDto>('/purchasing/receipts', { method: 'POST', body }), [purKeys.all, ['inventory']]);
  const get = (id: string) => state[id] ?? EMPTY;
  const set = (id: string, patch: Partial<LineState>) => setState((s) => ({ ...s, [id]: { ...get(id), ...patch } }));

  const choose = (id: string) => {
    setState({});
    window.history.replaceState(null, '', id ? `${pathname}?orderId=${id}` : pathname);
  };

  const submit = async () => {
    if (!o) return;
    setFormError(null);
    const lines = o.lines
      .map((l) => ({ l, s: get(l.id) }))
      .filter(({ s }) => n(s.accepted) + n(s.quarantine) + n(s.rejected) + n(s.bonus) > 0)
      .map(({ l, s }) => ({ orderLineId: l.id, qtyAccepted: String(n(s.accepted)), qtyQuarantine: String(n(s.quarantine)), qtyRejected: String(n(s.rejected)), bonusQty: String(n(s.bonus)), batchNo: s.batchNo, expiryDate: s.expiryDate }));
    if (!lines.length) {
      setFormError('Isi minimal satu qty yang diterima');
      return;
    }
    try {
      const r = await save.mutateAsync({ orderId: o.id, deliveryNo, notes, locationId, lines });
      router.push(`/purchasing/receipts/${r.id}`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan');
    }
  };

  return (
    <>
      <PageHeader title="Terima barang" description="Hitung barang yang turun dari truk. Kelebihan kirim hanya diterima sampai toleransi supplier." />
      <section className="grid gap-3 rounded-panel bg-surface p-5 sm:grid-cols-3">
        <Field label="Purchase order" htmlFor={`${uid}-po`}>
          <Dropdown
            id={`${uid}-po`}
            value={orderId}
            onChange={choose}
            placeholder={open.isLoading ? 'Memuat…' : 'Pilih PO yang datang'}
            options={(open.data ?? []).map((x) => ({ value: x.id, label: x.docNo, description: `${x.supplier.code} — ${x.supplier.name} · diterima ${x.receivedPct}%` }))}
          />
        </Field>
        <Field label="No. surat jalan supplier" htmlFor={`${uid}-sj`}>
          <Input id={`${uid}-sj`} value={deliveryNo} onChange={(e) => setDeliveryNo(e.target.value)} />
        </Field>
        <Field label="Rak penerimaan" htmlFor={`${uid}-rack`}>
          <Dropdown id={`${uid}-rack`} value={locationId} onChange={setLocationId} options={[{ value: '', label: 'Otomatis', description: 'Staging, lalu penyimpanan' }, ...racks.map((r) => ({ value: r.id, label: r.code }))]} />
        </Field>
      </section>

      {o ? (
        <>
          <p className="px-1 text-sm text-muted">
            {o.supplier.code} — {o.supplier.name} · ke {o.warehouse.code} · toleransi lebih-kirim {Number(o.supplier.overReceiptPct)}%
          </p>
          <div className="grid gap-3 lg:grid-cols-2">
            {o.lines.map((l) => {
              const s = get(l.id);
              const remaining = Math.max(0, Number(l.qty) - Number(l.qtyReceived));
              const done = remaining === 0 && Number(l.bonusReceived) >= Number(l.bonusQty);
              return (
                <section key={l.id} aria-label={`Baris ${l.product.code}`} className={`space-y-3 rounded-panel bg-surface p-4 ${done ? 'opacity-60' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm">
                      <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
                    </p>
                    <span className="shrink-0 text-xs text-muted tabular">
                      sisa {formatQty(String(remaining))} {l.uomCode}
                      {Number(l.bonusQty) ? ` · bonus ${formatQty(String(Number(l.bonusQty) - Number(l.bonusReceived)))}` : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        ['accepted', 'Diterima baik'],
                        ['quarantine', 'Ke karantina'],
                        ['rejected', 'Ditolak'],
                        ['bonus', 'Bonus'],
                      ] as const
                    ).map(([k, label]) => (
                      <div key={k} className="space-y-1">
                        <label htmlFor={`${uid}-${l.id}-${k}`} className="block text-xs text-muted">
                          {label}
                        </label>
                        <Input
                          id={`${uid}-${l.id}-${k}`}
                          aria-label={`${label} ${l.product.code}`}
                          inputMode="decimal"
                          className="h-12 text-right text-base tabular"
                          value={s[k]}
                          onChange={(e) => set(l.id, { [k]: e.target.value })}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input aria-label={`Batch ${l.product.code}`} placeholder="No. batch" value={s.batchNo} onChange={(e) => set(l.id, { batchNo: e.target.value })} />
                    <DateInput label={`ED ${l.product.code}`} placeholder="Tanggal ED" value={s.expiryDate} onChange={(v) => set(l.id, { expiryDate: v })} clearable />
                  </div>
                  {!done && remaining > 0 ? (
                    <Button variant="ghost" size="sm" onClick={() => set(l.id, { accepted: String(remaining), bonus: String(Math.max(0, Number(l.bonusQty) - Number(l.bonusReceived))) })}>
                      Isi sesuai sisa PO
                    </Button>
                  ) : null}
                </section>
              );
            })}
          </div>
          <Field label="Catatan" htmlFor={`${uid}-n`}>
            <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {formError ? <Alert>{formError}</Alert> : null}
          <Button className="h-12 w-full sm:w-auto" disabled={save.isPending} onClick={submit}>
            Simpan penerimaan
          </Button>
        </>
      ) : null}
    </>
  );
}
