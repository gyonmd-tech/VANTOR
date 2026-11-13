'use client';

import { PAYMENT_METHODS, PETTY_CATEGORIES, type DenominationCount, type OfflinePackDto, type OverrideKind, type PettyCategory, type PosCatalogItem, type ProviderMethod, type SaleDto, type SyncEvent } from '@vantor/contracts';
import { discountAuthority, priceLines, receiptFigures, receiptTotals, lineAmount, settlePayments, type PricedLine } from '@vantor/pos-core';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { VantorSymbol } from '@/components/brand';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Modal, Notice } from '@/components/kit';
import type { PosDevice } from '@/features/pos/api';
import { DenominationCounter, countTotal } from '@/features/pos/count';
import { SearchDialog, compress } from '@/features/pos/dialogs';
import { Receipt } from '@/features/pos/receipt';
import { approve, enqueue, expectedCash, hoursLeft, jakartaToday, numbersLeft, refreshPack, signIn, signOut, start, takeNumber, updateState, useOffline, type LocalSession, type Snapshot } from '@/features/pos/offline/engine';
import { formatQty, formatRupiah } from '@/lib/format';

const uuid = () => crypto.randomUUID();
const msg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
type Line = { key: string; productId: string; uomCode: string; qty: string; discPct: string };
type Ask = { kind: OverrideKind; value: string; clientId: string; resolve: (a: Awaited<ReturnType<typeof approve>> | null) => void } | null;

/**
 * The register without internet (spec m7b B5, ADR-025/028): the same prices & rules (pos-core) on
 * the offline pack; every action is signed by the person who typed their PIN and queued for the
 * server. Bon, wholesale, vouchers, returns without a receipt, deposits & activation stay online.
 */
export function OfflineRegister({ device, onOnline }: { device: PosDevice; onOnline: (() => void) | null }) {
  const off = useOffline();
  useEffect(() => {
    void start(device);
  }, [device]);
  if (!off.ready) return <p className="p-6 text-sm text-muted">Menyiapkan mode offline…</p>;
  if (!off.pack)
    return (
      <Centered>
        <Alert>Perangkat ini belum punya paket offline. Sambungkan internet sekali agar kasir bisa berjalan tanpa internet.</Alert>
        <Button variant="secondary" onClick={() => void refreshPack()}>
          Coba ambil paket
        </Button>
      </Centered>
    );
  if ((hoursLeft(off.pack) ?? 0) <= 0)
    return (
      <Centered>
        <h1 className="text-xl font-medium">Kasir terkunci</h1>
        <p className="text-sm text-muted">Sudah lebih dari 24 jam tanpa sinkron (POS-R19). Sambungkan internet untuk melanjutkan — {off.queue.length} transaksi tersimpan dan akan terkirim otomatis.</p>
        <SyncStatus off={off} />
        <Button variant="secondary" onClick={() => void refreshPack()}>
          Sambungkan sekarang
        </Button>
      </Centered>
    );
  if (!off.signedIn) return <SignIn off={off} onOnline={onOnline} />;
  const me = off.pack.users.find((u) => u.id === off.signedIn)!;
  const s = off.state.session;
  if (!off.state.day || off.state.day.businessDate !== jakartaToday() || !s || s.cashierId !== me.id) return <Gate off={off} me={me} />;
  return <Till off={off} me={me} session={s} pack={off.pack} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-background p-4 print:hidden">
      <div className="mx-auto max-w-md space-y-4 py-16">{children}</div>
    </main>
  );
}

/** Online / Offline (n waiting, hours left) / Syncing — on every register screen. */
export function SyncStatus({ off }: { off: Snapshot }) {
  const left = hoursLeft(off.pack);
  const tone = off.syncing ? 'bg-info-soft text-info' : off.online && off.queue.length === 0 ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning';
  const text = off.syncing ? 'Menyinkronkan…' : off.online && off.queue.length === 0 ? 'Online' : `${off.online ? 'Online' : 'Offline'} · ${off.queue.length} menunggu kirim${left !== null ? ` · tersisa ${Math.floor(left)} jam` : ''}`;
  return (
    <span data-testid="sync-status" className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${tone}`}>
      <span aria-hidden className="size-2 rounded-full bg-current" />
      {text}
      {off.rejected ? ` · ${off.rejected} perlu dicek` : ''}
    </span>
  );
}

// ── Sign-in with the cashier PIN (Q4 C) ──
function SignIn({ off, onOnline }: { off: Snapshot; onOnline: (() => void) | null }) {
  const uid = useId();
  const people = off.pack!.users.filter((u) => u.canSell);
  const holder = off.state.session ? people.find((u) => u.id === off.state.session!.cashierId) : null;
  const [who, setWho] = useState(holder?.id ?? people[0]?.id ?? '');
  const [pin, setPin] = useState('');
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Centered>
      <header className="flex items-center gap-3">
        <VantorSymbol height={22} />
        <div className="flex-1">
          <h1 className="text-xl font-medium">Masuk kasir (offline)</h1>
          <p className="text-sm text-muted">
            {off.pack!.terminal.name} · <span className="font-mono">{off.pack!.terminal.code}</span>
          </p>
        </div>
      </header>
      <SyncStatus off={off} />
      {holder ? <Notice tone="danger">Sesi laci {holder.fullName} masih berjalan di terminal ini. Kasir berikutnya bisa masuk setelah {holder.fullName} menutup sesinya (serah-terima).</Notice> : null}
      {e ? <Alert>{e}</Alert> : null}
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          setE(null);
          setBusy(true);
          try {
            await signIn(who, pin);
          } catch (x) {
            setE(msg(x, 'PIN salah'));
          } finally {
            setPin('');
            setBusy(false);
          }
        }}
      >
        <Field label="Kasir" htmlFor={`${uid}-u`}>
          <select id={`${uid}-u`} className="h-10 w-full rounded-field border border-border bg-surface px-3 text-sm" value={who} onChange={(x) => setWho(x.target.value)}>
            {people.map((u) => (
              <option key={u.id} value={u.id} disabled={!u.pin}>
                {u.fullName} ({u.username}){u.pin ? '' : ' — belum punya PIN'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="PIN kasir" htmlFor={`${uid}-p`}>
          <Input id={`${uid}-p`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} className="font-mono tracking-[0.4em]" value={pin} onChange={(x) => setPin(x.target.value.replace(/\D/g, ''))} />
        </Field>
        <Button type="submit" className="w-full" disabled={busy || pin.length !== 6 || !who}>
          {busy ? 'Memeriksa PIN…' : 'Masuk'}
        </Button>
      </form>
      {onOnline ? (
        <Button variant="ghost" onClick={onOnline}>
          Kembali ke mode online
        </Button>
      ) : null}
    </Centered>
  );
}

// ── Day & session offline ──
function Gate({ off, me }: { off: Snapshot; me: { id: string; fullName: string } }) {
  const [count, setCount] = useState<DenominationCount>({});
  const [e, setE] = useState<string | null>(null);
  const [z, setZ] = useState<string | null>(null);
  const today = jakartaToday();
  const day = off.state.day;
  const s = off.state.session;
  const act = async (fn: () => Promise<void>) => {
    setE(null);
    try {
      await fn();
    } catch (x) {
      setE(msg(x, 'Gagal'));
    }
  };
  const closeDay = () =>
    act(async () => {
      const ev: SyncEvent = { type: 'DAY_CLOSE', clientId: uuid(), dayId: day!.id };
      await enqueue(ev, `Tutup hari ${day!.businessDate}`);
      setZ(`Hari ${day!.businessDate} ditutup offline. Laporan Z lengkap tersedia di menu Toko setelah sinkron.`);
      await updateState((st) => ({ ...st, day: null }));
    });
  return (
    <Centered>
      <header className="flex items-center gap-3">
        <VantorSymbol height={22} />
        <div className="flex-1">
          <h1 className="text-xl font-medium">{off.pack!.terminal.name}</h1>
          <p className="text-sm text-muted">{me.fullName} · mode offline</p>
        </div>
        <Button variant="ghost" onClick={signOut}>
          Ganti kasir
        </Button>
      </header>
      <SyncStatus off={off} />
      {e ? <Alert>{e}</Alert> : null}
      {z ? <Notice>{z}</Notice> : null}
      {!day ? (
        <section className="space-y-3 rounded-panel bg-surface p-5">
          <h2 className="text-lg font-medium">Buka hari</h2>
          <Button
            onClick={() =>
              void act(async () => {
                const id = uuid();
                await enqueue({ type: 'DAY_OPEN', clientId: id, businessDate: today }, `Buka hari ${today}`);
                await updateState((st) => ({ ...st, day: { id, businessDate: today } }));
              })
            }
          >
            Buka hari {today}
          </Button>
        </section>
      ) : day.businessDate !== today ? (
        <section className="space-y-3 rounded-panel bg-surface p-5">
          <h2 className="text-lg font-medium">Hari {day.businessDate} belum ditutup</h2>
          {s ? <p className="text-sm text-muted">Tutup dulu sesi {s.cashierName}.</p> : <Button onClick={() => void closeDay()}>Tutup hari {day.businessDate}</Button>}
        </section>
      ) : s && s.cashierId !== me.id ? (
        <section className="space-y-2 rounded-panel bg-surface p-5">
          <h2 className="text-lg font-medium">Terminal dipakai {s.cashierName}</h2>
          <p className="text-sm text-muted">Serah-terima: {s.cashierName} masuk dengan PIN-nya dan menutup sesi (hitung laci), lalu Anda membuka sesi baru.</p>
          <Button variant="secondary" onClick={signOut}>
            Ganti kasir
          </Button>
        </section>
      ) : (
        <section className="space-y-3 rounded-panel bg-surface p-5">
          <h2 className="text-lg font-medium">Buka sesi laci</h2>
          <DenominationCounter idPrefix="off-open" value={count} onChange={setCount} />
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                void act(async () => {
                  const id = uuid();
                  const float = String(countTotal(count));
                  await enqueue({ type: 'SESSION_OPEN', clientId: id, dayId: day.id, count }, `Buka sesi ${me.fullName}`);
                  const session: LocalSession = { id, docNo: null, cashierId: me.id, cashierName: me.fullName, openedAt: new Date().toISOString(), openingFloat: float, baseCash: float, cashNet: 0, refunds: 0, drops: 0, petty: 0, floatIn: 0, sales: 0, salesTotal: 0 };
                  await updateState((st) => ({ ...st, session }));
                  setCount({});
                })
              }
            >
              Buka sesi · modal {formatRupiah(String(countTotal(count)))}
            </Button>
            <Button variant="ghost" onClick={() => void closeDay()}>
              Tutup hari
            </Button>
          </div>
        </section>
      )}
    </Centered>
  );
}

// ── The register offline ──
function Till({ off, me, session: s, pack }: { off: Snapshot; me: { id: string; fullName: string }; session: LocalSession; pack: OfflinePackDto }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [sel, setSel] = useState(0);
  const [scan, setScan] = useState('');
  const [dialog, setDialog] = useState<'search' | 'pay' | 'discount' | 'return' | 'cash' | 'close' | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [note, setNote] = useState<string | null>(null);
  const [e, setE] = useState<string | null>(null);
  const [last, setLast] = useState<SaleDto | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const products = useMemo(() => new Map(pack.products.map((p) => [p.id, p])), [pack]);
  const catalog: PosCatalogItem[] = useMemo(
    () =>
      pack.products.map((p) => ({
        productId: p.id,
        code: p.code,
        name: p.name,
        categoryId: p.categoryId,
        baseUom: p.baseUom,
        barcodes: p.barcodes,
        uoms: [{ code: p.baseUom, factor: '1' }, ...Object.entries(p.factors).map(([code, factor]) => ({ code, factor }))].map((u) => ({ ...u, price: pack.snapshot.prices[`${p.id}|${u.code}`] ?? null })),
      })),
    [pack],
  );
  const byCode = useMemo(() => {
    const m = new Map<string, { p: PosCatalogItem; uom: string }>();
    for (const p of catalog) {
      m.set(p.code.toUpperCase(), { p, uom: p.baseUom });
      for (const b of p.barcodes) m.set(b.code, { p, uom: b.uom });
    }
    return m;
  }, [catalog]);
  // POS-R17: the same pricing as the server, with the pack's prices & promos.
  const priced = useMemo(() => {
    if (!lines.length) return null;
    try {
      const pl = priceLines(lines, { product: (id) => products.get(id), price: (p, u) => pack.snapshot.prices[`${p}|${u}`] ?? null, promos: pack.snapshot.promos });
      return { lines: pl, ...receiptFigures(pl, pack.tax) };
    } catch (x) {
      return { error: msg(x, 'Harga tidak bisa dihitung') };
    }
  }, [lines, products, pack]);
  const figures = priced && 'lines' in priced ? priced : null;
  const add = (p: PosCatalogItem, uom: string, qty = 1) => {
    if (!p.uoms.find((u) => u.code === uom)?.price) return setE(`Harga ${p.code} (${uom}) belum ada di paket offline`);
    setE(null);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.productId && l.uomCode === uom && Number(l.discPct) === 0);
      if (i >= 0) {
        setSel(i);
        return ls.map((l, j) => (j === i ? { ...l, qty: String(Number(l.qty) + qty) } : l));
      }
      setSel(ls.length);
      return [...ls, { key: uuid(), productId: p.productId, uomCode: uom, qty: String(qty), discPct: '0' }];
    });
  };
  const requestApproval = (kind: OverrideKind, value: string, clientId: string) => new Promise<Awaited<ReturnType<typeof approve>> | null>((resolve) => setAsk({ kind, value, clientId, resolve }));
  const print = (sale: SaleDto) => {
    setLast(sale);
    setTimeout(() => window.print(), 80);
  };
  const focusScan = () => setTimeout(() => scanRef.current?.focus(), 0);

  const pay = async (payments: { method: ProviderMethod | 'CASH'; providerId: string | null; reference: string | null; amount: string }[]) => {
    if (!figures) return;
    const result = settlePayments(figures.total, payments, { allowCredit: false });
    const no = takeNumber();
    if (!no) throw new Error('Jatah nomor struk habis — sambungkan internet');
    const clientId = uuid();
    // One store-head approval covers every line above the cashier's limit (POS-R03).
    const needs = lines.some((l) => discountAuthority(l.discPct, { cashier: pack.limits.maxDiscountCashier, head: pack.limits.maxDiscountHead }) === 'PIN');
    // An approval is signed for this receipt's clientId, so it is asked at payment time.
    const approval = needs ? await requestApproval('DISCOUNT', `${Math.max(...lines.map((l) => Number(l.discPct)))}%`, clientId) : null;
    if (needs && !approval) throw new Error('Diskon di atas batas kasir perlu PIN Kepala Toko');
    const withIds = figures.lines.map((l) => ({ ...l, id: uuid() }));
    const ev: SyncEvent = {
      type: 'SALE',
      clientId,
      sessionId: s.id,
      docNo: no,
      lines: lines.map(({ productId, uomCode, qty, discPct }) => ({ productId, uomCode, qty, discPct })),
      priced: withIds.map((l) => ({ id: l.id, productId: l.productId, uomCode: l.uomCode, qty: l.qty, discPct: l.discPct, listPrice: l.listPrice, promoPct: l.promoPct, netPrice: l.netPrice, amount: l.amount, isBonus: l.isBonus, promotionId: l.promotionId })),
      payments,
      total: figures.total,
    };
    await enqueue(ev, `Struk ${no} · ${formatRupiah(figures.total)}`, approval);
    const sale = localSale(pack, me, s, clientId, no, withIds, figures, payments, result.change);
    await updateState((st) => ({ ...st, sales: [sale, ...st.sales], session: st.session ? { ...st.session, cashNet: st.session.cashNet + Number(result.cashNet), sales: st.session.sales + 1, salesTotal: st.session.salesTotal + Number(figures.total) } : st.session }));
    setLines([]);
    setDialog(null);
    setNote(`${no} · ${formatRupiah(figures.total)}${Number(result.change) > 0 ? ` · kembali ${formatRupiah(result.change)}` : ''} · tersimpan offline`);
    print(sale);
    focusScan();
  };

  const expected = expectedCash(s);
  return (
    <>
      <main className="flex h-dvh flex-col gap-3 bg-background p-3 print:hidden">
        <header className="flex flex-wrap items-center gap-3 rounded-panel bg-surface px-4 py-2">
          <VantorSymbol height={18} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              {pack.terminal.name} · <span className="font-mono text-xs">{s.docNo ?? 'sesi offline'}</span>
            </p>
            <p className="truncate text-xs text-muted">
              {me.fullName} · {s.sales} struk · {formatRupiah(String(s.salesTotal))} · sisa nomor {numbersLeft()}
            </p>
          </div>
          <SyncStatus off={off} />
          <Button variant="ghost" size="sm" onClick={() => setDialog('return')}>
            Retur
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDialog('cash')}>
            Uang laci
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setDialog('close')}>
            Tutup sesi
          </Button>
          <Button variant="ghost" size="sm" onClick={signOut}>
            Kunci
          </Button>
        </header>
        <Notice tone="danger">Mode offline: bon, pelanggan grosir, voucher, retur tanpa struk, setoran dan pencairan butuh internet.</Notice>
        {expected >= pack.limits.cashDropAt ? <Notice tone="danger">Uang di laci sudah {formatRupiah(String(expected))} — minta Kepala Toko mengambil ke brankas.</Notice> : null}
        {note ? <Notice>{note}</Notice> : null}
        {e ? <Alert>{e}</Alert> : null}
        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          <section className="flex min-h-0 flex-1 flex-col rounded-panel bg-surface">
            <form
              className="flex gap-2 border-b border-border p-3"
              onSubmit={(ev) => {
                ev.preventDefault();
                const raw = scan.trim();
                const m = /^(\d+(?:[.,]\d+)?)\*(.+)$/.exec(raw);
                const code = (m ? m[2]! : raw).trim();
                const hit = byCode.get(code) ?? byCode.get(code.toUpperCase());
                if (raw && !hit) setE(`Barcode/kode ${code} tidak ada di paket offline`);
                else if (hit) add(hit.p, hit.uom, m ? Number(m[1]!.replace(',', '.')) : 1);
                setScan('');
              }}
            >
              <Input ref={scanRef} autoFocus aria-label="Scan barcode" placeholder="Scan barcode / ketik kode (3*kode untuk qty 3)" className="h-12 text-lg" value={scan} onChange={(x) => setScan(x.target.value)} />
              <Button type="button" variant="secondary" onClick={() => setDialog('search')}>
                Cari
              </Button>
            </form>
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full text-sm">
                <tbody>
                  {(figures?.lines ?? []).map((l, i) => (
                    <tr key={`${l.key}-${l.isBonus}`} onClick={() => !l.isBonus && setSel(i)} className={!l.isBonus && i === sel ? 'bg-accent/30' : l.isBonus ? 'border-t border-border text-success' : 'border-t border-border'}>
                      <td className="px-3 py-2">
                        <span className="block font-medium">{l.name}</span>
                        <span className="block text-xs text-muted">
                          {l.uomCode}
                          {l.promotion ? ` · ${l.isBonus ? 'bonus' : 'promo'} ${l.promotion.name}` : ''}
                          {Number(l.discPct) > 0 ? ` · diskon ${Number(l.discPct)}%` : ''}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right tabular">{formatQty(l.qty)}</td>
                      <td className="px-3 py-2 text-right tabular font-medium">{l.isBonus ? 'gratis' : formatRupiah(l.amount)}</td>
                    </tr>
                  ))}
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-16 text-center text-muted">
                        Scan barang untuk mulai (mode offline).
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
          <aside className="flex w-full flex-col gap-3 lg:w-[360px]">
            {priced && 'error' in priced ? <Alert>{priced.error}</Alert> : null}
            <div className="rounded-panel bg-primary p-4 text-primary-foreground">
              <p className="text-sm opacity-80">Total</p>
              <p className="tabular text-4xl font-light" data-testid="till-total">
                {formatRupiah(figures?.total ?? '0')}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                disabled={!lines.length}
                onClick={() => {
                  const v = window.prompt('Qty');
                  if (v && Number(v.replace(',', '.')) > 0) setLines((ls) => ls.map((l, j) => (j === sel ? { ...l, qty: String(Number(v.replace(',', '.'))) } : l)));
                }}
              >
                Qty
              </Button>
              <Button variant="secondary" disabled={!lines.length} onClick={() => setDialog('discount')}>
                Diskon
              </Button>
              <Button variant="ghost" disabled={!lines.length} onClick={() => setLines((ls) => ls.filter((_, j) => j !== sel))}>
                Hapus baris
              </Button>
              <Button variant="ghost" disabled={!lines.length} onClick={() => setLines([])}>
                Batalkan
              </Button>
            </div>
            <Button className="h-16 text-lg" disabled={!figures} onClick={() => setDialog('pay')}>
              Bayar
            </Button>
            {last ? (
              <Button variant="ghost" onClick={() => window.print()}>
                Cetak ulang struk terakhir
              </Button>
            ) : null}
          </aside>
        </div>
      </main>
      <SearchDialog
        open={dialog === 'search'}
        catalog={catalog}
        onClose={() => setDialog(null)}
        onPick={(p, u) => {
          add(p, u);
          setDialog(null);
          focusScan();
        }}
      />
      <DiscountDialog
        open={dialog === 'discount'}
        pack={pack}
        onClose={() => setDialog(null)}
        onSave={(pct) => {
          setLines((ls) => ls.map((l, j) => (j === sel ? { ...l, discPct: pct } : l)));
          setDialog(null);
        }}
      />
      <PayDialog open={dialog === 'pay'} pack={pack} total={figures?.total ?? '0'} onClose={() => setDialog(null)} onPay={pay} />
      <ReturnDialog
        open={dialog === 'return'}
        off={off}
        me={me}
        session={s}
        pack={pack}
        requestApproval={requestApproval}
        onClose={() => setDialog(null)}
        onDone={(m) => {
          setDialog(null);
          setNote(m);
        }}
      />
      <CashDialog
        open={dialog === 'cash'}
        session={s}
        requestApproval={requestApproval}
        onClose={() => setDialog(null)}
        onDone={(m) => {
          setDialog(null);
          setNote(m);
        }}
      />
      <CloseDialog open={dialog === 'close'} session={s} pack={pack} onClose={() => setDialog(null)} />
      <ApproveDialog ask={ask} pack={pack} onDone={() => setAsk(null)} />
      {last ? (
        <div className="hidden print:block">
          <Receipt sale={last} />
        </div>
      ) : null}
    </>
  );
}

/** A receipt the register prints right away (same layout as online; marked offline by its number). */
function localSale(pack: OfflinePackDto, me: { id: string; fullName: string }, s: LocalSession, clientId: string, docNo: string, lines: (PricedLine & { id: string })[], f: ReturnType<typeof receiptFigures>, payments: { method: ProviderMethod | 'CASH'; providerId: string | null; reference: string | null; amount: string }[], change: string): SaleDto {
  return {
    id: clientId,
    docNo,
    clientId,
    terminal: { id: pack.terminal.id, code: pack.terminal.code, name: pack.terminal.name },
    branch: pack.terminal.branch,
    cashier: { id: me.id, fullName: me.fullName },
    customer: null,
    saleDate: jakartaToday(),
    occurredAt: new Date().toISOString(),
    lines: lines.map((l, i) => ({ key: l.key, productId: l.productId, code: l.code, name: l.name, uomCode: l.uomCode, qty: l.qty, listPrice: l.listPrice, promoPct: l.promoPct, discPct: l.discPct, netPrice: l.netPrice, amount: l.amount, isBonus: l.isBonus, promotion: l.promotion, id: l.id, lineNo: i + 1, qtyReturned: '0', factor: l.factor })),
    payments: payments.map((p) => ({ method: p.method, provider: p.providerId ? (pack.providers.find((x) => x.id === p.providerId)?.name ?? null) : null, reference: p.reference, amount: p.amount, voucherCode: null })),
    grossAmount: f.grossAmount,
    discountAmount: f.discountAmount,
    subtotal: f.subtotal,
    vatAmount: f.vatAmount,
    vatRate: pack.tax.vatRate,
    pricesIncludeVat: pack.tax.pricesIncludeVat,
    total: f.total,
    paidAmount: payments.reduce((t, p) => t + Number(p.amount), 0).toFixed(2),
    changeAmount: change,
    creditAmount: '0.00',
    returnedAmount: '0.00',
    receiptWidth: pack.terminal.receiptWidth,
    store: pack.store,
  };
}

function DiscountDialog({ open, pack, onClose, onSave }: { open: boolean; pack: OfflinePackDto; onClose: () => void; onSave: (pct: string) => void }) {
  const uid = useId();
  const [pct, setPct] = useState('');
  const v = Number(pct.replace(',', '.')) || 0;
  return (
    <Modal open={open} onClose={onClose} title="Diskon baris">
      <div className="space-y-3">
        <Field label="Diskon (%)" htmlFor={`${uid}-d`} hint={`Kasir s.d. ${pack.limits.maxDiscountCashier}% · dengan PIN Kepala Toko (diminta saat bayar) s.d. ${pack.limits.maxDiscountHead}%`}>
          <Input id={`${uid}-d`} autoFocus inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
        </Field>
        {v > pack.limits.maxDiscountHead ? <Alert>Melebihi batas Kepala Toko.</Alert> : null}
        <Button
          className="w-full"
          disabled={v > pack.limits.maxDiscountHead}
          onClick={() => {
            onSave(String(v));
            setPct('');
          }}
        >
          Terapkan
        </Button>
      </div>
    </Modal>
  );
}

type PayIn = { method: ProviderMethod | 'CASH'; providerId: string | null; reference: string | null; amount: string };
function PayDialog({ open, pack, total, onClose, onPay }: { open: boolean; pack: OfflinePackDto; total: string; onClose: () => void; onPay: (p: PayIn[]) => Promise<void> }) {
  const uid = useId();
  const [method, setMethod] = useState<ProviderMethod | 'CASH'>('CASH');
  const [cash, setCash] = useState('');
  const [ref, setRef] = useState('');
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const provider = pack.providers.find((p) => p.method === method) ?? null;
  const methods = ['CASH', ...new Set(pack.providers.map((p) => p.method))] as (ProviderMethod | 'CASH')[];
  return (
    <Modal open={open} onClose={onClose} title={`Bayar ${formatRupiah(total)} (offline)`}>
      <div className="space-y-3">
        {e ? <Alert>{e}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          {methods.map((m) => (
            <Button key={m} size="sm" variant={m === method ? 'primary' : 'secondary'} onClick={() => setMethod(m)}>
              {PAYMENT_METHODS[m]}
            </Button>
          ))}
        </div>
        {method === 'CASH' ? (
          <Field label="Uang diterima" htmlFor={`${uid}-c`}>
            <Input id={`${uid}-c`} autoFocus inputMode="numeric" value={cash} onChange={(x) => setCash(x.target.value.replace(/\D/g, ''))} />
          </Field>
        ) : (
          <Field label={`No. referensi ${provider?.name ?? ''} (dari mesin/aplikasi)`} htmlFor={`${uid}-r`} hint="Dicocokkan saat pencairan">
            <Input id={`${uid}-r`} autoFocus value={ref} onChange={(x) => setRef(x.target.value)} />
          </Field>
        )}
        <Button
          className="w-full"
          disabled={busy}
          onClick={async () => {
            setE(null);
            setBusy(true);
            try {
              await onPay(method === 'CASH' ? [{ method, providerId: null, reference: null, amount: (Number(cash) || 0).toFixed(2) }] : [{ method, providerId: provider?.id ?? null, reference: ref.trim() || null, amount: total }]);
              setCash('');
              setRef('');
            } catch (x) {
              setE(msg(x, 'Transaksi gagal'));
            } finally {
              setBusy(false);
            }
          }}
        >
          Simpan transaksi
        </Button>
      </div>
    </Modal>
  );
}

/** Returns of this terminal's receipts (Q5 B): cash or the original method, never a voucher offline. */
function ReturnDialog({ open, off, me, session: s, pack, requestApproval, onClose, onDone }: { open: boolean; off: Snapshot; me: { id: string; fullName: string }; session: LocalSession; pack: OfflinePackDto; requestApproval: (k: OverrideKind, v: string, c: string) => Promise<Awaited<ReturnType<typeof approve>> | null>; onClose: () => void; onDone: (m: string) => void }) {
  const uid = useId();
  const [no, setNo] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [cond, setCond] = useState<Record<string, 'GOOD' | 'DAMAGED'>>({});
  const [method, setMethod] = useState<'CASH' | 'ORIGINAL'>('CASH');
  const [ref, setRef] = useState('');
  const [reason, setReason] = useState('');
  const [e, setE] = useState<string | null>(null);
  const sale = [...off.state.sales, ...pack.receipts].find((x) => x.docNo.toUpperCase() === no.trim().toUpperCase()) ?? null;
  const left = (l: SaleDto['lines'][number]) => Number(l.qty) - Number(l.qtyReturned) - (off.state.returned[l.id] ?? 0);
  const chosen = sale ? sale.lines.filter((l) => !l.isBonus && Number(qty[l.id] || 0) > 0) : [];
  const total = sale ? receiptTotals(chosen.map((l) => lineAmount(l.netPrice, qty[l.id]!)), { vatRate: sale.vatRate, pricesIncludeVat: sale.pricesIncludeVat }).total : '0';
  const provider = sale?.payments.find((p) => p.method !== 'CASH');
  const providerId = provider ? (pack.providers.find((x) => x.name === provider.provider)?.id ?? null) : null;
  return (
    <Modal open={open} onClose={onClose} title="Retur (offline)" wide>
      <div className="space-y-3">
        <p className="text-sm text-muted">Hanya struk dari terminal ini (7 hari). Retur tanpa struk dan refund voucher butuh internet.</p>
        {e ? <Alert>{e}</Alert> : null}
        <Field label="Nomor struk" htmlFor={`${uid}-n`}>
          <Input id={`${uid}-n`} className="font-mono" value={no} onChange={(x) => setNo(x.target.value)} />
        </Field>
        {no && !sale ? <p className="text-sm text-muted">Struk tidak ada di perangkat ini.</p> : null}
        {sale
          ? sale.lines
              .filter((l) => !l.isBonus)
              .map((l) => (
                <div key={l.id} className="flex flex-wrap items-center gap-2 border-b border-border py-1 text-sm">
                  <span className="flex-1">
                    {l.name} · sisa {formatQty(String(left(l)))} {l.uomCode}
                  </span>
                  <Input aria-label={`Qty retur ${l.name}`} className="w-20" inputMode="decimal" value={qty[l.id] ?? ''} onChange={(x) => setQty({ ...qty, [l.id]: x.target.value })} />
                  <select aria-label={`Kondisi ${l.name}`} className="h-10 rounded-field border border-border bg-surface px-2" value={cond[l.id] ?? 'GOOD'} onChange={(x) => setCond({ ...cond, [l.id]: x.target.value as 'GOOD' | 'DAMAGED' })}>
                    <option value="GOOD">Bagus</option>
                    <option value="DAMAGED">Rusak/ED</option>
                  </select>
                </div>
              ))
          : null}
        {sale ? (
          <>
            <div className="flex gap-2">
              <Button size="sm" variant={method === 'CASH' ? 'primary' : 'secondary'} onClick={() => setMethod('CASH')}>
                Tunai
              </Button>
              <Button size="sm" variant={method === 'ORIGINAL' ? 'primary' : 'secondary'} disabled={!providerId} onClick={() => setMethod('ORIGINAL')}>
                Ke metode asal{provider?.provider ? ` (${provider.provider})` : ''}
              </Button>
            </div>
            {method === 'ORIGINAL' ? <Input aria-label="Referensi refund" placeholder="No. referensi refund" value={ref} onChange={(x) => setRef(x.target.value)} /> : null}
            <Input aria-label="Alasan retur" placeholder="Alasan retur" value={reason} onChange={(x) => setReason(x.target.value)} />
            <Button
              className="w-full"
              disabled={!chosen.length || reason.trim().length < 3}
              onClick={async () => {
                setE(null);
                try {
                  if (chosen.some((l) => Number(qty[l.id]) > left(l))) throw new Error('Qty retur melebihi sisa');
                  const docNo = takeNumber();
                  if (!docNo) throw new Error('Jatah nomor habis — sambungkan internet');
                  const clientId = uuid();
                  const approval = Number(total) >= pack.limits.returnPinFrom ? await requestApproval('RETURN', total, clientId) : null;
                  if (Number(total) >= pack.limits.returnPinFrom && !approval) throw new Error('Retur sebesar ini perlu PIN Kepala Toko');
                  await enqueue({ type: 'RETURN', clientId, sessionId: s.id, docNo, saleId: sale.id, lines: chosen.map((l) => ({ saleLineId: l.id, qty: qty[l.id]!, condition: cond[l.id] ?? 'GOOD' })), refundMethod: method, refundProviderId: method === 'ORIGINAL' ? providerId : null, refundReference: method === 'ORIGINAL' ? ref.trim() || null : null, reason: reason.trim(), exchange: null }, `Retur ${docNo} · ${formatRupiah(total)}`, approval);
                  await updateState((st) => ({
                    ...st,
                    returned: { ...st.returned, ...Object.fromEntries(chosen.map((l) => [l.id, (st.returned[l.id] ?? 0) + Number(qty[l.id])])) },
                    session: st.session && method === 'CASH' ? { ...st.session, refunds: st.session.refunds + Number(total) } : st.session,
                  }));
                  setNo('');
                  setQty({});
                  setReason('');
                  onDone(`Retur ${docNo} · ${formatRupiah(total)} ${method === 'CASH' ? 'dikembalikan tunai' : 'ke metode asal'} · oleh ${me.fullName}`);
                } catch (x) {
                  setE(msg(x, 'Retur gagal'));
                }
              }}
            >
              Simpan retur · {formatRupiah(total)}
            </Button>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

function CashDialog({ open, session: s, requestApproval, onClose, onDone }: { open: boolean; session: LocalSession; requestApproval: (k: OverrideKind, v: string, c: string) => Promise<Awaited<ReturnType<typeof approve>> | null>; onClose: () => void; onDone: (m: string) => void }) {
  const uid = useId();
  const [kind, setKind] = useState<'DROP' | 'PETTY' | 'FLOAT_IN'>('DROP');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<PettyCategory>('SUPPLIES');
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [e, setE] = useState<string | null>(null);
  return (
    <Modal open={open} onClose={onClose} title="Uang laci (offline)">
      <div className="space-y-3">
        {e ? <Alert>{e}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          {(['DROP', 'PETTY', 'FLOAT_IN'] as const).map((k) => (
            <Button key={k} size="sm" variant={k === kind ? 'primary' : 'secondary'} onClick={() => setKind(k)}>
              {k === 'DROP' ? 'Ambil ke brankas' : k === 'PETTY' ? 'Kas kecil' : 'Tambah modal'}
            </Button>
          ))}
        </div>
        <Field label="Jumlah" htmlFor={`${uid}-a`} hint={`Laci seharusnya ${formatRupiah(String(expectedCash(s)))}`}>
          <Input id={`${uid}-a`} inputMode="numeric" value={amount} onChange={(x) => setAmount(x.target.value.replace(/\D/g, ''))} />
        </Field>
        {kind === 'PETTY' ? (
          <>
            <select aria-label="Jenis pengeluaran" className="h-10 w-full rounded-field border border-border bg-surface px-3 text-sm" value={category} onChange={(x) => setCategory(x.target.value as PettyCategory)}>
              {Object.entries(PETTY_CATEGORIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <Input aria-label="Keterangan" placeholder="Keterangan" value={notes} onChange={(x) => setNotes(x.target.value)} />
            <input aria-label="Foto bukti" type="file" accept="image/*" capture="environment" onChange={async (x) => x.target.files?.[0] && setPhoto(await compress(x.target.files[0]))} />
          </>
        ) : null}
        <Button
          className="w-full"
          disabled={!(Number(amount) > 0) || (kind === 'PETTY' && !photo)}
          onClick={async () => {
            setE(null);
            try {
              const clientId = uuid();
              const a = Number(amount);
              const approval = kind === 'FLOAT_IN' ? null : await requestApproval(kind === 'DROP' ? 'CASH_DROP' : 'PETTY_CASH', String(a), clientId);
              if (kind !== 'FLOAT_IN' && !approval) throw new Error('Perlu PIN Kepala Toko');
              await enqueue({ type: 'CASH_MOVE', clientId, sessionId: s.id, kind, amount: a.toFixed(2), category: kind === 'PETTY' ? category : null, notes: notes.trim() || null, photo: kind === 'PETTY' ? photo : null }, `${kind === 'DROP' ? 'Ambil ke brankas' : kind === 'PETTY' ? 'Kas kecil' : 'Tambah modal'} ${formatRupiah(String(a))}`, approval);
              await updateState((st) => ({ ...st, session: st.session ? { ...st.session, drops: st.session.drops + (kind === 'DROP' ? a : 0), petty: st.session.petty + (kind === 'PETTY' ? a : 0), floatIn: st.session.floatIn + (kind === 'FLOAT_IN' ? a : 0) } : st.session }));
              setAmount('');
              setNotes('');
              setPhoto(null);
              onDone(`${kind === 'DROP' ? 'Uang diambil ke brankas' : kind === 'PETTY' ? 'Kas kecil dicatat' : 'Modal ditambah'} ${formatRupiah(String(a))} · tersimpan offline`);
            } catch (x) {
              setE(msg(x, 'Gagal'));
            }
          }}
        >
          Simpan
        </Button>
      </div>
    </Modal>
  );
}

function CloseDialog({ open, session: s, pack, onClose }: { open: boolean; session: LocalSession; pack: OfflinePackDto; onClose: () => void }) {
  const uid = useId();
  const [count, setCount] = useState<DenominationCount>({});
  const [note, setNote] = useState('');
  const [e, setE] = useState<string | null>(null);
  const counted = countTotal(count);
  const variance = counted - expectedCash(s);
  return (
    <Modal open={open} onClose={onClose} title="Tutup sesi — hitung laci (offline)" wide>
      <div className="space-y-3">
        <p className="text-sm text-muted">Hitung semua uang di laci. Jurnal sesi dibuat server setelah sinkron.</p>
        {e ? <Alert>{e}</Alert> : null}
        <DenominationCounter idPrefix="off-close" value={count} onChange={setCount} />
        <Field label="Catatan (wajib bila selisih besar)" htmlFor={`${uid}-n`}>
          <Input id={`${uid}-n`} value={note} onChange={(x) => setNote(x.target.value)} />
        </Field>
        <Button
          className="w-full"
          onClick={async () => {
            setE(null);
            try {
              if (Math.abs(variance) > pack.limits.drawerVarianceMax && note.trim().length < 3) throw new Error(`Selisih ${formatRupiah(String(variance))} di atas batas — tulis catatan`);
              await enqueue({ type: 'SESSION_CLOSE', clientId: uuid(), sessionId: s.id, count, note: note.trim() || null }, `Tutup sesi ${s.cashierName} · dihitung ${formatRupiah(String(counted))}`);
              await updateState((st) => ({ ...st, session: null }));
              setCount({});
              setNote('');
              signOut();
              onClose();
            } catch (x) {
              setE(msg(x, 'Gagal menutup sesi'));
            }
          }}
        >
          Tutup sesi · dihitung {formatRupiah(String(counted))}
        </Button>
      </div>
    </Modal>
  );
}

/** The store head's PIN on the register (offline approval, POS-R21). */
function ApproveDialog({ ask, pack, onDone }: { ask: Ask; pack: OfflinePackDto; onDone: () => void }) {
  const uid = useId();
  const heads = pack.users.filter((u) => u.canOverride && u.pin);
  const [who, setWho] = useState('');
  const [pin, setPin] = useState('');
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = (v: Awaited<ReturnType<typeof approve>> | null) => {
    ask?.resolve(v);
    setPin('');
    setE(null);
    onDone();
  };
  return (
    <Modal open={!!ask} onClose={() => close(null)} title={`PIN Kepala Toko — ${ask?.kind ?? ''} ${ask?.value ?? ''}`}>
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          if (!ask) return;
          setE(null);
          setBusy(true);
          try {
            close(await approve(who || heads[0]!.id, pin, ask.clientId, ask.kind, ask.value));
          } catch (x) {
            setE(msg(x, 'PIN salah'));
            setPin('');
          } finally {
            setBusy(false);
          }
        }}
      >
        {e ? <Alert>{e}</Alert> : null}
        <Field label="Penyetuju" htmlFor={`${uid}-w`}>
          <select id={`${uid}-w`} className="h-10 w-full rounded-field border border-border bg-surface px-3 text-sm" value={who || heads[0]?.id || ''} onChange={(x) => setWho(x.target.value)}>
            {heads.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} ({u.username})
              </option>
            ))}
          </select>
        </Field>
        <Field label="PIN" htmlFor={`${uid}-p`}>
          <Input id={`${uid}-p`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} className="font-mono tracking-[0.4em]" value={pin} onChange={(x) => setPin(x.target.value.replace(/\D/g, ''))} />
        </Field>
        <Button type="submit" className="w-full" disabled={busy || pin.length !== 6 || !heads.length}>
          {busy ? 'Memeriksa…' : 'Setujui'}
        </Button>
      </form>
    </Modal>
  );
}
