import { PAYMENT_METHODS, REFUND_METHODS, type PosReturnDto, type SaleDto } from '@vantor/contracts';

/**
 * A receipt as data (ADR-027 §2, ADR-029 §2): one builder for sale & return receipts, rendered to
 * HTML (browser print, customer reprint) and to ESC/POS bytes (thermal printer) — same content.
 */
export type Block =
  | { t: 'text'; text: string; align?: 'left' | 'center' | 'right'; bold?: boolean; big?: boolean }
  | { t: 'row'; left: string; right: string; bold?: boolean }
  | { t: 'rule'; char?: '-' | '=' }
  | { t: 'qr'; data: string }
  | { t: 'feed'; lines: number };
export type ReceiptDoc = { width: 58 | 80; blocks: Block[] };

/** Characters per line of a thermal printer (font A). */
export const columnsFor = (width: 58 | 80) => (width === 58 ? 32 : 48);

export function rupiah(value: string | number): string {
  const v = typeof value === 'number' ? value.toFixed(2) : value;
  const neg = v.startsWith('-');
  const [int = '0', frac] = v.replace('-', '').split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = frac && Number(frac) !== 0 ? `,${frac.padEnd(2, '0').slice(0, 2)}` : '';
  return `${neg ? '-' : ''}Rp ${grouped}${cents}`;
}
export function qty(value: string): string {
  const n = Number(value);
  return Number.isInteger(n) ? String(n) : n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}
const when = (iso: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(iso));
const width = (w: number): 58 | 80 => (w === 58 ? 58 : 80);

function header(store: SaleDto['store']): Block[] {
  return [
    { t: 'text', text: store.name, align: 'center', bold: true, big: true },
    ...(store.address ? [{ t: 'text', text: store.address, align: 'center' } as Block] : []),
    ...(store.phone ? [{ t: 'text', text: `Telp ${store.phone}`, align: 'center' } as Block] : []),
    ...(store.npwp ? [{ t: 'text', text: `NPWP ${store.npwp}`, align: 'center' } as Block] : []),
    { t: 'rule' },
  ];
}

function saleBody(s: SaleDto): Block[] {
  const b: Block[] = [
    { t: 'text', text: s.docNo, align: 'center', bold: true },
    { t: 'row', left: 'Kasir', right: s.cashier.fullName },
    { t: 'row', left: 'Waktu', right: when(s.occurredAt) },
    { t: 'row', left: 'Terminal', right: s.terminal.code },
  ];
  if (s.customer) b.push({ t: 'row', left: 'Pelanggan', right: `${s.customer.code} ${s.customer.name}` });
  b.push({ t: 'rule' });
  for (const l of s.lines) {
    b.push({ t: 'text', text: l.name });
    b.push({ t: 'row', left: `  ${qty(l.qty)} ${l.uomCode.toLowerCase() === 'kg' ? 'kg' : l.uomCode} x ${rupiah(l.listPrice)}`, right: l.isBonus ? 'GRATIS' : rupiah(l.amount) });
    if (Number(l.promoPct) > 0 && !l.isBonus) b.push({ t: 'text', text: `  Promo ${l.promotion?.name ?? ''} -${Number(l.promoPct)}%` });
    if (Number(l.discPct) > 0) b.push({ t: 'text', text: `  Diskon -${Number(l.discPct)}%` });
  }
  b.push({ t: 'rule' });
  if (Number(s.discountAmount) > 0) b.push({ t: 'row', left: 'Hemat', right: `-${rupiah(s.discountAmount)}` });
  b.push({ t: 'row', left: s.pricesIncludeVat ? 'DPP' : 'Subtotal', right: rupiah(s.subtotal) });
  b.push({ t: 'row', left: `PPN ${Number(s.vatRate)}%`, right: rupiah(s.vatAmount) });
  b.push({ t: 'row', left: 'TOTAL', right: rupiah(s.total), bold: true });
  for (const p of s.payments) b.push({ t: 'row', left: `${PAYMENT_METHODS[p.method]}${p.provider ? ` ${p.provider}` : ''}${p.voucherCode ? ` ${p.voucherCode}` : ''}`, right: rupiah(p.amount) });
  if (Number(s.creditAmount) > 0) b.push({ t: 'row', left: 'Bon (piutang)', right: rupiah(s.creditAmount), bold: true });
  if (Number(s.changeAmount) > 0) b.push({ t: 'row', left: 'Kembali', right: rupiah(s.changeAmount), bold: true });
  return b;
}

function footer(docNo: string): Block[] {
  return [{ t: 'rule' }, { t: 'qr', data: docNo }, { t: 'text', text: 'Terima kasih · barang dapat ditukar ≤ 7 hari dengan struk', align: 'center' }, { t: 'feed', lines: 2 }];
}

export function saleReceipt(s: SaleDto): ReceiptDoc {
  return { width: width(s.receiptWidth), blocks: [...header(s.store), ...saleBody(s), ...footer(s.docNo)] };
}

export function returnReceipt(r: PosReturnDto): ReceiptDoc {
  const b: Block[] = [
    ...header(r.store),
    { t: 'text', text: `RETUR ${r.docNo}`, align: 'center', bold: true },
    { t: 'row', left: 'Struk asal', right: r.sale?.docNo ?? 'tanpa struk' },
    { t: 'row', left: 'Kasir', right: r.cashier.fullName },
    { t: 'row', left: 'Waktu', right: when(r.createdAt) },
  ];
  if (r.customer) b.push({ t: 'row', left: 'Pelanggan', right: r.customer.name });
  b.push({ t: 'rule' });
  for (const l of r.lines) {
    b.push({ t: 'text', text: l.name });
    b.push({ t: 'row', left: `  ${qty(l.qty)} ${l.uomCode} · ${l.condition === 'GOOD' ? 'Bagus' : 'Rusak/ED'}`, right: `-${rupiah(l.amount)}` });
  }
  b.push({ t: 'rule' });
  b.push({ t: 'row', left: 'Total retur', right: rupiah(r.total), bold: true });
  if (r.refundMethod === 'EXCHANGE') b.push({ t: 'row', left: 'Dipakai tukar barang', right: rupiah(String(Number(r.total) - Number(r.refundAmount))) });
  b.push({ t: 'row', left: r.refundMethod === 'EXCHANGE' ? 'Dikembalikan tunai' : `Dikembalikan (${REFUND_METHODS[r.refundMethod as keyof typeof REFUND_METHODS] ?? r.refundMethod})`, right: rupiah(r.refundAmount) });
  if (r.voucher) {
    b.push({ t: 'rule', char: '=' });
    b.push({ t: 'text', text: `VOUCHER ${r.voucher.code}`, align: 'center', bold: true, big: true });
    b.push({ t: 'text', text: `${rupiah(r.voucher.amount)} · berlaku s.d. ${r.voucher.expiresOn}`, align: 'center' });
    b.push({ t: 'qr', data: r.voucher.code });
    b.push({ t: 'rule', char: '=' });
  }
  b.push({ t: 'text', text: `Alasan: ${r.reason}` });
  if (r.exchangeSale) b.push({ t: 'rule', char: '=' }, ...saleBody(r.exchangeSale));
  return { width: width(r.receiptWidth), blocks: [...b, ...footer(r.docNo)] };
}

/** Two columns on one line of `cols` characters (left text cut, right kept whole). */
export function twoColumns(left: string, right: string, cols: number): string {
  const room = Math.max(1, cols - right.length - 1);
  const l = left.length > room ? left.slice(0, room) : left;
  return l + ' '.repeat(Math.max(1, cols - l.length - right.length)) + right;
}

/** Plain-text wrap at `cols` (words kept whole when they fit). */
export function wrap(text: string, cols: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= cols) line += ' ' + word;
    else {
      out.push(line);
      line = word;
    }
    while (line.length > cols) {
      out.push(line.slice(0, cols));
      line = line.slice(cols);
    }
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}
