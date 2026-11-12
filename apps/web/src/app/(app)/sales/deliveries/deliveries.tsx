'use client';

import { P, type DeliveryDto, type DeliverySummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, Modal, Notice, PageHeader, Pager } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { salesKeys, useDeliveries, useDelivery } from '@/features/sales/api';
import { CustomerSelect, SalesStatus, day, statusOptions } from '@/features/sales/ui';
import { api, ApiError } from '@/lib/api';
import { formatQty } from '@/lib/format';

/** Delivery notes (ADR-019): depart → stock out; confirm received/rejected → invoice. */
export function Deliveries() {
  const params = useSearchParams();
  const pathname = usePathname();
  const [status, setStatus] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(params.get('id'));
  const [message, setMessage] = useState<string | null>(null);
  const { data, isLoading, error } = useDeliveries({ status: status || undefined, customerId: customerId || undefined, page });
  const close = () => {
    setOpenId(null);
    if (params.get('id')) window.history.replaceState(null, '', pathname);
  };
  return (
    <>
      <PageHeader title="Surat jalan" description="Dibuat dari SO terkonfirmasi, lalu di-pick ke STAGING (pick list). Berangkat = stok keluar dari STAGING — sendiri atau lewat trip. Setelah pelanggan menerima, isi qty diterima; yang ditolak kembali ke gudang dan faktur dibuat otomatis." />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('delivery')} />
        <CustomerSelect variant="filter" allowAll value={customerId} onChange={(v) => { setCustomerId(v); setPage(1); }} />
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<DeliverySummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada surat jalan."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => setOpenId(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'd', header: 'Tanggal', render: (r) => day(r.deliveryDate) },
          { key: 'c', header: 'Pelanggan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.customer.code}</span> {r.customer.name}<span className="block text-xs text-muted">SO {r.order.docNo} · {r.warehouse.code}</span></span> },
          { key: 's', header: 'Status', render: (r) => <SalesStatus kind="delivery" status={r.status} /> },
          { key: 'i', header: 'Faktur', render: (r) => (r.invoice ? <Link href={`/sales/invoices?id=${r.invoice.id}`} className="font-mono text-xs text-primary hover:underline">{r.invoice.docNo}</Link> : '—') },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={!!openId} onClose={close} title="Surat jalan" wide>
        {openId ? <DeliveryDetail id={openId} onMessage={setMessage} /> : null}
      </Modal>
    </>
  );
}

function DeliveryDetail({ id, onMessage }: { id: string; onMessage: (m: string) => void }) {
  const uid = useId();
  const { data: d, isLoading, error } = useDelivery(id);
  const canShip = useCan(P.delivery.manage);
  const [accepted, setAccepted] = useState<Record<string, string>>({});
  const [receiver, setReceiver] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const act = useAction((x: { path: string; body?: object }) => api<DeliveryDto>(`/sales/deliveries/${id}/${x.path}`, { method: 'POST', body: x.body ?? {} }), [salesKeys.all, ['inventory']]);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !d) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  const run = async (path: string, body?: object) => {
    setErr(null);
    try {
      const r = await act.mutateAsync({ path, body });
      onMessage(path === 'depart' ? `${r.docNo} berangkat — stok keluar.` : r.invoice ? `${r.docNo} dikonfirmasi — faktur ${r.invoice.docNo} dibuat.` : `${r.docNo} ditolak seluruhnya — barang kembali ke gudang.`);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Gagal');
    }
  };
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium">{d.docNo}</span>
        <SalesStatus kind="delivery" status={d.status} />
        <span className="text-muted">{d.customer.code} — {d.customer.name} · SO {d.order.docNo} · {day(d.deliveryDate)}</span>
        <Link href={`/sales/deliveries/${d.id}/print`} className="ml-auto text-[13px] text-primary hover:underline">Cetak surat jalan ›</Link>
      </div>
      {err ? <Alert>{err}</Alert> : null}
      <ul className="divide-y divide-border rounded-card border border-border" aria-label="Baris surat jalan">
        {d.lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name} {l.isBonus ? <Badge tone="success">Bonus</Badge> : null}
              {l.picks.length ? <span className="block text-xs text-muted">{l.picks.map((p) => `${p.location}${p.batchNo ? ` · ${p.batchNo}` : ''}${p.expiryDate ? ` (ED ${day(p.expiryDate)})` : ''} × ${formatQty(p.qtyBase)}`).join('; ')}</span> : null}
            </span>
            <span className="tabular">{formatQty(l.qty)} {l.uomCode}</span>
            {d.status === 'IN_TRANSIT' && canShip && !d.inTrip ? (
              <Input aria-label={`Diterima ${l.product.code}${l.isBonus ? ' bonus' : ''}`} inputMode="decimal" className="h-10 w-24 text-right tabular" value={accepted[l.id] ?? String(Number(l.qty))} onChange={(e) => setAccepted({ ...accepted, [l.id]: e.target.value })} />
            ) : d.status !== 'DRAFT' && d.status !== 'IN_TRANSIT' ? (
              <span className="text-xs text-muted">diterima {formatQty(l.qtyAccepted)}{Number(l.qtyRejected) ? ` · ditolak ${formatQty(l.qtyRejected)}` : ''}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {d.receiverName ? <p className="text-muted">Diterima oleh {d.receiverName}</p> : null}
      {d.status === 'DRAFT' && !d.pickedAt ? (
        <p className="rounded-card bg-surface-2 px-3 py-2 text-muted">
          {d.inPickList ? 'Sedang di-pick — selesaikan pick list-nya supaya siap muat.' : 'Belum di-pick. Barang harus dipindah ke STAGING dulu lewat pick list.'}{' '}
          <Link href="/distribution/pick-lists" className="text-primary hover:underline">Pick list ›</Link>
        </p>
      ) : null}
      {d.inTrip && (d.status === 'DRAFT' || d.status === 'IN_TRANSIT') ? (
        <p className="rounded-card bg-surface-2 px-3 py-2 text-muted">
          Surat jalan ini dibawa trip — berangkat dan konfirmasi dilakukan di <Link href="/distribution/trips" className="text-primary hover:underline">Trip pengiriman ›</Link>
        </p>
      ) : null}
      {canShip && d.status === 'DRAFT' && !d.inTrip ? (
        <div className="flex flex-wrap items-center gap-2">
          {d.pickedAt ? <Badge tone="success">Siap muat</Badge> : null}
          <Button disabled={act.isPending || !d.pickedAt} onClick={() => void run('depart')}>Berangkat</Button>
          {!d.inPickList ? <Button variant="ghost" disabled={act.isPending} onClick={() => void run('cancel')}>Batalkan</Button> : null}
        </div>
      ) : null}
      {canShip && d.status === 'IN_TRANSIT' && !d.inTrip ? (
        <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
          <Field label="Nama penerima" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} value={receiver} onChange={(e) => setReceiver(e.target.value)} /></Field>
          <Button disabled={act.isPending || receiver.trim().length < 2} onClick={() => void run('confirm', { receiverName: receiver, lines: d.lines.map((l) => ({ deliveryLineId: l.id, qtyAccepted: accepted[l.id] ?? l.qty })) })}>
            Konfirmasi diterima
          </Button>
        </div>
      ) : null}
    </div>
  );
}
