'use client';

import { P, type OrderDto } from '@vantor/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { Notice, PageHeader, Panel } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { purKeys, useOrder } from '@/features/purchasing/api';
import { OrderEditor } from '@/features/purchasing/order-editor';
import { PurStatus } from '@/features/purchasing/ui';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatDateTime, formatQty, formatRupiah } from '@/lib/format';

const day = (iso: string | null) => (iso ? formatDate(`${iso}T00:00:00+07:00`) : '—');
const disc = (l: { disc1: string; disc2: string; disc3: string }) => [l.disc1, l.disc2, l.disc3].filter((d) => Number(d) > 0).map((d) => `${Number(d)}%`).join(' + ') || '—';

/** One PO: drafts are edited in place; afterwards it is read-only with receive / close / print. */
export function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: o, error, isLoading } = useOrder(id);
  const canManage = useCan(P.purchaseOrder.manage);
  const canReceive = useCan(P.goodsReceipt.create);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const act = useAction(({ action, body }: { action: string; body: object }) => api<OrderDto>(`/purchasing/orders/${id}/${action}`, { method: 'POST', body }), [purKeys.all]);

  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !o) return <Alert>{error?.message ?? 'PO tidak ditemukan'}</Alert>;

  const run = async (action: string, body: object, done: string) => {
    setMessage(null);
    try {
      await act.mutateAsync({ action, body: { version: o.version, ...body } });
      setMessage({ tone: 'success', text: done });
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof ApiError ? err.message : 'Gagal' });
    }
  };

  const header = (
    <>
      <PageHeader
        title={`PO ${o.docNo}`}
        description={`${o.supplier.code} — ${o.supplier.name} · ke ${o.warehouse.code} · termin ${o.supplier.paymentTermDays} hari`}
        actions={<PurStatus kind="order" status={o.status} />}
      />
      <p className="px-1 text-sm">
        <Link href="/purchasing/orders" className="hover:underline">
          ← Semua PO
        </Link>
      </p>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </>
  );

  if (o.status === 'DRAFT' && canManage) {
    return (
      <>
        {header}
        <OrderEditor key={o.version} order={o} />
        <Button variant="danger" onClick={() => window.confirm(`Batalkan draf ${o.docNo}?`) && run('cancel', {}, 'PO dibatalkan.')}>
          Batalkan draf
        </Button>
      </>
    );
  }

  const open = o.status === 'APPROVED' || o.status === 'PARTIAL';
  return (
    <>
      {header}
      <div className="flex flex-wrap gap-2">
        {open && canReceive ? (
          <Link href={`/purchasing/receipts/new?orderId=${o.id}`} className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90">
            Terima barang
          </Link>
        ) : null}
        <Link href={`/purchasing/orders/${o.id}/print`} className="inline-flex h-11 items-center rounded-full border border-border bg-surface px-5 text-sm font-medium hover:bg-surface-2">
          Cetak PO
        </Link>
        {open && canManage ? (
          <Button variant="secondary" onClick={() => void run('pickup', { pickup: !o.pickupByFleet }, o.pickupByFleet ? 'PO diantar supplier (tidak dijemput).' : 'PO ditandai dijemput armada — Dispatcher bisa memasukkannya ke trip.')}>
            {o.pickupByFleet ? 'Batal dijemput armada' : 'Dijemput armada'}
          </Button>
        ) : null}
        {open && canManage ? (
          <Button
            variant="ghost"
            onClick={() => {
              const reason = window.prompt('Alasan menutup PO (sisa barang dibatalkan)?');
              if (reason) void run('close', { reason }, 'PO ditutup.');
            }}
          >
            Tutup PO
          </Button>
        ) : null}
      </div>
      {o.status === 'PENDING_APPROVAL' ? <Notice>Menunggu approval. Penyetuju melihatnya di menu Approval.</Notice> : null}
      {o.pickupByFleet && open ? <Notice>Dijemput armada sendiri — masuk daftar muatan balik di Trip pengiriman.</Notice> : null}
      {o.closeReason ? <Notice tone="danger">Ditutup: {o.closeReason}</Notice> : null}

      <Panel title="Barang" subtitle={`Tanggal ${day(o.orderDate)} · perkiraan datang ${day(o.expectedDate)}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2 font-medium">Produk</th>
                <th className="py-2 text-right font-medium">Qty</th>
                <th className="py-2 text-right font-medium">Bonus</th>
                <th className="py-2 text-right font-medium">Harga</th>
                <th className="py-2 text-right font-medium">Diskon</th>
                <th className="py-2 text-right font-medium">Bersih</th>
                <th className="py-2 text-right font-medium">Jumlah</th>
                <th className="py-2 text-right font-medium">Diterima</th>
              </tr>
            </thead>
            <tbody>
              {o.lines.map((l) => (
                <tr key={l.id} className="border-t border-border">
                  <td className="py-2.5">
                    <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
                    {l.prDocNo ? <span className="block font-mono text-xs text-muted">{l.prDocNo}</span> : null}
                  </td>
                  <td className="py-2.5 text-right tabular">
                    {formatQty(l.qty)} {l.uomCode}
                  </td>
                  <td className="py-2.5 text-right tabular">{Number(l.bonusQty) ? `+${formatQty(l.bonusQty)}` : '—'}</td>
                  <td className="py-2.5 text-right tabular">{formatRupiah(l.price)}</td>
                  <td className="py-2.5 text-right text-xs">{disc(l)}</td>
                  <td className="py-2.5 text-right tabular">{formatRupiah(l.netPrice)}</td>
                  <td className="py-2.5 text-right font-medium tabular">{formatRupiah(l.amount)}</td>
                  <td className="py-2.5 text-right tabular">
                    <span className={Number(l.qtyReceived) >= Number(l.qty) ? 'text-success' : ''}>{formatQty(l.qtyReceived)}</span>
                    {Number(l.bonusReceived) ? <span className="block text-xs text-muted">bonus {formatQty(l.bonusReceived)}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
          <p className="flex justify-between">
            <span className="text-muted">Subtotal (DPP)</span>
            <span className="tabular">{formatRupiah(o.subtotal)}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-muted">PPN {Number(o.vatRate)}%{o.isPkp ? ' (masukan)' : ''}</span>
            <span className="tabular">{formatRupiah(o.vatAmount)}</span>
          </p>
          <p className="flex justify-between border-t border-border pt-1 font-semibold">
            <span>Total</span>
            <span className="tabular">{formatRupiah(o.total)}</span>
          </p>
        </div>
      </Panel>

      {o.receipts.length ? (
        <Panel title="Penerimaan">
          <ul className="divide-y divide-border">
            {o.receipts.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2 text-sm">
                <Link href={`/purchasing/receipts/${r.id}`} className="font-mono text-xs font-medium hover:underline">
                  {r.docNo}
                </Link>
                <span className="text-xs text-muted">{formatDateTime(r.receivedAt)}</span>
                <span className="tabular">{formatRupiah(r.value)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}
