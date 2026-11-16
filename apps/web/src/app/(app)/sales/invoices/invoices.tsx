'use client';

import type { SalesInvoiceSummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, Badge } from '@/components/ui';
import { DataTable, Modal, PageHeader, Pager } from '@/components/kit';
import { useInvoice, useInvoices } from '@/features/sales/api';
import { CustomerSelect, SalesStatus, day } from '@/features/sales/ui';
import { formatQty, formatRupiah } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

/** Sales invoices — made automatically from accepted delivery quantities (SAL-R05). */
export function Invoices() {
  const params = useSearchParams();
  const pathname = usePathname();
  const [customerId, setCustomerId] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(params.get('id'));
  const { data, isLoading, error } = useInvoices({ customerId: customerId || undefined, page });
  const close = () => {
    setOpenId(null);
    if (params.get('id')) window.history.replaceState(null, '', pathname);
  };
  return (
    <>
      <PageHeader title="Faktur penjualan" description="Dibuat otomatis saat surat jalan dikonfirmasi, dari qty yang diterima pelanggan. Jatuh tempo = tanggal faktur + termin pelanggan." />
      <ListStrip page="invoices" />
      <CustomerSelect variant="filter" allowAll value={customerId} onChange={(v) => { setCustomerId(v); setPage(1); }} />
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<SalesInvoiceSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada faktur."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => setOpenId(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'd', header: 'Tanggal', render: (r) => day(r.invoiceDate) },
          { key: 'c', header: 'Pelanggan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.customer.code}</span> {r.customer.name}<span className="block text-xs text-muted">{r.salesman?.name ?? '—'}</span></span> },
          { key: 'due', header: 'Jatuh tempo', render: (r) => day(r.dueDate) },
          { key: 't', header: 'Total', className: 'text-right tabular', render: (r) => formatRupiah(r.total) },
          { key: 'o', header: 'Sisa', className: 'text-right tabular', render: (r) => formatRupiah(r.outstanding) },
          { key: 's', header: 'Status', render: (r) => <SalesStatus kind="ar" status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={!!openId} onClose={close} title="Faktur" wide>
        {openId ? <InvoiceDetail id={openId} /> : null}
      </Modal>
    </>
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
        <SalesStatus kind="ar" status={r.status} />
        <span className="text-muted">{r.customer.code} — {r.customer.name} · SO {r.order.docNo} · SJ {r.delivery.docNo}</span>
        <Link href={`/sales/invoices/${r.id}/print`} className="ml-auto text-[13px] text-primary hover:underline">Cetak faktur ›</Link>
      </div>
      <p className="text-muted">Tanggal {day(r.invoiceDate)} · jatuh tempo <strong className="text-foreground">{day(r.dueDate)}</strong></p>
      <ul className="divide-y divide-border rounded-card border border-border">
        {r.lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="flex-1"><span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name} {l.isBonus ? <Badge tone="success">Bonus</Badge> : null}{Number(l.qtyReturned) ? <span className="block text-xs text-muted">diretur {formatQty(l.qtyReturned)}</span> : null}</span>
            <span className="tabular">{formatQty(l.qty)} {l.uomCode} × {formatRupiah(String(Number(l.netPrice)))}</span>
            <span className="w-32 text-right font-medium tabular">{formatRupiah(l.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="ml-auto w-full max-w-xs space-y-1">
        <p className="flex justify-between"><span className="text-muted">Subtotal</span><span className="tabular">{formatRupiah(r.subtotal)}</span></p>
        <p className="flex justify-between"><span className="text-muted">PPN {Number(r.vatRate)}%</span><span className="tabular">{formatRupiah(r.vatAmount)}</span></p>
        <p className="flex justify-between border-t border-border pt-1 font-semibold"><span>Total</span><span className="tabular">{formatRupiah(r.total)}</span></p>
        <p className="flex justify-between"><span className="text-muted">Sudah dibayar</span><span className="tabular">{formatRupiah(r.paid)}</span></p>
      </div>
    </div>
  );
}
