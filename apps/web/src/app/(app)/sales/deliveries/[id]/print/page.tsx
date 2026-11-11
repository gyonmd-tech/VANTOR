import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DeliveryPrint } from './delivery-print';

export const metadata: Metadata = { title: 'Cetak surat jalan' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <DeliveryPrint />
    </Suspense>
  );
}
