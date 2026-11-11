'use client';

import { P, RETURN_REASONS, type SalesReturnDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, Modal, Notice, PageHeader, Pager, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { salesKeys, useInvoice, useInvoices, useReturns } from '@/features/sales/api';
import { CustomerSelect, SalesStatus, day, statusOptions } from '@/features/sales/ui';
import { api, ApiError } from '@/lib/api';
import { formatQty, formatRupiah } from '@/lib/format';

/** Sales returns (Q4 B): from an invoice → sales manager → warehouse checks the goods. */
export function Returns() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState<SalesReturnDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canCreate = useCan(P.salesReturn.manage);
  const canReceive = useCan(P.delivery.manage);
  const { data, isLoading, error } = useReturns({ status: status || undefined, page });
  return (
    <>
      <PageHeader title="Retur penjualan" description="Diajukan dari faktur, disetujui Manajer Penjualan, lalu gudang memeriksa barangnya: baik ke rak, rusak ke karantina. Nota kredit mengurangi piutang — bila faktur sudah lunas jadi saldo kredit pelanggan." actions={canCreate ? <Button onClick={() => setCreating(true)}>+ Retur</Button> : null} />
      <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('return')} />
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<SalesReturnDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada retur."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
          { key: 'c', header: 'Pelanggan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.customer.code}</span> {r.customer.name}<span className="block text-xs text-muted">faktur {r.invoice.docNo} · {(RETURN_REASONS as Record<string, string>)[r.reason] ?? r.reason}</span></span> },
          { key: 'b', header: 'Barang', render: (r) => r.lines.map((l) => `${l.product.code} ${formatQty(l.qty)} ${l.uomCode}`).join(', ') },
          { key: 't', header: 'Nilai', className: 'text-right tabular', render: (r) => formatRupiah(r.total) },
          { key: 's', header: 'Status', render: (r) => <SalesStatus kind="return" status={r.status} /> },
          ...(canReceive ? [{ key: 'x', header: '', render: (r: SalesReturnDto) => (r.status === 'APPROVED' ? <Button size="sm" onClick={() => setReceiving(r)}>Terima barang</Button> : null) }] : []),
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating} onClose={() => setCreating(false)} title="Retur penjualan" wide>
        {creating ? <ReturnForm onDone={(r) => { setCreating(false); setMessage(r.status === 'APPROVED' ? `${r.docNo} disetujui — tunggu barang datang.` : `${r.docNo} menunggu approval Manajer Penjualan.`); }} /> : null}
      </Modal>
      <Modal open={!!receiving} onClose={() => setReceiving(null)} title="Periksa barang retur" wide>
        {receiving ? <ReceiveForm r={receiving} onDone={(r) => { setReceiving(null); setMessage(`${r.docNo} diterima — nota kredit ${formatRupiah(r.total)}.`); }} /> : null}
      </Modal>
    </>
  );
}

function ReturnForm({ onDone }: { onDone: (r: SalesReturnDto) => void }) {
  const uid = useId();
  const [customerId, setCustomerId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [reason, setReason] = useState('RUSAK');
  const [notes, setNotes] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const invoices = useInvoices({ customerId, pageSize: 50, page: 1 }, !!customerId);
  const inv = useInvoice(invoiceId || null);
  const save = useAction((body: object) => api<SalesReturnDto>('/sales/returns', { method: 'POST', body }), [salesKeys.all]);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Pelanggan" htmlFor={`${uid}-c`}><CustomerSelect id={`${uid}-c`} value={customerId} onChange={(v) => { setCustomerId(v); setInvoiceId(''); }} /></Field>
        <Field label="Faktur" htmlFor={`${uid}-i`}><Dropdown id={`${uid}-i`} value={invoiceId} onChange={(v) => { setInvoiceId(v); setQty({}); }} placeholder="Pilih faktur" options={(invoices.data?.data ?? []).map((i) => ({ value: i.id, label: i.docNo, description: `${day(i.invoiceDate)} · ${formatRupiah(i.total)}` }))} /></Field>
        <Field label="Alasan" htmlFor={`${uid}-r`}><Dropdown id={`${uid}-r`} value={reason} onChange={setReason} options={Object.entries(RETURN_REASONS).map(([value, label]) => ({ value, label }))} /></Field>
      </div>
      {inv.data ? (
        <ul className="divide-y divide-border rounded-card border border-border text-sm">
          {inv.data.lines.map((l) => {
            const left = Number(l.qty) - Number(l.qtyReturned);
            return (
              <li key={l.id} className="flex items-center gap-2 px-3 py-2">
                <span className="flex-1"><span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}<span className="block text-xs text-muted">bisa diretur {formatQty(String(left))} {l.uomCode}</span></span>
                <Input aria-label={`Retur ${l.product.code}`} inputMode="decimal" className="h-10 w-24 text-right tabular" value={qty[l.id] ?? ''} disabled={left <= 0} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
              </li>
            );
          })}
        </ul>
      ) : null}
      <Field label="Catatan" htmlFor={`${uid}-n`}><Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <Button
        disabled={save.isPending || !invoiceId || !Object.values(qty).some((v) => Number(v) > 0)}
        onClick={async () => {
          setErr(null);
          try {
            onDone(await save.mutateAsync({ invoiceId, reason, notes, lines: Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([invoiceLineId, v]) => ({ invoiceLineId, qty: v })) }));
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal');
          }
        }}
      >
        Ajukan retur
      </Button>
    </div>
  );
}

function ReceiveForm({ r, onDone }: { r: SalesReturnDto; onDone: (r: SalesReturnDto) => void }) {
  const [vals, setVals] = useState<Record<string, { good: string; bad: string }>>(Object.fromEntries(r.lines.map((l) => [l.id, { good: String(Number(l.qty)), bad: '0' }])));
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<SalesReturnDto>(`/sales/returns/${r.id}/receive`, { method: 'POST', body }), [salesKeys.all, ['inventory']]);
  return (
    <div className="space-y-3 text-sm">
      {err ? <Alert>{err}</Alert> : null}
      <p className="text-muted">Baik masuk rak staging; rusak masuk rak karantina (bisa diretur ke pabrik atau disesuaikan).</p>
      <ul className="divide-y divide-border rounded-card border border-border">
        {r.lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="flex-1"><span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name} — {formatQty(l.qty)} {l.uomCode}</span>
            <Input aria-label={`Baik ${l.product.code}`} inputMode="decimal" className="h-10 w-20 text-right tabular" value={vals[l.id]!.good} onChange={(e) => setVals({ ...vals, [l.id]: { ...vals[l.id]!, good: e.target.value } })} />
            <Input aria-label={`Rusak ${l.product.code}`} inputMode="decimal" className="h-10 w-20 text-right tabular" value={vals[l.id]!.bad} onChange={(e) => setVals({ ...vals, [l.id]: { ...vals[l.id]!, bad: e.target.value } })} />
          </li>
        ))}
      </ul>
      <Button
        disabled={save.isPending}
        onClick={async () => {
          setErr(null);
          try {
            onDone(await save.mutateAsync({ lines: Object.entries(vals).map(([lineId, v]) => ({ lineId, qtyGood: v.good, qtyDamaged: v.bad })) }));
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal');
          }
        }}
      >
        Terima & posting
      </Button>
    </div>
  );
}
