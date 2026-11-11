'use client';

import { useParams } from 'next/navigation';
import { Alert, Button } from '@/components/ui';
import { useInvoice } from '@/features/sales/api';
import { day } from '@/features/sales/ui';
import { formatQty, formatRupiah } from '@/lib/format';

/** Printable sales invoice (browser "Save as PDF"). */
export function InvoicePrint() {
  const { id } = useParams<{ id: string }>();
  const { data: r, error, isLoading } = useInvoice(id);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !r) return <Alert>{error?.message ?? 'Faktur tidak ditemukan'}</Alert>;
  return (
    <div className="space-y-3">
      <div className="flex gap-2 print:hidden">
        <Button onClick={() => window.print()}>Cetak / simpan PDF</Button>
        <Button variant="ghost" onClick={() => history.back()}>Kembali</Button>
      </div>
      <article className="mx-auto max-w-[210mm] space-y-6 rounded-panel bg-white p-10 text-[13px] text-black print:max-w-none print:rounded-none print:p-0">
        <header className="flex items-start justify-between border-b border-black/20 pb-4">
          <p className="text-lg font-semibold">PT Sumber Makmur Distribusi</p>
          <div className="text-right">
            <p className="text-2xl font-light tracking-tight">FAKTUR</p>
            <p className="font-mono">{r.docNo}</p>
            <p className="text-black/60">{day(r.invoiceDate)} · jatuh tempo {day(r.dueDate)}</p>
          </div>
        </header>
        <section>
          <p className="text-xs text-black/50 uppercase">Kepada</p>
          <p className="font-medium">{r.customer.name}</p>
          <p className="text-xs">{r.customer.address ?? ''}</p>
          <p className="font-mono text-xs">{r.customer.code}</p>
        </section>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-black/30 text-left text-xs">
              <th className="py-2">No</th>
              <th className="py-2">Barang</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Harga</th>
              <th className="py-2 text-right">Jumlah</th>
            </tr>
          </thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.id} className="border-b border-black/10">
                <td className="py-2">{l.lineNo}</td>
                <td className="py-2">{l.product.code} — {l.product.name}{l.isBonus ? ' (bonus)' : ''}</td>
                <td className="py-2 text-right">{formatQty(l.qty)} {l.uomCode}</td>
                <td className="py-2 text-right">{formatRupiah(String(Number(l.netPrice)))}</td>
                <td className="py-2 text-right">{formatRupiah(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto w-64 space-y-1">
          <p className="flex justify-between"><span>Subtotal</span><span>{formatRupiah(r.subtotal)}</span></p>
          <p className="flex justify-between"><span>PPN {Number(r.vatRate)}%</span><span>{formatRupiah(r.vatAmount)}</span></p>
          <p className="flex justify-between border-t border-black/30 pt-1 font-semibold"><span>Total</span><span>{formatRupiah(r.total)}</span></p>
        </div>
        <p className="text-xs text-black/60">Pembayaran: transfer ke rekening perusahaan, tunai, atau giro. Sebutkan nomor faktur saat membayar.</p>
      </article>
    </div>
  );
}
