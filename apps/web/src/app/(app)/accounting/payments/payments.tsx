'use client';

import { P, PAYMENT_STATUSES, type PaymentSummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, Modal, Notice, PageHeader, Pager } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { usePayment, usePayments } from '@/features/accounting/api';
import { Amount, DocStatus, day } from '@/features/accounting/ui';
import { PaymentForm } from '@/features/accounting/payment-form';
import { SupplierSelect } from '@/features/purchasing/ui';
import { formatRupiah } from '@/lib/format';

/** Supplier payments (spec m4 C6). */
export function Payments() {
  const [status, setStatus] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canPay = useCan(P.payment.manage);
  const { data, isLoading, error } = usePayments({ status: status || undefined, supplierId: supplierId || undefined, page });
  return (
    <>
      <PageHeader title="Pembayaran supplier" description="Satu pembayaran bisa melunasi beberapa tagihan sekaligus, termasuk sebagian. Disetujui Manajer Keuangan, lalu utang & bank berkurang." actions={canPay ? <Button onClick={() => setCreating(true)}>+ Pembayaran</Button> : null} />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[{ value: '', label: 'Semua' }, ...Object.entries(PAYMENT_STATUSES).map(([value, label]) => ({ value, label }))]} />
        <SupplierSelect variant="filter" allowAll value={supplierId} onChange={(v) => { setSupplierId(v); setPage(1); }} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<PaymentSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada pembayaran."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => setOpenId(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'd', header: 'Tanggal', render: (r) => <span className="whitespace-nowrap">{day(r.paymentDate)}</span> },
          { key: 's', header: 'Supplier', render: (r) => <span><span className="font-mono text-xs text-muted">{r.supplier.code}</span> {r.supplier.name}</span> },
          { key: 'c', header: 'Rekening', render: (r) => r.cashAccount.name },
          { key: 'n', header: 'Tagihan', className: 'text-right tabular', render: (r) => r.allocationCount },
          { key: 'a', header: 'Dibayar', className: 'text-right', render: (r) => <Amount value={r.amount} strong /> },
          { key: 'st', header: 'Status', render: (r) => <DocStatus status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={creating} onClose={() => setCreating(false)} title="Pembayaran supplier" wide>
        {creating ? (
          <PaymentForm
            onDone={(p) => {
              setCreating(false);
              setMessage(p.status === 'POSTED' ? `${p.docNo} diposting.` : `${p.docNo} (${formatRupiah(p.amount)}) menunggu approval Manajer Keuangan.`);
            }}
          />
        ) : null}
      </Modal>
      <Modal open={!!openId} onClose={() => setOpenId(null)} title="Detail pembayaran" wide>
        {openId ? <PaymentDetail id={openId} /> : null}
      </Modal>
    </>
  );
}

function PaymentDetail({ id }: { id: string }) {
  const { data: p, isLoading, error } = usePayment(id);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !p) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium">{p.docNo}</span>
        <DocStatus status={p.status} />
        <span className="text-muted">
          {p.supplier.code} — {p.supplier.name} · {day(p.paymentDate)} · {p.cashAccount.name}
          {p.reference ? ` · ref ${p.reference}` : ''}
        </span>
      </div>
      <ul className="divide-y divide-border rounded-card border border-border">
        {p.allocations.map((a) => (
          <li key={a.apItem.id} className="flex items-center gap-2 px-3 py-2">
            <span className="flex-1">
              {a.apItem.kind === 'DEBIT_NOTE' ? 'Nota debit' : a.apItem.supplierInvoiceNo} <span className="font-mono text-xs text-muted">{a.apItem.docNo}</span>
              <span className="block text-xs text-muted">sisa sekarang {formatRupiah(a.apItem.outstanding)}</span>
            </span>
            <Amount value={a.amount} />
          </li>
        ))}
      </ul>
      <div className="ml-auto w-full max-w-xs space-y-1">
        <p className="flex justify-between"><span className="text-muted">Dialokasikan</span><Amount value={p.allocated} /></p>
        <p className="flex justify-between"><span className="text-muted">Biaya transfer</span><Amount value={p.bankFee} /></p>
        <p className="flex justify-between"><span className="text-muted">Potongan</span><Amount value={p.discount} /></p>
        <p className="flex justify-between border-t border-border pt-1 font-semibold"><span>Keluar dari rekening</span><Amount value={p.amount} strong /></p>
      </div>
      {p.journalId ? <Link href={`/accounting/journals?id=${p.journalId}`} className="text-[13px] text-primary hover:underline">Lihat jurnal ›</Link> : null}
    </div>
  );
}
