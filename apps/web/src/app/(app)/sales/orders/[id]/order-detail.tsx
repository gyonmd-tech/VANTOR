'use client';

import { P, SO_APPROVAL_REASONS, type DeliveryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { DataTable, Modal, Notice, Panel } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { salesKeys, useDeliveries, useOrder } from '@/features/sales/api';
import { SalesStatus, day } from '@/features/sales/ui';
import { api, ApiError } from '@/lib/api';
import { formatQty, formatRupiah } from '@/lib/format';

/** SO detail: lines with promo/bonus, reservation, deliveries; submit / close / cancel / new delivery. */
export function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: o, isLoading, error } = useOrder(id);
  const dos = useDeliveries({ orderId: id, page: 1 });
  const canManage = useCan(P.salesOrder.manage);
  const canShip = useCan(P.delivery.manage);
  const [closing, setClosing] = useState(false);
  const [shipping, setShipping] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const act = useAction((x: { path: string; body: object }) => api(`/sales/orders/${id}/${x.path}`, { method: 'POST', body: x.body }), [salesKeys.all, ['inventory']]);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !o) return <Alert>{error?.message ?? 'SO tidak ditemukan'}</Alert>;
  const run = async (path: string, body: object, msg: string) => {
    setErr(null);
    try {
      await act.mutateAsync({ path, body });
      setMessage(msg);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Gagal');
    }
  };
  const open = o.status === 'CONFIRMED' || o.status === 'PARTIAL';
  return (
    <>
      <header className="flex flex-wrap items-end gap-3 px-1">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted">
            <Link href="/sales/orders" className="hover:underline">Sales order</Link> ›
          </p>
          <h1 className="flex flex-wrap items-center gap-2 text-[28px] font-normal tracking-tight">
            <span className="font-mono">{o.docNo}</span> <SalesStatus kind="order" status={o.status} />
          </h1>
          <p className="text-[13px] text-muted">
            {o.customer.code} — {o.customer.name} · {o.warehouse.code} · {o.priceList.code} · salesman {o.salesman?.name ?? '—'} · {day(o.orderDate)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && o.status === 'DRAFT' ? <Button onClick={() => run('submit', { version: o.version }, 'SO diajukan.')}>Ajukan</Button> : null}
          {canShip && open ? <Button onClick={() => setShipping(true)}>+ Surat jalan</Button> : null}
          {canManage && open ? <Button variant="secondary" onClick={() => setClosing(true)}>Tutup sisa</Button> : null}
          {canManage && (o.status === 'DRAFT' || o.status === 'PENDING_APPROVAL') ? <Button variant="ghost" onClick={() => run('cancel', { version: o.version }, 'SO dibatalkan.')}>Batalkan</Button> : null}
        </div>
      </header>
      {message ? <Notice>{message}</Notice> : null}
      {err ? <Alert>{err}</Alert> : null}
      {o.approvalReasons.length && o.status === 'PENDING_APPROVAL' ? (
        <ul className="space-y-1">
          {o.approvalReasons.map((r) => (
            <li key={r.code} className="rounded-card bg-warning-soft px-3 py-2 text-sm text-warning">
              Menunggu Manajer Penjualan — <strong>{SO_APPROVAL_REASONS[r.code]}</strong>: {r.detail}
            </li>
          ))}
        </ul>
      ) : null}
      {o.notes ? <p className="px-1 text-sm text-muted">Catatan: {o.notes}</p> : null}

      <Panel title="Barang">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">Barang</th>
                <th className="py-2 pr-3 text-right font-medium">Qty</th>
                <th className="py-2 pr-3 text-right font-medium">Harga daftar</th>
                <th className="py-2 pr-3 text-right font-medium">Promo / diskon</th>
                <th className="py-2 pr-3 text-right font-medium">Jumlah</th>
                <th className="py-2 pr-3 text-right font-medium">Dipesan</th>
                <th className="py-2 text-right font-medium">Terkirim / diterima</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {o.lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3">
                    <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name} {l.isBonus ? <Badge tone="success">Bonus</Badge> : null}
                    {l.promotion && !l.isBonus ? <span className="block text-xs text-muted">{l.promotion.name}</span> : null}
                  </td>
                  <td className="py-2 pr-3 text-right tabular">{formatQty(l.qty)} {l.uomCode}</td>
                  <td className="py-2 pr-3 text-right tabular">{formatRupiah(l.listPrice)}</td>
                  <td className="py-2 pr-3 text-right tabular">{l.isBonus ? 'gratis' : [Number(l.promoPct) ? `promo ${Number(l.promoPct)}%` : '', Number(l.discPct) ? `${Number(l.discPct)}%` : ''].filter(Boolean).join(' + ') || '—'}</td>
                  <td className="py-2 pr-3 text-right tabular">{formatRupiah(l.amount)}</td>
                  <td className="py-2 pr-3 text-right tabular">{Number(l.reservedBase) ? `${formatQty(l.reservedBase)} ${l.product.baseUom}` : '—'}</td>
                  <td className="py-2 text-right tabular">{formatQty(l.qtyShipped)} / {formatQty(l.qtyAccepted)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
          <p className="flex justify-between"><span className="text-muted">Subtotal</span><span className="tabular">{formatRupiah(o.subtotal)}</span></p>
          <p className="flex justify-between"><span className="text-muted">PPN {Number(o.vatRate)}%</span><span className="tabular">{formatRupiah(o.vatAmount)}</span></p>
          <p className="flex justify-between border-t border-border pt-1 font-semibold"><span>Total</span><span className="tabular">{formatRupiah(o.total)}</span></p>
        </div>
      </Panel>

      <Panel title="Surat jalan">
        <DataTable
          rows={dos.data?.data}
          loading={dos.isLoading}
          rowKey={(r) => r.id}
          empty="Belum ada surat jalan."
          columns={[
            { key: 'no', header: 'Nomor', render: (r) => <Link href={`/sales/deliveries?id=${r.id}`} className="font-mono text-xs text-primary hover:underline">{r.docNo}</Link> },
            { key: 'd', header: 'Tanggal', render: (r) => day(r.deliveryDate) },
            { key: 's', header: 'Status', render: (r) => <SalesStatus kind="delivery" status={r.status} /> },
            { key: 'i', header: 'Faktur', render: (r) => (r.invoice ? <Link href={`/sales/invoices?id=${r.invoice.id}`} className="font-mono text-xs text-primary hover:underline">{r.invoice.docNo}</Link> : '—') },
          ]}
        />
      </Panel>

      <Modal open={closing} onClose={() => setClosing(false)} title="Tutup sisa SO">
        {closing ? <CloseForm onSubmit={async (reason) => { await run('close', { version: o.version, reason }, 'Sisa SO ditutup, stok yang dipesan dilepas.'); setClosing(false); }} /> : null}
      </Modal>
      <Modal open={shipping} onClose={() => setShipping(false)} title="Surat jalan baru" wide>
        {shipping ? (
          <ShipForm
            lines={o.lines}
            orderId={o.id}
            onDone={(d) => {
              setShipping(false);
              router.push(`/sales/deliveries?id=${d.id}`);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

function CloseForm({ onSubmit }: { onSubmit: (reason: string) => Promise<void> }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-3">
      <Field label="Alasan" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <Button disabled={reason.trim().length < 3} onClick={() => void onSubmit(reason)}>Tutup</Button>
    </div>
  );
}

function ShipForm({ lines, orderId, onDone }: { lines: { id: string; product: { code: string; name: string }; uomCode: string; qty: string; qtyShipped: string; isBonus: boolean }[]; orderId: string; onDone: (d: DeliveryDto) => void }) {
  const uid = useId();
  const [date, setDate] = useState(todayJakarta());
  const [qty, setQty] = useState<Record<string, string>>(Object.fromEntries(lines.map((l) => [l.id, String(Math.max(0, Number(l.qty) - Number(l.qtyShipped)))])));
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<DeliveryDto>('/sales/deliveries', { method: 'POST', body }), [salesKeys.all]);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <Field label="Tanggal kirim" htmlFor={`${uid}-d`}><DateInput id={`${uid}-d`} value={date} onChange={setDate} /></Field>
      <ul className="divide-y divide-border rounded-card border border-border">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
            <span className="flex-1">
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name} {l.isBonus ? <Badge tone="success">Bonus</Badge> : null}
              <span className="block text-xs text-muted">sisa {formatQty(String(Math.max(0, Number(l.qty) - Number(l.qtyShipped))))} {l.uomCode}</span>
            </span>
            <Input aria-label={`Kirim ${l.product.code}${l.isBonus ? ' bonus' : ''}`} inputMode="decimal" className="h-10 w-24 text-right tabular" value={qty[l.id] ?? ''} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
          </li>
        ))}
      </ul>
      <Button
        disabled={save.isPending}
        onClick={async () => {
          setErr(null);
          try {
            onDone(await save.mutateAsync({ orderId, deliveryDate: date, lines: Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([orderLineId, v]) => ({ orderLineId, qty: v })) }));
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal');
          }
        }}
      >
        Buat surat jalan
      </Button>
    </div>
  );
}
