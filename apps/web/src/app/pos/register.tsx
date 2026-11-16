'use client';

import { PAYMENT_METHODS, PRINTER_KINDS, type DenominationCount, type OverrideKind, type PaymentMethod, type PosCatalogItem, type PosContextDto, type PosQuickItemsDto, type PosReturnDto, type PosSessionDto, type SaleDto, type SalePayment, type SalePreviewDto, type VoucherDto, type VoidIn, type ZReportDto } from '@vantor/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { VantorLogo, VantorSymbol } from '@/components/brand';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Checkbox, Modal, Notice } from '@/components/kit';
import { posApi, posKeys, setDevice, useCatalog, useDevice, usePosContext, type PosDevice } from '@/features/pos/api';
import { DenominationCounter, countTotal } from '@/features/pos/count';
import { CashDialog, CustomerDialog, PinDialog, ReturnDialog, SearchDialog } from '@/features/pos/dialogs';
import { CartFooter, CartTable, Icons, Key, LastSale, PanelTabs, PayPanel, QtyPad, QuickGrid, ScanBar, ScanToast, TillActions, TillHeader, TotalsCard, type CartRow, type PanelTab, type PayLineOut, type PayMethodOption, type Toast } from '@/features/pos/till';
import { PrintArea, touchesCash, usePosDevices } from '@/features/pos/devices/use-devices';
import { beep } from '@/features/pos/devices/feedback';
import { CameraScan, cameraSupported } from '@/features/pos/devices/camera';
import { WeighDialog, weightUom } from '@/features/pos/devices/scale';
import { useDisplayFeed } from '@/features/pos/devices/display-feed';
import { simulator } from '@/features/pos/devices/simulator';
import { DisplayPairDialog } from '@/features/pos/devices/display-pair';
import { SimulatorPanel } from '@/features/pos/devices/simulator-panel';
import { parseWeighedBarcode, returnReceipt, saleReceipt, weighedQty } from '@vantor/pos-core';
import { signOut, start, useOffline, wipe } from '@/features/pos/offline/engine';
import { registerPosWorker } from '@/features/pos/offline/sw';
import { OfflineRegister, SyncStatus } from './offline-register';
import { SessionSummary } from '@/features/pos/session-summary';
import { api, ApiError } from '@/lib/api';
import { formatQty, formatRupiah } from '@/lib/format';
import { P } from '@vantor/contracts';
import { useCan } from '@/features/auth/use-me';
import { AskAiPanel } from '@/features/assistant/panel';
import { WorkspaceGlyph } from '@/features/workspace/workspace';

const uuid = () => crypto.randomUUID();
const err = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
type Line = { key: string; productId: string; uomCode: string; qty: string; discPct: string; overrideToken: string | null; weightSource: 'SCALE' | 'MANUAL' | 'BARCODE' | null };
type Dialog = 'search' | 'customer' | 'return' | 'cash' | 'close' | 'discount' | 'display' | 'ask' | null;
type PinAsk = { kind: OverrideKind; value: string; cb: (token: string) => void } | null;

/**
 * /pos (spec m7 P2–P6): activation → day → drawer session → keyboard-first register.
 * Prices & promos are always the server's (POS-R08); the screen previews them as the cart changes.
 */
export function Register() {
  const device = useDevice();
  const ctx = usePosContext(device);
  const off = useOffline();
  const qc = useQueryClient();
  useEffect(() => {
    if (device) {
      void start(device);
      registerPosWorker();
    }
  }, [device]);
  if (!device) return <Activate />;
  // M7b (ADR-025/028): without internet, without a valid login, with events still waiting, or once a
  // cashier signed in with their PIN, the register runs on the offline pack.
  const netDown = !!ctx.error && !(ctx.error instanceof ApiError);
  const unauth = ctx.error instanceof ApiError && ctx.error.status === 401;
  const offline = off.ready && !!off.pack && (off.queue.length > 0 || !off.online || netDown || unauth || !!off.signedIn);
  if (offline)
    return (
      <OfflineRegister
        device={device}
        onOnline={
          off.online && off.queue.length === 0 && !unauth
            ? () => {
                signOut();
                void qc.invalidateQueries({ queryKey: posKeys.all });
              }
            : null
        }
      />
    );
  if (ctx.isLoading) return <p className="p-6 text-sm text-muted">Menghubungkan terminal…</p>;
  if (ctx.error) {
    const forbidden = ctx.error instanceof ApiError && ctx.error.status === 403;
    return (
      <Shell>
        <div className="mx-auto max-w-md space-y-3 py-16">
          <Alert>{ctx.error.message}</Alert>
          {forbidden ? (
            <Button variant="secondary" onClick={() => setDevice(null)}>
              Aktifkan ulang perangkat
            </Button>
          ) : null}
        </div>
      </Shell>
    );
  }
  const c = ctx.data!;
  if (!c.day || !c.session) return <Gate device={device} ctx={c} />;
  return <Till device={device} ctx={c} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="min-h-dvh bg-background p-3 print:hidden sm:p-4">{children}</main>;
}

// ── Activation (ADR-025 §3) ──
function Activate() {
  const uid = useId();
  const router = useRouter();
  const [terminalCode, setCode] = useState('');
  const [activationCode, setAct] = useState('');
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Shell>
      <div className="mx-auto max-w-sm space-y-5 py-16">
        <VantorLogo height={24} />
        <div className="space-y-1">
          <h1 className="text-2xl font-medium">Aktifkan perangkat kasir</h1>
          <p className="text-sm text-muted">Minta Kepala Toko membuat kode aktivasi di menu Toko › Terminal kasir. Perangkat ini lalu dikenali sebagai terminal tersebut.</p>
        </div>
        {e ? <Alert>{e}</Alert> : null}
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            setE(null);
            setBusy(true);
            try {
              const r = await api<{ terminalId: string; token: string; terminal: { code: string } }>('/pos/activate', { method: 'POST', body: { terminalCode, activationCode } });
              setDevice({ terminalId: r.terminalId, token: r.token, code: r.terminal.code });
            } catch (x) {
              // /pos opens without a session (M7b); activating a device still needs a login.
              if (x instanceof ApiError && x.status === 401) return router.push('/login?next=/pos');
              setE(err(x, 'Aktivasi gagal'));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Kode terminal" htmlFor={`${uid}-t`}>
            <Input id={`${uid}-t`} className="font-mono" placeholder="mis. TK-BKS-K1" value={terminalCode} onChange={(x) => setCode(x.target.value.toUpperCase())} />
          </Field>
          <Field label="Kode aktivasi" htmlFor={`${uid}-a`}>
            <Input id={`${uid}-a`} className="font-mono tracking-[0.3em]" maxLength={8} value={activationCode} onChange={(x) => setAct(x.target.value.toUpperCase())} />
          </Field>
          <Button type="submit" className="w-full" disabled={busy || terminalCode.length < 2 || activationCode.length !== 8}>
            Aktifkan
          </Button>
        </form>
        <Button variant="ghost" onClick={() => router.push('/dashboard')}>
          ← Kembali ke dashboard
        </Button>
      </div>
    </Shell>
  );
}

// ── Day & session gate ──
function Gate({ device, ctx }: { device: PosDevice; ctx: PosContextDto }) {
  const qc = useQueryClient();
  const off = useOffline();
  const router = useRouter();
  const [count, setCount] = useState<DenominationCount>({});
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [z, setZ] = useState<ZReportDto | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setE(null);
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: posKeys.all });
    } catch (x) {
      setE(err(x, 'Gagal'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell>
      <div className="mx-auto max-w-2xl space-y-5 py-8">
        <header className="flex items-center gap-3">
          <VantorSymbol height={22} />
          <div className="flex-1">
            <h1 className="text-xl font-medium">{ctx.terminal.name}</h1>
            <p className="text-sm text-muted">
              {ctx.store.name} · <span className="font-mono">{ctx.terminal.code}</span> · {ctx.cashier.fullName}
            </p>
          </div>
          <SyncStatus off={off} />
          <Button
            variant="ghost"
            disabled={off.queue.length > 0}
            title={off.queue.length > 0 ? 'Tunggu semua transaksi offline terkirim dulu' : undefined}
            onClick={() => {
              // Leaves this terminal on this device only (the terminal stays usable elsewhere with a new code).
              if (!window.confirm(`Lepas perangkat ini dari ${ctx.terminal.code} dan aktifkan dengan terminal lain? Anda perlu kode aktivasi baru dari Kepala Toko.`)) return;
              void wipe().then(() => setDevice(null));
            }}
          >
            Ganti terminal
          </Button>
          <Button variant="ghost" onClick={() => router.push('/dashboard')}>
            Keluar kasir
          </Button>
        </header>
        {e ? <Alert>{e}</Alert> : null}
        {e === 'Hari ini sudah ditutup di terminal ini' ? <Notice tone="danger">Terminal ini sudah dipakai dan ditutup hari ini. Pakai terminal lain: klik Ganti terminal, lalu masukkan kode terminal & kode aktivasi baru dari Kepala Toko (Toko › Terminal kasir).</Notice> : null}
        {z ? <ZPanel z={z} /> : null}
        {!ctx.day ? (
          <section className="space-y-3 rounded-panel bg-surface p-5">
            <h2 className="text-lg font-medium">Buka hari</h2>
            <p className="text-sm text-muted">Hari terminal belum dibuka. Setelah dibuka, setiap kasir membuka sesi lacinya sendiri.</p>
            <Button disabled={busy} onClick={() => void run(() => posApi(device, '/pos/days/open', { method: 'POST', body: { clientId: uuid() } }))}>
              Buka hari {new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'Asia/Jakarta' }).format(new Date())}
            </Button>
          </section>
        ) : ctx.otherSession ? (
          <section className="space-y-2 rounded-panel bg-surface p-5">
            <h2 className="text-lg font-medium">Terminal dipakai {ctx.otherSession.cashier}</h2>
            <p className="text-sm text-muted">Serah-terima: kasir tersebut menutup sesinya (hitung laci) dulu, lalu Anda membuka sesi baru di sini.</p>
          </section>
        ) : (
          <section className="space-y-3 rounded-panel bg-surface p-5">
            <h2 className="text-lg font-medium">Buka sesi laci</h2>
            <p className="text-sm text-muted">Hitung modal di laci per pecahan.</p>
            <DenominationCounter idPrefix="open" value={count} onChange={setCount} />
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void run(() => posApi(device, '/pos/sessions/open', { method: 'POST', body: { clientId: uuid(), count } }))}>
                Buka sesi · modal {formatRupiah(String(countTotal(count)))}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setZ(await posApi<ZReportDto>(device, '/pos/days/close', { method: 'POST' }));
                    setTimeout(() => window.print(), 60);
                  })
                }
              >
                Tutup hari (laporan Z)
              </Button>
            </div>
          </section>
        )}
      </div>
      {z ? (
        <div className="hidden print:block">
          <ZPrint z={z} width={ctx.terminal.receiptWidth} />
        </div>
      ) : null}
    </Shell>
  );
}

// ── The register (design canvas 13–14) ──
function Till({ device, ctx }: { device: PosDevice; ctx: PosContextDto }) {
  const qc = useQueryClient();
  const router = useRouter();
  const off = useOffline();
  const catalog = useCatalog(device);
  const quickQ = useQuery({ queryKey: posKeys.of('quick', { t: device.terminalId }), queryFn: () => posApi<PosQuickItemsDto>(device, '/pos/quick-items'), staleTime: 10 * 60_000 });
  const [lines, setLines] = useState<Line[]>([]);
  const [sel, setSel] = useState(0);
  const [customer, setCustomer] = useState<{ id: string; code: string; name: string } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const canAsk = useCan(P.assistant.use);
  const [tab, setTab] = useState<PanelTab>('quick');
  const [pinAsk, setPinAsk] = useState<PinAsk>(null);
  const [scan, setScan] = useState('');
  const [toast, setToast] = useState<Toast>(null);
  const [payErr, setPayErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ sale?: SaleDto; ret?: PosReturnDto } | null>(null);
  const [credit, setCredit] = useState(false);
  const [creditToken, setCreditToken] = useState<string | null>(null);
  const [vErr, setVErr] = useState<string | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const s = ctx.session!;

  // Live preview (debounced): server prices, promos, VAT (POS-R08).
  const key = JSON.stringify({ customerId: customer?.id ?? null, lines: lines.map((l) => ({ productId: l.productId, uomCode: l.uomCode, qty: l.qty, discPct: l.discPct })) });
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(key), 250);
    return () => clearTimeout(t);
  }, [key]);
  const pq = useQuery({
    queryKey: ['pos', 'preview', device.terminalId, debounced],
    queryFn: () => posApi<SalePreviewDto>(device, '/pos/sales/preview', { method: 'POST', body: JSON.parse(debounced) }),
    enabled: lines.length > 0 && debounced === key,
    retry: false,
  });
  const preview = lines.length > 0 && debounced === key ? (pq.data ?? null) : null;
  const previewErr = lines.length > 0 && pq.error ? err(pq.error, 'Gagal menghitung harga') : null;

  const byCode = useMemo(() => {
    const m = new Map<string, { p: PosCatalogItem; uom: string }>();
    for (const p of catalog.data ?? []) {
      m.set(p.code.toUpperCase(), { p, uom: p.baseUom });
      for (const b of p.barcodes) m.set(b.code, { p, uom: b.uom });
    }
    return m;
  }, [catalog.data]);
  const byId = useMemo(() => new Map((catalog.data ?? []).map((p) => [p.productId, p])), [catalog.data]);
  const quickItems = useMemo(() => (quickQ.data?.productIds ?? []).map((id) => byId.get(id)).filter((p): p is PosCatalogItem => !!p), [quickQ.data, byId]);

  const focusScan = () => setTimeout(() => scanRef.current?.focus(), 0);
  // POS-R28: what leaves the cart before payment is recorded (sent with the receipt, or on cancel).
  const [voids, setVoids] = useState<VoidIn[]>([]);
  const [paidInfo, setPaidInfo] = useState<{ total: string; paid: string; change: string } | null>(null);
  const [weigh, setWeigh] = useState<PosCatalogItem | null>(null);
  const [camera, setCamera] = useState(false);
  const voidOf = (l: Line, kind: 'LINE' | 'QTY', qty: number): VoidIn => {
    const pv = preview?.lines.filter((x) => !x.isBonus)[lines.indexOf(l)];
    const unit = pv ? Number(pv.amount) / Number(pv.qty) : Number(byId.get(l.productId)?.uoms.find((u) => u.code === l.uomCode)?.price ?? 0);
    return { clientId: uuid(), kind, productId: l.productId, uomCode: l.uomCode, qty: String(qty), amount: (unit * qty).toFixed(2), lines: 1, occurredAt: new Date().toISOString() };
  };
  const add = useCallback((p: PosCatalogItem, uom: string, qty = 1, weightSource: Line['weightSource'] = null) => {
    // Sold per kg and no weight yet → weigh first (spec m7c C7).
    if (p.soldByWeight && !weightSource) {
      setWeigh(p);
      return;
    }
    if (!p.uoms.find((u) => u.code === uom)?.price) {
      beep(false);
      setToast({ tone: 'error', text: `Harga ${p.code} (${uom}) belum ada` });
      return;
    }
    beep(true);
    setPaidInfo(null);
    setLines((ls) => {
      // Weighed lines stay separate (each weighing is its own line).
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
      return [...ls, { key: uuid(), productId: p.productId, uomCode: uom, qty: String(qty), discPct: '0', overrideToken: null, weightSource }];
    });
  }, []);
  const scanCode = (raw: string) => {
    if (!raw) return;
    // "3*CODE" = quantity 3.
    const m = /^(\d+(?:[.,]\d+)?)\*(.+)$/.exec(raw);
    const qty = m ? Number(m[1]!.replace(',', '.')) : 1;
    const code = (m ? m[2]! : raw).trim();
    // Weighed-item label (EAN-13 with the store's prefix, POS-R25).
    let weighed = null;
    try {
      weighed = parseWeighedBarcode(code, ctx.weighed);
    } catch (x) {
      beep(false);
      setToast({ tone: 'error', text: x instanceof Error ? x.message : 'Barcode timbang rusak' });
      return;
    }
    if (weighed) {
      const hit = byCode.get(weighed.plu);
      if (!hit) {
        beep(false);
        setToast({ tone: 'error', text: `PLU ${weighed.plu} tidak terdaftar di produk mana pun` });
        return;
      }
      const uom = weightUom(hit.p);
      const perKg = Number(hit.p.uoms.find((u) => u.code === uom)?.price ?? 0);
      return add(hit.p, uom, weighedQty(weighed, perKg), 'BARCODE');
    }
    const hit = byCode.get(code) ?? byCode.get(code.toUpperCase());
    if (!hit) {
      beep(false);
      // Maybe a product added after the catalog was cached: reload it for the next scan.
      setToast({ tone: 'error', text: `Barcode/kode ${code} tidak dikenal — katalog dimuat ulang, coba scan lagi` });
      void catalog.refetch();
    } else add(hit.p, hit.uom, qty);
  };
  const onScan = () => {
    scanCode(scan.trim());
    setScan('');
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
    setCustomer(null);
    setCredit(false);
    setCreditToken(null);
    setTab('quick');
  };
  /** The cashier gives up on this cart: its lines are a void too (POS-R28). */
  const cancel = () => {
    if (lines.length) {
      const all = [...voids, { clientId: uuid(), kind: 'CART' as const, productId: null, uomCode: null, qty: '0', amount: preview?.total ?? '0', lines: lines.length, occurredAt: new Date().toISOString() }];
      void posApi(device, '/pos/voids', { method: 'POST', body: { voids: all } }).catch(() => undefined);
    }
    reset();
  };
  const requestPin = (kind: OverrideKind, value: string, cb: (t: string) => void) => setPinAsk({ kind, value, cb });
  const canPay = lines.length > 0 && !!preview;

  // Keyboard-first (F2 cari, F4 qty, F6 pelanggan, F8 diskon, F10 bayar, Esc hapus baris / kembali).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (dialog || pinAsk) return;
      const map: Record<string, () => void> = {
        F2: () => setDialog('search'),
        F4: () => lines.length && setTab('numpad'),
        F6: () => setDialog('customer'),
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

  // Devices of this terminal (ADR-029): printer & drawer; every drawer opening is recorded (POS-R24).
  const devices = usePosDevices(ctx.terminal.deviceProfile, (reason, ref) => void posApi(device, '/pos/drawer-events', { method: 'POST', body: { reason, ref, occurredAt: new Date().toISOString() } }).catch(() => undefined));
  const print = async (r: { sale?: SaleDto; ret?: PosReturnDto }, reprint = false) => {
    setLast(r);
    const doc = r.ret ? returnReceipt(r.ret) : saleReceipt(r.sale!);
    const cash = !reprint && (r.sale ? touchesCash(r.sale) : r.ret?.refundMethod === 'CASH' || r.ret?.refundMethod === 'EXCHANGE');
    // POS-R23: the receipt is stored already; a printer problem only changes how it is printed.
    const error = await devices.print(doc, { drawer: cash ? (r.ret ? 'RETURN' : 'SALE') : null, ref: (r.sale ?? r.ret)!.docNo });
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
  const pay = async (payments: PayLineOut[]) => {
    if (!preview) return;
    setPayErr(null);
    setBusy(true);
    try {
      const sale = await posApi<SaleDto>(device, '/pos/sales', {
        method: 'POST',
        body: { clientId: uuid(), customerId: customer?.id ?? null, lines: lines.map(({ productId, uomCode, qty, discPct, overrideToken, weightSource }) => ({ productId, uomCode, qty, discPct, overrideToken, weightSource })), payments: payments as SalePayment[], credit, creditOverrideToken: creditToken, expectedTotal: preview.total, voids },
      });
      reset();
      setPaidInfo({ total: sale.total, paid: sale.paidAmount, change: sale.changeAmount });
      setToast({ tone: 'ok', text: `${sale.docNo} · ${formatRupiah(sale.total)}${Number(sale.changeAmount) > 0 ? ` · kembali ${formatRupiah(sale.changeAmount)}` : ''}` });
      void print({ sale });
      void qc.invalidateQueries({ queryKey: posKeys.of('context', { t: device.terminalId }) });
      focusScan();
    } catch (x) {
      if (x instanceof ApiError && x.problem.code === 'POS_PRICE_CONFLICT') void pq.refetch();
      setPayErr(err(x, 'Transaksi gagal'));
    } finally {
      setBusy(false);
    }
  };

  // Cart rows: the cashier's lines with the server's figures, then free goods.
  const priced = preview?.lines.filter((x) => !x.isBonus) ?? [];
  const rows: CartRow[] = [
    ...lines.map((l, i) => {
      const p = byId.get(l.productId);
      const pv = priced[i];
      return { key: l.key, name: p?.name ?? '…', code: p?.code ?? '', uom: l.uomCode, qty: l.qty, listPrice: pv?.listPrice ?? p?.uoms.find((u) => u.code === l.uomCode)?.price ?? null, netPrice: pv?.netPrice ?? null, amount: pv?.amount ?? null, promo: pv?.promotion && Number(pv.promoPct) > 0 ? `Promo −${Number(pv.promoPct)}%` : pv?.promotion ? pv.promotion.name : null, discPct: Number(l.discPct), isBonus: false };
    }),
    ...(preview?.lines.filter((x) => x.isBonus) ?? []).map((b) => ({ key: `bonus-${b.key}`, name: b.name, code: b.code, uom: b.uomCode, qty: b.qty, listPrice: null, netPrice: null, amount: '0', promo: b.promotion?.name ?? null, discPct: 0, isBonus: true })),
  ];
  const items = lines.reduce((t, l) => t + Number(l.qty), 0);
  const options: PayMethodOption[] = [
    { method: 'CASH', label: 'Tunai', sub: 'kembalian', providerId: null },
    ...ctx.providers.map((p) => ({ method: p.method as PaymentMethod, label: PAYMENT_METHODS[p.method], sub: p.name, providerId: p.id })),
    { method: 'VOUCHER', label: 'Voucher', sub: 'kode voucher', providerId: null },
  ];
  const lastSale = last?.sale ?? last?.ret?.exchangeSale ?? null;
  useDisplayFeed(ctx.terminal.deviceProfile.display.kind, device, {
    state: lines.length ? (tab === 'pay' ? 'PAY' : 'CART') : paidInfo ? 'PAID' : 'IDLE',
    store: ctx.store.name,
    lines: lines.length ? rows.map((r) => ({ name: r.name, qty: r.qty, uom: r.uom, amount: r.amount ?? '0', note: r.promo, isBonus: r.isBonus })) : [],
    saving: preview?.discountAmount ?? '0',
    total: lines.length ? (preview?.total ?? '0') : (paidInfo?.total ?? '0'),
    paid: paidInfo?.paid ?? null,
    change: paidInfo?.change ?? null,
    message: null,
    at: '',
  });
  const drawerHigh = Number(s.expectedCash) >= ctx.limits.cashDropAt;
  return (
    <>
      <main className="flex h-dvh flex-col gap-3 bg-background p-3 print:hidden">
        <TillHeader
          title={`${ctx.terminal.name} · ${ctx.store.name}`}
          sub={
            <>
              Terminal <span className="font-mono">{ctx.terminal.code}</span> · sesi <span className="font-mono">{s.docNo}</span>
            </>
          }
          stats={[
            { label: 'Struk sesi ini', value: `${s.totals.sales} · ${formatRupiah(s.totals.salesTotal)}` },
            { label: 'Laci seharusnya', value: formatRupiah(s.expectedCash) },
          ]}
          status={<SyncStatus off={off} />}
          person={ctx.cashier.fullName}
          actions={[
            { label: 'Retur', icon: Icons.ret, onClick: () => setDialog('return') },
            { label: 'Uang laci', icon: Icons.cash, onClick: () => setDialog('cash') },
            { label: 'Tutup sesi', icon: Icons.power, onClick: () => setDialog('close') },
            ...(ctx.terminal.deviceProfile.display.kind !== 'OFF' ? [{ label: 'Layar pelanggan', icon: Icons.display, onClick: () => (ctx.terminal.deviceProfile.display.kind === 'WINDOW' ? void window.open(`/pos/display?terminal=${device.terminalId}`, 'vantor-display', 'popup,width=1280,height=800') : setDialog('display')), iconOnly: true }] : []),
            ...(canAsk ? [{ label: 'Tanya AI', icon: <WorkspaceGlyph icon="chat" size={18} />, onClick: () => setDialog('ask'), iconOnly: true }] : []),
            { label: 'Keluar', icon: Icons.exit, onClick: () => router.push('/dashboard'), iconOnly: true },
          ]}
        />
        {!devices.paired ? (
          <Notice tone="danger">
            Printer {PRINTER_KINDS[ctx.terminal.deviceProfile.printer.kind]} belum dihubungkan di PC ini.{' '}
            <button type="button" className="font-medium underline" onClick={() => void devices.connect().then((n) => setToast({ tone: 'ok', text: `${n} terhubung` }), (x: unknown) => setToast({ tone: 'error', text: x instanceof Error ? x.message : 'Gagal menghubungkan' }))}>
              Hubungkan printer
            </button>
          </Notice>
        ) : null}
        {drawerHigh ? <Notice tone="danger">Uang di laci sudah {formatRupiah(s.expectedCash)} — minta Kepala Toko mengambil ke brankas (Uang laci › Ambil ke brankas).</Notice> : null}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(400px,520px)]">
          <section aria-label="Keranjang" className="flex min-h-0 min-w-0 flex-col rounded-[20px] bg-surface">
            <ScanBar inputRef={scanRef} value={scan} onChange={setScan} onSubmit={onScan} onSearch={() => setDialog('search')} onCamera={cameraSupported() ? () => setCamera(true) : undefined} disabled={!catalog.data} placeholder={catalog.data ? 'Scan barcode atau ketik kode barang' : 'Memuat katalog…'} />
            <ScanToast toast={toast} />
            <CartTable rows={rows} sel={sel} onSelect={setSel} onQty={step} onRemove={remove} empty="Scan barang, ketik kodenya, atau pilih dari Barang cepat di kanan." />
            <CartFooter items={items} lines={lines.length} />
          </section>
          <aside aria-label="Panel kasir" className="flex min-h-0 min-w-0 flex-col gap-3 overflow-auto">
            <button type="button" onClick={() => setDialog('customer')} className="flex items-center gap-3 rounded-[20px] bg-surface px-4 py-3 text-left">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-background">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 21a8 8 0 0 1 16 0" />
                </svg>
              </span>
              <span className="flex-1">
                <span className="block text-xs text-muted">Pelanggan</span>
                <span className="block text-[15px] font-medium">{customer ? `${customer.code} · ${customer.name}` : 'Umum — harga retail'}</span>
              </span>
              <span className="text-[13px] font-medium">
                Ganti <Key>F6</Key>
              </span>
            </button>
            <div className="flex min-h-[320px] flex-1 flex-col gap-3 rounded-[20px] bg-surface p-3">
              <PanelTabs tab={tab} onTab={setTab} payDisabled={!canPay} />
              {tab === 'quick' ? (
                <>
                  <QuickGrid items={quickItems} categories={quickQ.data?.categories ?? []} onPick={(p) => (add(p, p.baseUom), focusScan())} />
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
              ) : preview ? (
                <PayPanel
                  total={preview.total}
                  options={options}
                  edc={ctx.terminal.deviceProfile.edc.kind === 'SIMULATOR' ? (method, amount) => simulator.charge(amount, PAYMENT_METHODS[method]) : undefined}
                  busy={busy}
                  error={payErr ?? vErr}
                  allowShort={credit && !!customer}
                  onBack={() => setTab('quick')}
                  onSubmit={(p) => void pay(p)}
                  extra={({ due, line, setVoucher }) => (
                    <>
                      {line.method === 'VOUCHER' ? (
                        <div className="flex gap-2">
                          <Input aria-label="Kode voucher" placeholder="V-XXXX-XXXX-XXXX" className="font-mono" value={line.voucherCode} onChange={(e) => setVoucher(e.target.value.toUpperCase())} />
                          <Button
                            variant="secondary"
                            onClick={async () => {
                              setVErr(null);
                              try {
                                const v = await posApi<VoucherDto>(device, `/pos/vouchers/${encodeURIComponent(line.voucherCode)}`);
                                if (v.status !== 'ACTIVE') throw new Error(`Voucher ${v.status === 'USED' ? 'sudah terpakai' : 'kedaluwarsa'}`);
                                setVoucher(line.voucherCode, Math.min(Number(v.balance), due));
                              } catch (x) {
                                setVErr(x instanceof Error ? x.message : 'Voucher tidak valid');
                              }
                            }}
                          >
                            Cek
                          </Button>
                        </div>
                      ) : null}
                      {customer ? (
                        <div className="rounded-[14px] bg-background p-3 text-sm">
                          <Checkbox
                            id="pay-bon"
                            label={`Sisa jadi bon ${customer.name}${preview.customer ? ` (limit ${formatRupiah(preview.customer.creditLimit)}, terpakai ${formatRupiah(preview.customer.exposure)})` : ''}`}
                            checked={credit}
                            onChange={(e) => {
                              setCredit(e.target.checked);
                              setCreditToken(null);
                            }}
                          />
                          {credit && preview.customer && due > 0 && Number(preview.customer.exposure) + due > Number(preview.customer.creditLimit) ? (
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
                    </>
                  )}
                />
              ) : (
                <p className="py-8 text-center text-sm text-muted">Menghitung harga…</p>
              )}
            </div>
            {tab !== 'pay' ? (
              <TotalsCard
                gross={preview?.grossAmount ?? null}
                saving={preview?.discountAmount ?? null}
                subtotal={preview?.subtotal ?? null}
                subtotalLabel={ctx.tax.pricesIncludeVat ? 'DPP' : 'Subtotal'}
                vatLabel={`PPN ${Number(ctx.tax.vatRate)}%`}
                vat={preview?.vatAmount ?? null}
                total={preview?.total ?? '0'}
                error={previewErr}
                payDisabled={!canPay}
                onPay={() => setTab('pay')}
              />
            ) : null}
            {lastSale ? <LastSale docNo={lastSale.docNo} total={lastSale.total} change={lastSale.changeAmount} onReprint={() => void print(last!, true)} /> : null}
          </aside>
        </div>
      </main>

      <SearchDialog
        open={dialog === 'search'}
        catalog={catalog.data ?? []}
        onClose={() => {
          setDialog(null);
          focusScan();
        }}
        onPick={(p, u) => {
          add(p, u);
          setDialog(null);
          focusScan();
        }}
      />
      <CustomerDialog
        open={dialog === 'customer'}
        device={device}
        onClose={() => setDialog(null)}
        onPick={(c) => {
          setCustomer(c);
          setCredit(false);
          setCreditToken(null);
          setDialog(null);
          focusScan();
        }}
      />
      <DiscountDialog
        open={dialog === 'discount'}
        ctx={ctx}
        line={lines[sel]}
        name={rows.filter((r) => !r.isBonus)[sel]?.name ?? ''}
        onClose={() => setDialog(null)}
        requestPin={requestPin}
        onSave={(discPct, overrideToken) => {
          setLines((ls) => ls.map((l, j) => (j === sel ? { ...l, discPct, overrideToken } : l)));
          setDialog(null);
          focusScan();
        }}
      />
      <ReturnDialog
        open={dialog === 'return'}
        ctx={ctx}
        device={device}
        catalog={catalog.data ?? []}
        cart={lines.map(({ productId, uomCode, qty, discPct, overrideToken }) => ({ productId, uomCode, qty, discPct, overrideToken }))}
        cartPreview={preview}
        onClose={() => setDialog(null)}
        requestPin={requestPin}
        onDone={(r) => {
          setDialog(null);
          if (r.exchangeSale) reset();
          setToast({ tone: 'ok', text: `Retur ${r.docNo} · ${formatRupiah(r.total)}${r.voucher ? ` · voucher ${r.voucher.code}` : ''}` });
          void print({ ret: r });
          void qc.invalidateQueries({ queryKey: posKeys.of('context', { t: device.terminalId }) });
        }}
      />
      <CashDialog
        open={dialog === 'cash'}
        device={device}
        onClose={() => setDialog(null)}
        requestPin={requestPin}
        onDone={(m) => {
          setDialog(null);
          setToast({ tone: 'ok', text: m });
          void devices.openDrawer('CASH_MOVE', null);
          void qc.invalidateQueries({ queryKey: posKeys.of('context', { t: device.terminalId }) });
        }}
      />
      <CloseDialog open={dialog === 'close'} device={device} width={ctx.terminal.receiptWidth} onClose={() => setDialog(null)} onDone={() => void qc.invalidateQueries({ queryKey: posKeys.all })} />
      <PinDialog
        device={device}
        kind={pinAsk?.kind ?? null}
        value={pinAsk?.value}
        onClose={() => setPinAsk(null)}
        onGrant={(g) => {
          const cb = pinAsk?.cb;
          setPinAsk(null);
          cb?.(g.token);
        }}
      />
      <WeighDialog product={weigh} scale={ctx.terminal.deviceProfile.scale.kind} baudRate={ctx.terminal.deviceProfile.scale.baudRate} onClose={() => setWeigh(null)} onWeighed={(w) => (add(weigh!, w.uom, Number(w.qty), w.source), setWeigh(null), focusScan())} />
      <CameraScan open={camera} onClose={() => setCamera(false)} onCode={(c) => (setCamera(false), scanCode(c), focusScan())} />
      <DisplayPairDialog open={dialog === 'display'} device={device} onClose={() => setDialog(null)} />
      <AskAiPanel open={dialog === 'ask'} onClose={() => setDialog(null)} />
      <PrintArea devices={devices} />
      <SimulatorPanel profile={ctx.terminal.deviceProfile} />
    </>
  );
}

function Row({ l, r }: { l: string; r: string }) {
  return (
    <p className="flex justify-between gap-2">
      <span className="text-muted">{l}</span>
      <span className="tabular">{r}</span>
    </p>
  );
}

function DiscountDialog({ open, ctx, line, name, onClose, onSave, requestPin }: { open: boolean; ctx: PosContextDto; line?: Line; name: string; onClose: () => void; onSave: (pct: string, token: string | null) => void; requestPin: (kind: OverrideKind, value: string, cb: (t: string) => void) => void }) {
  const uid = useId();
  const [pct, setPct] = useState('');
  const v = Number(pct.replace(',', '.')) || 0;
  const over = v > ctx.limits.maxDiscountCashier;
  const tooHigh = v > ctx.limits.maxDiscountHead;
  return (
    <Modal open={open} onClose={onClose} title={`Diskon — ${name}`}>
      <div className="space-y-3">
        <Field label="Diskon (%)" htmlFor={`${uid}-d`} hint={`Kasir s.d. ${ctx.limits.maxDiscountCashier}% · dengan PIN Kepala Toko s.d. ${ctx.limits.maxDiscountHead}%`}>
          <Input id={`${uid}-d`} autoFocus inputMode="decimal" placeholder={line?.discPct} value={pct} onChange={(e) => setPct(e.target.value)} />
        </Field>
        {tooHigh ? <Alert>Melebihi batas Kepala Toko ({ctx.limits.maxDiscountHead}%).</Alert> : null}
        <Button
          className="w-full"
          disabled={tooHigh}
          onClick={() => {
            if (over) requestPin('DISCOUNT', `${v}%`, (t) => onSave(String(v), t));
            else onSave(String(v), null);
            setPct('');
          }}
        >
          {over ? 'Minta PIN & terapkan' : 'Terapkan'}
        </Button>
      </div>
    </Modal>
  );
}

function CloseDialog({ open, device, width, onClose, onDone }: { open: boolean; device: PosDevice; width: number; onClose: () => void; onDone: () => void }) {
  const uid = useId();
  const [count, setCount] = useState<DenominationCount>({});
  const [note, setNote] = useState('');
  const [e, setE] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<PosSessionDto | null>(null);
  return (
    <Modal
      open={open}
      onClose={() => {
        if (done) onDone();
        setDone(null);
        setCount({});
        onClose();
      }}
      title={done ? `Sesi ${done.docNo} ditutup` : 'Tutup sesi — hitung laci'}
      wide
    >
      {done ? (
        <div className="space-y-3">
          <SessionSummary s={done} />
          <div className="flex gap-2">
            <Button onClick={() => window.print()}>Cetak laporan sesi</Button>
            <Button
              variant="secondary"
              onClick={() => {
                onDone();
                setDone(null);
                onClose();
              }}
            >
              Selesai
            </Button>
          </div>
          <div className="hidden print:block">
            <SessionPrint s={done} width={width} />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">Hitung semua uang di laci tanpa melihat angka sistem. Selisih di atas batas wajib diberi catatan dan diverifikasi Kepala Toko.</p>
          {e ? <Alert>{e}</Alert> : null}
          <DenominationCounter idPrefix="close" value={count} onChange={setCount} />
          <Field label="Catatan (wajib bila selisih besar)" htmlFor={`${uid}-n`}>
            <Input id={`${uid}-n`} value={note} onChange={(x) => setNote(x.target.value)} />
          </Field>
          <Button
            className="w-full"
            disabled={busy}
            onClick={async () => {
              setE(null);
              setBusy(true);
              try {
                setDone(await posApi<PosSessionDto>(device, '/pos/sessions/close', { method: 'POST', body: { count, note: note || null } }));
                setNote('');
              } catch (x) {
                setE(err(x, 'Gagal menutup sesi'));
              } finally {
                setBusy(false);
              }
            }}
          >
            Tutup sesi · dihitung {formatRupiah(String(countTotal(count)))}
          </Button>
        </div>
      )}
    </Modal>
  );
}

function SessionPrint({ s, width }: { s: PosSessionDto; width: number }) {
  return (
    <div className="mx-auto bg-white p-2 font-mono text-[11px] text-black" style={{ width: `${width}mm` }}>
      <p className="text-center font-bold">LAPORAN SESI {s.docNo}</p>
      <p className="text-center">
        {s.terminal.code} · {s.cashier.fullName} · {s.businessDate}
      </p>
      <hr className="my-1 border-dashed border-black" />
      <SessionSummary s={s} />
    </div>
  );
}

function ZPanel({ z }: { z: ZReportDto }) {
  return (
    <section className="space-y-2 rounded-panel bg-surface p-5 text-sm">
      <h2 className="text-lg font-medium">
        Laporan Z · {z.terminal.code} · {z.businessDate}
      </h2>
      <Row l="Penjualan" r={`${z.totals.sales} struk · ${formatRupiah(z.totals.salesTotal)}`} />
      <Row l="Retur" r={`${z.totals.returns} · ${formatRupiah(z.totals.returnsTotal)}`} />
      {z.totals.byMethod.map((m) => (
        <Row key={`${m.method}-${m.provider}`} l={`${PAYMENT_METHODS[m.method]}${m.provider ? ` · ${m.provider}` : ''}`} r={formatRupiah(m.amount)} />
      ))}
      {z.sessions.map((x) => (
        <Row key={x.docNo} l={`${x.docNo} · ${x.cashier}`} r={`selisih ${formatRupiah(x.variance ?? '0')}`} />
      ))}
    </section>
  );
}

function ZPrint({ z, width }: { z: ZReportDto; width: number }) {
  return (
    <div className="mx-auto bg-white p-2 font-mono text-[11px] text-black" style={{ width: `${width}mm` }}>
      <ZPanel z={z} />
    </div>
  );
}
