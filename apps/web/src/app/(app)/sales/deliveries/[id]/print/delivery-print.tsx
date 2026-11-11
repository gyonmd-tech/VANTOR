'use client';

import { useParams } from 'next/navigation';
import { Alert, Button } from '@/components/ui';
import { useDelivery } from '@/features/sales/api';
import { day } from '@/features/sales/ui';
import { formatQty } from '@/lib/format';

/** Printable delivery note (the browser's "Save as PDF" makes the PDF). */
export function DeliveryPrint() {
  const { id } = useParams<{ id: string }>();
  const { data: d, error, isLoading } = useDelivery(id);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !d) return <Alert>{error?.message ?? 'Surat jalan tidak ditemukan'}</Alert>;
  return (
    <div className="space-y-3">
      <div className="flex gap-2 print:hidden">
        <Button onClick={() => window.print()}>Cetak / simpan PDF</Button>
        <Button variant="ghost" onClick={() => history.back()}>Kembali</Button>
      </div>
      <article className="mx-auto max-w-[210mm] space-y-6 rounded-panel bg-white p-10 text-[13px] text-black print:max-w-none print:rounded-none print:p-0">
        <header className="flex items-start justify-between border-b border-black/20 pb-4">
          <div>
            <p className="text-lg font-semibold">PT Sumber Makmur Distribusi</p>
            <p className="text-black/60">Gudang {d.warehouse.code} — {d.warehouse.name}</p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-light tracking-tight">SURAT JALAN</p>
            <p className="font-mono">{d.docNo}</p>
            <p className="text-black/60">SO {d.order.docNo} · {day(d.deliveryDate)}</p>
          </div>
        </header>
        <section>
          <p className="text-xs text-black/50 uppercase">Kepada</p>
          <p className="font-medium">{d.customer.name}</p>
          <p className="font-mono text-xs">{d.customer.code}</p>
        </section>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-black/30 text-left text-xs">
              <th className="py-2">No</th>
              <th className="py-2">Barang</th>
              <th className="py-2">Batch / ED</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Diterima</th>
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-b border-black/10 align-top">
                <td className="py-2">{l.lineNo}</td>
                <td className="py-2">{l.product.code} — {l.product.name}{l.isBonus ? ' (bonus)' : ''}</td>
                <td className="py-2 text-xs">{l.picks.map((p) => [p.batchNo, p.expiryDate ? `ED ${day(p.expiryDate)}` : ''].filter(Boolean).join(' ')).filter(Boolean).join(', ') || '—'}</td>
                <td className="py-2 text-right">{formatQty(l.qty)} {l.uomCode}</td>
                <td className="py-2 text-right">{d.status === 'DRAFT' || d.status === 'IN_TRANSIT' ? '……' : formatQty(l.qtyAccepted)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <section className="grid grid-cols-3 gap-8 pt-10 text-center text-xs">
          {['Gudang', 'Sopir', 'Penerima'].map((s) => (
            <div key={s}>
              <p className="text-black/60">{s}</p>
              <div className="mt-16 border-t border-black/40 pt-1">{s === 'Penerima' && d.receiverName ? d.receiverName : '(nama & tanda tangan)'}</div>
            </div>
          ))}
        </section>
      </article>
    </div>
  );
}
