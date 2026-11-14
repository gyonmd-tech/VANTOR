'use client';

import { PAYMENT_METHODS, REFUND_METHODS, RETURN_CONDITIONS, type PosReturnDto, type SaleDto } from '@vantor/contracts';
import { formatDateTime, formatQty, formatRupiah } from '@/lib/format';

/**
 * Thermal receipt (58/80 mm) rendered for the browser print dialog (ADR-027: HTML target in M7a).
 * Only this element is visible when printing the register page (`print:block`).
 */
export function Receipt({ sale, ret }: { sale?: SaleDto | null; ret?: PosReturnDto | null }) {
  const doc = sale ?? ret?.exchangeSale ?? null;
  const store = sale?.store ?? ret?.store;
  const width = sale?.receiptWidth ?? ret?.receiptWidth ?? 80;
  if (!store) return null;
  const row = (l: string, r: string, strong = false) => (
    <div className={`flex justify-between gap-2 ${strong ? 'font-bold' : ''}`}>
      <span>{l}</span>
      <span className="tabular whitespace-nowrap">{r}</span>
    </div>
  );
  return (
    <div id="pos-receipt" className="mx-auto bg-white p-2 font-mono text-[11px] leading-snug text-black" style={{ width: `${width}mm` }}>
      <div className="text-center">
        <p className="text-[13px] font-bold">{store.name}</p>
        {store.address ? <p>{store.address}</p> : null}
        {store.phone ? <p>Telp {store.phone}</p> : null}
        {store.npwp ? <p>NPWP {store.npwp}</p> : null}
      </div>
      <hr className="my-1 border-dashed border-black" />
      {ret ? (
        <>
          <p className="text-center font-bold">RETUR {ret.docNo}</p>
          {row('Struk asal', ret.sale?.docNo ?? 'tanpa struk')}
          {row('Kasir', ret.cashier.fullName)}
          {row('Waktu', formatDateTime(ret.createdAt))}
          {ret.customer ? row('Pelanggan', ret.customer.name) : null}
          <hr className="my-1 border-dashed border-black" />
          {ret.lines.map((l) => (
            <div key={l.id}>
              <p>{l.name}</p>
              {row(`  ${formatQty(l.qty)} ${l.uomCode} · ${RETURN_CONDITIONS[l.condition].split(' ')[0]}`, `-${formatRupiah(l.amount)}`)}
            </div>
          ))}
          <hr className="my-1 border-dashed border-black" />
          {row('Total retur', formatRupiah(ret.total), true)}
          {ret.refundMethod === 'EXCHANGE' ? row('Dipakai tukar barang', formatRupiah(String(Number(ret.total) - Number(ret.refundAmount)))) : null}
          {row(ret.refundMethod === 'EXCHANGE' ? 'Dikembalikan tunai' : `Dikembalikan (${REFUND_METHODS[ret.refundMethod as keyof typeof REFUND_METHODS] ?? ret.refundMethod})`, formatRupiah(ret.refundAmount))}
          {ret.voucher ? (
            <div className="my-1 border border-black p-1 text-center">
              <p className="font-bold">VOUCHER {ret.voucher.code}</p>
              <p>{formatRupiah(ret.voucher.amount)} · berlaku s.d. {ret.voucher.expiresOn}</p>
            </div>
          ) : null}
          <p className="mt-1">Alasan: {ret.reason}</p>
          {ret.exchangeSale ? <hr className="my-2 border-black" /> : null}
        </>
      ) : null}
      {doc ? (
        <>
          <p className="text-center font-bold">{doc.docNo}</p>
          {row('Kasir', doc.cashier.fullName)}
          {row('Waktu', formatDateTime(doc.occurredAt))}
          {row('Terminal', doc.terminal.code)}
          {doc.customer ? row('Pelanggan', `${doc.customer.code} ${doc.customer.name}`) : null}
          <hr className="my-1 border-dashed border-black" />
          {doc.lines.map((l) => (
            <div key={l.id}>
              <p>{l.name}</p>
              {row(`  ${formatQty(l.qty)} ${l.uomCode} × ${formatRupiah(l.listPrice)}`, l.isBonus ? 'GRATIS' : formatRupiah(l.amount))}
              {Number(l.promoPct) > 0 && !l.isBonus ? <p>{`  Promo ${l.promotion?.name ?? ''} -${Number(l.promoPct)}%`}</p> : null}
              {Number(l.discPct) > 0 ? <p>{`  Diskon -${Number(l.discPct)}%`}</p> : null}
            </div>
          ))}
          <hr className="my-1 border-dashed border-black" />
          {Number(doc.discountAmount) > 0 ? row('Hemat', `-${formatRupiah(doc.discountAmount)}`) : null}
          {row(doc.pricesIncludeVat ? 'DPP' : 'Subtotal', formatRupiah(doc.subtotal))}
          {row(`PPN ${Number(doc.vatRate)}%`, formatRupiah(doc.vatAmount))}
          {row('TOTAL', formatRupiah(doc.total), true)}
          {doc.payments.map((p, i) => (
            <div key={i}>{row(`${PAYMENT_METHODS[p.method]}${p.provider ? ` ${p.provider}` : ''}${p.voucherCode ? ` ${p.voucherCode}` : ''}`, formatRupiah(p.amount))}</div>
          ))}
          {Number(doc.creditAmount) > 0 ? row('Bon (piutang)', formatRupiah(doc.creditAmount), true) : null}
          {Number(doc.changeAmount) > 0 ? row('Kembali', formatRupiah(doc.changeAmount), true) : null}
        </>
      ) : null}
      <hr className="my-1 border-dashed border-black" />
      <p className="text-center">Terima kasih · barang dapat ditukar ≤ 7 hari dengan struk</p>
    </div>
  );
}
