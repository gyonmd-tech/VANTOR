'use client';

import type { PaymentDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { Checkbox, EmptyState, Textarea } from '@/components/kit';
import { useAction } from '@/features/admin/api';
import { purKeys } from '@/features/purchasing/api';
import { SupplierSelect } from '@/features/purchasing/ui';
import { api, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { accKeys, useApItems } from './api';
import { BucketBadge, CashAccountSelect, day } from './ui';

const n = (v: string) => Number(String(v).replace(',', '.')) || 0;

/**
 * One payment to one supplier settling many invoices, fully or partly (Q2 B). Debit notes from
 * returns show as negative items that reduce the transfer. Goes to the finance manager for approval.
 */
export function PaymentForm({ initialSupplierId = '', preselect = [], onDone }: { initialSupplierId?: string; preselect?: string[]; onDone: (p: PaymentDto) => void }) {
  const uid = useId();
  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [cashAccountId, setCashAccountId] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayJakarta());
  const [reference, setReference] = useState('');
  const [bankFee, setBankFee] = useState('');
  const [discount, setDiscount] = useState('');
  const [notes, setNotes] = useState('');
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [seeded, setSeeded] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const items = useApItems({ supplierId: supplierId || undefined, status: 'OPEN', pageSize: 200 });
  const save = useAction((body: object) => api<PaymentDto>('/accounting/payments', { method: 'POST', body }), [accKeys.all, purKeys.all]);

  const rows = supplierId ? (items.data?.data ?? []) : [];
  if (!seeded && preselect.length && rows.length) {
    setSeeded(true);
    setAlloc(Object.fromEntries(rows.filter((r) => preselect.includes(r.id)).map((r) => [r.id, String(Number(r.outstanding))])));
  }
  const allocated = Object.values(alloc).reduce((s, v) => s + n(v), 0);
  const cash = allocated + n(bankFee) - n(discount);

  return (
    <div className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Supplier" htmlFor={`${uid}-s`}>
          <SupplierSelect
            id={`${uid}-s`}
            value={supplierId}
            onChange={(v) => {
              setSupplierId(v);
              setAlloc({});
            }}
          />
        </Field>
        <Field label="Dibayar dari" htmlFor={`${uid}-c`}>
          <CashAccountSelect id={`${uid}-c`} value={cashAccountId} onChange={setCashAccountId} />
        </Field>
        <Field label="Tanggal bayar" htmlFor={`${uid}-d`}>
          <DateInput id={`${uid}-d`} value={paymentDate} onChange={setPaymentDate} />
        </Field>
        <Field label="No. referensi transfer" htmlFor={`${uid}-r`}>
          <Input id={`${uid}-r`} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Opsional" />
        </Field>
      </div>

      {!supplierId ? null : items.isLoading ? (
        <p className="text-sm text-muted">Memuat tagihan…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="Tidak ada tagihan terbuka" description="Semua tagihan supplier ini sudah lunas." />
      ) : (
        <ul className="divide-y divide-border rounded-card border border-border" aria-label="Tagihan terbuka">
          {rows.map((r) => {
            const v = alloc[r.id];
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
                <Checkbox
                  checked={v !== undefined}
                  onChange={(e) =>
                    setAlloc((s) => {
                      const next = { ...s };
                      if (e.target.checked) next[r.id] = String(Number(r.outstanding));
                      else delete next[r.id];
                      return next;
                    })
                  }
                  label={
                    <span>
                      <span className="font-medium">{r.supplierInvoiceNo ?? r.docNo}</span> <span className="font-mono text-xs text-muted">{r.docNo}</span>
                      <span className="block text-xs text-muted">
                        {r.kind === 'DEBIT_NOTE' ? 'Nota debit retur' : `Jatuh tempo ${day(r.dueDate)}`} · sisa {formatRupiah(r.outstanding)}
                      </span>
                    </span>
                  }
                />
                <span className="ml-auto flex items-center gap-2">
                  <BucketBadge bucket={r.bucket} />
                  {v !== undefined ? (
                    <Input aria-label={`Dibayar ${r.supplierInvoiceNo ?? r.docNo}`} inputMode="decimal" className="h-10 w-36 text-right tabular" value={v} onChange={(e) => setAlloc({ ...alloc, [r.id]: e.target.value })} />
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Biaya transfer" htmlFor={`${uid}-f`}>
          <Input id={`${uid}-f`} inputMode="decimal" className="text-right tabular" value={bankFee} onChange={(e) => setBankFee(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Potongan dari supplier" htmlFor={`${uid}-disc`}>
          <Input id={`${uid}-disc`} inputMode="decimal" className="text-right tabular" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Catatan" htmlFor={`${uid}-n`}>
          <Textarea id={`${uid}-n`} rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface-2 px-4 py-3 text-sm">
        <span>
          Dialokasikan <strong className="tabular">{formatRupiah(allocated.toFixed(2))}</strong> · keluar dari rekening{' '}
          <strong className="tabular">{formatRupiah(cash.toFixed(2))}</strong>
        </span>
        <Button
          disabled={save.isPending || !cashAccountId || Object.keys(alloc).length === 0}
          onClick={async () => {
            setFormError(null);
            try {
              const p = await save.mutateAsync({
                supplierId,
                cashAccountId,
                paymentDate,
                reference,
                bankFee,
                discount,
                notes,
                allocations: Object.entries(alloc).map(([apItemId, amount]) => ({ apItemId, amount: String(n(amount)) })),
              });
              onDone(p);
            } catch (err) {
              setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan');
            }
          }}
        >
          Ajukan pembayaran
        </Button>
      </div>
    </div>
  );
}
