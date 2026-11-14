'use client';

import { PAYMENT_METHODS, type PaymentMethod, type PosCatalogItem } from '@vantor/contracts';
import { useEffect, useId, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { VantorSymbol } from '@/components/brand';
import { Alert } from '@/components/ui';
import { formatQty, formatRupiah } from '@/lib/format';

/**
 * The register's working screen (design canvas 13–14): one layout for the online and the offline
 * register — header with the session's figures, scan bar & cart on the left, and on the right the
 * customer, a panel with quick items / numpad / payment, the total and the last receipt.
 */

const plain = (n: number | string) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(n));
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /[A-Za-z]/.test(w[0] ?? ''))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '•';

export function Key({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] font-normal text-foreground">{children}</span>;
}

// ── Header ──
export type HeaderAction = { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean; title?: string; iconOnly?: boolean };
export function TillHeader({ title, sub, stats, status, person, actions }: { title: string; sub: ReactNode; stats: { label: string; value: string }[]; status: ReactNode; person: string; actions: HeaderAction[] }) {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date()));
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  return (
    <header className="flex flex-wrap items-center gap-3 rounded-[20px] bg-surface py-2.5 pr-3 pl-4 lg:flex-nowrap">
      <VantorSymbol height={22} />
      <div className="flex min-w-0 shrink flex-col">
        <span className="truncate text-[15px] font-semibold">{title}</span>
        <span className="truncate text-xs text-muted">{sub}</span>
      </div>
      <div className="ml-2 hidden shrink-0 items-center gap-2 lg:flex">
        {stats.map((s) => (
          <span key={s.label} className="flex flex-col rounded-[14px] bg-background px-3 py-1.5">
            <span className="text-[11px] text-muted">{s.label}</span>
            <span className="tabular text-sm font-semibold">{s.value}</span>
          </span>
        ))}
      </div>
      <span className="flex-1" />
      {status}
      <span className="shrink-0 font-mono text-sm text-muted" aria-label="Jam">
        {now ?? ''}
      </span>
      {actions.map((a) => (
        <button key={a.label} type="button" disabled={a.disabled} title={a.title ?? a.label} aria-label={a.iconOnly ? a.label : undefined} onClick={a.onClick} className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-background text-sm font-medium whitespace-nowrap hover:bg-surface-2 disabled:opacity-50 ${a.iconOnly ? 'w-11 justify-center' : 'px-3.5'}`}>
          {a.icon}
          {a.iconOnly ? null : a.label}
        </button>
      ))}
      <span title={person} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-background p-1 2xl:pr-3">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary text-[13px] font-semibold text-primary-foreground">{initials(person)}</span>
        <span className="hidden text-sm font-medium 2xl:inline">{person}</span>
      </span>
    </header>
  );
}

const ico = (d: ReactNode) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
export const Icons = {
  ret: ico(
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
    </>,
  ),
  cash: ico(
    <>
      <rect x="3" y="7" width="18" height="12" rx="2" />
      <path d="M3 11h18M7 15h3" />
    </>,
  ),
  power: ico(<path d="M12 3v9M6.2 6.2a8 8 0 1 0 11.6 0" />),
  exit: ico(<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3" />),
  display: ico(
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>,
  ),
  lock: ico(
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>,
  ),
};

// ── Scan bar & feedback ──
export function ScanBar({ inputRef, value, onChange, onSubmit, onSearch, onCamera, disabled, placeholder }: { inputRef: RefObject<HTMLInputElement | null>; value: string; onChange: (v: string) => void; onSubmit: () => void; onSearch: () => void; onCamera?: () => void; disabled?: boolean; placeholder: string }) {
  const id = useId();
  return (
    <form
      className="flex items-center gap-2.5 p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <label htmlFor={id} className="flex h-[60px] flex-1 items-center gap-3 rounded-2xl border-2 border-foreground px-4 focus-within:ring-4 focus-within:ring-accent/40">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6v12M7 6v12M11 6v12M14 6v12M17 6v12M20 6v12" />
        </svg>
        <span className="sr-only">Scan barcode</span>
        <input ref={inputRef} id={id} aria-label="Scan barcode" autoFocus autoComplete="off" disabled={disabled} placeholder={placeholder} style={{ outline: 'none' }} className="min-w-0 flex-1 bg-transparent text-lg" value={value} onChange={(e) => onChange(e.target.value)} />
        <Key>3*kode</Key>
      </label>
      {onCamera ? (
        <button type="button" aria-label="Scan dengan kamera" title="Scan dengan kamera" onClick={onCamera} className="inline-flex h-[60px] w-[60px] items-center justify-center rounded-2xl border border-border bg-surface hover:border-foreground">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
        </button>
      ) : null}
      <button type="button" onClick={onSearch} className="inline-flex h-[60px] items-center gap-2.5 rounded-2xl border border-border bg-surface px-5 text-[15px] font-medium hover:border-foreground">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        Cari <Key>F2</Key>
      </button>
    </form>
  );
}

export type Toast = { tone: 'ok' | 'error'; text: ReactNode } | null;
export function ScanToast({ toast }: { toast: Toast }) {
  if (!toast) return null;
  if (toast.tone === 'error') return <div className="mx-3.5"><Alert>{toast.text}</Alert></div>;
  return (
    <div role="status" className="mx-3.5 flex items-center gap-2.5 rounded-[14px] bg-accent px-3.5 py-2.5 text-sm text-accent-foreground">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 6 9 17l-5-5" />
      </svg>
      <span className="flex-1">{toast.text}</span>
    </div>
  );
}

// ── Cart ──
export type CartRow = { key: string; name: string; code: string; uom: string; qty: string; listPrice: string | null; netPrice: string | null; amount: string | null; promo: string | null; discPct: number; isBonus: boolean; bonusOf?: string };
export function CartTable({ rows, sel, onSelect, onQty, onRemove, empty }: { rows: CartRow[]; sel: number; onSelect: (i: number) => void; onQty: (i: number, delta: number) => void; onRemove: (i: number) => void; empty: ReactNode }) {
  let n = 0;
  return (
    <div className="min-h-0 flex-1 overflow-auto px-3.5 pt-1.5">
      <table className="w-full border-collapse text-[15px]">
        <thead className="sticky top-0 bg-surface text-left text-xs text-muted">
          <tr>
            <th className="w-7 px-2 py-2.5 font-medium">#</th>
            <th className="px-2 py-2.5 font-medium">Barang</th>
            <th className="px-2 py-2.5 text-center font-medium">Qty</th>
            <th className="px-2 py-2.5 text-right font-medium">Harga</th>
            <th className="px-2 py-2.5 text-right font-medium">Jumlah</th>
            <th className="w-11 px-2 py-2.5">
              <span className="sr-only">Hapus</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            if (r.isBonus)
              return (
                <tr key={r.key} className="border-t border-surface-2 text-success">
                  <td className="px-2 py-3">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="8" width="18" height="13" rx="2" />
                      <path d="M12 8v13M3 12h18" />
                    </svg>
                  </td>
                  <td className="px-2 py-3">
                    <span className="block font-medium">{r.name}</span>
                    <span className="block text-xs">Bonus{r.promo ? ` · ${r.promo}` : ''}</span>
                  </td>
                  <td className="px-2 py-3 text-center font-semibold tabular">{formatQty(r.qty)}</td>
                  <td className="px-2 py-3 text-right">gratis</td>
                  <td className="px-2 py-3 text-right font-semibold">0</td>
                  <td />
                </tr>
              );
            const i = n++;
            const selected = i === sel;
            const promo = r.promo && r.listPrice && r.netPrice && Number(r.netPrice) < Number(r.listPrice);
            return (
              <tr key={r.key} aria-selected={selected} onClick={() => onSelect(i)} className={selected ? 'bg-background' : 'border-t border-surface-2'}>
                <td className={`px-2 py-3 text-muted ${selected ? 'rounded-l-xl' : ''}`}>{i + 1}</td>
                <td className="px-2 py-3">
                  <span className={`block ${selected ? 'font-semibold' : 'font-medium'}`}>{r.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    <span className="font-mono">{r.code}</span> · {r.uom}
                    {r.promo ? <span className="rounded-full bg-info-soft px-2 text-info">{r.promo}</span> : null}
                    {r.discPct > 0 ? <span className="rounded-full bg-warning-soft px-2 text-warning">diskon {r.discPct}%</span> : null}
                  </span>
                </td>
                <td className="px-2 py-3">
                  <div className="flex items-center justify-center gap-2">
                    <button type="button" aria-label={`Kurangi ${r.name}`} onClick={(e) => (e.stopPropagation(), onQty(i, -1))} className="h-10 w-10 rounded-xl border border-border bg-surface text-lg leading-none hover:border-foreground">
                      −
                    </button>
                    <span className="min-w-7 text-center text-[17px] font-semibold tabular">{formatQty(r.qty)}</span>
                    <button type="button" aria-label={`Tambah ${r.name}`} onClick={(e) => (e.stopPropagation(), onQty(i, 1))} className="h-10 w-10 rounded-xl border border-border bg-surface text-lg leading-none hover:border-foreground">
                      +
                    </button>
                  </div>
                </td>
                <td className="px-2 py-3 text-right tabular">
                  {promo ? <span className="block text-xs text-muted line-through">{plain(r.listPrice!)}</span> : null}
                  {r.netPrice ? plain(r.netPrice) : r.listPrice ? plain(r.listPrice) : '…'}
                </td>
                <td className="px-2 py-3 text-right font-semibold tabular">{r.amount ? plain(r.amount) : '…'}</td>
                <td className={`px-2 py-3 text-right ${selected ? 'rounded-r-xl' : ''}`}>
                  <button type="button" aria-label={`Hapus ${r.name}`} onClick={(e) => (e.stopPropagation(), onRemove(i))} className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-foreground">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </td>
              </tr>
            );
          })}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-3 py-20 text-center text-muted">
                {empty}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

export function CartFooter({ items, lines }: { items: number; lines: number }) {
  return (
    <footer className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-surface-2 px-3.5 py-3 text-[13px] text-muted">
      <span className="font-medium text-foreground">
        {plain(items)} barang · {lines} baris
      </span>
      <span className="flex-1" />
      {[
        ['F2', 'cari'],
        ['F4', 'qty'],
        ['F6', 'pelanggan'],
        ['F8', 'diskon'],
        ['F10', 'bayar'],
        ['Esc', 'hapus baris'],
      ].map(([k, l]) => (
        <span key={k}>
          <Key>{k}</Key> {l}
        </span>
      ))}
    </footer>
  );
}

// ── Right panel ──
export type PanelTab = 'quick' | 'numpad' | 'pay';
export function PanelTabs({ tab, onTab, payDisabled }: { tab: PanelTab; onTab: (t: PanelTab) => void; payDisabled?: boolean }) {
  return (
    <div role="tablist" aria-label="Panel kasir" className="flex gap-1 rounded-full bg-background p-1">
      {(
        [
          ['quick', 'Barang cepat'],
          ['numpad', 'Numpad'],
          ['pay', 'Bayar'],
        ] as const
      ).map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} disabled={k === 'pay' && payDisabled} onClick={() => onTab(k)} className={`h-11 flex-1 rounded-full text-sm font-medium disabled:opacity-40 ${tab === k ? 'bg-primary text-primary-foreground' : 'hover:bg-surface-2'}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function QuickGrid({ items, categories, onPick }: { items: PosCatalogItem[]; categories: { id: string; name: string }[]; onPick: (p: PosCatalogItem) => void }) {
  const [cat, setCat] = useState<string>('');
  const used = categories.filter((c) => items.some((p) => p.categoryId === c.id));
  const shown = (cat ? items.filter((p) => p.categoryId === cat) : items).slice(0, 12);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {[{ id: '', name: 'Terlaris' }, ...used].map((c) => (
          <button key={c.id || 'top'} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)} className={`h-9 rounded-full border px-3.5 text-[13px] font-medium ${cat === c.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface hover:border-foreground'}`}>
            {c.name}
          </button>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-3 gap-2 overflow-auto">
        {shown.map((p) => {
          const price = p.uoms.find((u) => u.code === p.baseUom)?.price;
          return (
            <button key={p.productId} type="button" aria-label={`Tambah ${p.name}`} onClick={() => onPick(p)} disabled={!price} className="flex min-h-[96px] flex-col gap-1.5 rounded-2xl border border-border bg-surface p-3 text-left hover:border-foreground disabled:opacity-40">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] bg-surface-2 text-[13px] font-semibold">{initials(p.name)}</span>
              <span className="line-clamp-2 text-sm leading-tight font-medium">{p.name}</span>
              <span className="text-[13px] text-muted">{price ? plain(price) : 'tanpa harga'}</span>
            </button>
          );
        })}
        {shown.length === 0 ? <p className="col-span-3 py-8 text-center text-sm text-muted">Belum ada barang di kategori ini.</p> : null}
      </div>
    </>
  );
}

/** Digits pad: `value` is a string of digits; "000" and backspace for cash amounts. */
export function Numpad({ value, onChange, keyClass = 'h-16' }: { value: string; onChange: (v: string) => void; keyClass?: string }) {
  const press = (k: string) => {
    if (k === 'back') return onChange(value.slice(0, -1));
    const next = (value + k).replace(/^0+(?=\d)/, '');
    if (next.length <= 12) onChange(next);
  };
  return (
    <div role="group" aria-label="Angka" className="grid grid-cols-3 gap-2">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0'].map((k) => (
        <button key={k} type="button" onClick={() => press(k)} className={`${keyClass} rounded-2xl bg-background text-2xl font-medium hover:bg-surface-2`}>
          {k}
        </button>
      ))}
      <button type="button" aria-label="Hapus angka" onClick={() => press('back')} className={`flex ${keyClass} items-center justify-center rounded-2xl bg-background hover:bg-surface-2`}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z" />
          <path d="m12 9 6 6M18 9l-6 6" />
        </svg>
      </button>
    </div>
  );
}

/** Numpad tab: set the selected line's quantity. */
export function QtyPad({ name, current, onApply }: { name: string | null; current: string | null; onApply: (qty: string) => void }) {
  const [v, setV] = useState('');
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 rounded-2xl border-2 border-foreground px-4 py-3">
        <span className="text-xs text-muted">{name ? `Qty untuk ${name}` : 'Pilih baris barang dulu'}</span>
        <output className="tabular text-3xl font-medium" aria-label="Qty baru">
          {v || current || '0'}
        </output>
      </div>
      <Numpad value={v} onChange={setV} />
      <button
        type="button"
        disabled={!name || !(Number(v) > 0)}
        onClick={() => {
          onApply(v);
          setV('');
        }}
        className="h-14 rounded-2xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-40"
      >
        Terapkan qty
      </button>
    </div>
  );
}

export function TillActions({ onQty, onDiscount, onRemove, onCancel, disabled }: { onQty: () => void; onDiscount: () => void; onRemove: () => void; onCancel: () => void; disabled: boolean }) {
  const cls = 'h-[52px] rounded-[14px] border border-border bg-surface text-sm font-medium hover:border-foreground disabled:opacity-40 [@media(max-height:900px)]:h-11';
  return (
    <div className="grid grid-cols-4 gap-2">
      <button type="button" disabled={disabled} onClick={onQty} className={cls}>
        Qty <Key>F4</Key>
      </button>
      <button type="button" disabled={disabled} onClick={onDiscount} className={cls}>
        Diskon <Key>F8</Key>
      </button>
      <button type="button" disabled={disabled} onClick={onRemove} className={cls}>
        Hapus <Key>Esc</Key>
      </button>
      <button type="button" disabled={disabled} onClick={onCancel} className="h-[52px] rounded-[14px] border border-danger-soft bg-danger-soft text-sm font-medium text-danger disabled:opacity-40 [@media(max-height:900px)]:h-11">
        Batalkan
      </button>
    </div>
  );
}

// ── Total & last receipt ──
export function TotalsCard({ gross, saving, subtotal, subtotalLabel, vatLabel, vat, total, onPay, payDisabled, error }: { gross: string | null; saving: string | null; subtotal: string | null; subtotalLabel: string; vatLabel: string; vat: string | null; total: string; onPay: () => void; payDisabled: boolean; error: string | null }) {
  return (
    <div className="flex flex-col gap-3.5 rounded-[20px] bg-primary p-[18px] text-primary-foreground [@media(max-height:900px)]:gap-2.5 [@media(max-height:900px)]:p-3.5">
      {error ? <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p> : null}
      <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-sm text-[#C7CBD4] [@media(max-height:900px)]:hidden">
        <span>Harga normal</span>
        <span className="text-right tabular">{gross ? plain(gross) : '–'}</span>
        <span>Hemat promo &amp; diskon</span>
        <span className="text-right text-accent tabular">{saving && Number(saving) > 0 ? `−${plain(saving)}` : '–'}</span>
        <span>{subtotalLabel}</span>
        <span className="text-right tabular">{subtotal ? plain(subtotal) : '–'}</span>
        <span>{vatLabel}</span>
        <span className="text-right tabular">{vat ? plain(vat) : '–'}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <span className="text-[15px] text-[#C7CBD4]">Total</span>
        <span data-testid="till-total" className="tabular text-[52px] leading-none font-light tracking-tight [@media(max-height:900px)]:text-[40px]">
          {formatRupiah(total)}
        </span>
      </div>
      <button type="button" disabled={payDisabled} onClick={onPay} className="flex h-[68px] items-center justify-center gap-3 rounded-[18px] bg-accent text-xl font-semibold text-accent-foreground disabled:opacity-40 [@media(max-height:900px)]:h-14">
        Bayar <span className="rounded-lg bg-black/10 px-2 py-0.5 font-mono text-[13px]">F10</span>
      </button>
    </div>
  );
}

export function LastSale({ docNo, total, change, onReprint }: { docNo: string; total: string; change: string; onReprint: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[20px] bg-surface px-4 py-3 text-[13px]">
      <span className="text-muted">Terakhir</span>
      <span className="font-mono">{docNo}</span>
      <span>
        {formatRupiah(total)}
        {Number(change) > 0 ? (
          <>
            {' '}
            · kembali <b className="font-semibold">{formatRupiah(change)}</b>
          </>
        ) : null}
      </span>
      <span className="flex-1" />
      <button type="button" onClick={onReprint} className="h-9 rounded-full border border-border bg-surface px-3 text-[13px] font-medium hover:border-foreground">
        Cetak ulang
      </button>
    </div>
  );
}

// ── Payment panel ──
export type PayMethodOption = { method: PaymentMethod; label: string; sub: string; providerId: string | null };
export type PayLineOut = { method: PaymentMethod; providerId: string | null; reference: string | null; amount: string; voucherCode: string | null };
type Line = { method: PaymentMethod; providerId: string | null; reference: string; amount: string; voucherCode: string };
const NEEDS_REF: PaymentMethod[] = ['QRIS', 'DEBIT', 'CREDIT_CARD', 'EWALLET', 'TRANSFER'];

/**
 * Payment in the right panel (canvas 14): methods, quick cash amounts, numpad, change, split
 * payments. `allowShort` (bon) lets the rest stay unpaid; `extra` renders what a method needs more
 * (voucher check, bon & credit PIN) in the online register.
 */
export type EdcAnswer = { status: 'APPROVED'; reference: string; card: string } | { status: 'DECLINED' | 'TIMEOUT'; message: string };
export function PayPanel({ total, options, busy, error, allowShort, extra, onSubmit, onBack, edc }: { total: string; options: PayMethodOption[]; busy: boolean; error: string | null; allowShort: boolean; edc?: (method: PaymentMethod, amount: string) => Promise<EdcAnswer>; extra?: (a: { due: number; line: { method: PaymentMethod; voucherCode: string }; setVoucher: (code: string, amount?: number) => void }) => ReactNode; onSubmit: (payments: PayLineOut[]) => void; onBack: () => void }) {
  const t = Number(total);
  const [done, setDone] = useState<Line[]>([]);
  const [edcBusy, setEdcBusy] = useState(false);
  const [edcMsg, setEdcMsg] = useState<string | null>(null);
  const [cur, setCur] = useState<Line>({ method: 'CASH', providerId: null, reference: '', amount: '', voucherCode: '' });
  const paidBefore = done.reduce((s, l) => s + Number(l.amount || 0), 0);
  const nonCashBefore = done.filter((l) => l.method !== 'CASH').reduce((s, l) => s + Number(l.amount || 0), 0);
  const due = Math.max(0, Math.round((t - paidBefore) * 100) / 100);
  const curAmount = Number(cur.amount || 0);
  const allLines = curAmount > 0 ? [...done, cur] : done;
  const paid = paidBefore + curAmount;
  const nonCash = nonCashBefore + (cur.method !== 'CASH' ? curAmount : 0);
  const cash = paid - nonCash;
  const change = Math.max(0, Math.round((cash - Math.max(0, t - nonCash)) * 100) / 100);
  const short = Math.max(0, Math.round((t - paid) * 100) / 100);
  const quick = useMemo(() => [due, Math.ceil(due / 10_000) * 10_000, Math.ceil(due / 50_000) * 50_000, Math.ceil(due / 100_000) * 100_000].filter((v, i, a) => v > 0 && a.indexOf(v) === i).slice(0, 4), [due]);
  const pick = (o: PayMethodOption) => setCur({ method: o.method, providerId: o.providerId, reference: '', amount: o.method === 'CASH' ? '' : String(due), voucherCode: '' });
  const refOk = !NEEDS_REF.includes(cur.method) || curAmount === 0 || cur.reference.trim().length >= 3;
  const canFinish = !busy && allLines.length > 0 && refOk && (short === 0 || allowShort) && !(cur.method !== 'CASH' && nonCash > t + 0.001);
  const finish = () =>
    onSubmit(
      allLines.map((l) => ({ method: l.method, providerId: NEEDS_REF.includes(l.method) ? l.providerId : null, reference: l.reference.trim() || null, amount: String(Number(l.amount)), voucherCode: l.method === 'VOUCHER' ? l.voucherCode : null })),
    );
  const sel = options.find((o) => o.method === cur.method && o.providerId === cur.providerId) ?? options[0];
  return (
    <div className="flex flex-1 flex-col gap-2.5">
      <div className="grid grid-cols-3 gap-2">
        <div className="flex flex-col justify-center gap-0.5 rounded-2xl bg-primary px-3.5 py-2.5 text-primary-foreground">
          <span className="text-xs text-[#C7CBD4]">{done.length ? 'Sisa dibayar' : 'Harus dibayar'}</span>
          <span data-testid="pay-total" className="tabular text-2xl font-light">
            {formatRupiah(String(due))}
          </span>
        </div>
        <div className="flex flex-col justify-center gap-0.5 rounded-2xl border-2 border-foreground px-3.5 py-2">
          <span className="text-xs text-muted">{cur.method === 'CASH' ? 'Uang diterima' : `Nominal ${PAYMENT_METHODS[cur.method]}`}</span>
          <output aria-label={cur.method === 'CASH' ? 'Uang diterima' : 'Nominal'} className="tabular text-2xl font-medium">
            {formatRupiah(String(curAmount))}
          </output>
        </div>
        <div className={`flex flex-col justify-center gap-0.5 rounded-2xl px-3.5 py-2.5 ${short > 0 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
          <span className="text-xs">{short > 0 ? (allowShort ? 'Jadi bon' : 'Kurang') : 'Kembalian'}</span>
          <span data-testid="pay-change" className="tabular text-2xl font-semibold">
            {formatRupiah(String(short > 0 ? short : change))}
          </span>
        </div>
      </div>
      {error ? <Alert>{error}</Alert> : null}
      <div role="group" aria-label="Metode bayar" className="grid grid-cols-4 gap-2">
        {options.map((o) => (
          <button key={`${o.method}-${o.providerId ?? ''}`} type="button" aria-pressed={o === sel} onClick={() => pick(o)} className={`flex h-12 flex-col items-center justify-center rounded-[14px] border text-sm leading-tight font-medium ${o === sel ? 'border-2 border-foreground bg-background' : 'border-border bg-surface hover:border-foreground'}`}>
            {o.label}
            <span className="max-w-full truncate px-1 text-[11px] font-normal text-muted">{o.sub}</span>
          </button>
        ))}
      </div>
      {NEEDS_REF.includes(cur.method) ? (
        <div className="flex gap-2">
          <label className="flex flex-1 flex-col gap-0.5 rounded-2xl border border-border px-4 py-2">
            <span className="text-xs text-muted">No. referensi {sel?.sub ?? ''} (dari mesin/aplikasi)</span>
            <input aria-label="No. referensi" autoComplete="off" className="bg-transparent text-lg outline-none" value={cur.reference} onChange={(e) => setCur({ ...cur, reference: e.target.value })} />
          </label>
          {edc && (cur.method === 'DEBIT' || cur.method === 'CREDIT_CARD') ? (
            <button
              type="button"
              disabled={edcBusy || !(curAmount > 0)}
              onClick={async () => {
                setEdcBusy(true);
                setEdcMsg(null);
                const r = await edc(cur.method, String(curAmount));
                setEdcBusy(false);
                if (r.status === 'APPROVED') setCur((c) => ({ ...c, reference: `${r.reference} ·${r.card}` }));
                else setEdcMsg(r.message);
              }}
              className="w-36 rounded-2xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-40"
            >
              {edcBusy ? 'Menunggu kartu…' : 'Kirim ke EDC'}
            </button>
          ) : null}
        </div>
      ) : null}
      {edcMsg ? <Alert>EDC: {edcMsg}</Alert> : null}
      {extra?.({ due, line: cur, setVoucher: (code, amount) => setCur({ ...cur, voucherCode: code, ...(amount !== undefined ? { amount: String(amount) } : {}) }) })}
      <div className="grid grid-cols-[3fr_1fr] gap-2">
        <Numpad keyClass="h-12" value={cur.amount.replace(/\.\d+$/, '')} onChange={(v) => setCur({ ...cur, amount: v })} />
        {cur.method === 'CASH' ? (
          <div className="grid grid-rows-4 gap-2">
            {quick.map((v, i) => (
              <button key={v} type="button" aria-label={`Tunai ${formatRupiah(String(v))}`} onClick={() => setCur({ ...cur, amount: String(v) })} className={`rounded-2xl border text-sm font-medium tabular ${i === 0 ? 'border-accent bg-accent font-semibold text-accent-foreground' : 'border-border bg-surface hover:border-foreground'} ${curAmount === v && i > 0 ? 'border-2 border-foreground' : ''}`}>
                {i === 0 ? 'Uang pas' : plain(v)}
              </button>
            ))}
          </div>
        ) : (
          <button type="button" onClick={() => setCur({ ...cur, amount: String(due) })} className="rounded-2xl border border-border bg-surface text-sm font-medium hover:border-foreground">
            Sebesar sisa
          </button>
        )}
      </div>
      {done.length ? (
        <ul className="space-y-1 text-sm">
          {done.map((l, i) => (
            <li key={i} className="flex items-center justify-between rounded-xl bg-background px-3 py-2">
              <span>
                {PAYMENT_METHODS[l.method]}
                {l.reference ? ` · ${l.reference}` : ''}
              </span>
              <span className="flex items-center gap-2 tabular">
                {formatRupiah(l.amount)}
                <button type="button" aria-label={`Hapus pembayaran ${PAYMENT_METHODS[l.method]}`} onClick={() => setDone(done.filter((_, j) => j !== i))} className="text-muted hover:text-foreground">
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <button
        type="button"
        disabled={!(curAmount > 0) || curAmount >= due || !refOk}
        onClick={() => {
          setDone([...done, cur]);
          setCur({ method: 'CASH', providerId: null, reference: '', amount: '', voucherCode: '' });
        }}
        className="h-10 rounded-[14px] border border-dashed border-border text-sm font-medium hover:border-foreground disabled:opacity-40"
      >
        + Bayar sebagian dengan metode lain
      </button>
      <span className="flex-1" />
      <div className="flex gap-2">
        <button type="button" onClick={onBack} className="h-16 rounded-[18px] border border-border bg-surface px-5 text-sm font-medium hover:border-foreground">
          Kembali
        </button>
        <button type="button" disabled={!canFinish} onClick={finish} className="flex h-16 flex-1 items-center justify-center gap-3 rounded-[18px] bg-accent text-xl font-semibold text-accent-foreground disabled:opacity-40">
          {busy ? 'Menyimpan…' : short > 0 && allowShort ? `Simpan — bon ${formatRupiah(String(short))}` : 'Selesai & cetak struk'}
        </button>
      </div>
    </div>
  );
}
