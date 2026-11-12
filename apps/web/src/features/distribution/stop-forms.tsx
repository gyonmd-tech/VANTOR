'use client';

import { EXPENSE_KINDS, type ExpenseKind, type StopCollectInput, type StopConfirmInput, type TripExpenseInput, type TripStopDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { DateInput } from '@/components/date-picker';
import { formatQty, formatRupiah } from '@/lib/format';
import { PhotoInput, SignaturePad, readGps } from './capture';
import { estimateInvoice } from './ui';

type Size = 'md' | 'lg';
const big = (size: Size) => (size === 'lg' ? 'h-14 w-full text-base' : '');
const newOpId = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

function GiroFields({ value, onChange }: { value: { giroNo: string; giroBank: string; giroDueDate: string }; onChange: (v: { giroNo: string; giroBank: string; giroDueDate: string }) => void }) {
  const uid = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="Nomor giro" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={value.giroNo} onChange={(e) => onChange({ ...value, giroNo: e.target.value })} /></Field>
      <Field label="Bank" htmlFor={`${uid}-b`}><Input id={`${uid}-b`} value={value.giroBank} onChange={(e) => onChange({ ...value, giroBank: e.target.value })} /></Field>
      <DateInput label="Jatuh tempo giro" value={value.giroDueDate} onChange={(v) => onChange({ ...value, giroDueDate: v })} />
    </div>
  );
}

function MethodToggle({ value, onChange }: { value: 'CASH' | 'GIRO'; onChange: (v: 'CASH' | 'GIRO') => void }) {
  return (
    <div role="radiogroup" aria-label="Cara bayar" className="flex gap-2">
      {(['CASH', 'GIRO'] as const).map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} onClick={() => onChange(m)} className={`h-11 flex-1 rounded-full text-sm font-medium ${value === m ? 'bg-primary text-primary-foreground' : 'bg-surface-2'}`}>
          {m === 'CASH' ? 'Tunai' : 'Giro'}
        </button>
      ))}
    </div>
  );
}

/**
 * D5: what happened at a drop. Delivery → accepted qty per line (+ COD payment, DST-R07); pickups →
 * what was collected; transfer → handed over. `withGps`: ask the browser once on submit.
 */
export function StopConfirmForm({ stop, busy, size = 'md', withGps, onSubmit }: { stop: TripStopDto; busy?: boolean; size?: Size; withGps?: boolean; onSubmit: (payload: StopConfirmInput) => Promise<void> | void }) {
  const uid = useId();
  const [accepted, setAccepted] = useState<Record<string, string>>({});
  const [pickedUp, setPickedUp] = useState<Record<number, string>>({});
  const [receiver, setReceiver] = useState('');
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [method, setMethod] = useState<'CASH' | 'GIRO'>('CASH');
  const [giro, setGiro] = useState({ giroNo: '', giroBank: '', giroDueDate: '' });
  const [err, setErr] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const isDelivery = stop.kind === 'DELIVERY';
  const isPickup = stop.kind === 'RETURN_PICKUP' || stop.kind === 'PO_PICKUP';
  const qtyOf = (id: string, full: string) => accepted[id] ?? String(Number(full));
  const totalAccepted = stop.lines.reduce((s, l) => s + Number(qtyOf(l.deliveryLineId, l.qty) || 0), 0);
  const full = stop.lines.every((l) => Number(qtyOf(l.deliveryLineId, l.qty)) === Number(l.qty));
  const outcome = isDelivery ? (totalAccepted === 0 ? 'REJECTED' : full ? 'DONE' : 'PARTIAL') : isPickup ? (stop.items.some((_, i) => Number(pickedUp[i] ?? stop.items[i]!.qty) > 0) ? 'DONE' : 'FAILED') : 'DONE';
  const needReason = outcome !== 'DONE';
  const needPayment = isDelivery && stop.cod && outcome !== 'REJECTED';
  const due = needPayment ? estimateInvoice(stop, Object.fromEntries(stop.lines.map((l) => [l.deliveryLineId, qtyOf(l.deliveryLineId, l.qty)]))) : 0;
  const invalidQty = stop.lines.some((l) => {
    const v = Number(qtyOf(l.deliveryLineId, l.qty));
    return Number.isNaN(v) || v < 0 || v > Number(l.qty);
  });

  const submit = async () => {
    setErr(null);
    if (invalidQty) return setErr('Qty diterima harus antara 0 dan qty kirim.');
    if (needReason && reason.trim().length < 3) return setErr('Tulis alasannya (diterima sebagian / ditolak / tidak ada barang).');
    if (isDelivery && outcome !== 'REJECTED' && receiver.trim().length < 2) return setErr('Isi nama penerima.');
    if (needPayment && method === 'GIRO' && (!giro.giroNo || !giro.giroDueDate)) return setErr('Isi nomor dan jatuh tempo giro.');
    setWorking(true);
    try {
      const gps = withGps ? await readGps() : null;
      await onSubmit({
        clientOpId: newOpId(),
        occurredAt: nowIso(),
        receiverName: receiver.trim() || null,
        reason: reason.trim() || null,
        ...(isDelivery ? { lines: stop.lines.map((l) => ({ deliveryLineId: l.deliveryLineId, qtyAccepted: qtyOf(l.deliveryLineId, l.qty) || '0' })) } : {}),
        ...(isPickup ? { pickedUp: stop.items.map((it, i) => ({ label: it.label, qty: pickedUp[i] ?? String(Number(it.qty)) })) } : {}),
        payment: needPayment ? { method, ...(method === 'GIRO' ? giro : {}) } : null,
        photo,
        signature,
        gps,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal menyimpan');
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="space-y-4 text-sm">
      {err ? <Alert>{err}</Alert> : null}
      {isDelivery ? (
        <ul className="divide-y divide-border rounded-card border border-border" aria-label="Barang diterima">
          {stop.lines.map((l) => (
            <li key={l.deliveryLineId} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1">
                {l.product.name} {l.isBonus ? <Badge tone="success">Bonus</Badge> : null}
                <span className="block text-xs text-muted">kirim {formatQty(l.qty)} {l.uomCode}</span>
              </span>
              <Input aria-label={`Diterima ${l.product.code}${l.isBonus ? ' bonus' : ''}`} inputMode="decimal" className="h-11 w-24 text-right tabular" value={qtyOf(l.deliveryLineId, l.qty)} onChange={(e) => setAccepted({ ...accepted, [l.deliveryLineId]: e.target.value })} />
            </li>
          ))}
        </ul>
      ) : null}
      {isDelivery ? (
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => setAccepted({})}>Terima semua</Button>
          <Button type="button" variant="secondary" onClick={() => setAccepted(Object.fromEntries(stop.lines.map((l) => [l.deliveryLineId, '0'])))}>Ditolak semua</Button>
        </div>
      ) : null}
      {isPickup ? (
        <ul className="divide-y divide-border rounded-card border border-border" aria-label="Barang dijemput">
          {stop.items.map((it, i) => (
            <li key={`${it.label}-${i}`} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1">{it.label}<span className="block text-xs text-muted">rencana {formatQty(it.qty)} {it.uom}</span></span>
              <Input aria-label={`Dijemput ${it.label}`} inputMode="decimal" className="h-11 w-24 text-right tabular" value={pickedUp[i] ?? String(Number(it.qty))} onChange={(e) => setPickedUp({ ...pickedUp, [i]: e.target.value })} />
            </li>
          ))}
        </ul>
      ) : null}
      {stop.kind === 'TRANSFER' ? <p className="text-muted">Serahkan barang transfer ke toko. Penerimaan stok tetap dilakukan Kepala Toko di sistem.</p> : null}

      {needPayment ? (
        <div className="space-y-3 rounded-card bg-accent/40 p-3" aria-label="Pembayaran COD">
          <p className="font-medium">Pelanggan COD — terima pembayaran {formatRupiah(due.toFixed(2))}</p>
          <p className="text-xs text-muted">Barang hanya diserahkan bila dibayar penuh. Tidak bayar → tekan &quot;Ditolak semua&quot; dan tulis alasan &quot;tidak bayar&quot;.</p>
          <MethodToggle value={method} onChange={setMethod} />
          {method === 'GIRO' ? <GiroFields value={giro} onChange={setGiro} /> : null}
        </div>
      ) : null}

      {outcome !== 'REJECTED' && outcome !== 'FAILED' ? (
        <Field label={stop.kind === 'DELIVERY' ? 'Nama penerima' : 'Nama yang menyerahkan / menerima'} htmlFor={`${uid}-rcv`}><Input id={`${uid}-rcv`} value={receiver} onChange={(e) => setReceiver(e.target.value)} /></Field>
      ) : null}
      {needReason ? <Field label="Alasan" htmlFor={`${uid}-why`} hint="Wajib bila tidak diterima penuh"><Input id={`${uid}-why`} value={reason} onChange={(e) => setReason(e.target.value)} /></Field> : null}
      <PhotoInput label="Foto bukti" value={photo} onChange={setPhoto} />
      {isDelivery && outcome !== 'REJECTED' ? <SignaturePad onChange={setSignature} /> : null}
      <Button className={big(size)} disabled={busy || working} onClick={() => void submit()}>
        {working ? 'Menyimpan…' : outcome === 'DONE' ? (stop.kind === 'TRANSFER' ? 'Sudah diserahkan' : isPickup ? 'Simpan penjemputan' : 'Konfirmasi diterima') : outcome === 'PARTIAL' ? 'Konfirmasi diterima sebagian' : outcome === 'FAILED' ? 'Simpan: tidak ada yang dijemput' : 'Konfirmasi ditolak'}
      </Button>
    </div>
  );
}

/** D6: collect open invoices of the customer at this drop (oldest first). */
export function CollectForm({ stop, busy, size = 'md', onSubmit }: { stop: TripStopDto; busy?: boolean; size?: Size; onSubmit: (payload: StopCollectInput) => Promise<void> | void }) {
  const uid = useId();
  const [method, setMethod] = useState<'CASH' | 'GIRO'>('CASH');
  const [amount, setAmount] = useState('');
  const [giro, setGiro] = useState({ giroNo: '', giroBank: '', giroDueDate: '' });
  const [err, setErr] = useState<string | null>(null);
  const open = stop.openInvoices.reduce((s, i) => s + Number(i.outstanding), 0);
  const submit = async () => {
    setErr(null);
    if (!(Number(amount) > 0)) return setErr('Isi jumlah yang diterima.');
    if (Number(amount) > open) return setErr(`Melebihi tagihan terbuka ${formatRupiah(open.toFixed(2))}.`);
    if (method === 'GIRO' && (!giro.giroNo || !giro.giroDueDate)) return setErr('Isi nomor dan jatuh tempo giro.');
    try {
      await onSubmit({ clientOpId: newOpId(), occurredAt: nowIso(), method, amount, ...(method === 'GIRO' ? giro : {}) });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal menyimpan');
    }
  };
  return (
    <div className="space-y-3 text-sm">
      {err ? <Alert>{err}</Alert> : null}
      <ul className="divide-y divide-border rounded-card border border-border" aria-label="Faktur terbuka">
        {stop.openInvoices.map((i) => (
          <li key={i.docNo} className="flex justify-between gap-3 px-3 py-2"><span><span className="font-mono text-xs">{i.docNo}</span><span className="block text-xs text-muted">jatuh tempo {i.dueDate}</span></span><span className="tabular">{formatRupiah(i.outstanding)}</span></li>
        ))}
        {stop.openInvoices.length === 0 ? <li className="px-3 py-2 text-muted">Tidak ada faktur terbuka.</li> : null}
      </ul>
      <MethodToggle value={method} onChange={setMethod} />
      <Field label="Jumlah diterima (Rp)" htmlFor={`${uid}-a`} hint="Dialokasikan ke faktur tertua lebih dulu"><Input id={`${uid}-a`} inputMode="decimal" className="tabular" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      {method === 'GIRO' ? <GiroFields value={giro} onChange={setGiro} /> : null}
      <Button className={big(size)} disabled={busy || stop.openInvoices.length === 0} onClick={() => void submit()}>Catat tagihan</Button>
    </div>
  );
}

/** D7: fuel, toll & parking, other — with a photo of the receipt. */
export function ExpenseForm({ busy, size = 'md', approvalMin, onSubmit }: { busy?: boolean; size?: Size; approvalMin?: number; onSubmit: (payload: TripExpenseInput) => Promise<void> | void }) {
  const uid = useId();
  const [kind, setKind] = useState<ExpenseKind>('BBM');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setErr(null);
    if (!(Number(amount) > 0)) return setErr('Isi nominal biaya.');
    try {
      await onSubmit({ clientOpId: newOpId(), occurredAt: nowIso(), kind, amount, notes: notes.trim() || null, photo });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal menyimpan');
    }
  };
  return (
    <div className="space-y-3 text-sm">
      {err ? <Alert>{err}</Alert> : null}
      <div role="radiogroup" aria-label="Jenis biaya" className="flex gap-2">
        {(Object.entries(EXPENSE_KINDS) as [ExpenseKind, string][]).map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`h-11 flex-1 rounded-full text-sm font-medium ${kind === k ? 'bg-primary text-primary-foreground' : 'bg-surface-2'}`}>{label}</button>
        ))}
      </div>
      <Field label="Nominal (Rp)" htmlFor={`${uid}-a`} hint={approvalMin ? `≥ ${formatRupiah(String(approvalMin))} perlu approval Manajer Operasional` : undefined}><Input id={`${uid}-a`} inputMode="decimal" className="tabular" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <Field label="Catatan" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <PhotoInput label="Foto struk" value={photo} onChange={setPhoto} />
      <Button className={big(size)} disabled={busy} onClick={() => void submit()}>Simpan biaya</Button>
    </div>
  );
}
