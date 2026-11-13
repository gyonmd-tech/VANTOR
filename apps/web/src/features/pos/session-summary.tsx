'use client';

import { PAYMENT_METHODS, type PosSessionDto } from '@vantor/contracts';
import { formatRupiah } from '@/lib/format';

function Row({ l, r }: { l: string; r: string }) {
  return (
    <p className="flex justify-between gap-2">
      <span className="text-muted">{l}</span>
      <span className="tabular">{r}</span>
    </p>
  );
}

/** What a drawer session moved and how the count came out (register close & back-office detail). */
export function SessionSummary({ s }: { s: PosSessionDto }) {
  const v = Number(s.variance ?? 0);
  return (
    <div className="grid gap-2 text-sm sm:grid-cols-2">
      <Row l="Modal" r={formatRupiah(s.openingFloat)} />
      <Row l="Penjualan" r={`${s.totals.sales} struk · ${formatRupiah(s.totals.salesTotal)}`} />
      <Row l="Tunai masuk (− kembalian)" r={formatRupiah(String(Number(s.totals.cashIn) - Number(s.totals.change)))} />
      <Row l="Refund tunai" r={formatRupiah(s.totals.cashRefunds)} />
      <Row l="Diambil ke brankas" r={formatRupiah(s.totals.drops)} />
      <Row l="Kas kecil" r={formatRupiah(s.totals.petty)} />
      {s.totals.byMethod
        .filter((m) => m.method !== 'CASH')
        .map((m) => (
          <Row key={`${m.method}-${m.provider}`} l={`${PAYMENT_METHODS[m.method]}${m.provider ? ` · ${m.provider}` : ''}`} r={formatRupiah(m.amount)} />
        ))}
      <Row l="Bon" r={formatRupiah(s.totals.creditTotal)} />
      <Row l="Retur" r={`${s.totals.returns} · ${formatRupiah(s.totals.returnsTotal)}`} />
      <Row l="Seharusnya di laci" r={formatRupiah(s.expectedCash)} />
      <Row l="Dihitung" r={s.countedCash ? formatRupiah(s.countedCash) : '–'} />
      {s.countedCash ? (
        <p className={`flex justify-between gap-2 rounded-card px-2 py-1 sm:col-span-2 ${v === 0 ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
          <span>Selisih{s.needsVerify && s.status !== 'VERIFIED' ? ' — perlu verifikasi Kepala Toko' : ''}</span>
          <span className="tabular font-medium" data-testid="session-variance">
            {formatRupiah(s.variance ?? '0')}
          </span>
        </p>
      ) : null}
    </div>
  );
}
