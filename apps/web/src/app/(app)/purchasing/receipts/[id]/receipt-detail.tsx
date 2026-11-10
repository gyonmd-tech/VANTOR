'use client';

import { P, RETURN_REASONS, type ReturnDto, type ReturnReason } from '@vantor/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Modal, Notice, PageHeader, Panel, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { useWarehouses } from '@/features/inventory/api';
import { purKeys, useOpenReceiptLines, useReceipt } from '@/features/purchasing/api';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatDateTime, formatQty, formatRupiah } from '@/lib/format';

/** One goods receipt; returns start from here (spec m3 C8). */
export function ReceiptDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: r, error, isLoading } = useReceipt(id);
  const canReturn = useCan(P.purchaseReturn.manage);
  const [returning, setReturning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !r) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  return (
    <>
      <PageHeader
        title={`Penerimaan ${r.docNo}`}
        description={`${r.supplier.code} — ${r.supplier.name} · ${r.warehouse.code} · ${formatDateTime(r.receivedAt)} · ${r.createdBy}`}
        actions={canReturn ? <Button variant="secondary" onClick={() => setReturning(true)}>Retur ke supplier</Button> : null}
      />
      <p className="px-1 text-sm">
        PO{' '}
        <Link href={`/purchasing/orders/${r.order.id}`} className="font-mono text-xs hover:underline">
          {r.order.docNo}
        </Link>
        {r.deliveryNo ? <span className="text-muted"> · surat jalan {r.deliveryNo}</span> : null}
      </p>
      {message ? <Notice>{message}</Notice> : null}
      <Panel title="Barang" subtitle={`Nilai ${formatRupiah(r.value)} (harga pokok, tanpa PPN)`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2 font-medium">Produk</th>
                <th className="py-2 text-right font-medium">Baik</th>
                <th className="py-2 text-right font-medium">Karantina</th>
                <th className="py-2 text-right font-medium">Ditolak</th>
                <th className="py-2 text-right font-medium">Bonus</th>
                <th className="py-2 font-medium">Batch / ED</th>
                <th className="py-2 text-right font-medium">Diretur</th>
                <th className="py-2 text-right font-medium">Ditagih</th>
              </tr>
            </thead>
            <tbody>
              {r.lines.map((l) => (
                <tr key={l.id} className="border-t border-border">
                  <td className="py-2.5">
                    <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name} <span className="text-xs text-muted">({l.uomCode})</span>
                  </td>
                  <td className="py-2.5 text-right tabular">{formatQty(l.qtyAccepted)}</td>
                  <td className="py-2.5 text-right tabular">{Number(l.qtyQuarantine) ? <span className="text-warning">{formatQty(l.qtyQuarantine)}</span> : '—'}</td>
                  <td className="py-2.5 text-right tabular">{Number(l.qtyRejected) ? <span className="text-danger">{formatQty(l.qtyRejected)}</span> : '—'}</td>
                  <td className="py-2.5 text-right tabular">{Number(l.bonusQty) ? formatQty(l.bonusQty) : '—'}</td>
                  <td className="py-2.5 text-xs">{l.batchNo ? `${l.batchNo}${l.expiryDate ? ` · ${formatDate(`${l.expiryDate}T00:00:00+07:00`)}` : ''}` : '—'}</td>
                  <td className="py-2.5 text-right tabular">{formatQty(l.qtyReturned)}</td>
                  <td className="py-2.5 text-right tabular">{formatQty(l.qtyInvoiced)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Modal open={returning} onClose={() => setReturning(false)} title="Retur ke supplier" wide>
        {returning ? (
          <ReturnForm
            receiptId={r.id}
            supplierId={r.supplier.id}
            warehouseId={r.warehouse.id}
            onDone={(msg) => {
              setReturning(false);
              setMessage(msg);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

/** Return lines of this receipt (default: from quarantine). */
function ReturnForm({ receiptId, supplierId, warehouseId, onDone }: { receiptId: string; supplierId: string; warehouseId: string; onDone: (msg: string) => void }) {
  const uid = useId();
  const open = useOpenReceiptLines(supplierId, 'return');
  const warehouses = useWarehouses();
  const racks = warehouses.data?.find((w) => w.id === warehouseId)?.locations.filter((l) => l.type !== 'TRANSIT') ?? [];
  const lines = (open.data ?? []).filter((l) => l.receiptId === receiptId);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [rack, setRack] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<ReturnReason>('RUSAK');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction((body: object) => api<ReturnDto>('/purchasing/returns', { method: 'POST', body }), [purKeys.all, ['inventory']]);

  return (
    <div className="space-y-4">
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Alasan" htmlFor={`${uid}-r`}>
        <Dropdown id={`${uid}-r`} value={reason} onChange={(v) => setReason(v as ReturnReason)} options={Object.entries(RETURN_REASONS).map(([value, label]) => ({ value, label }))} />
      </Field>
      {open.isLoading ? <p className="text-sm text-muted">Memuat…</p> : null}
      {!open.isLoading && lines.length === 0 ? <p className="text-sm text-muted">Tidak ada barang dari penerimaan ini yang bisa diretur.</p> : null}
      <ul className="divide-y divide-border rounded-card border border-border">
        {lines.map((l) => {
          const defRack = l.quarantineLocation?.id ?? l.acceptedLocation?.id ?? '';
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
                <span className="block text-xs text-muted">
                  bisa diretur {formatQty(l.returnable)} {l.uomCode}
                  {l.quarantineLocation ? ` · karantina ${formatQty(l.qtyQuarantine)}` : ''}
                </span>
              </span>
              <Input aria-label={`Qty retur ${l.product.code}`} inputMode="decimal" className="w-24 text-right tabular" placeholder="0" value={qty[l.id] ?? ''} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
              <Dropdown label={`Rak ${l.product.code}`} className="w-36" value={rack[l.id] ?? defRack} onChange={(v) => setRack({ ...rack, [l.id]: v })} options={racks.map((x) => ({ value: x.id, label: x.code, description: x.type === 'QUARANTINE' ? 'Karantina' : undefined }))} />
            </li>
          );
        })}
      </ul>
      <Field label="Catatan" htmlFor={`${uid}-n`}>
        <Textarea id={`${uid}-n`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <Button
        disabled={save.isPending}
        onClick={async () => {
          setFormError(null);
          const body = lines
            .filter((l) => Number(qty[l.id] || 0) > 0)
            .map((l) => ({ receiptLineId: l.id, locationId: rack[l.id] ?? l.quarantineLocation?.id ?? l.acceptedLocation?.id ?? '', qty: qty[l.id]! }));
          if (!body.length) {
            setFormError('Isi qty yang diretur');
            return;
          }
          try {
            const r = await save.mutateAsync({ reason, notes, lines: body });
            onDone(r.status === 'POSTED' ? `${r.docNo} diposting — stok keluar.` : `${r.docNo} menunggu approval.`);
          } catch (err) {
            setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan');
          }
        }}
      >
        Buat retur
      </Button>
    </div>
  );
}
