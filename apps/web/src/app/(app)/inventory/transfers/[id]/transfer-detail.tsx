'use client';

import { P, type TransferDto } from '@vantor/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Notice, PageHeader, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { invKeys, useTransfer, useWarehouses } from '@/features/inventory/api';
import { StatusBadge } from '@/features/inventory/ui';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatDateTime, formatQty } from '@/lib/format';

const LOC_TYPE: Record<string, string> = { STAGING: 'Staging', STORAGE: 'Penyimpanan', DISPLAY: 'Display' };
const num = (v: string | null) => (v === null ? '' : String(Number(v)));

/** One transfer: approve (edit qty), ship, receive (partial → variance), cancel (spec C5). Phone-friendly. */
export function TransferDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: t, error, isLoading } = useTransfer(id);
  const warehouses = useWarehouses();
  const canManage = useCan(P.transfer.manage);
  const canReceive = useCan(P.transfer.receive);
  const canRequest = useCan(P.transfer.request);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const act = useAction(({ action, body }: { action: string; body: object }) => api<TransferDto>(`/inventory/transfers/${id}/${action}`, { method: 'POST', body }), [invKeys.all]);

  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !t) return <Alert>{error?.message ?? 'Transfer tidak ditemukan'}</Alert>;

  const access = new Set(warehouses.data?.filter((w) => w.accessible).map((w) => w.id));
  const fromSide = access.has(t.from.id);
  const toSide = access.has(t.to.id);
  const run = async (action: string, body: object, done: string) => {
    setMessage(null);
    try {
      await act.mutateAsync({ action, body: { version: t.version, ...body } });
      setMessage({ tone: 'success', text: done });
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof ApiError ? err.message : 'Gagal' });
    }
  };

  return (
    <>
      <PageHeader
        title={`Transfer ${t.docNo}`}
        description={`${t.from.code} (${t.from.name}) → ${t.to.code} (${t.to.name}) · ${t.origin === 'REQUEST' ? 'permintaan' : 'kirim langsung'} oleh ${t.requestedBy}`}
        actions={<StatusBadge kind="transfer" status={t.status} />}
      />
      <p className="text-sm">
        <Link href="/inventory/transfers" className="text-primary hover:underline">
          ← Semua transfer
        </Link>
      </p>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <Card className="grid gap-2 p-4 text-sm sm:grid-cols-4">
        <p>
          <span className="text-muted">Dibuat</span>
          <br />
          {formatDateTime(t.createdAt)}
        </p>
        <p>
          <span className="text-muted">Disetujui</span>
          <br />
          {formatDateTime(t.approvedAt)}
        </p>
        <p>
          <span className="text-muted">Dikirim</span>
          <br />
          {formatDateTime(t.shippedAt)}
        </p>
        <p>
          <span className="text-muted">Diterima</span>
          <br />
          {formatDateTime(t.receivedAt)}
        </p>
        {t.notes ? <p className="sm:col-span-4">Catatan: {t.notes}</p> : null}
        {t.receiveNotes ? <p className="sm:col-span-4">Catatan penerimaan/keputusan: {t.receiveNotes}</p> : null}
        {t.varianceAdjId ? (
          <p className="sm:col-span-4">
            Selisih penerimaan dicatat sebagai{' '}
            <Link href={`/inventory/adjustments?open=${t.varianceAdjId}`} className="text-primary hover:underline">
              penyesuaian stok
            </Link>{' '}
            (menunggu/selesai approval).
          </p>
        ) : null}
      </Card>

      {t.status === 'REQUESTED' && canManage && fromSide ? (
        <ApprovePanel t={t} busy={act.isPending} onApprove={(lines) => run('approve', { lines }, 'Permintaan disetujui. Siapkan barang lalu klik Kirim.')} onReject={(note) => run('reject', { note }, 'Permintaan ditolak.')} />
      ) : t.status === 'SHIPPED' && canReceive && toSide ? (
        <ReceivePanel t={t} busy={act.isPending} onReceive={(body) => run('receive', body, 'Barang diterima.')} />
      ) : (
        <LinesView t={t} />
      )}

      <div className="flex flex-wrap gap-2">
        {t.status === 'APPROVED' && canManage && fromSide ? (
          <Button disabled={act.isPending} onClick={() => run('ship', {}, 'Barang dikirim — stok sekarang dalam perjalanan ke tujuan.')}>
            Kirim (ambil stok FEFO)
          </Button>
        ) : null}
        {(t.status === 'REQUESTED' || t.status === 'APPROVED') && (canManage || canRequest) ? (
          <Button
            variant="ghost"
            className="text-danger"
            disabled={act.isPending}
            onClick={() => {
              const note = window.prompt('Alasan pembatalan?');
              if (note !== null) void run('cancel', { note }, 'Transfer dibatalkan.');
            }}
          >
            Batalkan transfer
          </Button>
        ) : null}
      </div>
    </>
  );
}

function LinesView({ t }: { t: TransferDto }) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-surface" aria-label="Barang">
      {t.lines.map((l) => (
        <li key={l.id} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[1fr_auto]">
          <div>
            <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
            {l.nearestExpiry ? <p className="text-xs text-muted">ED terdekat {formatDate(`${l.nearestExpiry}T00:00:00+07:00`)}</p> : null}
          </div>
          <div className="tabular flex flex-wrap gap-x-4 text-xs sm:text-right">
            <span>
              Diminta {formatQty(l.qtyRequested)} {l.uomCode}
            </span>
            {l.qtyApproved !== null ? (
              <span>
                Disetujui {formatQty(l.qtyApproved)} {l.uomCode}
              </span>
            ) : null}
            {l.qtyShipped !== null ? (
              <span>
                Dikirim {formatQty(l.qtyShipped)} {l.product.baseUom}
              </span>
            ) : null}
            {l.qtyReceived !== null ? (
              <span className={Number(l.qtyReceived) < Number(l.qtyShipped) ? 'font-semibold text-danger' : 'font-semibold text-success'}>
                Diterima {formatQty(l.qtyReceived)} {l.product.baseUom}
              </span>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ApprovePanel({ t, busy, onApprove, onReject }: { t: TransferDto; busy: boolean; onApprove: (lines: { lineId: string; qtyApproved: string }[]) => void; onReject: (note: string) => void }) {
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(t.lines.map((l) => [l.id, num(l.qtyRequested)])));
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Ubah qty bila stok tidak cukup (0 = tidak dikirim).</p>
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {t.lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
              <span className="block text-xs text-muted">
                diminta {formatQty(l.qtyRequested)} {l.uomCode}
              </span>
            </span>
            <Input aria-label={`Qty disetujui ${l.product.code}`} inputMode="decimal" className="w-24 text-right tabular" value={qty[l.id] ?? ''} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
            <span className="w-10 text-xs">{l.uomCode}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => onApprove(t.lines.map((l) => ({ lineId: l.id, qtyApproved: qty[l.id] || '0' })))}>
          Setujui
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            const note = window.prompt('Alasan penolakan?');
            if (note !== null) onReject(note);
          }}
        >
          Tolak
        </Button>
      </div>
    </div>
  );
}

function ReceivePanel({ t, busy, onReceive }: { t: TransferDto; busy: boolean; onReceive: (body: object) => void }) {
  const uid = useId();
  const warehouses = useWarehouses();
  const racks = warehouses.data?.find((w) => w.id === t.to.id)?.locations.filter((l) => l.type !== 'TRANSIT' && l.type !== 'QUARANTINE') ?? [];
  const shipped = t.lines.filter((l) => l.qtyShipped !== null && Number(l.qtyShipped) > 0);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(shipped.map((l) => [l.id, num(l.qtyShipped)])));
  const [locationId, setLocationId] = useState('');
  const [notes, setNotes] = useState('');
  const short = shipped.some((l) => Number(qty[l.id] || 0) < Number(l.qtyShipped));
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Hitung barang yang datang. Isi jumlah yang benar-benar diterima (satuan dasar); selisih akan diajukan sebagai penyesuaian.</p>
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {shipped.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
              <span className="block text-xs text-muted">
                dikirim {formatQty(l.qtyShipped)} {l.product.baseUom}
                {l.nearestExpiry ? ` · ED terdekat ${formatDate(`${l.nearestExpiry}T00:00:00+07:00`)}` : ''}
              </span>
            </span>
            <Input
              aria-label={`Qty diterima ${l.product.code}`}
              inputMode="decimal"
              className="h-11 w-24 text-right text-base tabular"
              value={qty[l.id] ?? ''}
              onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })}
            />
            <span className="w-10 text-xs">{l.product.baseUom}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Simpan ke rak" htmlFor={`${uid}-rack`} hint="Kosong = rak penerimaan default">
          <Dropdown
            id={`${uid}-rack`}
            value={locationId}
            onChange={setLocationId}
            options={[{ value: '', label: 'Otomatis', description: 'Staging, lalu penyimpanan, lalu display' }, ...racks.map((r) => ({ value: r.id, label: r.code, description: LOC_TYPE[r.type] ?? r.type }))]}
          />
        </Field>
        <Field label={short ? 'Catatan selisih (wajib)' : 'Catatan'} htmlFor={`${uid}-notes`}>
          <Textarea id={`${uid}-notes`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <Button disabled={busy} className="h-11 w-full sm:w-auto" onClick={() => onReceive({ locationId, notes, lines: shipped.map((l) => ({ lineId: l.id, qtyReceived: qty[l.id] || '0' })) })}>
        Terima barang
      </Button>
    </div>
  );
}
