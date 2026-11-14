'use client';

import { PAYMENT_METHODS, PETTY_CATEGORIES, type DenominationCount, type OfflinePackDto, type OverrideKind, type PaymentMethod, type PettyCategory, type PosCatalogItem, type ProviderMethod, type SaleDto, type SyncEvent } from '@vantor/contracts';
type VoidRow = Extract<SyncEvent, { type: 'VOID' }>['voids'][number];
import { discountAuthority, parseWeighedBarcode, priceLines, receiptFigures, saleReceipt, weighedQty, receiptTotals, lineAmount, settlePayments, type PricedLine } from '@vantor/pos-core';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { VantorSymbol } from '@/components/brand';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Modal, Notice } from '@/components/kit';
import type { PosDevice } from '@/features/pos/api';
import { DenominationCounter, countTotal } from '@/features/pos/count';
import { SearchDialog, compress } from '@/features/pos/dialogs';
import { PrintArea, touchesCash, usePosDevices } from '@/features/pos/devices/use-devices';
import { beep } from '@/features/pos/devices/feedback';
import { CameraScan, cameraSupported } from '@/features/pos/devices/camera';
import { WeighDialog, weightUom } from '@/features/pos/devices/scale';
import { useDisplayFeed } from '@/features/pos/devices/display-feed';
import { simulator } from '@/features/pos/devices/simulator';
import { SimulatorPanel } from '@/features/pos/devices/simulator-panel';
import { CartFooter, CartTable, Icons, LastSale, PanelTabs, PayPanel, QtyPad, QuickGrid, ScanBar, ScanToast, TillActions, TillHeader, TotalsCard, type CartRow, type PanelTab, type PayMethodOption, type Toast } from '@/features/pos/till';
import { approve, enqueue, expectedCash, hoursLeft, jakartaToday, numbersLeft, refreshPack, signIn, signOut, start, takeNumber, updateState, useOffline, type LocalSession, type Snapshot } from '@/features/pos/offline/engine';
import { formatQty, formatRupiah } from '@/lib/format';

const uuid = () => crypto.randomUUID();
const msg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
type Line = { key: string; productId: string; uomCode: string; qty: string; discPct: string; weightSource: 'SCALE' | 'MANUAL' | 'BARCODE' | null };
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
  const text = off.syncing ? 'Menyinkronkan…' : off.online && off.queue.length === 0 ? 'Online' : `${off.online ? 'Online' : 'Offline'} · ${off.queue.length} menunggu kirim${left !== null ? ` · ${Math.floor(left)} jam` : ''}`;
  return (
    <span data-testid="sync-status" className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap ${tone}`}>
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
  const [dialog, setDialog] = useState<'search' | 'discount' | 'return' | 'cash' | 'close' | null>(null);
  const [tab, setTab] = useState<PanelTab>('quick');
  const [ask, setAsk] = useState<Ask>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [payErr, setPayErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
        soldByWeight: p.soldByWeight,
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
  const byId = useMemo(() => new Map(catalog.map((p) => [p.productId, p])), [catalog]);
  const quickItems = useMemo(() => (pack.quick?.productIds ?? []).map((id) => byId.get(id)).filter((p): p is PosCatalogItem => !!p), [pack, byId]);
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
  const focusScan = () => setTimeout(() => scanRef.current?.focus(), 0);
  // POS-R28: lines taken off the cart are recorded, offline too (sent in the signed queue).
  const [voids, setVoids] = useState<VoidRow[]>([]);
  const [paidInfo, setPaidInfo] = useState<{ total: string; paid: string; change: string } | null>(null);
  const [weigh, setWeigh] = useState<PosCatalogItem | null>(null);
  const [camera, setCamera] = useState(false);
  const voidOf = (l: Line, kind: 'LINE' | 'QTY', qty: number): VoidRow => {
    const pl = figures?.lines.filter((x) => !x.isBonus)[lines.indexOf(l)];
    const unit = pl ? Number(pl.amount) / Number(pl.qty) : Number(pack.snapshot.prices[`${l.productId}|${l.uomCode}`] ?? 0);
    return { clientId: uuid(), kind, productId: l.productId, uomCode: l.uomCode, qty: String(qty), amount: (unit * qty).toFixed(2), lines: 1, occurredAt: new Date().toISOString() };
  };
  const add = (p: PosCatalogItem, uom: string, qty = 1, weightSource: Line['weightSource'] = null) => {
    if (p.soldByWeight && !weightSource) return setWeigh(p);
    if (!p.uoms.find((u) => u.code === uom)?.price) {
      beep(false);
      return setToast({ tone: 'error', text: `Harga ${p.code} (${uom}) belum ada di paket offline` });
    }
    beep(true);
    setPaidInfo(null);
    setLines((ls) => {
      const i = weightSource ? -1 : ls.findIndex((l) => l.productId === p.productId && l.uomCode === uom && Number(l.discPct) === 0 && !l.weightSource);
      const now = i >= 0 ? Number(ls[i]!.qty) + qty : qty;
      setToast({
        tone: 'ok',
        text: (
          <>
            <b className="font-semibold">{p.name}</b> ditambahkan · {weightSource ? `${formatQty(String(qty))} kg` : `sekarang ${formatQty(String(now))} ${uom}`}
          </>
        ),
      });
      if (i >= 0) {
        setSel(i);
        return ls.map((l, j) => (j === i ? { ...l, qty: String(now) } : l));
      }
      setSel(ls.length);
      return [...ls, { key: uuid(), productId: p.productId, uomCode: uom, qty: String(qty), discPct: '0', weightSource }];
    });
  };
  const remove = (i: number) => {
    const l = lines[i];
    if (l) setVoids((v) => [...v, voidOf(l, 'LINE', Number(l.qty))]);
    setLines((ls) => ls.filter((_, j) => j !== i));
    setSel((x) => Math.max(0, Math.min(x, lines.length - 2)));
  };
  const step = (i: number, d: number) => {
    const l = lines[i];
    if (!l) return;
    const q = Number(l.qty) + d;
    if (q <= 0) return remove(i);
    if (d < 0) setVoids((v) => [...v, voidOf(l, 'QTY', -d)]);
    setSel(i);
    setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: String(q) } : x)));
  };
  const reset = () => {
    setLines([]);
    setVoids([]);
    setTab('quick');
  };
  const cancel = () => {
    if (lines.length) {
      const all = [...voids, { clientId: uuid(), kind: 'CART' as const, productId: null, uomCode: null, qty: '0', amount: figures?.total ?? '0', lines: lines.length, occurredAt: new Date().toISOString() }];
      void enqueue({ type: 'VOID', clientId: uuid(), sessionId: s.id, voids: all }, `Batal keranjang (${lines.length} baris)`).catch(() => undefined);
    }
    reset();
  };
  const requestApproval = (kind: OverrideKind, value: string, clientId: string) => new Promise<Awaited<ReturnType<typeof approve>> | null>((resolve) => setAsk({ kind, value, clientId, resolve }));
  // Devices (ADR-029); a drawer opening offline goes into the signed queue like any event (POS-R24).
  const devices = usePosDevices(pack.terminal.deviceProfile, (reason, ref) => void enqueue({ type: 'DRAWER', clientId: uuid(), sessionId: s.id, drawer: { reason, ref, occurredAt: new Date().toISOString() } }, `Laci dibuka (${reason})`).catch(() => undefined));
  const print = async (sale: SaleDto, reprint = false) => {
    setLast(sale);
    const doc = saleReceipt(sale);
    const error = await devices.print(doc, { drawer: !reprint && touchesCash(sale) ? 'SALE' : null, ref: sale.docNo });
    if (error)
      setToast({
        tone: 'error',
        text: (
          <>
            Printer: {error}.{' '}
            <button type="button" className="font-medium underline" onClick={() => devices.browserPrint(doc)}>
              Cetak lewat browser
            </button>
          </>
        ),
      });
  };
  const scanCode = (raw: string) => {
    if (!raw) return;
    const m = /^(\d+(?:[.,]\d+)?)\*(.+)$/.exec(raw);
    const code = (m ? m[2]! : raw).trim();
    let weighed = null;
    try {
      weighed = parseWeighedBarcode(code, pack.weighed);
    } catch (x) {
      beep(false);
      return setToast({ tone: 'error', text: msg(x, 'Barcode timbang rusak') });
    }
    if (weighed) {
      const hit = byCode.get(weighed.plu);
      if (!hit) {
        beep(false);
        return setToast({ tone: 'error', text: `PLU ${weighed.plu} tidak terdaftar` });
      }
      const uom = weightUom(hit.p);
      return add(hit.p, uom, weighedQty(weighed, Number(hit.p.uoms.find((u) => u.code === uom)?.price ?? 0)), 'BARCODE');
    }
    const hit = byCode.get(code) ?? byCode.get(code.toUpperCase());
    if (!hit) {
      beep(false);
      setToast({ tone: 'error', text: `Barcode/kode ${code} tidak ada di paket offline` });
    } else add(hit.p, hit.uom, m ? Number(m[1]!.replace(',', '.')) : 1);
  };
  const onScan = () => {
    scanCode(scan.trim());
    setScan('');
  };
  const canPay = !!figures;

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (dialog || ask) return;
      const map: Record<string, () => void> = {
        F2: () => setDialog('search'),
        F4: () => lines.length && setTab('numpad'),
        F8: () => lines.length && setDialog('discount'),
        F10: () => canPay && setTab('pay'),
        Escape: () => (tab !== 'quick' ? setTab('quick') : lines.length && remove(sel)),
        ArrowUp: () => setSel((x) => Math.max(0, x - 1)),
        ArrowDown: () => setSel((x) => Math.min(lines.length - 1, x + 1)),
      };
      const fn = map[ev.key];
      if (fn) {
        ev.preventDefault();
        fn();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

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
      lines: lines.map(({ productId, uomCode, qty, discPct, weightSource }) => ({ productId, uomCode, qty, discPct, weightSource })),
      priced: withIds.map((l) => ({ id: l.id, productId: l.productId, uomCode: l.uomCode, qty: l.qty, discPct: l.discPct, listPrice: l.listPrice, promoPct: l.promoPct, netPrice: l.netPrice, amount: l.amount, isBonus: l.isBonus, promotionId: l.promotionId })),
      payments,
      total: figures.total,
      voids,
    };
    await enqueue(ev, `Struk ${no} · ${formatRupiah(figures.total)}`, approval);
    const sale = localSale(pack, me, s, clientId, no, withIds, figures, payments, result.change);
    await updateState((st) => ({ ...st, sales: [sale, ...st.sales], session: st.session ? { ...st.session, cashNet: st.session.cashNet + Number(result.cashNet), sales: st.session.sales + 1, salesTotal: st.session.salesTotal + Number(figures.total) } : st.session }));
    reset();
    setPaidInfo({ total: figures.total, paid: payments.reduce((t, p) => t + Number(p.amount), 0).toFixed(2), change: result.change });
    setToast({ tone: 'ok', text: `${no} · ${formatRupiah(figures.total)}${Number(result.change) > 0 ? ` · kembali ${formatRupiah(result.change)}` : ''} · tersimpan offline` });
    void print(sale);
    focusScan();
  };

  const rows: CartRow[] = figures
    ? figures.lines.map((l) => ({ key: `${l.key}-${l.isBonus}`, name: l.name, code: l.code, uom: l.uomCode, qty: l.qty, listPrice: l.listPrice, netPrice: l.netPrice, amount: l.amount, promo: l.isBonus ? (l.promotion?.name ?? null) : l.promotion && Number(l.promoPct) > 0 ? `Promo −${Number(l.promoPct)}%` : (l.promotion?.name ?? null), discPct: Number(l.discPct), isBonus: l.isBonus }))
    : lines.map((l) => {
        const p = byId.get(l.productId);
        return { key: l.key, name: p?.name ?? '…', code: p?.code ?? '', uom: l.uomCode, qty: l.qty, listPrice: null, netPrice: null, amount: null, promo: null, discPct: Number(l.discPct), isBonus: false };
      });
  const options: PayMethodOption[] = [{ method: 'CASH', label: 'Tunai', sub: 'kembalian', providerId: null }, ...pack.providers.map((p) => ({ method: p.method as PaymentMethod, label: PAYMENT_METHODS[p.method], sub: p.name, providerId: p.id }))];
  const expected = expectedCash(s);
  // Customer display: a second window on this PC keeps working offline (BroadcastChannel).
  useDisplayFeed(pack.terminal.deviceProfile.display.kind, { terminalId: pack.terminal.id, token: '', code: pack.terminal.code }, {
    state: lines.length ? (tab === 'pay' ? 'PAY' : 'CART') : paidInfo ? 'PAID' : 'IDLE',
    store: pack.terminal.branch.name,
    lines: lines.length ? rows.map((r) => ({ name: r.name, qty: r.qty, uom: r.uom, amount: r.amount ?? '0', note: r.promo, isBonus: r.isBonus })) : [],
    saving: figures?.discountAmount ?? '0',
    total: lines.length ? (figures?.total ?? '0') : (paidInfo?.total ?? '0'),
    paid: paidInfo?.paid ?? null,
    change: paidInfo?.change ?? null,
    message: null,
    at: '',
  });
  return (
    <>
      <main className="flex h-dvh flex-col gap-3 bg-background p-3 print:hidden">
        <TillHeader
          title={`${pack.terminal.name} · ${pack.terminal.branch.name}`}
          sub={
            <>
              Terminal <span className="font-mono">{pack.terminal.code}</span> · {s.docNo ? <span className="font-mono">{s.docNo}</span> : 'sesi offline'} · sisa nomor {numbersLeft()}
            </>
          }
          stats={[
            { label: 'Struk sesi ini', value: `${s.sales} · ${formatRupiah(String(s.salesTotal))}` },
            { label: 'Laci seharusnya', value: formatRupiah(String(expected)) },
          ]}
          status={<SyncStatus off={off} />}
          person={me.fullName}
          actions={[
            { label: 'Retur', icon: Icons.ret, onClick: () => setDialog('return') },
            { label: 'Uang laci', icon: Icons.cash, onClick: () => setDialog('cash') },
            { label: 'Tutup sesi', icon: Icons.power, onClick: () => setDialog('close') },
            ...(pack.terminal.deviceProfile.display.kind === 'WINDOW' ? [{ label: 'Layar pelanggan', icon: Icons.display, onClick: () => void window.open(`/pos/display?terminal=${pack.terminal.id}`, 'vantor-display', 'popup,width=1280,height=800'), iconOnly: true }] : []),
            { label: 'Kunci', icon: Icons.lock, onClick: signOut, iconOnly: true },
          ]}
        />
        {expected >= pack.limits.cashDropAt ? <Notice tone="danger">Uang di laci sudah {formatRupiah(String(expected))} — minta Kepala Toko mengambil ke brankas.</Notice> : null}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(400px,520px)]">
          <section aria-label="Keranjang" className="flex min-h-0 min-w-0 flex-col rounded-[20px] bg-surface">
            <ScanBar inputRef={scanRef} value={scan} onChange={setScan} onSubmit={onScan} onSearch={() => setDialog('search')} onCamera={cameraSupported() ? () => setCamera(true) : undefined} placeholder="Scan barcode atau ketik kode barang" />
            <ScanToast toast={toast} />
            <CartTable rows={rows} sel={sel} onSelect={setSel} onQty={step} onRemove={remove} empty="Scan barang untuk mulai (mode offline)." />
            <CartFooter items={lines.reduce((t, l) => t + Number(l.qty), 0)} lines={lines.length} />
          </section>
          <aside aria-label="Panel kasir" className="flex min-h-0 min-w-0 flex-col gap-3 overflow-auto">
            <div role="note" className="flex items-start gap-2.5 rounded-[20px] bg-warning-soft px-4 py-3 text-[13px] text-warning">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="mt-0.5 shrink-0">
                <path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01" />
              </svg>
              <span>Mode offline: QRIS dan kartu tetap bisa dengan nomor referensi. Bon, pelanggan grosir, voucher, retur tanpa struk, setoran dan pencairan butuh internet.</span>
            </div>
            <div className="flex min-h-[320px] flex-1 flex-col gap-3 rounded-[20px] bg-surface p-3">
              <PanelTabs tab={tab} onTab={setTab} payDisabled={!canPay} />
              {tab === 'quick' ? (
                <>
                  <QuickGrid items={quickItems} categories={pack.quick?.categories ?? []} onPick={(p) => (add(p, p.baseUom), focusScan())} />
                  <TillActions disabled={!lines.length} onQty={() => setTab('numpad')} onDiscount={() => setDialog('discount')} onRemove={() => remove(sel)} onCancel={cancel} />
                </>
              ) : tab === 'numpad' ? (
                <QtyPad
                  name={rows.filter((r) => !r.isBonus)[sel]?.name ?? null}
                  current={lines[sel]?.qty ?? null}
                  onApply={(q) => {
                    setLines((ls) => ls.map((l, j) => (j === sel ? { ...l, qty: q } : l)));
                    setTab('quick');
                    focusScan();
                  }}
                />
              ) : figures ? (
                <PayPanel
                  total={figures.total}
                  options={options}
                  edc={pack.terminal.deviceProfile.edc.kind === 'SIMULATOR' ? (method, amount) => simulator.charge(amount, PAYMENT_METHODS[method]) : undefined}
                  busy={busy}
                  error={payErr}
                  allowShort={false}
                  onBack={() => setTab('quick')}
                  onSubmit={async (p) => {
                    setPayErr(null);
                    setBusy(true);
                    try {
                      await pay(p.map((x) => ({ method: x.method as ProviderMethod | 'CASH', providerId: x.providerId, reference: x.reference, amount: Number(x.amount).toFixed(2) })));
                    } catch (x) {
                      setPayErr(msg(x, 'Transaksi gagal'));
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              ) : null}
            </div>
            {tab !== 'pay' ? (
              <TotalsCard
                gross={figures?.grossAmount ?? null}
                saving={figures?.discountAmount ?? null}
                subtotal={figures?.subtotal ?? null}
                subtotalLabel={pack.tax.pricesIncludeVat ? 'DPP' : 'Subtotal'}
                vatLabel={`PPN ${Number(pack.tax.vatRate)}%`}
                vat={figures?.vatAmount ?? null}
                total={figures?.total ?? '0'}
                error={priced && 'error' in priced ? (priced.error ?? null) : null}
                payDisabled={!canPay}
                onPay={() => setTab('pay')}
              />
            ) : null}
            {last ? <LastSale docNo={last.docNo} total={last.total} change={last.changeAmount} onReprint={() => void print(last, true)} /> : null}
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
          setToast({ tone: 'ok', text: m });
        }}
      />
      <CashDialog
        open={dialog === 'cash'}
        session={s}
        requestApproval={requestApproval}
        onClose={() => setDialog(null)}
        onDone={(m) => {
          setDialog(null);
          setToast({ tone: 'ok', text: m });
          void devices.openDrawer('CASH_MOVE', null);
        }}
      />
      <CloseDialog open={dialog === 'close'} session={s} pack={pack} onClose={() => setDialog(null)} />
      <ApproveDialog ask={ask} pack={pack} onDone={() => setAsk(null)} />
      <WeighDialog product={weigh} scale={pack.terminal.deviceProfile.scale.kind} baudRate={pack.terminal.deviceProfile.scale.baudRate} onClose={() => setWeigh(null)} onWeighed={(w) => (add(weigh!, w.uom, Number(w.qty), w.source), setWeigh(null), focusScan())} />
      <CameraScan open={camera} onClose={() => setCamera(false)} onCode={(c) => (setCamera(false), scanCode(c), focusScan())} />
      <PrintArea devices={devices} />
      <SimulatorPanel profile={pack.terminal.deviceProfile} />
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
