'use client';

import {
  CASH_MOVE_KINDS,
  OVERRIDE_KINDS,
  PAYMENT_METHODS,
  PETTY_CATEGORIES,
  PROVIDER_METHODS,
  REFUND_METHODS,
  type CashMoveKind,
  type OverrideGrantDto,
  type OverrideKind,
  type PaymentMethod,
  type PettyCategory,
  type PosCatalogItem,
  type PosContextDto,
  type PosReturnDto,
  type RefundMethod,
  type SaleDto,
  type SalePayment,
  type SalePreviewDto,
  type VoucherDto,
} from '@vantor/contracts';
import { useId, useMemo, useRef, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Checkbox, Modal } from '@/components/kit';
import { ApiError } from '@/lib/api';
import { formatQty, formatRupiah } from '@/lib/format';
import { posApi, type PosDevice } from './api';

const uuid = () => crypto.randomUUID();
const err = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const num = (s: string) => Number(s.replace(/\./g, '').replace(',', '.')) || 0;

// ── PIN Kepala Toko ──
export function PinDialog({ device, kind, value, context, onClose, onGrant }: { device: PosDevice; kind: OverrideKind | null; value?: string | null; context?: string | null; onClose: () => void; onGrant: (g: OverrideGrantDto) => void }) {
  const uid = useId();
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setE(null);
    setBusy(true);
    try {
      onGrant(await posApi<OverrideGrantDto>(device, '/pos/overrides', { method: 'POST', body: { kind, username, pin, value: value ?? null, context: context ?? null } }));
      setPin('');
    } catch (x) {
      setE(err(x, 'Gagal memeriksa PIN'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={!!kind} onClose={onClose} title={`PIN Kepala Toko — ${kind ? OVERRIDE_KINDS[kind] : ''}`}>
      <form
        className="space-y-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          void submit();
        }}
      >
        {value ? <p className="text-sm text-muted">Nilai: {value}</p> : null}
        {e ? <Alert>{e}</Alert> : null}
        <Field label="Username atasan" htmlFor={`${uid}-u`}>
          <Input id={`${uid}-u`} autoComplete="off" autoFocus value={username} onChange={(x) => setUsername(x.target.value)} />
        </Field>
        <Field label="PIN atasan" htmlFor={`${uid}-p`}>
          <Input id={`${uid}-p`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(x) => setPin(x.target.value.replace(/\D/g, ''))} />
        </Field>
        <Button type="submit" className="w-full" disabled={busy || pin.length !== 6 || username.length < 3}>
          Setujui
        </Button>
      </form>
    </Modal>
  );
}

// ── Product search (F2) ──
export function SearchDialog({ open, catalog, onClose, onPick }: { open: boolean; catalog: PosCatalogItem[]; onClose: () => void; onPick: (p: PosCatalogItem, uom: string) => void }) {
  const [q, setQ] = useState('');
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return catalog.slice(0, 30);
    return catalog.filter((p) => p.code.toLowerCase().includes(t) || p.name.toLowerCase().includes(t) || p.barcodes.some((b) => b.code.includes(t))).slice(0, 40);
  }, [q, catalog]);
  return (
    <Modal open={open} onClose={onClose} title="Cari produk (F2)" wide>
      <div className="space-y-3">
        <Input aria-label="Cari kode atau nama produk" autoFocus placeholder="Kode, nama, atau barcode" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="max-h-[50vh] divide-y divide-border overflow-auto rounded-card bg-surface-2">
          {hits.map((p) => (
            <li key={p.productId} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{p.name}</span>
                <span className="block font-mono text-xs text-muted">{p.code}</span>
              </span>
              {p.uoms
                .filter((u) => u.price)
                .map((u) => (
                  <Button key={u.code} variant="secondary" size="sm" onClick={() => onPick(p, u.code)} aria-label={`Tambah ${p.name} ${u.code}`}>
                    {u.code} {formatRupiah(u.price!)}
                  </Button>
                ))}
            </li>
          ))}
          {hits.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted">Tidak ada produk</li> : null}
        </ul>
      </div>
    </Modal>
  );
}

// ── Wholesale customer (F6) ──
type CustomerHit = { id: string; code: string; name: string; phone: string | null; priceList: string; creditLimit: string; termDays: number };
export function CustomerDialog({ open, device, onClose, onPick }: { open: boolean; device: PosDevice; onClose: () => void; onPick: (c: { id: string; code: string; name: string } | null) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [e, setE] = useState<string | null>(null);
  const search = async (term: string) => {
    setE(null);
    try {
      setHits(await posApi<CustomerHit[]>(device, '/pos/customers', { query: { q: term } }));
    } catch (x) {
      setE(err(x, 'Gagal mencari pelanggan'));
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Pelanggan grosir (F6)" wide>
      <form
        className="space-y-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          void search(q);
        }}
      >
        <div className="flex gap-2">
          <Input aria-label="Cari pelanggan" autoFocus placeholder="Kode, nama, atau telepon" value={q} onChange={(x) => setQ(x.target.value)} />
          <Button type="submit">Cari</Button>
        </div>
        {e ? <Alert>{e}</Alert> : null}
        <ul className="max-h-[50vh] divide-y divide-border overflow-auto rounded-card bg-surface-2">
          {hits.map((c) => (
            <li key={c.id}>
              <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface" onClick={() => onPick(c)}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{c.name}</span>
                  <span className="block text-xs text-muted">
                    <span className="font-mono">{c.code}</span> · {c.priceList} · {c.termDays > 0 ? `bon ${c.termDays} hari, limit ${formatRupiah(c.creditLimit)}` : 'tunai'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Button variant="ghost" onClick={() => onPick(null)}>
          Tanpa pelanggan (harga retail)
        </Button>
      </form>
    </Modal>
  );
}

// ── Pay (F10) ──
type PayLine = { method: PaymentMethod; providerId: string; reference: string; amount: string; voucherCode: string };
export function PayDialog({
  open,
  ctx,
  device,
  preview,
  customer,
  busy,
  error,
  onClose,
  onPay,
  requestPin,
}: {
  open: boolean;
  ctx: PosContextDto;
  device: PosDevice;
  preview: SalePreviewDto | null;
  customer: { id: string; code: string; name: string } | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPay: (p: { payments: SalePayment[]; credit: boolean; creditOverrideToken: string | null }) => void;
  requestPin: (kind: OverrideKind, value: string, cb: (token: string) => void) => void;
}) {
  const uid = useId();
  const [lines, setLines] = useState<PayLine[]>([]);
  const [credit, setCredit] = useState(false);
  const [creditToken, setCreditToken] = useState<string | null>(null);
  const [vErr, setVErr] = useState<string | null>(null);
  const cashRef = useRef<HTMLInputElement>(null);
  const total = Number(preview?.total ?? 0);
  const paid = lines.reduce((s, l) => s + num(l.amount), 0);
  const nonCash = lines.filter((l) => l.method !== 'CASH').reduce((s, l) => s + num(l.amount), 0);
  const cash = paid - nonCash;
  const rest = Math.max(0, total - nonCash);
  const change = Math.max(0, cash - rest);
  const due = Math.max(0, total - paid);
  const methods = (Object.keys(PAYMENT_METHODS) as PaymentMethod[]).filter((m) => m !== 'EXCHANGE' && (m === 'CASH' || m === 'VOUCHER' || ctx.providers.some((p) => p.method === m)));
  const add = (method: PaymentMethod, amount?: number) => {
    const provider = ctx.providers.find((p) => p.method === method);
    setLines((ls) => [...ls, { method, providerId: provider?.id ?? '', reference: '', amount: String(amount ?? (method === 'CASH' ? '' : Math.round(due * 100) / 100)), voucherCode: '' }]);
  };
  const set = (i: number, patch: Partial<PayLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const quick = [total, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000, Math.ceil(total / 100000) * 100000].filter((v, i, a) => v > 0 && a.indexOf(v) === i);
  const checkVoucher = async (i: number) => {
    setVErr(null);
    try {
      const v = await posApi<VoucherDto>(device, `/pos/vouchers/${encodeURIComponent(lines[i]!.voucherCode)}`);
      if (v.status !== 'ACTIVE') throw new Error(`Voucher ${v.status === 'USED' ? 'sudah terpakai' : 'kedaluwarsa'}`);
      set(i, { amount: String(Math.min(Number(v.balance), Math.max(0, total - (paid - num(lines[i]!.amount))))) });
    } catch (x) {
      setVErr(x instanceof Error ? x.message : 'Voucher tidak valid');
    }
  };
  const submit = () =>
    onPay({
      payments: lines.filter((l) => num(l.amount) > 0).map((l) => ({ method: l.method, providerId: (PROVIDER_METHODS as readonly string[]).includes(l.method) ? l.providerId : null, reference: l.reference || null, amount: String(num(l.amount)), voucherCode: l.method === 'VOUCHER' ? l.voucherCode : null })),
      credit,
      creditOverrideToken: creditToken,
    });
  return (
    <Modal
      open={open}
      onClose={() => {
        setLines([]);
        setCredit(false);
        setCreditToken(null);
        onClose();
      }}
      title="Pembayaran (F10)"
      wide
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-card bg-primary p-3 text-primary-foreground">
            <p className="text-xs opacity-80">Total</p>
            <p className="tabular text-2xl font-medium" data-testid="pay-total">{formatRupiah(String(total))}</p>
          </div>
          <div className="rounded-card bg-surface-2 p-3">
            <p className="text-xs text-muted">{due > 0 ? 'Kurang' : 'Dibayar'}</p>
            <p className="tabular text-2xl font-medium">{formatRupiah(String(due > 0 ? due : paid))}</p>
          </div>
          <div className="rounded-card bg-accent p-3 text-accent-foreground">
            <p className="text-xs">Kembalian</p>
            <p className="tabular text-2xl font-medium" data-testid="pay-change">{formatRupiah(String(Math.round(change * 100) / 100))}</p>
          </div>
        </div>
        {error ? <Alert>{error}</Alert> : null}
        {vErr ? <Alert>{vErr}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          {quick.map((v) => (
            <Button key={v} variant="secondary" onClick={() => add('CASH', v)} aria-label={`Tunai ${formatRupiah(String(v))}`}>
              Tunai {formatRupiah(String(v))}
            </Button>
          ))}
          {methods.map((m) => (
            <Button key={m} variant="ghost" onClick={() => add(m)}>
              + {PAYMENT_METHODS[m]}
            </Button>
          ))}
        </div>
        <ul className="space-y-2">
          {lines.map((l, i) => (
            <li key={i} className="flex flex-wrap items-end gap-2 rounded-card bg-surface-2 p-2">
              <span className="w-24 text-sm font-medium">{PAYMENT_METHODS[l.method]}</span>
              {(PROVIDER_METHODS as readonly string[]).includes(l.method) ? (
                <>
                  <select aria-label={`Penyedia ${PAYMENT_METHODS[l.method]}`} className="h-10 rounded-field border border-border bg-surface px-2 text-sm" value={l.providerId} onChange={(e) => set(i, { providerId: e.target.value })}>
                    {ctx.providers
                      .filter((p) => p.method === l.method)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                  <Input aria-label={`Referensi ${PAYMENT_METHODS[l.method]}`} placeholder="No. referensi/approval" className="w-44" value={l.reference} onChange={(e) => set(i, { reference: e.target.value })} />
                </>
              ) : null}
              {l.method === 'VOUCHER' ? (
                <>
                  <Input aria-label="Kode voucher" placeholder="V-XXXX-XXXX-XXXX" className="w-48 font-mono" value={l.voucherCode} onChange={(e) => set(i, { voucherCode: e.target.value.toUpperCase() })} />
                  <Button variant="secondary" size="sm" onClick={() => void checkVoucher(i)}>
                    Cek
                  </Button>
                </>
              ) : null}
              <Input ref={i === lines.length - 1 && l.method === 'CASH' ? cashRef : undefined} aria-label={`Nominal ${PAYMENT_METHODS[l.method]}`} inputMode="decimal" className="w-36 text-right tabular" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} />
              <Button variant="ghost" size="sm" aria-label={`Hapus ${PAYMENT_METHODS[l.method]}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                ×
              </Button>
            </li>
          ))}
        </ul>
        {customer ? (
          <div className="rounded-card bg-surface-2 p-3 text-sm">
            <Checkbox
              id={`${uid}-bon`}
              label={`Sisa jadi bon ${customer.name}${preview?.customer ? ` (limit ${formatRupiah(preview.customer.creditLimit)}, terpakai ${formatRupiah(preview.customer.exposure)})` : ''}`}
              checked={credit}
              onChange={(e) => {
                setCredit(e.target.checked);
                setCreditToken(null);
              }}
            />
            {credit && preview?.customer && due > 0 && Number(preview.customer.exposure) + due > Number(preview.customer.creditLimit) ? (
              <div className="mt-2 flex items-center gap-2">
                <span className="text-warning">Melewati limit — perlu PIN Kepala Toko.</span>
                {creditToken ? (
                  <span className="text-success">Disetujui</span>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => requestPin('CREDIT_LIMIT', formatRupiah(String(due)), setCreditToken)}>
                    Minta PIN
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
        <Button className="h-14 w-full text-lg" disabled={busy || !preview || (due > 0 && !credit)} onClick={submit}>
          {busy ? 'Menyimpan…' : due > 0 && credit ? `Simpan — bon ${formatRupiah(String(due))}` : 'Selesai & cetak struk'}
        </Button>
      </div>
    </Modal>
  );
}

// ── Return & exchange ──
type RetLine = { saleLineId: string; qty: string; condition: 'GOOD' | 'DAMAGED' };
export function ReturnDialog({
  open,
  ctx,
  device,
  cart,
  cartPreview,
  onClose,
  onDone,
  requestPin,
}: {
  open: boolean;
  ctx: PosContextDto;
  device: PosDevice;
  cart: { productId: string; uomCode: string; qty: string; discPct: string; overrideToken: string | null }[];
  cartPreview: SalePreviewDto | null;
  onClose: () => void;
  onDone: (r: PosReturnDto) => void;
  requestPin: (kind: OverrideKind, value: string, cb: (token: string) => void) => void;
}) {
  const uid = useId();
  const [no, setNo] = useState('');
  const [sale, setSale] = useState<SaleDto | null>(null);
  const [lines, setLines] = useState<RetLine[]>([]);
  const [method, setMethod] = useState<RefundMethod>('CASH');
  const [providerId, setProviderId] = useState('');
  const [reason, setReason] = useState('');
  const [exchange, setExchange] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reset = () => {
    setNo('');
    setSale(null);
    setLines([]);
    setMethod('CASH');
    setReason('');
    setExchange(false);
    setToken(null);
    setE(null);
  };
  const load = async () => {
    setE(null);
    try {
      const s = await posApi<SaleDto>(device, `/pos/sales/by-no/${encodeURIComponent(no.trim())}`);
      setSale(s);
      setLines(s.lines.filter((l) => Number(l.qty) > Number(l.qtyReturned)).map((l) => ({ saleLineId: l.id, qty: '0', condition: 'GOOD' })));
    } catch (x) {
      setE(err(x, 'Struk tidak ditemukan'));
    }
  };
  const value = sale
    ? lines.reduce((s, r) => {
        const l = sale.lines.find((x) => x.id === r.saleLineId)!;
        return s + Number(l.netPrice) * (Number(r.qty) || 0);
      }, 0) * (sale.pricesIncludeVat ? 1 : 1 + Number(sale.vatRate) / 100)
    : 0;
  const needsPin = value >= ctx.limits.returnPinFrom;
  const chosen = lines.filter((l) => Number(l.qty) > 0);
  const providers = sale ? ctx.providers.filter((p) => sale.payments.some((x) => x.provider === p.name)) : [];
  const submit = async () => {
    setE(null);
    setBusy(true);
    try {
      const r = await posApi<PosReturnDto>(device, '/pos/returns', {
        method: 'POST',
        body: {
          clientId: uuid(),
          saleId: sale!.id,
          lines: chosen,
          refundMethod: exchange ? 'CASH' : method,
          refundProviderId: method === 'ORIGINAL' ? providerId || providers[0]?.id || null : null,
          reason,
          overrideToken: token,
          exchange: exchange && cartPreview ? { lines: cart, payments: [], expectedTotal: cartPreview.total } : null,
        },
      });
      reset();
      onDone(r);
    } catch (x) {
      setE(err(x, 'Retur gagal'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Retur / tukar barang"
      wide
    >
      <div className="space-y-3">
        {e ? <Alert>{e}</Alert> : null}
        <form
          className="flex gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            void load();
          }}
        >
          <Input aria-label="Nomor struk" autoFocus placeholder="Scan / ketik nomor struk" className="font-mono" value={no} onChange={(x) => setNo(x.target.value.toUpperCase())} />
          <Button type="submit" variant="secondary">
            Cari struk
          </Button>
        </form>
        {sale ? (
          <>
            <p className="text-sm text-muted">
              {sale.docNo} · {sale.saleDate} · {formatRupiah(sale.total)} {sale.customer ? `· ${sale.customer.name}` : ''}
            </p>
            <ul className="divide-y divide-border rounded-card bg-surface-2">
              {lines.map((r, i) => {
                const l = sale.lines.find((x) => x.id === r.saleLineId)!;
                const max = Number(l.qty) - Number(l.qtyReturned);
                return (
                  <li key={r.saleLineId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1 text-sm">
                      {l.name} <span className="text-xs text-muted">· {formatQty(l.qty)} {l.uomCode} · sisa {formatQty(String(max))}</span>
                    </span>
                    <Input aria-label={`Qty retur ${l.name}`} inputMode="decimal" className="w-20 text-right" value={r.qty === '0' ? '' : r.qty} onChange={(x) => setLines((ls) => ls.map((y, j) => (j === i ? { ...y, qty: x.target.value || '0' } : y)))} />
                    <select aria-label={`Kondisi ${l.name}`} className="h-10 rounded-field border border-border bg-surface px-2 text-sm" value={r.condition} onChange={(x) => setLines((ls) => ls.map((y, j) => (j === i ? { ...y, condition: x.target.value as 'GOOD' | 'DAMAGED' } : y)))}>
                      <option value="GOOD">Bagus</option>
                      <option value="DAMAGED">Rusak/ED</option>
                    </select>
                  </li>
                );
              })}
            </ul>
            <Field label="Alasan retur" htmlFor={`${uid}-r`}>
              <Input id={`${uid}-r`} value={reason} onChange={(x) => setReason(x.target.value)} placeholder="mis. kemasan penyok, salah rasa" />
            </Field>
            {cart.length > 0 && cartPreview ? <Checkbox id={`${uid}-x`} label={`Tukar dengan belanjaan di keranjang (${formatRupiah(cartPreview.total)}) — sisa nilai retur dikembalikan tunai`} checked={exchange} onChange={(x) => setExchange(x.target.checked)} /> : null}
            {!exchange ? (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cara pengembalian">
                {(Object.keys(REFUND_METHODS) as RefundMethod[])
                  .filter((m) => (m !== 'CREDIT_NOTE' || Number(sale.creditAmount) > 0) && (m !== 'ORIGINAL' || providers.length > 0))
                  .map((m) => (
                    <Button key={m} variant={method === m ? 'primary' : 'secondary'} size="sm" aria-pressed={method === m} onClick={() => setMethod(m)}>
                      {REFUND_METHODS[m]}
                    </Button>
                  ))}
                {method === 'ORIGINAL' && providers.length > 1 ? (
                  <select aria-label="Penyedia pengembalian" className="h-9 rounded-field border border-border bg-surface px-2 text-sm" value={providerId} onChange={(x) => setProviderId(x.target.value)}>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            ) : null}
            <div className="flex items-center justify-between rounded-card bg-surface-2 px-3 py-2">
              <span className="text-sm">Nilai retur (perkiraan)</span>
              <span className="tabular font-medium">{formatRupiah(String(Math.round(value * 100) / 100))}</span>
            </div>
            {needsPin ? (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-warning">Retur ≥ {formatRupiah(String(ctx.limits.returnPinFrom))} perlu PIN Kepala Toko.</span>
                {token ? <span className="text-success">Disetujui</span> : <Button size="sm" variant="secondary" onClick={() => requestPin('RETURN', formatRupiah(String(Math.round(value))), setToken)}>Minta PIN</Button>}
              </div>
            ) : null}
            <Button className="w-full" disabled={busy || chosen.length === 0 || reason.trim().length < 3 || (needsPin && !token)} onClick={() => void submit()}>
              {exchange ? 'Simpan retur & tukar' : 'Simpan retur & cetak'}
            </Button>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

// ── Cash drop / petty cash / float ──
export async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error('Gambar tidak bisa dibaca'));
      i.src = url;
    });
    const scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CashDialog({ open, device, onClose, onDone, requestPin }: { open: boolean; device: PosDevice; onClose: () => void; onDone: (m: string) => void; requestPin: (kind: OverrideKind, value: string, cb: (token: string) => void) => void }) {
  const uid = useId();
  const [kind, setKind] = useState<CashMoveKind>('DROP');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<PettyCategory>('SUPPLIES');
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (overrideToken: string | null) => {
    setE(null);
    setBusy(true);
    try {
      await posApi(device, '/pos/cash-moves', { method: 'POST', body: { clientId: uuid(), kind, amount: String(num(amount)), category: kind === 'PETTY' ? category : null, notes: notes || null, photo, overrideToken } });
      setAmount('');
      setNotes('');
      setPhoto(null);
      onDone(`${CASH_MOVE_KINDS[kind]} ${formatRupiah(String(num(amount)))} tercatat.`);
    } catch (x) {
      setE(err(x, 'Gagal menyimpan'));
    } finally {
      setBusy(false);
    }
  };
  const submit = () => (kind === 'FLOAT_IN' ? void send(null) : requestPin(kind === 'DROP' ? 'CASH_DROP' : 'PETTY_CASH', formatRupiah(String(num(amount))), (t) => void send(t)));
  return (
    <Modal open={open} onClose={onClose} title="Uang laci">
      <div className="space-y-3">
        {e ? <Alert>{e}</Alert> : null}
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Jenis">
          {(Object.keys(CASH_MOVE_KINDS) as CashMoveKind[]).map((k) => (
            <Button key={k} size="sm" variant={kind === k ? 'primary' : 'secondary'} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {CASH_MOVE_KINDS[k]}
            </Button>
          ))}
        </div>
        <Field label="Nominal" htmlFor={`${uid}-a`}>
          <Input id={`${uid}-a`} inputMode="decimal" className="text-right tabular" value={amount} onChange={(x) => setAmount(x.target.value)} />
        </Field>
        {kind === 'PETTY' ? (
          <>
            <Field label="Jenis pengeluaran" htmlFor={`${uid}-c`}>
              <select id={`${uid}-c`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={category} onChange={(x) => setCategory(x.target.value as PettyCategory)}>
                {(Object.keys(PETTY_CATEGORIES) as PettyCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {PETTY_CATEGORIES[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Foto bukti" htmlFor={`${uid}-f`}>
              <input id={`${uid}-f`} type="file" accept="image/*" capture="environment" className="text-sm" onChange={(x) => void (x.target.files?.[0] ? compress(x.target.files[0]).then(setPhoto).catch((y: Error) => setE(y.message)) : setPhoto(null))} />
            </Field>
          </>
        ) : null}
        <Field label="Catatan" htmlFor={`${uid}-n`}>
          <Input id={`${uid}-n`} value={notes} onChange={(x) => setNotes(x.target.value)} />
        </Field>
        <Button className="w-full" disabled={busy || num(amount) <= 0 || (kind === 'PETTY' && !photo)} onClick={submit}>
          {kind === 'FLOAT_IN' ? 'Simpan' : 'Minta PIN & simpan'}
        </Button>
      </div>
    </Modal>
  );
}
