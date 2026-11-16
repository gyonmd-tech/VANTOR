'use client';

import { P, PRICE_TOLERANCE_PCT, type InvoiceDto, type InvoiceSummaryDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { Checkbox, DataTable, EmptyState, Modal, Notice, PageHeader, Pager, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { purKeys, useInvoice, useInvoices, useOpenReceiptLines } from '@/features/purchasing/api';
import { PurStatus, SupplierSelect, statusOptions } from '@/features/purchasing/ui';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatQty, formatRupiah } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

const day = (iso: string) => formatDate(`${iso}T00:00:00+07:00`);

/** Supplier invoices with 3-way match (spec m3 C9, ADR-016). */
export function Invoices() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.supplierInvoice.manage);
  const { data, isLoading, error } = useInvoices({ status: status || undefined, page });
  const today = todayJakarta();
  return (
    <>
      <PageHeader
        title="Tagihan supplier"
        description={`Tagihan dicocokkan per baris dengan PO & penerimaan. Harga beda > ${PRICE_TOLERANCE_PCT}% atau qty melebihi yang diterima → perlu approval Manajer Keuangan. Pembayaran ada di modul Accounting (M4).`}
        actions={canManage ? <Button onClick={() => setCreating(true)}>+ Tagihan</Button> : null}
      />
      <ListStrip page="supplier-invoices" />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('invoice')} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<InvoiceSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada tagihan."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => setOpenId(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'sup', header: 'Supplier / no. tagihan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.supplier.code}</span> {r.supplierInvoiceNo}</span> },
          { key: 'date', header: 'Tanggal', render: (r) => <span className="whitespace-nowrap">{day(r.invoiceDate)}</span> },
          {
            key: 'due',
            header: 'Jatuh tempo',
            render: (r) => <span className={`whitespace-nowrap ${r.status === 'READY' && r.dueDate < today ? 'font-semibold text-danger' : ''}`}>{day(r.dueDate)}</span>,
          },
          { key: 'total', header: 'Total', className: 'tabular text-right', render: (r) => formatRupiah(r.total) },
          { key: 'match', header: 'Cocok', render: (r) => (r.mismatchCount ? <Badge tone="warning">{r.mismatchCount} baris beda</Badge> : <Badge tone="success">Cocok</Badge>) },
          { key: 'status', header: 'Status', render: (r) => <PurStatus kind="invoice" status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating} onClose={() => setCreating(false)} title="Catat tagihan supplier" wide>
        {creating ? (
          <InvoiceForm
            onDone={(msg) => {
              setCreating(false);
              setMessage(msg);
            }}
          />
        ) : null}
      </Modal>
      <Modal open={!!openId} onClose={() => setOpenId(null)} title="Detail tagihan" wide>
        {openId ? <InvoiceDetail id={openId} /> : null}
      </Modal>
    </>
  );
}

type Pick = { qty: string; price: string };

function InvoiceForm({ onDone }: { onDone: (msg: string) => void }) {
  const uid = useId();
  const [supplierId, setSupplierId] = useState('');
  const [no, setNo] = useState('');
  const [taxNo, setTaxNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayJakarta());
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [picked, setPicked] = useState<Record<string, Pick>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const open = useOpenReceiptLines(supplierId, 'invoice');
  const save = useAction((body: object) => api<InvoiceDto>('/purchasing/invoices', { method: 'POST', body }), [purKeys.all]);

  const total = Object.values(picked).reduce((s, p) => s + Number(p.qty || 0) * Number(p.price || 0), 0);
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
              setPicked({});
            }}
          />
        </Field>
        <Field label="No. tagihan supplier" htmlFor={`${uid}-no`}>
          <Input id={`${uid}-no`} value={no} onChange={(e) => setNo(e.target.value)} />
        </Field>
        <Field label="No. faktur pajak (opsional)" htmlFor={`${uid}-tax`}>
          <Input id={`${uid}-tax`} placeholder="010.000-26.00000001" value={taxNo} onChange={(e) => setTaxNo(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tanggal tagihan" htmlFor={`${uid}-d`}>
            <DateInput id={`${uid}-d`} value={invoiceDate} onChange={setInvoiceDate} />
          </Field>
          <Field label="Jatuh tempo" htmlFor={`${uid}-due`} hint="Kosong = sesuai termin supplier">
            <DateInput id={`${uid}-due`} value={dueDate} onChange={setDueDate} clearable placeholder="Otomatis" />
          </Field>
        </div>
      </div>
      {!supplierId ? null : open.isLoading ? (
        <p className="text-sm text-muted">Memuat penerimaan…</p>
      ) : (open.data ?? []).length === 0 ? (
        <EmptyState title="Tidak ada penerimaan yang belum ditagih" description="Barang dari supplier ini sudah ditagih semua, atau belum ada penerimaan." />
      ) : (
        <ul className="divide-y divide-border rounded-card border border-border" aria-label="Baris penerimaan yang bisa ditagih">
          {(open.data ?? []).map((l) => {
            const p = picked[l.id];
            const diff = p ? ((Number(p.price) - Number(l.netPrice)) / Number(l.netPrice)) * 100 : 0;
            const over = p ? Number(p.qty) > Number(l.invoiceable) : false;
            const bad = p && (Math.abs(diff) > PRICE_TOLERANCE_PCT || over);
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
                <Checkbox
                  checked={!!p}
                  onChange={(e) =>
                    setPicked((s) => {
                      const next = { ...s };
                      if (e.target.checked) next[l.id] = { qty: String(Number(l.invoiceable)), price: String(Number(l.netPrice)) };
                      else delete next[l.id];
                      return next;
                    })
                  }
                  label={
                    <span>
                      <span className="font-mono text-xs text-muted">{l.receiptDocNo}</span> {l.product.name}
                      <span className="block text-xs text-muted">
                        bisa ditagih {formatQty(l.invoiceable)} {l.uomCode} · harga PO {formatRupiah(l.netPrice)}
                      </span>
                    </span>
                  }
                />
                {p ? (
                  <span className="ml-auto flex items-center gap-2">
                    <Input aria-label={`Qty tagihan ${l.product.code}`} inputMode="decimal" className="h-10 w-20 text-right tabular" value={p.qty} onChange={(e) => setPicked({ ...picked, [l.id]: { ...p, qty: e.target.value } })} />
                    <Input aria-label={`Harga tagihan ${l.product.code}`} inputMode="decimal" className="h-10 w-28 text-right tabular" value={p.price} onChange={(e) => setPicked({ ...picked, [l.id]: { ...p, price: e.target.value } })} />
                    {bad ? <Badge tone="warning">{over ? 'Qty lebih' : `${diff > 0 ? '+' : ''}${diff.toFixed(1)}%`}</Badge> : <Badge tone="success">Cocok</Badge>}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <Field label="Catatan" htmlFor={`${uid}-n`}>
        <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm">
          Subtotal <strong className="tabular">{formatRupiah(total.toFixed(2))}</strong> <span className="text-xs text-muted">+ PPN masukan dihitung saat disimpan</span>
        </span>
        <Button
          disabled={save.isPending || !Object.keys(picked).length || !no}
          onClick={async () => {
            setFormError(null);
            try {
              const r = await save.mutateAsync({
                supplierId,
                supplierInvoiceNo: no,
                taxInvoiceNo: taxNo,
                invoiceDate,
                dueDate,
                notes,
                lines: Object.entries(picked).map(([receiptLineId, p]) => ({ receiptLineId, qty: p.qty, netPrice: p.price })),
              });
              onDone(r.status === 'READY' ? `${r.docNo} cocok — siap bayar, jatuh tempo ${day(r.dueDate)}.` : `${r.docNo} punya ${r.mismatchCount} baris beda — menunggu approval Manajer Keuangan.`);
            } catch (err) {
              setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan');
            }
          }}
        >
          Simpan tagihan
        </Button>
      </div>
    </div>
  );
}

function InvoiceDetail({ id }: { id: string }) {
  const { data: r, isLoading, error } = useInvoice(id);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !r) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium">{r.docNo}</span>
        <PurStatus kind="invoice" status={r.status} />
        <span className="text-muted">
          {r.supplier.code} · {r.supplierInvoiceNo}
          {r.taxInvoiceNo ? ` · FP ${r.taxInvoiceNo}` : ''}
        </span>
      </div>
      <p className="text-muted">
        Tanggal {day(r.invoiceDate)} · jatuh tempo <strong className="text-foreground">{day(r.dueDate)}</strong>
      </p>
      <ul className="divide-y divide-border rounded-card border border-border">
        {r.lines.map((l) => (
          <li key={l.lineNo} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-mono text-xs text-muted">{l.receiptDocNo}</span> {l.product.name}
              <span className="block text-xs text-muted">
                PO {l.orderDocNo} · harga PO {formatRupiah(l.poNetPrice)}
              </span>
            </span>
            <span className="tabular">
              {formatQty(l.qty)} {l.uomCode} × {formatRupiah(l.netPrice)}
            </span>
            <span className="w-32 text-right font-medium tabular">{formatRupiah(l.amount)}</span>
            {l.mismatch ? <Badge tone="warning">{l.mismatch}</Badge> : <Badge tone="success">Cocok</Badge>}
          </li>
        ))}
      </ul>
      <div className="ml-auto w-full max-w-xs space-y-1">
        <p className="flex justify-between">
          <span className="text-muted">Subtotal (DPP)</span>
          <span className="tabular">{formatRupiah(r.subtotal)}</span>
        </p>
        <p className="flex justify-between">
          <span className="text-muted">PPN masukan {Number(r.vatRate)}%</span>
          <span className="tabular">{formatRupiah(r.vatAmount)}</span>
        </p>
        <p className="flex justify-between border-t border-border pt-1 font-semibold">
          <span>Total</span>
          <span className="tabular">{formatRupiah(r.total)}</span>
        </p>
      </div>
    </div>
  );
}
