'use client';

import { useParams } from 'next/navigation';
import { Alert, Button } from '@/components/ui';
import { useOrder } from '@/features/purchasing/api';
import { formatDate, formatQty, formatRupiah } from '@/lib/format';

const day = (iso: string | null) => (iso ? formatDate(`${iso}T00:00:00+07:00`) : '—');

/** Printable PO (spec m3 C5): the browser's "Save as PDF" makes the PDF. The app shell hides on print. */
export function OrderPrint() {
  const { id } = useParams<{ id: string }>();
  const { data: o, error, isLoading } = useOrder(id);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !o) return <Alert>{error?.message ?? 'PO tidak ditemukan'}</Alert>;
  return (
    <div className="space-y-3">
      <div className="flex gap-2 print:hidden">
        <Button onClick={() => window.print()}>Cetak / simpan PDF</Button>
        <Button variant="ghost" onClick={() => history.back()}>
          Kembali
        </Button>
      </div>
      <article className="mx-auto max-w-[210mm] space-y-6 rounded-panel bg-white p-10 text-[13px] text-black print:max-w-none print:rounded-none print:p-0">
        <header className="flex items-start justify-between border-b border-black/20 pb-4">
          <div>
            <p className="text-lg font-semibold">PT Sumber Makmur Distribusi</p>
            <p className="text-black/60">Gudang {o.warehouse.code} — {o.warehouse.name}</p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-light tracking-tight">PURCHASE ORDER</p>
            <p className="font-mono">{o.docNo}</p>
            <p className="text-black/60">{o.status === 'DRAFT' || o.status === 'PENDING_APPROVAL' ? 'DRAF — belum disetujui' : ''}</p>
          </div>
        </header>
        <section className="grid grid-cols-2 gap-6">
          <div>
            <p className="text-xs text-black/50 uppercase">Kepada</p>
            <p className="font-medium">{o.supplier.name}</p>
            <p className="font-mono text-xs">{o.supplier.code}</p>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            <span className="text-black/50">Tanggal PO</span>
            <span>{day(o.orderDate)}</span>
            <span className="text-black/50">Perkiraan datang</span>
            <span>{day(o.expectedDate)}</span>
            <span className="text-black/50">Termin bayar</span>
            <span>{o.supplier.paymentTermDays} hari</span>
          </div>
        </section>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-black/30 text-left text-xs">
              <th className="py-2">No</th>
              <th className="py-2">Barang</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Bonus</th>
              <th className="py-2 text-right">Harga</th>
              <th className="py-2 text-right">Diskon</th>
              <th className="py-2 text-right">Jumlah</th>
            </tr>
          </thead>
          <tbody>
            {o.lines.map((l) => (
              <tr key={l.id} className="border-b border-black/10">
                <td className="py-1.5">{l.lineNo}</td>
                <td className="py-1.5">
                  {l.product.name} <span className="font-mono text-xs text-black/50">{l.product.code}</span>
                </td>
                <td className="py-1.5 text-right tabular">
                  {formatQty(l.qty)} {l.uomCode}
                </td>
                <td className="py-1.5 text-right tabular">{Number(l.bonusQty) ? formatQty(l.bonusQty) : ''}</td>
                <td className="py-1.5 text-right tabular">{formatRupiah(l.price)}</td>
                <td className="py-1.5 text-right">{[l.disc1, l.disc2, l.disc3].filter((d) => Number(d) > 0).map((d) => `${Number(d)}%`).join(' + ')}</td>
                <td className="py-1.5 text-right tabular">{formatRupiah(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <section className="ml-auto w-72 space-y-1">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span className="tabular">{formatRupiah(o.subtotal)}</span>
          </p>
          <p className="flex justify-between">
            <span>PPN {Number(o.vatRate)}%</span>
            <span className="tabular">{formatRupiah(o.vatAmount)}</span>
          </p>
          <p className="flex justify-between border-t border-black/30 pt-1 text-base font-semibold">
            <span>Total</span>
            <span className="tabular">{formatRupiah(o.total)}</span>
          </p>
        </section>
        {o.notes ? <p className="text-black/70">Catatan: {o.notes}</p> : null}
        <footer className="grid grid-cols-2 gap-10 pt-10 text-center">
          <div>
            <p>Dibuat oleh</p>
            <p className="mt-16 border-t border-black/30 pt-1">{o.createdBy}</p>
          </div>
          <div>
            <p>Disetujui</p>
            <p className="mt-16 border-t border-black/30 pt-1">&nbsp;</p>
          </div>
        </footer>
      </article>
    </div>
  );
}
